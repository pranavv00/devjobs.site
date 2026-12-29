"""Listing lifecycle: closures, link checks, guards, tombstones and the archive (no network)."""
import gzip
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import httpx

from agent import archive, lifecycle
from agent.linkcheck import LinkChecker
from agent.main import merge_jobs, process_all_jobs
from agent.robots import Robots

NOW = datetime(2026, 12, 11, 0, 5, tzinfo=timezone.utc)
ROBOTS_OK = "User-agent: *\nDisallow: /private/\n"


def job(n, source="Jobicy", host="jobicy.com", days_old=10, seen_hours_ago=72, **extra):
    posted = NOW - timedelta(days=days_old)
    seen = NOW - timedelta(hours=seen_hours_ago)
    record = {
        "title": f"Backend engineer {n}", "company": f"Company {n}", "url": f"https://{host}/jobs/{n}-role",
        "source": source, "source_id": str(n), "description": "<p>Build things.</p>",
        "posted_at": posted.isoformat(), "first_seen_at": posted.isoformat(), "last_seen_at": seen.isoformat(),
        "tags": ["python"], "categories": ["Engineering"],
    }
    record.update(extra)
    return record


class FakeTime:
    """Monotonic clock that only moves when the code under test sleeps (or a request takes time)."""

    def __init__(self):
        self.t = 1000.0
        self.slept = []

    def clock(self):
        return self.t

    def sleep(self, seconds):
        self.slept.append(seconds)
        self.t += seconds


def transport(pages, robots=ROBOTS_OK, log=None, latency=0.2, fake=None):
    """`pages`: path -> status or (status, headers). robots: text, or an int status."""
    def handler(request):
        if log is not None:
            log.append((request.url.host, request.url.path, fake.t if fake else None))
        if fake:
            fake.t += latency
        if request.url.path == "/robots.txt":
            if isinstance(robots, int):
                return httpx.Response(robots)
            return httpx.Response(200, text=robots)
        value = pages.get(request.url.path, 200)
        status, headers = value if isinstance(value, tuple) else (value, {})
        return httpx.Response(status, headers=headers, text="page")
    return httpx.MockTransport(handler)


def checker(pages, now=NOW, robots=ROBOTS_OK, hosts_state=None, log=None, **options):
    fake = FakeTime()
    instance = LinkChecker(now=now, hosts_state=hosts_state if hosts_state is not None else {},
                           transport=transport(pages, robots, log, fake=fake), sleep=fake.sleep, clock=fake.clock,
                           **options)
    instance.fake = fake
    return instance


def run(existing, incoming=(), now=NOW, pages=None, tombstones=(), report=None, settings=None, **options):
    """One lifecycle pass the way process_all_jobs runs it."""
    merged = merge_jobs(existing, list(incoming), now=now)
    check = checker(pages, now=now, **options) if pages is not None else None
    result = lifecycle.run_lifecycle(existing, merged, list(incoming), report or {}, now, checker=check,
                                     tombstones=list(tombstones), settings=settings)
    result["checker"] = check
    return result


class ClosureReasonTests(unittest.TestCase):
    def test_aged_listing_closes_with_tombstone_and_archive_record(self):
        old = job(1, days_old=31)
        result = run([old, job(2)])
        self.assertEqual([j["source_id"] for j in result["jobs"]], ["2"])
        [tomb] = result["tombstones"]
        self.assertEqual((tomb["reason"], tomb["evidence"]), ("aged", "age_limit"))
        self.assertNotIn("description", tomb)
        self.assertEqual(tomb["expires_at"], (NOW + timedelta(days=30)).isoformat())
        [record] = result["archive"]
        self.assertEqual(record["reason"], "aged")
        self.assertEqual(record["job"]["description"], "<p>Build things.</p>")
        self.assertEqual(record["archive_id"], tomb["archive_id"])
        self.assertEqual(result["report"]["closed"]["by_reason"], {"aged": 1, "expired": 0, "removed": 0})

    def test_expired_listing_closes_as_expired(self):
        expired = job(1, source="Himalayas", host="himalayas.app", valid_through=(NOW - timedelta(hours=1)).isoformat())
        result = run([expired])
        self.assertEqual(result["jobs"], [])
        self.assertEqual(result["tombstones"][0]["reason"], "expired")
        self.assertEqual(result["tombstones"][0]["evidence"], "valid_through")

    def test_removed_after_two_definitive_checks_on_different_runs(self):
        listing = job(1)
        first = run([listing], pages={"/jobs/1-role": 410})
        self.assertEqual(len(first["jobs"]), 1, "one strike never closes")
        self.assertEqual(first["jobs"][0]["link_check"]["strikes"], 1)
        later = NOW + timedelta(hours=12)
        second = run(first["jobs"], now=later, pages={"/jobs/1-role": 410})
        self.assertEqual(second["jobs"], [])
        [tomb] = second["tombstones"]
        self.assertEqual((tomb["reason"], tomb["evidence"]), ("removed", "link_check:410"))
        self.assertEqual(second["report"]["closed"]["by_source"], {"Jobicy": {"removed": 1}})


class TwoStrikeTests(unittest.TestCase):
    def test_strikes_too_close_together_do_not_count_twice(self):
        settings = lifecycle.Settings(recheck_hours=0, strike_gap_hours=6)
        first = run([job(1)], pages={"/jobs/1-role": 404}, settings=settings)
        soon = run(first["jobs"], now=NOW + timedelta(hours=1), pages={"/jobs/1-role": 404}, settings=settings)
        self.assertEqual(len(soon["jobs"]), 1)
        self.assertEqual(soon["jobs"][0]["link_check"]["strikes"], 1)

    def test_listing_is_not_rechecked_within_the_recheck_interval(self):
        first = run([job(1)], pages={"/jobs/1-role": 404})
        again = run(first["jobs"], now=NOW + timedelta(hours=2), pages={"/jobs/1-role": 404})
        self.assertEqual(again["report"]["link_checks"]["queued"], 0)
        self.assertEqual(again["checker"].requests, 0)

    def test_open_page_resets_strikes_and_confirms_open(self):
        first = run([job(1)], pages={"/jobs/1-role": 410})
        later = NOW + timedelta(hours=12)
        second = run(first["jobs"], now=later, pages={"/jobs/1-role": 200})
        [listing] = second["jobs"]
        self.assertEqual(listing["link_check"]["strikes"], 0)
        self.assertEqual(listing["last_confirmed_open"], later.isoformat())

    def test_reappearing_in_feed_after_a_strike_resets_it(self):
        first = run([job(1)], pages={"/jobs/1-role": 410})
        later = NOW + timedelta(hours=12)
        seen_again = {**job(1), "last_seen_at": later.isoformat()}
        second = run(first["jobs"], incoming=[seen_again], now=later, pages={})
        [listing] = second["jobs"]
        self.assertEqual(listing["link_check"]["strikes"], 0)
        self.assertEqual(listing["last_confirmed_open"], later.isoformat())
        self.assertEqual(second["report"]["link_checks"]["queued"], 0, "a listing seen in the feed is not checked")
        third = run(second["jobs"], now=later + timedelta(hours=40), pages={"/jobs/1-role": 410})
        self.assertEqual(len(third["jobs"]), 1, "the strike count started again from zero")


class UnknownResponseTests(unittest.TestCase):
    def test_unknown_answers_never_close(self):
        answers = [403, 429, 500, 502, 503, 401, (302, {"location": "https://elsewhere.example/x"}), 200]
        jobs = [job(1)]
        for step, answer in enumerate(answers):
            result = run(jobs, now=NOW + timedelta(hours=12 * step), pages={"/jobs/1-role": answer})
            jobs = result["jobs"]
            self.assertEqual(len(jobs), 1, f"closed after {answer}")
            self.assertFalse(jobs[0]["link_check"].get("strikes"))

    def test_timeouts_are_unknown(self):
        def handler(request):
            if request.url.path == "/robots.txt":
                return httpx.Response(200, text="")
            raise httpx.ReadTimeout("slow", request=request)
        fake = FakeTime()
        check = LinkChecker(now=NOW, transport=httpx.MockTransport(handler), sleep=fake.sleep, clock=fake.clock)
        merged = merge_jobs([job(1)], [], now=NOW)
        result = lifecycle.run_lifecycle([job(1)], merged, [], {}, NOW, checker=check)
        self.assertEqual(result["report"]["link_checks"]["by_outcome"], {"unknown": 1})
        self.assertEqual(len(result["jobs"]), 1)

    def test_live_page_without_verified_marker_does_not_confirm_open(self):
        listing = job(1, source="RemoteOK", host="remoteok.com")
        result = run([listing], pages={"/jobs/1-role": 200})
        self.assertEqual(result["report"]["link_checks"]["by_outcome"], {"live": 1})
        self.assertEqual(result["jobs"][0]["last_confirmed_open"], listing["last_seen_at"])

    def test_wwr_redirect_to_home_is_a_closed_marker_but_other_redirects_are_not(self):
        wwr = dict(source="WeWorkRemotely", host="weworkremotely.com")
        home = (301, {"location": "https://weworkremotely.com/"})
        result = run([job(1, **wwr), job(2, **wwr)], pages={
            "/jobs/1-role": home, "/jobs/2-role": (301, {"location": "/categories/remote-programming-jobs"})})
        signals = result["report"]["link_checks"]["by_signal"]
        self.assertEqual(signals.get("gone:redirect_root"), 1)
        self.assertEqual(result["report"]["link_checks"]["by_outcome"].get("gone"), 1)
        # The same-host redirect is followed once: the category page answers 200.
        self.assertEqual(result["report"]["link_checks"]["by_outcome"].get("open"), 1)
        jobicy = run([job(3)], pages={"/jobs/3-role": home})
        self.assertEqual(jobicy["report"]["link_checks"]["by_outcome"], {"unknown": 1})

    def test_disabled_sources_and_foreign_hosts_are_never_requested(self):
        log = []
        himalayas = job(1, source="Himalayas", host="himalayas.app")
        foreign = job(2, host="ats.example.com")
        result = run([himalayas, foreign], pages={}, log=log)
        self.assertEqual(log, [])
        self.assertEqual(result["report"]["link_checks"]["checked"], 0)
        check = run([job(3)], pages={}, log=log, settings=lifecycle.Settings(disabled_sources=("Jobicy",)))
        self.assertEqual(check["report"]["link_checks"]["queued"], 0)


class RobotsTests(unittest.TestCase):
    def test_parser_supports_wildcards_and_longest_match(self):
        robots = Robots.parse("User-agent: *\nDisallow: /jobs/*?page=\nDisallow: /go/\nAllow: /go/ok\n"
                              "Disallow: /feed$\n\nUser-agent: GPTBot\nDisallow: /\n")
        self.assertTrue(robots.allowed("https://x.test/jobs/1"))
        self.assertFalse(robots.allowed("https://x.test/jobs/1?page=2"))
        self.assertFalse(robots.allowed("https://x.test/go/away"))
        self.assertTrue(robots.allowed("https://x.test/go/ok"))
        self.assertFalse(robots.allowed("https://x.test/feed"))
        self.assertTrue(robots.allowed("https://x.test/feed/more"))
        self.assertEqual(Robots.parse("User-agent: *\nCrawl-delay: 5\nDisallow:\n").crawl_delay, 5)

    def test_disallowed_paths_are_never_requested(self):
        log = []
        result = run([job(1)], pages={}, robots="User-agent: *\nDisallow: /jobs/\n", log=log)
        self.assertEqual([path for _, path, _ in log], ["/robots.txt"])
        self.assertEqual(result["report"]["link_checks"]["by_outcome"], {"robots": 1})
        self.assertNotIn("link_check", result["jobs"][0])

    def test_refused_or_failing_robots_means_no_checks_on_that_host(self):
        for status in (403, 500):
            log = []
            result = run([job(1), job(2)], pages={}, robots=status, log=log)
            self.assertEqual([path for _, path, _ in log], ["/robots.txt"], status)
            self.assertEqual(result["report"]["link_checks"]["checked"], 0)

    def test_missing_robots_allows_checks(self):
        result = run([job(1)], pages={"/jobs/1-role": 410}, robots=404)
        self.assertEqual(result["report"]["link_checks"]["by_outcome"], {"gone": 1})


class PolitenessTests(unittest.TestCase):
    def test_one_request_per_second_per_host_and_hosts_interleave(self):
        log = []
        jobs = [job(n) for n in range(5)] + [job(10 + n, source="Arbeitnow", host="www.arbeitnow.com") for n in range(5)]
        result = run(jobs, pages={}, log=log)
        self.assertEqual(result["report"]["link_checks"]["checked"], 10)
        by_host = {}
        for host, _path, at in log:
            by_host.setdefault(host, []).append(at)
        for host, times in by_host.items():
            gaps = [b - a for a, b in zip(times, times[1:])]
            self.assertTrue(all(gap >= 1.0 for gap in gaps), (host, gaps))
        hosts = [host for host, _, _ in log]
        self.assertNotEqual(hosts[:6], [hosts[0]] * 6, "hosts are interleaved, not drained one by one")

    def test_crawl_delay_is_respected(self):
        log = []
        run([job(n) for n in range(3)], pages={}, log=log, robots="User-agent: *\nCrawl-delay: 4\n")
        times = [at for _, path, at in log]
        self.assertTrue(all(b - a >= 4 for a, b in zip(times, times[1:])), times)

    def test_budget_and_time_cap(self):
        jobs = [job(n) for n in range(50)]
        budget = run(jobs, pages={}, budget=11)
        self.assertEqual(budget["checker"].requests, 11)  # robots.txt + 10 pages
        self.assertEqual(budget["report"]["link_checks"]["stopped"], "budget")
        capped = run(jobs, pages={}, time_limit=5)
        self.assertEqual(capped["report"]["link_checks"]["stopped"], "time")
        self.assertLessEqual(capped["checker"].requests, 7)

    def test_longest_unconfirmed_first_and_strike_one_before_others(self):
        jobs = [job(1, seen_hours_ago=30), job(2, seen_hours_ago=300), job(3, seen_hours_ago=100)]
        log = []
        run(jobs, pages={}, log=log, budget=3)
        self.assertEqual([path for _, path, _ in log], ["/robots.txt", "/jobs/2-role", "/jobs/3-role"])
        struck = {**job(1, seen_hours_ago=30), "link_check": {"strikes": 1, "last_at": (NOW - timedelta(hours=12)).isoformat(),
                                                             "strike_at": (NOW - timedelta(hours=12)).isoformat()}}
        log.clear()
        run([job(2, seen_hours_ago=300), struck], pages={}, log=log, budget=2)
        self.assertEqual([path for _, path, _ in log], ["/robots.txt", "/jobs/1-role"])

    def test_recently_confirmed_listings_are_not_checked(self):
        result = run([job(1, seen_hours_ago=5)], pages={})
        self.assertEqual(result["report"]["link_checks"]["queued"], 0)

    def test_refusing_host_is_backed_off_and_skipped_next_run(self):
        hosts = {}
        jobs = [job(n) for n in range(10)]
        first = run(jobs, pages={f"/jobs/{n}-role": 403 for n in range(10)}, hosts_state=hosts)
        self.assertEqual(first["checker"].requests, 1 + 3, "robots.txt then three refusals")
        self.assertIn("jobicy.com", hosts)
        self.assertGreater(datetime.fromisoformat(hosts["jobicy.com"]["backoff_until"]), NOW + timedelta(hours=23))
        log = []
        second = run(first["jobs"], now=NOW + timedelta(hours=12), pages={}, hosts_state=hosts, log=log)
        self.assertEqual(log, [])
        self.assertEqual(second["checker"].requests, 0)
        third = run(first["jobs"], now=NOW + timedelta(hours=25), pages={}, hosts_state=hosts)
        self.assertGreater(third["checker"].requests, 0, "back-off expires")

    def test_429_backs_off_immediately_honouring_retry_after(self):
        hosts = {}
        jobs = [job(n) for n in range(5)]
        result = run(jobs, pages={"/jobs/0-role": (429, {"retry-after": str(3 * 86400)})}, hosts_state=hosts)
        self.assertEqual(result["checker"].requests, 2)
        self.assertGreaterEqual(datetime.fromisoformat(hosts["jobicy.com"]["backoff_until"]), NOW + timedelta(days=3))


class GuardTests(unittest.TestCase):
    def test_mass_closure_guard_blocks_removals_but_not_age_or_expiry(self):
        struck = {"strikes": 1, "last_at": (NOW - timedelta(hours=12)).isoformat(),
                  "strike_at": (NOW - timedelta(hours=12)).isoformat()}
        jobs = [{**job(n), "link_check": dict(struck)} for n in range(12)] + [job(100 + n) for n in range(20)]
        jobs.append(job(99, days_old=40))
        gone = {f"/jobs/{n}-role": 410 for n in range(12)}
        result = run(jobs, pages=gone)
        guard = result["report"]["guard"]
        self.assertTrue(guard["tripped"])
        self.assertEqual(guard["candidates"], 12)
        self.assertEqual(result["report"]["closed"]["by_reason"], {"aged": 1, "expired": 0, "removed": 0})
        self.assertEqual(len(result["jobs"]), 32)
        withheld = [j for j in result["jobs"] if int(j["source_id"]) < 12]
        self.assertEqual([j["link_check"]["strikes"] for j in withheld], [2] * 12, "evidence is kept for the next run")
        self.assertIn("GUARD TRIPPED", "\n".join(lifecycle.summary_lines({"lifecycle": result["report"]})))
        relaxed = run(jobs, pages=gone, settings=lifecycle.Settings(guard_share=0.5))
        self.assertEqual(relaxed["report"]["closed"]["by_reason"]["removed"], 12)

    def test_host_answering_gone_for_an_open_listing_closes_nothing(self):
        # A source changes its URL scheme (or serves 404 to our User-Agent): every listing page,
        # open or not, answers 404. The budget caps each run far below the global guard's share,
        # so only a check against a listing the feed just listed can tell the host is broken.
        unseen = [job(n) for n in range(30)]
        others = [job(200 + n, source="Himalayas", host="himalayas.app") for n in range(200)]
        fresh = job(999, days_old=1, seen_hours_ago=0)
        everything_404 = {f"/jobs/{n}-role": 404 for n in [*range(30), 999]}
        first = run([*unseen, *others, fresh], incoming=[fresh], pages=everything_404)
        self.assertEqual(first["report"]["link_checks"]["controls"], {"jobicy.com": "gone:404"})
        self.assertEqual(first["report"]["link_checks"]["checked"], 0)
        later = NOW + timedelta(hours=12)
        fresh_later = {**fresh, "last_seen_at": later.isoformat()}
        second = run(first["jobs"], incoming=[fresh_later], now=later, pages=everything_404)
        self.assertEqual(second["report"]["closed"]["by_reason"]["removed"], 0)
        self.assertEqual(len(second["jobs"]), 231)
        self.assertFalse(any(j.get("link_check", {}).get("strikes") for j in second["jobs"]))

    def test_control_listing_open_lets_checks_proceed(self):
        fresh = job(999, days_old=1, seen_hours_ago=0)
        result = run([job(1), fresh], incoming=[fresh], pages={"/jobs/1-role": 410})
        self.assertEqual(result["report"]["link_checks"]["controls"], {"jobicy.com": "open:200"})
        [checked] = [j for j in result["jobs"] if j["source_id"] == "1"]
        self.assertEqual(checked["link_check"]["strikes"], 1)

    def test_guard_ignores_tiny_numbers(self):
        struck = {"strikes": 1, "strike_at": (NOW - timedelta(hours=12)).isoformat(),
                  "last_at": (NOW - timedelta(hours=12)).isoformat()}
        result = run([{**job(1), "link_check": struck}, job(2)], pages={"/jobs/1-role": 410})
        self.assertFalse(result["report"]["guard"]["tripped"])
        self.assertEqual(result["report"]["closed"]["by_reason"]["removed"], 1)


class AbsenceTests(unittest.TestCase):
    def wwr(self, n, **extra):
        return job(n, source="WeWorkRemotely", host="weworkremotely.com", **extra)

    def test_complete_feed_absence_closes_after_two_healthy_runs(self):
        healthy = {"WeWorkRemotely": {"status": "ok"}}
        listed = [self.wwr(n, days_old=5) for n in range(20)]
        missing = self.wwr(99, days_old=3)
        runs = [NOW, NOW + timedelta(hours=12), NOW + timedelta(hours=24)]
        jobs, closed_at = listed + [missing], {}
        for step, now in enumerate(runs):
            incoming = [{**j, "last_seen_at": now.isoformat()} for j in listed]
            result = run(jobs, incoming=incoming, now=now, report=healthy)
            jobs = result["jobs"]
            closed_at.update({t["source_id"]: (step, t["evidence"]) for t in result["tombstones"]})
            if step == 0:
                self.assertEqual(next(j for j in jobs if j["source_id"] == "99")["feed_misses"], 1)
        self.assertNotIn("99", [j["source_id"] for j in jobs])
        self.assertEqual(closed_at, {"99": (1, "feed_absence")})

    def test_unhealthy_runs_and_listings_outside_the_window_do_not_count(self):
        listed = [self.wwr(n, days_old=2) for n in range(20)]
        older = self.wwr(98, days_old=20)  # older than anything the feed returned this run
        jobs = listed + [older, self.wwr(99, days_old=1)]
        for step in range(4):
            now = NOW + timedelta(hours=12 * step)
            incoming = [{**j, "last_seen_at": now.isoformat()} for j in listed]
            result = run(jobs, incoming=incoming, now=now, report={"WeWorkRemotely": {"status": "partial"}})
            jobs = result["jobs"]
        self.assertEqual(len(jobs), 22)
        self.assertTrue(all("feed_misses" not in j for j in jobs))

    def test_feed_that_suddenly_drops_many_listings_trips_the_absence_guard(self):
        jobs = [self.wwr(n, days_old=n % 10 + 1) for n in range(40)]
        keep = jobs[:20]
        for step in range(3):
            now = NOW + timedelta(hours=12 * step)
            incoming = [{**j, "last_seen_at": now.isoformat()} for j in keep]
            result = run(jobs, incoming=incoming, now=now, report={"WeWorkRemotely": {"status": "ok"}})
            jobs = result["jobs"]
        self.assertEqual(len(jobs), 40)
        self.assertIn("WeWorkRemotely", result["report"]["absence"]["withheld"])


class TombstoneTests(unittest.TestCase):
    def test_tombstones_are_pruned_after_grace_and_dropped_when_reopened(self):
        first = run([job(1, days_old=31), job(2, days_old=31), job(3)])
        self.assertEqual(len(first["tombstones"]), 2)
        within = run(first["jobs"], now=NOW + timedelta(days=29), tombstones=first["tombstones"])
        self.assertEqual(within["report"]["tombstones"]["pruned"], 0)
        reopened = {**job(2, days_old=1), "last_seen_at": (NOW + timedelta(days=1)).isoformat()}
        back = run(first["jobs"], incoming=[reopened], now=NOW + timedelta(days=1), tombstones=first["tombstones"])
        self.assertEqual(back["report"]["tombstones"]["reopened"], 1)
        self.assertEqual([t["source_id"] for t in back["tombstones"]], ["1"])
        after = run([], now=NOW + timedelta(days=30, minutes=1), tombstones=first["tombstones"])
        self.assertEqual(after["tombstones"], [])
        self.assertEqual(after["report"]["tombstones"]["pruned"], 2)

    def test_closed_file_round_trips(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "closed-jobs.json"
            first = run([job(1, days_old=31)])
            lifecycle.save_closed(first["tombstones"], NOW, path)
            data = json.loads(path.read_text())
            self.assertEqual(data["format"], "devjobs-closed-jobs")
            self.assertEqual(data["grace_days"], 30)
            self.assertEqual(lifecycle.load_closed(path), first["tombstones"])


class ArchiveTests(unittest.TestCase):
    def test_publish_is_idempotent_and_files_are_never_rewritten(self):
        with tempfile.TemporaryDirectory() as directory:
            root, state = Path(directory) / "branch", Path(directory) / "state"
            closed = run([job(n, days_old=31) for n in range(3)])
            lifecycle.write_outbox(closed["archive"], state)
            first = archive.publish(root, lifecycle.read_outbox(state))
            self.assertEqual(first["written"], 3)
            [name] = first["files"]
            self.assertEqual(name, "archive/2026/12/2026-12-11T00.jsonl.gz")
            original = (root / name).read_bytes()
            again = archive.publish(root, lifecycle.read_outbox(state))
            self.assertEqual((again["written"], again["skipped"], again["files"]), (0, 3, []))
            self.assertEqual((root / name).read_bytes(), original)
            # A failed snapshot commit closes the same listings again in a later run: same ids.
            reclosed = run([job(n, days_old=31) for n in range(4)], now=NOW + timedelta(minutes=30))
            later = archive.publish(root, reclosed["archive"])
            self.assertEqual((later["written"], later["skipped"]), (1, 3))
            self.assertEqual(later["files"], ["archive/2026/12/2026-12-11T00-2.jsonl.gz"])
            records = list(archive.read(root))
            self.assertEqual(len(records), 4)
            self.assertEqual(len({r["archive_id"] for r in records}), 4)
            self.assertTrue(all(r["schema"] == "devjobs-archive/1" and r["job"]["description"] for r in records))
            self.assertTrue((root / "README.md").exists())
            with gzip.open(root / name, "rt") as file:
                self.assertEqual(len(file.readlines()), 3)

    def test_bad_archive_batch_cannot_acknowledge_pending_records(self):
        records = run([job(n, days_old=31) for n in range(2)])["archive"]
        for damage in ("missing", "truncated", "wrong_id"):
            with self.subTest(damage=damage), tempfile.TemporaryDirectory() as directory:
                root, state = Path(directory) / "branch", Path(directory) / "state"
                lifecycle.write_outbox(records, state)
                outbox = state / lifecycle.OUTBOX_FILE_NAME
                original = outbox.read_bytes()
                [name] = archive.publish(root, records[:1])["files"]
                path = root / name
                if damage == "missing":
                    path.unlink()
                elif damage == "truncated":
                    path.write_bytes(path.read_bytes()[:-4])  # intact JSON, incomplete gzip trailer
                else:
                    path.write_bytes(gzip.compress(json.dumps(records[1]).encode()))
                with self.assertRaises((OSError, EOFError, ValueError)):
                    archive.publish(root, records)
                with self.assertRaises((OSError, EOFError, ValueError)):
                    archive.settle(root, state)
                self.assertEqual(outbox.read_bytes(), original)

    def test_unrelated_batches_are_not_decompressed(self):
        with tempfile.TemporaryDirectory() as directory:
            root, state = Path(directory) / "branch", Path(directory) / "state"
            records = run([job(n, days_old=31) for n in range(2)])["archive"]
            [name] = archive.publish(root, records[:1])["files"]
            (root / name).unlink()
            lifecycle.write_outbox(records[1:], state)
            self.assertEqual(archive.publish(root, records[1:])["written"], 1)
            self.assertEqual(archive.settle(root, state), (1, 0))

    def test_settle_drops_only_archived_records(self):
        with tempfile.TemporaryDirectory() as directory:
            root, state = Path(directory) / "branch", Path(directory) / "state"
            closed = run([job(n, days_old=31) for n in range(3)])
            archive.publish(root, closed["archive"][:2])
            lifecycle.write_outbox(closed["archive"], state)
            self.assertEqual(archive.settle(root, state), (2, 1))
            self.assertEqual(len(lifecycle.read_outbox(state)), 1)
            archive.publish(root, lifecycle.read_outbox(state))
            self.assertEqual(archive.settle(root, state), (1, 0))
            self.assertFalse((state / lifecycle.OUTBOX_FILE_NAME).exists(), "empty outbox leaves no file")


class PipelineTests(unittest.TestCase):
    def test_refresh_writes_snapshot_tombstones_state_and_outbox(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            existing = [job(1, days_old=31), job(2), job(3, days_old=2)]
            fresh = {**job(3, days_old=2), "last_seen_at": NOW.isoformat()}
            saved = []
            with patch("agent.main.load_existing_jobs", return_value=existing), \
                    patch("agent.main.scrape_all_jobs", return_value=[fresh]), \
                    patch("agent.main.save_jobs", side_effect=saved.append):
                process_all_jobs(report_path=folder / "report.json", now=NOW, closed_file=folder / "closed.json",
                                 state_dir=folder / "state", transport=transport({"/jobs/2-role": 410}),
                                 link_check_seconds=60)
            [jobs] = saved
            self.assertEqual(sorted(j["source_id"] for j in jobs), ["2", "3"])
            report = json.loads((folder / "report.json").read_text())["lifecycle"]
            self.assertEqual(report["closed"]["by_reason"]["aged"], 1)
            self.assertEqual(report["link_checks"]["by_outcome"], {"gone": 1})
            self.assertEqual(len(lifecycle.load_closed(folder / "closed.json")), 1)
            self.assertEqual(len(lifecycle.read_outbox(folder / "state")), 1)
            self.assertIn("last_run_at", lifecycle.load_state(folder / "state"))

    def test_dry_run_writes_nothing_and_skips_link_checks(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            fresh = {**job(3, days_old=2), "last_seen_at": NOW.isoformat()}
            with patch("agent.main.load_existing_jobs", return_value=[job(1, days_old=31), job(2)]), \
                    patch("agent.main.scrape_all_jobs", return_value=[fresh]), \
                    patch("agent.main.save_jobs") as save:
                process_all_jobs(test_mode=True, now=NOW, closed_file=folder / "closed.json", state_dir=folder / "state",
                                 report_path=folder / "report.json")
            save.assert_not_called()
            self.assertEqual(sorted(p.name for p in folder.iterdir()), ["report.json"])
            report = json.loads((folder / "report.json").read_text())["lifecycle"]
            self.assertIsNone(report["link_checks"])
            self.assertEqual(report["closed"]["total"], 1)

    def test_empty_scrape_still_preserves_everything(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            with patch("agent.main.load_existing_jobs", return_value=[job(1, days_old=31)]), \
                    patch("agent.main.scrape_all_jobs", return_value=[]), patch("agent.main.save_jobs") as save:
                with self.assertRaises(RuntimeError):
                    process_all_jobs(now=NOW, closed_file=folder / "closed.json", state_dir=folder / "state")
            save.assert_not_called()
            self.assertEqual(list(folder.iterdir()), [])

    def test_offline_run_applies_only_age_and_expiry(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            saved = []
            with patch("agent.main.load_existing_jobs", return_value=[job(1, days_old=31), job(2)]), \
                    patch("agent.main.scrape_all_jobs") as scrape, patch("agent.main.save_jobs", side_effect=saved.append):
                process_all_jobs(offline=True, now=NOW, closed_file=folder / "closed.json", state_dir=folder / "state")
            scrape.assert_not_called()
            self.assertEqual([j["source_id"] for j in saved[0]], ["2"])


if __name__ == "__main__":
    unittest.main()
