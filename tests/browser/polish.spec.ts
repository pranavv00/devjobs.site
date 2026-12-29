import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from 'axe-core';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { hubRegistry } from '../../src/shared/hub-registry';
import { CLOSED_JOBS_DIR, type ClosedJob } from '../../src/shared/closed-jobs';

declare global {
  interface Window {
    axe: typeof AxeBuilder;
  }
}

// One page of every landing-page kind, picked from the registry so the suite follows the data.
const registry = hubRegistry();
const landing = (kind: string, pick: (count: number) => boolean = () => true) =>
  registry.landings.find((p) => p.indexable && p.facets[0].kind === kind && pick(p.count));
const smallCountry = registry.landings
  .filter((p) => p.facets[0].kind === 'country' && p.worldwideJobs?.length)
  .sort((a, b) => a.count - b.count)[0];
const longestCompany = [...registry.companies].sort(
  (a, b) => b.company!.name.length - a.company!.name.length,
)[0];
const largestCompany = [...registry.companies].sort((a, b) => b.count - a.count)[0];

function closedSlug(): string | undefined {
  for (const name of readdirSync(CLOSED_JOBS_DIR).sort()) {
    const records = JSON.parse(readFileSync(join(CLOSED_JOBS_DIR, name), 'utf8')) as Record<
      string,
      ClosedJob
    >;
    const job = Object.values(records).find(
      (item) => Date.parse(item.expiresAt) > Date.now() + 3_600_000,
    );
    if (job) return job.slug;
  }
  return undefined;
}

const PAGES = [
  '/remote-jobs',
  landing('skill')?.path,
  landing('role')?.path,
  registry.combos.find((p) => p.indexable)?.path,
  landing('country')?.path,
  smallCountry?.path,
  landing('region')?.path,
  landing('worldwide')?.path,
  '/companies',
  largestCompany?.path,
  longestCompany?.path,
  '/salaries',
  registry.salaries[0]?.path,
  '/insights',
  closedSlug() ? `/jobs/${closedSlug()}` : undefined,
].filter((path): path is string => Boolean(path));

const WIDTHS = [320, 390, 768, 1440];

async function axe(page: Page) {
  await page.addScriptTag({ content: AxeBuilder.source });
  const results = await page.evaluate(async () =>
    window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    }),
  );
  return results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`);
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test('landing pages never scroll sideways at 320, 390, 768 or 1440', async ({ page }) => {
  test.setTimeout(240_000);
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of PAGES) {
      await page.goto(path);
      expect(await overflow(page), `${path} at ${width}`).toBeLessThanOrEqual(0);
    }
  }
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`landing pages pass axe in the ${colorScheme} theme`, async ({ browser }) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({ colorScheme, reducedMotion: 'reduce' });
    const page = await context.newPage();
    for (const path of PAGES) {
      await page.goto(path);
      expect(await axe(page), `${path} (${colorScheme})`).toEqual([]);
    }
    // The narrow layouts (stacked tables, wrapped letter index, mobile menu) as well.
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ['/insights', '/companies', registry.salaries[0]?.path ?? '/salaries']) {
      await page.goto(path);
      expect(await axe(page), `${path} at 390 (${colorScheme})`).toEqual([]);
    }
    await page.locator('[data-mobile-menu] summary').click();
    expect(await axe(page), `open menu (${colorScheme})`).toEqual([]);
    await context.close();
  });
}

test('every landing page has one h1, a running head, breadcrumbs and ruled section heads', async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const path of PAGES.filter((p) => !p.startsWith('/jobs/'))) {
    await page.goto(path);
    await expect(page.locator('main h1'), path).toHaveCount(1);
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }), path).toBeVisible();
    await expect(page.locator('[data-refreshed] time'), path).toHaveCount(1);
    // The first section sits closer to the header than sections sit to each other.
    const gaps = await page.evaluate(() => {
      const sections = [...document.querySelectorAll('main section[aria-labelledby]')];
      const header = document.querySelector('[data-page-header]')!;
      const first = sections[0];
      const second = sections[1];
      return {
        afterHeader: first.getBoundingClientRect().top - header.getBoundingClientRect().bottom,
        between: second
          ? second.getBoundingClientRect().top - first.getBoundingClientRect().bottom
          : Infinity,
      };
    });
    expect(gaps.afterHeader, path).toBeLessThan(gaps.between);
    expect(gaps.afterHeader, path).toBeLessThanOrEqual(80);
  }
});

test('the feed link sits under the lede, not floating beside it', async ({ page }) => {
  const skill = landing('skill')!;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(skill.path);
  const feed = page.locator('[data-page-header] a[type="application/rss+xml"]');
  await expect(feed).toBeVisible();
  const lede = await page.locator('[data-direct-answer]').boundingBox();
  const box = await feed.boundingBox();
  expect(box!.y).toBeGreaterThan(lede!.y + lede!.height - 1);
  expect(Math.abs(box!.x - lede!.x)).toBeLessThan(2);
});

test('tables stack into labelled blocks on phones and keep their headers on wide screens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/insights');
  const cell = page.locator('#skills tbody td').first();
  expect(await cell.evaluate((el) => getComputedStyle(el, '::before').content)).toContain(
    'Share of listings',
  );
  await expect(page.locator('#skills thead')).toHaveCSS('position', 'absolute');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('#skills thead')).not.toHaveCSS('position', 'absolute');
});

test('the A–Z index fits its row on desktop and wraps (not scrolls) on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/companies');
  const index = page.getByRole('navigation', { name: 'Companies by letter' });
  const tops = await index
    .locator('a')
    .evaluateAll((links) => links.map((link) => Math.round(link.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  await page.setViewportSize({ width: 320, height: 800 });
  for (const link of await index.locator('a').all()) {
    const box = await link.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(43.5);
    expect(box!.height).toBeGreaterThanOrEqual(43.5);
    expect(box!.x + box!.width).toBeLessThanOrEqual(320);
  }
  // Jumping works.
  await page.setViewportSize({ width: 1440, height: 900 });
  await index.getByRole('link', { name: 'B', exact: true }).click();
  await expect(page).toHaveURL(/#letter-B$/);
});

test('a large company folds its list after 25 rows but keeps every row in the page', async ({
  page,
}) => {
  test.skip(largestCompany.count <= 25, 'no company has more than 25 roles');
  await page.goto(largestCompany.path);
  await expect(page.locator('#listings [data-job-row]')).toHaveCount(largestCompany.count);
  const fold = page.locator('[data-company-more]');
  await expect(fold).not.toHaveAttribute('open');
  await fold.locator('summary').click();
  await expect(fold.locator('[data-job-row]').first()).toBeVisible();
});

test('the header keeps six items on one line at 768 and in the mobile menu', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto('/companies');
  const links = page.getByRole('navigation', { name: 'Main' }).first().getByRole('link');
  await expect(links).toHaveCount(6);
  // Each label is one line box: nothing wraps ("For you" used to break at this width).
  const lineBoxes = await links.evaluateAll((items) =>
    items.map((item) => {
      const range = document.createRange();
      range.selectNodeContents(item);
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
    }),
  );
  expect(lineBoxes.every((n) => n === 1)).toBe(true);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.locator('[data-mobile-menu] summary').click();
  await expect(page.locator('[data-mobile-menu] nav a')).toHaveCount(7);
});

test('keyboard order on a landing page: skip link, header, breadcrumbs, feed, listings', async ({
  page,
}) => {
  const skill = landing('skill')!;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(skill.path);
  const order: string[] = [];
  for (let i = 0; i < 16; i += 1) {
    await page.keyboard.press('Tab');
    order.push(
      await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        if (el.closest('[data-site-header]')) return 'header';
        if (el.closest('nav[aria-label="Breadcrumb"]')) return 'crumbs';
        if (el.getAttribute('type') === 'application/rss+xml') return 'feed';
        if (el.closest('#listings')) return 'listings';
        return el.textContent?.trim().slice(0, 20) ?? el.tagName;
      }),
    );
  }
  const first = (name: string) => order.indexOf(name);
  expect(order[0]).toMatch(/skip/i);
  expect(first('header')).toBeGreaterThan(0);
  expect(first('crumbs')).toBeGreaterThan(first('header'));
  expect(first('feed')).toBeGreaterThan(first('crumbs'));
  expect(first('listings')).toBeGreaterThan(first('feed'));
  // Focus is visible: the focused element draws an outline.
  const outline = await page.evaluate(
    () => getComputedStyle(document.activeElement as Element).outlineStyle,
  );
  expect(outline).not.toBe('none');
});

test('reduced motion: no transitions or animations run on landing pages', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(landing('skill')!.path);
  const moving = await page.evaluate(
    () =>
      [...document.querySelectorAll('*')]
        .map((el) => getComputedStyle(el))
        .filter(
          (style) =>
            style.animationName !== 'none' &&
            parseFloat(style.animationDuration) > 0.01 &&
            style.animationIterationCount !== '0',
        ).length,
  );
  expect(moving).toBe(0);
  const slow = await page.evaluate(
    () =>
      [...document.querySelectorAll('a, button, summary')].filter(
        (el) => parseFloat(getComputedStyle(el).transitionDuration) > 0.01,
      ).length,
  );
  expect(slow).toBe(0);
  await context.close();
});

test('mobile menu scrolls on a short screen and closes on a same-page link', async ({ page }) => {
  // A phone in landscape: the seven links are taller than the space under the header.
  await page.setViewportSize({ width: 667, height: 375 });
  await page.goto('/jobs?skill=react');
  await page.locator('[data-mobile-menu] summary').click();
  const panel = page.locator('[data-mobile-menu] nav');
  const box = await panel.boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(375);
  const last = panel.locator('a').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  // Jobs from /jobs?skill=react keeps the pathname, which used to leave the panel open.
  await panel.getByRole('link', { name: 'Jobs', exact: true }).click();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page.locator('[data-mobile-menu]')).not.toHaveAttribute('open');
});
