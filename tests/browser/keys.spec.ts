import { expect, test } from '@playwright/test';

test('job list shortcuts: j/k move between jobs, s saves, o opens', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/jobs');
  const rows = page.locator('[data-job-keys] [data-job-row]');
  const link = (n: number) => rows.nth(n).locator('a[data-track-view]');
  // Retried until the page has hydrated and the handler is attached.
  await expect(async () => {
    await link(0).focus();
    await page.keyboard.press('j');
    await expect(link(1)).toBeFocused({ timeout: 500 });
  }).toPass();
  await page.keyboard.press('j');
  await expect(link(2)).toBeFocused();
  await page.keyboard.press('k');
  await expect(link(1)).toBeFocused();
  // k on the first row stays put instead of wrapping to the end.
  await link(0).focus();
  await page.keyboard.press('k');
  await expect(link(0)).toBeFocused();
  // s toggles the focused row's save button.
  const save = rows.nth(0).locator('[data-save-toggle]');
  await expect(save).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('s');
  await expect(save).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('s');
  await expect(save).toHaveAttribute('aria-pressed', 'false');
  // o opens the job.
  const href = await link(0).getAttribute('href');
  await page.keyboard.press('o');
  await expect(page).toHaveURL((url) => url.pathname === href);
});

test('job list shortcuts never fire while typing or once focus leaves the list', async ({
  page,
}) => {
  await page.goto('/jobs');
  const first = page.locator('[data-job-keys] [data-job-row] a[data-track-view]').first();
  const second = page.locator('[data-job-keys] [data-job-row] a[data-track-view]').nth(1);
  // Hydrated: the shortcut works from a row.
  await expect(async () => {
    await first.focus();
    await page.keyboard.press('j');
    await expect(second).toBeFocused({ timeout: 500 });
  }).toPass();
  // Typing in the search box types; nothing navigates.
  const search = page.getByRole('searchbox').first();
  await search.fill('');
  await search.press('j');
  await search.press('o');
  await expect(search).toHaveValue('jo');
  await expect(page).toHaveURL(/\/jobs$/);
  // Focus left the list: o does nothing.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('o');
  await expect(page).toHaveURL(/\/jobs$/);
});
