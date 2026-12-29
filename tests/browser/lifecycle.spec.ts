import { expect, test } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CLOSED_JOBS_DIR, type ClosedJob } from '../../src/shared/closed-jobs';

/** A live tombstone from the build the server is running (scripts/build-job-data.ts). */
function closedListing(): ClosedJob | undefined {
  for (const name of readdirSync(CLOSED_JOBS_DIR).sort()) {
    const records = JSON.parse(readFileSync(join(CLOSED_JOBS_DIR, name), 'utf8')) as Record<
      string,
      ClosedJob
    >;
    const job = Object.values(records).find(
      (item) => Date.parse(item.expiresAt) > Date.now() + 3_600_000,
    );
    if (job) return job;
  }
  return undefined;
}

test('a closed listing shows the closed page, noindex and no JobPosting', async ({ page }) => {
  const job = closedListing();
  test.skip(!job, 'this build holds no closed listing');
  const response = await page.goto(`/jobs/${job!.slug}`);
  expect(response?.status()).toBe(200);
  await expect(page.locator('[data-closed-notice]')).toContainText('This role has closed');
  await expect(page.locator('h1')).toHaveText(job!.title);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  const jsonLd = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(jsonLd.join('\n')).not.toContain('JobPosting');
  await expect(page.locator('[data-apply]')).toHaveCount(0);
  await expect(page.locator('#similar-open-roles')).toBeVisible();
});

test('a stale slug of a closed listing redirects to its canonical URL', async ({ request }) => {
  const job = closedListing();
  test.skip(!job, 'this build holds no closed listing');
  const response = await request.get(`/jobs/some-old-title-${job!.id}`, { maxRedirects: 0 });
  expect(response.status()).toBe(308);
  expect(response.headers()['location']).toContain(`/jobs/${job!.slug}`);
});

test('an unknown slug is a 404', async ({ request }) => {
  const response = await request.get('/jobs/no-such-role-at-anyone-0badf00d');
  expect(response.status()).toBe(404);
});

test('a 404 page has its own title and one consistent robots directive', async ({ page }) => {
  for (const path of ['/no-such-page', '/jobs/no-such-role-at-anyone-0badf00d']) {
    const response = await page.goto(path);
    expect(response!.status()).toBe(404);
    await expect(page).toHaveTitle(/^Page not found/);
    // Next adds `noindex` for 404s; the layout's `index, follow` must not sit beside it.
    const robots = await page
      .locator('meta[name="robots"]')
      .evaluateAll((tags) => tags.map((tag) => tag.getAttribute('content') ?? ''));
    expect(robots.length).toBeGreaterThan(0);
    expect(robots.every((content) => content.includes('noindex'))).toBe(true);
  }
});
