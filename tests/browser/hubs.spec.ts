import { test, expect, type APIRequestContext } from '@playwright/test';
import AxeBuilder from 'axe-core';
import { advertisesFeed, hasFeed, hubRegistry } from '../../src/shared/hub-registry';
import { canSyndicate } from '../../src/shared/sources';

declare global {
  interface Window {
    axe: typeof AxeBuilder;
  }
}

// Example pages are picked from the registry, so the suite follows the data.
const registry = hubRegistry();
const skill = registry.landings.find((p) => p.indexable && p.facets[0].kind === 'skill')!;
const combo = registry.combos.find((p) => p.indexable && p.facets[1].kind === 'country')!;
const country = registry.landings.find(
  (p) => p.indexable && p.facets[0].kind === 'country' && p.worldwideJobs?.length,
)!;
const small = registry.landings.find((p) => !p.indexable && p.count < 10)!;
const company = registry.companies.find((p) => p.indexable)!;
const salary = registry.salaries[0];

async function html(request: APIRequestContext, path: string) {
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  return response.text();
}
function jsonLd(source: string): { '@type': string; [key: string]: unknown }[] {
  return [...source.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].flatMap(
    (match) => [JSON.parse(match[1])].flat(),
  );
}

test('a skill landing page answers first, with facts, listings, feed and markup', async ({
  request,
  page,
}) => {
  const source = await html(request, skill.path);
  expect(source).toMatch(/<meta name="robots" content="index, follow/);
  expect(source).toContain(`rel="canonical" href="https://www.devjobs.site${skill.path}"`);
  expect(source).toContain(`/feeds${skill.path}.xml`);
  const types = jsonLd(source).map((item) => item['@type']);
  expect(types).toEqual(expect.arrayContaining(['CollectionPage', 'BreadcrumbList']));
  expect(types).not.toContain('JobPosting');
  expect(types).not.toContain('FAQPage');
  const collection = jsonLd(source).find((item) => item['@type'] === 'CollectionPage')!;
  expect(collection.dateModified).toBe(skill.lastmod);

  await page.goto(skill.path);
  await expect(page.locator('main h1')).toHaveCount(1);
  await expect(page.locator('[data-direct-answer]')).toContainText(/^There are [\d,]+ remote /);
  await expect(page.locator('[data-refreshed] time')).toHaveAttribute(
    'datetime',
    registry.snapshotAt,
  );
  const rows = await page.locator('#listings [data-job-row]').count();
  expect(rows).toBeGreaterThan(0);
  expect(rows).toBeLessThanOrEqual(25);
  await expect(page.locator('#facts table')).toBeVisible();
  await expect(page.locator('[data-faq]')).toBeVisible();
  const search = page.locator('#listings').getByRole('link', { name: /^Search all/ });
  await expect(search).toHaveAttribute('href', new RegExp(`skill=${skill.facets[0].key}`));
  // Every related link resolves.
  const hrefs = await page
    .locator('[data-related] a')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')!));
  for (const href of hrefs.slice(0, 15)) expect((await request.get(href)).status(), href).toBe(200);
});

test('combination and country pages keep worldwide jobs separate', async ({ page }) => {
  await page.goto(combo.path);
  await expect(page.locator('main h1')).toHaveText(/^Remote .+ jobs in /);
  await page.goto(country.path);
  const answer = page.locator('[data-direct-answer]');
  await expect(answer).toContainText(`There are ${country.count.toLocaleString('en-US')} `);
  await expect(answer).toContainText('not included in this count');
  await expect(page.locator('#worldwide')).toContainText(
    `not included in the ${country.count.toLocaleString('en-US')}`,
  );
});

test('small pages are noindex and unknown pages are 404', async ({ request }) => {
  const source = await html(request, small.path);
  expect(source).toMatch(/<meta name="robots" content="noindex, follow"/);
  expect(source).not.toContain('/feeds/');
  for (const path of [
    '/remote-jobs/not-a-real-skill',
    '/remote-jobs/react/not-a-level',
    '/remote-jobs/in/atlantis',
    '/companies/no-such-company-anywhere',
    '/salaries/not-a-skill',
  ])
    expect((await request.get(path)).status(), path).toBe(404);
});

test('company, salary, salaries index and insights pages render', async ({ page }) => {
  await page.goto(company.path);
  await expect(page.locator('main h1')).toContainText(`${company.company!.name} remote jobs`);
  await expect(page.locator('#listings [data-job-row]')).toHaveCount(company.count);
  await page.goto('/companies');
  await expect(page.getByRole('navigation', { name: 'Companies by letter' })).toBeVisible();
  await page.goto(salary.path);
  await expect(page.locator('[data-direct-answer]')).toContainText(/median advertised salary/);
  await page.goto('/salaries');
  await expect(page.locator('#skills table')).toBeVisible();
  await page.goto('/insights');
  await expect(page.locator('#method')).toContainText('Methodology');
  await expect(page.locator('main table')).not.toHaveCount(0);
  await page.goto('/remote-jobs');
  await expect(page.locator('#skills [data-link-grid] a')).not.toHaveCount(0);
});

test('legacy /q pages redirect permanently to their landing page', async ({ request }) => {
  const response = await request.get('/q/react-remote-jobs', { maxRedirects: 0 });
  expect(response.status()).toBe(308);
  expect(response.headers().location).toMatch(/\/remote-jobs\/react$/);
  expect((await request.get('/q/not-a-category')).status()).toBe(404);
});

test('sitemap index, child sitemaps, feeds and llms.txt', async ({ request }) => {
  const index = await html(request, '/sitemap.xml');
  expect(index).toContain('<sitemapindex');
  const children = [...index.matchAll(/<loc>https:\/\/www\.devjobs\.site([^<]+)<\/loc>/g)].map(
    (match) => match[1],
  );
  expect(children).toEqual(
    expect.arrayContaining(['/sitemaps/pages.xml', '/sitemaps/companies.xml']),
  );
  const pages = await html(request, '/sitemaps/pages.xml');
  expect(pages).toContain(`<loc>https://www.devjobs.site${skill.path}</loc>`);
  expect(pages).not.toContain(`<loc>https://www.devjobs.site${small.path}</loc>`);
  expect(pages).not.toMatch(/<priority>|<changefreq>/);
  const jobs = await html(
    request,
    children.find((path) => path.includes('jobs'))!,
  );
  expect(jobs).toContain('/jobs/');
  expect(jobs).not.toContain('/saved');

  const feed = await request.get(`/feeds${skill.path}.xml`);
  expect(feed.headers()['content-type']).toContain('application/rss+xml');
  const xml = await feed.text();
  for (const job of skill.jobs.filter((item) => !canSyndicate(item)))
    expect(xml).not.toContain(`/jobs/${job.slug}<`);

  const llms = await request.get('/llms.txt');
  expect(llms.headers()['content-type']).toContain('text/plain');
  const text = await llms.text();
  expect(text).toMatch(/^# DevJobs/);
  expect(text).toContain('/api/openapi.json');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`landing pages pass automated accessibility checks (${colorScheme} theme)`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    for (const url of [
      '/remote-jobs',
      skill.path,
      combo.path,
      country.path,
      company.path,
      '/companies',
      '/salaries',
      salary.path,
      '/insights',
    ]) {
      await page.goto(url);
      await page.addScriptTag({ content: AxeBuilder.source });
      const results = await page.evaluate(async () =>
        window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
        }),
      );
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`),
        `${url} (${colorScheme})`,
      ).toEqual([]);
      await page.setViewportSize({ width: 390, height: 844 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `${url} overflows at 390px`,
      ).toBe(true);
      await page.setViewportSize({ width: 1280, height: 720 });
    }
    await context.close();
  });
}

test('home page browse note counts worldwide listings the way the browse counts do', async ({
  request,
}) => {
  // The browse sections count the registry's engineering listings; the worldwide note under them
  // must come from the same population (it once used every open listing, 414 against 356).
  const worldwide = registry.jobs.filter((job) => job.worldwide).length;
  const source = await html(request, '/');
  expect(source).toContain(
    `Country counts include only listings that name the country; ${worldwide.toLocaleString('en-US')} more are open worldwide.`,
  );
});

test('a landing page whose feed would be empty does not link to it', async ({ request }) => {
  // Every listing on such a page comes from a source that may not be republished, so its feed has
  // no items (advertisesFeed in hub-registry.ts). The catalog does not always contain one.
  const emptyFeed = registry.landings.find((p) => hasFeed(p) && !advertisesFeed(p));
  test.skip(!emptyFeed, 'no landing page with an empty feed in this catalog');
  const source = await html(request, emptyFeed!.path);
  // Neither the header "RSS feed" link nor <link rel="alternate"> points at the page feed...
  expect(source).not.toContain(`/feeds${emptyFeed!.path}.xml`);
  // ...the site-wide feed is still announced...
  expect(source).toContain('/feed.xml');
  // ...and the feed URL itself keeps working for anyone already subscribed.
  const feed = await request.get(`/feeds${emptyFeed!.path}.xml`);
  expect(feed.status()).toBe(200);
  expect(await feed.text()).not.toContain('<item>');
});
