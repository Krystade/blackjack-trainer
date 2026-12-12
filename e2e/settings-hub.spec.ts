import { test, expect, type Page } from '@playwright/test';
import { openHubGroup, openSettingsScreen, withProfile } from './helpers';

/**
 * Owner 2026-12-11 (settings hub): Settings is a grouped list with a summary
 * per group, each group a page of the real controls; profile groups save as
 * they change; search shows the matching controls themselves. (The tab
 * gears' deep links are in tab-settings.spec.ts.)
 */

test.use({ viewport: { width: 375, height: 812 } });

const storedProfile = (page: Page) =>
  page.evaluate(() => (JSON.parse(localStorage.getItem('bjtrainer.profiles.v1') ?? '[]') as Record<string, any>[])[0]!);

const GROUPS = ['counting', 'betting', 'rules', 'seats', 'checks', 'sound', 'car', 'drills', 'look', 'advanced'];

test('the list shows every group, each with a summary of what is set', async ({ page }) => {
  await withProfile(page, {
    name: 'Two Deck S17',
    rules: { decks: 2, s17: true, das: true, ls: false, rsa: false, bj65: false },
    tcRounding: 'floor',
  });
  await page.goto('/?e2e=1');
  await openSettingsScreen(page);

  await expect(page.getByTestId('hub-row-profile')).toContainText('Two Deck S17');
  for (const id of GROUPS) {
    await expect(page.getByTestId(`hub-row-${id}`)).toBeVisible();
    await expect(page.getByTestId(`hub-summary-${id}`)).not.toBeEmpty();
  }
  // Summaries come from the values, not fixed copy.
  await expect(page.getByTestId('hub-summary-rules')).toContainText('2 decks');
  await expect(page.getByTestId('hub-summary-rules')).toContainText('S17');
  await expect(page.getByTestId('hub-summary-counting')).toContainText('Floor');
});

test('a profile setting changed in its group saves at once, with no Save, and the summary follows', async ({ page }) => {
  await withProfile(page, { name: 'Live Save', tcRounding: 'floor' });
  await page.goto('/?e2e=1');
  await openSettingsScreen(page);
  const counting = await openHubGroup(page, 'counting');
  await expect(counting.getByTestId('hub-profile-note')).toContainText('Live Save');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);

  const row = counting.locator('.settings-row', { hasText: 'True count rounding' });
  await row.getByRole('button', { name: 'Round', exact: true }).click();
  await expect(row.getByRole('button', { name: 'Round', exact: true })).toHaveClass(/segmented-btn-active/);
  expect((await storedProfile(page)).tcRounding).toBe('round');

  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  await expect(page.getByTestId('hub-summary-counting')).toContainText('Round');
});

test('search "round" shows the real true count rounding control, and changing it there saves', async ({ page }) => {
  await withProfile(page, { name: 'Search Me', tcRounding: 'floor' });
  await page.goto('/?e2e=1');
  await openSettingsScreen(page);
  await page.getByLabel('Search settings').fill('round');

  await expect(page.getByTestId('hub-match-count')).toHaveText(/^\d+ match(es)?$/);
  const row = page.locator('.hub-results .settings-row', { hasText: 'True count rounding' });
  await expect(row).toBeVisible();
  // Under the match: the group and the profile it changes.
  await expect(row.locator('[data-hub-where]')).toHaveAttribute('data-hub-where', 'Counting · Search Me');
  // Non-matches are hidden: Sound's volume is not on screen.
  await expect(page.locator('.hub-results .settings-row', { hasText: /^Volume/ })).toBeHidden();
  // The match is marked for the accent highlight.
  expect(await page.evaluate(() => (CSS as any).highlights?.get('hub-match')?.size ?? 0)).toBeGreaterThan(0);

  await row.getByRole('button', { name: 'Truncate', exact: true }).click();
  await expect(row.getByRole('button', { name: 'Truncate', exact: true })).toHaveClass(/segmented-btn-active/);
  expect((await storedProfile(page)).tcRounding).toBe('truncate');
  // Still searching, still showing it.
  await expect(row).toBeVisible();
});

test('a search with no match says so, and clearing it brings the list back', async ({ page }) => {
  await page.goto('/?e2e=1');
  await openSettingsScreen(page);
  const box = page.getByLabel('Search settings');
  await box.fill('zzzz');
  await expect(page.getByTestId('hub-match-count')).toHaveText('No matches');
  await box.fill('');
  await expect(page.getByTestId('hub-row-counting')).toBeVisible();
});
