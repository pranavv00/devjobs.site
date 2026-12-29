# DevJobs release checks and product decisions

## Verify a release

Run `npm ci`, `npm run format:check`, `npm run check` and `npm run check:python` in the project’s Python environment. Use the pinned dependencies in `agent/requirements.txt`.

1. Run `node --import tsx scripts/listing-quality.ts`. The refresh workflow saves the same JSON as the `listing-quality` artifact. An empty catalog, duplicate public IDs or invalid application destinations fail this check. Compare per-source coverage with the previous artifact. A repeated employer, title and location can represent separate requisitions.
2. Run `npm run build`, `npm run test:browser` and `npm run seo:audit -- --full --strict`. The audit covers sitemap eligibility, rendered HTML, structured data, internal links and feeds. It cannot establish which pages Google indexed.
3. Start the production server with `npm start`. Run `node scripts/check-freshness.mjs http://127.0.0.1:3000`. Check a filtered search such as `/jobs?skill=python&salary=1`. Expand the RSS control and check the channel link, newest items and source eligibility. The reader receives the search terms. Skills stored on the Matches page stay in the browser.
4. Build the Worker with `npm run build:cloudflare` in a separate checkout or after stopping Next.js. Run `npx wrangler dev --local --port 8797` and repeat the checks on port 8797. The build measures the deployable bundle with a dry run.
5. After an authorized deployment, compare the public [status endpoint](https://www.devjobs.site/api/status) with the intended commit. Run `node scripts/check-freshness.mjs` against production. Check the GitHub Actions runs for both the catalog refresh and search engine notifications.

## Respond to a freshness failure

The live workflow checks every six hours. It fails when the catalog is empty, the jobs API has no sample result, the source timestamp is missing or invalid, or no listing was seen in a feed for 36 hours. A new build alone cannot reset that clock.

The check also samples ten API listings. If every excerpt is empty, check the Worker’s detail assets and binding. On main, once the latest commit is an hour old, the check compares the public build SHA with that commit. If they differ, check the Workers Builds queue and last successful deployment before retrying. For an immediate comparison from an up-to-date checkout run `EXPECTED_COMMIT="$(git rev-parse origin/main)" node scripts/check-freshness.mjs`.

Compare `snapshotAt` with `builtAt` and the latest successful refresh. A newer Git snapshot than the public one points to a deployment delay. A stale Git snapshot calls for checking the refresh logs and the `scrape-report` artifact. Inspect each source separately because one healthy feed can keep the global timestamp current. Respect source backoff times and robots restrictions. A missing confirmation alone cannot prove a job closed.

## Release observations on December 14, 2026

The checked snapshot had 5,519 active listings after folding 43 duplicates. Two additional records had expired since the refresh. There were 56 groups with repeated employer, title and eligibility. Keep those records until employer IDs or other evidence establish duplication.

Of the 3,839 listings without a confirmation in the past week, 2,302 came from Himalayas and 1,201 from Jobicy. The latest scraper report recorded 241 link checks and a request budget stop. The source policy disables direct checks on Himalayas. Review authorized feed coverage there first. Inspect Jobicy’s oldest unchecked records before changing the request budget. Keep rate limits and robots rules intact.

The directory parsed the saved list once per load after the change, down from 21 times. Five fresh Chrome contexts per version used 100 saved records, 20 visible results and a 360-pixel viewport. Each run opened the filter dialog. This measures repeated parsing. It does not establish a field Core Web Vitals improvement.

## Discovery and employer options

[Remotive](https://support.remotive.com/en/article/how-to-use-filters-9vh8i1/) supports saved searches and custom email alerts. [We Work Remotely](https://weworkremotely.com/remote-job-rss-feed) offers RSS. DevJobs now offers a filtered RSS link without account creation. Feed readers control notification timing. The site refreshes twice daily. A feed contains up to 25 eligible engineering listings and excludes sources that prohibit redistribution.

The full audit found 27.1% of active listings without a detected skill. Review unmapped tags against job descriptions before adding aliases. Broad words such as “cloud” and “design” alone cannot establish a specific technology. Use Search Console impressions, clicks and indexed URLs by landing page to prioritize changes. Compare equivalent 28-day periods. Keep thin combinations out of the index. No Search Console traffic data was available for this review.

[We Work Remotely’s employer bundles](https://weworkremotely.com/bundles) include badges and pinned placements. DevJobs promises independent ranking. Test demand for one clearly labeled sponsor slot outside organic results with an employer preview first. Require a verified employer destination, an expiry date and a visible sponsorship disclosure. Exclude sponsorship from match scores, organic ranking, feeds and structured data. Track qualified employer inquiries and organic application clicks before considering payments. No ad inventory, billing or outreach is enabled.
