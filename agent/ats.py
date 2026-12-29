"""Employer job boards on Greenhouse, Lever and Ashby, read through each ATS's public job API.

Why these and not others (research notes and links: docs/SCRAPER.md, "Employer ATS boards"):
- The three APIs are public, need no account or key, and return every currently published job of
  one employer in a single JSON response. See docs/SCRAPER.md for API host robots checks.
- Workable is deliberately absent: Workable's help center tells employers that third-party copies
  of their jobs are made without their consent and to ask those sites to remove them.

Rules shared by the three adapters:
- One request per employer board (agent/ats_boards.py), paced by FeedClient (1.1 s per host).
- One failing board never stops the others. After the last board the adapter raises one error
  naming the failed boards, so the source reports "partial": its listings still count, but the run
  is not "healthy", and listing lifecycle closes nothing by feed absence that run (see
  agent/lifecycle.py and SOURCE_LIFECYCLE in agent/config.py).
- The site lists remote jobs only (scrape_all_jobs drops `remote` != True). Each adapter sets
  `remote` from the ATS's own workplace field where it has one, and from the location text only
  when it has none (`says_remote`). Hybrid never counts as remote.
- Listings are not syndicated (`allow_syndication=False`): these APIs exist for employers' own
  careers pages, so we show them with a link back to the employer but do not hand them on through
  our public API, RSS feeds or JobPosting
  markup (canSyndicate in src/shared/sources.ts).
- Cross-source duplicates (the same opening also listed by Himalayas or Jobicy) are left to the
  site's duplicate grouping in src/shared/duplicates.ts, which hides the copy that ranks lower.
"""
import logging
import re
from html import escape, unescape
from urllib.parse import quote

from agent.ats_boards import ATS_BOARDS
from agent.normalize import normalize_job, salary_details, source_identifier, text

logger = logging.getLogger(__name__)

# Board identifiers come from our own list, but they are still path segments: keep them boring.
BOARD_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}")

GREENHOUSE_URL = "https://boards-api.greenhouse.io/v1/boards/{board}/jobs"
LEVER_URL = "https://api.lever.co/v0/postings/{board}"
ASHBY_URL = "https://api.ashbyhq.com/posting-api/job-board/{board}"

# "Home based" is Canonical's word for remote. "Distributed" is Cloudflare's, but it is an ordinary
# English word, so it counts only as a whole location entry ("Distributed", "Distributed; Hybrid"),
# never inside a longer phrase. Both seen on the live boards on 2026-12-14.
REMOTE_WORD = re.compile(r"\b(remote|home[- ]based)\b", re.IGNORECASE)
REMOTE_ENTRY = re.compile(r"(?:^|[;|])\s*distributed\s*(?=$|[;|])", re.IGNORECASE)
NOT_REMOTE_WORDS = re.compile(r"\b(hybrid|on-?site|in[- ]office|office[- ]based)\b", re.IGNORECASE)


def says_remote(location):
    """Location text that names remote work and no office attendance ("Remote, US": yes;
    "Hybrid - Remote/London": no; "San Francisco": no). Used only when the ATS has no workplace
    field of its own, so an unclear location keeps the listing off the site rather than on it."""
    location = text(location) if isinstance(location, str) else ""
    names_remote = REMOTE_WORD.search(location) or REMOTE_ENTRY.search(location)
    return bool(names_remote) and not NOT_REMOTE_WORDS.search(location)


def board_url(template, board):
    if not isinstance(board, str) or not BOARD_PATTERN.fullmatch(board):
        raise ValueError(f"Invalid board identifier: {board!r}")
    return template.format(board=quote(board, safe=""))


def each_board(source, client, fetch_board):
    """Yield the jobs of every configured board of `source`; fail once, at the end, if any failed."""
    boards = ATS_BOARDS.get(source, [])
    failed = []
    for entry in boards:
        board, company = entry.get("board"), entry.get("company")
        try:
            # Materialize one board at a time so a failure mid-board yields none of its jobs.
            yield from list(fetch_board(client, board, company))
        except Exception as exc:  # noqa: BLE001 - one employer's board must not stop the rest
            failed.append(f"{board} ({type(exc).__name__})")
            logger.warning("%s board failed: %s: %s", source, board, exc)
    if failed:
        raise ValueError(f"{len(failed)} of {len(boards)} {source} boards failed: {', '.join(failed)}")


def plain(value):
    """A plain-text JSON field, made safe for normalize_job, which reads every field as HTML.

    The three APIs send titles, locations and team names as plain text ("Senior R&D"). Read as
    HTML, a trailing "&D" can be taken for an entity and dropped ("Senior RD" on Python 3.12.3),
    so the text is HTML-escaped once here and decoded once by normalize_job's text()/strings().
    Pass these values straight to normalize_job: cleaning them again here would undo the escape.
    """
    return escape(value, quote=False) if isinstance(value, str) else ""


def _names(value, key="name"):
    """Names from a list of objects such as Greenhouse departments ([{"name": "Engineering"}])."""
    if not isinstance(value, list):
        return []
    return [plain(item.get(key)) for item in value if isinstance(item, dict) and isinstance(item.get(key), str)]


# --- Greenhouse -------------------------------------------------------------------------------
# GET /v1/boards/{board}/jobs?content=true (docs: developers.greenhouse.io/job-board.html).
# `content` is the description, HTML-escaped. `first_published` is when the opening was first
# posted; `updated_at` changes on any edit (employers bulk-edit, so it is not a posting date).
# No workplace field: remote comes from the location text. Pay ranges exist only on the per-job
# endpoint, which would cost one request per job, so Greenhouse listings carry no salary here.

def greenhouse_jobs(client, board, company, now):
    data = client.json(board_url(GREENHOUSE_URL, board), params={"content": "true"})
    if not isinstance(data, dict) or not isinstance(data.get("jobs"), list):
        raise ValueError("Expected a Greenhouse jobs list")
    for item in data["jobs"]:
        if not isinstance(item, dict):
            continue
        location = item["location"].get("name") if isinstance(item.get("location"), dict) else ""
        posted = item.get("first_published") or ""
        yield normalize_job(
            "Greenhouse", title=plain(item.get("title")), company=plain(company), url=item.get("absolute_url"),
            description=unescape(item["content"]) if isinstance(item.get("content"), str) else "",
            posted_at=posted,
            # Without a first-published date, `updated_at` would make an old opening look new to
            # the 30-day freshness rule, so it is only kept alongside a real posting date.
            **({"updated_at": item.get("updated_at")} if posted else {}),
            source_id=source_identifier(item.get("id")), location=plain(location),
            remote=says_remote(location), categories=_names(item.get("departments")),
            allow_syndication=False, now=now,
        )


def fetch_greenhouse(client, max_pages, now):
    yield from each_board("Greenhouse", client, lambda c, board, company: greenhouse_jobs(c, board, company, now))


# --- Lever ------------------------------------------------------------------------------------
# GET /v0/postings/{board}?mode=json (docs: github.com/lever/postings-api). All published
# postings in one response. `createdAt` is in milliseconds. `workplaceType` is one of remote,
# hybrid, on-site or unspecified; only "unspecified" (or missing) falls back to the location text.
# The description is the opening + body and the closing text, then the `lists` sections
# (requirements, benefits…) under their own headings. Lever's page puts the closing text last;
# here it comes before the lists, because unheaded text after a list would be read as part of that
# list by description_sections() (an equal-opportunity note filed under "requirements").

LEVER_PERIODS = {"year": "annual", "month": "monthly", "week": "weekly", "day": "daily", "hour": "hourly"}


def lever_salary(value):
    """`salaryRange` = {"currency": "USD", "interval": "per-year-salary", "min": 1, "max": 2}."""
    if not isinstance(value, dict):
        return {}
    interval = text(value.get("interval")).lower()
    period = next((label for unit, label in LEVER_PERIODS.items() if unit in interval), "")
    return salary_details(value.get("min"), value.get("max"), value.get("currency"), period)


def lever_description(item):
    parts = [item.get(key) for key in ("description", "additional") if isinstance(item.get(key), str)]
    for section in item.get("lists") or []:
        if isinstance(section, dict) and isinstance(section.get("content"), str):
            parts.append(f"<h3>{plain(section.get('text'))}</h3><ul>{section['content']}</ul>")
    return "".join(parts)


def lever_jobs(client, board, company, now):
    data = client.json(board_url(LEVER_URL, board), params={"mode": "json"})
    if not isinstance(data, list):
        raise ValueError("Expected a Lever postings list")
    for item in data:
        if not isinstance(item, dict):
            continue
        categories = item.get("categories") if isinstance(item.get("categories"), dict) else {}
        locations = categories.get("allLocations") if isinstance(categories.get("allLocations"), list) else []
        locations = [entry for entry in locations if isinstance(entry, str) and entry.strip()]
        location = "; ".join(dict.fromkeys(locations)) or (categories.get("location") or "")
        workplace = text(item.get("workplaceType")).lower()
        created = item.get("createdAt")
        yield normalize_job(
            "Lever", title=plain(item.get("text")), company=plain(company), url=item.get("hostedUrl"),
            apply_url=item.get("applyUrl"), description=lever_description(item),
            posted_at=created / 1000 if isinstance(created, (int, float)) and not isinstance(created, bool) else "",
            source_id=source_identifier(item.get("id")), location=plain(location),
            remote=workplace == "remote" or (workplace in {"", "unspecified"} and says_remote(location)),
            employment_type=categories.get("commitment"),
            categories=[plain(categories.get(key)) for key in ("team", "department") if categories.get(key)],
            allow_syndication=False, now=now, **lever_salary(item.get("salaryRange")),
        )


def fetch_lever(client, max_pages, now):
    yield from each_board("Lever", client, lambda c, board, company: lever_jobs(c, board, company, now))


# --- Ashby ------------------------------------------------------------------------------------
# GET /posting-api/job-board/{board}?includeCompensation=true (docs:
# developers.ashbyhq.com/docs/public-job-posting-api). `isRemote` is also true for hybrid jobs,
# so `workplaceType` decides. `isListed: false` means "only available via direct link": skipped.
# `publishedAt` is when the job was last published. Compensation is used only when the employer
# chose to show it on the posting (`shouldDisplayCompensationOnJobPostings`).

def ashby_salary(item):
    if item.get("shouldDisplayCompensationOnJobPostings") is not True:
        return {}
    compensation = item.get("compensation") if isinstance(item.get("compensation"), dict) else {}
    salaries = [part for part in compensation.get("summaryComponents") or []
                if isinstance(part, dict) and part.get("compensationType") == "Salary"]
    if len(salaries) != 1:  # none, or several tiers we cannot reduce to one honest range
        return {}
    [salary] = salaries
    interval = text(salary.get("interval")).lower()  # "1 YEAR", "1 HOUR"…
    period = next((label for unit, label in LEVER_PERIODS.items() if unit in interval), "")
    return salary_details(salary.get("minValue"), salary.get("maxValue"), salary.get("currencyCode"), period)


def ashby_jobs(client, board, company, now):
    data = client.json(board_url(ASHBY_URL, board), params={"includeCompensation": "true"})
    if not isinstance(data, dict) or not isinstance(data.get("jobs"), list):
        raise ValueError("Expected an Ashby jobs list")
    for item in data["jobs"]:
        if not isinstance(item, dict) or item.get("isListed") is False:
            continue
        location = item.get("location") if isinstance(item.get("location"), str) else ""
        workplace = text(item.get("workplaceType")).lower()
        yield normalize_job(
            "Ashby", title=plain(item.get("title")), company=plain(company), url=item.get("jobUrl"),
            apply_url=item.get("applyUrl"), description=item.get("descriptionHtml") or "",
            posted_at=item.get("publishedAt") or "", source_id=source_identifier(item.get("id")),
            location=plain(location), remote=workplace == "remote" or (not workplace and says_remote(location)),
            employment_type=item.get("employmentType"),
            categories=[plain(item.get(key)) for key in ("department", "team") if item.get(key)],
            allow_syndication=False, now=now, **ashby_salary(item),
        )


def fetch_ashby(client, max_pages, now):
    yield from each_board("Ashby", client, lambda c, board, company: ashby_jobs(c, board, company, now))


ATS_SOURCES = {"Greenhouse": fetch_greenhouse, "Lever": fetch_lever, "Ashby": fetch_ashby}
