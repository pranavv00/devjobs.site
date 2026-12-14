import assert from 'node:assert/strict';
import test from 'node:test';
import { checkFreshness } from '../scripts/check-freshness.mjs';
import { GET } from '../src/app/api/alerts/route';
import { getActiveJobs } from '../src/shared/catalog';
import { feedJobs } from '../src/shared/seo';

test('a fresh build cannot hide stale or invalid job data', () => {
  const now = Date.parse('2026-12-12T12:00:00Z');
  const status = {
    activeJobs: 5,
    builtAt: new Date(now).toISOString(),
    snapshotAt: '2026-12-11T00:00:01Z',
  };
  checkFreshness(status, now);
  assert.throws(() => checkFreshness(status, now + 1000));
  assert.throws(() => checkFreshness({ ...status, activeJobs: 0 }, now));
  for (const snapshotAt of [null, 'bad', '2026-12-15T12:00:00Z'])
    assert.throws(() => checkFreshness({ ...status, snapshotAt }, now));
});

test('alerts return the latest eligible matches, independent of sort and page', async () => {
  const response = await GET(
    new Request('https://www.devjobs.site/api/alerts?skill=python&salary=1&sort=company&page=4'),
  );
  assert.match(response.headers.get('Content-Type')!, /rss\+xml/);
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex');
  const xml = await response.text();
  const expected = feedJobs(getActiveJobs())
    .filter((job) => job.skills?.includes('python') && job.salary)
    .sort((a, b) => Date.parse(b.posted_at) - Date.parse(a.posted_at))
    .slice(0, 25);
  assert.ok(expected.length);
  assert.deepEqual(
    [...xml.matchAll(/<link>https:\/\/www\.devjobs\.site\/jobs\/([^<]+)<\/link>/g)].map(
      (m) => m[1],
    ),
    expected.map((j) => j.slug),
  );
  assert.match(xml, /api\/alerts\?salary=1&amp;skill=python/);
  for (const source of ['Himalayas', 'Remotive']) {
    const restricted = await GET(
      new Request('https://www.devjobs.site/api/alerts?source=' + source),
    );
    assert.doesNotMatch(await restricted.text(), /<item>/);
  }
});
