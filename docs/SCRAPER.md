# Job ingestion

The scraper has eight source configurations across seven job boards, plus three applicant tracking systems (Greenhouse, Lever, Ashby) read employer by employer (see [Employer ATS boards](#employer-ats-boards)). It uses public RSS/JSON endpoints without paid APIs, logins or browser automation. The only individual pages it requests are a small, robots.txt-respecting batch of listing pages per run to detect closed listings (see [Listing lifecycle](#listing-lifecycle)). Every listing retains its original source URL and attribution.

## Sources

| Source           | Endpoint                                                                                    | Coverage and details                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| We Work Remotely | `/categories/remote-programming-jobs.rss` and `/categories/remote-devops-sysadmin-jobs.rss` | Dedicated technical feeds; employer from the feed title, full RSS content, categories, and explicit location/type fields when supplied.                                                      |
| Remotive         | `https://remotive.com/api/remote-jobs`                                                      | All categories fetched once, then technical roles selected locally; source tags, employer logo, salary text, employment type, candidate locations.                                           |
| Remote OK        | `https://remoteok.com/api`                                                                  | Broader developer/DevOps/data/QA recognition; source tags, salary bounds, location, logos. Currency and pay period remain unknown unless supplied.                                           |
| Working Nomads   | `https://www.workingnomads.com/api/exposed_jobs/`                                           | JSON replaces the limited RSS adapter; actual company names, complete descriptions, tags, categories, locations, source dates.                                                               |
| Jobicy           | `https://jobicy.com/api/jobs`                                                               | Cursor pagination; seniority, salary bounds/currency/period, employer logos, employment type, country/region eligibility. Supports older annual salary fields as well as current fields.     |
| Himalayas        | `https://himalayas.app/jobs/api`                                                            | Cursor pagination; country/time-zone restrictions, salary, employment type, expiry, and the supplied application link. `pubDate` is an update timestamp, stored separately from publication. |
| Arbeitnow        | `https://www.arbeitnow.com/api/job-board-api`                                               | Numbered pagination; includes only jobs explicitly marked remote and matching technical roles. Stores source tags, employer, employment type, and location.                                  |
| Arbeitnow UK     | `https://www.arbeitnow.co.uk/api/job-board-api`                                             | Same adapter and eligibility checks for the UK feed.                                                                                                                                         |
| Greenhouse       | `https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true`                      | One request per employer board in `agent/ats_boards.py`. Remote only when the location text says remote (no workplace field); first-published date, department, full description. No pay.    |
| Lever            | `https://api.lever.co/v0/postings/{board}?mode=json`                                        | One request per employer board. Lever's `workplaceType` decides remote; all locations, commitment, team/department, salary range when the employer publishes one.                            |
| Ashby            | `https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true`            | One request per employer board. Ashby's `workplaceType` decides remote (its `isRemote` is also true for hybrid); unlisted jobs skipped; pay only when the employer shows it on its own page. |

Relevant upstream references: [WWR RSS](https://weworkremotely.com/remote-job-rss-feed), [Remotive API](https://github.com/remotive-com/remote-jobs-api), [Remote OK feeds](https://remoteok.com/faq), [Jobicy API](https://jobicy.com/jobs-rss-feed), [Himalayas API](https://himalayas.app/api), [Arbeitnow API](https://www.arbeitnow.com/blog/job-board-api), [Greenhouse Job Board API](https://developers.greenhouse.io/job-board.html), [Lever Postings API](https://github.com/lever/postings-api), and [Ashby job postings API](https://developers.ashbyhq.com/docs/public-job-posting-api). Response formats and availability can change independently of this repository.

## Employer ATS boards

Code: `agent/ats.py` (adapters), `agent/ats_boards.py` (which employers). Research done on 2026-12-14 before building:

| ATS        | Access                                                      | What its own documents say about other sites using the data                                                                                                                         | Decision                           |
| ---------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Greenhouse | Public GET, no key. "Requests may be rate limited."         | Built for an employer's own careers page; nothing against other readers. robots.txt only disallows `/embed/`.                                                                       | Used                               |
| Lever      | Public GET, no key. Only the apply POST has a stated limit. | The postings API README says published postings are public and may be scraped by third parties. robots.txt allows everything with a 1 s crawl delay (we wait 1.1 s).                | Used                               |
| Ashby      | Public GET, no key. No stated limits.                       | Built for an employer's own careers page; no terms stated. No robots.txt.                                                                                                           | Used                               |
| Workable   | Public widget API                                           | Workable's help center tells employers that copies of their jobs on third-party sites are made without their consent and how to ask for removal. Its apply pages run bot detection. | Left out: employers did not opt in |

On 2026-12-29, the [Greenhouse API robots file](https://boards-api.greenhouse.io/robots.txt)
still excluded only `/embed/` and [Lever](https://api.lever.co/robots.txt) still allowed reads
with a one-second delay. [Ashby's API robots file](https://api.ashbyhq.com/robots.txt) returned
HTTP 401, so no Ashby boards were sampled or added. Feed requests do not check robots at runtime.

The five Greenhouse additions brought the configured total from 55 to 60 boards. Each costs
one additional GET per refresh before retries. The read-only sample below used the normal
remote and developer filters followed by `merge_jobs([], incoming)` on 2026-12-29.
Counts precede cross-source duplicate grouping and do not measure net new listings on the site.

| Employer     | Board              | Received | Remote engineering | Within 30 days |
| ------------ | ------------------ | -------: | -----------------: | -------------: |
| Smartsheet   | `smartsheet`       |       80 |                  8 |              1 |
| Wellhub      | `gympass`          |       67 |                  9 |              3 |
| Maven Clinic | `mavenclinic`      |       33 |                  9 |              1 |
| Censys       | `censys`           |       27 |                  5 |              2 |
| ExtraHop     | `extrahopnetworks` |       26 |                  7 |              2 |
| **Total**    |                    |  **233** |             **38** |          **9** |

How they behave:

- One request per employer per refresh, paced like every other source. A board that fails (404 when an employer leaves the ATS, timeout) is skipped; the other boards still count, and the source reports `partial` with the failed boards named, so the listing lifecycle closes nothing by absence that run.
- Remote engineering roles only, filtered with the same `is_developer_role` check as other sources. Lever and Ashby have a workplace field; Greenhouse has only location text, read by `says_remote` (remote / home based / a bare "Distributed" entry, never with hybrid or office words).
- Freshness uses the same 30-day rule as every source, so long-open roles are not listed.
- Not syndicated (`allow_syndication: false`): shown on the site with a link to the employer, but kept out of the public API, RSS and JobPosting markup, like Remotive and Himalayas.
- The same opening listed by an aggregator is folded by the site's duplicate grouping (`src/shared/duplicates.ts`), not by the scraper, so existing listing URLs stay as they are.
- Lifecycle: `complete` feeds (the API returns every published job), no link checks.

Adding an employer: copy the board identifier from its careers page URL into `agent/ats_boards.py` with the company name spelled as other sources spell it, then run `python -m agent.main --test --source <ATS>`. Remove a board when the report names it as failed.

## Commands

Install the existing dependencies from `agent/requirements.txt`, then run from the repository root:

```sh
python -m agent.main --list-sources
python -m agent.main --test --report /tmp/devjobs-scrape-report.json
python -m agent.main --test --source Jobicy --source Himalayas --max-pages 20
python -m agent.main --source 'Arbeitnow UK' --test
python -m agent.main --report scrape-report.json
```

`--test` performs real HTTP requests and normalization but does not replace `src/lib/jobs.json`. `--source` is repeatable. The default is all sources. `--max-pages` defaults to 10 per paginated source and accepts 1–50; it is a request budget, not a promise of exhaustive coverage. The report marks a source `capped` when another page exists beyond that budget. Increase it deliberately after inspecting coverage and upstream rate limits. Each run starts a fresh traversal; there is no persistent cursor checkpoint.

Jobicy discovery currently covers a seven-day upstream window. Himalayas returns at most 20 records per browse page. Arbeitnow includes nontechnical and nonremote jobs, so the number retained can be much smaller than the number retrieved. An empty technical subset does not mean the source is broken.

## Data quality

- Full descriptions retain safe formatting, with a 60,000-character text cap. Script/embed/form/SVG content and HTML attributes are removed. Double-encoded HTML is handled before sanitization.
- `sections` captures requirements, responsibilities, and benefits only under recognized explicit headings. The complete description remains available; the parser does not guess visa policy, education, or years of experience.
- `salary_min`, `salary_max`, `salary_currency`, and `salary_period` come from dedicated API fields. Unknown currency/period is labeled, not inferred from dollar signs or equipment allowances. No conversion or annualization is performed.
- Location text remains as supplied. `applicant_countries` requires an unambiguous list of recognized countries/codes. Employer headquarters and city names are not treated as candidate eligibility.
- Location and country lists are kept whole. Only tag-like lists (tags, categories) keep the 40-entry cap; truncating a country list would silently drop places a job is open to. New records carry `location_complete: true`; older records without it may hold a list truncated at 40 entries, and the app labels those "40+ countries".
- Himalayas `locationRestrictions`: an explicit empty list means no country restriction and is stored as the location `Worldwide · no country restriction`. A missing or malformed field (not a list, or entries that are not text) stores an empty location, which the app shows as unknown eligibility. Older snapshots used `No country restriction · check time zones` for both cases; the app reads that legacy text as worldwide.
- Remote OK serves some text that was already decoded as Latin-1 (`â\x80\x93` instead of `–`). Title, company, description, location and tags are repaired only when the whole string re-encodes, decodes as strict UTF-8, and round-trips back to the exact original; mixed or ambiguous text is left untouched. A repaired title or company changes the slug text, but the ID suffix is unchanged and old URLs redirect to the new slug.
- `posted_at` is a publication date; `updated_at` is used separately when that is all the source supplies. Himalayas update dates are labeled in the UI and are never emitted as `datePosted` in JobPosting markup.
- `first_seen_at` and `last_seen_at` track ingestion. Appearance in a feed is not independent verification that an employer is still accepting applications. A source expiry is not necessarily an employer's application deadline.
- Canonical URL keys ignore common tracking parameters, and source IDs deduplicate changing URLs. The original source/application links are preserved. Identical company/title text from different boards is not enough evidence to merge two openings.
- Discovery retains records with a known publication/update date within 30 days and excludes passed source expiry dates. Absence from a windowed feed is not treated as proof of closure; see [Listing lifecycle](#listing-lifecycle) for what is. Known dates/descriptions survive incomplete refreshes; source metadata that is explicitly refreshed can clear a field.

## Requests and failures

Requests reuse connections, wait at least 1.1 seconds between requests to the same host, use timeouts, limit decompressed responses to 20 MiB, and retry transient network/429/5xx failures at most twice. `Retry-After` is respected; waits above 30 seconds defer the source to the next run instead of retrying early. Pagination only calls fixed source endpoints and detects repeated cursor tokens.

Each source runs independently. Successfully parsed pages survive a later failure. The previous snapshot remains intact when all sources fail or no valid recent incoming records exist. Valid recent existing jobs survive individual source failures. Snapshot writes remain atomic.

The JSON report includes per-source status, request/record counts, errors, deduplicated recent incoming count, resulting snapshot size, and field coverage. Statuses are `ok`, `empty`, `capped`, `partial`, or `error`. The scheduled workflow keeps this report as a 14-day artifact, including on a failed run. `ok` means the response parsed, not that every listing has been verified or every optional field exists.

## Listing lifecycle

A listing is **open** (in `src/lib/jobs.json`: listed, searchable, indexable), then **closed**, then **archived**. Code: `agent/lifecycle.py`, `agent/linkcheck.py`, `agent/robots.py`, `agent/archive.py`; settings in `agent/config.py`; the two day counts (age limit 30, tombstone grace 30) in `agent/lifecycle_policy.json`, which the website reads too.

### Closing

At each refresh a listing closes for one recorded reason:

| Reason    | Evidence (`evidence` field)                                    | Rule                                                                                                                                                                                  |
| --------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aged`    | `age_limit`                                                    | Publication (or source update) date older than 30 days. Always applied.                                                                                                               |
| `expired` | `valid_through`                                                | The source's expiry date passed. Always applied.                                                                                                                                      |
| `removed` | `link_check:404`, `link_check:410`, `link_check:redirect_root` | Two consecutive definitive "gone" answers from the listing page, on different runs at least 6 hours apart. 403, 429, 5xx, other redirects and timeouts are `unknown` and never count. |
| `removed` | `feed_absence`                                                 | Complete-feed sources only: absent from 2 consecutive healthy runs (source status `ok`), inside the date range the run covered, and not confirmed open for 20 hours.                  |

A closed listing leaves `jobs.json`, so it leaves the bundled index, lists, search, feeds, the API and the sitemap. A tombstone without description or links goes to `src/lib/closed-jobs.json` for 30 days; the full record goes to the archive outbox `agent/state/archive-outbox.jsonl.gz`. Seeing a listing in its feed again resets its strikes and misses and removes any tombstone. Every open record carries `last_confirmed_open` (seen in a feed, or answered 200 at a source where closed pages were verified to answer differently); the site exposes it as `lastConfirmedOpen` in the detail record.

**Guards.** The existing snapshot guards still run first (no feed records, or no valid recent records: nothing is written). If link checks and feed absence together would close more than 25 % of the open listings (and at least 10), none of those closures happen that run; the evidence is kept and the report says `GUARD TRIPPED`. A complete feed that would lose more than 25 % of one source's listings (at least 10) to absence closes none for that source. Age and expiry still apply. `--offline` refuses to write an empty snapshot.

### Per-source evidence (snapshot of 10 Dec 2026, 5,940 records; probes on 11 Dec 2026)

Method: per source, the date range of the records seen in the latest run versus all records, and how long records stay visible (`last_seen_at - first_seen_at`); plus at most five requests per source (robots.txt, one long-unseen listing, one listing seen in the latest run, one made-up URL) with the scraper's User-Agent at one request per second.

| Source         | Feed             | Evidence                                                                                                                                                         | Closed page answer (verified)                                                                | Link checks                                       | Confidence  |
| -------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------- | ----------- |
| Himalayas      | window           | Latest run saw 73 of 3,135, all updated within the same hour; median visibility 0 days (most listings are seen once). 10 pages × 20 records cover about an hour. | Every page, including made-up ones: 403 Cloudflare challenge                                 | off (never informative); closes by age and expiry | high        |
| Jobicy         | window           | Latest run saw 282, posted 5–9 Dec only; median visibility 3.7 days.                                                                                             | Long-unseen listing 410; made-up 404; open 200                                               | on, 200 confirms open                             | high        |
| Arbeitnow      | window           | Latest run saw 37, posted 3–9 Dec; 10-page budget over a mostly non-remote feed.                                                                                 | Long-unseen listing 410; made-up 410; open 200                                               | on, 200 confirms open                             | high        |
| Arbeitnow UK   | window           | Same adapter and pattern (3 of 44 seen).                                                                                                                         | Not probed (same platform as Arbeitnow)                                                      | on, 404/410 only; 200 does not confirm open       | medium      |
| RemoteOK       | window           | Latest run saw 34, posted 6–9 Dec (the API returns the newest ~100 posts).                                                                                       | Made-up 404; a 30-day-old unseen listing still 200 with apply button, no closed marker found | on, 404/410 only; 200 does not confirm open       | medium      |
| WeWorkRemotely | **complete**     | Latest run saw 214 of 255, spanning the whole 30-day window (oldest seen posted 10 Nov); 41 listings vanished from inside that range.                            | Vanished listing and made-up URL: 301 to the home page; open 200                             | on, redirect to `/` is a closed marker            | medium-high |
| Remotive       | window (assumed) | Only one run of history (6 records).                                                                                                                             | Not probed (no closed sample)                                                                | on, 404/410 only                                  | low         |
| WorkingNomads  | window (assumed) | Only one run of history (10 records). Listing URLs redirect to employers' sites.                                                                                 | n/a                                                                                          | off (would hit third-party hosts)                 | low         |

Re-evaluate Remotive and WorkingNomads after two weeks of history; change `SOURCE_LIFECYCLE` in `agent/config.py`.

### Link checks

Each run checks up to 250 listing URLs (`--link-check-budget`) within 180 seconds (`--link-check-seconds`), only on the source's own host, only listings not confirmed open for 24 hours and not checked in the last 10 hours. Listings with one strike go first, then the longest unconfirmed; hosts are interleaved. Each host's robots.txt is fetched once per run and obeyed, including wildcards and `Crawl-delay`; a robots.txt that answers 401/403/429/5xx or fails means no checks on that host that run (404 means everything is allowed). At most one request per 1.1 seconds per host. Redirects are not followed blindly: only same-host redirects, at most two hops. Three consecutive 403/429/503 (or a Cloudflare challenge), or one 429, back the host off for 24 hours or its `Retry-After`, whichever is longer (persisted in `agent/state/lifecycle.json`); three consecutive network errors stop the host for the run. Requests are plain GETs whose bodies are not read. Before a host's first listing, one listing that this run's feed just listed (so it is open) is requested as a control: if the host answers "gone" for it (404/410/closed marker), the host is treated as broken (a URL scheme change, an error page, a bot block), nothing on it is checked that run and no strike is recorded. The global guard below cannot catch this on its own, because the request budget keeps link-check closures far under 25 % of all open listings in any one run. The report lists each host's control answer under `link_checks.controls`.

Switches: `--no-link-checks` or `DEVJOBS_LINK_CHECKS=off`; `--no-link-check-source SOURCE` (repeatable); `link_check` per source in `SOURCE_LIFECYCLE`. `--test` skips link checks unless `--link-checks` is given.

### Tombstones and the website

`src/lib/closed-jobs.json` (`format: devjobs-closed-jobs`) holds one tombstone per line: title, company, source, posted/updated date, first seen, last confirmed open, closed date, reason, evidence, grace end (`expires_at`), tags, categories, location, and `archive_id`. Tombstones past `expires_at` are pruned at each refresh. `npm run data` turns them, plus any listing that aged out or expired since the scrape, into 256 shards keyed by the listing ID (`src/generated/closed-jobs/`), staged as Worker-only assets like the detail chunks. During the grace period the old URL (canonical slug, ID, or a stale slug ending in the ID) shows "This role has closed" with similar open roles, `noindex`, no JobPosting and no apply link; afterwards it is a 404. Listings that age out between scrapes behave the same from the moment they age.

### Archive

Every closed listing's full record is written once to the orphan branch `job-archive` (never merged into `main`, so `main` does not grow), pushed by the refresh workflow with the default `GITHUB_TOKEN`:

```
archive/2026/12/2026-12-11T00.jsonl.gz   gzip JSON Lines, one record per closed listing, by UTC hour of the closing run
archive/2026/12/2026-12-11T00.ids        archive_id of each record in that file
```

Files are created once and never rewritten; another batch for the same hour gets `-2`, `-3`. `publish` skips any `archive_id` already present (the id is derived from source, source ID or URL, and first-seen date), so re-runs never duplicate records. The workflow settles (empties) the outbox only after a successful push; if the push fails it warns and the outbox is committed to `main` and retried next run.

Record (`schema: devjobs-archive/1`): `archive_id`, `closed_at`, `reason`, `evidence`, `source`, `source_id`, `url`, `posted_at`, `updated_at`, `first_seen_at`, `last_seen_at`, `last_confirmed_open`, `valid_through`, `days_listed_min` (first seen → last confirmed open), `days_listed_max` (first seen → closed), and `job` (the complete snapshot record, description included). Time-to-close lies between the two bounds.

Reading it back:

```sh
git fetch origin job-archive && git worktree add ../job-archive job-archive
python -m agent.archive read --archive-dir ../job-archive --since 2026-12 --until 2027-01 > closed.jsonl
zcat ../job-archive/archive/*/*/*.jsonl.gz | jq -c '{source, reason, days_listed_max}'
```

### Reports and dry runs

The JSON report (`--report`) has a `lifecycle` section: closed counts by reason and by source, guard state, absence misses, link checks (requests, outcomes by source and signal, hosts stopped, robots state, what was not reached), tombstones held/added/pruned/reopened, and records queued for the archive. A short summary is logged and, in Actions, added to the run summary.

```sh
# No network: age/expiry closures and tombstone pruning on copies, with the clock moved forward
python -m agent.main --offline --now 2026-12-25T00:00:00Z --jobs-file /tmp/jobs.json \
  --closed-file /tmp/closed-jobs.json --state-dir /tmp/state --report /tmp/report.json
```

Expected volume: about 190 closures a day at today's intake; one twice-daily batch is roughly 300 records and 650 KB gzip in the archive; the tombstone file settles around 2.5 MB.

## Application integration

Rich metadata stays in server/build data; listing pages still send compact summaries. Job pages show source-provided employment/seniority, time-zone restrictions, last-seen dates, and listing expiry when available. Source tags participate in search. Application buttons preserve Himalayas' supplied application URL; source attribution links remain separately visible. Company logo URLs are captured but are not automatically loaded from third parties.

Remotive and Himalayas require restrictions on onward distribution, and the employer ATS boards (Greenhouse, Lever, Ashby) are meant for the employers' own careers pages. These listings remain available in on-site discovery but are excluded from the public `/api/jobs`, RSS feed, and JobPosting markup. This also applies to legacy records whose snapshot does not have an explicit policy flag. Structured salary markup is emitted only for eligible sources with complete, validated currency/period/bounds. No signup gate is added.

A successful scrape changes the bundled snapshot. Rebuild the frontend to publish the new data. This change does not itself deploy a site or populate new listings without a successful network run.

## Verification

```sh
python -m unittest discover -s agent/tests -v
npm run check
npx playwright test tests/browser/lifecycle.spec.ts
npm run build
npm run verify:build
```

Source tests use synthetic contract fixtures and `httpx.MockTransport`: all adapters, malformed records, partial failures, cursor/numbered pagination, request caps, retries, gzip, salary units, eligibility, expiry, HTML safety, and merge behavior run without network access. These tests do not replace live upstream checks.

During implementation, official source documentation and example responses were inspected via web browsing. Direct Python requests in this workspace failed DNS resolution, so an end-to-end live scrape and new-listing counts could not be verified. The checked-in job snapshot was not replaced with fixtures or unverified data.
