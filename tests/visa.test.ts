import test from 'node:test';
import assert from 'node:assert/strict';
import { visaFacts } from '../src/shared/visa';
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
  // Negations after the visa words.
  'Visa sponsorship cannot be provided.',
  'Visa sponsorship isn’t available.',
  'Visa sponsorship is unavailable for this role.',
  'Visa sponsorship: No',
  'Sponsorship available: No',
  'We can neither sponsor visas nor transfer them.',
];
const SILENT = [
  '',
  'Visa sponsorship policy was not provided.', // source boilerplate: says nothing either way
  'Docker considers visa sponsorship on a case-by-case basis.', // hedged: neither yes nor no
  'Clearance sponsorship available for the right candidate.', // security clearance, not a visa
  'Partner with executive sponsorship to land the roadmap.',
  'Experience with card networks (Visa, Mastercard).',
  // Questions and headings don't offer anything.
  'Is visa sponsorship available?',
  'Visa sponsorship required? Yes/No',
  'Visa Sponsorship\nDetails below.',
  'We help you prepare for your visa interview.',
  // Bare "sponsorship" that isn't about visas.
  'Applicants must be able to work without sponsorship for an export license.',
  'Our CTO is not just a sponsor of the project.',
  // Hedged or partial: neither a clear yes nor a clear no.
  'We are unable to sponsor visas for roles outside of engineering and product.',
  'Visa sponsorship is not guaranteed.',
  'Candidates able to work without sponsorship are preferred.',
  'Visa sponsorship is available only for senior roles.',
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

test('visaQuote is the deciding sentence', () => {
  const text = 'Great team. Base salary $150k. Visa sponsorship is available. Hybrid in NYC.';
  assert.equal(visaFacts(text).visaQuote, 'Visa sponsorship is available');
  assert.equal(visaFacts('Nothing about it here.').visaQuote, undefined);
  const long = visaFacts(`${'x'.repeat(400)} We can sponsor visas ${'y'.repeat(400)}`).visaQuote;
  assert.ok(long && long.length <= 200);
});

test('long descriptions stay fast (no quadratic patterns)', () => {
  const unpunctuated = 'word '.repeat(16_000); // 80 KB with no sentence breaks
  const started = performance.now();
  visaFacts(unpunctuated);
  visaFacts(`${'Visa sponsorship details were not provided '.repeat(500)}.`);
  assert.ok(performance.now() - started < 1500, `${performance.now() - started} ms`);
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

test('the quote drops list bullets', () => {
  assert.equal(
    visaFacts('Perks:\n• Visa and work permit support if required').visaQuote,
    'Visa and work permit support if required',
  );
});
