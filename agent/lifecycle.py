"""Listing lifecycle: open → closed (tombstone for a grace period) → archived.

A listing closes for one of three recorded reasons:

- ``aged``: its publication/update date is older than ``MAX_JOB_AGE_DAYS``;
- ``expired``: its source ``valid_through`` passed;
- ``removed``: the source no longer lists it. Evidence is either two definitive link checks on
  different runs (``link_check:<signal>``) or repeated absence from a source whose feed is known to
  be complete (``feed_absence``).

At the refresh where it closes, a listing leaves the snapshot (``src/lib/jobs.json``). A small
tombstone without the description stays in ``src/lib/closed-jobs.json`` for
``TOMBSTONE_GRACE_DAYS`` so the old URL can explain what happened, and the full record is queued in
the archive outbox (``agent/state/archive-outbox.jsonl.gz``) for ``agent/archive.py`` to publish to
the ``job-archive`` branch.

Per-listing lifecycle fields kept in the snapshot (ignored by the website except the first):
``last_confirmed_open`` (seen in a feed or verified open by a link check), ``feed_misses``
(complete feeds only) and ``link_check`` (strike state of the last check).
"""
# Called once per run by main.process_all_jobs, after merge_jobs. run_lifecycle does no file I/O:
# it returns the open set, tombstones and archive records, and main.py writes the files (only the
# LinkChecker it is given touches the network).
import gzip
import hashlib
import json
import logging
import os
import tempfile
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import urlsplit

from agent import config
from agent.normalize import canonical_key, parse_relative_date, source_identifier, text, valid_job

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parents[1]
CLOSED_FILE = ROOT / "src/lib/closed-jobs.json"
STATE_DIR = ROOT / "agent/state"
STATE_FILE_NAME = "lifecycle.json"
OUTBOX_FILE_NAME = "archive-outbox.jsonl.gz"
CLOSED_FORMAT = "devjobs-closed-jobs"
ARCHIVE_SCHEMA = "devjobs-archive/1"
REASONS = ("aged", "expired", "removed")
# Tombstones keep only what the closed page needs: no description, no application links.
TOMBSTONE_FIELDS = (
    "id", "url", "source", "source_id", "title", "company", "location", "experience_level",
    "employment_type", "posted_at", "updated_at", "first_seen_at", "valid_through", "allow_syndication",
)
TOMBSTONE_LIST_LIMITS = {"tags": 12, "categories": 6}
LIFECYCLE_FIELDS = ("feed_misses", "link_check")


# -- small helpers -----------------------------------------------------------------------------
def _date(value):
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00")) if value else None
    except ValueError:
        return None
    return parsed if parsed and parsed.tzinfo else None


# One listing across runs: (source, source_id) when the source gives an id, else (source,
# canonical URL). Used for tombstones, reopen detection and archive_id.
def identity(job):
    source = text(job.get("source"))
    source_id = source_identifier(job.get("source_id"))
    return f"{source}\x1fid:{source_id}" if source_id else f"{source}\x1furl:{canonical_key(job['url'])}"


def keys(job):
    """Every key under which merge_jobs may have filed this listing."""
    # Two records are the same listing when their key sets intersect.
    found = {f"url:{canonical_key(job['url'])}"}
    if source_identifier(job.get("source_id")):
        found.add(f"sid:{identity(job)}")
    return found


def archive_id(job):
    """Stable per listing lifetime: a re-run that closes the same record again gets the same id."""
    started = job.get("first_seen_at") or job.get("posted_at") or job.get("updated_at") or ""
    return hashlib.sha256(f"{identity(job)}\x1f{started}".encode()).hexdigest()[:20]


# Falls back to last_seen_at for records that do not carry last_confirmed_open yet.
def last_confirmed_open(job):
    return job.get("last_confirmed_open") or job.get("last_seen_at") or ""


def listing_date(job):
    return _date(job.get("posted_at")) or _date(job.get("updated_at"))


# Only called for listings merge_jobs dropped, so anything not expired is taken as aged.
def closure_reason(job, now):
    expires = _date(parse_relative_date(job.get("valid_through"), now=now, allow_future=True))
    if expires and expires <= now:
        return "expired", "valid_through"
    return "aged", "age_limit"


# `disabled`: sources named by --no-link-check-source, plus sources left out of a --source run.
def policy_for(source, disabled=()):
    policy = dict(config.SOURCE_LIFECYCLE.get(source) or {"feed": "window", "link_check": False, "hosts": []})
    if source in disabled:
        policy["link_check"] = False
    return policy


# -- files ---------------------------------------------------------------------------------------
def _atomic_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile("wb", dir=path.parent, suffix=".tmp", delete=False) as file:
            temporary = Path(file.name)
            file.write(data)
            file.flush()
            os.fsync(file.fileno())
        os.replace(temporary, path)
    finally:
        if temporary and temporary.exists():
            temporary.unlink()


def load_closed(path=CLOSED_FILE):
    if not path.exists():
        return []
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or data.get("format") != CLOSED_FORMAT or not isinstance(data.get("jobs"), list):
        raise ValueError(f"{path} is not a {CLOSED_FORMAT} file")
    jobs = data["jobs"]
    if data.get("version") != 1 or data.get("count") != len(jobs):
        raise ValueError(f"{path}: unsupported version or inconsistent closed listing count")
    for row, job in enumerate(jobs, 1):
        if not valid_job(job) or job.get("reason") not in REASONS:
            raise ValueError(f"{path}: invalid closed listing at row {row}")
        closed, expires = _date(job.get("closed_at")), _date(job.get("expires_at"))
        if not closed or not expires or expires <= closed:
            raise ValueError(f"{path}: invalid closure dates at row {row}")
    return jobs


def save_closed(tombstones, now, path=CLOSED_FILE):
    tombstones = sorted(tombstones, key=lambda t: (t.get("closed_at", ""), t.get("url", "")), reverse=True)
    header = {"format": CLOSED_FORMAT, "version": 1, "grace_days": config.TOMBSTONE_GRACE_DAYS,
              "updated_at": now.isoformat(), "count": len(tombstones)}
    # One tombstone per line keeps git diffs readable.
    body = ",\n".join(json.dumps(t, ensure_ascii=False, sort_keys=True) for t in tombstones)
    text_out = json.dumps(header, ensure_ascii=False)[:-1] + ',\n"jobs": [\n' + body + "\n]}\n"
    _atomic_write(path, text_out.encode("utf-8"))


# lifecycle.json: {"version", "hosts": {host: {"backoff_until", "reason"}}, "last_run_at"}.
def load_state(state_dir=STATE_DIR):
    path = state_dir / STATE_FILE_NAME
    if not path.exists():
        return {"version": 1, "hosts": {}}
    data = json.loads(path.read_text(encoding="utf-8"))
    data.setdefault("hosts", {})
    return data


def save_state(state, state_dir=STATE_DIR):
    _atomic_write(state_dir / STATE_FILE_NAME, (json.dumps(state, indent=2, sort_keys=True) + "\n").encode("utf-8"))


def read_outbox(state_dir=STATE_DIR):
    path = state_dir / OUTBOX_FILE_NAME
    if not path.exists():
        return []
    with gzip.open(path, "rt", encoding="utf-8") as file:
        return [json.loads(line) for line in file if line.strip()]


def write_outbox(records, state_dir=STATE_DIR):
    """Replace the outbox. An empty outbox is deleted so the repository carries nothing."""
    path = state_dir / OUTBOX_FILE_NAME
    if not records:
        if path.exists():
            path.unlink()
        return
    # mtime=0 makes identical records give identical bytes, so an unchanged outbox adds no commit
    # diff.
    lines = "".join(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in records)
    _atomic_write(path, gzip.compress(lines.encode("utf-8"), mtime=0))


# -- records -------------------------------------------------------------------------------------
def tombstone(job, reason, evidence, closed_at):
    record = {key: job[key] for key in TOMBSTONE_FIELDS if job.get(key) not in (None, "", [])}
    if len(record.get("location", "")) > 300:
        record["location"] = record["location"][:300].rsplit(",", 1)[0] + ", …"
    for key, limit in TOMBSTONE_LIST_LIMITS.items():
        values = [value for value in job.get(key) or [] if isinstance(value, str)][:limit]
        if values:
            record[key] = values
    record.update(
        closed_at=closed_at.isoformat(), reason=reason, evidence=evidence,
        expires_at=(closed_at + timedelta(days=config.TOMBSTONE_GRACE_DAYS)).isoformat(),
        last_confirmed_open=last_confirmed_open(job), archive_id=archive_id(job),
    )
    return record


def archive_record(job, reason, evidence, closed_at):
    opened = _date(job.get("first_seen_at")) or listing_date(job)
    confirmed = _date(last_confirmed_open(job))
    listing = {key: value for key, value in job.items() if key not in LIFECYCLE_FIELDS}
    return {
        "schema": ARCHIVE_SCHEMA, "archive_id": archive_id(job), "closed_at": closed_at.isoformat(),
        "reason": reason, "evidence": evidence, "source": job.get("source", ""),
        "source_id": source_identifier(job.get("source_id")), "url": job["url"],
        "posted_at": job.get("posted_at", ""), "updated_at": job.get("updated_at", ""),
        "first_seen_at": job.get("first_seen_at", ""), "last_seen_at": job.get("last_seen_at", ""),
        "last_confirmed_open": last_confirmed_open(job), "valid_through": job.get("valid_through", ""),
        # Lower and upper bounds for time-to-close, in days, from what we observed.
        "days_listed_min": round((confirmed - opened).total_seconds() / 86400, 2) if opened and confirmed else None,
        "days_listed_max": round((closed_at - opened).total_seconds() / 86400, 2) if opened else None,
        "job": listing,
    }


# -- the lifecycle step --------------------------------------------------------------------------
class Settings:
    def __init__(self, **overrides):
        self.guard_share = config.CLOSURE_GUARD_SHARE
        self.guard_min = config.CLOSURE_GUARD_MIN_COUNT
        self.absence_guard_share = config.ABSENCE_GUARD_SHARE
        self.absence_guard_min = config.ABSENCE_GUARD_MIN_COUNT
        self.absence_runs = config.ABSENCE_RUNS
        self.absence_min_hours = config.ABSENCE_MIN_HOURS
        self.min_unseen_hours = config.LINK_CHECK_MIN_UNSEEN_HOURS
        self.recheck_hours = config.LINK_CHECK_RECHECK_HOURS
        self.strikes = config.LINK_CHECK_STRIKES
        self.strike_gap_hours = config.LINK_CHECK_STRIKE_GAP_HOURS
        self.disabled_sources = ()
        for key, value in overrides.items():
            if not hasattr(self, key):
                raise TypeError(f"Unknown lifecycle setting {key}")
            setattr(self, key, value)


def _newest(records):
    """Latest version per key: merge_jobs keeps the last record it sees for a listing."""
    found = {}
    for job in records:
        if valid_job(job):
            for key in keys(job):
                found[key] = job
    return found


def run_lifecycle(existing, merged, incoming, source_report, now, *, checker=None, tombstones=(),
                  settings=None, healthy_sources=None):
    """Apply closures to a merged snapshot.

    ``existing``: the previous snapshot. ``merged``: merge_jobs(existing, incoming), which already
    dropped aged and expired listings. ``incoming``: this run's feed records (empty when offline).
    ``checker``: a LinkChecker, or None to skip link checks. Returns a dict with ``jobs`` (open
    snapshot), ``tombstones``, ``archive`` (records for the outbox) and ``report``.
    """
    settings = settings or Settings()
    run_id = now.isoformat()
    # Feed absence only counts for sources whose scrape status is exactly "ok" (not empty, capped,
    # partial or error).
    healthy = set(healthy_sources if healthy_sources is not None else
                  (name for name, result in (source_report or {}).items() if result.get("status") == "ok"))
    open_before = [job for job in existing if valid_job(job)]
    merged_keys = {key for job in merged for key in keys(job)}
    incoming_by_key = _newest(incoming)
    seen_keys = set(incoming_by_key)
    closed, archive = [], []
    report = {
        "open_before": len(open_before), "closed": {"total": 0, "by_reason": Counter(), "by_source": defaultdict(Counter)},
        "guard": {"tripped": False, "limit": settings.guard_share},
        "absence": {"healthy_sources": sorted(healthy), "misses_recorded": 0, "candidates": 0, "withheld": {}},
        "link_checks": None, "reopened": 0,
    }

    def close(job, reason, evidence):
        closed.append(tombstone(job, reason, evidence, now))
        archive.append(archive_record(job, reason, evidence, now))
        report["closed"]["by_reason"][reason] += 1
        report["closed"]["by_source"][job.get("source", "")][reason] += 1

    # 1. Age and expiry: listings merge_jobs dropped. Always applied (no guard).
    # One record per identity (the first in snapshot order). Merging in the newest feed version lets the
    # reason see a valid_through that only this run reported.
    latest = {}
    for job in open_before:
        latest.setdefault(identity(job), job)
    for job in latest.values():
        if keys(job) & merged_keys:
            continue
        newer = next((incoming_by_key[key] for key in keys(job) if key in incoming_by_key), None)
        current = {**job, **newer} if newer else job
        reason, evidence = closure_reason(current, now)
        close(current, reason, evidence)

    # 2. Refresh lifecycle fields on the open set.
    jobs = [dict(job) for job in merged]
    # Per source, the oldest listing date in this run's feed: how far back the run reached.
    oldest_seen = {}
    for job in incoming_by_key.values():
        date = listing_date(job)
        if date and (job.get("source", "") not in oldest_seen or date < oldest_seen[job.get("source", "")]):
            oldest_seen[job.get("source", "")] = date
    candidates = []
    for job in jobs:
        policy = policy_for(job.get("source", ""), settings.disabled_sources)
        if keys(job) & seen_keys:
            job["last_confirmed_open"] = now.isoformat()
            job.pop("feed_misses", None)
            if job.get("link_check", {}).get("strikes"):
                job["link_check"] = {**job["link_check"], "strikes": 0, "reset": "seen_in_feed"}
            continue
        job.setdefault("last_confirmed_open", last_confirmed_open(job))
        # Absence from a complete feed: count only healthy runs, and only listings inside the date
        # range this run actually covered.
        source = job.get("source", "")
        if policy.get("feed") == "complete" and source in healthy:
            date = listing_date(job)
            if date and source in oldest_seen and date >= oldest_seen[source]:
                job["feed_misses"] = int(job.get("feed_misses") or 0) + 1
                report["absence"]["misses_recorded"] += 1
        if policy.get("link_check"):
            candidates.append(job)

    # 3. Link checks for listings not seen recently, longest-unconfirmed first; strike-1 first.
    if checker is not None:
        queue = []
        for job in candidates:
            confirmed = _date(last_confirmed_open(job))
            state = job.get("link_check") or {}
            last_check = _date(state.get("last_at"))
            if confirmed and now - confirmed < timedelta(hours=settings.min_unseen_hours):
                continue
            if last_check and now - last_check < timedelta(hours=settings.recheck_hours):
                continue
            stamp = max(filter(None, [confirmed, last_check]), default=datetime.min.replace(tzinfo=now.tzinfo))
            queue.append((-(state.get("strikes") or 0), stamp, job))
        # More strikes first, then the oldest of (last confirmed open, last check).
        queue.sort(key=lambda item: (item[0], item[1]))
        jobs_by_url = {}
        for _, _, job in queue:
            jobs_by_url[job["url"]] = job
        # One listing per host that this run's feed just listed (so it is open) is requested first;
        # if the host calls it gone, the host is broken and none of its answers count this run.
        controls = {}
        for job in sorted(jobs, key=lambda j: j.get("posted_at") or "", reverse=True):
            if keys(job) & seen_keys and policy_for(job.get("source", ""), settings.disabled_sources).get("link_check"):
                parts = urlsplit(job["url"])
                if parts.scheme == "https" and parts.hostname:
                    controls.setdefault(parts.hostname.lower(), job["url"])
        results, stats = checker.run(
            ({"key": job["url"], "url": job["url"], "source": job.get("source", ""), "policy": policy_for(job.get("source", ""))}
             for _, _, job in queue),
            controls=controls,
        )
        report["link_checks"] = {**stats, "queued": len(queue)}
        for result in results:
            job = jobs_by_url[result["url"]]
            state = dict(job.get("link_check") or {})
            outcome = result["outcome"]
            # robots.txt disallowed: state untouched. An "unknown" answer below records the check
            # but neither adds nor clears a strike; "open"/"live" clear strikes and only "open"
            # confirms the listing.
            if outcome == "robots":
                continue
            previous_strike = _date(state.get("strike_at"))
            state.update(last_at=run_id, last_result=outcome, last_signal=result["signal"])
            state.pop("reset", None)
            if outcome == "gone":
                # Strikes only count on different runs, spaced by at least strike_gap_hours.
                if not state.get("strikes") or not previous_strike or \
                        now - previous_strike >= timedelta(hours=settings.strike_gap_hours):
                    state["strikes"] = int(state.get("strikes") or 0) + 1
                    state["strike_at"] = run_id
            elif outcome in {"open", "live"}:
                state["strikes"] = 0
                state.pop("strike_at", None)
                job.pop("feed_misses", None)
                if outcome == "open":
                    job["last_confirmed_open"] = run_id
            job["link_check"] = state

    # 4. Removal candidates, then the mass-closure guard.
    removal = []
    absence_by_source = defaultdict(list)
    for job in jobs:
        state = job.get("link_check") or {}
        if (state.get("strikes") or 0) >= settings.strikes:
            removal.append((job, f"link_check:{state.get('last_signal', '')}"))
            continue
        confirmed = _date(last_confirmed_open(job))
        if (int(job.get("feed_misses") or 0) >= settings.absence_runs and
                (not confirmed or now - confirmed >= timedelta(hours=settings.absence_min_hours))):
            absence_by_source[job.get("source", "")].append(job)
    source_counts = Counter(job.get("source", "") for job in jobs)
    for source, listed in absence_by_source.items():
        share = len(listed) / max(1, source_counts[source])
        if len(listed) >= settings.absence_guard_min and share > settings.absence_guard_share:
            report["absence"]["withheld"][source] = {"count": len(listed), "share": round(share, 3)}
            logger.warning("Absence guard: %s would lose %s of %s listings; closing none", source, len(listed), source_counts[source])
            continue
        removal.extend((job, "feed_absence") for job in listed)
    report["absence"]["candidates"] = sum(len(v) for v in absence_by_source.values())
    share = len(removal) / max(1, len(open_before))
    report["guard"].update(candidates=len(removal), share=round(share, 4))
    if len(removal) >= settings.guard_min and share > settings.guard_share:
        # Strikes and misses are kept, so the same listings are candidates again next run.
        report["guard"]["tripped"] = True
        logger.warning("Mass-closure guard: %s removals (%.1f%% of %s open listings) exceed %.0f%%; closing none this run",
                       len(removal), share * 100, len(open_before), settings.guard_share * 100)
        removal = []
    removed_ids = set()
    for job, evidence in removal:
        removed_ids.add(id(job))
        close(job, "removed", evidence)
    jobs = [job for job in jobs if id(job) not in removed_ids]

    # 5. Tombstones: add the new ones, drop expired ones and any listing that is open again.
    # An old tombstone is dropped when its listing is open again (reopened) or closed again this
    # run (replaced by the new tombstone).
    open_identities = {identity(job) for job in jobs}
    new_identities = {identity(t) for t in closed}
    held, pruned, reopened = [], 0, 0
    for item in tombstones:
        if not valid_job(item):
            continue
        expires = _date(item.get("expires_at"))
        if not expires or expires <= now:
            pruned += 1
        elif identity(item) in open_identities:
            reopened += 1
        elif identity(item) not in new_identities:
            held.append(item)
    held.extend(closed)

    report["closed"]["total"] = len(closed)
    report["closed"]["by_reason"] = {reason: report["closed"]["by_reason"].get(reason, 0) for reason in REASONS}
    report["closed"]["by_source"] = {k: dict(v) for k, v in sorted(report["closed"]["by_source"].items())}
    report["reopened"] = reopened
    report["tombstones"] = {"held": len(held), "added": len(closed), "pruned": pruned, "reopened": reopened}
    report["archive"] = {"queued": len(archive)}
    report["open_after"] = len(jobs)
    return {"jobs": jobs, "tombstones": held, "archive": archive, "report": report}


def summary_lines(report):
    """Short, human-readable lines for the Actions log."""
    life = report.get("lifecycle") or {}
    if not life:
        return []
    closed = life["closed"]
    lines = [
        f"Open listings: {life['open_before']} before, {life['open_after']} after",
        "Closed: {total} (aged {aged}, expired {expired}, removed {removed})".format(total=closed["total"], **closed["by_reason"]),
    ]
    for source, reasons in closed["by_source"].items():
        lines.append(f"  {source}: " + ", ".join(f"{reason} {count}" for reason, count in sorted(reasons.items())))
    checks = life.get("link_checks")
    if checks:
        outcomes = ", ".join(f"{name} {count}" for name, count in sorted(checks["by_outcome"].items())) or "none"
        lines.append(f"Link checks: {checks['checked']} checked of {checks['queued']} queued, {checks['requests']} requests "
                     f"in {checks['seconds']}s (stopped: {checks['stopped']}); outcomes: {outcomes}")
        for host, why in checks.get("hosts_stopped", {}).items():
            lines.append(f"  {host}: {why}")
    else:
        lines.append("Link checks: skipped")
    guard = life["guard"]
    if guard["tripped"]:
        lines.append(f"GUARD TRIPPED: {guard['candidates']} removals ({guard['share']:.1%}) exceed {guard['limit']:.0%}; none applied")
    for source, info in life["absence"]["withheld"].items():
        lines.append(f"ABSENCE GUARD: {source} would lose {info['count']} listings ({info['share']:.0%}); none applied")
    tomb = life["tombstones"]
    lines.append(f"Tombstones: {tomb['held']} held, {tomb['added']} added, {tomb['pruned']} pruned, {tomb['reopened']} reopened")
    lines.append(f"Archive: {life['archive']['queued']} queued this run, {life['archive'].get('outbox', 0)} in outbox")
    return lines
