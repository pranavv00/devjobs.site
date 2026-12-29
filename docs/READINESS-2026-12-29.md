# DevJobs production review, 29 December 2026

## Release decision

Keep the current single-writer, twice-daily catalog for public browsing. Confirm the deployed revision and the next successful refresh before expanding ingestion substantially. The review covered main at `11e4e46` and the archive at `89500f5`. Proposed fixes are separate pull requests. The local integration results below include those fixes.

The source of truth is a Git snapshot. The build produces a compact search index, 214 detail chunks and 256 closed-listing shards. This fits read-heavy traffic and makes a release reproducible from a known revision. The individual file replacements in a refresh do not form one transaction. A Git commit groups the resulting files, but a local crash can leave a partially updated working directory. Discard incomplete generated output and recover from a known good revision in a fresh directory before retrying.

Saved jobs and application statuses live in browser storage. Clearing site data or changing devices can lose the user's tracker. The CSV export is useful for record keeping. There is no restore or account sync. Before promising durable trackers, add tested import and recovery. For concurrent writers or cross-device accounts, use transactional storage with access controls, backups and tested restore procedures.

## Findings in priority order

1. **Release identity.** At 11:02 UTC the live status endpoint served `dc0012c` with 5,232 jobs. Main was `11e4e46`. This observation was during rollout. An HTTP 200 and a fresh timestamp alone cannot confirm a release. Compare the full SHA after the build queue clears and check the job detail assets. See [release monitoring](https://github.com/pranavv00/devjobs.site/pull/44).
2. **Recovery.** [Archive verification](https://github.com/pranavv00/devjobs.site/pull/42) and [persisted input checks](https://github.com/pranavv00/devjobs.site/pull/48) protect against clearing an unverified outbox and silently dropping invalid records. Keep a separate backup of both branches in another failure domain. A second branch on the same remote shares the same loss risk. No independent backup was verified.
3. **Freshness.** An initial listing-quality run found 5,208 visible jobs. Of those, 2,042 had gone at least seven days without confirmation, including 1,806 from Himalayas. This measures uncertainty, not closures. Investigate feed pagination, permitted confirmation methods and source health first. Keep the existing warnings, rate limits and mass-closure guards. Two salary outliers and 37 repeated employer/title/eligibility groups need review before any removal. Counts change as jobs expire.
4. **Growth.** [Five additional boards](https://github.com/pranavv00/devjobs.site/pull/47) yielded nine recent matches before deduplication. Measure net unique jobs and errors on the first two refreshes. The integrated Worker dry run used 2,604 of the repository's 3,072 KiB gzip budget. Measure after each expansion. Keep full descriptions outside the bundle. Confirm redistribution permissions before adding providers. Review public Git history and the site-wide AI training signal separately from API and sitemap restrictions.
5. **User data and dependencies.** [Tracker recovery](https://github.com/pranavv00/devjobs.site/pull/43) attempts to roll back failed status writes. Browser storage still has no multi-key transaction. [Tooling patches](https://github.com/pranavv00/devjobs.site/pull/41) resolved the moderate semver audit finding. npm audit and pip-audit on the ten installed scraper packages reported no known findings after the change. This was a defensive review, not a penetration test.

## Search and answer engines

The public sitemap index and three child files returned 3,917 distinct page URLs. Checking those paths against the published robots rules found no blocks for the tested crawler groups. The production feed, OpenAPI description, insights page and llms.txt responded successfully. This tests published rules and sample responses. Actual crawler requests may still be affected by edge policies.

The integrated build passed the full strict SEO audit with 3,889 pages, including 2,281 job pages. 1,599 carried JobPosting markup. The sitemap and markup have different eligibility criteria. [Collection markup](https://github.com/pranavv00/devjobs.site/pull/45) excludes restricted jobs. [Market figures](https://github.com/pranavv00/devjobs.site/pull/46) include dated counts, pay sample sizes and methodology in Markdown.

After rollout, check the canonical link and date on /insights.md, inspect sample job URLs and search enhancements in Search Console, and compare equivalent 28-day periods for indexed pages, impressions, clicks and referrals. Record actual citations separately. No ranking or citation lift was measured.

## Offline recovery drill

In a fresh checkout with both remote branches fetched and the Python dependencies installed, run the following from the repository root. Pin known good revisions during an incident. The commands use a temporary copy and do not publish data.

```sh
set -eu
restore=$(mktemp -d)
git archive origin/main src/lib/jobs.json src/lib/closed-jobs.json agent/state | tar -x -C "$restore"
git archive origin/job-archive archive | tar -x -C "$restore"
python -m agent.archive read --archive-dir "$restore" > "$restore/closed.jsonl"
wc -l "$restore/closed.jsonl"
python -m agent.main --test --offline --jobs-file "$restore/src/lib/jobs.json" \
  --closed-file "$restore/src/lib/closed-jobs.json" --state-dir "$restore/agent/state" \
  --report "$restore/report.json"
```

The drill recovered 5,356 snapshot records and 3,947 closure records. The offline run would have aged out 28 additional listings. A separate comparison decompressed all 32 archive batches and matched all 4,325 distinct IDs against their sidecar indexes. No source data was changed. Before publishing a recovery, reconcile the outbox with the archive, compare counts per source and repeat the build and SEO gate. This drill did not test loss of the Git host or production failover.
