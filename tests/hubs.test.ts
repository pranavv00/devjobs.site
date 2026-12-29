import test from 'node:test';
import assert from 'node:assert/strict';
import { getActiveJobs, type IndexedJob } from '../src/shared/catalog';
import { isIndexableJob, isIndexableJobPage } from '../src/shared/indexability';
import { countryByCode } from '../src/shared/locations';
import { canSyndicate } from '../src/shared/sources';
import { CATEGORIES, SITE_URL, absoluteUrl } from '../src/shared/seo';
import { countryCounts, salaryStats } from '../src/shared/stats';
import { isEngineeringRole } from '../src/shared/vocabulary';
import {
  COMBO_MIN_COMPANIES,
  COMBO_MIN_JOBS,
  COMPANY_INDEX_MIN_JOBS,
  EXIST_MIN_JOBS,
  INDEX_MIN_JOBS,
  NEAR_DUPLICATE_SHARE,
  SALARY_PAGE_MIN_SAMPLE,
  SITEMAP_MAX_URLS,
  TARGETED_MAX_COUNTRIES,
  TITLE_MAX,
} from '../src/shared/hub-config';
import {
  buildHubRegistry,
  companyHref,
  directAnswer,
  firstSegmentNamespace,
  homeBrowseSections,
  hubLinksForJob,
  hubRegistry,
  legacyCategoryTarget,
  pageDescription,
  pageTitle,
  placeNamespace,
  type HubPage,
} from '../src/shared/hubs';
import { feedItems, feedPages, feedXml, findFeedPage } from '../src/shared/hub-feed';
import { sitemapIndexXml, sitemapXml, sitemaps } from '../src/shared/hub-sitemap';
import { GET as markdownRoute } from '../src/app/insights.md/route';
import { llmsTxt } from '../src/shared/hub-llms';

// ------------------------------------------------------------------------------------------
// Synthetic listings: exact control over the thresholds.

let serial = 0;
function job(overrides: Partial<IndexedJob> = {}): IndexedJob {
  const id = (serial++).toString(16).padStart(8, '0');
  return {
    id,
    slug: `job-${id}`,
    title: 'Engineer',
    company: `Company ${id}`,
    companySlug: `company-${id}`,
    url: `https://example.com/${id}`,
    source: 'Jobicy',
    posted_at: new Date(Date.now() - 86_400_000).toISOString(),
    salary: '',
    location: '',
    tags: [],
    excerpt: '',
    experience: '',
    employmentType: 'FULL_TIME',
    archived: false,
    role: 'backend',
    detail: serial,
    ...overrides,
  };
}
const many = (n: number, overrides: (i: number) => Partial<IndexedJob>) =>
  Array.from({ length: n }, (_, i) => job(overrides(i)));

test('single-facet pages: 404 below EXIST_MIN_JOBS, noindex below INDEX_MIN_JOBS', () => {
  const registry = buildHubRegistry([
    ...many(EXIST_MIN_JOBS - 1, () => ({ skills: ['rust'] })),
    ...many(EXIST_MIN_JOBS, () => ({ skills: ['go'] })),
    ...many(INDEX_MIN_JOBS - 1, () => ({ skills: ['ruby'] })),
    ...many(INDEX_MIN_JOBS, () => ({ skills: ['elixir'] })),
  ]);
  assert.equal(registry.pages.get('/remote-jobs/rust'), undefined);
  assert.equal(registry.pages.get('/remote-jobs/go')?.indexable, false);
  assert.equal(registry.pages.get('/remote-jobs/ruby')?.indexable, false);
  assert.equal(registry.pages.get('/remote-jobs/elixir')?.indexable, true);
});

test('country pages count listed jobs; indexability uses targeted listings; worldwide is separate', () => {
  const long = Array.from(
    { length: TARGETED_MAX_COUNTRIES + 1 },
    (_, i) => ['DE', 'FR', 'IT', 'ES', 'PT', 'NL', 'BE', 'AT', 'PL', 'CZ', 'SE', 'DK', 'FI'][i],
  );
  const registry = buildHubRegistry([
    ...many(INDEX_MIN_JOBS - 1, () => ({ countries: ['DE'] })),
    ...many(20, () => ({ countries: long })),
    ...many(5, () => ({ worldwide: true })),
  ]);
  const germany = registry.pages.get('/remote-jobs/in/germany')!;
  assert.equal(germany.count, INDEX_MIN_JOBS - 1 + 20);
  assert.equal(germany.targeted, INDEX_MIN_JOBS - 1);
  assert.equal(germany.indexable, false, 'pan-regional lists do not make a country indexable');
  assert.equal(germany.worldwideJobs!.length, 5);
  assert.equal(registry.pages.get('/remote-jobs/worldwide')!.count, 5);
  const more = buildHubRegistry([
    ...many(INDEX_MIN_JOBS, () => ({ countries: ['DE'] })),
    ...many(5, () => ({ worldwide: true })),
  ]);
  assert.equal(more.pages.get('/remote-jobs/in/germany')!.indexable, true);
  assert.equal(more.pages.get('/remote-jobs/in/germany')!.count, INDEX_MIN_JOBS);
});

test('combination pages need COMBO_MIN_JOBS jobs from COMBO_MIN_COMPANIES companies', () => {
  const base = many(30, (i) => ({ skills: ['python'], countries: i < 10 ? ['FR'] : ['GB'] }));
  const registry = buildHubRegistry([
    ...base,
    // senior python: enough jobs but only 2 companies.
    ...many(COMBO_MIN_JOBS, (i) => ({
      skills: ['python'],
      experience: 'senior',
      companySlug: `two-${i % (COMBO_MIN_COMPANIES - 1)}`,
      countries: ['CA'],
    })),
    // lead python: one job short.
    ...many(COMBO_MIN_JOBS - 1, () => ({
      skills: ['python'],
      experience: 'lead',
      countries: ['CA'],
    })),
    // junior python: exactly at the threshold.
    ...many(COMBO_MIN_JOBS, () => ({
      skills: ['python'],
      experience: 'junior',
      countries: ['CA'],
    })),
  ]);
  assert.equal(registry.pages.get('/remote-jobs/python/senior'), undefined);
  assert.equal(registry.pages.get('/remote-jobs/python/lead'), undefined);
  assert.equal(registry.pages.get('/remote-jobs/python/junior')?.kind, 'combo');
  assert.equal(registry.pages.get('/remote-jobs/python/in/france')?.count, 10);
  for (const page of registry.combos) {
    assert.ok(page.count >= COMBO_MIN_JOBS);
    assert.ok(new Set(page.jobs.map((j) => j.companySlug)).size >= COMBO_MIN_COMPANIES);
  }
});

test('company pages exist from one developer role and are indexable from COMPANY_INDEX_MIN_JOBS', () => {
  const registry = buildHubRegistry([
    job({ companySlug: 'solo', company: 'Solo' }),
    ...many(COMPANY_INDEX_MIN_JOBS - 1, () => ({ companySlug: 'pair', company: 'Pair' })),
    ...many(COMPANY_INDEX_MIN_JOBS, () => ({ companySlug: 'trio', company: 'Trio' })),
    job({ companySlug: 'sales-only', company: 'Sales only', role: 'sales-marketing' }),
  ]);
  assert.equal(registry.companyBySlug.get('solo')?.indexable, false);
  assert.equal(registry.companyBySlug.get('pair')?.indexable, false);
  assert.equal(registry.companyBySlug.get('trio')?.indexable, true);
  assert.equal(registry.companyBySlug.get('sales-only'), undefined, 'no developer roles, no page');
});

test('salary pages need SALARY_PAGE_MIN_SAMPLE postings with annual USD pay', () => {
  const pay = { currency: 'USD', period: 'YEAR', min: 100_000, max: 140_000 };
  const registry = buildHubRegistry([
    ...many(SALARY_PAGE_MIN_SAMPLE - 1, () => ({ skills: ['java'], salaryDetails: pay })),
    ...many(SALARY_PAGE_MIN_SAMPLE, () => ({ skills: ['kotlin'], salaryDetails: pay })),
    ...many(30, () => ({ skills: ['kotlin'] })),
  ]);
  assert.equal(registry.pages.get('/salaries/java'), undefined);
  assert.equal(registry.pages.get('/salaries/kotlin')?.paySample, SALARY_PAGE_MIN_SAMPLE);
});

test('near-duplicate places keep the narrowest one indexable', () => {
  // Every job names the UK only: Europe and EMEA (which contains Europe) list the same jobs.
  const registry = buildHubRegistry(many(20, () => ({ countries: ['GB'] })));
  const uk = registry.pages.get('/remote-jobs/in/united-kingdom')!;
  const europe = registry.pages.get('/remote-jobs/in/europe')!;
  const emea = registry.pages.get('/remote-jobs/in/emea')!;
  assert.equal(uk.indexable, true, 'the narrowest place keeps the listings');
  assert.equal(europe.indexable, false);
  assert.equal(emea.indexable, false);
  assert.match(europe.noindexReason!, /Near-duplicate of \/remote-jobs\/in\/united-kingdom/);
  // Live data: Europe is kept over EMEA.
  assert.equal(hubRegistry().pages.get('/remote-jobs/in/europe')?.indexable, true);
  assert.ok(NEAR_DUPLICATE_SHARE > 0.5 && NEAR_DUPLICATE_SHARE <= 1);
});

test('non-engineering, archived and duplicate listings never feed a page', () => {
  const registry = buildHubRegistry([
    ...many(12, () => ({ skills: ['php'], role: 'sales-marketing' })),
    ...many(12, () => ({ skills: ['php'], archived: true })),
    ...many(12, () => ({ skills: ['php'], duplicateOf: 'other' })),
  ]);
  assert.equal(registry.pages.get('/remote-jobs/php'), undefined);
  assert.equal(registry.pages.size, 0);
});

// ------------------------------------------------------------------------------------------
// The live registry.

const registry = hubRegistry();
const all = [...registry.pages.values()];

// The target is well under 100 ms on a warm developer machine. Shared CI runners are 2-3x slower
// and noisy (a cold first build measured 150-250 ms there), so the test warms up, keeps the best
// of a few builds and fails only on an order-of-magnitude regression, such as a quadratic loop.
const BUILD_BUDGET_MS = 500;
test('the registry builds fast (budget 500 ms on CI, target under 100 ms) and is memoised', () => {
  buildHubRegistry();
  const best = Math.min(...[0, 1, 2].map(() => buildHubRegistry().buildMs));
  assert.ok(best < BUILD_BUDGET_MS, `best of three builds took ${best.toFixed(1)} ms`);
  assert.equal(hubRegistry(), hubRegistry());
});

test('no slug collisions in the /remote-jobs namespaces', () => {
  assert.deepEqual(firstSegmentNamespace().collisions, []);
  assert.deepEqual(placeNamespace().collisions, []);
  for (const page of all)
    assert.equal(new URL(page.path, 'https://x').pathname, page.path, `bad path ${page.path}`);
  assert.equal(new Set(all.map((page) => page.path)).size, all.length);
});

test('every page is built only from indexable engineering listings', () => {
  for (const page of all) {
    for (const item of page.jobs) {
      assert.ok(isIndexableJob(item), `${page.path} holds ${item.slug}`);
      assert.ok(isEngineeringRole(item.role));
    }
    assert.equal(page.count, page.jobs.length);
  }
});

test('thresholds hold on the live data', () => {
  for (const page of registry.landings) {
    assert.ok(page.count >= EXIST_MIN_JOBS, page.path);
    const measure = page.targeted ?? page.count;
    if (page.indexable) assert.ok(measure >= INDEX_MIN_JOBS, page.path);
    else assert.ok(page.noindexReason, page.path);
  }
  for (const page of registry.companies)
    assert.equal(page.indexable, page.count >= COMPANY_INDEX_MIN_JOBS, page.path);
  for (const page of registry.salaries)
    assert.ok(salaryStats(page.jobs, SALARY_PAGE_MIN_SAMPLE).annualUsd, page.path);
});

test('a country page count equals countryCounts(...).listed; worldwide stays separate', () => {
  const eligible = getActiveJobs().filter(isIndexableJob);
  const countries = registry.landings.filter((page) => page.facets[0].kind === 'country');
  assert.ok(countries.length > 10);
  for (const page of countries) {
    const counts = countryCounts(eligible, page.facets[0].key);
    assert.equal(page.count, counts.listed, page.path);
    assert.equal(page.targeted, counts.targeted, page.path);
    assert.equal(page.worldwideJobs!.length, counts.worldwide, page.path);
    assert.ok(page.jobs.every((item) => item.countries?.includes(page.facets[0].key)));
    assert.match(
      directAnswer(page),
      new RegExp(`There (is|are) ${page.count.toLocaleString('en-US')} `),
    );
  }
});

test('sitemaps list exactly the indexable pages, with valid lastmod', () => {
  const maps = sitemaps();
  const urls = maps.flatMap((map) => map.urls);
  const paths = new Set(urls.map((url) => url.path));
  assert.equal(paths.size, urls.length, 'no duplicate URLs');
  for (const map of maps) assert.ok(map.urls.length <= SITEMAP_MAX_URLS, map.name);
  for (const page of all)
    assert.equal(paths.has(page.path), page.indexable, `${page.path} indexable=${page.indexable}`);
  const hubPaths = new Set(all.map((page) => page.path));
  const jobs = new Map(getActiveJobs().map((item) => [`/jobs/${item.slug}`, item]));
  const now = Date.now();
  for (const url of urls) {
    if (url.path.startsWith('/jobs/')) {
      const item = jobs.get(url.path);
      assert.ok(item && isIndexableJobPage(item), `${url.path} is not indexable`);
      assert.equal(url.lastmod, new Date(item.posted_at).toISOString());
    } else if (hubPaths.has(url.path)) {
      const page = registry.pages.get(url.path)!;
      assert.ok(page.indexable);
      assert.equal(url.lastmod, page.lastmod);
    }
    if (url.lastmod) {
      assert.match(url.lastmod, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      assert.ok(Date.parse(url.lastmod) <= now + 60_000, `${url.path} lastmod in the future`);
    }
  }
  // Every indexable job page is listed.
  assert.equal(
    urls.filter((url) => url.path.startsWith('/jobs/')).length,
    getActiveJobs().filter(isIndexableJobPage).length,
  );
  // lastmod is the newest listing on the page.
  for (const page of registry.landings.slice(0, 20)) {
    const newest = Math.max(
      ...[...page.jobs, ...(page.worldwideJobs ?? [])].map((item) => Date.parse(item.posted_at)),
    );
    assert.equal(page.lastmod, new Date(newest).toISOString());
  }
  const index = sitemapIndexXml();
  assert.match(index, /^<\?xml[^>]*>\n<sitemapindex /);
  assert.equal(index.match(/<sitemap>/g)!.length, maps.length);
  for (const map of maps) {
    const xml = sitemapXml(map);
    assert.doesNotMatch(xml, /<priority>|<changefreq>|<sitemapindex/);
  }
});

test('job pages from sources that forbid republishing stay out of the index but stay on landing pages', () => {
  const restricted = getActiveJobs().filter((item) => isIndexableJob(item) && !canSyndicate(item));
  assert.ok(restricted.length > 0, 'the live data has Himalayas listings to test with');
  const jobPaths = new Set(
    sitemaps()
      .flatMap((map) => map.urls)
      .map((url) => url.path)
      .filter((path) => path.startsWith('/jobs/')),
  );
  for (const item of restricted) {
    assert.equal(isIndexableJobPage(item), false, item.slug);
    assert.ok(!jobPaths.has(`/jobs/${item.slug}`), `${item.slug} is in the job sitemap`);
  }
  // Landing pages still count and link them: they show only title, company and facts.
  const linked = new Set(all.flatMap((page) => page.jobs.map((item) => item.slug)));
  assert.ok(restricted.some((item) => linked.has(item.slug)));
  // The rule changes nothing else: a syndicatable listing keeps isIndexableJob's answer.
  for (const item of getActiveJobs().filter(canSyndicate))
    assert.equal(isIndexableJobPage(item), isIndexableJob(item), item.slug);
  // The source and the stored allowSyndication flag (data.ts derives it from the source) both count.
  assert.equal(
    isIndexableJobPage({ ...restricted[0], source: 'Jobicy', allowSyndication: true }),
    true,
  );
  assert.equal(
    isIndexableJobPage({ ...restricted[0], source: 'Jobicy', allowSyndication: false }),
    false,
  );
});

test('legacy /q categories redirect to pages that exist', () => {
  for (const category of CATEGORIES) {
    const target = legacyCategoryTarget(category.query);
    assert.notEqual(target, '/remote-jobs', `${category.slug} fell back to the index`);
    assert.ok(registry.pages.has(target), `${category.slug} → ${target}`);
  }
  assert.equal(legacyCategoryTarget('React'), '/remote-jobs/react');
  assert.equal(legacyCategoryTarget('Node.js'), '/remote-jobs/nodejs');
  assert.equal(legacyCategoryTarget('no such thing'), '/remote-jobs');
});

test('every page has a unique title and description of sensible length', () => {
  const titles = new Map<string, string>();
  const descriptions = new Map<string, string>();
  for (const page of all) {
    const title = pageTitle(page);
    const description = pageDescription(page);
    assert.ok(
      !titles.has(title),
      `duplicate title "${title}": ${page.path} and ${titles.get(title)}`,
    );
    assert.ok(
      !descriptions.has(description),
      `duplicate description: ${page.path} and ${descriptions.get(description)}`,
    );
    titles.set(title, page.path);
    descriptions.set(description, page.path);
    assert.ok(
      description.length >= 50 && description.length <= 200,
      `${page.path}: ${description}`,
    );
    if (page.kind !== 'company')
      assert.ok(title.length <= TITLE_MAX + 15, `${page.path}: ${title}`);
  }
  const react = registry.pages.get('/remote-jobs/react');
  if (react) assert.match(pageTitle(react), /^Remote React Jobs: [\d,]+ open/);
});

test('feeds exist only for indexable single-facet pages and exclude non-syndicatable sources', async () => {
  const pages = feedPages();
  assert.ok(pages.length > 0);
  for (const page of pages) {
    assert.equal(page.kind, 'landing');
    assert.ok(page.indexable);
    assert.equal(findFeedPage(`/feeds${page.path}.xml`), page);
    for (const item of feedItems(page)) assert.ok(canSyndicate(item));
  }
  // A page whose listings include Himalayas jobs: the feed must leave them out.
  const mixed = pages.find((page) => page.jobs.some((item) => !canSyndicate(item)))!;
  assert.ok(mixed);
  const xml = await feedXml(mixed);
  for (const item of mixed.jobs.filter((entry) => !canSyndicate(entry)))
    assert.ok(!xml.includes(`/jobs/${item.slug}<`), `${item.slug} leaked into the feed`);
  assert.ok(xml.includes(`/feeds${mixed.path}.xml`), 'self link points at the page feed');
  assert.ok(
    xml.includes(`<link>${absoluteUrl(mixed.path)}</link>`),
    'channel link points at the landing page',
  );
  assert.ok(!xml.includes(`<link>${SITE_URL}/</link>`), 'channel link is not the homepage');
  assert.equal(findFeedPage('/feeds/remote-jobs/not-a-page.xml'), undefined);
});

test('integration exports only link to pages that exist', () => {
  const live = getActiveJobs();
  for (const item of live.slice(0, 300)) {
    for (const link of hubLinksForJob(item)) assert.ok(registry.pages.has(link.href), link.href);
    const href = companyHref(item);
    if (href) assert.ok(registry.pages.has(href));
    if (isIndexableJob(item)) assert.ok(href, `${item.slug} has no company page`);
  }
  const sections = homeBrowseSections();
  assert.ok(sections.length >= 4);
  for (const section of sections)
    for (const link of section.links)
      assert.ok(registry.pages.get(link.href)?.indexable, link.href);
});

test('llms.txt is short, dated and computed', () => {
  const text = llmsTxt();
  const lines = text.trim().split('\n').length;
  assert.ok(lines >= 25 && lines <= 45, `${lines} lines`);
  assert.ok(text.includes(registry.snapshotAt));
  assert.ok(text.includes('/api/openapi.json'));
  assert.ok(text.includes(registry.jobs.length.toLocaleString('en-US')));
});

test('Markdown shares the dated llms facts and points citations to the HTML market page', async () => {
  const response = markdownRoute();
  assert.equal(response.headers.get('Content-Type'), 'text/markdown; charset=utf-8');
  assert.equal(response.headers.get('Link'), `<${SITE_URL}/insights>; rel="canonical"`);
  const text = await response.text();
  const directory = llmsTxt();
  assert.ok(directory.includes(absoluteUrl('/insights.md')));
  assert.ok(text.includes(registry.snapshotAt));
  assert.ok(text.includes(absoluteUrl('/insights#method')));
  const facts = directory
    .split('## Main pages')[0]
    .split('\n')
    .filter((line) => line.startsWith('- '));
  assert.equal(facts.length, 4);
  for (const fact of facts) assert.ok(text.includes(fact), fact);
  assert.doesNotMatch(text, /NaN|undefined/);
});

test('copy never states a pay figure below the minimum sample', () => {
  const small = all.filter(
    (page: HubPage) => page.kind === 'landing' && !salaryStats(page.jobs, 10).annualUsd,
  );
  for (const page of small) assert.doesNotMatch(directAnswer(page), /median/, page.path);
  const sample = registry.landings.find((page) => page.facets[0].kind === 'country');
  assert.ok(countryByCode(sample!.facets[0].key));
});

test('insights age buckets are labelled with the ages they count', async () => {
  const { freshnessRows } = await import('../src/shared/hub-insights');
  const { hubRegistry } = await import('../src/shared/hub-registry');
  const job = hubRegistry().jobs[0];
  // Place that listing 7.5 days in the past: it must land in the row whose label covers 7.5 days.
  const now = Date.parse(job.posted_at) + 7.5 * 86_400_000;
  const rows = freshnessRows(now);
  assert.deepEqual(
    rows.map((row) => row.label),
    ['Within 24 hours', '1 day to 1 week', '1 to 2 weeks', '2 weeks to 30 days'],
  );
  assert.ok(rows[2].count >= 1, 'a 7.5-day-old listing counts as 1 to 2 weeks old');
});
