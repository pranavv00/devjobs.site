import { test, expect } from '@playwright/test';
import AxeBuilder from 'axe-core';
declare global {
  interface Window {
    axe: typeof AxeBuilder;
  }
}

test('home has useful SSR content, metadata and no horizontal overflow', async ({
  page,
  request,
}) => {
  const response = await request.get('/');
  const html = await response.text();
  expect(html).toContain('application/ld+json');
  expect(html).toContain('data-job-row');
  expect(html).toContain('rel="canonical"');
  await page.goto('/');
  await expect(page.locator('main h1')).toHaveCount(1);
  await expect(page.locator('[data-job-row]')).toHaveCount(12);
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    // On failure, name the elements that stick out so the cause is in the CI log.
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth,
      wide: [...document.querySelectorAll<HTMLElement>('body *')]
        .filter((el) => el.getBoundingClientRect().right > innerWidth + 0.5)
        .slice(0, 8)
        .map((el) => {
          const box = el.getBoundingClientRect();
          return `${el.tagName.toLowerCase()}.${String(el.className).split(' ').join('.')} right=${Math.round(box.right)} width=${Math.round(box.width)}`;
        }),
    }));
    expect(
      overflow.scrollWidth,
      `overflow at ${width}px: ${overflow.wide.join(' | ')}`,
    ).toBeLessThanOrEqual(overflow.innerWidth);
  }
});
test('search, combined filters, reset and history work', async ({ page }) => {
  await page.goto('/jobs?q=React');
  await expect(page.locator('#job-search')).toHaveValue('React');
  await page.getByLabel(/^Salary listed/).check();
  await expect(page).toHaveURL(/salary=1/);
  await page.locator('#job-search').fill('this-job-does-not-exist-123456');
  await page.getByRole('button', { name: 'Search jobs' }).click();
  await expect(page.getByRole('heading', { name: 'No jobs match these filters' })).toBeVisible();
  await page.getByRole('link', { name: 'Reset all filters' }).click();
  await expect(page.locator('[data-job-row]')).toHaveCount(20);
  await expect(page.getByLabel(/^Salary listed/)).not.toBeChecked();
  await page.goBack();
  await expect(page.locator('#job-search')).toHaveValue('this-job-does-not-exist-123456');
});
test('save, update status, export, remove and cross-tab synchronization work', async ({
  page,
  context,
}) => {
  await page.goto('/jobs');
  const card = page.locator('[data-job-row]').first();
  const title = await card.locator('h3').innerText();
  const toggle = card.locator('[data-save-toggle]');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-saved-link]')).toHaveAccessibleName('Saved jobs, 1');
  const second = await context.newPage();
  await second.goto('/saved');
  await expect(second.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await second.getByLabel(`Status for ${title}`, { exact: true }).selectOption('interviewing');
  await expect(
    second
      .getByRole('region', { name: 'Interviewing jobs' })
      .getByRole('heading', { name: title, exact: true }),
  ).toBeVisible();
  const download = second.waitForEvent('download');
  await second.getByRole('button', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toBe('devjobs-applications.csv');
  await second.getByRole('button', { name: `Unsave ${title}`, exact: true }).click();
  await expect(second.locator('[data-saved-empty]')).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
});
test('an unsaved job can be undone with its status, and unknown statuses survive writes', async ({
  page,
}) => {
  await page.goto('/jobs');
  const card = page.locator('[data-job-row]').first();
  const title = await card.locator('h3').innerText();
  const toggle = card.locator('[data-save-toggle]');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true'); // the click landed after hydration
  await page.goto('/saved');
  // A status written by a newer release (a column this version doesn't have) must survive.
  await page.evaluate(() =>
    localStorage.setItem(
      'jobStatuses',
      JSON.stringify({ ...JSON.parse(localStorage.getItem('jobStatuses') || '{}'), x: 'later' }),
    ),
  );
  await page.getByLabel(`Status for ${title}`, { exact: true }).selectOption('interviewing');
  const statuses = () => page.evaluate(() => JSON.parse(localStorage.getItem('jobStatuses')!));
  expect((await statuses()).x).toBe('later');
  const interviewing = page
    .getByRole('region', { name: 'Interviewing jobs' })
    .getByRole('heading', { name: title, exact: true });

  // Removing it from the board offers Undo, which brings back its column too.
  await page.getByRole('button', { name: `Unsave ${title}`, exact: true }).click();
  await expect(page.locator('[data-saved-empty]')).toBeVisible();
  const toast = page.locator('[data-undo-toast]');
  const message = toast.getByRole('status');
  await expect(message).toHaveText(`Removed “${title}”.`);
  // The focused button left with its row, so focus moves to Undo instead of the page top.
  const undo = toast.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeFocused();
  await undo.click();
  await expect(interviewing).toBeVisible();
  await expect(message).toHaveText(`Restored “${title}”.`);
  expect(await statuses()).toMatchObject({ x: 'later' });

  // While the toast is up, saving again works as Undo; after Dismiss it is a fresh save.
  // The job's own status here is one this version doesn't know, as a newer release could write.
  await page.evaluate(() => {
    const statuses = JSON.parse(localStorage.getItem('jobStatuses')!);
    for (const id of Object.keys(statuses)) if (id !== 'x') statuses[id] = 'later-column';
    localStorage.setItem('jobStatuses', JSON.stringify(statuses));
  });
  await page.goto('/jobs');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(message).toHaveText(`Removed “${title}”.`);
  await expect(toggle).toBeFocused(); // a toast never takes focus from a button still on the page
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(message).toBeEmpty();
  expect(Object.values(await statuses())).toContain('later-column');
  await toggle.click();
  await toast.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(message).toBeEmpty();
  await expect(toggle).toBeFocused();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(Object.values(await statuses())).not.toContain('later-column');
});
test('saved jobs that are no longer listed are marked on the board', async ({ page, context }) => {
  const LIST = '**/saved/open-jobs.json';
  await page.goto('/jobs');
  const toggle = page.locator('[data-job-row]').first().locator('[data-save-toggle]');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  const board = page.locator('[data-saved-board]');
  const rows = board.locator('[data-job-row]');
  const row = rows.first();
  const closed = page.locator('[data-saved-closed]');

  // The real list: a job just saved from the listings is open, so nothing is marked.
  await page.goto('/saved');
  await expect(board).toHaveAttribute('data-listings-checked', '');
  await expect(row).not.toHaveAttribute('data-archived');
  await expect(closed).toHaveCount(0);
  const firstId = await row.getAttribute('data-job-id');

  // The job has left the listings: marked Archived, with a note under the board.
  await page.route(LIST, (route) => route.fulfill({ json: { ids: ['x'] } }));
  await page.reload();
  await expect(row).toHaveAttribute('data-archived', 'true');
  await expect(row.getByText('Archived', { exact: true })).toBeVisible();
  await expect(closed).toContainText('1 saved job is no longer listed on DevJobs.');

  // A failed or empty download marks nothing: no mark beats a wrong one.
  for (const fulfil of [{ status: 500 }, { json: { ids: [] } }]) {
    await page.unroute(LIST);
    await page.route(LIST, (route) => route.fulfill(fulfil));
    const served = page.waitForResponse(LIST);
    await page.reload();
    await served;
    await expect(row).toBeVisible();
    await expect(board).not.toHaveAttribute('data-listings-checked');
    await expect(row).not.toHaveAttribute('data-archived');
    await expect(closed).toHaveCount(0);
  }

  // A job saved later, here in another tab, is checked against a fresh download, never against
  // the list the board already has (which may predate it, e.g. from before a deploy).
  await page.unroute(LIST);
  let downloads = 0;
  await page.route(LIST, (route) =>
    ++downloads === 1 ? route.fulfill({ json: { ids: [firstId] } }) : route.fallback(),
  );
  await page.reload();
  await expect(board).toHaveAttribute('data-listings-checked', '');
  const other = await context.newPage();
  await other.goto('/jobs');
  const next = other.locator('[data-job-row]').nth(1).locator('[data-save-toggle]');
  await next.click();
  await expect(next).toHaveAttribute('aria-pressed', 'true');
  await other.close();
  await expect(rows).toHaveCount(2);
  await expect.poll(() => downloads).toBe(2);
  await expect(board.locator('[data-archived]')).toHaveCount(0);
  await expect(closed).toHaveCount(0);
});
test('corrupt storage and blocked writes do not crash the interface', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('savedJobs', '{bad');
    localStorage.setItem('userSkills', 'null');
    localStorage.setItem('jobStatuses', '[]');
  });
  await page.goto('/saved');
  await expect(page.locator('[data-saved-empty]')).toBeVisible();
  await page.goto('/jobs');
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Quota exceeded');
    };
  });
  await page.locator('[data-job-row] [data-save-toggle]').first().click();
  await expect(page.locator('[data-field-error][role="alert"]')).toContainText('Could not save');
});
test('skills and detail pages work on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/matches');
  await page.getByLabel('Add a skill', { exact: true }).fill('React');
  await page.getByRole('button', { name: 'Add skill', exact: true }).click();
  await expect(page.locator('[data-job-row]').first()).toBeVisible();
  // One saved skill: rows say so plainly instead of "100% match"; the job page names it.
  await expect(page.locator('[data-match-score]').first()).toContainText('Matches your skill');
  await page.locator('[data-job-row] h3 a').first().click();
  await expect(page.getByRole('heading', { name: 'About the role', exact: true })).toBeVisible();
  // Skills are stored lowercase. Most listings have no tags, so this also covers the tag row
  // appearing just for the match.
  await expect(page.locator('[data-match-score]').first()).toContainText(
    'Matches your skill: react',
  );
  const panel = page.locator('[data-apply-panel]');
  const apply = panel.locator('a[data-apply]');
  await expect(apply).toBeInViewport();
  await expect(apply).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(apply).toHaveAttribute('target', '_blank');
  await panel.getByRole('button', { name: /^Save / }).click();
  await expect(panel.getByRole('button', { name: /^Unsave / })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
for (const colorScheme of ['light', 'dark'] as const) {
  test(`public pages pass automated accessibility checks (${colorScheme} theme)`, async ({
    browser,
  }) => {
    // The system preference drives the default theme.
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    for (const url of ['/', '/jobs', '/jobs?salary=1', '/about', '/saved', '/matches']) {
      await page.goto(url);
      expect(
        await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
      ).toContain(colorScheme);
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
    }
    await context.close();
  });
}

test('theme toggle overrides the system preference and persists before paint', async ({
  browser,
}) => {
  const context = await browser.newContext({ colorScheme: 'light' });
  const page = await context.newPage();
  await page.goto('/about');
  const toggle = page.locator('[data-theme-toggle]');
  await toggle.click(); // system -> light
  await toggle.click(); // light -> dark
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // With every bundle blocked, only the inline head script can apply the stored theme.
  await page.route('**/_next/static/chunks/**', (route) => route.abort());
  await page.goto('/jobs');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await context.close();
});
test('feeds, sitemap, noindex, missing routes and security headers are correct', async ({
  request,
}) => {
  const response = await request.get('/');
  expect(response.headers()['x-content-type-options']).toBe('nosniff');
  // /sitemap.xml is a sitemap index; static pages are in its first child.
  const sitemap = await (await request.get('/sitemaps/pages.xml')).text();
  expect(sitemap).toContain('/jobs</loc>');
  expect(sitemap).not.toContain('/saved');
  expect(sitemap).not.toContain('/matches');
  expect((await request.get('/jobs/this-job-does-not-exist')).status()).toBe(404);
  expect((await request.get('/q/this-keyword-does-not-exist')).status()).toBe(404);
  const saved = await (await request.get('/saved')).text();
  expect(saved).toMatch(/name="robots" content="noindex/);
  const rss = await request.get('/feed.xml');
  expect(rss.headers()['content-type']).toContain('application/rss+xml');
  expect(await rss.text()).not.toContain('Invalid Date');
  const api = await (await request.get('/api/jobs?limit=2')).json();
  expect(api.jobs).toHaveLength(2);
  expect(api.jobs[0].description).toBeUndefined();
});

test('homepage search is visible on mobile and navigates to matching results', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const input = page.locator('#hero-search');
  const box = await input.boundingBox();
  expect(box && box.y + box.height < 844).toBeTruthy();
  await input.fill('React');
  await page.getByRole('button', { name: 'Search jobs' }).click();
  await expect(page).toHaveURL(/\/jobs\?q=React/);
  await expect(page.locator('#job-search')).toHaveValue('React');
});

test('search and crawlable pagination work without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/jobs');
  const first = await page.locator('[data-job-row] h3 a').first().getAttribute('href');
  await page.getByRole('link', { name: 'Next page' }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.locator('[data-job-row] h3 a').first()).not.toHaveAttribute('href', first!);
  // Filters submit as a plain GET form too.
  await page.getByLabel(/^Senior/).check();
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/experience=senior/);
  await expect(page.locator('[data-active-filter]')).toHaveCount(1);
  await page.locator('#job-country').selectOption('CA');
  await page.getByRole('button', { name: 'Search jobs' }).click();
  await expect(page).toHaveURL(/country=CA/);
  await expect(page.locator('#results-heading')).toContainText('Canada');
  await context.close();
});

test('discovery HTML stays bounded and legacy identifiers redirect', async ({ request }) => {
  const html = await (await request.get('/')).text();
  expect(Buffer.byteLength(html)).toBeLessThan(300_000);
  const { getActiveJobs } = await import('../../src/shared/data');
  const { legacyJobSlug } = await import('../../src/shared/jobs');
  const job = getActiveJobs()[0];
  for (const alias of [job.id, legacyJobSlug(job)]) {
    const response = await request.get(`/jobs/${alias}`, { maxRedirects: 0 });
    expect(response.status()).toBe(308);
    // Next 16.4 `next start` repeats the Location header on the first (uncached) request to an
    // alias (reproduced on the pre-redesign commit too); every value must be the canonical URL.
    const locations = response
      .headersArray()
      .filter((header) => header.name.toLowerCase() === 'location')
      .flatMap((header) => header.value.split(', '));
    expect(locations.length).toBeGreaterThan(0);
    expect(new Set(locations)).toEqual(new Set([`/jobs/${job.slug}`]));
  }
});

test('clearing filters discards unsubmitted drafts and filter updates preserve focus', async ({
  page,
}) => {
  await page.goto('/jobs?salary=1');
  await page.locator('#job-search').fill('unsubmitted search');
  await page.getByRole('link', { name: 'Clear all filters' }).click();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page.locator('#job-search')).toHaveValue('');
  const senior = page
    .locator('[data-filter-group="experience"]')
    .getByRole('radio', { name: /^Senior/ });
  await senior.focus();
  await page.keyboard.press('Space');
  await expect(page).toHaveURL(/experience=senior/);
  await expect(senior).toBeChecked();
  await expect(senior).toBeFocused();
});

test('mobile filters open in a dismissible sheet and keep the GET contract', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/jobs');
  const open = page.getByRole('button', { name: /^Filters/ });
  await open.click();
  const sheet = page.getByRole('dialog', { name: 'Filters' });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel(/^Salary listed/).check();
  await expect(page).toHaveURL(/salary=1/);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(open).toBeFocused();
  await expect(page.locator('[data-active-filter]')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('a job opened from search results links back to those results', async ({ page }) => {
  const results = '/jobs?skill=python&sort=company&page=2';
  const stored = () =>
    page.evaluate(() => JSON.parse(sessionStorage.getItem('lastJobsSearch') ?? 'null'));
  const crumb = page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Jobs', exact: true });
  const back = page.locator('[data-back-to-results]');

  // A filtered, sorted second page. Wait until the page records itself (after hydration).
  await page.goto(results);
  await expect.poll(stored).toEqual({ from: results });
  const row = page.locator('[data-job-row] h3 a').first();
  const href = await row.getAttribute('href');
  await row.click();
  await expect(back).toBeVisible();
  await expect(back).toHaveAttribute('href', results);
  await expect(crumb).toHaveAttribute('href', results);
  // A full load of the same page keeps the link (server HTML says /jobs, then it updates).
  await page.reload();
  await expect(back).toBeVisible();
  await expect(crumb).toHaveAttribute('href', results);
  await crumb.click();
  await expect(page).toHaveURL(/\/jobs\?.*page=2/);
  await expect(page.locator('select[name="sort"]')).toHaveValue('company');

  // Another search, a different job opened from it: the first job no longer links back.
  await page.goto('/jobs?q=react');
  await expect.poll(stored).toEqual({ from: '/jobs?q=react' });
  await page.locator(`[data-job-row] h3 a:not([href="${href}"])`).first().click();
  await expect(back).toHaveAttribute('href', '/jobs?q=react');
  await page.goto(href!);
  await expect(page.getByRole('heading', { name: 'About the role', exact: true })).toBeVisible();
  // The server HTML always says /jobs, so check after hydration and its follow-up render.
  await page.waitForFunction(
    (el) => Object.keys(el!).some((key) => key.startsWith('__reactProps')),
    await crumb.elementHandle(),
  );
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))));
  await expect(crumb).toHaveAttribute('href', '/jobs');
  await expect(back).toHaveCount(0);
});
