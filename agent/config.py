"""Public feed configuration; no paid endpoints or credentials are used."""
# Scraper settings (feeds, link checks, lifecycle), imported by the other agent modules.
WEWORKREMOTELY_URLS = (
    "https://weworkremotely.com/categories/remote-programming-jobs.rss",
    "https://weworkremotely.com/categories/remote-devops-sysadmin-jobs.rss",
)
# Sent on feed and link-check requests. robots.txt groups are matched against the short token
# "devjobs" (robots.PRODUCT_TOKEN), not this full string.
USER_AGENT = "DevJobs/2.0 (+https://www.devjobs.site/about)"
# Page budget per paginated source (Jobicy, Himalayas, Arbeitnow, Arbeitnow UK); the CLI allows 1-50.
DEFAULT_MAX_PAGES = 10
REQUEST_INTERVAL_SECONDS = 1.1  # minimum gap between feed requests to the same host (http.py)
MAX_RESPONSE_BYTES = 20 * 1024 * 1024  # counted after decompression
MAX_DESCRIPTION_CHARACTERS = 60000  # longest cleaned description HTML; see normalize._fit_description
MAX_RETRIES = 2  # retries after the first attempt, so at most 3 requests per feed URL

# ---------------------------------------------------------------------------------------------
# Listing lifecycle (agent/lifecycle.py, agent/linkcheck.py, agent/archive.py; docs/SCRAPER.md).
# The two day counts are shared with the website through agent/lifecycle_policy.json, the single
# place to change them.
import json as _json
from pathlib import Path as _Path

# Read at import time: a missing or malformed file breaks every agent import.
LIFECYCLE_POLICY = _json.loads((_Path(__file__).with_name("lifecycle_policy.json")).read_text(encoding="utf-8"))
MAX_JOB_AGE_DAYS = int(LIFECYCLE_POLICY["max_job_age_days"])
TOMBSTONE_GRACE_DAYS = int(LIFECYCLE_POLICY["tombstone_grace_days"])

# Mass-closure guard: when link checks and feed absence together would close more than this share
# of the open listings in one run, none of those closures are applied (age and expiry still are).
CLOSURE_GUARD_SHARE = 0.25
CLOSURE_GUARD_MIN_COUNT = 10  # below this many removals the share is not meaningful
# Per-source guard for feed absence: a complete feed that suddenly omits more than this share of a
# source's open listings is treated as a broken feed (only when at least the minimum count).
ABSENCE_GUARD_SHARE = 0.25
ABSENCE_GUARD_MIN_COUNT = 10
# A complete-feed listing closes after this many consecutive healthy runs without it, and only
# when it has not been confirmed open for at least ABSENCE_MIN_HOURS.
ABSENCE_RUNS = 2
ABSENCE_MIN_HOURS = 20

# Link checks: a bounded, polite verification of listing pages at windowed sources.
LINK_CHECK_BUDGET = 250                 # requests per run (robots.txt fetches included)
LINK_CHECK_TIME_LIMIT_SECONDS = 180     # wall-clock cap per run
LINK_CHECK_HOST_INTERVAL_SECONDS = 1.1  # never more than one request per second per host
LINK_CHECK_TIMEOUT_SECONDS = 10
LINK_CHECK_MIN_UNSEEN_HOURS = 24        # do not check listings confirmed open in the last day
LINK_CHECK_RECHECK_HOURS = 10           # one check per listing per run at most, spaced by this
LINK_CHECK_STRIKES = 2                  # consecutive definitive "gone" results, on different runs
LINK_CHECK_STRIKE_GAP_HOURS = 6         # minimum spacing between two counted strikes
HOST_REFUSAL_LIMIT = 3                  # consecutive 403/429/503 answers before backing off a host
HOST_BACKOFF_HOURS = 24                 # how long a refusing host is left alone (or Retry-After)
HOST_ERROR_LIMIT = 3                    # consecutive timeouts/network errors: stop host for this run

# Per-source closure evidence (see docs/SCRAPER.md "Listing lifecycle" for the evidence).
# feed:      "complete" when every run sees the source's whole live set (repeated absence means
#            closed), "window" when a run sees only the newest items (absence means nothing).
# link_check: verify listing pages at the source. hosts: listing hosts we may request.
# confirms_open: a 200 page counts as "confirmed open" (only where closed pages were verified to
#            answer differently). closed_redirect_to_root: a redirect to the site's home page is a
#            verified closed marker.
# Keys must match scraper.SOURCES names. A source missing here gets feed "window" and no link
# checks (lifecycle.policy_for).
SOURCE_LIFECYCLE = {
    "WeWorkRemotely": {"feed": "complete", "link_check": True, "hosts": ["weworkremotely.com"],
                       "confirms_open": True, "closed_redirect_to_root": True},
    "Jobicy": {"feed": "window", "link_check": True, "hosts": ["jobicy.com"], "confirms_open": True},
    "Arbeitnow": {"feed": "window", "link_check": True, "hosts": ["www.arbeitnow.com"], "confirms_open": True},
    "Arbeitnow UK": {"feed": "window", "link_check": True, "hosts": ["www.arbeitnow.co.uk"], "confirms_open": False},
    "RemoteOK": {"feed": "window", "link_check": True, "hosts": ["remoteok.com"], "confirms_open": False},
    "Remotive": {"feed": "window", "link_check": True, "hosts": ["remotive.com"], "confirms_open": False},
    # Listing pages answer automated requests with a Cloudflare challenge (403): never informative.
    "Himalayas": {"feed": "window", "link_check": False, "hosts": ["himalayas.app"], "confirms_open": False},
    # Listing URLs are redirects to employers' sites; we only check pages the source itself hosts.
    "WorkingNomads": {"feed": "window", "link_check": False, "hosts": ["www.workingnomads.com"], "confirms_open": False},
    # Employer ATS boards (agent/ats.py): each API returns every job the employer currently
    # publishes, so a run in which every board answered sees the whole live set ("complete").
    # A run with any failed board reports "partial" and records no absences. No link checks: the
    # feed itself is the employer's own source of truth.
    "Greenhouse": {"feed": "complete", "link_check": False, "hosts": [], "confirms_open": False},
    "Lever": {"feed": "complete", "link_check": False, "hosts": [], "confirms_open": False},
    "Ashby": {"feed": "complete", "link_check": False, "hosts": [], "confirms_open": False},
}
