"""Fetch and atomically update the single job snapshot used by both frontends."""
# Entry point of the scraper. The "Refresh job listings" workflow (.github/workflows/scrape.yml)
# runs `python -m agent.main --report scrape-report.json` at 00:00 and 12:00 UTC, then builds and
# audits the site and commits src/lib/jobs.json, src/lib/closed-jobs.json and agent/state/.
# One run: scraper.scrape_all_jobs (feeds) -> merge_jobs (dedup, age and expiry filter) ->
# lifecycle.run_lifecycle (closures, link checks, tombstones, archive outbox) -> write files.
# jobs.json is a JSON array of flat job dicts (fields: see normalize.normalize_job), newest first.
import argparse
import json
import logging
import os
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from agent.normalize import canonical_key, clean_html, parse_relative_date, source_identifier, text, valid_job
from agent.scraper import SOURCES, scrape_all_jobs
from agent.config import DEFAULT_MAX_PAGES, LINK_CHECK_BUDGET, LINK_CHECK_TIME_LIMIT_SECONDS, MAX_JOB_AGE_DAYS, SOURCE_LIFECYCLE
from agent import lifecycle
from agent.linkcheck import LinkChecker

logger = logging.getLogger(__name__)
JOBS_FILE = Path(__file__).resolve().parents[1] / "src/lib/jobs.json"


def load_existing_jobs():
    if not JOBS_FILE.exists():
        return []
    # A corrupt snapshot must fail loudly; never overwrite it with a partial run.
    with JOBS_FILE.open(encoding="utf-8") as file:
        jobs = json.load(file)
    if not isinstance(jobs, list):
        raise ValueError("The existing snapshot must contain a JSON array")
    # Bad incoming feed rows may be skipped, but skipping a persisted row loses its history.
    for row, job in enumerate(jobs, 1):
        if not valid_job(job):
            raise ValueError(f"{JOBS_FILE}: invalid stored listing at row {row}")
    return jobs


def save_jobs(jobs):
    """Replace only after the entire JSON file is written and flushed."""
    JOBS_FILE.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=JOBS_FILE.parent, suffix=".tmp", delete=False) as file:
            temporary = Path(file.name)
            json.dump(jobs, file, indent=2, ensure_ascii=False)
            file.write("\n")
            file.flush()
            os.fsync(file.fileno())
        os.replace(temporary, JOBS_FILE)
    finally:
        if temporary and temporary.exists():
            temporary.unlink()
    logger.info("Saved %s jobs to %s", len(jobs), JOBS_FILE)


# A missing, unparseable or future date is never recent, so an undated job never enters the snapshot.
def is_recent(date_str, max_days=MAX_JOB_AGE_DAYS, now=None):
    now = now or datetime.now(timezone.utc)
    parsed = parse_relative_date(date_str, now=now)
    if not parsed:
        return False
    age = now - datetime.fromisoformat(parsed)
    return timedelta(0) <= age <= timedelta(days=max_days)


# Dedup plus the age/expiry filter. `existing` (the current snapshot) is replayed before
# `incoming` (this run's feed records), so for a listing in both, feed values win field by field
# and fields the feed omits keep their snapshot values.
# Two records are the same listing when their canonical URL keys match (normalize.canonical_key)
# or, when the record has a source_id, when (source, source_id) matches an earlier record. The
# second rule lets a listing whose URL changed replace its old entry instead of duplicating it.
# A record that is not recent or whose valid_through has passed is dropped together with the
# version it would have replaced; lifecycle.run_lifecycle then records those as aged/expired.
# Returns the merged list sorted newest first (posted_at, else updated_at).
def merge_jobs(existing, incoming, now=None):
    now = now or datetime.now(timezone.utc)
    jobs = {}
    source_ids = {}  # (source, source_id) -> the key that listing was last filed under
    for job in [*existing, *incoming]:
        if not valid_job(job):
            continue
        key = canonical_key(job["url"])
        identity = (text(job.get("source")), source_identifier(job.get("source_id")))
        previous_key = source_ids.get(identity, key) if identity[1] else key
        previous = jobs.pop(previous_key, {})
        posted_at = parse_relative_date(job.get("posted_at", ""), now=now)
        # Preserve a known date when a source omits it during a later refresh.
        if not posted_at:
            posted_at = previous.get("posted_at", "")
        updated_at = parse_relative_date(job.get("updated_at", ""), now=now) or previous.get("updated_at", "")
        if not is_recent(posted_at or updated_at, now=now):
            continue
        expires = parse_relative_date(job.get("valid_through") or previous.get("valid_through"), now=now, allow_future=True)
        if expires and datetime.fromisoformat(expires) <= now:
            continue
        # When the match came through source_id and the URL changed, the new URL is kept.
        normalized = {**previous, **job, "posted_at": posted_at}
        if previous and previous_key == key:
            normalized["url"] = previous["url"]  # Keep URL-derived saved-job IDs stable.
        if updated_at:
            normalized["updated_at"] = updated_at
        if expires:
            normalized["valid_through"] = expires
        # Every normalized feed record has last_seen_at. first_seen_at is set once and then kept.
        if job.get("last_seen_at"):
            normalized["first_seen_at"] = previous.get("first_seen_at") or job.get("first_seen_at") or job["last_seen_at"]
        normalized["description"] = clean_html(str(job.get("description") or previous.get("description") or ""))
        # Remove obsolete pseudo-AI data. The frontend derives tags deterministically.
        normalized.pop("ai_data", None)
        normalized.pop("ai_processed", None)
        jobs[key] = normalized
        if identity[1]:
            source_ids[identity] = key
    return sorted(jobs.values(), key=lambda job: job.get("posted_at") or job.get("updated_at", ""), reverse=True)


def _report(report, report_path):
    if not report_path:
        return
    path = Path(report_path)
    if path.resolve() == JOBS_FILE.resolve():
        raise ValueError("The report must not overwrite the job snapshot")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


def _step_summary(lines):
    """Echo the lifecycle summary into the GitHub Actions run summary when available."""
    target = os.environ.get("GITHUB_STEP_SUMMARY")
    if target and lines:
        with open(target, "a", encoding="utf-8") as file:
            file.write("### Listing lifecycle\n\n```\n" + "\n".join(lines) + "\n```\n")


def process_all_jobs(test_mode=False, sources=None, max_pages=DEFAULT_MAX_PAGES, report_path=None, *,
                     link_checks=None, link_check_budget=LINK_CHECK_BUDGET,
                     link_check_seconds=LINK_CHECK_TIME_LIMIT_SECONDS, disabled_checks=(), offline=False,
                     now=None, closed_file=None, state_dir=None, transport=None):
    """One refresh: scrape, merge, apply the listing lifecycle, then write atomically.

    ``link_checks`` defaults to on for real runs and off for ``test_mode``. ``offline`` skips the
    feeds and link checks and applies only age, expiry and tombstone pruning (used for dry runs
    with a moved clock). Paths default to the repository's files.
    """
    now = now or datetime.now(timezone.utc)
    closed_file = Path(closed_file) if closed_file else lifecycle.CLOSED_FILE
    state_dir = Path(state_dir) if state_dir else lifecycle.STATE_DIR
    existing = load_existing_jobs()
    tombstones = lifecycle.load_closed(closed_file)
    source_report = {}
    incoming = [] if offline else scrape_all_jobs(sources=sources, max_pages=max_pages, report=source_report, now=now)
    merged = merge_jobs(existing, incoming, now=now)
    # This run's feed records alone, deduped and filtered: only for the failure check and coverage.
    recent_incoming = merge_jobs([], incoming, now=now)
    report = {
        # finished_at is stamped after the scrape, before link checks run.
        "finished_at": datetime.now(timezone.utc).isoformat(), "dry_run": test_mode, "offline": offline,
        "clock": now.isoformat(),
        "sources": source_report, "incoming": len(incoming), "recent_incoming": len(recent_incoming),
        "snapshot_jobs": len(merged),
        "coverage": {field: sum(bool(job.get(field)) for job in recent_incoming) for field in (
            "description", "location", "applicant_countries", "salary", "salary_currency", "salary_period",
            "employment_type", "tags", "company_logo", "valid_through", "sections",
        )},
        "lifecycle": None,
    }
    # With no usable feed data, raise before anything is written: the workflow step fails and the
    # committed snapshot stays as it was. Offline runs have no feeds by design and skip this.
    if not offline:
        failure = None
        if not incoming:
            failure = "No source returned jobs; preserving the existing snapshot"
        elif not merged or not recent_incoming:
            failure = "No valid recent jobs were produced; preserving the existing snapshot"
        if failure:
            _report(report, report_path)
            raise RuntimeError(failure)
    if link_checks is None:
        link_checks = not test_mode and not offline
    # lifecycle.json holds per-host link-check back-off. The checker updates state["hosts"] in place;
    # it is saved below with the rest.
    state = lifecycle.load_state(state_dir)
    checker = None
    if link_checks and not offline:
        checker = LinkChecker(now=now, hosts_state=state["hosts"], transport=transport,
                              budget=link_check_budget, time_limit=link_check_seconds)
    # Sources missing from this run (--source) are neither healthy nor checked.
    selected = set(source_report) if not offline else set()
    settings = lifecycle.Settings(disabled_sources=tuple(disabled_checks) + tuple(
        name for name in SOURCE_LIFECYCLE if sources is not None and name not in selected))
    result = lifecycle.run_lifecycle(existing, merged, incoming, source_report, now, checker=checker,
                                     tombstones=tombstones, settings=settings)
    outbox = lifecycle.read_outbox(state_dir)
    known = {record["archive_id"] for record in outbox}
    outbox += [record for record in result["archive"] if record["archive_id"] not in known]
    result["report"]["archive"]["outbox"] = len(outbox)
    report["lifecycle"] = result["report"]
    report["snapshot_jobs"] = len(result["jobs"])
    _report(report, report_path)
    lines = lifecycle.summary_lines(report)
    for line in lines:
        logger.info("lifecycle: %s", line)
    jobs = sorted(result["jobs"], key=lambda job: job.get("posted_at") or job.get("updated_at", ""), reverse=True)
    # Only offline runs need this: an online run already stopped above unless this run's feed gave
    # recent records, and a recent listing seen in this run's feed is never closed.
    if offline and not jobs and existing:
        raise RuntimeError("Every listing would close; refusing to write an empty snapshot")
    logger.info("Prepared %s recent jobs (%s incoming records)", len(jobs), len(incoming))
    # --test still writes the --report file, but no snapshot, tombstone, state or outbox file.
    if not test_mode:
        _step_summary(lines)
        # Order matters: the archive outbox first (never lose a closed record), the snapshot last.
        lifecycle.write_outbox(outbox, state_dir)
        lifecycle.save_closed(result["tombstones"], now, closed_file)
        state["last_run_at"] = now.isoformat()
        lifecycle.save_state(state, state_dir)
        save_jobs(jobs)
    return jobs


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    parser = argparse.ArgumentParser(description="DevJobs feed aggregator")
    parser.add_argument("--test", action="store_true", help="Fetch and validate without changing the snapshot")
    parser.add_argument("--source", action="append", choices=list(SOURCES), help="Run selected source(s); repeat to combine")
    parser.add_argument("--max-pages", type=int, choices=range(1, 51), default=DEFAULT_MAX_PAGES, metavar="1-50", help="Page budget per paginated source (default: 10)")
    parser.add_argument("--report", type=Path, help="Write a JSON source-health and data-coverage report")
    parser.add_argument("--list-sources", action="store_true", help="Print configured sources and exit")
    checks = parser.add_mutually_exclusive_group()
    checks.add_argument("--link-checks", dest="link_checks", action="store_true", default=None,
                        help="Verify listing pages at the source (default: on, off with --test)")
    checks.add_argument("--no-link-checks", dest="link_checks", action="store_false",
                        help="Skip link checks (also: DEVJOBS_LINK_CHECKS=off)")
    parser.add_argument("--link-check-budget", type=int, default=LINK_CHECK_BUDGET, metavar="N",
                        help=f"Maximum link-check requests per run (default: {LINK_CHECK_BUDGET})")
    parser.add_argument("--link-check-seconds", type=int, default=LINK_CHECK_TIME_LIMIT_SECONDS, metavar="S",
                        help=f"Link-check time cap per run (default: {LINK_CHECK_TIME_LIMIT_SECONDS})")
    parser.add_argument("--no-link-check-source", action="append", default=[], choices=list(SOURCES), metavar="SOURCE",
                        help="Disable link checks for one source; repeat to combine")
    parser.add_argument("--offline", action="store_true",
                        help="No network: apply only age/expiry closures and tombstone pruning")
    parser.add_argument("--now", help="Clock override (ISO 8601) for --offline dry runs")
    parser.add_argument("--jobs-file", type=Path, help="Snapshot path (default: src/lib/jobs.json)")
    parser.add_argument("--closed-file", type=Path, help="Tombstone path (default: src/lib/closed-jobs.json)")
    parser.add_argument("--state-dir", type=Path, help="Lifecycle state directory (default: agent/state)")
    args = parser.parse_args()
    if args.list_sources:
        print("\n".join(SOURCES))
    else:
        if args.now and not args.offline:
            parser.error("--now is only allowed with --offline")
        # The environment switch wins over --link-checks.
        if os.environ.get("DEVJOBS_LINK_CHECKS", "").lower() in {"0", "off", "false", "no"}:
            args.link_checks = False
        if args.jobs_file:
            # Rebinds the module global that load_existing_jobs and save_jobs read. This works because
            # this block runs as module code of __main__ (python -m agent.main); importers keep the
            # default path.
            JOBS_FILE = args.jobs_file.resolve()
        clock = datetime.fromisoformat(args.now.replace("Z", "+00:00")) if args.now else None
        if clock and clock.tzinfo is None:
            parser.error("--now needs a time zone, e.g. 2026-12-20T00:00:00Z")
        process_all_jobs(test_mode=args.test, sources=args.source, max_pages=args.max_pages, report_path=args.report,
                         link_checks=args.link_checks, link_check_budget=args.link_check_budget,
                         link_check_seconds=args.link_check_seconds, disabled_checks=args.no_link_check_source,
                         offline=args.offline, now=clock, closed_file=args.closed_file, state_dir=args.state_dir)
