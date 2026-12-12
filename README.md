# DevJobs listing archive

Append-only history of closed job listings, written by the scraper workflow. Nothing here is
loaded by the website.

- `archive/YYYY/MM/YYYY-MM-DDTHH.jsonl.gz`: gzip JSON Lines, one closed listing per line, grouped
  by the UTC hour of the run that closed them. Never rewritten; extra batches for the same hour
  use a `-2`, `-3`, ... suffix.
- `archive/YYYY/MM/*.ids`: the `archive_id` of each record in the matching file (deduplication).

Record schema `devjobs-archive/1`: `archive_id`, `closed_at`, `reason` (`aged` | `expired` |
`removed`), `evidence` (`age_limit`, `valid_through`, `feed_absence`, `link_check:<signal>`),
`source`, `source_id`, `url`, `posted_at`, `updated_at`, `first_seen_at`, `last_seen_at`,
`last_confirmed_open`, `valid_through`, `days_listed_min`, `days_listed_max`, and `job` (the full
snapshot record at closing time, description included).

Read it back:

```sh
python -m agent.archive read --archive-dir . --since 2026-12 > closed.jsonl
```

or, without the repository: `zcat archive/*/*/*.jsonl.gz | jq -c '{source, reason, days_listed_max}'`.
See docs/SCRAPER.md on the main branch for the full description.
