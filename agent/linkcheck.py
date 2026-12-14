"""Polite verification of listing pages at the source.

Each run checks a bounded batch of listing URLs and classifies every answer:

- ``gone``: a definitive closed signal (HTTP 404/410, or a source-specific marker verified by hand,
  such as We Work Remotely redirecting closed listings to its home page);
- ``open``: HTTP 200 at a source whose closed pages were verified to answer differently;
- ``live``: HTTP 200 at a source where that was not verified (the page exists, nothing more);
- ``unknown``: anything else (403, 429, 5xx, other redirects, timeouts). Never closes a listing.

Politeness: robots.txt is fetched once per host per run and obeyed (an unreachable or refusing
robots.txt means no checks on that host this run); at most one request per
``LINK_CHECK_HOST_INTERVAL_SECONDS`` per host (or the host's Crawl-delay when longer); a global
request budget and wall-clock cap; hosts that refuse repeatedly are left alone for
``HOST_BACKOFF_HOURS`` (persisted between runs). Redirects are never followed blindly.
"""
# Called from lifecycle.run_lifecycle (step 3). This module only requests and classifies; strike
# counting and closing live in lifecycle.py. Listing pages are requested as streams and their
# bodies are never read: status and headers decide. A LinkChecker is built fresh for each run;
# only hosts_state (the back-offs) carries over, through agent/state/lifecycle.json.
import logging
import time
from collections import Counter, defaultdict, deque
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
from urllib.parse import urljoin, urlsplit

import httpx

from agent import config
from agent.robots import Robots

logger = logging.getLogger(__name__)

REFUSALS = {403, 429, 503}  # answers that count toward backing off a host
MAX_REDIRECT_HOPS = 2


# www.example.com and example.com count as the same site when judging redirects.
def _bare(host):
    host = (host or "").lower()
    return host[4:] if host.startswith("www.") else host


def _retry_after(value, now):
    if not value:
        return 0
    try:
        return max(0.0, float(value))
    except ValueError:
        try:
            return max(0.0, (parsedate_to_datetime(value) - now).total_seconds())
        except (TypeError, ValueError, OverflowError):
            return 0


class LinkChecker:
    def __init__(self, *, now, hosts_state=None, transport=None, sleep=time.sleep, clock=time.monotonic,
                 budget=config.LINK_CHECK_BUDGET, time_limit=config.LINK_CHECK_TIME_LIMIT_SECONDS,
                 interval=config.LINK_CHECK_HOST_INTERVAL_SECONDS, timeout=config.LINK_CHECK_TIMEOUT_SECONDS,
                 refusal_limit=config.HOST_REFUSAL_LIMIT, error_limit=config.HOST_ERROR_LIMIT,
                 backoff_hours=config.HOST_BACKOFF_HOURS):
        self.now = now
        self.hosts_state = hosts_state if hosts_state is not None else {}
        self.transport = transport
        self.sleep, self.clock = sleep, clock
        self.budget, self.time_limit, self.interval, self.timeout = budget, time_limit, interval, timeout
        self.refusal_limit, self.error_limit, self.backoff_hours = refusal_limit, error_limit, backoff_hours
        self.requests = 0
        self.robots_fetches = 0
        self.robots = {}
        self.robots_status = {}
        self.next_slot = defaultdict(float)
        self.refusals = Counter()
        self.errors = Counter()
        self.stopped_hosts = {}
        self.request_log = []  # (host, monotonic start) for tests and the report
        self.controls = {}  # host -> "outcome:signal" of its control request

    # -- host state ---------------------------------------------------------------------------
    def backed_off(self, host):
        until = (self.hosts_state.get(host) or {}).get("backoff_until")
        try:
            return bool(until) and datetime.fromisoformat(until) > self.now
        except ValueError:
            return False

    # Waits the longer of backoff_hours and Retry-After. hosts_state is persisted by main.py.
    def _back_off(self, host, reason, seconds=0):
        until = self.now + timedelta(seconds=max(seconds, self.backoff_hours * 3600))
        self.hosts_state[host] = {"backoff_until": until.isoformat(), "reason": reason}
        self.stopped_hosts[host] = f"backed off until {until.isoformat()} ({reason})"
        logger.warning("Link checks: backing off %s until %s (%s)", host, until.isoformat(), reason)

    # One 429 backs off at once; 403/503 or a Cloudflare challenge only after refusal_limit in a row.
    # _classify resets the count on any other HTTP answer.
    def _refused(self, host, status, retry_after):
        self.refusals[host] += 1
        if status == 429:
            self._back_off(host, "429 Too Many Requests", retry_after)
        elif self.refusals[host] >= self.refusal_limit:
            self._back_off(host, f"{self.refusals[host]} consecutive refusals (last {status})", retry_after)

    # -- requests -----------------------------------------------------------------------------
    def _wait_for(self, host):
        delay = self.next_slot[host] - self.clock()
        if delay > 0:
            self.sleep(delay)

    def _get(self, client, host, url):
        """One paced GET. Returns (status, location, headers) or (None, error, {})."""
        self._wait_for(host)
        start = self.clock()
        robots = self.robots.get(host)
        # Reserve the host's next slot: the longer of interval and Crawl-delay (capped at 60 s).
        delay = robots.crawl_delay if robots and robots.crawl_delay else 0
        self.next_slot[host] = start + max(self.interval, min(delay, 60))
        self.requests += 1
        self.request_log.append((host, start))
        try:
            # Leaving the stream unread means the page body is never downloaded.
            with client.stream("GET", url) as response:
                return response.status_code, response.headers.get("location"), response.headers
        except httpx.HTTPError as exc:
            return None, type(exc).__name__, {}

    # -- classification -----------------------------------------------------------------------
    def _classify(self, client, host, url, policy):
        """Returns (outcome, signal)."""
        # Redirects: to another site or to non-https is unknown; to the site root is gone only where the
        # source was verified to redirect closed listings there; a www/bare host switch is unknown; other
        # same-host redirects are followed up to MAX_REDIRECT_HOPS, each hop rechecked against robots.txt.
        current = url
        for _hop in range(MAX_REDIRECT_HOPS + 1):
            if not self.robots[host].allowed(current):
                return "robots", "disallowed"
            status, location, headers = self._get(client, host, current)
            if status is None:
                self.errors[host] += 1
                if self.errors[host] >= self.error_limit:
                    self.stopped_hosts[host] = f"{self.errors[host]} consecutive network errors"
                return "unknown", location
            self.errors[host] = 0  # any HTTP answer resets the network-error streak
            if status in REFUSALS or headers.get("cf-mitigated"):
                self._refused(host, status, _retry_after(headers.get("retry-after"), self.now))
                return "unknown", str(status)
            self.refusals[host] = 0
            if status in {404, 410}:
                return "gone", str(status)
            if status == 200:
                return ("open" if policy.get("confirms_open") else "live"), "200"
            if status in {301, 302, 303, 307, 308} and location:
                target = urljoin(current, location)
                parts = urlsplit(target)
                if _bare(parts.hostname) != _bare(host) or parts.scheme != "https":
                    return "unknown", "redirect_offsite"
                if policy.get("closed_redirect_to_root") and parts.path in {"", "/"} and not parts.query:
                    return "gone", "redirect_root"
                if parts.hostname.lower() != host:
                    return "unknown", "redirect_host"
                current = target
                if self._exhausted():
                    return "unknown", "budget"
                continue
            return "unknown", str(status)
        return "unknown", "too_many_redirects"

    def _exhausted(self):
        return self.requests >= self.budget or self.clock() - self.started >= self.time_limit

    # -- run ----------------------------------------------------------------------------------
    def run(self, candidates, controls=None):
        """Check candidates fairly across hosts.

        ``candidates``: iterable of dicts with ``key``, ``url``, ``source``, ``policy`` in priority
        order. Returns (results, stats); each result is the candidate plus ``outcome``/``signal``.

        ``controls``: host -> URL of a listing seen in this run's feed, i.e. known to be open. It is
        requested once, before the host's candidates. If it answers "gone" (404, 410, a closed
        marker), the host is answering "gone" for open listings (a URL scheme change, an outage
        page, a bot block), so nothing on that host is checked this run and no strike is recorded.
        Without this, a host-wide fault closes every checked listing two runs later: link checks
        reach at most the request budget per run, far below the global mass-closure guard.
        """
        queues = defaultdict(deque)
        for item in candidates:
            host = (urlsplit(item["url"]).hostname or "").lower()
            if urlsplit(item["url"]).scheme == "https" and host in [h.lower() for h in item["policy"].get("hosts", [])]:
                queues[host].append({**item, "host": host})
        results, skipped = [], Counter()
        for host in list(queues):
            if self.backed_off(host):
                skipped[f"{host}: backed off"] += len(queues.pop(host))
        self.started = self.clock()
        stop_reason = "done"
        client = httpx.Client(
            headers={"User-Agent": config.USER_AGENT, "Accept": "text/html,application/xhtml+xml"},
            timeout=httpx.Timeout(self.timeout, connect=min(5, self.timeout)), follow_redirects=False,
            transport=self.transport,
        )
        try:
            while queues:
                if self.requests >= self.budget:
                    stop_reason = "budget"
                    break
                if self.clock() - self.started >= self.time_limit:
                    stop_reason = "time"
                    break
                # Take the host whose next slot comes first, so hosts interleave while each waits
                # out its own interval.
                host = min(queues, key=lambda name: self.next_slot[name])
                if host in self.stopped_hosts:
                    skipped[f"{host}: {self.stopped_hosts[host]}"] += len(queues.pop(host))
                    continue
                # A host's first turn only fetches robots.txt; its listings come on later turns.
                if host not in self.robots:
                    self._fetch_robots(client, host)
                    continue
                if controls and host not in self.controls and controls.get(host):
                    outcome, signal = self._classify(client, host, controls[host], queues[host][0]["policy"])
                    self.controls[host] = f"{outcome}:{signal}"
                    if outcome == "gone":
                        self.stopped_hosts[host] = (f"a listing from this run's feed answered {signal}: "
                                                    "host-wide fault assumed, no checks this run")
                        logger.warning("Link checks: %s answered %s for an open listing; skipping the host", host, signal)
                    continue
                item = queues[host].popleft()
                if not queues[host]:
                    del queues[host]
                outcome, signal = self._classify(client, host, item["url"], item["policy"])
                results.append({**item, "outcome": outcome, "signal": signal})
            for host, queue in queues.items():
                skipped[f"{host}: not reached ({stop_reason})"] += len(queue)
        finally:
            client.close()
        by_outcome = Counter(result["outcome"] for result in results)
        by_source = defaultdict(Counter)
        for result in results:
            by_source[result["source"]][result["outcome"]] += 1
        stats = {
            "requests": self.requests, "robots_fetches": self.robots_fetches, "checked": len(results),
            "by_outcome": dict(by_outcome), "by_source": {k: dict(v) for k, v in by_source.items()},
            "by_signal": dict(Counter(f"{r['outcome']}:{r['signal']}" for r in results)),
            "stopped": stop_reason, "seconds": round(self.clock() - self.started, 1),
            "robots": dict(self.robots_status), "hosts_stopped": dict(self.stopped_hosts),
            "not_checked": dict(skipped), "controls": dict(self.controls),
        }
        return results, stats

    def _fetch_robots(self, client, host):
        """robots.txt needs its body, so it is read in full (bounded to 512 KiB)."""
        self.robots_fetches += 1
        self._wait_for(host)
        start = self.clock()
        self.next_slot[host] = start + self.interval
        self.requests += 1
        self.request_log.append((host, start))
        # 200: parse it. A 4xx other than 401/403/429: no robots.txt, everything allowed. Anything
        # else (401, 403, 429, 5xx, a network error, or a redirect, which this client does not
        # follow): nothing is checked on this host this run.
        status, headers, text = None, {}, ""
        try:
            with client.stream("GET", f"https://{host}/robots.txt") as response:
                status, headers = response.status_code, response.headers
                if status == 200:
                    body = b""
                    for chunk in response.iter_bytes():
                        body += chunk
                        if len(body) > 512 * 1024:
                            break
                    text = body.decode("utf-8", "replace")
        except httpx.HTTPError as exc:
            status = None
            self.robots_status[host] = f"unavailable ({type(exc).__name__}): no checks this run"
        if status == 200:
            self.robots[host] = Robots.parse(text)
            self.robots_status[host] = "ok"
            delay = self.robots[host].crawl_delay
            if delay:
                self.next_slot[host] = start + max(self.interval, min(delay, 60))
        elif status is not None and 400 <= status < 500 and status not in {401, 403, 429}:
            self.robots[host] = Robots(allow_all=True)
            self.robots_status[host] = f"absent ({status}): all allowed"
        else:
            self.robots[host] = Robots(deny_all=True)
            self.robots_status.setdefault(host, f"unavailable ({status}): no checks this run")
            if status in REFUSALS:
                self._refused(host, status, _retry_after(headers.get("retry-after"), self.now))
            # Nothing can be checked on this host this run.
            self.stopped_hosts.setdefault(host, f"robots.txt {self.robots_status[host]}")
