import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openHubGroup } from './helpers';

/**
 * F13 / s08: THE PROFILE EDITOR LOST UNSAVED EDITS ON A TAB TAP.
 *
 * Owner 2026-12-11 (settings hub): the edit form and its Save are gone. A
 * profile change saves as it is made, so a tab tap has nothing to lose and
 * nothing to ask about, and a new profile is the active one at once.
 */

const persistedNames = (page: Page) =>
  page.evaluate(() =>
    (JSON.parse(localStorage.getItem('bjtrainer.profiles.v1') ?? '[]') as { name: string }[]).map((p) => p.name),
  );

test('a profile edit is saved as typed: a tab tap keeps it and asks nothing', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/?e2e=1');
  await page.locator('.home-settings-btn').click();
  const rules = await openHubGroup(page, 'rules');
  let asked = false;
  page.on('dialog', (d) => {
    asked = true;
    void d.dismiss();
  });

  await rules.locator('.profile-text-input').first().fill('Keep me');
  await page.locator('.tab-bar').getByRole('button', { name: 'You' }).click();
  await expect(page.locator('.hub-page')).toHaveCount(0);
  expect(asked).toBe(false);
  expect(await persistedNames(page)).toContain('Keep me');
});

test('a new profile is the active one at once', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/?e2e=1');
  await page.locator('.home-profile-chip').click();
  await page.getByRole('button', { name: 'New profile', exact: true }).click();
  const rules = await openHubGroup(page, 'rules');
  await rules.locator('.profile-text-input').first().fill('Local 2D');
  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  await expect(page.getByTestId('hub-row-profile')).toContainText('Local 2D');
  await page.getByTestId('hub-row-profile').click();
  await expect(page.locator('.profile-row', { hasText: 'Local 2D' })).toHaveClass(/profile-row-active/);
  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Back to Home', exact: true }).click();
  await expect(page.locator('.home-profile-chip')).toContainText('Local 2D');
});
