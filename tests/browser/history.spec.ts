import { expect, test } from '@playwright/test';

const DAY = 86_400_000;
// Days from DevJobs' first sighting to the source's date; the rules live in listingHistory()
// (src/components/jobs/format.ts, unit-tested in tests/history.test.ts). That module uses the
// `@/` path alias, which Playwright's loader can't resolve, so the gap is worked out here.
const gapDays = (job: { posted_at: string; firstSeenAt?: string }) =>
  (Date.parse(job.posted_at) - Date.parse(job.firstSeenAt ?? '')) / DAY;

test('a re-dated listing says when DevJobs first saw it', async ({ page }) => {
  const { getActiveJobs } = await import('../../src/shared/data');
  const live = getActiveJobs().filter((job) => !job.duplicateOf && !job.archived);
  const redated = live.find((job) => !job.dateKind && gapDays(job) >= 7);
  const fresh = live.find((job) => !(gapDays(job) >= 1));
  test.skip(!redated || !fresh, 'snapshot has no re-dated or no plain listing');
  await page.goto(`/jobs/${redated!.slug}`);
  const row = page.locator('[data-first-seen="redated"]');
  await expect(row).toContainText('First seen on DevJobs');
  await expect(row).toContainText('re-dated');
  await page.goto(`/jobs/${fresh!.slug}`);
  await expect(page.locator('[data-first-seen]')).toHaveCount(0);
});
