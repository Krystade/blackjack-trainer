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

// Owner 2026-12-12: a circled "i" on each group page's title and on the settings a
// beginner may not follow; the help that sat under a control is in its sheet.
test('every group page title opens a sheet about the group', async ({ page }) => {
  await page.goto('/?e2e=1');
  await openSettingsScreen(page);
  for (const id of GROUPS) {
    await openHubGroup(page, id as Parameters<typeof openHubGroup>[1]);
    const title = page.locator('.hub-topbar .settings-heading .term');
    const name = (await title.textContent())!.trim();
    await title.click();
    const sheet = page.getByTestId('glossary-sheet');
    await expect(sheet.locator('.bottom-sheet-title')).toHaveText(name);
    await expect(sheet.locator('.glossary-def')).not.toBeEmpty();
    await sheet.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  }
});

test('moved help is in the sheet, and a toggle row still flips from its switch', async ({ page }) => {
  await withProfile(page, { name: 'Info', tcRounding: 'floor', coverBets: false, betSpreadOn: true });
  await page.goto('/?e2e=1');
  await openSettingsScreen(page);
  const counting = await openHubGroup(page, 'counting');
  await expect(counting).not.toContainText('Match your book');
  await counting.locator('.term', { hasText: 'True count rounding' }).click();
  const sheet = page.getByTestId('glossary-sheet');
  await expect(sheet.locator('.glossary-note')).toContainText('Match your book');
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();

  const betting = await openHubGroup(page, 'betting');
  await expect(betting).not.toContainText('what gets counters noticed');
  const row = betting.locator('.settings-toggle-row', { hasText: 'Cover bets' });
  await row.locator('.term').click();
  await expect(sheet.locator('.glossary-def')).toContainText('what gets counters noticed');
  await expect(sheet.locator('.glossary-note')).toContainText('session report');
  // Opening the sheet did not flip the switch.
  await expect(row.locator('input[type="checkbox"]')).not.toBeChecked();
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await row.locator('input[type="checkbox"]').click();
  await expect(row.locator('input[type="checkbox"]')).toBeChecked();
  expect((await storedProfile(page)).coverBets).toBe(true);
});
