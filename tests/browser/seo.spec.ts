import { test, expect } from '@playwright/test';

/** Machine-facing layer as served by `next start`: robots.txt, OpenAPI, metadata, JSON-LD. */

const jsonLdTypes = (html: string) =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(
    ([, json]) => {
      const value = JSON.parse(json);
      return (Array.isArray(value) ? value : [value]).map((node) => node['@type'] as string);
    },
  );

test('robots.txt is plain text with agent groups, content signals and the sitemap', async ({
  request,
}) => {
  const response = await request.get('/robots.txt');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('text/plain');
  const text = await response.text();
  expect(text).toContain('User-agent: *\nAllow: /\nDisallow: /jobs?');
  for (const agent of ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended', 'CCBot'])
    expect(text).toContain(`User-agent: ${agent}\n`);
  expect(text).toContain('Content-Signal: search=yes, ai-input=yes, ai-train=yes');
  expect(text).toContain('Sitemap: https://www.devjobs.site/sitemap.xml');
});

test('OpenAPI document and API JSON are served noindex', async ({ request }) => {
  const openapi = await request.get('/api/openapi.json');
  expect(openapi.headers()['x-robots-tag']).toBe('noindex');
  const doc = await openapi.json();
  expect(doc.openapi).toBe('3.1.0');
  const names = doc.paths['/api/jobs'].get.parameters.map((p: { name: string }) => p.name);
  expect(names).toEqual(expect.arrayContaining(['skill', 'role', 'country', 'region', 'strict']));
  for (const path of ['/api/jobs?limit=1', '/matches/jobs.json', '/saved/open-jobs.json'])
    expect((await request.get(path)).headers()['x-robots-tag']).toContain('noindex');
});

test('site entities appear once per page and verification tags are absent by default', async ({
  request,
}) => {
  const html = await (await request.get('/about')).text();
  const types = jsonLdTypes(html);
  expect(types.filter((t) => t === 'Organization')).toHaveLength(1);
  expect(types.filter((t) => t === 'WebSite')).toHaveLength(1);
  expect(html).not.toContain('google-site-verification');
  expect(html).toContain('max-snippet:-1');
});

test('AI crawlers get job metadata and JobPosting markup in the first response', async ({
  request,
}) => {
  const { getActiveJobs, loadJob } = await import('../../src/shared/catalog');
  const { jobSchema } = await import('../../src/shared/seo');
  let slug = '';
  for (const listing of getActiveJobs().slice(0, 400))
    if (jobSchema(await loadJob(listing))) {
      slug = listing.slug;
      break;
    }
  expect(slug).not.toBe('');
  const response = await request.get(`/jobs/${slug}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)' },
  });
  const html = await response.text();
  const head = html.split('</head>')[0];
  expect(head).toContain(`<link rel="canonical" href="https://www.devjobs.site/jobs/${slug}"/>`);
  expect(head).toMatch(/<title>[^<]+ at [^<]+<\/title>/);
  expect(jsonLdTypes(html)).toContain('JobPosting');
  expect(html).toContain('"directApply":false');
});

test('filtered searches and non-engineering listings are noindex', async ({ request }) => {
  const search = await (await request.get('/jobs?q=react&salary=1')).text();
  expect(search).toMatch(/name="robots" content="noindex/);
  const { getActiveJobs } = await import('../../src/shared/catalog');
  const { isEngineeringRole } = await import('../../src/shared/vocabulary');
  const other = getActiveJobs().find((job) => !isEngineeringRole(job.role));
  test.skip(!other, 'no non-engineering listing in this snapshot');
  const html = await (await request.get(`/jobs/${other!.slug}`)).text();
  expect(html).toMatch(/name="robots" content="noindex/);
  expect(jsonLdTypes(html)).not.toContain('JobPosting');
});

test('job pages from sources that forbid republishing stay up but are noindex', async ({
  request,
}) => {
  const { getActiveJobs } = await import('../../src/shared/catalog');
  const { isIndexableJob } = await import('../../src/shared/indexability');
  const { canSyndicate } = await import('../../src/shared/sources');
  const job = getActiveJobs().find((item) => isIndexableJob(item) && !canSyndicate(item));
  test.skip(!job, 'no Himalayas or Remotive listing in this snapshot');
  const response = await request.get(`/jobs/${job!.slug}`);
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toMatch(/name="robots" content="noindex/);
  expect(jsonLdTypes(html)).not.toContain('JobPosting');
});
