import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FILTERS,
  DAY,
  csvCell,
  filterJobs,
  filtersFromParams,
  filtersToParams,
  generateJobSlug,
  legacyJobSlug,
  matchesTerm,
} from '../src/shared/jobs';
import { getActiveJobs, getAllJobs, normalizeJobs, plainText, toSummary } from '../src/shared/data';
import { jobSchema, rssFeed, serializeJsonLd } from '../src/shared/seo';
import {
  MAX_SAVED_JOBS,
  restoreRemoved,
  toggleSaved,
  validateSavedJobs,
  validateSkills,
} from '../src/shared/storage';
import { GET as getJobsApi } from '../src/app/api/jobs/route';
import { paginate, JOBS_PER_PAGE } from '../src/shared/pagination';

const NOW = Date.parse('2026-10-21T12:00:00Z');
const raw = {
  title: 'Senior React engineer',
  company: 'Example & Co',
  url: 'https://example.com/jobs/1',
  posted_at: '2026-10-20T10:00:00Z',
  description: '<h2>Build with React</h2><p>Use TypeScript &amp; Python.</p>',
  source: 'Example',
  salary: '$45-$120/Hour',
};
test('normalization rejects invalid links, incomplete records and duplicates', () => {
  const jobs = normalizeJobs(
    [
      raw,
      raw,
      { ...raw, url: 'javascript:alert(1)' },
      { ...raw, url: 'https://x.com', title: null },
    ],
    NOW,
  );
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].experience, 'senior');
  assert.deepEqual(jobs[0].tags, ['React', 'TypeScript', 'Python']);
  assert.equal(jobs[0].salary, raw.salary);
  assert.ok(!('description' in toSummary(jobs[0])));
});
test('missing, future and stale dates never become fresh jobs', () => {
  for (const posted_at of ['', 'invalid', '2027-01-01', '2026-08-01'])
    assert.equal(normalizeJobs([{ ...raw, posted_at }], NOW)[0].archived, true);
  assert.equal(
    normalizeJobs([{ ...raw, valid_through: '2026-10-21T10:00:00Z' }], NOW)[0].archived,
    true,
  );
});
test('same title and company produce distinct URLs and retain stable IDs', () => {
  const jobs = normalizeJobs([raw, { ...raw, url: 'https://example.com/jobs/2' }], NOW);
  assert.notEqual(generateJobSlug(jobs[0]), generateJobSlug(jobs[1]));
  assert.equal(normalizeJobs([raw], NOW)[0].id, jobs[0].id);
  assert.equal(
    legacyJobSlug({ title: 'Développeur C++', company: 'Company' }),
    'dveloppeur-c-company',
  );
});
test('matching respects word boundaries and programming punctuation', () => {
  assert.equal(matchesTerm('paid email campaign', 'AI'), false);
  assert.equal(matchesTerm('Django', 'Go'), false);
  assert.equal(matchesTerm('JavaScript', 'Java'), false);
  assert.equal(matchesTerm('C++ and C# .NET', 'C++'), true);
  assert.equal(matchesTerm('C++ and C# .NET', 'C#'), true);
  assert.equal(matchesTerm('C++ and C# .NET', '.NET'), true);
});
test('filters combine, cap URL input, exclude future dates and round-trip', () => {
  const jobs = normalizeJobs(
    [
      raw,
      { ...raw, title: 'Junior Python engineer', url: 'https://example.com/jobs/2', salary: '' },
    ],
    NOW,
  ).map(toSummary);
  const filters = {
    ...DEFAULT_FILTERS,
    query: 'React',
    experience: 'senior',
    salary: true,
    days: '7',
  };
  assert.equal(filterJobs(jobs, filters, NOW).length, 1);
  assert.equal(filterJobs(jobs, { ...filters, experience: 'junior' }, NOW).length, 0);
  assert.deepEqual(filtersFromParams(filtersToParams(filters)), filters);
  assert.equal(filtersFromParams(new URLSearchParams('days=-1&experience=unknown')).days, '');
  assert.equal(
    filterJobs(
      [{ ...jobs[0], posted_at: new Date(NOW + DAY).toISOString() }],
      { ...DEFAULT_FILTERS, days: '7' },
      NOW,
    ).length,
    0,
  );
});
test('source HTML is text and inline JSON cannot close a script element', () => {
  assert.equal(plainText('<script>alert(1)</script><p>Hello &amp; goodbye</p>'), 'Hello & goodbye');
  assert.ok(!serializeJsonLd({ name: '</script><script>alert(1)</script>' }).includes('<'));
  assert.doesNotThrow(() => JSON.parse(serializeJsonLd({ name: '<&>' })));
});
test('job schema omits invented locations and salary numbers', () => {
  const job = normalizeJobs([raw], NOW)[0];
  assert.equal(jobSchema(job), null);
  const schema = jobSchema({ ...job, applicantCountries: ['US'] });
  assert.ok(schema);
  assert.equal('baseSalary' in schema, false);
  assert.equal('jobLocation' in schema, false);
  // No source deadline: validThrough is when the page closes (posted + 30 days), not a guess.
  assert.equal(schema.validThrough, '2026-11-19T10:00:00.000Z');
  assert.equal(jobSchema({ ...job, applicantCountries: ['US'], archived: true }), null);
});
test('RSS escapes XML and never emits unknown dates or expired listings', () => {
  const job = normalizeJobs([{ ...raw, title: 'R&D <engineer> ]]> role' }], NOW)[0];
  const xml = rssFeed([job, { ...job, archived: true }]);
  assert.equal((xml.match(/<item>/g) || []).length, 1);
  assert.ok(xml.includes('R&amp;D'));
  assert.ok(xml.includes(']]&gt;'));
  assert.ok(!xml.includes('Invalid Date'));
});
test('saved records migrate and malformed or unsafe records are rejected', () => {
  assert.equal(validateSavedJobs({}).length, 0);
  const jobs = validateSavedJobs([raw, raw, { ...raw, url: 'javascript:alert(1)' }]);
  assert.equal(jobs.length, 1);
  assert.ok(jobs[0].slug);
  assert.ok(!('description' in jobs[0]));
  assert.deepEqual(validateSkills([' React ', null, 1, 'react', '', 'Python']), [
    'react',
    'python',
  ]);
});
test('CSV protects formula cells and quotes commas and line breaks', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('a,b\nc'), '"a,b\nc"');
  assert.equal(csvCell(' +cmd'), '"\' +cmd"');
});
test('real snapshot produces unique URLs and bounded discovery payloads', () => {
  const jobs = getAllJobs();
  assert.ok(jobs.length > 0);
  assert.equal(new Set(jobs.map((job) => job.slug)).size, jobs.length);
  const summaries = paginate(getActiveJobs(), '1').items.map(toSummary);
  const bytes = Buffer.byteLength(JSON.stringify(summaries));
  assert.ok(summaries.length <= JOBS_PER_PAGE);
  assert.ok(bytes < 25_000, `discovery data too large: ${bytes} bytes`);
});

test('location filters preserve country evidence and round-trip with other filters', () => {
  const jobs = normalizeJobs(
    [
      { ...raw, location: 'United States, Canada' },
      { ...raw, url: 'https://example.com/jobs/2', location: 'India' },
      { ...raw, url: 'https://example.com/jobs/3' },
    ],
    NOW,
  ).map(toSummary);
  const filters = { ...DEFAULT_FILTERS, location: 'Canada', query: 'React', salary: true };
  assert.equal(filterJobs(jobs, filters, NOW).length, 1);
  assert.equal(filterJobs(jobs, { ...filters, location: 'US' }, NOW).length, 0);
  assert.deepEqual(filtersFromParams(filtersToParams(filters)), filters);
  assert.equal(
    filtersFromParams(new URLSearchParams({ location: 'x'.repeat(200) })).location.length,
    100,
  );
});

test('pagination is bounded, stable, and handles invalid or out-of-range pages', () => {
  const items = Array.from({ length: 29 }, (_, i) => i);
  assert.deepEqual(paginate(items, '2').items, items.slice(12, 24));
  assert.deepEqual(paginate(items, '100000').items, items.slice(24));
  for (const page of ['NaN', '-1', '0', '1.5', 'Infinity', undefined]) {
    assert.equal(paginate(items, page).page, 1);
  }
  assert.equal(paginate([], '2').page, 1);
  assert.deepEqual(paginate([], '2').items, []);
});

test('API validates pagination and returns summaries without source descriptions', async () => {
  const response = await getJobsApi(new Request('https://www.devjobs.site/api/jobs?limit=2'));
  const body = await response.json();
  assert.equal(body.jobs.length, 2);
  assert.equal(body.limit, 2);
  assert.ok(!('description' in body.jobs[0]));
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex');
  const capped = await (
    await getJobsApi(new Request('https://www.devjobs.site/api/jobs?limit=100000&page=0'))
  ).json();
  assert.equal(capped.limit, 100);
  assert.equal(capped.page, 1);
  const invalid = await (
    await getJobsApi(new Request('https://www.devjobs.site/api/jobs?limit=nope&page=-2'))
  ).json();
  assert.equal(invalid.limit, 24);
  assert.equal(invalid.page, 1);
});

test('rich source facts survive normalization while browser summaries stay compact', () => {
  const job = normalizeJobs(
    [
      {
        ...raw,
        source: 'Jobicy',
        tags: ['PostgreSQL'],
        employment_type: 'CONTRACTOR',
        experience_level: 'Mid-level',
        salary_min: 55.5,
        salary_max: 75,
        salary_currency: 'CAD',
        salary_period: 'HOUR',
        applicant_countries: ['CA'],
        last_seen_at: '2026-10-21T11:00:00Z',
        apply_url: 'https://example.com/apply',
        timezone_restrictions: ['-8', '-7'],
        company_logo: 'javascript:alert(1)',
      },
    ],
    NOW,
  )[0];
  assert.equal(job.experience, 'mid');
  assert.equal(job.employmentType, 'CONTRACTOR');
  assert.equal(job.applyUrl, 'https://example.com/apply');
  assert.equal(job.companyLogo, '');
  assert.ok(job.tags.includes('PostgreSQL'));
  assert.deepEqual(job.timezoneRestrictions, ['-8', '-7']);
  const schema = jobSchema(job);
  assert.deepEqual(schema?.baseSalary, {
    '@type': 'MonetaryAmount',
    currency: 'CAD',
    value: { '@type': 'QuantitativeValue', unitText: 'HOUR', minValue: 55.5, maxValue: 75 },
  });
  assert.equal(schema?.employmentType, 'CONTRACTOR');
  const summary = toSummary(job);
  for (const field of [
    'description',
    'salaryDetails',
    'timezoneRestrictions',
    'companyLogo',
    'applyUrl',
  ])
    assert.ok(!(field in summary));
});

test('source update dates are labeled and never emitted as original publication dates', () => {
  const job = normalizeJobs(
    [
      {
        ...raw,
        posted_at: '',
        updated_at: raw.posted_at,
        source: 'Himalayas',
        applicant_countries: ['CA'],
      },
    ],
    NOW,
  )[0];
  assert.equal(job.archived, false);
  assert.equal(job.dateKind, 'updated');
  assert.equal(toSummary(job).dateKind, 'updated');
  assert.equal(validateSavedJobs([toSummary(job)])[0].dateKind, 'updated');
  assert.equal(jobSchema(job), null);
  assert.equal(
    normalizeJobs([{ ...raw, posted_at: '', updated_at: '2027-01-01' }], NOW)[0].archived,
    true,
  );
});

test('source redistribution rules protect new and legacy records', async () => {
  for (const source of ['Remotive', 'Himalayas']) {
    const job = normalizeJobs(
      [{ ...raw, source, applicant_countries: ['US'], allow_syndication: true }],
      NOW,
    )[0];
    assert.equal(jobSchema(job), null);
    assert.ok(!rssFeed([job]).includes('<item>'));
    const response = await (
      await getJobsApi(new Request(`https://www.devjobs.site/api/jobs?source=${source}`))
    ).json();
    assert.equal(response.total, 0);
    assert.equal(job.archived, false); // On-site discovery remains available.
  }
});

test('invalid structured salaries and unsafe application URLs are ignored', () => {
  for (const fields of [
    { salary_min: 100, salary_max: 50, salary_currency: 'USD', salary_period: 'YEAR' },
    { salary_min: 50, salary_max: 100, salary_currency: '', salary_period: 'YEAR' },
    { salary_min: 50, salary_max: 100, salary_currency: 'USD', salary_period: '' },
  ]) {
    const job = normalizeJobs(
      [{ ...raw, ...fields, apply_url: 'javascript:alert(1)', applicant_countries: ['US'] }],
      NOW,
    )[0];
    assert.equal(job.salaryDetails, undefined);
    assert.equal(job.applyUrl, raw.url);
    assert.ok(!('baseSalary' in jobSchema(job)!));
  }
});

test('detail pages render application URLs, source attribution and update labels', async (t) => {
  type LoadResult = { format: string; source?: string; shortCircuit?: boolean };
  type LoadHook = (
    url: string,
    context: unknown,
    nextLoad: (url: string, context: unknown) => LoadResult,
  ) => LoadResult;
  // Typed locally: @types/node 20 predates module.registerHooks.
  const { registerHooks } = (await import('node:module')) as unknown as {
    registerHooks?: (hooks: { load: LoadHook }) => void;
  };
  if (typeof registerHooks !== 'function') return t.skip('module.registerHooks needs Node 22.15+');
  // Components import CSS Modules; outside the bundler, map every class name to itself.
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith('.css'))
        return {
          format: 'module',
          shortCircuit: true,
          source: 'export default new Proxy({}, { get: (_, key) => String(key) });',
        };
      return nextLoad(url, context);
    },
  });
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { JobDetail } = await import('../src/components/jobs/JobDetail');
  const job = normalizeJobs(
    [
      {
        ...raw,
        source: 'Himalayas',
        posted_at: '',
        updated_at: raw.posted_at,
        apply_url: 'https://example.com/apply?ref=himalayas',
        valid_through: '2026-11-01T00:00:00Z',
        employment_type: 'CONTRACTOR',
        timezone_restrictions: ['-8', '-7'],
        last_seen_at: '2026-10-21T11:00:00Z',
      },
    ],
    NOW,
  )[0];
  const html = renderToStaticMarkup(
    createElement(JobDetail, { job, summary: toSummary(job), now: NOW }),
  );
  assert.ok(html.includes('href="https://example.com/apply?ref=himalayas"'));
  assert.ok(html.includes(`href="${raw.url}"`));
  assert.ok(html.includes('Updated at source'));
  assert.ok(html.includes('Source listing expires'));
  assert.ok(html.includes('Last seen in source feed'));
  assert.ok(html.includes('Contract'));
  assert.ok(html.includes('UTC−8 to UTC−7'));
});

test('plain-text descriptions become headings, lists and paragraphs without HTML', async () => {
  const { parseDescription } = await import('../src/components/jobs/description');
  const blocks = parseDescription(
    'Intro <b>text</b>.\nRequirements:\n• Go\n•\nRust\n1. First\n2. Second\nTHE TEAM\nWe ship.',
  );
  assert.deepEqual(blocks, [
    { type: 'paragraph', text: 'Intro <b>text</b>.' },
    { type: 'heading', text: 'Requirements' },
    { type: 'list', ordered: false, items: ['Go', 'Rust'] },
    { type: 'list', ordered: true, items: ['First', 'Second'] },
    { type: 'heading', text: 'THE TEAM' },
    { type: 'paragraph', text: 'We ship.' },
  ]);
});

test('row formatting shortens long values without inventing data', async () => {
  const { compactSalary, locationLabel, relativeAge, visibleTags } =
    await import('../src/components/jobs/format');
  assert.equal(compactSalary('USD 121,186.33 – 152,969.12 / year'), 'USD 121.2k–153k /yr');
  assert.equal(compactSalary('USD 14 – 18 / hour'), 'USD 14–18 /hr');
  assert.equal(
    compactSalary('110,000 – 150,000 (currency not provided) (pay period not provided)'),
    '110k–150k',
  );
  assert.equal(compactSalary(''), '');
  assert.equal(locationLabel('A, B, C, D, E'), 'A, B +3 more');
  assert.equal(locationLabel('Canada, USA'), 'Canada, USA');
  assert.equal(relativeAge('not a date', NOW), '');
  assert.equal(relativeAge(new Date(NOW - 3 * 86_400_000).toISOString(), NOW), '3d ago');
  assert.deepEqual(visibleTags(['Remote', 'Go', 'go', 'AWS', 'SQL', 'Rust']), {
    shown: ['Go', 'AWS', 'SQL'],
    hidden: 1,
  });
});

test('unsaving a job forgets its board status, and a full saved list refuses new jobs', () => {
  const [job] = validateSavedJobs([raw]);
  const other = { ...job, id: 'other-job' };
  const saved = toggleSaved([], {}, job);
  assert.deepEqual(saved?.jobs, [job]);
  const removed = toggleSaved([job, other], { [job.id]: 'offer', [other.id]: 'applied' }, job);
  assert.deepEqual(removed?.jobs, [other]);
  assert.deepEqual(removed?.statuses, { [other.id]: 'applied' });
  const full = Array.from({ length: MAX_SAVED_JOBS }, (_, i) => ({ ...job, id: `job-${i}` }));
  assert.equal(toggleSaved(full, {}, other), null);
  assert.equal(toggleSaved(full, {}, full[0])?.jobs.length, MAX_SAVED_JOBS - 1);
});
test('undo puts an unsaved job back in its place with its board status', () => {
  const [job] = validateSavedJobs([raw]);
  const a = { ...job, id: 'a' };
  const b = { ...job, id: 'b' };
  const removed = { job, status: 'interviewing' as const, index: 1 };
  // 'later' stands for a status a newer release added: undo must keep it, not drop it.
  const restored = restoreRemoved([a, b], { b: 'later' }, removed);
  assert.deepEqual(restored?.jobs, [a, job, b]);
  assert.deepEqual(restored?.statuses, { b: 'later', [job.id]: 'interviewing' });
  // A job that was "Saved" has no status entry to restore.
  assert.deepEqual(restoreRemoved([], {}, { ...removed, status: undefined })?.statuses, {});
  // The list shrank meanwhile: it goes at the end.
  assert.deepEqual(restoreRemoved([a], {}, { ...removed, index: 5 })?.jobs, [a, job]);
  // Saved again meanwhile: nothing changes.
  const again = restoreRemoved([job], { [job.id]: 'applied' }, removed);
  assert.deepEqual(again?.statuses, { [job.id]: 'applied' });
  assert.deepEqual(again?.jobs, [job]);
  const full = Array.from({ length: MAX_SAVED_JOBS }, (_, i) => ({ ...job, id: `job-${i}` }));
  assert.equal(restoreRemoved(full, {}, removed), null);
});
