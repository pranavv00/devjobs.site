import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import * as catalog from '../src/shared/catalog';
import {
  decodeIndex,
  decodeSummaries,
  encodeIndex,
  encodeSummaries,
  formatPay,
} from '../src/shared/job-codec';
import { JOB_INDEX_FILE, type IndexedJob } from '../src/shared/job-files';
import {
  DEFAULT_FILTERS,
  filterJobs,
  generateJobSlug,
  matchScore,
  matchedSkills,
  stableId,
  toSummary,
  type JobSummary,
} from '../src/shared/jobs';
import { TECHNOLOGIES } from '../src/shared/taxonomy';
import { TECH_ALIASES, resolveTech } from '../src/shared/vocabulary';

/** Index records as the build writes them (runtime fields and the derived company key removed). */
function stored(job: IndexedJob): IndexedJob {
  const record = { ...job };
  delete record.duplicateOf;
  delete record.alsoListedOn;
  delete record.companySlug;
  return record;
}

test('bundled index stays within the per-job size budget', () => {
  // Round 2 measured 54 B gzip / 228 B raw per job (5,940 jobs). The budget leaves ~50% headroom
  // so growth is caught long before the Worker limit (3 MB gzip on the free plan).
  const file = readFileSync(JOB_INDEX_FILE);
  const { n } = JSON.parse(file.toString('utf8'));
  assert.ok(n > 1000, 'index should hold today-sized catalog');
  const gzipPerJob = gzipSync(file).length / n;
  const rawPerJob = file.length / n;
  assert.ok(gzipPerJob <= 80, `index gzip ${gzipPerJob.toFixed(1)} B/job exceeds 80 B/job`);
  assert.ok(rawPerJob <= 340, `index raw ${rawPerJob.toFixed(0)} B/job exceeds 340 B/job`);
});

test('index encoding round-trips every catalog record exactly', () => {
  const records = catalog.getAllJobs().map(stored);
  assert.deepStrictEqual(decodeIndex(JSON.parse(JSON.stringify(encodeIndex(records)))), records);
});

test('derived fields fall back to explicit values when derivation would differ', () => {
  const base: IndexedJob = {
    id: 'custom-id', // not stableId(url)
    slug: 'hand-made-slug', // not generateJobSlug
    title: 'Backend Engineer',
    company: 'Acme',
    url: 'https://example.com/jobs/1',
    source: 'Example',
    posted_at: '2026-12-01T10:00:00.123Z', // milliseconds: stored as text
    salary: '$120k', // differs from the structured pay format
    location: 'Germany',
    tags: ['Payments', 'Go'], // skill label not first: tags stored in full
    excerpt: '',
    experience: 'senior',
    employmentType: 'FULL_TIME',
    archived: false,
    skills: ['go'],
    countries: ['DE'],
    salaryDetails: { min: 100000, currency: 'EUR', period: 'YEAR' },
    validThrough: 'not a date',
    allowSyndication: false,
    quality: 0,
    detail: 0,
  };
  const derived: IndexedJob = {
    ...base,
    id: stableId(base.url),
    slug: generateJobSlug({ ...base, id: stableId(base.url) }),
    posted_at: '2026-12-01T10:00:00.000Z',
    salary: formatPay({ min: 90000, max: 110500.5, currency: 'USD', period: 'YEAR' }),
    salaryDetails: { min: 90000, max: 110500.5, currency: 'USD', period: 'YEAR' },
    tags: ['Go', 'Payments'],
    validThrough: '2027-01-01T00:00:00.000Z',
    detail: 1,
  };
  assert.equal(derived.salary, 'USD 90,000 – 110,500.5 / year');
  // Empty strings are explicit values too: never replaced by a derived one.
  const empty: IndexedJob = { ...base, id: '', slug: '', posted_at: '', salary: '', detail: 2 };
  const records = [base, derived, empty];
  const encoded = JSON.parse(JSON.stringify(encodeIndex(records)));
  const decoded = decodeIndex(encoded);
  assert.deepStrictEqual(decoded, records);
  assert.deepEqual(encoded.c.id, ['custom-id', 0, '']);
  assert.deepEqual(encoded.c.slug, ['hand-made-slug', 0, '']);
  assert.deepEqual(encoded.c.salary, ['$120k', 0, '']);
  assert.deepEqual(encoded.c.tags[1], [encoded.d.tag.indexOf('Payments') + 1]);
});

test('encoder refuses unknown fields and misplaced detail positions', () => {
  const job = { ...stored(catalog.getAllJobs()[0]), detail: 0 };
  assert.throws(() => encodeIndex([{ ...job, surprise: 1 } as IndexedJob]), /surprise/);
  assert.throws(() => encodeIndex([{ ...job, detail: 3 }]), /detail/);
});

test('summaries payload drops excerpts and server facts; decoder accepts the legacy array', () => {
  const full = catalog.getActiveJobs().slice(0, 50);
  const decoded = decodeSummaries(JSON.parse(JSON.stringify(encodeSummaries(full))));
  assert.deepStrictEqual(decoded, full.map(toSummary));
  for (const job of decoded) assert.ok(!('salaryDetails' in job) && !('regions' in job));
  const legacy = full.map(toSummary);
  assert.equal(decodeSummaries(legacy), legacy);
  assert.throws(() => decodeSummaries({ format: 'other' }), /expected devjobs-jobs/);
  assert.throws(() => decodeSummaries(encodeIndex([])), /summaries/);
});

test('free-text search covers title, company, labels, tags and location but not excerpts', () => {
  const job: JobSummary = {
    id: '1',
    slug: 'a-1',
    title: 'Platform Engineer',
    company: 'Acme',
    url: 'https://example.com/1',
    source: 'Example',
    posted_at: new Date().toISOString(),
    salary: '',
    location: 'Berlin, Germany',
    tags: ['Fintech'],
    excerpt: 'We love Haskell',
    experience: '',
    employmentType: '',
    archived: false,
    skills: ['kubernetes'],
    role: 'devops',
  };
  const hits = (query: string) => filterJobs([job], { ...DEFAULT_FILTERS, query }).length;
  for (const query of ['platform', 'acme', 'kubernetes', 'devops', 'fintech', 'germany'])
    assert.equal(hits(query), 1, query);
  assert.equal(hits('haskell'), 0, 'excerpt is not searched');
  assert.equal(hits('kubernetes'), hits('kubernetes'), 'cached text is stable');
  assert.equal(
    filterJobs([{ ...job, excerpt: '' }], { ...DEFAULT_FILTERS, query: 'haskell' }).length,
    0,
  );
});

test('matchScore uses taxonomy skills for known technologies and text otherwise', () => {
  const job: JobSummary = {
    id: '1',
    slug: 'b-1',
    title: 'Go-to-market Manager', // "Go" here is not the language
    company: 'Acme',
    url: 'https://example.com/1',
    source: 'Example',
    posted_at: '',
    salary: '',
    location: '',
    tags: ['Fintech'],
    excerpt: '',
    experience: '',
    employmentType: '',
    archived: false,
    skills: ['kubernetes'],
  };
  assert.equal(matchScore(job, ['Go']), 0);
  assert.equal(matchScore(job, ['k8s']), 100); // alias → kubernetes
  assert.equal(matchScore(job, ['Kubernetes', 'fintech']), 100); // unknown term: tags
  assert.equal(matchScore(job, ['golang', 'kubernetes']), 50);
  // Without detected skills a known technology falls back to the title and tags.
  assert.equal(matchScore({ ...job, title: 'Go Developer', skills: undefined }, ['golang']), 0);
  assert.equal(matchScore({ ...job, title: 'Go Developer', skills: undefined }, ['Go']), 100);
  // The badge names the visitor's own words for what matched, in their order.
  assert.deepEqual(matchedSkills(job, ['fintech', 'Go', 'k8s']), ['fintech', 'k8s']);
  assert.deepEqual(matchedSkills(job, []), []);
});

test('browser alias map mirrors taxonomy aliases', () => {
  const expected: Record<string, string> = {};
  for (const tech of TECHNOLOGIES)
    for (const alias of tech.aliases) {
      const key = alias.toLowerCase();
      if (key !== tech.slug && key !== tech.label.toLowerCase()) expected[key] ??= tech.slug;
    }
  assert.deepEqual(TECH_ALIASES, expected);
  assert.equal(resolveTech(' GoLang '), 'go');
  assert.equal(resolveTech('React Native'), 'react-native');
  assert.equal(resolveTech('nonsense'), undefined);
});

test('time zones: offset lists round-trip through one shared dictionary entry each', () => {
  const base = { ...catalog.getAllJobs()[0] };
  delete base.timezones;
  const records: IndexedJob[] = [
    { ...stored(base), timezones: [-9.5, -3.5, 5.75, 14], detail: 0 },
    { ...stored(base), timezones: [-9.5, -3.5, 5.75, 14], detail: 1 },
    { ...stored(base), timezones: [0], detail: 2 },
    { ...stored(base), detail: 3 },
  ];
  const encoded = JSON.parse(JSON.stringify(encodeIndex(records)));
  assert.deepEqual(encoded.d.timezones, ['-9.5,-3.5,5.75,14', '0']);
  assert.deepEqual(encoded.c.tz, [1, 1, 2, 0]);
  assert.deepStrictEqual(decodeIndex(encoded), records);
  // An index written before the column existed still decodes, without time zones.
  delete encoded.c.tz;
  delete encoded.d.timezones;
  assert.ok(decodeIndex(encoded).every((job) => job.timezones === undefined));
});

test('time zones reach the catalog: about half the listings state some', () => {
  const jobs = catalog.getAllJobs();
  const stating = jobs.filter((job) => job.timezones?.length);
  assert.ok(stating.length > jobs.length * 0.2, `${stating.length} of ${jobs.length}`);
  for (const job of stating) {
    assert.deepEqual(
      job.timezones,
      [...new Set(job.timezones)].sort((a, b) => a - b),
    );
    assert.ok(job.timezones!.every((h) => h >= -12 && h <= 14 && Number.isInteger(h * 4)));
  }
});
