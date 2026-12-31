"""Conservative normalization: keep source facts and leave missing facts unknown."""
# Turns one raw feed record into the job dict stored in src/lib/jobs.json (normalize_job), plus
# shared helpers for dates, URLs, dedup keys and HTML that main.py and lifecycle.py also use.
# Rule throughout: never invent a fact. Unknown dates, salary parts and countries stay "" or [].
import math
import re
import unicodedata
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from html import escape, unescape
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from bs4 import BeautifulSoup, NavigableString, Tag

from agent.config import MAX_DESCRIPTION_CHARACTERS


# HTML to plain text. Non-strings become "", so a numeric field passed through text() is dropped.
def text(value):
    return BeautifulSoup(value, "html.parser").get_text(" ", strip=True) if isinstance(value, str) else ""


TAG_LIMIT = 40


def strings(value, limit=TAG_LIMIT):
    """Unique plain-text entries (100 characters each), first `limit` kept.

    Tag-like lists keep the default cap. Location and country lists pass `limit=None`: truncating
    them would silently drop countries a job is open to.
    """
    if isinstance(value, str):
        value = value.split(",")
    if not isinstance(value, list):
        return []
    items = list(dict.fromkeys(text(item)[:100] for item in value if text(item)))
    return items if limit is None else items[:limit]


# Lead bytes of UTF-8 sequences as they look after a wrong Latin-1/Windows-1252 decode.
MOJIBAKE = re.compile("[\u00c2-\u00c5\u00e2][\u0080-\u00bf\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192"
                      "\u02c6\u02dc\u2013\u2014\u2018-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]")


def repair_mojibake(value):
    """Undo UTF-8 text a source decoded as Latin-1 or Windows-1252 ("â\x80\x93" → "–").

    Conservative: the whole string must re-encode in that charset, decode as strict UTF-8, encode
    back to exactly the original, and leave no mojibake behind. Anything else, including strings
    that mix repaired and genuine characters, is returned unchanged.
    """
    if not isinstance(value, str) or not MOJIBAKE.search(value):
        return value
    for charset in ("latin-1", "cp1252"):
        try:
            repaired = value.encode(charset).decode("utf-8")
            if repaired != value and repaired.encode("utf-8").decode(charset) == value and not MOJIBAKE.search(repaired):
                return repaired
        except UnicodeError:
            continue
    return value


def source_identifier(value):
    return str(value).strip()[:512] if isinstance(value, (str, int)) and not isinstance(value, bool) else ""


# The stripped URL, or "" unless it is plain http(s) with a host and no credentials. Reading
# .port raises ValueError for an invalid port.
def safe_url(value):
    if not isinstance(value, str) or any(ord(c) < 32 for c in value):
        return ""
    try:
        parsed = urlsplit(value.strip())
        if parsed.scheme not in {"https", "http"} or not parsed.hostname or parsed.username or parsed.password:
            return ""
        _ = parsed.port
        return value.strip()
    except ValueError:
        return ""


def canonical_key(url):
    """Dedupe tracking variants, but leave the original application/source URL intact."""
    # Only used to compare records; the stored URL keeps its original form. Lowercases scheme and
    # host, drops the fragment, a trailing slash and utm_*/fbclid/gclid, and sorts the query.
    parsed = urlsplit(url)
    query = [(k, v) for k, v in parse_qsl(parsed.query, keep_blank_values=True)
             if not k.lower().startswith("utm_") and k.lower() not in {"fbclid", "gclid"}]
    return urlunsplit((parsed.scheme.lower(), parsed.netloc.lower(), parsed.path.rstrip("/"), urlencode(sorted(query)), ""))


# Minimum for any record to be kept: non-empty title, company and a safe URL.
def valid_job(job):
    return (isinstance(job, dict) and
            all(isinstance(job.get(key), str) and job[key].strip() for key in ("title", "company", "url")) and
            bool(safe_url(job["url"])))


# Accepts epoch numbers, "N days/weeks/months ago" (a month is 30 days), today/yesterday/just now,
# ISO 8601 and RFC 2822 dates. Returns an ISO 8601 UTC string, or "" when unparseable or in the
# future. allow_future is for expiry dates. Naive times are taken as UTC.
def parse_relative_date(value, now=None, allow_future=False):
    now = now or datetime.now(timezone.utc)
    if isinstance(value, bool) or value is None:
        return ""
    try:
        if isinstance(value, (int, float)):
            date = datetime.fromtimestamp(value, timezone.utc)
        elif isinstance(value, str) and value.strip():
            value = value.strip()
            match = re.fullmatch(r"(\d+)\s*(day|week|month|hour|minute)s?\s*ago", value.lower())
            if match:
                seconds = {"day": 86400, "week": 604800, "month": 2592000, "hour": 3600, "minute": 60}
                date = now - timedelta(seconds=int(match[1]) * seconds[match[2]])
            elif value.lower() in {"today", "just now", "yesterday"}:
                date = now - timedelta(days=value.lower() == "yesterday")
            else:
                try:
                    date = datetime.fromisoformat(value.replace("Z", "+00:00"))
                except ValueError:
                    date = parsedate_to_datetime(value)
        else:
            return ""
        if date.tzinfo is None:
            date = date.replace(tzinfo=timezone.utc)
        date = date.astimezone(timezone.utc)
        return date.isoformat() if allow_future or date <= now else ""
    except (ValueError, TypeError, OverflowError, OSError):
        return ""


# Produces the description HTML the site renders: only the `allowed` tags below, all attributes
# removed (so no links or images); other tags are unwrapped and keep their text. Input without any
# tags is turned into <p> paragraphs split on blank lines. Also re-run on stored descriptions by
# main.merge_jobs.
def clean_html(value):
    if not isinstance(value, str) or not value:
        return ""
    # A few feeds HTML-encode their entire descriptions. Decode before sanitizing.
    if not re.search(r"<[a-zA-Z][^>]*>", value) and re.search(r"&lt;(?:p|div|h[1-6]|ul)\b", value):
        value = unescape(value)
    soup = BeautifulSoup(value, "html.parser")
    if not soup.find():
        soup = BeautifulSoup("".join(f"<p>{escape(p.strip()).replace(chr(10), '<br/>')}</p>"
                                     for p in value.split("\n\n") if p.strip()), "html.parser")
    for element in soup(["script", "style", "iframe", "embed", "object", "form", "svg", "math"]):
        element.decompose()
    allowed = {"p", "br", "ul", "ol", "li", "strong", "b", "em", "i", "u", "h1", "h2", "h3", "h4", "h5", "h6"}
    for tag in soup.find_all(True):
        if tag.name in {"div", "section", "article"}:
            tag.name = "p"
        if tag.name not in allowed:
            tag.unwrap()
        else:
            tag.attrs = {}
    result = str(soup)
    if len(result) > MAX_DESCRIPTION_CHARACTERS:
        result = _fit_description(soup, MAX_DESCRIPTION_CHARACTERS)
    return result


TRUNCATION_NOTE = "<p>[Description truncated]</p>"
BLOCK_TAGS = {"p", "ul", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6"}


# Shrinks cleaned description HTML that is over `limit` characters (MAX_DESCRIPTION_CHARACTERS keeps
# src/lib/jobs.json small). The result is at most `limit` long, tried in this order:
# 1. If all of the text fits as plain paragraphs (one <p> per paragraph, list item or heading), use
#    that. Bold and list markup go, but no text is lost, so there is no truncation note. If the
#    paragraph tags themselves push it over, all the text goes in one <p>, still with no note.
#    Keeping every word beats keeping formatting: this is the markup-heavy listing whose text is
#    under the cap.
# 2. Otherwise keep the original HTML block by block from the start, so what is kept keeps its
#    formatting, and add TRUNCATION_NOTE because later blocks were dropped.
# 3. If not even the first block fits (one huge paragraph), cut the plain paragraphs and add the note.
# The note appears only when text was really dropped. Every result is under the cap, so cleaning a
# stored description again (main.merge_jobs does) returns it unchanged.
def _fit_description(soup, limit):
    paragraphs = _paragraphs(soup)
    lean = "".join(f"<p>{escape(p, quote=False)}</p>" for p in paragraphs)
    if len(lean) <= limit:
        return lean
    flat = f"<p>{escape(' '.join(paragraphs), quote=False)}</p>"
    if len(flat) <= limit:
        return flat
    budget = limit - len(TRUNCATION_NOTE)
    kept = _leading_blocks(soup, budget)
    if kept:
        return kept + TRUNCATION_NOTE
    result = ""
    for paragraph in paragraphs:
        room = budget - len(result) - len("<p></p>")
        if room <= 0:
            break
        piece = escape(paragraph, quote=False)
        if len(piece) > room:
            # Cut the raw text, then shorten until its escaped form fits, so an entity like &amp;
            # is never split.
            cut = paragraph[:room]
            while len(escape(cut, quote=False)) > room:
                cut = cut[:-1]
            result += f"<p>{escape(cut, quote=False)}</p>"
            break
        result += f"<p>{piece}</p>"
    return result + TRUNCATION_NOTE


# Text of each block (paragraph, list item, heading, or the text between <br> tags), whitespace
# collapsed and empty ones skipped. Inline tags like <strong> join into the text around them.
def _paragraphs(soup):
    marked = BeautifulSoup(str(soup), "html.parser")
    for tag in marked.find_all(list(BLOCK_TAGS) + ["br"]):
        tag.insert_before("\n")
        tag.insert_after("\n")
    lines = (" ".join(line.split()) for line in marked.get_text("").split("\n"))
    return [line for line in lines if line]


# The longest run of whole top-level blocks, from the start, that fits in `budget`; "" when not even
# the first fits. When everything sits inside one wrapper (a feed that wraps the whole description
# in a <div>, or a single long <ul>), it steps inside and re-adds the wrapper tags, so the cut can
# fall between the wrapper's own blocks. Cleaned tags carry no attributes, so `<name>` rebuilds them.
def _leading_blocks(soup, budget):
    wrappers = []
    node = soup
    while True:
        parts = [part for part in node.children if not (isinstance(part, NavigableString) and not part.strip())]
        if len(parts) == 1 and isinstance(parts[0], Tag) and parts[0].name in BLOCK_TAGS:
            wrappers.append(parts[0].name)
            node = parts[0]
            continue
        break
    opening = "".join(f"<{name}>" for name in wrappers)
    closing = "".join(f"</{name}>" for name in reversed(wrappers))
    room = budget - len(opening) - len(closing)
    kept = ""
    for part in parts:
        piece = part.decode() if isinstance(part, Tag) else part.output_ready()
        if len(kept) + len(piece) > room:
            break
        kept += piece
    return f"{opening}{kept}{closing}" if kept.strip() else ""


COUNTRIES = {
    "us": "US", "usa": "US", "united states": "US", "united states of america": "US", "united states only": "US",
    "uk": "GB", "united kingdom": "GB", "canada": "CA", "germany": "DE", "france": "FR", "india": "IN",
    "australia": "AU", "netherlands": "NL", "spain": "ES", "portugal": "PT", "brazil": "BR", "mexico": "MX",
    "poland": "PL", "ireland": "IE", "new zealand": "NZ", "sweden": "SE", "norway": "NO", "denmark": "DK",
    "finland": "FI", "switzerland": "CH", "austria": "AT", "italy": "IT", "belgium": "BE", "czechia": "CZ",
    "czech republic": "CZ", "romania": "RO", "greece": "GR", "ukraine": "UA", "estonia": "EE", "lithuania": "LT",
    "latvia": "LV", "singapore": "SG", "japan": "JP", "south korea": "KR", "philippines": "PH", "indonesia": "ID",
    "malaysia": "MY", "vietnam": "VN", "thailand": "TH", "israel": "IL", "south africa": "ZA", "nigeria": "NG",
    "kenya": "KE", "argentina": "AR", "chile": "CL", "colombia": "CO", "peru": "PE", "pakistan": "PK",
    "bangladesh": "BD", "turkey": "TR", "türkiye": "TR", "hungary": "HU", "croatia": "HR", "serbia": "RS",
}
ISO_COUNTRIES = set("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split())


# All or nothing: ISO codes only when every listed part is a known country name or ISO code.
# Any region or city ("Europe", "Berlin") gives [], so eligibility is never guessed.
def applicant_countries(location):
    parts = strings(location.replace(";", ",") if isinstance(location, str) else location, limit=None)
    countries = [COUNTRIES.get(part.lower()) or (part.upper() if part.upper() in ISO_COUNTRIES else "") for part in parts]
    return list(dict.fromkeys(countries)) if countries and all(countries) else []


# First line of a We Work Remotely description, e.g. "Headquarters: Remote, US". Imported listings
# put the job's own location there. Hand-posted ones follow it with "<br/><strong>URL:</strong>" and
# name the company's office, so [^<]+ leaves those out on purpose. No \s* beside the group: it can
# match spaces too, and the overlap made a long run of them take minutes.
WWR_HEADQUARTERS = re.compile(r"\s*<p>\s*<strong>\s*Headquarters:\s*</strong>([^<]+)</p>", re.I)
# Wording that does not limit applicants to the place named: an office beside remote work ("London
# or Remote"), an exclusion ("outside US"), an open list, a time zone, a preference. The state
# names end in or double as a country's name, which the site (src/shared/locations.ts) misreads.
WWR_UNLIMITED = re.compile(
    r"\b(?:hybrid|worldwide|world|row|international|global|globally|anywhere|elsewhere|more|others?|etc"
    r"|not|non|no|partially|outside|except|excl\w*|ex|mostly|primarily|ideally|prefer\w*|overlap|countries"
    r"|work from home|utc|gmt|time|timezones?|tz|hours|hrs|remote[- ](?:first|friendly)"
    r"|new mexico|(?:western|south) australia|georgia|jersey)\b"
    r"|\bremote\s*,?\s*(?:or|and)\b|\bremote\s*[/&+]|(?:\b(?:or|and)\b|[/&+])\s*(?:fully\s+)?remote\W*(?:;|$)", re.I)
# Places the site reads, as site_words spells them. tests/locations.test.ts checks every word here
# against the site's parser, including the names taken from COUNTRIES.
WWR_PLACES = re.compile(r"\b(?:%s)\b" % "|".join([
    *COUNTRIES, "turkiye", "bulgaria", "costa rica", "emea", "apac", "latam", "europe", "asia", "africa", "americas",
    "north america", "latin america", "southeast asia"]))


def site_words(value):
    """The words the site matches place names on: src/shared/locations.ts drops "or", then normalizePhrase."""
    value = re.sub(r"\bor\b", " ", value, flags=re.A | re.I)
    value = re.sub("[\u0300-\u036f]", "", unicodedata.normalize("NFKD", value)).lower()
    value = re.sub(r"\b([a-z])\.([a-z])\.(?:([a-z])\.?)?", r"\1\2\3", value, flags=re.A)  # u.s. -> us
    return " ".join(re.sub(r"[^a-z0-9]+", " ", value).split())


def wwr_location(location, description):
    """Where a We Work Remotely job is really open, when its feed only says "Anywhere in the World".

    The feed's region is often that default while the listing itself says "Remote, US". The parts of
    that line that say "remote" become the location; a "City, Country" part beside them is an office,
    not a limit on applicants. The feed's value stays whenever the line is not clearly a limit: no
    remote part, wording from WWR_UNLIMITED, a part that may be more countries ("United States;
    Remote - Canada"), or a remote part naming no place the site reads ("Remote", "Maryland Remote").
    Showing such a listing as worldwide is what the site did before; a place the site cannot read
    would hide it from every country filter.
    """
    if location != "Anywhere in the World":
        return location
    match = WWR_HEADQUARTERS.match(description)
    line = " ".join(text(match[1]).split()) if match else ""
    # "Unites States" was a real listing's typo; left alone, the site would read only its other country.
    line = re.sub(r"\bUnites States\b", "United States", line, flags=re.I)
    # 300 characters is where lifecycle.tombstone trims a location; a longer line is prose, not a place.
    if len(line) > 300 or WWR_UNLIMITED.search(line) or WWR_UNLIMITED.search(site_words(line)):
        return location
    parts = [part.strip() for part in line.split(";") if part.strip()]
    remote = [part for part in parts if re.search(r"\bremote\b", part, re.I)]
    # An office is a city with its region or country: a comma, and more than place names.
    offices = ["," in part and WWR_PLACES.sub("", site_words(part)).strip() for part in parts if part not in remote]
    if not remote or not all(offices) or not all(WWR_PLACES.search(site_words(part)) for part in remote):
        return location
    return "; ".join(dict.fromkeys(remote))


EMPLOYMENT_TYPES = {
    "full time": "FULL_TIME", "fulltime": "FULL_TIME", "vollzeit": "FULL_TIME",
    "part time": "PART_TIME", "parttime": "PART_TIME", "teilzeit": "PART_TIME",
    "contract": "CONTRACTOR", "contractor": "CONTRACTOR", "freelance": "CONTRACTOR",
    "internship": "INTERN", "intern": "INTERN", "praktikum": "INTERN",
    "temporary": "TEMPORARY", "volunteer": "VOLUNTEER", "other": "OTHER",
}


# First recognized value wins; unknown values give "".
def employment_type(value):
    for item in strings(value):
        normalized = re.sub(r"[-_]", " ", item.lower()).strip()
        if normalized in EMPLOYMENT_TYPES:
            return EMPLOYMENT_TYPES[normalized]
    return ""


def is_developer_role(title, tags=()):
    title = text(title).lower()
    # Broad feeds often tag sales/recruiting at software companies as "engineering".
    if re.search(r"\b(sales|recruiter|recruiting|business development|account executive|marketing)\b", title):
        return False
    # The title exclusion above wins over any tag match.
    pattern = r"\b(developer|software|programmer|frontend|front.end|backend|back.end|full.stack|devops|devsecops|sre|qa|test automation|data (engineer|scientist|analyst)|machine learning|ml engineer|ai engineer|platform engineer|cloud engineer|security engineer|site reliability|engineering manager|technical lead|cto|mobile engineer|web engineer|entwickler|softwareentwickler|softwareentwicklung)\b"
    tags = strings(list(tags) if isinstance(tags, tuple) else tags)
    return bool(re.search(pattern, title) or re.search(pattern, " ".join(tags).lower()) or
                any(tag.lower() in {"dev", "development", "programming", "data science", "data science & analytics"} for tag in tags))


# Only from structured min/max fields. Returns {} with no positive bound or when min > max.
# Currency must be a 3-letter code and the period a known word, else they stay "" and the label
# says so. Nothing is converted or annualized.
def salary_details(minimum=None, maximum=None, currency="", period=""):
    def number(value):
        try:
            result = float(value) if not isinstance(value, bool) else 0
            return result if math.isfinite(result) and result > 0 else None
        except (ValueError, TypeError, OverflowError):
            return None
    minimum, maximum = number(minimum), number(maximum)
    if minimum is None and maximum is None:
        return {}
    if minimum and maximum and minimum > maximum:
        return {}
    currency = text(currency).upper()
    currency = currency if re.fullmatch(r"[A-Z]{3}", currency) else ""
    periods = {"hourly": "HOUR", "hour": "HOUR", "daily": "DAY", "day": "DAY", "weekly": "WEEK", "week": "WEEK", "fortnightly": "FORTNIGHT", "monthly": "MONTH", "month": "MONTH", "yearly": "YEAR", "annual": "YEAR", "annually": "YEAR", "year": "YEAR"}
    period = periods.get(text(period).lower(), "")
    def display(amount):
        return f"{amount:,.2f}".rstrip("0").rstrip(".")
    amount = f"{display(minimum)} – {display(maximum)}" if minimum and maximum else (f"From {display(minimum)}" if minimum else f"Up to {display(maximum)}")
    label = f"{currency} {amount}".strip() if currency else f"{amount} (currency not provided)"
    label += f" / {period.lower()}" if period else " (pay period not provided)"
    return {"salary": label, "salary_min": minimum, "salary_max": maximum, "salary_currency": currency, "salary_period": period}


def description_sections(description):
    """Extract only explicitly headed sections, without inferring candidate facts."""
    soup = BeautifulSoup(description, "html.parser")
    labels = {"requirements": "requirements", "qualifications": "requirements", "what you bring": "requirements", "what you'll bring": "requirements", "responsibilities": "responsibilities", "what you'll do": "responsibilities", "what you will do": "responsibilities", "benefits": "benefits", "what we offer": "benefits", "perks": "benefits"}
    sections = {}
    active = None
    for element in soup.find_all(["h1", "h2", "h3", "h4", "h5", "h6", "p", "li"]):
        if element.name == "p" and element.find_parent("li"):
            continue
        value = element.get_text(" ", strip=True)
        key = value.lower().strip(" :")
        # Any other heading ends the current section.
        if element.name.startswith("h") or key in labels:
            active = labels.get(key)
        elif active and value and not element.find(["p", "li"]):
            sections.setdefault(active, []).append(value[:2000])
    return {key: list(dict.fromkeys(values))[:20] for key, values in sections.items()}


# Output (one jobs.json record): title, company, url, source, description (clean HTML), posted_at,
# salary, location, applicant_countries, remote, last_seen_at, location_complete, employment_type,
# sections, plus every adapter keyword (source_id, tags, categories, salary_*, apply_url,
# valid_through, updated_at, allow_syndication, ...). Adapter keywords override the defaults, e.g.
# Arbeitnow passes its own remote flag. Later stages add first_seen_at (main.merge_jobs) and
# last_confirmed_open, feed_misses and link_check (lifecycle).
def normalize_job(source, *, title, company, url, description="", posted_at="", now=None, **fields):
    now = now or datetime.now(timezone.utc)
    description = clean_html(description)
    location = text(fields.pop("location", ""))
    if source == "WeWorkRemotely":
        location = wwr_location(location, description)
    job = {
        "title": text(title), "company": text(company), "url": safe_url(url), "source": source,
        "description": description, "posted_at": parse_relative_date(posted_at, now=now),
        "salary": "", "location": location, "applicant_countries": applicant_countries(location),
        "remote": True, "last_seen_at": now.isoformat(),
        # Location lists are no longer truncated at 40 entries; older records may be (see enrich.ts).
        "location_complete": True,
        **fields,
    }
    for key in ("apply_url", "company_logo", "company_url"):
        if key in job:
            job[key] = safe_url(job[key])
    for key in ("tags", "categories"):
        if key in job:
            job[key] = strings(job[key])
    job["employment_type"] = employment_type(job.get("employment_type"))
    job["sections"] = description_sections(description)
    if "valid_through" in job:
        job["valid_through"] = parse_relative_date(job["valid_through"], now=now, allow_future=True)
    if "updated_at" in job:
        job["updated_at"] = parse_relative_date(job["updated_at"], now=now)
    return job
