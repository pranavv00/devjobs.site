/**
 * The counts on the /jobs "Named or worldwide" / "Named only" switch must equal the number of
 * results each choice gives. With a country, a region and "Named only" all set, the first one
 * used to leave the worldwide listings out (see countryStrictCounts in src/shared/facets.ts).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_FILTERS, filterJobs, type CatalogJob, type JobFilters } from '../src/shared/jobs';
import { countryStrictCounts, facetCounts } from '../src/shared/facets';

const NOW = Date.parse('2026-10-21T12:00:00Z');
let n = 0;
function job(fields: Partial<CatalogJob> = {}): CatalogJob {
  n++;
  return {
    id: `strict${n}`,
    slug: `strict-job-${n}`,
    title: 'Backend Engineer',
    company: 'Acme',
    url: `https://example.com/strict/${n}`,
    source: 'Jobicy',
    posted_at: '2026-10-20T10:00:00Z',
    salary: '',
    location: 'Remote',
    tags: [],
    excerpt: '',
    experience: '',
    employmentType: 'FULL_TIME',
    archived: false,
    ...fields,
  };
}

const CATALOG: CatalogJob[] = [
  job({ countries: ['DE'] }),
  job({ countries: ['DE', 'FR'], skills: ['go'] }),
  job({ countries: ['FR'] }),
  job({ countries: ['US'] }),
  job({ countries: ['US', 'DE'] }),
  job({ regions: ['europe'] }),
  job({ regions: ['north-america'] }),
  job({ worldwide: true }),
  job({ worldwide: true, skills: ['go'] }),
  job({ worldwide: true, experience: 'senior' }),
  job({}), // says nothing about place: never named, never worldwide
];

/** What the switch shows for `filters`, and what each choice really returns. */
function shownAndActual(filters: JobFilters) {
  const shown = countryStrictCounts(CATALOG, filters, facetCounts(CATALOG, filters, NOW), NOW);
  const actual = {
    named: filterJobs(CATALOG, { ...filters, strict: true }, NOW).length,
    withWorldwide: filterJobs(CATALOG, { ...filters, strict: undefined }, NOW).length,
  };
  return { shown, actual };
}

test('country + region + "Named only": "Named or worldwide" still counts the worldwide jobs', () => {
  const { shown, actual } = shownAndActual({
    ...DEFAULT_FILTERS,
    country: 'DE',
    region: 'europe',
    strict: true,
  });
  // Three listings name Germany; three more are open worldwide.
  assert.deepEqual(actual, { named: 3, withWorldwide: 6 });
  assert.deepEqual(shown, actual);
});

test('the switch counts match the results for every country, region, strict and filter mix', () => {
  for (const country of ['DE', 'FR', 'US', 'JP'])
    for (const region of [undefined, 'europe', 'north-america', 'asia'])
      for (const strict of [undefined, true] as const)
        for (const extra of [
          {},
          { skill: 'go' },
          { experience: 'senior' },
          { query: 'backend' },
          { days: '7' }, // "posted within" is never memoised and depends on `now`
          { days: '1' },
          { tz: 1 },
          { skill: 'go', days: '7' },
        ]) {
          const filters: JobFilters = { ...DEFAULT_FILTERS, country, region, strict, ...extra };
          const { shown, actual } = shownAndActual(filters);
          assert.deepEqual(shown, actual, JSON.stringify({ country, region, strict, ...extra }));
        }
});

test('without a region the counts come straight from the facet counts, as before', () => {
  for (const strict of [undefined, true] as const) {
    const filters: JobFilters = { ...DEFAULT_FILTERS, country: 'DE', strict };
    const counts = facetCounts(CATALOG, filters, NOW);
    assert.deepEqual(countryStrictCounts(CATALOG, filters, counts, NOW), {
      named: counts.country.DE,
      withWorldwide: counts.country.DE + counts.worldwide,
    });
  }
});
