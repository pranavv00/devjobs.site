import test from 'node:test';
import assert from 'node:assert/strict';
import * as catalog from '../src/shared/catalog';
import * as data from '../src/shared/data';
import { decodeSummaries } from '../src/shared/job-codec';
import { legacyJobSlug, toSummary } from '../src/shared/jobs';

// The Next.js app reads the split catalog; it must serve exactly what the full snapshot holds.
test('catalog index lists the same jobs as the full snapshot', () => {
  // The bundled index omits excerpts (size budget; job-codec.ts): listing records carry '' and
  // `loadJob` returns the text from the detail chunk (next test). Every other field must match.
  assert.deepEqual(
    catalog.getAllJobs().map(toSummary),
    data.getAllJobs().map((job) => ({ ...toSummary(job), excerpt: '' })),
  );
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

test('saved open-jobs route lists exactly the open listings, and not closed ones', async () => {
  // The Saved board marks a saved job "Archived" when its ID is missing here, so a missing open
  // listing would wrongly tell someone their job closed.
  const { GET } = await import('../src/app/saved/open-jobs.json/route');
  const listed = async () => {
    const response = GET();
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex');
    return new Set<string>((await response.json()).ids);
  };
  // The same set the job page resolves as open (duplicates included).
  const ids = await listed();
  assert.ok(ids.size > 0);
  assert.deepEqual(ids, new Set(catalog.getAllJobs().map((job) => job.id)));

  // Move the clock past the oldest listing's 30 days: it closes, and leaves the list.
  const oldest = catalog
    .getAllJobs()
    .reduce((a, b) => (Date.parse(a.posted_at) <= Date.parse(b.posted_at) ? a : b));
  const previous = process.env[catalog.CATALOG_CLOCK_ENV];
  process.env[catalog.CATALOG_CLOCK_ENV] = String(Date.parse(oldest.posted_at) + 31 * 86_400_000);
  try {
    assert.equal(catalog.findJob(oldest.id), undefined);
    const later = await listed();
    assert.ok(!later.has(oldest.id), 'a closed listing is listed as open');
    assert.deepEqual(later, new Set(catalog.getAllJobs().map((job) => job.id)));
  } finally {
    if (previous === undefined) delete process.env[catalog.CATALOG_CLOCK_ENV];
    else process.env[catalog.CATALOG_CLOCK_ENV] = previous;
  }
});

test('matches listings route serves every active job summary', async () => {
  // Round 2: the payload is the compact summaries encoding (job-codec.ts) instead of a plain
  // array; decoded, it must equal the active summaries exactly and carry no server-only facts.
  const { GET } = await import('../src/app/matches/jobs.json/route');
  const response = GET();
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex');
  const payload = await response.json();
  assert.equal(payload.kind, 'summaries');
  assert.deepEqual(decodeSummaries(payload), catalog.getActiveJobs().map(toSummary));
  for (const column of [
    'regions',
    'geo',
    'quality',
    'payMin',
    'dupGroup',
    'syndicate',
    'validThrough',
  ])
    assert.ok(!(column in payload.c), `server-only column ${column} leaked`);
  for (const name of ['region', 'geo', 'currency', 'period']) assert.deepEqual(payload.d[name], []);
});

test('duplicates are folded out of lists but stay resolvable by slug', () => {
  const all = catalog.getAllJobs();
  const active = catalog.getActiveJobs();
  const withDuplicates = catalog.getActiveJobs({ includeDuplicates: true });
  assert.ok(active.length <= withDuplicates.length);
  assert.ok(active.every((job) => !job.duplicateOf));
  const slugs = new Set(active.map((job) => job.slug));
  for (const job of withDuplicates.filter((job) => job.duplicateOf)) {
    assert.ok(slugs.has(job.duplicateOf!), `primary of ${job.slug} is listed`);
    assert.equal(catalog.findJob(job.slug)?.slug, job.slug, 'duplicate URL still resolves');
  }
  for (const job of active.filter((job) => job.alsoListedOn))
    assert.ok(!job.alsoListedOn!.includes(job.source));
  assert.equal(new Set(all.map((job) => job.slug)).size, all.length);
});

test('featured jobs and company registry come from live primaries', () => {
  const featured = catalog.featuredJobs(12);
  assert.ok(featured.length <= 12);
  assert.equal(new Set(featured.map((job) => job.companySlug)).size, featured.length);
  for (const job of featured) assert.ok(!job.archived && !job.duplicateOf && !job.lang);
  const companies = catalog.getCompanies();
  assert.equal(new Set(companies.map((company) => company.slug)).size, companies.length);
  assert.equal(
    companies.reduce((sum, company) => sum + company.jobs, 0),
    catalog.getActiveJobs().length,
  );
  const top = companies[0];
  if (top) {
    assert.equal(catalog.findCompany(top.slug)?.name, top.name);
    assert.equal(catalog.companyJobs(top.slug).length, top.jobs);
  }
});

test('job data generation is skipped when its inputs are unchanged', async () => {
  const { execFileSync } = await import('node:child_process');
  const output = execFileSync(process.execPath, ['--import', 'tsx', 'scripts/build-job-data.ts'], {
    encoding: 'utf8',
  });
  assert.match(output, /inputs unchanged, skipping/);
});

for (const query of ['region=europe&strict=1', 'sort=salary', 'sort=newest']) {
  test(`jobs API matches the syndicated directory for ${query}`, async () => {
    const { GET } = await import('../src/app/api/jobs/route');
    const { canSyndicate } = await import('../src/shared/sources');
    const { filterJobs, filtersFromParams } = await import('../src/shared/jobs');
    const eligible = catalog.getActiveJobs().filter(canSyndicate);
    const expected = filterJobs(eligible, filtersFromParams(new URLSearchParams(query)));
    const response = await GET(new Request(`https://example.org/api/jobs?${query}&limit=5`));
    const { total, jobs } = await response.json();
    assert.equal(total, expected.length);
    assert.deepEqual(jobs, (await catalog.loadJobs(expected.slice(0, 5))).map(toSummary));
  });
}
