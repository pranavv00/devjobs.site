/**
 * The SEO audit gate (scripts/seo/audit*.ts). Every checker runs against a small valid fixture
 * and a broken one that proves the check fails; then the whole gate runs end to end against a
 * fixture HTTP server, once healthy (exit 0) and once with real breakage (exit 1).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  checkFeed,
  checkJobPostings,
  checkOpenApi,
  checkPageBasics,
  checkRobotsTxt,
  checkSitemapDuplicates,
  checkSitemapFile,
  checkSitemapPage,
  checkUniqueness,
  llmsTxtLinks,
  sampleJobUrls,
  taxonomyCoverage,
  xmlWellFormedError,
  type Finding,
} from '../scripts/seo/audit-checks';
import { isNoindex, parsePage } from '../scripts/seo/audit-html';
import { groupFor, isAllowed, parseRobots } from '../scripts/seo/audit-robots';
import { main, runAudit, type AuditCatalog, type AuditOptions } from '../scripts/seo/audit-run';
import { renderMarkdown, renderText } from '../scripts/seo/audit-report';

const SITE = 'https://www.devjobs.site';
const NOW = Date.parse('2026-12-10T12:00:00Z');
const OK = { status: 200, xRobotsTag: null, contentType: 'text/html' };

const errors = (findings: Finding[], check?: string) =>
  findings.filter((f) => f.level === 'error' && (!check || f.check === check));
const warnings = (findings: Finding[], check?: string) =>
  findings.filter((f) => f.level === 'warning' && (!check || f.check === check));

interface PageSpec {
  path: string;
  title?: string;
  description?: string;
  canonical?: string | null;
  robots?: string;
  h1s?: number;
  lang?: string | null;
  jsonLd?: string[];
  links?: string[];
  extraHead?: string;
  body?: string;
}

function page(spec: PageSpec): string {
  const url = `${SITE}${spec.path}`;
  const title = spec.title ?? `Page ${spec.path} for remote developer jobs | DevJobs`;
  const description =
    spec.description ??
    `A description of ${spec.path} that is long enough to be a useful search snippet.`;
  const canonical = spec.canonical === undefined ? url : spec.canonical;
  return `<!DOCTYPE html><html${spec.lang === null ? '' : ` lang="${spec.lang ?? 'en'}"`}><head><meta charSet="utf-8"/><title>${title}</title><meta name="description" content="${description}"/><meta name="robots" content="${spec.robots ?? 'index, follow, max-snippet:-1, max-image-preview:large'}"/>${canonical ? `<link rel="canonical" href="${canonical}"/>` : ''}<link rel="alternate" type="application/rss+xml" href="${SITE}/feed.xml"/><meta property="og:title" content="${title}"/><meta property="og:description" content="${description}"/><meta property="og:url" content="${canonical ?? url}"/><meta property="og:type" content="website"/><meta property="og:image" content="${SITE}/og-image.png"/>${(spec.jsonLd ?? []).map((json) => `<script type="application/ld+json">${json}</script>`).join('')}${spec.extraHead ?? ''}</head><body><a href="#main">Skip</a><main id="main">${'<h1>Heading</h1>'.repeat(spec.h1s ?? 1)}${(spec.links ?? []).map((href) => `<a href="${href}">link</a>`).join('')}${spec.body ?? ''}</main></body></html>`;
}

const posting = (fields: Record<string, unknown> = {}) =>
  JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: 'Go engineer',
    description: '<p>Build things.</p>',
    datePosted: '2026-12-09T10:00:00Z',
    url: `${SITE}/jobs/go-engineer-acme-1`,
    identifier: { '@type': 'PropertyValue', name: 'Jobicy', value: '1' },
    directApply: false,
    hiringOrganization: { '@type': 'Organization', name: 'Acme' },
    jobLocationType: 'TELECOMMUTE',
    applicantLocationRequirements: [{ '@type': 'Country', name: 'United States' }],
    ...fields,
  });

// --- HTML facts -------------------------------------------------------------------------------

test('page facts: title, description, canonical, robots, headings, ids, links, JSON-LD', () => {
  const facts = parsePage(
    page({
      path: '/a',
      jsonLd: ['{"@type":"Thing"}', '{bad json'],
      body: '<p id="x"></p><p id="x"></p><a href="https://e.com" target="_blank">e</a><a target="_blank" rel="noopener noreferrer" href="https://f.com">f</a>',
    }),
  );
  assert.equal(facts.lang, 'en');
  assert.equal(facts.title, 'Page /a for remote developer jobs | DevJobs');
  assert.deepEqual(facts.canonical, [`${SITE}/a`]);
  assert.equal(facts.h1Count, 1);
  assert.equal(facts.mainCount, 1);
  assert.deepEqual(facts.duplicateIds, ['x']);
  assert.equal(facts.unsafeBlankLinks, 1);
  assert.equal(facts.jsonLd.length, 2);
  assert.equal(facts.jsonLd[0].ok, true);
  assert.equal(facts.jsonLd[1].ok, false);
  assert.ok(facts.metadataInHead);
  assert.equal(isNoindex(facts, null), false);
  assert.equal(isNoindex(parsePage(page({ path: '/a', robots: 'noindex, follow' })), null), true);
  assert.equal(isNoindex(facts, 'googlebot: noindex'), true);
});

// --- Sitemap pages ----------------------------------------------------------------------------

test('sitemap page check passes a healthy page', () => {
  assert.deepEqual(errors(checkSitemapPage(`${SITE}/a`, parsePage(page({ path: '/a' })), OK)), []);
});

test('sitemap page check fails each broken signal', () => {
  const url = `${SITE}/a`;
  const cases: [PageSpec, string][] = [
    [{ path: '/a', canonical: `${SITE}/b` }, 'page.canonical'],
    [{ path: '/a', canonical: null }, 'page.canonical'],
    [{ path: '/a', canonical: 'https://devjobs.site/a' }, 'page.canonical'],
    [{ path: '/a', robots: 'noindex' }, 'page.noindex'],
    [{ path: '/a', title: '' }, 'page.title'],
    [{ path: '/a', description: '' }, 'page.description'],
    [{ path: '/a', h1s: 0 }, 'page.h1'],
    [{ path: '/a', h1s: 2 }, 'page.h1'],
    [{ path: '/a', lang: null }, 'page.lang'],
    [{ path: '/a', jsonLd: ['{"@type": '] }, 'page.jsonld'],
    [{ path: '/a', body: '<a href="https://x.com" target="_blank">x</a>' }, 'page.noopener'],
    [{ path: '/a', body: '<i id="d"></i><b id="d"></b>' }, 'page.ids'],
  ];
  for (const [spec, check] of cases)
    assert.equal(
      errors(checkSitemapPage(url, parsePage(page(spec)), OK), check).length,
      1,
      `${check}: ${JSON.stringify(spec)}`,
    );
  assert.equal(
    errors(checkSitemapPage(url, null, { ...OK, status: 404 }), 'page.status').length,
    1,
  );
  assert.equal(
    errors(checkSitemapPage(url, null, { ...OK, status: 308 }), 'page.status').length,
    1,
  );
  assert.equal(
    errors(
      checkSitemapPage(url, parsePage(page({ path: '/a' })), { ...OK, xRobotsTag: 'noindex' }),
      'page.noindex',
    ).length,
    1,
  );
  const noOg = parsePage(page({ path: '/a' }).replace(/<meta property="og:image"[^>]*>/, ''));
  assert.equal(errors(checkPageBasics(url, noOg), 'page.og').length, 1);
});

test('length is a warning, not an error', () => {
  const findings = checkSitemapPage(
    `${SITE}/a`,
    parsePage(page({ path: '/a', title: 'Short', description: 'Too short.' })),
    OK,
  );
  assert.deepEqual(errors(findings), []);
  assert.equal(warnings(findings, 'page.title-length').length, 1);
  assert.equal(warnings(findings, 'page.description-length').length, 1);
});

test('duplicate titles and descriptions: errors between pages, warnings between job listings', () => {
  const pages = [
    { url: `${SITE}/a`, title: 'Same', description: 'One', job: false },
    { url: `${SITE}/b`, title: 'Same', description: 'Two', job: false },
    { url: `${SITE}/jobs/x-1`, title: 'Job', description: 'D', job: true },
    { url: `${SITE}/jobs/x-2`, title: 'Job', description: 'D', job: true },
  ];
  const findings = checkUniqueness(pages);
  assert.equal(errors(findings, 'page.duplicate-title').length, 1);
  assert.equal(warnings(findings, 'page.duplicate-title').length, 1);
  assert.equal(warnings(findings, 'page.duplicate-description').length, 1);
  assert.deepEqual(checkUniqueness(pages.slice(1, 3)), []);
});

// --- JobPosting -------------------------------------------------------------------------------

const jobCtx = {
  url: `${SITE}/jobs/go-engineer-acme-1`,
  now: NOW,
  noindex: false,
  source: 'Jobicy',
  canSyndicate: (source: string) => !['remotive', 'himalayas'].includes(source.toLowerCase()),
};
const jobFacts = (json: string) =>
  parsePage(page({ path: '/jobs/go-engineer-acme-1', jsonLd: [json] }));

test('a valid JobPosting passes', () => {
  assert.deepEqual(checkJobPostings(jobFacts(posting()), jobCtx), []);
  assert.deepEqual(
    checkJobPostings(
      jobFacts(
        posting({
          baseSalary: {
            '@type': 'MonetaryAmount',
            currency: 'USD',
            value: { '@type': 'QuantitativeValue', unitText: 'YEAR', minValue: 1, maxValue: 2 },
          },
          validThrough: '2026-12-31T00:00:00Z',
        }),
      ),
      jobCtx,
    ),
    [],
  );
});

test('each JobPosting violation is caught', () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ title: undefined }, 'jobposting.required'],
    [{ hiringOrganization: { '@type': 'Organization' } }, 'jobposting.required'],
    [{ datePosted: undefined }, 'jobposting.required'],
    [{ datePosted: '2027-01-01T00:00:00Z' }, 'jobposting.datePosted'],
    [{ datePosted: 'yesterday' }, 'jobposting.datePosted'],
    [{ validThrough: '2026-12-01T00:00:00Z' }, 'jobposting.validThrough'],
    [{ directApply: 'false' }, 'jobposting.directApply'],
    [{ applicantLocationRequirements: undefined }, 'jobposting.location'],
    [{ applicantLocationRequirements: [{ '@type': 'Country' }] }, 'jobposting.location'],
    [
      { jobLocationType: undefined, applicantLocationRequirements: undefined },
      'jobposting.required',
    ],
    [
      { baseSalary: { currency: 'USD', value: { unitText: 'FORTNIGHT', value: 5 } } },
      'jobposting.baseSalary',
    ],
    [{ baseSalary: { value: { unitText: 'YEAR', value: 5 } } }, 'jobposting.baseSalary'],
  ];
  for (const [fields, check] of cases)
    assert.equal(
      errors(checkJobPostings(jobFacts(posting(fields)), jobCtx), check).length,
      1,
      `${check}: ${JSON.stringify(fields)}`,
    );
  assert.equal(
    errors(
      checkJobPostings(jobFacts(posting()), { ...jobCtx, source: 'Himalayas' }),
      'jobposting.syndication',
    ).length,
    1,
  );
  assert.equal(
    errors(
      checkJobPostings(jobFacts(posting({ identifier: { name: 'Remotive', value: '1' } })), {
        ...jobCtx,
        source: undefined,
      }),
      'jobposting.syndication',
    ).length,
    1,
  );
  assert.equal(
    errors(
      checkJobPostings(jobFacts(posting()), { ...jobCtx, noindex: true }),
      'jobposting.noindex',
    ).length,
    1,
  );
  assert.equal(
    warnings(
      checkJobPostings(jobFacts(posting({ directApply: undefined })), jobCtx),
      'jobposting.directApply',
    ).length,
    1,
  );
});

// --- Sitemaps ---------------------------------------------------------------------------------

const urlset = (entries: { loc: string; lastmod?: string }[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries
    .map(
      (e) => `<url><loc>${e.loc}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ''}</url>`,
    )
    .join('')}</urlset>`;
const sitemapIndex = (locs: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locs
    .map((loc) => `<sitemap><loc>${loc}</loc></sitemap>`)
    .join('')}</sitemapindex>`;

test('sitemap hygiene passes a clean urlset and index', () => {
  const clean = checkSitemapFile(
    `${SITE}/sitemap.xml`,
    urlset([{ loc: `${SITE}/` }, { loc: `${SITE}/jobs/a-1`, lastmod: '2026-12-09T00:00:00.000Z' }]),
    { now: NOW },
  );
  assert.deepEqual(clean.findings, []);
  assert.equal(clean.kind, 'urlset');
  const index = checkSitemapFile(
    `${SITE}/sitemap.xml`,
    sitemapIndex([`${SITE}/sitemaps/jobs.xml`]),
    { now: NOW },
  );
  assert.deepEqual(index.findings, []);
  assert.equal(index.kind, 'index');
});

test('sitemap hygiene catches host, lastmod, nesting, size, duplicates and malformed XML', () => {
  const check = (xml: string, child = false) =>
    checkSitemapFile(`${SITE}/s.xml`, xml, { now: NOW, child }).findings;
  assert.equal(
    errors(check(urlset([{ loc: 'https://devjobs.site/a' }])), 'sitemap.host').length,
    1,
  );
  assert.equal(
    errors(check(urlset([{ loc: `${SITE}/a`, lastmod: 'last week' }])), 'sitemap.lastmod').length,
    1,
  );
  assert.equal(
    errors(check(urlset([{ loc: `${SITE}/a`, lastmod: '2027-06-01' }])), 'sitemap.lastmod').length,
    1,
  );
  assert.equal(errors(check(sitemapIndex([`${SITE}/s2.xml`]), true), 'sitemap.nesting').length, 1);
  assert.equal(errors(check('<html></html>'), 'sitemap.parse').length, 1);
  assert.equal(errors(check(urlset([{ loc: `${SITE}/a&b` }])), 'sitemap.xml').length, 1);
  assert.equal(errors(check(urlset([])), 'sitemap.empty').length, 1);
  const big = urlset(Array.from({ length: 50_001 }, (_, i) => ({ loc: `${SITE}/p${i}` })));
  assert.equal(errors(check(big), 'sitemap.size').length, 1);
  const a = { url: 'a', entries: [{ loc: `${SITE}/x`, lastmod: null }] };
  assert.equal(
    errors(checkSitemapDuplicates([a, { ...a, url: 'b' }]), 'sitemap.duplicates').length,
    1,
  );
  assert.deepEqual(checkSitemapDuplicates([a]), []);
});

test('job sample: newest first, then a stable hash selection; --full takes all', () => {
  const entries = Array.from({ length: 10 }, (_, i) => ({
    loc: `${SITE}/jobs/j-${i}`,
    lastmod: `2026-12-0${i % 9}T00:00:00Z`,
  }));
  const hash = (value: string) => [...value].reverse().join('');
  const sample = sampleJobUrls(entries, { newest: 2, hashed: 3 }, hash);
  assert.equal(sample.length, 5);
  assert.deepEqual(sample.slice(0, 2), [`${SITE}/jobs/j-8`, `${SITE}/jobs/j-7`]);
  assert.deepEqual(sampleJobUrls(entries, { newest: 2, hashed: 3 }, hash), sample, 'deterministic');
  assert.equal(sampleJobUrls(entries, { newest: 2, hashed: 3, full: true }, hash).length, 10);
});

// --- robots.txt -------------------------------------------------------------------------------

test('robots parser follows Google’s group and longest-match rules', () => {
  const robots = parseRobots(
    'User-agent: *\nDisallow: /private\nAllow: /private/ok$\nDisallow: /*.json$\n\nUser-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\n',
  );
  assert.equal(robots.groups.length, 2);
  assert.deepEqual(groupFor(robots, 'GPTBot')?.agents, ['gptbot', 'ccbot']);
  assert.ok(isAllowed(robots, 'Googlebot', '/public'));
  assert.ok(!isAllowed(robots, 'Googlebot', '/private/x'));
  assert.ok(isAllowed(robots, 'Googlebot', '/private/ok'));
  assert.ok(!isAllowed(robots, 'Googlebot', '/private/ok/more'));
  assert.ok(!isAllowed(robots, 'Googlebot', '/data.json'));
  assert.ok(!isAllowed(robots, 'GPTBot', '/public'), 'named group replaces *');
});

test('robots check: names the sitemap, never blocks sitemap URLs, parses', () => {
  const good = `User-agent: *\nAllow: /\nDisallow: /jobs?\n\nSitemap: ${SITE}/sitemap.xml\n`;
  const options = {
    sitemapUrl: `${SITE}/sitemap.xml`,
    sitemapUrls: [`${SITE}/`, `${SITE}/jobs/a-1`],
  };
  assert.deepEqual(checkRobotsTxt(good, options), []);
  const blocked = checkRobotsTxt(
    `${good}\nUser-agent: OAI-SearchBot\nDisallow: /jobs/\nDisallow: /insights.md`,
    options,
  );
  assert.equal(errors(blocked, 'robots.blocks-sitemap').length, 1);
  assert.match(
    errors(blocked, 'robots.blocks-discovery')[0].message,
    /OAI-SearchBot.*insights\.md/,
  );

  assert.equal(
    errors(checkRobotsTxt(good.replace(/Sitemap.*/, ''), options), 'robots.sitemap').length,
    1,
  );
  assert.equal(
    errors(
      checkRobotsTxt(good.replace('Disallow: /jobs?', 'Disallow: /jobs'), {
        ...options,
        agents: ['Googlebot', 'Bingbot', '*'],
      }),
      'robots.blocks-sitemap',
    ).length,
    3,
  );
  assert.equal(
    errors(checkRobotsTxt(`${good}\nthis is not a rule`, options), 'robots.syntax').length,
    1,
  );
  assert.equal(errors(checkRobotsTxt(`Disallow: /x\n${good}`, options), 'robots.syntax').length, 1);
  assert.equal(
    errors(
      checkRobotsTxt(`User-agent: GPTBot\nAllow: /\nSitemap: ${SITE}/sitemap.xml`, options),
      'robots.groups',
    ).length,
    1,
  );
});

// --- Feeds, llms.txt, OpenAPI, XML ------------------------------------------------------------

const rss = (links: string[], extra = '') =>
  `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>T</title><link>${SITE}/</link><description>D</description>${links
    .map(
      (link) =>
        `<item><title>Job &amp; co</title><link>${link}</link><guid isPermaLink="true">${link}</guid>${extra}</item>`,
    )
    .join('')}</channel></rss>`;

test('XML well-formedness', () => {
  assert.equal(xmlWellFormedError(rss([`${SITE}/jobs/a-1`])), null);
  assert.equal(xmlWellFormedError('<a><b></a>'), '</a> closes <b>');
  assert.equal(xmlWellFormedError('<a>Tom & Jerry</a>'), 'unescaped "&" at offset 7');
  assert.equal(xmlWellFormedError('<a></a><b></b>'), 'more than one root element');
  assert.equal(xmlWellFormedError('<a x="1" x="2"></a>'), 'duplicate attribute on <a>');
  assert.equal(xmlWellFormedError('<a>'), '<a> is never closed');
  assert.equal(xmlWellFormedError('<a><![CDATA[ x < y & z ]]></a>'), null);
});

test('feed check: well-formed, has items, canonical links, no restricted sources', () => {
  const sourceOf = (link: string) => (link.includes('himalayas') ? 'Himalayas' : 'Jobicy');
  const canSyndicate = (source: string) => source !== 'Himalayas';
  const url = `${SITE}/feed.xml`;
  const good = checkFeed(url, rss([`${SITE}/jobs/a-1`]), { sourceOf, canSyndicate, maxItems: 100 });
  assert.deepEqual(good.findings, []);
  assert.equal(good.items[0].title, 'Job & co');
  assert.equal(
    errors(
      checkFeed(url, rss([`${SITE}/jobs/himalayas-1`]), { sourceOf, canSyndicate }).findings,
      'feed.syndication',
    ).length,
    1,
  );
  assert.equal(errors(checkFeed(url, rss([]), {}).findings, 'feed.items').length, 1);
  assert.equal(
    errors(checkFeed(url, rss(['https://other.example/x']), {}).findings, 'feed.links').length,
    1,
  );
  assert.equal(
    errors(
      checkFeed(url, rss([`${SITE}/a`], '<pubDate>Invalid Date</pubDate>'), {}).findings,
      'feed.dates',
    ).length,
    1,
  );
  assert.equal(
    errors(checkFeed(url, rss([`${SITE}/a`]).replace('&amp;', '&'), {}).findings, 'feed.xml')
      .length,
    1,
  );
});

test('llms.txt links and OpenAPI document', () => {
  assert.deepEqual(
    llmsTxtLinks(
      `# DevJobs\n- [Jobs](/jobs): all jobs\n- [API](${SITE}/api/openapi.json "spec")\nSee ${SITE}/about.`,
      SITE,
    ),
    [`${SITE}/jobs`, `${SITE}/api/openapi.json`, `${SITE}/about`],
  );
  const url = `${SITE}/api/openapi.json`;
  assert.deepEqual(
    checkOpenApi(url, JSON.stringify({ openapi: '3.1.0', info: {}, paths: { '/api/jobs': {} } })),
    [],
  );
  assert.equal(errors(checkOpenApi(url, '{nope'), 'openapi.parse').length, 1);
  assert.equal(
    errors(
      checkOpenApi(url, JSON.stringify({ openapi: '3.0.3', info: {}, paths: { '/api/jobs': {} } })),
      'openapi.version',
    ).length,
    1,
  );
  assert.equal(
    errors(
      checkOpenApi(url, JSON.stringify({ openapi: '3.1.0', info: {}, paths: {} })),
      'openapi.paths',
    ).length,
    1,
  );
});

test('taxonomy coverage counts unmapped tags and jobs without role or skill', () => {
  const result = taxonomyCoverage(
    [
      { role: 'backend', skills: ['go'], tags: ['Go', 'Fintech'] },
      { tags: ['Fintech', 'Kubernetes'] },
      { role: 'frontend', tags: ['fintech'] },
    ],
    { skillLabels: new Set(['go']), isMapped: (tag) => tag === 'Kubernetes' },
  );
  assert.equal(result.total, 3);
  assert.equal(result.noRole, 1);
  assert.equal(result.noSkill, 2);
  assert.deepEqual(result.unmapped, [{ tag: 'Fintech', jobs: 3 }]);
});

// --- End to end against a fixture server -----------------------------------------------------

type Route = { status?: number; type?: string; body: string; headers?: Record<string, string> };

function fixtureSite(): Map<string, Route> {
  const html = (body: string): Route => ({ type: 'text/html; charset=utf-8', body });
  const jobLinks = [
    '/jobs/go-engineer-acme-1',
    '/jobs/sales-lead-acme-2',
    '/jobs/go-engineer-acme-3',
  ];
  const routes = new Map<string, Route>([
    [
      '/',
      html(
        page({
          path: '/',
          title: 'DevJobs: Remote developer jobs, with the facts up front',
          links: ['/jobs', '/about', '/jobs?q=go', ...jobLinks.slice(0, 2), '/saved'],
        }),
      ),
    ],
    [
      '/jobs',
      html(
        page({
          path: '/jobs',
          title: 'Remote developer jobs | DevJobs',
          links: ['/', ...jobLinks.slice(0, 1)],
        }),
      ),
    ],
    [
      '/jobs?q=engineer&salary=1',
      html(page({ path: '/jobs', canonical: `${SITE}/jobs`, robots: 'noindex, follow' })),
    ],
    [
      '/about',
      html(
        page({
          path: '/about',
          title: 'About DevJobs and how listings work | DevJobs',
          links: ['/'],
        }),
      ),
    ],
    [
      '/saved',
      html(page({ path: '/saved', title: 'Saved jobs | DevJobs', robots: 'noindex, follow' })),
    ],
    [
      '/jobs/go-engineer-acme-1',
      html(
        page({
          path: '/jobs/go-engineer-acme-1',
          title: 'Go engineer at Acme · Remote (United States)',
          jsonLd: [posting()],
        }),
      ),
    ],
    [
      '/jobs/sales-lead-acme-2',
      html(
        page({
          path: '/jobs/sales-lead-acme-2',
          title: 'Sales lead at Acme · Remote',
          robots: 'noindex, follow',
        }),
      ),
    ],
    [
      '/jobs/go-engineer-acme-3',
      html(
        page({
          path: '/jobs/go-engineer-acme-3',
          title: 'Go engineer at Acme (dup)',
          canonical: `${SITE}/jobs/go-engineer-acme-1`,
        }),
      ),
    ],
    [
      '/sitemap.xml',
      {
        type: 'application/xml',
        body: urlset([
          { loc: `${SITE}/` },
          { loc: `${SITE}/jobs` },
          { loc: `${SITE}/about` },
          { loc: `${SITE}/jobs/go-engineer-acme-1`, lastmod: '2026-12-09T10:00:00.000Z' },
        ]),
      },
    ],
    [
      '/robots.txt',
      {
        type: 'text/plain',
        body: `User-agent: *\nAllow: /\nDisallow: /jobs?\nDisallow: /api/\nAllow: /api/openapi.json$\n\nSitemap: ${SITE}/sitemap.xml\n`,
      },
    ],
    ['/feed.xml', { type: 'application/rss+xml', body: rss([`${SITE}/jobs/go-engineer-acme-1`]) }],
    ['/og-image.png', { type: 'image/png', body: 'png' }],
    [
      '/api/openapi.json',
      {
        type: 'application/json',
        body: JSON.stringify({ openapi: '3.1.0', info: {}, paths: { '/api/jobs': {} } }),
        headers: { 'X-Robots-Tag': 'noindex' },
      },
    ],
    [
      '/api/jobs?limit=100',
      {
        type: 'application/json',
        body: JSON.stringify({ jobs: [{ source: 'Jobicy' }], total: 1 }),
        headers: { 'X-Robots-Tag': 'noindex' },
      },
    ],
    [
      '/matches/jobs.json',
      { type: 'application/json', body: '{}', headers: { 'X-Robots-Tag': 'noindex' } },
    ],
    [
      '/saved/open-jobs.json',
      { type: 'application/json', body: '{}', headers: { 'X-Robots-Tag': 'noindex' } },
    ],
  ]);
  return routes;
}

const fixtureCatalog: AuditCatalog = {
  listing: (slug) =>
    ({
      'go-engineer-acme-1': { source: 'Jobicy', indexable: true },
      'sales-lead-acme-2': {
        source: 'Jobicy',
        indexable: false,
        reason: 'role "sales-marketing" is not an engineering role',
      },
      'go-engineer-acme-3': {
        source: 'Arbeitnow',
        indexable: false,
        reason: 'duplicate of go-engineer-acme-1',
      },
    })[slug],
  examples: { duplicate: 'go-engineer-acme-3', nonEngineering: 'sales-lead-acme-2' },
  canSyndicate: (source) => !['remotive', 'himalayas'].includes(source.toLowerCase()),
};

async function serve(routes: Map<string, Route>): Promise<{ server: Server; base: string }> {
  const server = createServer((request, response) => {
    const route = routes.get(request.url ?? '/');
    if (!route) {
      response
        .writeHead(404, { 'Content-Type': 'text/html' })
        .end('<html lang="en"><title>Not found</title></html>');
      return;
    }
    response.writeHead(route.status ?? 200, {
      'Content-Type': route.type ?? 'text/html',
      ...route.headers,
    });
    response.end(route.body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  return { server, base: `http://127.0.0.1:${address.port}/` };
}

const auditOptions = (base: string): AuditOptions => ({
  baseUrl: base,
  full: false,
  strict: false,
  newest: 150,
  hashed: 150,
  crawlDepth: 3,
  crawlLimit: 1000,
  concurrency: 4,
  reportPath: 'unused',
  summaryPath: null,
  now: NOW,
  log: () => {},
});

test('declared noindex pages remain reachable and must retain the directive', async () => {
  const routes = fixtureSite();
  const { server, base } = await serve(routes);
  try {
    const catalog = {
      ...fixtureCatalog,
      expectedNoindex: new Set(['/saved', '/jobs/sales-lead-acme-2']),
    };
    const options = { ...auditOptions(base), strict: true };
    const report = await runAudit(options, catalog);
    assert.equal(report.exitCode, 0, renderText(report));
    assert.ok(report.findings.some((f) => f.check === 'links.expected-noindex'));
    routes.set('/saved', { body: page({ path: '/saved' }) });
    const broken = await runAudit(options, catalog);
    assert.ok(errors(broken.findings, 'noindex.indexable').some((f) => f.url === `${SITE}/saved`));
  } finally {
    server.close();
  }
});

test('audit detects HTML fallbacks for assistant documents even with status 200', async () => {
  const routes = fixtureSite();
  routes.set('/llms.txt', { type: 'text/plain', body: '# DevJobs\n[Market](/insights.md)' });
  routes.set('/insights.md', { type: 'text/html', body: '<html>fallback</html>' });
  const { server, base } = await serve(routes);
  try {
    const audit = () => runAudit(auditOptions(base), fixtureCatalog);
    assert.equal(errors((await audit()).findings, 'llms.markdown').length, 1);
    routes.set('/insights.md', { type: 'text/markdown; charset=utf-8', body: '# Market' });
    assert.deepEqual(errors((await audit()).findings), []);
    routes.set('/llms.txt', { type: 'text/html', body: '<html>fallback</html>' });
    assert.equal(errors((await audit()).findings, 'llms.format').length, 1);
  } finally {
    server.close();
  }
});

test('end to end: a healthy fixture site passes the gate', async () => {
  const { server, base } = await serve(fixtureSite());
  try {
    const report = await runAudit(auditOptions(base), fixtureCatalog);
    assert.deepEqual(errors(report.findings), [], renderText(report));
    assert.equal(report.exitCode, 0);
    assert.equal(report.stats.jobPostings, 1);
    // Linking to /saved (noindex) from indexable pages is reported, not fatal.
    assert.ok(warnings(report.findings, 'links.noindex').some((f) => f.url === `${SITE}/saved`));
    assert.match(renderMarkdown(report, 'r.json'), /SEO audit: PASS/);
    // --strict turns those warnings into a failure.
    assert.equal(
      (await runAudit({ ...auditOptions(base), strict: true }, fixtureCatalog)).exitCode,
      1,
    );
  } finally {
    server.close();
  }
});

test('end to end: real breakage fails the gate with exit code 1', async () => {
  const routes = fixtureSite();
  // A deploy that broke three things: a landing page lost its canonical, a job page's markup has
  // a future date, and the about page links to a page that does not exist and is not listed.
  routes.set('/jobs', {
    type: 'text/html',
    body: page({ path: '/jobs', canonical: null, links: ['/'] }),
  });
  routes.set('/jobs/go-engineer-acme-1', {
    type: 'text/html',
    body: page({
      path: '/jobs/go-engineer-acme-1',
      title: 'Go engineer at Acme · Remote (United States)',
      jsonLd: [posting({ datePosted: '2027-03-01T00:00:00Z' })],
    }),
  });
  routes.set('/about', {
    type: 'text/html',
    body: page({
      path: '/about',
      title: 'About DevJobs and how listings work | DevJobs',
      links: ['/', '/gone', '/hidden-landing'],
    }),
  });
  routes.set('/hidden-landing', {
    type: 'text/html',
    body: page({ path: '/hidden-landing', title: 'A landing page nobody listed | DevJobs' }),
  });
  const { server, base } = await serve(routes);
  const dir = await mkdtemp(join(tmpdir(), 'seo-audit-'));
  try {
    const report = await runAudit(auditOptions(base), fixtureCatalog);
    const failed = new Set(errors(report.findings).map((f) => f.check));
    for (const check of [
      'page.canonical',
      'jobposting.datePosted',
      'links.broken',
      'links.missing-from-sitemap',
    ])
      assert.ok(failed.has(check), `${check} in ${[...failed]}`);
    assert.equal(report.exitCode, 1);
    // The CLI path: report file, step summary and exit code.
    const summary = join(dir, 'summary.md');
    const lines: string[] = [];
    const code = await main(
      ['--base-url', base, '--no-catalog', '--report', join(dir, 'audit.json')],
      { GITHUB_STEP_SUMMARY: summary },
      (line) => lines.push(line),
    );
    assert.equal(code, 1);
    assert.match(lines.join('\n'), /FAIL/);
    const saved = JSON.parse(await readFile(join(dir, 'audit.json'), 'utf8'));
    assert.equal(saved.outcome, 'fail');
    assert.match(await readFile(summary, 'utf8'), /SEO audit: FAIL/);
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('end to end: indexable duplicate or non-engineering listings and sitemap leaks are errors', async () => {
  const routes = fixtureSite();
  routes.set('/jobs/sales-lead-acme-2', {
    type: 'text/html',
    body: page({ path: '/jobs/sales-lead-acme-2', title: 'Sales lead at Acme · Remote' }),
  });
  routes.set('/sitemap.xml', {
    type: 'application/xml',
    body: urlset([
      { loc: `${SITE}/` },
      { loc: `${SITE}/jobs` },
      { loc: `${SITE}/about` },
      { loc: `${SITE}/jobs/go-engineer-acme-1` },
      { loc: `${SITE}/jobs/go-engineer-acme-3` },
    ]),
  });
  const { server, base } = await serve(routes);
  try {
    const report = await runAudit(auditOptions(base), fixtureCatalog);
    const failed = new Set(errors(report.findings).map((f) => f.check));
    for (const check of [
      'noindex.indexable',
      'noindex.sitemap',
      'sitemap.non-indexable-job',
      'page.canonical',
    ])
      assert.ok(failed.has(check), `${check} in ${[...failed]}`);
  } finally {
    server.close();
  }
});

test('usage errors exit 2', async () => {
  assert.equal(await main(['--bogus'], {}, () => {}), 2);
  assert.equal(await main(['--base-url', 'not a url'], {}, () => {}), 2);
});
