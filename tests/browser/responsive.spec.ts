import { expect, test } from '@playwright/test';

// Layout changes while a page is open: a tablet rotated, a window resized.

test('the filter sheet closes when the screen widens to the inline filter layout', async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 1180 }); // iPad Air, portrait
  await page.goto('/jobs');
  await page.getByRole('button', { name: /^Filters/ }).click();
  await expect(page.getByRole('dialog', { name: 'Filters' })).toBeVisible();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  // Rotated to landscape: from 64rem up the sheet's own close buttons are hidden.
  await page.setViewportSize({ width: 1180, height: 820 });
  await expect(page.getByRole('dialog', { name: 'Filters' })).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
  // Narrow again: the sheet stays closed until asked for.
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(page.getByRole('dialog', { name: 'Filters' })).toHaveCount(0);
});
