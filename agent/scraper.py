"""Public-feed adapters. No accounts, page scraping, or browser automation required."""
# Stage 1 of the pipeline (called by main.process_all_jobs). Each fetch_<source>(client, max_pages,
# now) generator yields records already shaped by normalize.normalize_job. scrape_all_jobs runs the
# selected sources, keeps remote developer roles and writes one status per source into `report`:
# ok, empty (nothing accepted), capped (page budget reached, records kept), partial (failed after
# accepting some, records kept) or error. Downstream, lifecycle counts feed absence only for "ok".
# max_pages only matters to the paginated adapters; the others accept it to share one signature.
import logging
from contextlib import nullcontext
from datetime import datetime, timezone
from urllib.parse import urlsplit

from bs4 import BeautifulSoup

from agent.ats import ATS_SOURCES
from agent.config import DEFAULT_MAX_PAGES, WEWORKREMOTELY_URLS
from agent.http import FeedClient
from agent.normalize import (
    applicant_countries, clean_html, is_developer_role, normalize_job,
    parse_relative_date, repair_mojibake, salary_details, source_identifier, strings, text, valid_job,
)

logger = logging.getLogger(__name__)


class PaginationLimit(Exception):
    """The configured budget was reached; the fetched pages remain useful."""


# key=None: the payload itself must be a list. A wrong shape raises, so a changed API shows up as
# an error status instead of a silent empty result.
def records(payload, key=None):
    value = payload.get(key) if key and isinstance(payload, dict) else payload if key is None else None
    if not isinstance(value, list):
        raise ValueError(f"Expected a list in {key or 'response'}")
    for item in value:
        if isinstance(item, dict):
            yield item
        else:
            logger.warning("Skipping a non-object feed record")


# Jobicy and Himalayas. Pages are yielded as they arrive, so records from earlier pages survive a
# later failure or the PaginationLimit raised when a cursor remains after max_pages.
def cursor_pages(client, url, params, max_pages):
    seen = set()
    for _ in range(max_pages):
        data = client.json(url, params=params)
        if not isinstance(data, dict):
            raise ValueError("Expected a JSON feed object")
        yield data
        cursor = data.get("nextCursor")
        if not cursor:
            if data.get("hasMore") is True:
                raise ValueError("Feed says more pages exist but omitted its cursor")
            return
        if not isinstance(cursor, str) or cursor in seen:
            raise ValueError("Source returned an invalid or repeated pagination cursor")
        seen.add(cursor)
        params = {**params, "cursor": cursor}
    raise PaginationLimit(f"Stopped at {max_pages} pages; raise --max-pages for more coverage")


def fetch_weworkremotely(client, max_pages, now):
    # The two category feeds are independent: one failing still yields the other's jobs, then the
    # raise at the end marks the source partial/error, so feed absence is not counted for WWR that run.
    failures = 0
    for url in WEWORKREMOTELY_URLS:
        try:
            soup = BeautifulSoup(client.get(url).content, "xml")
            if not soup.find("rss"):
                raise ValueError("Expected an RSS feed")
            for item in soup.find_all("item"):
                def value(name):
                    node = item.find(name)
                    return node.get_text() if node else ""
                title = value("title")
                # Feed titles read "Company: Job title".
                company, separator, title_part = title.partition(": ")
                yield normalize_job(
                    "WeWorkRemotely", title=title_part if separator else title,
                    company=company if separator else value("company"), url=value("link"),
                    description=value("encoded") or value("description"), posted_at=value("pubDate"),
                    source_id=value("guid"), location=value("region") or value("location"),
                    employment_type=value("type"), salary=value("salary"),
                    categories=["DevOps" if "devops" in url else "Programming"],
                    tags=[node.get_text() for node in item.find_all("category")], now=now,
                )
        except Exception:
            failures += 1
            logger.exception("WWR feed failed: %s", url)
    if failures:
        raise ValueError(f"{failures} WWR category feed(s) failed")


def fetch_remotive(client, max_pages, now):
    data = client.json("https://remotive.com/api/remote-jobs")
    for item in records(data, "jobs"):
        yield normalize_job(
            "Remotive", title=item.get("title"), company=item.get("company_name"), url=item.get("url"),
            description=item.get("description"), posted_at=item.get("publication_date"),
            salary=text(item.get("salary")), location=item.get("candidate_required_location"),
            source_id=source_identifier(item.get("id")), tags=item.get("tags"), categories=[item.get("category", "")],
            employment_type=item.get("job_type"), company_logo=item.get("company_logo"),
            # Remotive and Himalayas restrict onward distribution: the site keeps their listings off
            # its public API, RSS feed and JobPosting markup.
            allow_syndication=False, now=now,
        )


def fetch_remoteok(client, max_pages, now):
    for item in records(client.json("https://remoteok.com/api")):
        if "position" not in item:  # Legal notice; do not assume it is always index zero.
            continue
        # RemoteOK serves some UTF-8 text already decoded as Latin-1 ("â\x80\x93" for "–").
        fix = repair_mojibake
        tags = item.get("tags")
        yield normalize_job(
            "RemoteOK", title=fix(item.get("position")), company=fix(item.get("company")), url=item.get("url"),
            description=fix(item.get("description")), posted_at=item.get("date") or item.get("epoch"),
            source_id=source_identifier(item.get("id")), location=fix(item.get("location")),
            tags=[fix(tag) for tag in tags] if isinstance(tags, list) else tags,
            company_logo=item.get("company_logo") or item.get("logo"), employment_type=item.get("employment_type"),
            **salary_details(item.get("salary_min"), item.get("salary_max"), item.get("salary_currency"), item.get("salary_period")),
            now=now,
        )


def fetch_workingnomads(client, max_pages, now):
    for item in records(client.json("https://www.workingnomads.com/api/exposed_jobs/")):
        yield normalize_job(
            "WorkingNomads", title=item.get("title"), company=item.get("company_name"), url=item.get("url"),
            description=item.get("description"), posted_at=item.get("pub_date"),
            location=item.get("location"), tags=item.get("tags"), categories=[item.get("category_name", "")],
            salary=text(item.get("salary")), employment_type=item.get("job_type"), now=now,
        )


def fetch_jobicy(client, max_pages, now):
    # Fetch all categories once and filter locally so changing taxonomy slugs do not lose jobs.
    for data in cursor_pages(client, "https://jobicy.com/api/jobs", {"count": 100}, max_pages):
        for item in records(data, "jobs"):
            legacy_salary = "salaryMin" not in item and "salaryMax" not in item
            yield normalize_job(
                "Jobicy", title=item.get("jobTitle"), company=item.get("companyName"), url=item.get("url"),
                description=item.get("jobDescription"), posted_at=item.get("pubDate"), source_id=source_identifier(item.get("id")),
                location=item.get("jobGeo"), employment_type=item.get("jobType"),
                experience_level=text(item.get("jobLevel")), categories=item.get("jobIndustry"),
                company_logo=item.get("companyLogo"), source_excerpt=text(item.get("jobExcerpt")),
                **salary_details(
                    item.get("salaryMin", item.get("annualSalaryMin")), item.get("salaryMax", item.get("annualSalaryMax")),
                    item.get("salaryCurrency"), "annual" if legacy_salary else item.get("salaryPeriod"),
                ), now=now,
            )


HIMALAYAS_WORLDWIDE = "Worldwide · no country restriction"


def himalayas_locations(value):
    """`locationRestrictions`: an explicit empty list means no country restriction (worldwide).

    A missing or malformed field (not a list, or entries that are not text) is unknown and yields
    no location at all; it is never read as worldwide. Lists are kept whole, never truncated.
    """
    if not isinstance(value, list):
        return "", []
    if not value:
        return HIMALAYAS_WORLDWIDE, []
    if not all(isinstance(item, str) and text(item) for item in value):
        return "", []
    locations = strings(value, limit=None)
    return ", ".join(locations), locations


def fetch_himalayas(client, max_pages, now):
    for data in cursor_pages(client, "https://himalayas.app/jobs/api", {"limit": 20}, max_pages):
        for item in records(data, "jobs"):
            location, locations = himalayas_locations(item.get("locationRestrictions"))
            offsets = item.get("timezoneRestrictions")
            offsets = list(dict.fromkeys(str(x) for x in offsets if isinstance(x, (str, int, float)) and not isinstance(x, bool))) if isinstance(offsets, list) else []
            guid = item.get("guid", "")
            # guid is the canonical Himalayas listing, applicationLink is the required Apply URL.
            # pubDate is an update time, not a publication date, so it is stored as updated_at.
            yield normalize_job(
                "Himalayas", title=item.get("title"), company=item.get("companyName"), url=guid,
                description=item.get("description"), posted_at="", updated_at=item.get("pubDate"),
                valid_through=item.get("expiryDate"), source_id=guid,
                location=location,
                applicant_countries=applicant_countries(locations), timezone_restrictions=offsets,
                apply_url=item.get("applicationLink"), company_logo=item.get("companyLogo"),
                employment_type=item.get("employmentType"),
                categories=strings(item.get("categories")) + strings(item.get("parentCategories")),
                source_excerpt=text(item.get("excerpt")), allow_syndication=False,
                **salary_details(item.get("minSalary"), item.get("maxSalary"), item.get("currency"), item.get("salaryPeriod") or "annual"),
                now=now,
            )


def fetch_arbeitnow(client, max_pages, now, uk=False):
    endpoint = f"https://www.arbeitnow.{'co.uk' if uk else 'com'}/api/job-board-api"
    for page in range(1, max_pages + 1):
        data = client.json(endpoint, params={"page": page})
        for item in records(data, "data"):
            yield normalize_job(
                "Arbeitnow UK" if uk else "Arbeitnow", title=item.get("title"), company=item.get("company_name"),
                url=item.get("url"), description=item.get("description"), posted_at=item.get("created_at"),
                source_id=text(item.get("slug")), location=item.get("location"), tags=item.get("tags"),
                # The feed mixes on-site jobs; only an explicit remote flag passes scrape_all_jobs.
                employment_type=item.get("job_types"), remote=item.get("remote") is True,
                salary=text(item.get("salary")), now=now,
            )
        links = data.get("links")
        if not isinstance(links, dict):
            raise ValueError("Arbeitnow response omitted pagination links")
        following = links.get("next")
        if not following:
            return
        # Do not request arbitrary URLs from a remote response. Build our own numbered pages.
        if not isinstance(following, str) or urlsplit(following).netloc != urlsplit(endpoint).netloc:
            raise ValueError("Unexpected Arbeitnow pagination host")
        if not data.get("data"):
            raise ValueError("Empty Arbeitnow page advertises a next page")
    raise PaginationLimit(f"Stopped at {max_pages} pages; raise --max-pages for more coverage")


def fetch_arbeitnow_uk(client, max_pages, now):
    yield from fetch_arbeitnow(client, max_pages, now, uk=True)


# Keys are the `source` value stored on every job and the --source choices; they must match the
# keys of config.SOURCE_LIFECYCLE.
SOURCES = {
    "WeWorkRemotely": fetch_weworkremotely, "Remotive": fetch_remotive,
    "RemoteOK": fetch_remoteok, "WorkingNomads": fetch_workingnomads,
    "Jobicy": fetch_jobicy, "Himalayas": fetch_himalayas,
    "Arbeitnow": fetch_arbeitnow, "Arbeitnow UK": fetch_arbeitnow_uk,
    # Employer job boards on Greenhouse, Lever and Ashby: one source per ATS (agent/ats.py).
    **ATS_SOURCES,
}


def scrape_all_jobs(sources=None, max_pages=DEFAULT_MAX_PAGES, report=None, client=None, now=None):
    now = now or datetime.now(timezone.utc)
    selected = list(SOURCES) if sources is None else sources
    if not 1 <= max_pages <= 50:
        raise ValueError("max_pages must be between 1 and 50")
    if not selected or any(name not in SOURCES for name in selected):
        raise ValueError("Choose at least one known source")
    report = report if report is not None else {}
    jobs = []
    # A client passed in (tests) is not closed here.
    with nullcontext(client) if client is not None else FeedClient() as http:
        for name in dict.fromkeys(selected):  # dedupe names, keep order
            result = {"status": "ok", "received": 0, "accepted": 0, "skipped": 0}
            start_requests = http.requests
            try:
                for job in SOURCES[name](http, max_pages, now):
                    result["received"] += 1
                    # Keep valid records (title, company, safe URL) that are remote developer roles.
                    # Every received record ends up either accepted or skipped.
                    if (not valid_job(job) or job.get("remote") is not True or
                            not is_developer_role(job["title"], job.get("tags", []) + job.get("categories", []))):
                        result["skipped"] += 1
                        continue
                    if name == "Himalayas" and not job.get("apply_url"):
                        result["skipped"] += 1
                        continue
                    result["accepted"] += 1
                    jobs.append(job)
                if not result["accepted"]:
                    result["status"] = "empty"
            except PaginationLimit as exc:
                result.update(status="capped", error=str(exc))
            # One source failing never stops the others; jobs it yielded before failing are kept.
            except Exception as exc:
                result.update(status="partial" if result["accepted"] else "error", error=f"{type(exc).__name__}: {exc}")
                logger.exception("Source failed: %s", name)
            result["requests"] = http.requests - start_requests
            report[name] = result
            logger.info("%s: %s", name, result)
    return jobs
