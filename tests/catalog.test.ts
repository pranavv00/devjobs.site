import test from 'node:test';
import assert from 'node:assert/strict';
import * as catalog from '../src/shared/catalog';
import * as data from '../src/shared/data';
import { legacyJobSlug, toSummary } from '../src/shared/jobs';

// The Next.js app reads the split catalog; it must serve exactly what the full snapshot holds.
test('catalog index lists the same jobs as the full snapshot', () => {
  assert.deepEqual(catalog.getAllJobs().map(toSummary), data.getAllJobs().map(toSummary));
  assert.deepEqual(
    catalog.getActiveJobs().map((job) => job.slug),
    data.getActiveJobs().map((job) => job.slug),
  );
});

test('catalog loads full job records from detail chunks', async () => {
  const all = data.getAllJobs();
  const picks = [all[0], all[Math.floor(all.length / 2)], all.at(-1)!];
  for (const expected of picks) {
    const listing = catalog.findJob(expected.slug);
    assert.ok(listing, `missing ${expected.slug}`);
    // Chunks are JSON, so keys holding `undefined` are absent; that is equivalent.
    assert.deepEqual(await catalog.loadJob(listing), JSON.parse(JSON.stringify(expected)));
  }
});

test('catalog resolves IDs and legacy slugs like the full snapshot', () => {
  const job = data.getAllJobs()[0];
  assert.equal(catalog.findJob(job.id)?.slug, data.findJob(job.id)?.slug);
  assert.equal(catalog.findJob(legacyJobSlug(job))?.slug, data.findJob(legacyJobSlug(job))?.slug);
  assert.equal(catalog.findJob('no-such-job'), undefined);
});

test('matches listings route serves every active job summary', async () => {
  const { GET } = await import('../src/app/matches/jobs.json/route');
  const response = GET();
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex');
  assert.deepEqual(await response.json(), catalog.getActiveJobs().map(toSummary));
});
