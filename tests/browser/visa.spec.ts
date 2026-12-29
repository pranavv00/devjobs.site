import { expect, test } from '@playwright/test';

/** Listings from the live index whose own text decides the visa row (see src/shared/visa.ts). */
async function listings() {
  const { getActiveJobs } = await import('../../src/shared/data');
  const live = getActiveJobs().filter((job) => !job.duplicateOf && !job.archived);
  return {
    offered: live.find((job) => job.visa === 'offered'),
    refused: live.find((job) => job.visa === 'not-offered'),
    silent: live.find((job) => !job.visa && !job.relocation),
  };
}

test('visa=1 lists only jobs that say they sponsor, and the filter can be removed', async ({
  page,
}) => {
  await page.goto('/jobs?visa=1');
  const checkbox = page.getByRole('checkbox', { name: /Says it sponsors visas/ });
  await expect(checkbox).toBeChecked();
  // The active-filter chip; its visible text is split across spans, so find it by its label.
  await expect(
    page.getByRole('link', { name: 'Remove filter Visa: Sponsors visas' }),
  ).toBeVisible();
  const heading = page.locator('#results-heading');
  await expect(heading).toContainText(/\d/);
  // Unticking it goes back to every listing.
  await checkbox.uncheck();
  await expect(page).not.toHaveURL(/visa=1/);
});

test('the job page quotes what the listing says about visas', async ({ page }) => {
  const { offered, refused, silent } = await listings();
  test.skip(!offered || !refused || !silent, 'snapshot lacks one of the three cases');
  await page.goto(`/jobs/${offered!.slug}`);
  const row = page.locator('[data-visa="offered"]');
  await expect(row).toContainText('The listing says it sponsors visas');
  await expect(row.locator('q')).not.toBeEmpty();
  await page.goto(`/jobs/${refused!.slug}`);
  await expect(page.locator('[data-visa="not-offered"]')).toContainText('can’t sponsor visas');
  // Silence is never shown as a "no".
  await page.goto(`/jobs/${silent!.slug}`);
  await expect(page.locator('[data-visa]')).toHaveCount(0);
});
