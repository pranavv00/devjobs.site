# SEO autopilot

DevJobs (https://www.devjobs.site) gets new listings twice a day and nobody checks pages by hand.
This page explains everything that keeps search engines and AI assistants well served without
manual work: what happens at each refresh, the one-time setup, how to read the reports, and how
to teach the site a new technology or role.

## 1. What happens automatically at every refresh

1. **Scrape** (`.github/workflows/scrape.yml`, twice a day). The scraper writes the new snapshot
   `src/lib/jobs.json`. Nothing is published yet.
2. **SEO gate.** The same job builds the whole site from the new snapshot, starts it on the
   runner and runs `npm run seo:audit` against it (section 3). This adds about three minutes.
   - **Errors** fail the job. The new snapshot is **not** committed, so nothing is deployed and
     the live site keeps serving the previous data. The run shows red and the summary page says
     why.
   - **Warnings** are listed in the summary but never block a refresh.
3. **Commit and deploy.** If the gate passed, the snapshot is committed and Cloudflare Workers
   Builds deploys it.
4. **Tell search engines** (`.github/workflows/seo-notify.yml`). After the deploy, the notifier
   sends new, changed and removed pages to IndexNow (Bing and others) and, if set up, to Google's
   Indexing API (section 4).

Every page derives its own search data from the listing, with nothing typed by hand:

- **Job pages**: title `{Title} at {Company} · Remote ({where}) · {salary}` (trailing parts are
  dropped to stay near 60 characters). Search titles longer than 70 characters are shortened.
  When titles collide, the page adds location, date, source or a listing reference. The heading
  and structured data retain the employer's full job title. The description uses
  the facts plus the opening of the listing. The page adds `JobPosting` structured data when every required fact is real: a source that allows
  redistribution (never Himalayas or Remotive), a real posting date, and eligible countries named
  by the source or by the listing's own location text. A listing open to "Europe" or
  "Worldwide" gets no `JobPosting`, because we will not guess countries. Salary is included only
  when the source gave a structured amount, currency and period.
- **Listings search engines should not show** (expired, not an engineering role) carry
  `noindex`. A listing found on a second job board points search engines at the first copy
  (canonical link). Filtered searches (`/jobs?…`) are `noindex` and robots.txt asks crawlers not
  to fetch them.
- **Site-wide**: Organization and WebSite structured data on every page, social-card tags, and
  `robots.txt` (generated from one list in `src/shared/seo.ts`) that welcomes search engines and
  the major AI crawlers and assistants, signals `search=yes, ai-input=yes, ai-train=yes`, and
  points at the sitemap. Programs and AI assistants can use the job API, described at
  `/api/openapi.json`; API JSON is never indexed (`X-Robots-Tag: noindex`).

## 2. One-time setup

All of these are optional except the Cloudflare checks; the site works without them.

### Google Search Console and Bing Webmaster Tools (verification)

1. Add the property `https://www.devjobs.site` in
   [Search Console](https://search.google.com/search-console) and choose **HTML tag**
   verification. Copy only the `content` value of the tag it shows.
2. Do the same in [Bing Webmaster Tools](https://www.bing.com/webmasters) (HTML meta tag
   option); copy the `content` value.
3. In the Cloudflare dashboard open the Worker, then **Settings → Build → Variables and
   secrets**, and add build variables `GOOGLE_SITE_VERIFICATION` and `BING_SITE_VERIFICATION`
   with those values. They are read when the site is built, so trigger a new deploy (or wait for
   the next refresh), then press **Verify** in each tool. The tags only appear when the variables
   are set.
4. In both tools, submit `https://www.devjobs.site/sitemap.xml`.

### Google Indexing API (optional)

See "Notifier setup" in section 5. Without it, Google still finds every page through the sitemap.

### Cloudflare settings

- **DNS for `www`.** The canonical address is `https://www.devjobs.site`, but the `www` record is
  currently missing. Add it (Workers → your Worker → **Settings → Domains & Routes → Add custom
  domain** `www.devjobs.site`).
- **Redirect the bare domain to `www`, only after `www` works.** Set the build variable
  `CANONICAL_HOST_REDIRECT=1` and redeploy. It is off by default on purpose: switched on while
  `www` does not resolve, it would send every visitor to an address that does not exist and take
  the whole site down. Check that `https://www.devjobs.site/` loads first.
- **Leave AI crawler blocking off.** Under **Security → Bots**, keep "Block AI bots" off and do
  not enable Cloudflare's managed robots.txt: both would override our `robots.txt`, which already
  welcomes these crawlers and sets the content signals.

## 3. The SEO audit gate (`npm run seo:audit`)

Run it locally after `npm run build`:

```sh
npm run seo:audit                      # starts the built site on port 3220 and audits it
npm run seo:audit -- --full            # every job page instead of a sample of 300
npm run seo:audit -- --base-url http://127.0.0.1:3000   # audit a server that is already running
npm run seo:audit -- --strict          # warnings fail too
npm run seo:audit -- --help
```

When it starts the server itself, it pins the job catalog's clock (of that server and of its own
cross-checks) to the moment the build finished prerendering (`.next/prerender-manifest.json`), so a
listing that crosses the 30-day limit between build and audit cannot make on-demand pages disagree
with the prerendered sitemap and landing pages and fail a healthy refresh. With `--base-url` the
server's own clock is used.

It knows no page list: it reads the sitemap (a single file or a sitemap index), recognises page
types by URL shape and page signals, and follows links, so new landing pages are covered
automatically. It checks:

| Area                        | What must hold                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pages in the sitemap        | Every non-job page plus 300 job pages (the 150 newest and 150 chosen by a fixed hash; `--full` for all): status 200, canonical equal to the page on `https://www.devjobs.site`, not `noindex`, a non-empty unique title and description, exactly one `<h1>` and one `<main>`, a language, Open Graph tags with a working image, valid JSON-LD, unique element ids, safe `target="_blank"` links |
| JobPosting                  | All required properties, `directApply` a boolean, posting date not in the future, `validThrough` not in the past, named countries for remote jobs, valid salary units, and never on a Himalayas or Remotive listing or a `noindex` page                                                                                                                                                         |
| Sitemap hygiene             | No duplicates, only `https://www.devjobs.site` URLs, valid `lastmod` not in the future, at most 50,000 URLs and 50 MB per file, at most one index level, and no job page that the site itself would mark not indexable                                                                                                                                                                          |
| Link crawl                  | From the home page and every landing page, three links deep: no broken internal links; an indexable page found by crawling but missing from the sitemap is an error; links to redirects or `noindex` pages are warnings                                                                                                                                                                         |
| Must not be indexable       | A filtered search, a duplicate listing, a non-engineering listing and a listing from a source that forbids republishing are `noindex` or point elsewhere, and are not in the sitemap                                                                                                                                                                                                            |
| Machine files               | `robots.txt` parses, names the sitemap and blocks no sitemap URL; `/llms.txt` (when present) has no dead links; feeds are well-formed and carry no restricted source; `/api/openapi.json` parses; API JSON is `noindex`                                                                                                                                                                         |
| Taxonomy (information only) | Share of live jobs with no detected role or skill, and the most common tags we do not recognise                                                                                                                                                                                                                                                                                                 |

### Reading an audit report

The summary (console, and the run's summary page on GitHub) starts with the verdict:
**PASS**, **PASS with warnings** or **FAIL**, then the counts and timings, then findings grouped
by check id with a few examples each. The complete list is in the JSON report: the
**seo-audit-report** artifact in CI, `.seo-state/seo-audit.json` locally.

- `page.*`: something wrong on a page (check id says what: canonical, title, h1, og…).
- `jobposting.*`: invalid job markup. Usually a source sent an odd value; the fix belongs in
  `jobSchema` (`src/shared/seo.ts`), which must leave out what it cannot state truthfully.
- `sitemap.*`: the sitemap lists something it should not, or is malformed.
- `links.*`: broken links, or a page reachable by links that the sitemap forgot.
- `noindex.*`, `robots.*`, `feed.*`, `openapi.*`, `api.*`, `llms.*`: the machine files.
- `links.noindex` warns about unexpected exclusions. The audit checks that linked personal
  pages, non-engineering listings and hubs excluded by the catalog keep their `noindex`
  directive. It reports confirmed exclusions as a note and fails if the directive is missing.
  Without the catalog, every link to a non-indexed page remains a warning.

Exit codes: `0` no errors, `1` errors (or warnings with `--strict`), `2` usage or setup problem
(no build, port taken).

If the gate blocks a refresh, the site is still serving the last good data: fix the cause on
`main` and the next scheduled refresh (or **Run workflow** on "Refresh job listings") retries.

## 4. Adding a technology or a role

The audit's taxonomy line lists the most common tags the site does not recognise. When one is a
real technology or role:

1. **Technology**: add an entry to `TECHNOLOGIES` in `src/shared/taxonomy.ts` (a `slug`, a
   `label`, lowercase `aliases`; mark short or common-word names `ambiguous: true`), and the same
   slug and label to `TECH_LABELS` in `src/shared/vocabulary.ts`. **Role**: add an entry to
   `ROLES` in `src/shared/taxonomy.ts` (order matters: the first matching pattern wins) and to
   `ROLE_INFO` in `src/shared/vocabulary.ts`. Use `kind: 'engineering'` only for developer roles;
   other kinds are kept out of search engines.
2. Run `npm test` (a test keeps the two files in sync) and open a pull request. The next refresh
   tags every listing with it; the API's `skill` / `role` values and the OpenAPI document follow
   automatically.

## 5. Telling search engines about changes (SEO notify)

The workflow **SEO notify** (`.github/workflows/seo-notify.yml`) runs:

| When                                                               | Why                                             |
| ------------------------------------------------------------------ | ----------------------------------------------- |
| After every successful **Refresh job listings** run (twice a day)  | New, changed and expired job listings           |
| After every push to `main` (except the listings bot's own commits) | Code deploys that add, change or remove pages   |
| When you start it by hand (Actions tab, "Run workflow")            | Checking or troubleshooting; dry run by default |

Each run does the following:

1. **Waits for the deploy.** Cloudflare deploys `main` a few minutes after each commit. The
   notifier polls `https://www.devjobs.site/api/status` until it reports the commit the run is for.
   That page lists the deployed commit, the build time and the number of active jobs. It waits up
   to 20 minutes. If the site reports no commit at all, it waits a fixed 8 minutes instead and
   checks that the sitemap looks fresh. Either way the report says which method was used.
2. **Reads the live sitemap.** This works with a single sitemap or a sitemap index that lists
   several sitemaps.
3. **Works out what changed** since the last run: new pages, changed pages (their "last modified"
   date moved) and removed pages.
4. **Tells IndexNow** about every new, changed and removed page in one request (or several if more
   than 10,000 URLs changed). IndexNow is a shared protocol: one submission reaches Bing, Yandex,
   Seznam, Naver, Yep and the other participating engines. No account or secret is needed.
5. **Tells Google** (only if you complete the setup below). Google's Indexing API only accepts job
   pages that carry job-posting structured data. The notifier opens each new or changed job page
   and only sends the ones that qualify, roughly a quarter of our jobs. It also tells Google when a
   job page has been taken down (it shows "not found" or is marked not-to-be-indexed). Google
   allows 200 of these messages per day. The newest jobs go first, then removals. Anything left
   over is sent on the next run.
6. **Writes a report** to the run's summary page and saves the list of pages it saw for the next
   run.

Google Search itself still finds everything else through the sitemap, which `robots.txt` points
to. Google does not take part in IndexNow.

### Notifier setup

#### IndexNow: nothing to do

The IndexNow key is the file `public/298ae3b19aa5481e0d93af5ae50218eb.txt`. Search engines check
that this file exists on the site, which proves the submissions come from the site owner. The key
is public by design. That file is the only place the key is stored: the notifier reads it from
there.

After the first deploy, check that
<https://www.devjobs.site/298ae3b19aa5481e0d93af5ae50218eb.txt> shows the key. Don't delete or
rename the file. To change the key, replace the file with a new `{key}.txt` whose content is the
new key, keeping exactly one such file in `public/`.

#### Google Indexing API (optional, about 15 minutes)

You only need this to notify Google directly about job pages. Without it, everything else still
works.

1. **Create a Google Cloud project.** Go to <https://console.cloud.google.com/>, sign in and create
   a project (any name, for example "devjobs-indexing").
2. **Turn on the API.** In that project, open "APIs & Services", then "Library". Search for
   **Web Search Indexing API** and click **Enable**.
3. **Create a service account.** This is a robot account. Go to "IAM & Admin", then "Service
   Accounts", then "Create service account". Give it any name; it needs no roles. Open it, go to
   the **Keys** tab, choose "Add key", then "Create new key", then **JSON**. A `.json` file
   downloads. Treat it like a password.
4. **Let the robot act for the site in Search Console.** Open
   <https://search.google.com/search-console> and select the www.devjobs.site property, which must
   already be verified as yours. Go to "Settings", then "Users and permissions", then "Add user".
   Paste the service account's email address (it ends in `.iam.gserviceaccount.com` and is also
   inside the JSON file as `client_email`). Set the permission to **Owner**. If Google doesn't
   allow this, add it as an owner through "Settings", then "Ownership verification", then "Add an
   owner".
5. **Give the key to GitHub.** In the GitHub repository, go to "Settings", then "Secrets and
   variables", then "Actions", then "New repository secret".
   - Name: **`GOOGLE_INDEXING_SERVICE_ACCOUNT`**
   - Value: the entire contents of the downloaded JSON file.

   Then delete the downloaded file from your computer.

6. **Optional:** if Google has granted you more than the default 200 requests a day, create a
   repository **variable** (not a secret) named **`GOOGLE_INDEXING_DAILY_BUDGET`** with the new
   number.

Check the setup with a dry run (below). The report's Google section should show the pages it
would send.

### Dry run: see what would be sent without sending anything

On GitHub: go to **Actions**, then **SEO notify**, then **Run workflow**. Leave **Dry run** ticked
and click **Run workflow**. Open the finished run to see the report. A dry run sends nothing and
does not change the saved list of pages. To make a real run by hand, untick **Dry run**.

On a computer with the repository checked out, after `npm ci`:

```sh
npm run seo:notify -- --dry-run --no-wait            # IndexNow plan only
npm run seo:notify -- --dry-run --no-wait --google-preview --max-page-checks 100
```

The second command also checks live job pages and shows what Google would receive, even without
the secret. Local runs keep their working files in `.seo-state/`, which git ignores, so they never
appear in `git status`. Use `--help` to see every option.

### Reading the report

Each run's summary page shows:

- **Deploy check.** `matched` means the expected version was live. `fallback` means the site
  reported no version, so the run waited a fixed time instead. `timeout` means a different version
  stayed live; the run notified for what was live, and the next run catches the rest.
- **Sitemap.** How many pages the live sitemap lists, and what they were compared with. If this
  says _first-run rules applied_, see "Lost state" below.
- **What changed.** A table of new, changed and removed pages by type (job pages, landing pages,
  company pages, other pages). Expand the lists to see the URLs.
- **IndexNow.** How many URLs were sent and the answer for each request:
  - `200 ok`: received.
  - `202 accepted`: received; the engine will check the key file shortly. This is normal for a
    first submission.
  - `400 bad-request`: the request was malformed. Not retried.
  - `403 forbidden`: the key file is missing or wrong on the live site. The URLs are kept and
    retried next run.
  - `422 unprocessable`: a URL doesn't belong to the site. Not retried.
  - `429 rate-limited`: too many requests. Retried with waits, then carried over to the next run.
- **Google.** The day's budget and how much is used, what was sent (`URL_UPDATED`, `URL_DELETED`),
  what was not sent and why (for example "no JobPosting structured data" or "page still live and
  indexable"), and how many items are queued for the next run.
- **Warnings.** Anything that needs a human. These also appear as yellow annotations on the run.

The full detail, including every URL and every request body, is in the run's
**seo-notify-report** artifact (`seo-report.json`).

### When things go wrong

A red (failed) run means a person needs to look. Problems on the search engines' side never fail
the run: they show up as warnings, and the work is retried on the next run.

| Situation                                                | What the pipeline does                                                                                                                           | What you do                                                                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Deploy slow or failed (expected version never goes live) | Warns, then notifies for whatever is live. The next run catches up.                                                                              | Check the Cloudflare Workers Builds dashboard if it repeats.                                                       |
| Site reports no version at all                           | Waits 8 minutes, checks the sitemap is fresh, and warns if the newest page is over 36 hours old.                                                 | Usually nothing. See "Other owners" below if it never shows a version.                                             |
| Sitemap unreachable or broken                            | **Fails (exit 3).** Sends nothing and keeps the saved state.                                                                                     | Check the site. The next successful run sends everything that was missed.                                          |
| Sitemap suddenly lost over half its pages                | **Fails (exit 3).** Sends nothing, on the assumption the site is broken.                                                                         | If the removal was intentional, run the workflow by hand with dry run unticked and **accept_mass_removal** ticked. |
| IndexNow answers 429 or a server error                   | Retries with increasing waits, then keeps the URLs for the next run (for up to 7 days).                                                          | Nothing.                                                                                                           |
| IndexNow answers 403                                     | Keeps the URLs and warns.                                                                                                                        | Check the key file URL above shows the key.                                                                        |
| Google secret missing                                    | Skips Google and notes it in the report.                                                                                                         | Optional: complete the Google setup.                                                                               |
| Google secret malformed                                  | **Fails (exit 2)**, before anything is sent.                                                                                                     | Paste the whole JSON file again as the secret.                                                                     |
| Google answers 403 (permission denied)                   | Stops sending to Google, keeps the queue and warns.                                                                                              | Check step 4 of the setup (Owner in Search Console) and that the API is enabled.                                   |
| Google daily quota used up (429)                         | Stops and keeps the rest queued for tomorrow.                                                                                                    | Nothing. Optionally request more quota from Google.                                                                |
| Lost state (first run, or no run for 14 days)            | First-run rules apply: only pages modified in the last 48 hours count as new, nothing is sent as removed, and the whole site is never submitted. | Nothing.                                                                                                           |

**Exit codes** (for anyone running the script directly): `0` done, including search-engine errors,
which are reported as warnings; `1` unexpected bug; `2` configuration error; `3` the live site was
unreadable or looked broken, and the state was kept.

### How state is kept between runs

After each completed real run, the notifier saves the URLs it saw and their "last modified"
dates. It also saves any IndexNow submissions still to retry, the Google queue and the day's Google
usage. All of this is one file, `state.json`, saved as the workflow artifact **seo-notify-state**
for 14 days. The next run downloads the newest one.

- **Why an artifact?** GitHub's cache can't be used here. GitHub only lets runs started by certain
  events save to the main branch's cache, and runs started after another workflow (like this one
  after the listings refresh) can only read it. Committing the file to the repository would need
  write access to the code. Artifacts work for every way this workflow starts and only need read
  access to the Actions tab.
- **Survives indefinitely:** each run saves a fresh copy, so with two or more runs a day it never
  expires.
- **Recovers cleanly when lost:** if no copy is found, the run follows first-run rules (see the
  table above).
- **No two runs at once:** a concurrency rule makes runs take turns, so two runs never read or
  write the state at the same time.
- **Starting over on purpose:** delete the `seo-notify-state` artifacts on the Actions page. The
  next run follows first-run rules.

### Known limits

- **Changed pages are detected by their "last modified" date in the sitemap.** Pages listed
  without one, such as the home page and landing pages today, are only reported when they appear
  or disappear. A code change that only alters their content isn't detected. Fix: whoever owns the
  sitemap can add a meaningful date to those entries (for example, the newest job date on a landing
  page).
- Job pages' "last modified" date is currently their posting date. A listing whose details change
  without a new posting date isn't detected as changed.
- Google's Indexing API officially supports only job-posting and livestream pages. We use it only
  for job pages that carry job-posting data and rely on the sitemap for everything else.
