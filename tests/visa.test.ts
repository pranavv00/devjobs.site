import test from 'node:test';
import assert from 'node:assert/strict';
import { visaEvidence, visaFacts } from '../src/shared/visa';
import {
  filterJobs,
  filtersFromParams,
  filtersToParams,
  type CatalogJob,
} from '../src/shared/jobs';
import { facetCounts } from '../src/shared/facets';
import { decodeIndex, encodeIndex } from '../src/shared/job-codec';
import { getActiveJobs } from '../src/shared/catalog';

// Phrases taken from real listings in the snapshot (December 2026).
const OFFERS = [
  'Visa sponsorship is available.',
  '✅ We can sponsor visas',
  'We are able to offer visa sponsorship for this role, but do require that someone is based in Spain.',
  'Remote work option or relocation to Cyprus, with full company support including visa and housing assistance.',
  'Bounteous is willing to sponsor eligible candidates for employment visas.',
  'We are also open to sponsoring H-1B transfers, TN nonimmigrant status, and STEM OPT candidates.',
  '• Visa and work permit support if required',
];
const REFUSALS = [
  'We’re unable to sponsor visas.',
  'Visa sponsorship: Not available for this role.',
  'Visa support will not be provided.',
  'Must be eligible to work in the US without sponsorship.',
  'Employment-based visa sponsorship (including H-1B sponsorship) is not available for this position.',
  'Work authorization that doesn’t require visa sponsorship, now or in the future.',
  'Applicants for this position must not now, nor at any point in the future, require sponsorship for employment.',
  'Please note that for this position, we are not able to consider candidates who currently or in the future will require visa sponsorship.',
  'HYBRID (No Visa Transfers or Sponsorships Available)',
];
const SILENT = [
  '',
  'Visa sponsorship policy was not provided.', // source boilerplate: says nothing either way
  'Docker considers visa sponsorship on a case-by-case basis.', // hedged: neither yes nor no
  'Clearance sponsorship available for the right candidate.', // security clearance, not a visa
  'Partner with executive sponsorship to land the roadmap.',
  'Experience with card networks (Visa, Mastercard).',
];

test('visaFacts reads offers, refusals and silence from the listing’s own words', () => {
  for (const text of OFFERS) assert.equal(visaFacts(text).visa, 'offered', text);
  for (const text of REFUSALS) assert.equal(visaFacts(text).visa, 'not-offered', text);
  for (const text of SILENT) assert.equal(visaFacts(text).visa, undefined, text);
});

test('a refusal wins over an offer in the same listing', () => {
  const text = 'We sponsor visas in Germany. We are unable to sponsor US visas.';
  assert.equal(visaFacts(text).visa, 'not-offered');
});

test('a "not" in one sentence never flips an offer in the next', () => {
  assert.equal(visaFacts('Not a 9-to-5 job.\nVisa sponsorship is available.').visa, 'offered');
});

test('visaFacts reads relocation help, and its refusals', () => {
  assert.equal(visaFacts('Comprehensive relocation package').relocation, true);
  assert.equal(visaFacts('✈️ We can help you relocate to the UK').relocation, true);
  assert.equal(visaFacts('Relocation Assistance Provided: No').relocation, undefined);
  assert.equal(visaFacts('Relocation assistance will not be provided.').relocation, undefined);
  assert.equal(visaFacts('nor do we offer relocation support.').relocation, undefined);
  assert.equal(visaFacts('Candidates open to relocation are welcome.').relocation, undefined);
});

test('visaEvidence quotes the deciding sentence', () => {
  const text = 'Great team. Base salary $150k. Visa sponsorship is available. Hybrid in NYC.';
  assert.equal(visaEvidence(text), 'Visa sponsorship is available');
  assert.equal(visaEvidence('Nothing about it here.'), undefined);
  assert.ok(
    (visaEvidence(`${'x'.repeat(400)} We can sponsor visas ${'y'.repeat(400)}`) ?? '').length <=
      200,
  );
});

const job = (slug: string, extra: Partial<CatalogJob>): CatalogJob => ({
  id: slug,
  slug,
  title: 'Engineer',
  company: 'Acme',
  url: `https://example.com/${slug}`,
  source: 'Test',
  posted_at: '2026-12-01T00:00:00.000Z',
  salary: '',
  location: 'Remote',
  tags: [],
  excerpt: '',
  experience: '',
  employmentType: '',
  archived: false,
  ...extra,
});

test('visa=1 and relocation=1 parse, round-trip and filter', () => {
  const params = new URLSearchParams('visa=1&relocation=1');
  const filters = filtersFromParams(params);
  assert.equal(filters.visa, '1');
  assert.equal(filters.relocation, '1');
  assert.equal(filtersToParams(filters).toString(), 'visa=1&relocation=1');
  assert.equal(filtersFromParams(new URLSearchParams('visa=yes')).visa, undefined);
  const jobs = [
    job('a', { visa: 'offered', relocation: true }),
    job('b', { visa: 'offered' }),
    job('c', { visa: 'not-offered', relocation: true }),
    job('d', {}),
  ];
  const now = Date.parse('2026-12-02T00:00:00Z');
  const slugs = (query: string) =>
    filterJobs(jobs, filtersFromParams(new URLSearchParams(query)), now).map((j) => j.slug);
  assert.deepEqual(slugs('visa=1').sort(), ['a', 'b']);
  assert.deepEqual(slugs('relocation=1').sort(), ['a', 'c']);
  assert.deepEqual(slugs('visa=1&relocation=1'), ['a']);
  // Facet counts: each checkbox counts as if it alone were off.
  const counts = facetCounts(jobs, filtersFromParams(new URLSearchParams('visa=1')), now);
  assert.equal(counts.visa, 2);
  assert.equal(counts.relocation, 1);
});

test('the index keeps visa and relocation facts through encode and decode', () => {
  const live = getActiveJobs();
  assert.ok(live.some((j) => j.visa === 'offered'));
  assert.ok(live.some((j) => j.visa === 'not-offered'));
  assert.ok(live.some((j) => j.relocation));
  const sample = [
    ...live.filter((j) => j.visa).slice(0, 5),
    ...live.filter((j) => j.relocation).slice(0, 5),
    ...live.filter((j) => !j.visa && !j.relocation).slice(0, 5),
  ];
  // `detail` is the record's position in the index; renumber for this smaller sample.
  const records = sample.map((j, detail) => ({ ...strip(j), detail }));
  const decoded = decodeIndex(JSON.parse(JSON.stringify(encodeIndex(records))));
  assert.deepEqual(
    decoded.map((j) => [j.slug, j.visa, j.relocation]),
    sample.map((j) => [j.slug, j.visa, j.relocation]),
  );
});

/** Runtime-only fields the build never writes into the index. */
function strip(record: CatalogJob & { detail?: number }) {
  const copy = { ...record } as Record<string, unknown>;
  delete copy.duplicateOf;
  delete copy.alsoListedOn;
  delete copy.companySlug;
  return copy as unknown as Parameters<typeof encodeIndex>[0][number];
}

test('visaEvidence drops list bullets from the quote', () => {
  assert.equal(
    visaEvidence('Perks:\n• Visa and work permit support if required'),
    'Visa and work permit support if required',
  );
});
