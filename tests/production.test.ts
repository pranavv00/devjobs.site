import assert from 'node:assert/strict';
import test from 'node:test';
import { checkFreshness, checkRelease, checkJobsPage } from '../scripts/check-freshness.mjs';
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

test('fresh data does not prove the intended release or detail assets are live', () => {
  const sha = 'a'.repeat(40);
  checkRelease({ commit: sha }, sha);
  for (const commit of [undefined, null, 'b'.repeat(40)]) {
    assert.throws(() => checkRelease({ commit }, sha), /Expected deployment/);
  }
  assert.throws(() => checkRelease({ commit: 'abc' }, 'abc'), /full Git/);
  const listing = { slug: 'one', excerpt: ' ' };
  for (const jobs of [[], null, [listing], [{ slug: 'two' }]]) {
    assert.throws(() => checkJobsPage({ total: 2, jobs }));
  }
  checkJobsPage({ total: 2, jobs: [listing, { slug: 'two', excerpt: 'Description' }] });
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

test('header links to on-demand routes do not prefetch them (each prefetch is a Worker render)', async () => {
  const { readFile } = await import('node:fs/promises');
  const { PRIMARY_NAV } = await import('../src/components/site/nav-config');
  for (const link of PRIMARY_NAV.filter((item) => item.live && !item.external)) {
    const page = await readFile(
      new URL(`../src/app${link.href}/page.tsx`, import.meta.url),
      'utf8',
    );
    const onDemand = /\bsearchParams\b|force-dynamic/.test(page);
    assert.equal(Boolean(link.dynamic), onDemand, `${link.href}: dynamic flag`);
  }
  const header = await readFile(
    new URL('../src/components/site/HeaderNav.tsx', import.meta.url),
    'utf8',
  );
  assert.equal(header.match(/prefetch=\{link\.dynamic \? false : undefined\}/g)?.length, 2);
});
