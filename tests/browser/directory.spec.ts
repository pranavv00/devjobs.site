import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from 'axe-core';

declare global {
  interface Window {
    axe: typeof AxeBuilder;
  }
}

/** Job pages chosen from the live index for the states the job page must handle. */
async function fixtures() {
  const { getActiveJobs, getAllJobs } = await import('../../src/shared/data');
  const active = getActiveJobs();
  const all = getAllJobs();
  return {
    many: active.find((job) => (job.countries?.length ?? 0) > 8),
    any: active[0],
    duplicate: all.find((job) => job.duplicateOf && !job.archived),
    archived: all.find((job) => job.archived),
  };
}

/** The number in a label such as "Python 1,331 jobs" (the count plus its screen-reader word). */
async function countIn(locator: Locator): Promise<number> {
  const match = /([\d,]+)\s*jobs?\s*$/.exec((await locator.innerText()).trim());
  return match ? Number(match[1].replace(/,/g, '')) : NaN;
}
async function axe(page: Page) {
  await page.addScriptTag({ content: AxeBuilder.source });
  const results = await page.evaluate(async () =>
    window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    }),
  );
  return results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`);
}

test('directory: 20 rows per page, days=30 selects "Any time", filtered views are noindex', async ({
  page,
  request,
}) => {
  await page.goto('/jobs?days=30');
  await expect(page.locator('[data-job-row]')).toHaveCount(20);
  await expect(
    page.locator('[data-filter-group="days"]').getByRole('radio', { name: /^Any time/ }),
  ).toBeChecked();
  const plain = await (await request.get('/jobs')).text();
  expect(plain).not.toMatch(/name="robots" content="noindex/);
  for (const url of ['/jobs?skill=python', '/jobs?country=DE&strict=1', '/jobs?sort=salary']) {
    const html = await (await request.get(url)).text();
    expect(html, url).toMatch(/name="robots" content="noindex/);
  }
});

test('directory: where you can work from, without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/jobs');
  await page.locator('#job-country').selectOption('DE');
  await page.getByRole('button', { name: 'Search jobs' }).click();
  await expect(page).toHaveURL(/country=DE/);
  await expect(page.locator('#results-heading')).toContainText('you can apply to from Germany');
  const group = page.locator('[data-filter-group="strict"]');
  const named = group.getByRole('radio', { name: /^Named only/ });
  const either = group.getByRole('radio', { name: /^Named or worldwide/ });
  await expect(either).toBeChecked();
  // The two readings are disjoint plus worldwide: either ≥ named, and the heading matches.
  const namedCount = await countIn(named.locator('xpath=..'));
  const eitherCount = await countIn(either.locator('xpath=..'));
  expect(eitherCount).toBeGreaterThanOrEqual(namedCount);
  await named.check();
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/strict=1/);
  await expect(page.locator('#results-heading')).toContainText(
    `${namedCount.toLocaleString('en-US')}`,
  );
  await expect(page.locator('#results-heading')).toContainText('naming Germany');
  await expect(page.locator('[data-active-filter]')).toContainText('named only');
  await context.close();
});

test('directory: long-tail skills, highest-pay sort and chips work with JavaScript', async ({
  page,
}) => {
  await page.goto('/jobs');
  const skills = page.locator('[data-filter-group="skill"]');
  await skills.getByText(/^All \d+ skills$/).click();
  const tail = skills.locator('details').getByRole('radio').first();
  await tail.focus();
  await page.keyboard.press('Space');
  await expect(page).toHaveURL(/skill=/);
  await expect(tail).toBeChecked();
  await expect(tail).toBeFocused();
  await expect(skills.locator('details')).toHaveAttribute('open', '');
  await page.getByRole('combobox', { name: 'Sort' }).selectOption('salary');
  await expect(page).toHaveURL(/sort=salary/);
  await expect(page.getByText(/Highest annual USD pay first/)).toBeVisible();
  await page.locator('[data-active-filter]').first().click();
  await expect(page).not.toHaveURL(/skill=/);
  await expect(page).toHaveURL(/sort=salary/);
});

test('directory: mobile sheet traps focus and holds every filter', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/jobs?country=US');
  await page.getByRole('button', { name: /^Filters/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Filters' });
  await expect(sheet.getByRole('radio', { name: /^Named only/ })).toBeVisible();
  await expect(sheet.getByLabel('Region')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close filters' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(sheet.getByRole('button', { name: /^Show / })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Close filters' })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('home leads with selected roles and its browse counts match the results', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#featured [data-job-row]')).toHaveCount(12);
  // Browse links lead to landing pages; each one opens by stating the same number the link showed.
  for (const prefix of ['/remote-jobs/', '/remote-jobs/in/']) {
    await page.goto('/');
    const link = page.locator(`[data-browse-sections] a[href^="${prefix}"]`).first();
    const count = await countIn(link);
    expect(count).toBeGreaterThan(0);
    await link.click();
    await expect(page.locator('[data-hub-page]')).toBeVisible();
    await expect(page.locator('[data-direct-answer]')).toContainText(count.toLocaleString('en-US'));
  }
  // No FAQ structured data on the home page.
  const html = await page.request.get('/').then((r) => r.text());
  expect(html).not.toContain('FAQPage');
});

test('job page: eligibility in words, distinct aside and the mobile apply bar', async ({
  page,
}) => {
  const { many } = await fixtures();
  test.skip(!many, 'no listing with a long country list in this snapshot');
  await page.goto(`/jobs/${many!.slug}`);
  const eligibility = page.locator('[data-eligibility]');
  await expect(eligibility).toContainText(/Show all \d+ countries/);
  // Country names, never bare ISO codes, in the eligibility rows.
  const text = await eligibility.locator('dd').first().innerText();
  expect(text).not.toMatch(/\b[A-Z]{2}, [A-Z]{2}\b/);
  await eligibility.getByText(/Show all \d+ countries/).click();
  await expect(eligibility.locator('details')).toHaveAttribute('open', '');
  const aside = page.getByRole('complementary', { name: 'About this listing' });
  await expect(aside.getByRole('heading', { name: 'About this listing' })).toBeVisible();
  await expect(aside.getByRole('heading', { name: 'Company' })).toBeVisible();
  await expect(aside.getByRole('heading', { name: 'Similar roles' })).toBeVisible();
  // The facts strip and the aside do not repeat each other's rows.
  await expect(page.locator('[data-key-facts]')).not.toContainText('Source');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.mouse.wheel(0, 1500);
  await expect(page.locator('[data-apply-panel] a[data-apply]')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('job page: duplicate and closed listings say so', async ({ page }) => {
  const { duplicate, archived } = await fixtures();
  if (duplicate) {
    await page.goto(`/jobs/${duplicate.slug}`);
    await expect(page.locator('[data-duplicate-notice]')).toContainText('Also listed on');
  }
  if (archived) {
    await page.goto(`/jobs/${archived.slug}`);
    await expect(page.locator('[data-archived-notice]')).toContainText('closed');
    await expect(page.locator('a[data-apply]')).toContainText('Check the original listing');
  }
});

test('saved jobs keep their logos and tolerate old records', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'savedJobs',
      JSON.stringify([
        {
          id: 'newrecord1',
          title: 'Platform engineer',
          company: 'Logo Co',
          url: 'https://example.com/a',
          companyLogo: 'https://example.com/logo.png',
          countries: ['DE', 'bad'],
          worldwide: 'yes',
        },
        { id: 'oldrecord1', title: 'Legacy role', company: 'Old Co', url: 'https://example.com/b' },
        {
          id: 'unsafe1',
          title: 'Unsafe logo',
          company: 'X',
          url: 'https://example.com/c',
          companyLogo: 'javascript:alert(1)',
        },
      ]),
    );
  });
  await page.route('https://example.com/logo.png', (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
        'base64',
      ),
    }),
  );
  await page.goto('/saved');
  const rows = page.locator('[data-job-row]');
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: 'Platform engineer' }).locator('img')).toHaveAttribute(
    'src',
    'https://example.com/logo.png',
  );
  await expect(
    rows.filter({ hasText: 'Legacy role' }).locator('[data-logo="monogram"]'),
  ).toHaveCount(1);
  await expect(rows.filter({ hasText: 'Unsafe logo' }).locator('img')).toHaveCount(0);
});

test('for-you page: every state', async ({ page }) => {
  await page.goto('/matches');
  await expect(page.getByRole('heading', { name: 'Start with one skill' })).toBeVisible();
  // Loading, then failure with a retry.
  let fail = true;
  await page.route('**/matches/jobs.json', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    if (fail) await route.fulfill({ status: 500, body: 'no' });
    else await route.continue();
  });
  await page.getByLabel('Add a skill', { exact: true }).fill('Python');
  await page.getByRole('button', { name: 'Add skill', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Finding jobs' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Listings didn’t load' })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  // Many matches: paged in steps.
  await expect(page.locator('[data-job-row]')).toHaveCount(12);
  await page.getByRole('button', { name: /^Show 12 more/ }).click();
  await expect(page.locator('[data-job-row]')).toHaveCount(24);
  // No matches.
  await page.getByRole('button', { name: 'Remove python' }).click();
  await page.getByLabel('Add a skill', { exact: true }).fill('zzqx-not-a-skill');
  await page.getByRole('button', { name: 'Add skill', exact: true }).click();
  await expect(page.locator('[data-matches-empty]')).toContainText('No matches for these skills');
});

test('404 page helps people continue', async ({ page }) => {
  const response = await page.goto('/this-page-does-not-exist');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This page isn’t here');
  await expect(page.locator('#not-found-search')).toBeVisible();
  await expect(page.getByRole('link', { name: /Jobs that state a salary/ })).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`changed screens pass automated accessibility checks (${colorScheme})`, async ({
    browser,
  }) => {
    const { many, duplicate } = await fixtures();
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    const urls = [
      '/',
      '/jobs?country=DE',
      '/jobs?skill=python&strict=1&region=europe&sort=salary',
      '/this-page-does-not-exist',
      ...(many ? [`/jobs/${many.slug}`] : []),
      ...(duplicate ? [`/jobs/${duplicate.slug}`] : []),
    ];
    for (const url of urls) {
      await page.goto(url);
      expect(await axe(page), `${url} (${colorScheme})`).toEqual([]);
    }
    // The open mobile sheet.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/jobs?country=DE');
    await page.getByRole('button', { name: /^Filters/ }).click();
    // Let the sheet finish its entrance so contrast is measured at full opacity.
    await page.waitForTimeout(500);
    expect(await axe(page), `filter sheet (${colorScheme})`).toEqual([]);
    await context.close();
  });
}

/** The number in the results heading ("1,234 jobs …"). */
async function resultCount(page: Page): Promise<number> {
  return Number((await page.locator('#results-heading strong').innerText()).replace(/,/g, ''));
}

test('directory: time zone filter, without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/jobs');
  const all = await resultCount(page);
  const option = page.locator('#job-tz option[value="5.5"]');
  await expect(option).toContainText('UTC+5:30');
  const optionCount = Number(/\(([\d,]+)\)/.exec(await option.innerText())![1].replace(/,/g, ''));
  await page.locator('#job-tz').selectOption('5.5');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/[?&]tz=5\.5/);
  // The option promised this many results, and listings that state no zones are still in.
  const withUnstated = await resultCount(page);
  expect(withUnstated).toBe(optionCount);
  expect(withUnstated).toBeLessThan(all);
  await expect(page.locator('[data-active-filter]')).toContainText('UTC+5:30');
  const html = await page.content();
  expect(html).toMatch(/name="robots" content="noindex/);

  const only = page
    .locator('[data-filter-group="tz_only"]')
    .getByRole('checkbox', { name: /^Only listings that state time zones/ });
  const onlyCount = await countIn(only.locator('xpath=..'));
  await only.check();
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/tz_only=1/);
  expect(await resultCount(page)).toBe(onlyCount);
  expect(onlyCount).toBeGreaterThan(0);
  expect(onlyCount).toBeLessThan(withUnstated);
  await expect(page.locator('[data-active-filter]')).toContainText('UTC+5:30, stated only');
  await context.close();
});

test('directory: the browser time zone is suggested, applied only when picked', async ({
  browser,
}) => {
  const context = await browser.newContext({ timezoneId: 'Asia/Kolkata' });
  const page = await context.newPage();
  await page.goto('/jobs');
  const suggestion = page.getByRole('button', { name: 'Use my time zone (UTC+5:30)' });
  await expect(suggestion).toBeVisible();
  await expect(page).not.toHaveURL(/tz=/);
  await expect(page.locator('#job-tz')).toHaveValue('');
  await suggestion.click();
  await expect(page).toHaveURL(/[?&]tz=5\.5/);
  await expect(page.locator('#job-tz')).toHaveValue('5.5');
  await expect(suggestion).toBeHidden();
  // The chip removes the filter again.
  await page.locator('[data-active-filter]').filter({ hasText: 'Time zone' }).click();
  await expect(page).not.toHaveURL(/tz=/);
  await context.close();
});

test('directory: the last picked country is suggested, applied only when picked', async ({
  browser,
}) => {
  // The time zone suggestion renders after hydration, so it shows the page is interactive
  // before any "nothing is offered" check, which would otherwise pass on the server HTML.
  const context = await browser.newContext({ timezoneId: 'Asia/Kolkata' });
  const page = await context.newPage();
  const hydrated = page.locator('[data-use-my-timezone]');
  const country = page.locator('#job-country');
  const suggestion = page.locator('[data-use-my-country]');
  const lastPicked = page.locator('#job-country optgroup[label="Last picked"]');
  await page.goto('/jobs');
  await expect(hydrated).toBeVisible();
  await expect(country).toHaveValue('');
  await expect(suggestion).toHaveCount(0);
  await expect(lastPicked).toHaveCount(0);

  // Picking a country remembers it; the next visit offers it without applying it.
  await country.selectOption('CA');
  await expect(page).toHaveURL(/[?&]country=CA/);
  await page.goto('/jobs');
  await expect(hydrated).toBeVisible();
  await expect(suggestion).toContainText('Use Canada again');
  await expect(lastPicked.locator('option[value="CA"]')).toHaveCount(1);
  await expect(page).not.toHaveURL(/country=/);
  await expect(country).toHaveValue('');
  // The count in "Use Canada again (1,234 jobs)" is the count the results then show.
  const offered = Number(
    /\(([\d,]+) jobs?\)/.exec(await suggestion.innerText())![1].replace(/,/g, ''),
  );
  await suggestion.click();
  await expect(page).toHaveURL(/[?&]country=CA/);
  await expect(country).toHaveValue('CA');
  await expect(suggestion).toHaveCount(0);
  // Focus stays in the filter panel instead of falling back to the page.
  await expect(page.locator('[data-filter-group="place"]')).toBeFocused();
  await expect.poll(() => resultCount(page)).toBe(offered);

  // A shared link with another country shows that country and doesn't change what's remembered.
  await page.goto('/jobs?country=DE');
  await expect(hydrated).toBeVisible();
  await expect(country).toHaveValue('DE');
  await expect(suggestion).toHaveCount(0);
  await page.goto('/jobs');
  await expect(suggestion).toContainText('Use Canada again');

  // Picking "Any country" forgets it.
  await page.goto('/jobs?country=CA');
  await expect(hydrated).toBeVisible();
  await country.selectOption('');
  await expect(page).not.toHaveURL(/country=/);
  await page.reload();
  await expect(hydrated).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('homeCountry'))).toBeNull();
  await expect(suggestion).toHaveCount(0);
  await context.close();
});

test('mobile RSS alerts follow applied filters and work without clipboard access', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined }),
  );
  await page.goto('/jobs?skill=python&salary=1&sort=company&page=2');
  await page.getByText('Get job alerts via RSS').click();
  const link = page.getByRole('link', { name: 'Open RSS feed' });
  await expect(link).toHaveAttribute('href', '/api/alerts?salary=1&skill=python');
  await page.getByRole('button', { name: 'Copy feed link' }).click();
  await expect(page.getByText('Copy the Open RSS feed link manually.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/jobs?source=Himalayas');
  await expect(page.getByText('Get job alerts via RSS')).toHaveCount(0);
});

test('touch screens: 16px form text (no iOS zoom) and 44px filter rows on a landscape iPad', async ({
  browser,
}) => {
  // Field, FilterGroup and JobsDirectory CSS: iOS Safari zooms into controls with text under
  // 16px, and wide layouts used to shrink rows to 34–36px even on touch.
  const measure = async (page: Page) => {
    await page.goto('/jobs');
    const sort = page.locator('select[name="sort"]');
    const option = page.locator('[data-filter-group="days"] label').first();
    const region = page.locator('#job-region');
    return {
      coarse: await page.evaluate(() => matchMedia('(any-pointer: coarse)').matches),
      sortFont: await sort.evaluate((el) => getComputedStyle(el).fontSize),
      sortHeight: (await sort.boundingBox())!.height,
      regionFont: await region.evaluate((el) => getComputedStyle(el).fontSize),
      optionHeight: (await option.boundingBox())!.height,
    };
  };
  const ipad = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    hasTouch: true,
    isMobile: true,
  });
  const touch = await measure(await ipad.newPage());
  expect(touch.coarse, 'touch emulation must report a coarse pointer').toBe(true);
  expect(touch.sortFont).toBe('16px');
  expect(touch.sortHeight).toBeGreaterThanOrEqual(44);
  expect(touch.regionFont).toBe('16px');
  expect(touch.optionHeight).toBeGreaterThanOrEqual(44);
  await ipad.close();

  // A mouse keeps the compact desktop style.
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const mouse = await measure(await desktop.newPage());
  expect(mouse.coarse).toBe(false);
  expect(mouse.sortFont).toBe('14px');
  expect(mouse.regionFont).toBe('14px');
  expect(mouse.optionHeight).toBeLessThan(44);
  await desktop.close();
});

test('opening a job shows a progress bar on the clicked row until the page arrives', async ({
  page,
}) => {
  // LinkPending.tsx: job links skip prefetching, so the click itself must show that it registered.
  await page.goto('/jobs');
  const row = page.locator('[data-job-row]').first();
  const href = await row.locator('h3 a').getAttribute('href');
  // A click before hydration is a plain page load with no client navigation to watch, so wait
  // until React has attached to the link (it adds `__reactProps$…` keys to hydrated elements).
  await page.waitForFunction(
    (link) => Object.keys(link!).some((key) => key.startsWith('__reactProps')),
    await row.locator('h3 a').elementHandle(),
  );
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  // Hold the client navigation's data request (Next sends an `rsc` header) for that job.
  await page.route(`**${href}*`, async (route) => {
    if (route.request().headers()['rsc']) await held;
    await route.continue();
  });
  const bar = row.locator('[data-link-pending]');
  await expect(bar).toHaveCount(0);
  await row.locator('h3 a').click();
  await expect(bar).toHaveCount(1);
  await expect(bar).toHaveCSS('opacity', '1');
  release();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  await expect(page.locator('h1')).toBeVisible();
});

test('directory: text typed while a filter loads is kept, and the sheet says it is updating', async ({
  page,
}) => {
  // JobsDirectory.tsx: when a filter's navigation landed, the search box used to roll back to the
  // text that navigation sent, losing anything typed while results were loading.
  await page.goto('/jobs');
  const search = page.locator('#job-search');
  await page.waitForFunction(
    (input) => Object.keys(input!).some((key) => key.startsWith('__reactProps')),
    await search.elementHandle(),
  );
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  // Hold the client navigation's data request (Next sends an `rsc` header) for /jobs.
  await page.route(
    (url) => url.pathname === '/jobs',
    async (route) => {
      if (route.request().headers()['rsc']) await held;
      await route.continue();
    },
  );
  const status = page.locator('[data-directory] p[role="status"]');
  // Mid-typing text ends in a space; the URL gets it trimmed, and the box must keep it anyway.
  await search.fill('react ');
  await page.locator('select[name="sort"]').selectOption('company');
  await expect(status).toHaveText('Updating results…');
  await expect(
    page.locator('[data-filter-panel] button', { hasText: 'Updating results…' }),
  ).toHaveCount(1);
  await search.pressSequentially('developer');
  release();
  await expect(page).toHaveURL(/[?&]q=react(&|$)/);
  await expect(page).toHaveURL(/[?&]sort=company(&|$)/);
  await expect(status).toHaveText('');
  await expect(search).toHaveValue('react developer');
  await expect(page.locator('[data-filter-panel] button', { hasText: /^Show / })).toHaveCount(1);
});

test('directory: minimum pay filter narrows to stated annual USD pay and shows a chip', async ({
  page,
}) => {
  await page.goto('/jobs');
  const group = page.locator('[data-filter-group="min_pay"]');
  await expect(group.getByRole('radio', { name: /^Any pay/ })).toBeChecked();
  const option = group.getByRole('radio', { name: /^\$100k\+/ });
  const expected = await countIn(option.locator('xpath=..'));
  expect(expected).toBeGreaterThan(0);
  await option.check();
  await expect(page).toHaveURL(/min_pay=100000/);
  await expect(option).toBeChecked();
  await expect(page.locator('#results-heading')).toContainText(expected.toLocaleString('en-US'));
  await expect(page.locator('[data-active-filter]')).toContainText('$100k+ USD a year');
  expect(await axe(page)).toEqual([]);
});
