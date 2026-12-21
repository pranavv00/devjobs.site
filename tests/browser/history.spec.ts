import { expect, test } from '@playwright/test';

test('a re-dated listing says when DevJobs first saw it', async ({ page }) => {
  const { getActiveJobs } = await import('../../src/shared/data');
  const { listingHistory } = await import('../../src/components/jobs/format');
  const live = getActiveJobs().filter((job) => !job.duplicateOf && !job.archived);
  const redated = live.find((job) => listingHistory(job)?.redated && !job.dateKind);
  const fresh = live.find((job) => !listingHistory(job));
  test.skip(!redated || !fresh, 'snapshot has no re-dated or no plain listing');
  await page.goto(`/jobs/${redated!.slug}`);
  const row = page.locator('[data-first-seen="redated"]');
  await expect(row).toContainText('First seen on DevJobs');
  await expect(row).toContainText('re-dated');
  await page.goto(`/jobs/${fresh!.slug}`);
  await expect(page.locator('[data-first-seen]')).toHaveCount(0);
});
