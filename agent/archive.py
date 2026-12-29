"""Append-only archive of closed listings, kept on the orphan `job-archive` branch.

Layout (inside a checkout of that branch)::

    README.md                                  format notes (written once)
    archive/2026/12/2026-12-11T00.jsonl.gz     one gzip JSON Lines file per closing run (UTC hour)
    archive/2026/12/2026-12-11T00.ids          the archive_id of every record in that file

Files are written once and never rewritten. A batch whose file already exists goes to
``<stamp>-2.jsonl.gz``, ``-3`` and so on. Before writing, every ``*.ids`` file is read and records
already archived are skipped, so re-running a publish (or re-closing a listing after a failed
snapshot commit) never duplicates a record.

Commands (run from the repository root)::

    python -m agent.archive publish --archive-dir DIR   # outbox -> new archive files in DIR
    python -m agent.archive settle  --archive-dir DIR   # drop outbox records present in DIR
    python -m agent.archive read    --archive-dir DIR [--since 2026-12] [--until 2027-01]

The workflow runs ``publish``, commits and pushes the branch, and runs ``settle`` only when the
push succeeded. If anything fails, the outbox stays in ``agent/state`` and is retried next run.
"""
# main.py only fills the outbox (lifecycle.write_outbox). This module runs as separate steps of
# scrape.yml after the scrape and moves outbox records to the job-archive branch. Dedup is by
# archive_id (lifecycle.archive_id), which stays the same when a listing is closed again.
import argparse
import gzip
import json
import logging
import os
import sys
from collections import defaultdict
from datetime import datetime
from pathlib import Path

from agent import lifecycle

logger = logging.getLogger(__name__)

README = """# DevJobs listing archive

Append-only history of closed job listings, written by the scraper workflow. Nothing here is
loaded by the website.

- `archive/YYYY/MM/YYYY-MM-DDTHH.jsonl.gz`: gzip JSON Lines, one closed listing per line, grouped
  by the UTC hour of the run that closed them. Never rewritten; extra batches for the same hour
  use a `-2`, `-3`, ... suffix.
- `archive/YYYY/MM/*.ids`: the `archive_id` of each record in the matching file (deduplication).

Record schema `devjobs-archive/1`: `archive_id`, `closed_at`, `reason` (`aged` | `expired` |
`removed`), `evidence` (`age_limit`, `valid_through`, `feed_absence`, `link_check:<signal>`),
`source`, `source_id`, `url`, `posted_at`, `updated_at`, `first_seen_at`, `last_seen_at`,
`last_confirmed_open`, `valid_through`, `days_listed_min`, `days_listed_max`, and `job` (the full
snapshot record at closing time, description included).

Read it back:

```sh
python -m agent.archive read --archive-dir . --since 2026-12 > closed.jsonl
```

or, without the repository: `zcat archive/*/*/*.jsonl.gz | jq -c '{source, reason, days_listed_max}'`.
See docs/SCRAPER.md on the main branch for the full description.
"""


# The hour of closed_at as written (UTC on scheduled runs) names the batch file.
def stamp_of(record):
    closed = datetime.fromisoformat(record["closed_at"])
    return closed.strftime("%Y-%m-%dT%H"), closed.strftime("%Y"), closed.strftime("%m")


def _verified_pending_ids(root, pending):
    """Verify only batches whose index could cause a pending record to be discarded."""
    ids = set()
    for path in (Path(root) / "archive").glob("*/*/*.ids"):
        matches = pending.intersection(line.strip() for line in path.read_text(encoding="utf-8").splitlines())
        if not matches:
            continue
        # Read through EOF so gzip checks the trailer even if the first line matches.
        data_path = path.with_suffix(".jsonl.gz")
        actual = {record["archive_id"] for record in _read_batch(data_path)}
        if not matches <= actual:
            raise ValueError(f"{path} claims pending records missing from {data_path}")
        ids.update(matches)
    return ids


def _write_once(path, data):
    """Create a file that must not exist yet (O_EXCL), fully written and flushed."""
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
    with os.fdopen(descriptor, "wb") as file:
        file.write(data)
        file.flush()
        os.fsync(file.fileno())


def publish(root, records):
    """Write records not yet archived into new files. Returns {"written", "skipped", "files"}."""
    root = Path(root)
    records = list(records)
    known = _verified_pending_ids(root, {record["archive_id"] for record in records})
    batches = defaultdict(list)
    skipped = 0
    for record in records:
        if record["archive_id"] in known:
            skipped += 1
            continue
        known.add(record["archive_id"])  # also dedups records repeated inside the outbox
        batches[stamp_of(record)].append(record)
    files = []
    for (stamp, year, month), batch in sorted(batches.items()):
        folder = root / "archive" / year / month
        suffix = 1
        while True:
            name = stamp if suffix == 1 else f"{stamp}-{suffix}"
            data_path, ids_path = folder / f"{name}.jsonl.gz", folder / f"{name}.ids"
            if not data_path.exists() and not ids_path.exists():
                break
            suffix += 1
        batch.sort(key=lambda r: r["archive_id"])
        lines = "".join(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in batch)
        # mtime=0: identical input gives identical bytes.
        _write_once(data_path, gzip.compress(lines.encode("utf-8"), mtime=0))
        # The ids file is written last: a crash in between leaves a data file without ids, which
        # a later publish never overwrites (it picks the next suffix) and readers still see.
        _write_once(ids_path, "".join(f"{r['archive_id']}\n" for r in batch).encode("utf-8"))
        files.append(str(data_path.relative_to(root)))
    readme = root / "README.md"
    if not readme.exists():
        readme.write_text(README, encoding="utf-8")
    return {"written": sum(len(b) for b in batches.values()), "skipped": skipped, "files": files}


# The workflow runs this only after the archive push succeeded, so records the push did not
# carry stay in the outbox for the next run.
def settle(root, state_dir=lifecycle.STATE_DIR):
    """Remove outbox records that the archive now holds. Returns (removed, remaining)."""
    outbox = lifecycle.read_outbox(state_dir)
    known = _verified_pending_ids(root, {record["archive_id"] for record in outbox})
    remaining = [record for record in outbox if record["archive_id"] not in known]
    lifecycle.write_outbox(remaining, state_dir)
    return len(outbox) - len(remaining), len(remaining)


def _read_batch(path):
    with gzip.open(path, "rt", encoding="utf-8") as file:
        for line in file:
            if line.strip():
                yield json.loads(line)


def read(root, since=None, until=None):
    """Yield archived records in file order; ``since``/``until`` compare "YYYY-MM[-DD...]" prefixes."""
    for path in sorted((Path(root) / "archive").glob("*/*/*.jsonl.gz")):
        # Within one hour, a "-2" file sorts before the base file ("-" < "."), so file order is not
        # strictly closing order.
        stamp = path.name.split(".")[0]
        if since and stamp < since:
            continue
        if until and stamp >= until:
            continue
        yield from _read_batch(path)


def main(argv=None):
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    parser = argparse.ArgumentParser(description="Closed-listing archive (job-archive branch)")
    parser.add_argument("command", choices=["publish", "settle", "read"])
    parser.add_argument("--archive-dir", type=Path, required=True, help="Checkout of the job-archive branch")
    parser.add_argument("--state-dir", type=Path, default=lifecycle.STATE_DIR, help="Outbox directory")
    parser.add_argument("--since", help="read: first stamp to include, e.g. 2026-12")
    parser.add_argument("--until", help="read: first stamp to exclude, e.g. 2027-01")
    args = parser.parse_args(argv)
    if args.command == "publish":
        records = lifecycle.read_outbox(args.state_dir)
        result = publish(args.archive_dir, records)
        logger.info("Archive: %s records in outbox, %s written, %s already archived, files: %s",
                    len(records), result["written"], result["skipped"], ", ".join(result["files"]) or "none")
        summary = os.environ.get("GITHUB_STEP_SUMMARY")
        if summary:
            with open(summary, "a", encoding="utf-8") as file:
                file.write(f"### Job archive\n\n{result['written']} records archived "
                           f"({result['skipped']} already present) in {len(result['files'])} file(s).\n")
    elif args.command == "settle":
        removed, remaining = settle(args.archive_dir, args.state_dir)
        logger.info("Archive outbox: %s settled, %s remaining", removed, remaining)
    else:
        for record in read(args.archive_dir, args.since, args.until):
            sys.stdout.write(json.dumps(record, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
