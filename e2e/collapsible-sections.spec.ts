import { test, expect, type Page } from '@playwright/test';

/**
 * Settings, Stats and the profiles stay short at 375x812 (an iPhone 13 mini):
 * those screens once measured 4085px, 2470px and 2084px -- five, three and
 * two and a half full screens. Owner 2026-12-11 (settings hub): Settings is
 * a list of groups, each a page of its own; what still folds is Advanced's
 * rarely-opened sections.
 *
 * EVERY TEST HERE LOADS WITHOUT `?e2e=1`, on purpose. That flag forces every
 * section open so the feature specs can go on clicking the controls they are
 * actually about (see ui/components/CollapsibleSection.tsx). The cost of that
 * shortcut is that no other spec can catch a control stranded behind a closed
 * section. This file is the one that pays it back, so it must see the screen
 * the way a real visitor does.
 */

const MINI = { width: 375, height: 812 };

test.use({ viewport: MINI });

async function pageHeight(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollHeight);
}

async function openSettings(page: Page, query = '') {
  await page.goto(`/${query}`);
  await page.getByRole('button', { name: 'Settings' }).first().click();
  await expect(page.locator('.hub-home')).toBeVisible();
}

async function openAdvanced(page: Page, query = '') {
  await openSettings(page, query);
  await page.getByTestId('hub-row-advanced').click();
  await expect(page.locator('.settings-heading')).toHaveText('Advanced');
}

test('Settings opens as a short list of groups, not five screens', async ({ page }) => {
  await openSettings(page);
  // 812 * 2 is a generous ceiling: it was 4085.
  expect(await pageHeight(page)).toBeLessThan(MINI.height * 2);
  // Short because the content is a tap away, not because it is gone: the
  // profile row, ten groups and the Test kit.
  await expect(page.locator('.hub-home .hub-row')).toHaveCount(12);
});

test('the groups come in order: the profile, its five, the app four, then Advanced and the Test kit', async ({ page }) => {
  await openSettings(page);
  await expect(page.locator('.hub-home .hub-row-name')).toHaveText([
    /./, // the active profile's name
    'Counting',
    'Betting & bankroll',
    'Table rules',
    'Seats & dealer',
    'What Play checks',
    'Sound & voice',
    'Car & wheel',
    'Drills',
    'Look & feel',
    'Advanced',
    'Test kit',
  ]);
});

test('a collapsed section genuinely hides its content, and the summary reveals it', async ({ page }) => {
  await openAdvanced(page);
  const detail = page.locator('details.settings-section', { hasText: 'Tests' }).first();
  const body = detail.locator('.settings-section-body');

  // Closed: not merely short -- not visible. (A CSS `display` that overrode the
  // UA's hiding would leave this visible while still looking collapsed.)
  await expect(body).toBeHidden();

  await detail.locator('summary').click();
  await expect(body).toBeVisible();
  await expect(page.getByTestId('settings-testkit-open')).toBeVisible();

  // ...and closes again, so the control is a toggle rather than a one-way door.
  await detail.locator('summary').click();
  await expect(body).toBeHidden();
});

test("Advanced's sections start closed, in order", async ({ page }) => {
  await openAdvanced(page);
  await expect(page.locator('details.settings-section > summary')).toHaveText([
    'Tests',
    'Teach it your words',
    'Diagnostic log',
    /^Offline/,
  ]);
  for (const d of await page.locator('details.settings-section').all()) await expect(d).not.toHaveAttribute('open', '');
});

test('opening a section makes the page taller -- the height win is real, not clipping', async ({ page }) => {
  await openAdvanced(page);
  const before = await pageHeight(page);
  for (const d of await page.locator('details.settings-section').all()) await d.locator('> summary').click();
  // If the collapsed page were short because an ancestor clipped it, expanding
  // everything would not move scrollHeight.
  expect(await pageHeight(page)).toBeGreaterThan(before * 1.5);
});

test('Stats collapses too, and the profiles list is short', async ({ page }) => {
  await page.goto('/');
  await page.locator('.home-stats-link').click();
  // Wave O: lazy screens mount a moment after the click.
  await expect(page.locator('details.stats-section').first()).toBeVisible();
  expect(await pageHeight(page)).toBeLessThan(MINI.height * 2);
  expect(await page.locator('details.stats-section').count()).toBeGreaterThan(5);

  await page.goto('/');
  await page.locator('.home-profile-chip').click();
  await expect(page.locator('.profile-row')).toHaveCount(1);
  expect(await pageHeight(page)).toBeLessThan(MINI.height * 2);
});

test('the e2e flag forces sections open, which is what the other specs rely on', async ({ page }) => {
  // Guards the shortcut itself: if this stops working, many specs start
  // failing for a reason that has nothing to do with what they test.
  await openAdvanced(page, '?e2e=1');
  const detail = page.locator('details.settings-section', { hasText: 'Tests' }).first();
  await expect(detail.locator('.settings-section-body')).toBeVisible();
});
