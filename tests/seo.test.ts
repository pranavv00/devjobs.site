import test from 'node:test';
import assert from 'node:assert/strict';
import type { JobSummary } from '../src/shared/jobs';
import { relatedJobs } from '../src/shared/related-jobs';

const job: JobSummary = {
  id: 'original',
  slug: 'original',
  title: 'React frontend engineer',
  company: 'Example',
  url: 'https://example.com/job',
  source: 'Example',
  posted_at: '2026-10-30T00:00:00Z',
  salary: '',
  location: 'Remote',
  tags: ['React'],
  excerpt: '',
  experience: '',
  employmentType: '',
  archived: false,
};

test('related jobs exclude expired, current, unrelated and duplicate employer/title listings', () => {
  const candidates: JobSummary[] = [
    job,
    { ...job, id: 'expired', archived: true },
    { ...job, id: 'same-title-other-location', location: 'Canada' },
    { ...job, id: 'unrelated', title: 'Accountant', tags: [], company: 'Unrelated' },
    { ...job, id: 'one', company: 'One' },
    { ...job, id: 'one-duplicate', company: 'One', location: 'Canada' },
    { ...job, id: 'two', company: 'Two' },
    { ...job, id: 'three', company: 'Three' },
    { ...job, id: 'four', company: 'Four' },
  ];
  const before = structuredClone(candidates);
  assert.deepEqual(
    relatedJobs(job, candidates).map(({ id }) => id),
    ['one', 'two', 'three'],
  );
  assert.deepEqual(candidates, before, 'ranking must not mutate its input');
});

test('related jobs prefer role overlap and use recency to break equal relevance', () => {
  const candidates: JobSummary[] = [
    { ...job, id: 'skill-only', company: 'One', title: 'React Native engineer' },
    { ...job, id: 'old-role', company: 'Two', posted_at: '2026-10-25T00:00:00Z' },
    { ...job, id: 'new-role', company: 'Three', posted_at: '2026-10-31T00:00:00Z' },
  ];
  assert.deepEqual(
    relatedJobs(job, candidates).map(({ id }) => id),
    ['new-role', 'old-role', 'skill-only'],
  );
  assert.deepEqual(relatedJobs({ ...job, title: 'Accountant', tags: [] }, candidates), []);
});

// ---------------------------------------------------------------------------------------------
// Machine-facing SEO: JobPosting, page metadata, robots.txt, OpenAPI, next.config.
// ---------------------------------------------------------------------------------------------
import { jobQualifier } from '../src/shared/job-qualifiers';
import { closesAt, closureOf } from '../src/shared/closed-jobs';
import { normalizeJobs } from '../src/shared/data';
import type { Job } from '../src/shared/jobs';
import {
  AI_AGENTS,
  CONTENT_SIGNAL,
  collectionSchema,
  eligibleCountries,
  feedJobs,
  jobPageDescription,
  jobPageTitle,
  jobSchema,
  organizationSchema,
  robotsTxt,
  siteSchema,
  TITLE_TARGET,
} from '../src/shared/seo';
import { pageMetadata, siteMetadata, verificationMetadata } from '../src/lib/metadata';
import { isAllowed, parseRobots } from '../scripts/seo/audit-robots';
import { JOBS_API_PARAMETERS } from '../src/app/api/jobs/parameters';
import { openApiDocument } from '../src/app/api/openapi-document';
import { GET as jobsApi } from '../src/app/api/jobs/route';
import { GET as robotsRoute } from '../src/app/robots.txt/route';
import { filtersFromParams } from '../src/shared/jobs';

const NOW = Date.parse('2026-10-21T12:00:00Z');
const RAW = {
  title: 'Senior Backend Engineer (Go)',
  company: 'Acme',
  url: 'https://example.com/jobs/acme-1',
  posted_at: '2026-10-20T10:00:00Z',
  description: 'Build APIs in Go.\nOwn services end to end.',
  source: 'Jobicy',
  employment_type: 'FULL_TIME',
  applicant_countries: ['US', 'CA'],
  company_logo: 'https://cdn.example.com/acme.png',
  salary: 'USD 120,000 – 150,000 / year',
  salary_min: 120000,
  salary_max: 150000,
  salary_currency: 'USD',
  salary_period: 'YEAR',
  location: 'USA, Canada',
};
const make = (fields: Record<string, unknown> = {}): Job =>
  normalizeJobs([{ ...RAW, ...fields }], NOW)[0];

test('collection markup excludes restricted and non-indexable jobs and renumbers visible items', () => {
  const allowed = { ...job, role: 'frontend' };
  const excluded = [
    { ...allowed, source: 'Himalayas' },
    { ...allowed, archived: true },
    { ...allowed, role: undefined },
    { ...allowed, allowSyndication: false },
  ];
  const schema = collectionSchema('Jobs', '/', [...excluded, allowed]);
  assert.equal(schema.isPartOf['@id'], siteSchema['@id']);
  assert.deepEqual(
    schema.mainEntity?.itemListElement.map((item) => item.position),
    [1],
  );
  assert.equal(collectionSchema('Jobs', '/', excluded).mainEntity, undefined);
});

test('JobPosting follows Google’s documented shape with only source facts', () => {
  const job = make({ valid_through: '2026-11-12T00:00:00Z' });
  const schema = jobSchema(job)!;
  assert.ok(schema);
  assert.equal(schema.title, RAW.title, 'title stays as received');
  assert.equal(schema.directApply, false);
  assert.equal(schema.jobLocationType, 'TELECOMMUTE');
  assert.deepEqual(schema.applicantLocationRequirements, [
    { '@type': 'Country', name: 'United States' },
    { '@type': 'Country', name: 'Canada' },
  ]);
  assert.deepEqual(schema.hiringOrganization, {
    '@type': 'Organization',
    name: 'Acme',
    logo: RAW.company_logo,
  });
  assert.equal(schema.employmentType, 'FULL_TIME');
  assert.equal(schema.validThrough, '2026-11-12T00:00:00.000Z');
  assert.equal(schema.datePosted, '2026-10-20T10:00:00.000Z');
  assert.deepEqual(schema.identifier, { '@type': 'PropertyValue', name: 'Jobicy', value: job.id });
  assert.equal(schema.description, '<p>Build APIs in Go.</p><p>Own services end to end.</p>');
  assert.deepEqual(schema.baseSalary, {
    '@type': 'MonetaryAmount',
    currency: 'USD',
    value: { '@type': 'QuantitativeValue', unitText: 'YEAR', minValue: 120000, maxValue: 150000 },
  });
});

test('JobPosting omits unknown facts and is withheld when a required fact is missing', () => {
  const bare = make({
    company_logo: '',
    employment_type: '',
    salary_min: null,
    salary_max: null,
    salary_currency: '',
  });
  const schema = jobSchema(bare)!;
  for (const key of ['baseSalary', 'employmentType']) assert.ok(!(key in schema));
  assert.ok(!('logo' in schema.hiringOrganization));
  // FORTNIGHT is not a unit Google accepts: no baseSalary rather than a converted one.
  assert.ok(!('baseSalary' in jobSchema(make({ salary_period: 'FORTNIGHT' }))!));
  // An annual US dollar amount the site's own statistics reject as implausible (a source sent
  // "130–150" a year) is not handed to Google either; the page still shows what the source said.
  assert.ok(!('baseSalary' in jobSchema(make({ salary_min: 130, salary_max: 150 }))!));
  assert.ok(!('baseSalary' in jobSchema(make({ salary_min: 90_000, salary_max: 5_000_000 }))!));
  assert.ok('baseSalary' in jobSchema(make({ salary_min: 90_000, salary_max: 120_000 }))!);
  // Single-figure pay is a value, not a range.
  assert.deepEqual(jobSchema(make({ salary_min: 90000, salary_max: 90000 }))!.baseSalary?.value, {
    '@type': 'QuantitativeValue',
    unitText: 'YEAR',
    value: 90000,
  });
  // Required facts.
  assert.equal(
    jobSchema(make({ applicant_countries: [], location: 'Remote' })),
    null,
    'no location',
  );
  assert.equal(jobSchema(make({ posted_at: '', updated_at: RAW.posted_at })), null, 'update date');
  assert.equal(jobSchema(make({ source: 'Remotive' })), null, 'non-syndicatable source');
  assert.equal(jobSchema(make({ source: 'Himalayas' })), null, 'non-syndicatable source');
  assert.equal(jobSchema({ ...make(), archived: true }), null, 'expired');
  assert.equal(jobSchema({ ...make(), duplicateOf: 'other-slug' }), null, 'duplicate');
  assert.equal(jobSchema(make({ title: 'Account Executive' })), null, 'not an engineering role');
});

test('JobPosting validThrough is when the page closes, so Google never sees a closed job as open', () => {
  // No source expiry date: the age limit (posted 2026-10-20T10:00Z + 30 days).
  assert.equal(jobSchema(make())!.validThrough, '2026-11-19T10:00:00.000Z');
  // A source date before the age limit wins; one after it does not (the page closes first).
  assert.equal(
    jobSchema(make({ valid_through: '2026-11-01T00:00:00Z' }))!.validThrough,
    '2026-11-01T00:00:00.000Z',
  );
  assert.equal(
    jobSchema(make({ valid_through: '2026-12-31T00:00:00Z' }))!.validThrough,
    '2026-11-19T10:00:00.000Z',
  );
  // An unreadable source date is ignored rather than passed on.
  assert.equal(
    jobSchema(make({ valid_through: 'next month' }))!.validThrough,
    '2026-11-19T10:00:00.000Z',
  );
  // Same instant the listing closes: still open just before it and closed just after it, both for
  // the catalog's rule (`archived` from normalizeJobs, as in data.ts/catalog.ts) and for the
  // tombstone's closedAt (closed-jobs.ts#closureOf).
  for (const fields of [{}, { valid_through: '2026-11-01T00:00:00Z' }]) {
    const job = make(fields);
    const at = closesAt(job)!;
    assert.equal(jobSchema(job)!.validThrough, new Date(at).toISOString());
    const listing = { ...RAW, ...fields };
    assert.equal(normalizeJobs([listing], at - 1)[0].archived, false);
    assert.equal(normalizeJobs([listing], at + 1)[0].archived, true);
    assert.equal(closureOf(job, at - 1), undefined);
    assert.equal(closureOf(job, at)?.closedAt, new Date(at).toISOString());
  }
});

test('parsed country evidence is used only when the text names countries and nothing broader', () => {
  const parsed = make({ applicant_countries: [], location: 'USA Only' });
  assert.equal(parsed.geo, 'parsed');
  assert.deepEqual(eligibleCountries(parsed), ['US']);
  assert.ok(jobSchema(parsed));
  // "EMEA, LATAM, Canada, USA" parses to [CA, US] but eligibility is wider: no markup at all.
  const regional = make({ applicant_countries: [], location: 'EMEA, LATAM, Canada, USA' });
  assert.deepEqual(regional.countries, ['CA', 'US']);
  assert.deepEqual(eligibleCountries(regional), []);
  assert.equal(jobSchema(regional), null);
  // Worldwide is not a named country list.
  assert.equal(
    jobSchema(make({ applicant_countries: [], location: 'Anywhere in the world' })),
    null,
  );
  // Working-hours hints are not eligibility.
  assert.equal(jobSchema(make({ applicant_countries: [], location: 'US time zones' })), null);
});

test('job page title keeps title and company, dropping trailing parts to stay near 60', () => {
  const job = make({ title: 'Go Engineer' });
  assert.equal(jobPageTitle(job), 'Go Engineer at Acme · Remote (US, Canada) · USD 120k–150k/yr');
  const long = make({ title: 'Senior Backend Engineer, Payments Platform' });
  const title = jobPageTitle(long);
  assert.ok(title.startsWith('Senior Backend Engineer, Payments Platform at Acme'));
  assert.ok(title.length <= TITLE_TARGET, title);
  assert.ok(!title.includes('USD'), 'salary is dropped first');
  const huge = make({ title: 'A'.repeat(80) });
  assert.ok(jobPageTitle(huge).length <= 70);
  assert.match(jobPageTitle(huge), /… at Acme$/);
  assert.equal(huge.title, 'A'.repeat(80));
  const unknown = make({ applicant_countries: [], location: 'Remote', title: 'Go Engineer' });
  assert.ok(jobPageTitle(unknown).startsWith('Go Engineer at Acme · Remote'));
  assert.ok(!jobPageTitle(unknown).includes('('), 'no invented eligibility');
  assert.match(
    jobPageTitle(make({ applicant_countries: [], location: 'Worldwide', title: 'Go Dev' })),
    /Remote \(Worldwide\)/,
  );
});

test('openings with the same employer, role and copy have distinct search snippets', () => {
  const jobs = Array.from({ length: 6 }, (_, detail) => ({
    ...make({
      url: `https://example.com/jobs/${detail}`,
      title: 'Senior Backend Engineer, Distributed Systems and Cloud Infrastructure',
    }),
    detail,
    role: 'backend',
  }));
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  for (const job of jobs) {
    const qualifier = jobQualifier(job, jobs);
    const title = jobPageTitle(job, qualifier);
    assert.ok(title.length <= 70 && title.includes(' at Acme'), title);
    assert.equal(jobSchema(job)?.title, job.title);
    titles.add(title);
    descriptions.add(jobPageDescription(job, job.excerpt, qualifier));
  }
  assert.equal(titles.size, jobs.length);
  assert.equal(descriptions.size, jobs.length);
  assert.equal(jobQualifier(jobs[0], [jobs[0]]), undefined);
});

test('job page description: role, company and facts, then the excerpt, within 160 characters', () => {
  const job = make();
  const description = jobPageDescription(job, 'We build payment rails. '.repeat(20));
  assert.ok(
    description.startsWith(
      'Senior Backend Engineer (Go) at Acme · Remote (US, Canada) · Full-time · USD 120k–150k/yr. We',
    ),
    description,
  );
  assert.ok(description.length <= 160);
  assert.ok(description.endsWith('…'));
  assert.equal(
    jobPageDescription(job, ''),
    'Senior Backend Engineer (Go) at Acme · Remote (US, Canada) · Full-time · USD 120k–150k/yr.',
  );
});

test('page metadata: indexable pages allow rich snippets, noindex keeps follow, canonical override', () => {
  const indexable = pageMetadata({ title: 'Jobs', path: '/jobs' });
  assert.deepEqual(indexable.robots, {
    index: true,
    follow: true,
    'max-snippet': -1,
    'max-image-preview': 'large',
  });
  assert.deepEqual(pageMetadata({ title: 'x', path: '/x', noindex: true }).robots, {
    index: false,
    follow: true,
  });
  const duplicate = pageMetadata({
    title: 'Dup',
    path: '/jobs/dup',
    canonicalPath: '/jobs/primary',
  });
  assert.equal(duplicate.alternates?.canonical, 'https://www.devjobs.site/jobs/primary');
  assert.equal(
    (duplicate.openGraph as { url?: string }).url,
    'https://www.devjobs.site/jobs/primary',
  );
  assert.deepEqual(pageMetadata({ title: 'T', path: '/', absoluteTitle: true }).title, {
    absolute: 'T',
  });
});

test('site metadata: brand copy, title template, verification only when configured', () => {
  const site = siteMetadata({});
  assert.deepEqual(site.title, {
    default: 'DevJobs: Remote developer jobs, with the facts up front',
    template: '%s | DevJobs',
  });
  assert.equal(site.openGraph?.description, 'Remote developer jobs, with the facts up front.');
  assert.ok(!('verification' in site));
  assert.equal(verificationMetadata({ GOOGLE_SITE_VERIFICATION: '  ' }), undefined);
  assert.deepEqual(siteMetadata({ GOOGLE_SITE_VERIFICATION: 'g-token' }).verification, {
    google: 'g-token',
  });
  assert.deepEqual(siteMetadata({ BING_SITE_VERIFICATION: 'b-token' }).verification, {
    other: { 'msvalidate.01': 'b-token' },
  });
});

test('Organization and WebSite carry real values only', () => {
  assert.equal(organizationSchema.logo.url, 'https://www.devjobs.site/icon-512.png');
  for (const schema of [organizationSchema, siteSchema]) {
    assert.ok(!('sameAs' in schema));
    assert.ok(!('potentialAction' in schema));
  }
  assert.deepEqual(siteSchema.publisher, { '@id': organizationSchema['@id'] });
});

test('feeds carry only live, redistributable, indexable listings', () => {
  const jobs = [
    make(),
    make({ source: 'Remotive', url: 'https://example.com/2' }),
    { ...make({ url: 'https://example.com/3' }), duplicateOf: 'x' },
    make({ title: 'Account Executive', url: 'https://example.com/4' }),
    { ...make({ url: 'https://example.com/5' }), archived: true },
  ];
  assert.deepEqual(
    feedJobs(jobs).map((job) => job.url),
    [RAW.url],
  );
});

test('robots.txt: public pages crawlable, searches and API permutations not, agents welcome', async () => {
  const response = robotsRoute();
  assert.match(response.headers.get('content-type') ?? '', /^text\/plain/);
  const text = await response.text();
  assert.equal(text, robotsTxt());
  const robots = parseRobots(text);
  assert.deepEqual(robots.invalidLines, []);
  assert.deepEqual(robots.sitemaps, ['https://www.devjobs.site/sitemap.xml']);
  // One group per welcomed agent plus `*`, each with the content signal.
  assert.equal(robots.groups.length, AI_AGENTS.length + 1);
  for (const group of robots.groups)
    assert.deepEqual(
      group.extensions.filter((e) => e.field === 'Content-Signal').map((e) => e.value),
      [CONTENT_SIGNAL],
    );
  const crawlers = [
    'Googlebot',
    'Bingbot',
    ...AI_AGENTS.filter((a) => a.kind !== 'user').map((a) => a.token),
  ];
  for (const agent of crawlers) {
    for (const path of [
      '/',
      '/jobs',
      '/jobs/some-job-abc',
      '/about',
      '/q/react-remote-jobs',
      '/remote-jobs/react',
      '/feed.xml',
      '/llms.txt',
      '/insights.md',
      '/api/openapi.json',
    ])
      assert.ok(isAllowed(robots, agent, path), `${agent} may fetch ${path}`);
    for (const path of [
      '/jobs?q=react',
      '/jobs?page=2',
      '/api/jobs',
      '/api/jobs?q=go',
      '/matches/jobs.json',
      '/saved/open-jobs.json',
    ])
      assert.ok(!isAllowed(robots, agent, path), `${agent} may not fetch ${path}`);
  }
  for (const agent of AI_AGENTS.filter((a) => a.kind === 'user').map((a) => a.token))
    for (const path of ['/', '/api/openapi.json', '/api/jobs?q=go&limit=5', '/jobs?q=react'])
      assert.ok(isAllowed(robots, agent, path), `${agent} (acting for a user) may fetch ${path}`);
});

test('next.config keeps Next’s default HTML-limited bots and adds every welcomed AI crawler', async () => {
  const config = await import('../next.config.mjs');
  const { HTML_LIMITED_BOT_UA_RE } = await import(
    // Internal module; the test fails if Next moves or renames it.
    'next/dist/shared/lib/router/utils/html-bots.js'
  );
  const pattern: RegExp = config.default.htmlLimitedBots;
  assert.ok(pattern.source.includes(HTML_LIMITED_BOT_UA_RE.source), 'Next default list changed');
  for (const agent of AI_AGENTS.filter((a) => a.ua))
    assert.ok(pattern.test(`Mozilla/5.0 (compatible; ${agent.ua}/1.0)`), agent.token);
  assert.ok(pattern.test('Mozilla/5.0 (compatible; bingbot/2.0)'));
  assert.ok(!pattern.test('Mozilla/5.0 (Macintosh) Chrome/120 Safari/537.36'));
});

test('canonical-host redirect is off unless CANONICAL_HOST_REDIRECT=1', async () => {
  const { canonicalHostRedirects } = await import('../next.config.mjs');
  assert.deepEqual(canonicalHostRedirects({}), []);
  assert.deepEqual(canonicalHostRedirects({ CANONICAL_HOST_REDIRECT: 'true' }), []);
  const [rule] = canonicalHostRedirects({ CANONICAL_HOST_REDIRECT: '1' });
  assert.equal(rule.destination, 'https://www.devjobs.site/:path*');
  assert.deepEqual(rule.has, [{ type: 'host', value: 'devjobs.site' }]);
  assert.equal(rule.permanent, true);
});

test('OpenAPI documents every parameter /api/jobs reads, with enums the parser accepts', async () => {
  const doc = openApiDocument();
  assert.equal(doc.openapi, '3.1.0');
  const documented = new Set(doc.paths['/api/jobs'].get.parameters.map((p) => p.name));
  // Record every query parameter the route reads while handling a real request.
  const read = new Set<string>();
  const proto = URLSearchParams.prototype;
  const original = { get: proto.get, getAll: proto.getAll, has: proto.has };
  proto.get = function (name: string) {
    read.add(name);
    return original.get.call(this, name);
  };
  proto.getAll = function (name: string) {
    read.add(name);
    return original.getAll.call(this, name);
  };
  proto.has = function (name: string, value?: string) {
    read.add(name);
    return original.has.call(this, name, value);
  };
  try {
    const response = await jobsApi(
      new Request(
        'https://www.devjobs.site/api/jobs?country=US&region=europe&strict=1&tz=5.5&tz_only=1&limit=1',
      ),
    );
    assert.equal(response.status, 200);
  } finally {
    Object.assign(proto, original);
  }
  assert.ok(read.size >= 10, `recorded ${[...read]}`);
  const undocumented = [...read].filter((name) => !documented.has(name));
  assert.deepEqual(undocumented, [], 'route reads parameters the OpenAPI document omits');
  const unused = [...documented].filter((name) => !read.has(name));
  assert.deepEqual(unused, [], 'OpenAPI documents parameters the route ignores');
  for (const name of ['skill', 'role', 'country', 'region', 'strict', 'tz', 'tz_only', 'sort'])
    assert.ok(documented.has(name), name);
  // Every documented enum value is accepted by the parser; a bogus value is not.
  const key: Record<string, string> = {
    type: 'employmentType',
    tz_only: 'tzOnly',
    min_pay: 'minPay',
  };
  for (const parameter of JOBS_API_PARAMETERS) {
    if (!parameter.schema.enum || ['page', 'limit'].includes(parameter.name)) continue;
    for (const value of parameter.schema.enum) {
      const params = new URLSearchParams({ [parameter.name]: value });
      if (parameter.name === 'strict') params.set('country', 'US');
      if (parameter.name === 'tz_only') params.set('tz', '0');
      const filters = filtersFromParams(params) as unknown as Record<string, unknown>;
      const field =
        key[parameter.name] ?? (parameter.name === 'salary' ? 'salary' : parameter.name);
      // Numeric filters (tz) hold the parsed number.
      const parsed = typeof filters[field] === 'number' ? String(filters[field]) : filters[field];
      assert.ok(parsed === value || parsed === true, `${parameter.name}=${value}`);
    }
  }
  assert.match(doc.info.description, /Attribution/);
  assert.ok(doc.info['x-attribution'].includes('url'));
});

test('API and OpenAPI responses are marked noindex', async () => {
  const { GET } = await import('../src/app/api/openapi.json/route');
  assert.equal(GET().headers.get('x-robots-tag'), 'noindex');
  const api = await jobsApi(new Request('https://www.devjobs.site/api/jobs?limit=1'));
  assert.equal(api.headers.get('x-robots-tag'), 'noindex');
});

test('unreliable annual ranges never become salary claims in job summaries or snippets', () => {
  const outlier = make({ salary_min: 130, salary_max: 150, salary: 'USD 130 – 150 / year' });
  assert.equal(outlier.salary, '');
  assert.equal(outlier.salaryDetails?.min, 130);
  assert.doesNotMatch(jobPageDescription(outlier, ''), /USD/);
  assert.ok(!('baseSalary' in jobSchema(outlier)!));
  assert.equal(make().salary, RAW.salary);
});
