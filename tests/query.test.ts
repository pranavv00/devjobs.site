import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FILTERS,
  compileTerm,
  displayLocation,
  filterJobs,
  filtersFromParams,
  filtersToParams,
  matchesTerm,
  parseOffset,
  parseOffsets,
  postedTime,
  sortJobs,
  timezoneMatch,
  toSummary,
  type CatalogJob,
  type JobFilters,
} from '../src/shared/jobs';
import { facetCounts } from '../src/shared/facets';
import { percent } from '../src/shared/hub-format';
import { countryCounts, jobStats, percentile, salaryStats } from '../src/shared/stats';
import { buildCompanies, selectFeatured } from '../src/shared/curation';
import { relatedJobs } from '../src/shared/related-jobs';
import { closedSummary, type ClosedJob } from '../src/shared/closed-jobs';
import { COUNTRIES } from '../src/shared/locations';

const NOW = Date.parse('2026-10-21T12:00:00Z');
let n = 0;
function job(fields: Partial<CatalogJob> = {}): CatalogJob {
  n++;
  return {
    id: `j${n}`,
    slug: `job-${n}`,
    title: 'Backend Engineer',
    company: 'Acme',
    url: `https://example.com/${n}`,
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

test('URL params: legacy params behave as before, new facets round-trip, junk is rejected', () => {
  const legacy = { ...DEFAULT_FILTERS, query: 'React', salary: true, sort: 'company' };
  assert.deepEqual(filtersFromParams(filtersToParams(legacy)), legacy);
  assert.equal(filtersToParams(legacy).toString(), 'q=React&salary=1&sort=company');
  const full: JobFilters = {
    ...DEFAULT_FILTERS,
    skill: 'go',
    role: 'backend',
    country: 'DE',
    region: 'europe',
    strict: true,
    sort: 'salary',
  };
  assert.deepEqual(filtersFromParams(filtersToParams(full)), full);
  const junk = filtersFromParams(
    new URLSearchParams('skill=<script>&role=a%20b&country=Germany&region=../x&strict=1&sort=evil'),
  );
  assert.deepEqual(junk, DEFAULT_FILTERS);
  assert.equal(filtersFromParams(new URLSearchParams('country=de')).country, 'DE');
});

test('compiled terms match exactly like matchesTerm', () => {
  const texts = ['C++ and C# .NET', 'Django', 'JavaScript', 'paid email campaign', 'node.js dev'];
  for (const term of ['c++', 'c#', '.net', 'go', 'java', 'ai', 'node.js', 'dev'])
    for (const text of texts)
      assert.equal(
        compileTerm(term)(text.toLowerCase()),
        matchesTerm(text, term),
        `${term} in ${text}`,
      );
});

test('search: a technology alias also finds listings tagged with that skill', () => {
  // Title never says "golang", but the listing is tagged with the Go skill.
  const goSkill = job({ title: 'Backend Engineer', skills: ['go'] });
  const goTitle = job({ title: 'Golang Developer' });
  const k8s = job({ title: 'Platform Engineer', skills: ['kubernetes'] });
  const pg = job({ title: 'Data Engineer', skills: ['postgresql', 'python'] });
  const other = job({ title: 'Frontend Engineer', skills: ['react'] });
  const jobs = [goSkill, goTitle, k8s, pg, other];
  const ids = (query: string) =>
    filterJobs(jobs, { ...DEFAULT_FILTERS, query }, NOW).map((j) => j.id);
  assert.deepEqual(ids('golang').sort(), [goSkill.id, goTitle.id].sort());
  assert.deepEqual(ids('k8s'), [k8s.id]);
  assert.deepEqual(ids('postgres'), [pg.id]);
  // Every word must still match: alias words combine with plain words as before.
  assert.deepEqual(ids('postgres data'), [pg.id]);
  assert.deepEqual(ids('postgres frontend'), []);
  // Words that are not technologies keep the plain whole-word text match.
  assert.deepEqual(ids('platform'), [k8s.id]);
  assert.deepEqual(ids('golan'), []);
  // A part or neighbour of a skill keeps the plain text match: "eks" is not every Kubernetes job.
  const eks = job({ title: 'AWS EKS Engineer', skills: ['kubernetes'] });
  const withEks = [...jobs, eks];
  const eksIds = filterJobs(withEks, { ...DEFAULT_FILTERS, query: 'eks' }, NOW).map((j) => j.id);
  assert.deepEqual(eksIds, [eks.id]);
});

test('country filter: eligible (listed or worldwide) by default, strict on request', () => {
  const de = job({ countries: ['DE'] });
  const world = job({ worldwide: true });
  const europe = job({ regions: ['europe'] });
  const us = job({ countries: ['US'] });
  const jobs = [de, world, europe, us];
  const ids = (filters: Partial<JobFilters>) =>
    filterJobs(jobs, { ...DEFAULT_FILTERS, ...filters }, NOW).map((j) => j.id);
  assert.deepEqual(ids({ country: 'DE' }).sort(), [de.id, world.id].sort());
  assert.deepEqual(ids({ country: 'DE', strict: true }), [de.id]);
  // A region word is never treated as a country.
  assert.ok(!ids({ country: 'DE' }).includes(europe.id));
  // Region: names it, or lists a member country, or worldwide (unless strict).
  assert.deepEqual(ids({ region: 'europe' }).sort(), [de.id, world.id, europe.id].sort());
  assert.deepEqual(ids({ region: 'europe', strict: true }).sort(), [de.id, europe.id].sort());
  // "Europe" contains the EU, so a Europe-wide listing is eligible from an EU country.
  assert.deepEqual(ids({ region: 'eu' }).sort(), [de.id, world.id, europe.id].sort());
  assert.deepEqual(ids({ region: 'apac' }), [world.id]);
  assert.deepEqual(countryCounts(jobs, 'DE'), {
    listed: 1,
    targeted: 1,
    panRegional: 0,
    targetedMax: 12,
    worldwide: 1,
    regionOnly: 1,
  });
});

test('targeted country counts separate short country lists from pan-regional ones', () => {
  // Shape of the Albania/Andorra/Anguilla case: long Himalayas lists name every member country.
  const panEurope = 'AL AD AT BE BG HR CY CZ DK EE FI FR DE GR'.split(' ');
  const jobs = [
    job({ countries: ['AL'] }),
    job({ countries: ['AL', 'XK', 'MK'] }),
    job({ countries: panEurope }),
    job({ countries: panEurope }),
    job({ countries: ['DE', 'AT', 'CH'] }),
  ];
  const albania = countryCounts(jobs, 'AL');
  assert.deepEqual([albania.listed, albania.targeted, albania.panRegional], [4, 2, 2]);
  // N is a parameter; a 14-country list counts as targeted with N = 14.
  assert.equal(countryCounts(jobs, 'AL', 14).targeted, 4);
  const stats = jobStats(jobs, { now: NOW });
  const count = (list: { key: string; count: number }[], key: string) =>
    list.find((entry) => entry.key === key)?.count ?? 0;
  assert.equal(count(stats.countries, 'AL'), 4);
  assert.equal(count(stats.countriesTargeted, 'AL'), 2);
  assert.equal(count(stats.countriesTargeted, 'AD'), 0);
  assert.equal(count(stats.countriesTargeted, 'DE'), 1);
  assert.equal(count(jobStats(jobs, { now: NOW, targetedMax: 14 }).countriesTargeted, 'AD'), 2);
});

test('skill, role and existing filters combine', () => {
  const go = job({ skills: ['go'], role: 'backend', experience: 'senior', salary: '$1' });
  const rust = job({ skills: ['rust'], role: 'backend' });
  const fe = job({ skills: ['react'], role: 'frontend', source: 'Himalayas' });
  const jobs = [go, rust, fe];
  const ids = (filters: Partial<JobFilters>) =>
    filterJobs(jobs, { ...DEFAULT_FILTERS, ...filters }, NOW).map((j) => j.id);
  assert.deepEqual(ids({ skill: 'go' }), [go.id]);
  assert.deepEqual(ids({ role: 'backend' }).sort(), [go.id, rust.id].sort());
  assert.deepEqual(ids({ role: 'backend', experience: 'senior', salary: true }), [go.id]);
  assert.deepEqual(ids({ source: 'Himalayas' }), [fe.id]);
});

test('sorting: newest by day then quality; salary never mixes currencies', () => {
  const sameDayLow = job({ posted_at: '2026-10-20T11:00:00Z', quality: 10 });
  const sameDayHigh = job({ posted_at: '2026-10-20T09:00:00Z', quality: 90 });
  const yesterday = job({ posted_at: '2026-10-19T23:00:00Z', quality: 100 });
  assert.deepEqual(
    sortJobs([yesterday, sameDayLow, sameDayHigh], 'newest').map((j) => j.id),
    [sameDayHigh.id, sameDayLow.id, yesterday.id],
  );
  // Without quality (browser summaries) the order is exactly newest-first, as before.
  const plain = [yesterday, sameDayHigh, sameDayLow].map(toSummary);
  assert.deepEqual(
    sortJobs(plain, 'newest').map((j) => j.id),
    [sameDayLow.id, sameDayHigh.id, yesterday.id],
  );
  const usdHigh = job({
    salaryDetails: { min: 150_000, max: 200_000, currency: 'USD', period: 'YEAR' },
  });
  const usdLow = job({
    salaryDetails: { min: 90_000, max: 100_000, currency: 'USD', period: 'YEAR' },
  });
  const eur = job({ salaryDetails: { min: 900_000, currency: 'EUR', period: 'YEAR' } });
  const text = job({ salary: '$50/hour' });
  const none = job();
  assert.deepEqual(
    sortJobs([none, text, eur, usdLow, usdHigh], 'salary').map((j) => j.id),
    [usdHigh.id, usdLow.id, eur.id, text.id, none.id],
  );
  assert.equal(filtersFromParams(new URLSearchParams('sort=salary')).sort, 'salary');
});

test('facet counts exclude their own dimension and keep worldwide separate', () => {
  const jobs = [
    job({ skills: ['go'], role: 'backend', countries: ['DE'], experience: 'senior' }),
    job({ skills: ['go', 'rust'], role: 'backend', worldwide: true }),
    job({ skills: ['react'], role: 'frontend', countries: ['US'], regions: ['europe'] }),
    job({ skills: ['go'], role: 'devops', archived: false, posted_at: '2026-09-01T00:00:00Z' }),
  ];
  const facets = facetCounts(jobs, { ...DEFAULT_FILTERS, skill: 'go', role: 'backend' }, NOW);
  assert.equal(facets.total, 2);
  // Skill counts ignore the skill filter but respect the role filter.
  assert.deepEqual(facets.skill, { go: 2, rust: 1 });
  // Role counts ignore the role filter but respect the skill filter.
  assert.deepEqual(facets.role, { backend: 2, devops: 1 });
  assert.deepEqual(facets.country, { DE: 1 });
  assert.equal(facets.worldwide, 1);
  assert.deepEqual(facets.region.europe, { named: 0, viaCountries: 1 });
  assert.deepEqual(facets.days, { '1': 0, '7': 2, '30': 2 }); // posted 26 h before NOW
  const open = facetCounts(jobs, DEFAULT_FILTERS, NOW);
  assert.equal(open.total, 4);
  assert.deepEqual(open.region.europe, { named: 1, viaCountries: 1 });
  assert.deepEqual(open.region.emea, { named: 1, viaCountries: 1 });
  assert.deepEqual(open.region['north-america'], { named: 0, viaCountries: 1 });
});

test('salary statistics: annual USD only, n with every figure, null below the sample', () => {
  const usd = (min: number, max: number) =>
    job({ salaryDetails: { min, max, currency: 'USD', period: 'YEAR' }, salary: 'x' });
  const jobs = [
    ...[100, 110, 120, 130, 140, 150, 160, 170, 180, 190].map((k) =>
      usd(k * 1000, k * 1000 + 20_000),
    ),
    job({ salaryDetails: { min: 50, max: 80, currency: 'USD', period: 'HOUR' } }),
    job({ salaryDetails: { min: 90_000, max: 120_000, currency: 'EUR', period: 'YEAR' } }),
    job({ salaryDetails: { min: 5_000, max: 6_000, currency: 'USD', period: 'YEAR' } }),
    job({ salary: 'Competitive' }),
    job(),
  ];
  const stats = salaryStats(jobs, 10);
  assert.deepEqual(stats.disclosed, { n: 14, share: 14 / 15 });
  assert.deepEqual(stats.structured, { n: 13, share: 13 / 15 });
  assert.deepEqual(stats.annualUsd, {
    n: 10,
    p25: 132_500,
    median: 155_000,
    p75: 177_500,
    typicalMin: { n: 10, value: 145_000 },
    typicalMax: { n: 10, value: 165_000 },
    excluded: 1,
    // The hourly USD and the annual EUR postings: shown as "another currency or period".
    otherUnits: 2,
  });
  assert.equal(salaryStats(jobs.slice(0, 9), 10).annualUsd, null);
  assert.equal(percentile([1, 2, 3, 4], 0.5), 2.5);
});

test('pay shares are rounded once, for display', () => {
  // 65 of 169 is 38.46 %: rounding the share to 0.385 first displayed it as 39 %.
  const jobs = Array.from({ length: 169 }, (_, i) => job(i < 65 ? { salary: 'x' } : {}));
  assert.equal(percent(salaryStats(jobs).disclosed.share), '38%');
});

test('job statistics are deterministic and keep worldwide out of country counts', () => {
  const jobs = [
    job({
      skills: ['go'],
      role: 'backend',
      countries: ['US'],
      company: 'Bjak',
      companySlug: 'bjak',
      posted_at: '2026-10-21T06:00:00Z',
    }),
    job({
      skills: ['go', 'aws'],
      role: 'backend',
      worldwide: true,
      company: 'BJAK',
      companySlug: 'bjak',
    }),
    job({
      skills: ['aws'],
      role: 'devops',
      regions: ['europe'],
      company: 'Bjak',
      companySlug: 'bjak',
      experience: 'senior',
    }),
    job({
      role: 'devops',
      company: 'Other',
      posted_at: '2026-10-01T00:00:00Z',
      source: 'Himalayas',
    }),
  ];
  const stats = jobStats(jobs, { now: NOW, top: 5 });
  assert.equal(stats.count, 4);
  assert.equal(stats.new24h, 1);
  assert.equal(stats.new7d, 3);
  assert.equal(stats.newestPostedAt, '2026-10-21T06:00:00.000Z');
  assert.deepEqual(stats.skills, [
    { key: 'aws', count: 2 },
    { key: 'go', count: 2 },
  ]);
  assert.deepEqual(stats.roles, [
    { key: 'backend', count: 2 },
    { key: 'devops', count: 2 },
  ]);
  assert.deepEqual(stats.companies[0], { key: 'bjak', count: 3, name: 'Bjak' });
  assert.deepEqual(stats.countries, [{ key: 'US', count: 1 }]);
  assert.equal(stats.worldwide, 1);
  assert.equal(stats.unknownLocation, 1);
  assert.deepEqual(
    stats.regions.find((r) => r.key === 'europe'),
    { key: 'europe', named: 1, viaCountries: 0 },
  );
  assert.deepEqual(stats.sources, [
    { key: 'Jobicy', count: 3 },
    { key: 'Himalayas', count: 1 },
  ]);
  assert.equal(stats.salary.annualUsd, null);
  assert.deepEqual(jobStats(jobs, { now: NOW, top: 5 }), stats);
});

test('featured: tech, English, recent, one per company, mixed sources, no duplicates', () => {
  const pool = [
    ...Array.from({ length: 10 }, (_, i) =>
      job({
        role: 'backend',
        company: `H${i}`,
        companySlug: `h${i}`,
        source: 'Himalayas',
        quality: 90,
      }),
    ),
    job({ role: 'backend', company: 'J1', companySlug: 'j1', quality: 50 }),
    job({ role: 'backend', company: 'J1', companySlug: 'j1', quality: 49 }),
    job({ role: 'frontend', company: 'J2', companySlug: 'j2', quality: 40 }),
    job({ role: 'sales-marketing', company: 'S', companySlug: 's', quality: 100 }),
    job({ role: 'backend', company: 'P', companySlug: 'p', lang: 'pt', quality: 100 }),
    job({ role: 'backend', company: 'D', companySlug: 'd', duplicateOf: 'x', quality: 100 }),
    job({ role: 'backend', company: 'Old', companySlug: 'old', posted_at: '2026-08-01T00:00:00Z' }),
  ];
  const picked = selectFeatured(pool, 6, NOW);
  assert.equal(picked.length, 6);
  // Only two other employers qualify, so the per-source cap (3) relaxes before a company repeats.
  assert.equal(picked.filter((j) => j.source === 'Himalayas').length, 4);
  assert.deepEqual(
    selectFeatured(pool, 4, NOW).filter((j) => j.source === 'Himalayas').length,
    2,
    'with enough diversity no source exceeds half',
  );
  assert.equal(new Set(picked.map((j) => j.companySlug)).size, 6);
  for (const j of picked) assert.ok(!['s', 'p', 'd', 'old'].includes(j.companySlug!));
});

test('company registry merges spellings and summarises activity', () => {
  const companies = buildCompanies([
    job({
      company: 'Bjak',
      companySlug: 'bjak',
      skills: ['swift'],
      role: 'ios',
      companyLogo: 'https://l/1.png',
    }),
    job({
      company: 'BJAK',
      companySlug: 'bjak',
      skills: ['swift', 'kotlin'],
      role: 'mobile',
      worldwide: true,
    }),
    job({ company: 'Bjak', companySlug: 'bjak', countries: ['MY'], role: 'ios' }),
    job({ company: 'Other', companySlug: 'other' }),
  ]);
  assert.equal(companies[0].slug, 'bjak');
  assert.equal(companies[0].name, 'Bjak');
  assert.deepEqual(companies[0].aliases, ['BJAK', 'Bjak']);
  assert.equal(companies[0].jobs, 3);
  assert.equal(companies[0].logo, 'https://l/1.png');
  assert.deepEqual(companies[0].skills[0], { key: 'swift', count: 2 });
  assert.deepEqual(companies[0].roles[0], { key: 'ios', count: 2 });
  assert.deepEqual(companies[0].countries, [{ key: 'MY', count: 1 }]);
  assert.equal(companies[0].worldwide, 1);
});

test('related jobs use taxonomy role and skills, skip duplicates of the same opening', () => {
  const self = job({ role: 'backend', skills: ['go', 'kubernetes'], dupGroup: 'g1' });
  const sameRoleSkills = job({
    role: 'backend',
    skills: ['go'],
    company: 'B',
    posted_at: '2026-10-01T00:00:00Z',
  });
  const skillOnly = job({ role: 'frontend', skills: ['go'], company: 'C' });
  const roleOnly = job({ role: 'backend', skills: [], company: 'D' });
  const duplicate = job({
    role: 'backend',
    skills: ['go', 'kubernetes'],
    company: 'E',
    dupGroup: 'g1',
  });
  const unrelated = job({ role: 'sales-marketing', skills: [], company: 'F' });
  assert.deepEqual(
    relatedJobs(self, [unrelated, duplicate, roleOnly, skillOnly, sameRoleSkills]).map((j) => j.id),
    [sameRoleSkills.id, roleOnly.id, skillOnly.id],
  );
});

test('similar roles only suggest jobs open to the same applicants', () => {
  // Live before this change: a Philippines-only page suggested US-only roles.
  // Distinct employers: repeated employer/title pairs are shown once.
  let c = 0;
  const backend = () => ({ role: 'backend', skills: ['go'], company: `Co ${++c}` });
  const manila = job({ ...backend(), countries: ['PH'] });
  const usOnly = job({ ...backend(), countries: ['US'] });
  const philippines = job({ ...backend(), countries: ['PH', 'SG'] });
  const asia = job({ ...backend(), regions: ['asia'] });
  const anywhere = job({ ...backend(), worldwide: true });
  const unknown = job(backend());
  const ids = (self: CatalogJob, pool: CatalogJob[]) => relatedJobs(self, pool).map((j) => j.id);

  assert.deepEqual(
    new Set(ids(manila, [usOnly, philippines, asia, anywhere])),
    new Set([philippines.id, asia.id, anywhere.id]),
  );
  // A region hire matches a country inside it, a nested region, or worldwide, never elsewhere.
  const europe = job({ ...backend(), regions: ['europe'] });
  const germany = job({ ...backend(), countries: ['DE'] });
  const eu = job({ ...backend(), regions: ['eu'] });
  assert.deepEqual(
    new Set(ids(europe, [usOnly, germany, eu, manila])),
    new Set([germany.id, eu.id]),
  );
  // A narrow region page keeps a wider region that contains it, and a page with countries and
  // regions matches through either.
  assert.ok(ids(eu, [europe]).includes(europe.id));
  const mixed = job({ ...backend(), countries: ['US'], regions: ['europe'] });
  assert.deepEqual(
    new Set(ids(mixed, [usOnly, germany, manila])),
    new Set([usOnly.id, germany.id]),
  );
  // A 40-country list from the old scraper may have been cut short (here before "US"): no judging.
  const capped = job({ ...backend(), countries: COUNTRIES.slice(0, 40).map((c) => c.code) });
  assert.ok(ids(usOnly, [capped]).includes(capped.id));
  assert.ok(ids(capped, [usOnly]).includes(usOnly.id));
  // Nothing to judge by: a worldwide or unplaced job, or an unplaced candidate, keeps the role.
  assert.ok(ids(anywhere, [usOnly]).includes(usOnly.id));
  assert.ok(ids(unknown, [usOnly]).includes(usOnly.id));
  assert.ok(ids(manila, [unknown]).includes(unknown.id));
  assert.ok(ids(manila, [anywhere]).includes(anywhere.id));

  // Closed pages judge by the tombstone's location text.
  const tombstone: ClosedJob = {
    id: usOnly.id,
    slug: usOnly.slug,
    title: usOnly.title,
    company: usOnly.company,
    source: usOnly.source,
    posted_at: usOnly.posted_at,
    closedAt: '2026-12-01',
    reason: 'aged',
    expiresAt: '2026-12-31',
    location: 'Philippines',
    role: usOnly.role,
    skills: usOnly.skills,
    tags: [],
  };
  const closed = closedSummary(tombstone);
  assert.deepEqual(closed.countries, ['PH']);
  assert.deepEqual(new Set(ids(closed, [usOnly, philippines])), new Set([philippines.id]));
});

test('summaries carry the UI contract fields only when present', () => {
  const summary = toSummary(
    job({
      companyLogo: 'https://l/1.png',
      skills: ['go'],
      role: 'backend',
      countries: ['DE'],
      worldwide: false,
      lang: 'de',
      locationLabel: 'Germany',
      quality: 80,
      regions: ['europe'],
      companySlug: 'acme',
      salaryDetails: { min: 1, currency: 'USD', period: 'YEAR' },
    }),
  );
  assert.deepEqual(
    Object.keys(summary).filter((key) =>
      ['companyLogo', 'skills', 'role', 'countries', 'worldwide', 'lang', 'locationLabel'].includes(
        key,
      ),
    ),
    ['companyLogo', 'skills', 'role', 'countries', 'lang', 'locationLabel'],
  );
  for (const key of ['quality', 'regions', 'companySlug', 'salaryDetails'])
    assert.ok(!(key in summary), key);
  assert.equal(displayLocation(summary), 'Germany');
  assert.equal(displayLocation(toSummary(job({ location: 'Berlin' }))), 'Berlin');
  const bare = toSummary(job({ companyLogo: '', skills: [], countries: [] }));
  for (const key of ['companyLogo', 'skills', 'countries', 'worldwide', 'lang'])
    assert.ok(!(key in bare), key);
});

test('time zone: offsets parse to quarter hours in range; junk is ignored', () => {
  assert.equal(parseOffset('5.5'), 5.5);
  assert.equal(parseOffset(' +9 '), 9);
  assert.equal(parseOffset('-3.5'), -3.5);
  assert.equal(parseOffset('5.75'), 5.75);
  assert.equal(parseOffset('-0'), 0);
  assert.ok(Object.is(parseOffset('-0'), 0));
  for (const junk of ['', ' ', 'IST', '5:30', '15', '-13', '5.3', '1e1', 'NaN', null, undefined])
    assert.equal(parseOffset(junk), undefined, String(junk));
  assert.deepEqual(parseOffsets(['14', '-5', '5.5', '-5', 'Americas', '']), [-5, 5.5, 14]);
  assert.deepEqual(parseOffsets(undefined), []);
});

test('time zone: URL params round-trip; tz_only needs tz; off-list offsets are ignored', () => {
  const india: JobFilters = { ...DEFAULT_FILTERS, tz: 5.5, tzOnly: true };
  assert.equal(filtersToParams(india).toString(), 'tz=5.5&tz_only=1');
  assert.deepEqual(filtersFromParams(filtersToParams(india)), india);
  const utc = filtersFromParams(new URLSearchParams('tz=0'));
  assert.equal(utc.tz, 0);
  assert.equal(filtersToParams(utc).toString(), 'tz=0');
  // A URL "+" decodes to a space; still read as a positive offset.
  assert.equal(filtersFromParams(new URLSearchParams('tz=+9')).tz, 9);
  assert.equal(filtersFromParams(new URLSearchParams('tz=-9.5')).tz, -9.5);
  assert.equal(filtersFromParams(new URLSearchParams('tz_only=1')).tzOnly, undefined);
  for (const junk of ['5.25', 'abc', '20', ''])
    assert.equal(filtersFromParams(new URLSearchParams({ tz: junk })).tz, undefined, junk);
  // No tz: the filter objects stay exactly as before.
  assert.deepEqual(filtersFromParams(new URLSearchParams('q=go')), {
    ...DEFAULT_FILTERS,
    query: 'go',
  });
});

test('time zone: within an hour on the 24-hour clock; unstated listings stay unless tz_only', () => {
  const us = job({ timezones: [-8, -7, -6, -5] });
  const india = job({ timezones: [5.5] });
  const europe = job({ timezones: [0, 1, 2] });
  const nepal = job({ timezones: [5.75] });
  const hawaii = job({ timezones: [-10] });
  const unstated = job();
  const empty = job({ timezones: [] });
  assert.equal(timezoneMatch(india, 5.5), true);
  assert.equal(timezoneMatch(india, 6.5), true, 'exactly one hour away');
  assert.equal(timezoneMatch(india, 4.5), true);
  assert.equal(timezoneMatch(india, 7), false);
  assert.equal(timezoneMatch(nepal, 5), true, '45 minutes away');
  assert.equal(timezoneMatch(nepal, 7), false, '1:15 away');
  assert.equal(timezoneMatch(us, -4), true);
  assert.equal(timezoneMatch(us, -3), false);
  assert.equal(timezoneMatch(hawaii, 14), true, 'UTC−10 and UTC+14 share working hours');
  assert.equal(timezoneMatch(hawaii, 13), true);
  assert.equal(timezoneMatch(job({ timezones: [-12] }), 12), true);
  assert.equal(timezoneMatch(unstated, 5.5), undefined);
  assert.equal(timezoneMatch(empty, 5.5), undefined);

  const jobs = [us, india, europe, nepal, hawaii, unstated, empty];
  const pick = (filters: Partial<JobFilters>) =>
    new Set(filterJobs(jobs, { ...DEFAULT_FILTERS, ...filters }, NOW).map((j) => j.slug));
  assert.deepEqual(pick({ tz: 5.5 }), new Set([india.slug, nepal.slug, unstated.slug, empty.slug]));
  assert.deepEqual(pick({ tz: 5.5, tzOnly: true }), new Set([india.slug, nepal.slug]));
  assert.deepEqual(pick({ tz: -5, tzOnly: true }), new Set([us.slug]));
  assert.deepEqual(pick({ tz: 0, tzOnly: true }), new Set([europe.slug]));
  assert.equal(pick({}).size, jobs.length);
  // tz_only on its own (no tz) filters nothing.
  assert.equal(pick({ tzOnly: true }).size, jobs.length);
});

test('time zone facets: per-offset fits ignore the time zone filter itself; unstated counted once', () => {
  const jobs = [
    job({ timezones: [5.5], skills: ['go'] }),
    job({ timezones: [-5, -6] }),
    job({ timezones: [-5, -6] }),
    job({ skills: ['go'] }),
  ];
  const all = facetCounts(jobs, DEFAULT_FILTERS, NOW);
  assert.equal(all.timezoneUnstated, 1);
  assert.equal(all.timezone['5.5'], 1);
  assert.equal(all.timezone['5'], 1);
  assert.equal(all.timezone['-5'], 2);
  assert.equal(all.timezone['-4'], 2);
  assert.equal(all.timezone['-7'], 2);
  assert.equal(all.timezone['-8'], undefined);
  // With tz selected, its own facet still counts every offset; other facets narrow.
  const selected = facetCounts(jobs, { ...DEFAULT_FILTERS, tz: 5.5, tzOnly: true }, NOW);
  assert.equal(selected.total, 1);
  assert.equal(selected.timezone['-5'], 2);
  assert.equal(selected.skill.go, 1);
  const go = facetCounts(jobs, { ...DEFAULT_FILTERS, skill: 'go' }, NOW);
  assert.equal(go.timezoneUnstated, 1);
  assert.equal(go.timezone['-5'], undefined);
});

test('highest pay keeps source outliers visible but out of the comparable USD tier', () => {
  const high = job({
    salaryDetails: { min: 170_000, max: 200_000_000, currency: 'USD', period: 'YEAR' },
  });
  const low = job({ salaryDetails: { min: 150, max: 300_000, currency: 'USD', period: 'YEAR' } });
  const valid = job({ salaryDetails: { max: 190_000, currency: 'USD', period: 'YEAR' } });
  assert.deepEqual(
    sortJobs([high, low, valid], 'salary').map((j) => j.id),
    [valid.id, high.id, low.id],
  );
});

test('minimum pay: only listed thresholds parse, round-trip, and match stated annual USD pay', () => {
  assert.equal(filtersFromParams(new URLSearchParams('min_pay=100000')).minPay, '100000');
  for (const junk of ['99999', '100k', '-1', '', '1e5'])
    assert.equal(filtersFromParams(new URLSearchParams(`min_pay=${junk}`)).minPay, undefined);
  // Absent unless set, so filter objects from before this filter round-trip unchanged.
  assert.equal('minPay' in filtersFromParams(new URLSearchParams('q=go')), false);
  const set = { ...DEFAULT_FILTERS, minPay: '100000' };
  assert.equal(filtersToParams(set).toString(), 'min_pay=100000');
  assert.deepEqual(filtersFromParams(filtersToParams(set)), set);

  const pay = (
    min: number | undefined,
    max: number | undefined,
    currency = 'USD',
    period = 'YEAR',
  ) => job({ salary: 'stated', salaryDetails: { min, max, currency, period } });
  const range = pay(90_000, 120_000); // top of range reaches 100k
  const floor = pay(110_000, undefined); // min only
  const low = pay(60_000, 95_000);
  const euro = pay(150_000, 160_000, 'EUR'); // never converted
  const hourly = pay(90, 120, 'USD', 'HOUR');
  const outlier = pay(170_000, 200_000_000); // source error, excluded like the salary sort
  const textOnly = job({ salary: '$150k' });
  const jobs = [range, floor, low, euro, hourly, outlier, textOnly];
  assert.deepEqual(
    filterJobs(jobs, set, NOW)
      .map((j) => j.slug)
      .sort(),
    [range.slug, floor.slug].sort(),
  );
  const counts = facetCounts(jobs, DEFAULT_FILTERS, NOW);
  assert.deepEqual(counts.minPay, {
    '50000': 3,
    '80000': 3,
    '100000': 2,
    '150000': 0,
    '200000': 0,
  });
  // With the filter on, its own counts still cover every threshold; other facets narrow.
  const selected = facetCounts(jobs, set, NOW);
  assert.equal(selected.total, 2);
  assert.equal(selected.minPay['50000'], 3);
});

// postedTime and facetCounts remember per-listing values (a CPU saving on /jobs). These guard the
// one way that could go wrong: a reused listing object whose fields change must not keep old values.
test('postedTime matches Date.parse and re-parses when posted_at changes', () => {
  const listing = job({ posted_at: '2026-10-20T10:00:00Z' });
  assert.equal(postedTime(listing), Date.parse('2026-10-20T10:00:00Z'));
  listing.posted_at = '2026-10-01T10:00:00Z';
  assert.equal(postedTime(listing), Date.parse('2026-10-01T10:00:00Z'));
  listing.posted_at = 'not a date';
  assert.ok(Number.isNaN(postedTime(listing)));
  // The date filter and the newest-first sort see the new value too.
  listing.posted_at = '2026-10-21T11:00:00Z';
  const older = job({ posted_at: '2026-10-10T10:00:00Z' });
  assert.deepEqual(
    filterJobs([older, listing], { ...DEFAULT_FILTERS, days: '1' }, NOW).map((j) => j.slug),
    [listing.slug],
  );
});

test('facet counts follow a listing whose regions, countries or time zones are replaced', () => {
  const listing = job({ countries: ['DE'], timezones: [1] });
  const before = facetCounts([listing], DEFAULT_FILTERS, NOW);
  assert.equal(before.region.europe.viaCountries, 1);
  assert.equal(before.timezone['1'], 1);
  listing.countries = ['IN'];
  listing.regions = ['europe'];
  listing.timezones = [5.5];
  const after = facetCounts([listing], DEFAULT_FILTERS, NOW);
  assert.equal(after.region.europe.named, 1);
  assert.equal(after.region.europe.viaCountries, 0);
  assert.equal(after.region.apac.viaCountries, 1);
  assert.equal(after.timezone['1'], undefined);
  assert.equal(after.timezone['5.5'], 1);
  // Repeat calls on unchanged listings give the same answer as the first call.
  assert.deepEqual(facetCounts([listing], DEFAULT_FILTERS, NOW), after);
});

test('repeat facet counts on the same catalog: same answer, fresh "posted within" counts, no shared objects', () => {
  const catalog = [
    job({ posted_at: '2026-10-21T06:00:00Z', skills: ['go'], countries: ['DE'] }),
    job({ posted_at: '2026-10-18T06:00:00Z', skills: ['rust'] }),
  ];
  const filters = { ...DEFAULT_FILTERS, skill: 'go' };
  const first = facetCounts(catalog, filters, NOW);
  assert.deepEqual(first.days, { '1': 1, '7': 1, '30': 1 });
  // Reused counts still judge age against the new clock: ten days later nothing is a day old.
  const later = facetCounts(catalog, filters, NOW + 10 * 86_400_000);
  assert.deepEqual(later.days, { '1': 0, '7': 0, '30': 1 });
  assert.deepEqual({ ...later, days: first.days }, first);
  // Sorting never changes counts, and a changed result can't leak into the next request.
  first.skill.go = 99;
  first.region.europe.viaCountries = 99;
  const sorted = facetCounts(catalog, { ...filters, sort: 'salary' }, NOW);
  assert.equal(sorted.skill.go, 1);
  assert.equal(sorted.region.europe.viaCountries, 1);
  // A "posted within" filter is never served from the memo.
  const week = facetCounts(catalog, { ...filters, days: '7' }, NOW);
  assert.equal(week.total, 1);
  assert.equal(week.skill.rust, 1);
});
