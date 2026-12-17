<p align="center">
  <img src="public/favicon.svg" alt="DevJobs logo" width="48" height="48" />
</p>

<h1 align="center">DevJobs</h1>

<p align="center">
  <strong>A free, privacy-first index of remote developer jobs.</strong>
  <br />
  Listings from eight public job feeds and employers' own job boards, refreshed twice a day. No sign-up, nothing estimated, and you always apply at the source.
</p>

<p align="center">
  <a href="https://www.devjobs.site">Live site</a> · <a href="#features">Features</a> · <a href="#how-it-works">How it works</a> · <a href="#getting-started">Getting started</a> · <a href="#public-api-and-feeds">API</a> · <a href="#deployment">Deployment</a> · <a href="#contributing">Contributing</a>
</p>

---

## What DevJobs is

DevJobs collects remote engineering jobs from public RSS and JSON feeds (We Work Remotely, Remotive, Remote OK, Working Nomads, Jobicy, Himalayas, Arbeitnow and Arbeitnow UK) and from employers' own Greenhouse, Lever and Ashby job boards, cleans them up, and serves them as a fast, searchable site. A few rules run through the whole codebase:

- **No accounts.** Saved jobs, statuses, skills and theme live in the visitor's browser (`localStorage`). No email is collected anywhere.
- **Nothing invented.** Pay, location, time zone and job type come from the source. Pay is never converted between currencies or annualised, and every statistic states its sample size.
- **Apply at the source.** DevJobs links to the original listing and never handles applications.
- **Respect the boards.** Remotive and Himalayas restrict onward distribution, and the Greenhouse, Lever and Ashby APIs are meant for employers' own careers pages, so their listings are browsable on the site but left out of the API, RSS feeds and `JobPosting` markup.

## Features

### Search and filters (`/jobs`)

- Whole-word search across title, company, skills, role, tags and location.
- Filters for **country** and **region** (17 regions, such as Europe, DACH, Latin America and APAC), with a "named only" switch to hide worldwide jobs.
- **Time zone filter**: pick a UTC offset (or tap "Use my time zone") to see jobs within ±1 hour. Listings that state no time zone are included unless you tick "Only listings that state time zones".
- Facets for **skill**, **role**, **seniority**, **job type**, **posted within** (24 hours, week, any time), **salary listed** and **source board**, each with live counts. Skills and roles come from a taxonomy of 68 technologies and 34 roles, and only values with matches are shown.
- Sort by **newest**, **highest pay** (annual USD first; other currencies are not converted) or **company A–Z**.
- 20 results per page, paginated on the server. Every filter lives in the URL, so searches are shareable and the form works without JavaScript. Active filters show as removable chips, and on mobile the filters open in a sheet.
- **RSS alerts**: any filtered search can be followed in an RSS reader (25 newest matches) through "Get job alerts via RSS".

### Job pages (`/jobs/[slug]`)

- Key facts (work from, salary, type, seniority, posted date), a "Where you can work from" block (countries, regions, time zones, the location as written) and the description from the source.
- An "Apply on {source}" button (sticky on mobile) and a save toggle.
- "About this listing": source, posted date, when it was last confirmed open, expiry, and other boards it's listed on. Older listings show a "check that the role is still open" notice.
- Up to 3 similar roles, ranked by shared skills and role.
- Cross-posted duplicates point to one primary copy. Old ID or title URLs redirect to the current slug.
- **Closed listings** keep their URL for 30 days with a "This role has closed" page and similar open roles, then return 404.

### Browse pages

- **Home (`/`)**: quick search, a dozen featured jobs (one per company), links into every browse page, market numbers and a short note on how the index works. Old homepage search links (`/?q=react`) redirect to `/jobs`.
- **`/remote-jobs`**: an index of landing pages by skill, role, seniority, job type, worldwide, country and region (for example `/remote-jobs/react`, `/remote-jobs/senior`, `/remote-jobs/in/germany`, `/remote-jobs/in/emea`).
- Combination pages such as `/remote-jobs/python/senior` or `/remote-jobs/react/in/europe` when there are at least 8 jobs from 3 companies.
- Each landing page shows a short answer, stats (open roles, companies, median pay with sample size), up to 25 listings, a facts table, related pages and an FAQ. Pages appear from 3 jobs, and from 10 jobs they're indexable and get their own RSS feed. Thresholds live in `src/shared/hub-config.ts`.
- **`/companies`** and **`/companies/[slug]`**: who's hiring the most, an A–Z index, and a page per company with its open roles, the boards it posts on and recently closed roles.
- **`/salaries`** and **`/salaries/[slug]`**: median pay, middle half and pay bands overall and per skill or role (by seniority and by country), built only from structured annual USD ranges.
- **`/insights`**: market numbers: skills in demand, roles, where you can work from, pay bands, and listings by source and age, with a methodology section.
- **`/about`**, **`/privacy`** and **`/terms`** explain the sources, how listings are maintained and what stays in your browser. The old category URLs under `/q/[keyword]` redirect to the browse pages.

### Your tools (no account)

- **Saved board (`/saved`)**: save any job and move it through Saved, Applied, Interviewing and Offer (status menu, or drag between columns on wide screens). Export to CSV. Stays in sync across tabs and holds up to 1,000 jobs.
- **For you (`/matches`)**: enter up to 20 skills and get jobs ranked by how many of them each listing mentions. Matching runs in the browser, and a badge ("2 of 3 skills") then shows on job rows and job pages across the site; the job page also names the matched skills.
- **Dark mode**: system, light or dark, applied before first paint.

### For machines

- Public JSON API at `/api/jobs`, with an OpenAPI 3.1 description at `/api/openapi.json`.
- RSS 2.0 feeds: `/feed.xml` (100 newest), one per indexable landing page under `/feeds/remote-jobs/...`, and per-search feeds from `/api/alerts`.
- `/sitemap.xml` (an index of page, company and job sitemaps), `/robots.txt` with named groups for AI crawlers and content signals, and `/llms.txt` with key facts and links.
- Structured data: `Organization` and `WebSite` everywhere, `CollectionPage`, `ItemList` and `BreadcrumbList` on listing pages, and `JobPosting` on eligible job pages. Filtered searches, personal pages and closed listings are `noindex`.
- `/api/status` reports the deployed commit, build time, snapshot time and active job count.

### Quality and privacy

- Accessibility: skip link, landmarks and labels, visible focus, reduced-motion support, and axe checks in both themes in the browser tests.
- Analytics are optional and privacy-first: Cloudflare Web Analytics or Vercel Web Analytics, both honouring Do Not Track and never sending search text, saved skills or destination URLs.
- Security headers on every page and API response (nosniff, frame denial, referrer and permissions policies, a minimal CSP).

## How it works

```
 8 public feeds (RSS / JSON)
          │  twice a day, GitHub Actions (scrape.yml), after the Python tests pass
          ▼
 Python scraper (agent/)  ── validate, clean, dedupe, close stale listings, polite link checks
          │
          ▼
 src/lib/jobs.json · src/lib/closed-jobs.json · agent/state/
          │  gates: listing quality → next build → SEO audit
          ▼
 commit to main ──► Cloudflare Workers Builds deploys ──► seo-notify.yml pings IndexNow (and Google, if set up)
          │
          └─► closed listings are archived to the `job-archive` branch
```

- **The snapshot is the database.** `src/lib/jobs.json` (about 45 MB) is committed. `npm run data` (`scripts/build-job-data.ts`) runs before `dev`, `build`, `typecheck` and `test` and turns it into a small bundled index, 25-job detail chunks and closed-listing shards in `src/generated/` (git-ignored). Pages read details on demand, which keeps the Cloudflare Worker under its size limit.
- **Listing lifecycle.** Listings close 30 days after they were posted or updated, when their expiry date passes, or when the source shows they're gone: two "gone" link checks on different runs, or, for complete feeds (We Work Remotely, Greenhouse, Lever and Ashby), two healthy runs without them. Link checks are off for Himalayas and Working Nomads. If a run would remove 10 or more listings and over a quarter of what's open, those removals are held back; age and expiry closures always apply. Settings are in `agent/lifecycle_policy.json`, and the full rules in [docs/SCRAPER.md](docs/SCRAPER.md).
- **Enrichment at build time.** Modules in `src/shared/` detect skills and role (`taxonomy.ts`), countries, regions and worldwide eligibility (`locations.ts`, `regions.ts`), seniority and a quality score (`signals.ts`), and cross-board duplicates (`duplicates.ts`). The quality score orders listings; it never hides them.
- **Freshness.** Pages trust the snapshot for 36 hours. `freshness.yml` checks the live site every 6 hours and fails if the catalog is older than that.

## Project structure

```
devjobs.site/
├── src/
│   ├── app/                 # Next.js App Router: pages, API routes, feeds, sitemaps, robots, llms.txt
│   ├── components/          # UI by area: directory, jobs, hubs, home, content, matches, saved, site, ui
│   ├── shared/              # Framework-neutral logic: filtering, enrichment, hubs, SEO, storage, analytics
│   └── lib/                 # jobs.json and closed-jobs.json snapshots, page metadata helpers
├── agent/                   # Python scraper, lifecycle, link checker, archive (+ tests/, state/)
├── scripts/                 # Data build, build target picker, Cloudflare staging, checks
│   └── seo/                 # SEO audit gate and search-engine notifier
├── tests/                   # node:test unit tests (*.test.ts) and Playwright specs (browser/)
├── cloudflare/              # Custom OpenNext incremental cache
├── docs/                    # Design system, scraper, SEO, release checks, audits
├── reports/                 # Market research
├── public/                  # Icons, social image, IndexNow key file
└── .github/workflows/       # CI, scraping, freshness, SEO notify
```

## Getting started

**You need** Node.js 22.12 or newer and, for the scraper only, Python 3.12. No API keys or environment variables are needed to run the site locally.

```sh
git clone https://github.com/pranavv00/devjobs.site.git
cd devjobs.site
npm ci
npm run dev          # http://localhost:3000 (builds src/generated/ first)
```

Job data comes from the checked-in snapshot, so you don't need to scrape to develop. To refresh it yourself, see [Python scraper](#python-scraper).

> This project uses Next.js 16, which has breaking changes from older versions. Read [AGENTS.md](AGENTS.md) before changing framework code.

### Scripts

| Command                                            | What it does                                                          |
| -------------------------------------------------- | --------------------------------------------------------------------- |
| `npm run dev`                                      | Dev server                                                            |
| `npm run check`                                    | ESLint (zero warnings) + TypeScript + unit tests                      |
| `npm run lint` / `typecheck` / `test`              | Each of the above on its own                                          |
| `npm run format` / `format:check`                  | Prettier                                                              |
| `npm run build`                                    | Production build (picks Next.js or Cloudflare via `scripts/build.ts`) |
| `npm run start`                                    | Serve the production build                                            |
| `npm run test:browser`                             | Playwright tests (run `npm run build` first)                          |
| `npm run check:python`                             | Python scraper tests                                                  |
| `npm run seo:audit`                                | SEO audit of a built site (`--full`, `--strict`, `--base-url <url>`)  |
| `npm run seo:notify -- --dry-run`                  | Show what would be sent to IndexNow / Google                          |
| `npm run data`                                     | Rebuild `src/generated/` from the snapshot (`-- --force` to force)    |
| `npm run build:cloudflare`                         | OpenNext Cloudflare build, asset staging and Worker size check        |
| `npm run preview:cloudflare` / `deploy:cloudflare` | Run in local `workerd` / deploy with Wrangler                         |
| `node --import tsx scripts/listing-quality.ts`     | Per-source data quality report (fails on invalid records)             |
| `node scripts/check-freshness.mjs [url]`           | The live freshness check that `freshness.yml` runs                    |

## Testing and CI

| Suite            | Where                     | Covers                                                                                                         |
| ---------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Unit (node:test) | `tests/*.test.ts`         | Filtering and query parsing, enrichment, locations, hubs, catalog, codec, lifecycle, SEO, notifier, Cloudflare |
| Browser          | `tests/browser/*.spec.ts` | Search, filters, saves, cross-tab sync, CSV, hubs, closed jobs, no-JS, mobile widths, axe in light and dark    |
| Python           | `agent/tests/`            | Every source adapter, pagination, retries, lifecycle and link checks                                           |
| SEO audit        | `scripts/seo/`            | Page basics, canonicals, `JobPosting` validity, sitemaps, robots.txt, feeds, OpenAPI                           |

```sh
npx playwright install chromium   # once
npm run build && npm run test:browser
pip install -r agent/requirements.txt && npm run check:python
```

GitHub Actions workflows (`.github/workflows/`), each also runnable by hand:

| Workflow         | When                                       | What                                                                                                               |
| ---------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `main.yml`       | Every PR and push to `main`                | Format, lint, typecheck, unit tests, build (must not change tracked files), SEO audit, browser tests, Python tests |
| `scrape.yml`     | 00:00 and 12:00 UTC                        | Python tests, scrape, listing-quality gate, build + SEO audit gate, archive closed listings, commit snapshot       |
| `freshness.yml`  | Every 6 hours                              | Fails if the live catalog or API is empty, or the catalog is over 36 hours old                                     |
| `seo-notify.yml` | After each refresh and code push to `main` | Waits for the deploy, diffs the live sitemap and notifies IndexNow (and the Google Indexing API if configured)     |

## Python scraper

Uses only public feeds: no paid APIs, logins or browser automation. It keeps only remote developer roles, writes the snapshot atomically, and keeps the old snapshot if every source fails.

```sh
pip install -r agent/requirements.txt
python -m agent.main --test                      # fetch and validate, write nothing
python -m agent.main                             # update jobs.json, closed-jobs.json and agent/state/
python -m agent.main --list-sources              # show configured sources
python -m agent.main --source Jobicy --test      # one source
python -m agent.main --report scrape-report.json # source health report
python -m agent.main --offline --test            # age/expiry closures only, no network, no writes
```

A full run also checks up to 250 listing pages on the boards. Link checks respect `robots.txt`, back off from hosts that refuse, and never close a listing on an unclear answer (turn them off with `--no-link-checks`). Source endpoints, field rules and the lifecycle are documented in [docs/SCRAPER.md](docs/SCRAPER.md).

## Public API and feeds

### `GET /api/jobs`

```
GET /api/jobs?q=react&country=DE&salary=1&experience=senior&page=1&limit=24
```

| Param        | Values                                                                                    |
| ------------ | ----------------------------------------------------------------------------------------- |
| `q`          | Search words, all must match (max 150 chars)                                              |
| `skill`      | Technology slug, for example `react` or `python`                                          |
| `role`       | Role slug, for example `frontend` or `devops`                                             |
| `country`    | ISO-2 code such as `DE`; includes worldwide jobs unless `strict=1`                        |
| `region`     | Region slug such as `europe`, `dach` or `apac`; includes worldwide jobs unless `strict=1` |
| `strict`     | `1` to drop worldwide jobs from a country or region filter                                |
| `tz`         | UTC offset in hours, such as `5.5`; matches within ±1 hour                                |
| `tz_only`    | `1` to drop listings that state no time zone                                              |
| `location`   | Whole-phrase match on the location text                                                   |
| `experience` | `intern`, `junior`, `mid`, `senior`, `lead`                                               |
| `type`       | `FULL_TIME`, `PART_TIME`, `CONTRACTOR`, `INTERN`, `TEMPORARY`, `VOLUNTEER`, `OTHER`       |
| `days`       | `1`, `7`, `30`                                                                            |
| `salary`     | `1` for listings that state pay                                                           |
| `source`     | Internal board name, such as `WeWorkRemotely` or `Jobicy`                                 |
| `sort`       | `newest` (default), `salary`, `company`                                                   |
| `page`       | Default 1                                                                                 |
| `limit`      | Default 24, max 100                                                                       |

Malformed values are ignored. Unknown skill, role or source values match nothing, and unknown places match only worldwide jobs. The response is `{ "jobs": [...], "total", "page", "limit" }`, cached for 5 minutes. There's no API key or rate limit, so please be gentle.

Remotive, Himalayas, Greenhouse, Lever and Ashby listings are excluded. Only Himalayas listings state time zones today, so in the API `tz` has no effect and `tz_only=1` returns nothing. Unlike the feeds, the API also returns cross-posted duplicates and non-engineering listings. Attribution terms are in the OpenAPI document: name the source, link the original listing and send applicants there.

### Feeds

- `/feed.xml`: the 100 newest listings.
- `/feeds/remote-jobs/{skill|role|level|type}.xml`, `/feeds/remote-jobs/in/{place}.xml` and `/feeds/remote-jobs/worldwide.xml`: the 50 newest per landing page.
- `/api/alerts?<same filters as /api/jobs>`: the 25 newest matches for a search.

All feeds are RSS 2.0 and skip sources that don't allow redistribution.

## Deployment

Production runs on **Cloudflare Workers** through the [OpenNext adapter](https://opennext.js.org/cloudflare), and Workers Builds deploys every push to `main` (`wrangler.jsonc`, `open-next.config.ts`, `cloudflare/incremental-cache.ts`). In **Workers & Pages → devjobs-site → Settings → Build**:

| Setting        | Value                      |
| -------------- | -------------------------- |
| Build command  | `npm run build:cloudflare` |
| Deploy command | `npx wrangler deploy`      |

`npm run build` detects Workers Builds and runs the Cloudflare build there, and a plain `next build` elsewhere. `DEVJOBS_TARGET=next|cloudflare` forces one. The Cloudflare build prerenders job, company and landing pages and stages detail chunks under `cdn-cgi/`, which only the Worker's `ASSETS` binding can read.

`vercel.json` (Vercel) and `railway.json` (Railway: `npm run start`, health check `/`) are kept for other hosts. On Node hosts only the first 24 job pages are prerendered unless `DEVJOBS_PRERENDER=all`; the rest render on demand.

Release checks and what to do when freshness fails: [docs/PRODUCTION-READINESS.md](docs/PRODUCTION-READINESS.md). One-time search engine and Cloudflare setup: [docs/SEO-AUTOPILOT.md](docs/SEO-AUTOPILOT.md).

### Environment variables

All optional, and read at build time unless noted. Local defaults are in [.env.example](.env.example); notifier settings are in [docs/SEO-AUTOPILOT.md](docs/SEO-AUTOPILOT.md).

| Variable                                  | What it does                                                                                                                                  |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_CF_WEB_ANALYTICS_TOKEN`      | Cloudflare Web Analytics token. Replaces Vercel Web Analytics. Don't also turn on Cloudflare's automatic beacon.                              |
| `NEXT_PUBLIC_ENABLE_ENGAGEMENT_ANALYTICS` | `true` sends custom events (search, filter, save, apply) through Vercel. Needs a plan with custom events.                                     |
| `GOOGLE_SITE_VERIFICATION`                | Search Console HTML-tag token                                                                                                                 |
| `BING_SITE_VERIFICATION`                  | Bing Webmaster Tools `msvalidate.01` token                                                                                                    |
| `CANONICAL_HOST_REDIRECT`                 | `1` redirects `devjobs.site` to `www`. Leave unset until the `www` DNS record works, or the site goes down.                                   |
| `DEVJOBS_TARGET`                          | `next` or `cloudflare` to force a build target                                                                                                |
| `DEVJOBS_PRERENDER`                       | `all` prerenders every job page on Node hosts (the Cloudflare build sets it)                                                                  |
| `GOOGLE_INDEXING_SERVICE_ACCOUNT`         | GitHub secret for `seo-notify.yml` that turns on the Google Indexing API (repository variable `GOOGLE_INDEXING_DAILY_BUDGET` sets the budget) |
| `DEVJOBS_LINK_CHECKS`                     | Scraper, at run time: `0` turns off link checks                                                                                               |

## Docs

| Doc                                                                                                        | Read it for                                                         |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [AGENTS.md](AGENTS.md)                                                                                     | Notes on this Next.js version, for people and coding agents         |
| [docs/DESIGN.md](docs/DESIGN.md)                                                                           | Design system: principles, tokens, components, landing page anatomy |
| [docs/SCRAPER.md](docs/SCRAPER.md)                                                                         | Sources, data quality, listing lifecycle, archive                   |
| [docs/SEO-AUTOPILOT.md](docs/SEO-AUTOPILOT.md)                                                             | SEO gate, adding a technology or role, search-engine notifications  |
| [docs/PRODUCTION-READINESS.md](docs/PRODUCTION-READINESS.md)                                               | Release checks and product decisions                                |
| [docs/PRODUCTION_AUDIT.md](docs/PRODUCTION_AUDIT.md), [docs/devjobs.site-audit/](docs/devjobs.site-audit/) | Earlier audits (historical)                                         |
| [reports/](reports/)                                                                                       | Market research                                                     |

Run `npm run dev` and open `/styleguide` to see the UI components (dev only; it returns 404 in production).

## Contributing

1. Create a branch from `main`. Never push to `main` directly.
2. Make the change, with comments where the next engineer would need them.
3. Run `npm run format:check`, `npm run check` and, for data or scraper changes, `npm run check:python`. For page changes, also run `npm run build && npm run seo:audit` and `npm run test:browser`.
4. Open a pull request that says what changed, why, how you verified it and how to roll it back, with a before/after (screenshots for UI, numbers or behaviour otherwise).

Found a broken listing or a bug? [Open an issue](https://github.com/pranavv00/devjobs.site/issues).

## License

The code is dual-licensed under either of these, at your choice:

- [MIT License](LICENSE-MIT)
- [Apache License, Version 2.0](LICENSE-APACHE)

Both let you use, change and share the code, including commercially, as long as you keep the copyright notice. Apache 2.0 also includes an explicit patent grant. Unless you say otherwise, any contribution you submit is dual-licensed the same way, with no extra terms.

These licenses cover this project's own code. Job listing data, such as `src/lib/jobs.json` and `src/lib/closed-jobs.json`, belongs to the original job boards and employers it comes from and is not covered by these licenses. Fonts are loaded at build time from Google Fonts and keep their own licenses.

---

<p align="center">
  Built with Next.js, React and Python · <a href="https://www.devjobs.site">devjobs.site</a>
</p>
