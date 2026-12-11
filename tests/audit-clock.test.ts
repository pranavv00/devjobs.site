import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as catalog from '../src/shared/catalog';
import { CATALOG_CLOCK_ENV, buildClock, indexClock } from '../scripts/seo/audit-run';

const DAY = 86_400_000;

function withClock<T>(value: number | undefined, run: () => T): T {
  const previous = process.env[CATALOG_CLOCK_ENV];
  if (value === undefined) delete process.env[CATALOG_CLOCK_ENV];
  else process.env[CATALOG_CLOCK_ENV] = String(value);
  try {
    return run();
  } finally {
    if (previous === undefined) delete process.env[CATALOG_CLOCK_ENV];
    else process.env[CATALOG_CLOCK_ENV] = previous;
  }
}

test('the audit and the catalog agree on the clock variable', () => {
  assert.equal(CATALOG_CLOCK_ENV, catalog.CATALOG_CLOCK_ENV);
});

// The SEO gate audits a build minutes after it was made. A listing that crosses the 30-day limit
// in between must not change what the audited server serves, or prerendered pages (sitemap,
// landing pages) and on-demand pages disagree and the gate fails a healthy refresh.
test('a pinned catalog clock decides which listings are open', () => {
  const newest = Math.max(...catalog.getAllJobs().map((job) => Date.parse(job.posted_at)));
  const open = withClock(newest, () => catalog.getActiveJobs().length);
  assert.ok(open > 0);
  // 31 days after the newest posting on the pinned clock, everything has aged.
  assert.equal(
    withClock(newest + 31 * DAY, () => catalog.getActiveJobs().length),
    0,
  );
  // Unset or malformed means the unpinned clock (the build's while fresh, otherwise the real one).
  const unpinned = withClock(undefined, () => catalog.catalogNow());
  assert.equal(unpinned <= Date.now(), true);
  process.env[CATALOG_CLOCK_ENV] = 'not-a-number';
  try {
    assert.ok(Math.abs(catalog.catalogNow() - unpinned) < 5_000);
  } finally {
    delete process.env[CATALOG_CLOCK_ENV];
  }
});

// One deploy serves one catalog: prerendered and on-demand pages must agree on what is open.
test('without a pin the catalog clock is the build time while the build is fresh', () => {
  const index = JSON.parse(readFileSync('src/generated/job-index.json', 'utf8')) as {
    generatedAt: string;
  };
  const built = Date.parse(index.generatedAt);
  const actual = withClock(undefined, () => catalog.catalogNow());
  if (Date.now() - built < catalog.BUILD_CLOCK_MAX_AGE) assert.equal(actual, built);
  else assert.ok(Math.abs(actual - Date.now()) < 5_000);
  assert.equal(indexClock(), built);
});

test('buildClock reads when the build finished prerendering', () => {
  const dir = mkdtempSync(join(tmpdir(), 'devjobs-next-'));
  try {
    assert.equal(buildClock(dir), null);
    writeFileSync(join(dir, 'prerender-manifest.json'), '{}');
    const when = new Date('2026-12-11T12:05:00Z');
    utimesSync(join(dir, 'prerender-manifest.json'), when, when);
    assert.equal(buildClock(dir), when.getTime());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
