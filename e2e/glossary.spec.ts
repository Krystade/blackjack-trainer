import { test, expect, type Page } from '@playwright/test';
import { withProfile } from './helpers';

/**
 * T2-2B: the glossary. A word marked with a circled "i" opens a plain
 * definition in a sheet at the foot of the screen; one sheet at a time; Escape, the Close button or a
 * tap above the sheet closes it. Inside a settings toggle row the word opens
 * the sheet and does NOT flip the switch, while the rest of the row still
 * does.
 */

const sheet = (page: Page) => page.getByTestId('glossary-sheet');

async function openCharts(page: Page) {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Charts', exact: true }).click();
  await expect(page.locator('.charts-heading')).toHaveText('Strategy charts');
}

async function openProfileEditor(page: Page) {
  await page.goto('/?e2e=1');
  await page.locator('.home-profile-chip').click();
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  // Owner 2026-12-11 (settings hub): Edit opens Settings on the profile.
  await page.getByTestId('hub-row-rules').click();
}

test.use({ viewport: { width: 375, height: 812 } });

test('Charts: the ruleset line keeps its text, and S17 opens its definition at the foot of the screen', async ({
  page,
}) => {
  await withProfile(page, { rules: { decks: 2, s17: true, das: false, ls: false } });
  await openCharts(page);
  await expect(page.locator('.charts-ruleset')).toHaveText('2 decks · S17 · No DAS · No surrender');

  const word = page.locator('.charts-ruleset .term', { hasText: 'S17' });
  await expect(word).toHaveAttribute('aria-expanded', 'false');
  // Marked by a circled "i" and no underline; the "i" is not part of its name.
  await expect(page.getByRole('button', { name: 'S17', exact: true })).toHaveCount(1);
  expect(
    await word.evaluate((el) => ({
      badge: getComputedStyle(el, '::after').content,
      line: getComputedStyle(el).textDecorationLine,
    })),
  ).toEqual({ badge: '"i" / ""', line: 'none' });
  await word.click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).locator('.bottom-sheet-title')).toHaveText('S17 (dealer stands on soft 17)');
  await expect(word).toHaveAttribute('aria-expanded', 'true');

  // Docked at the bottom, fully on screen, Close reachable.
  const box = (await sheet(page).boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(812 + 0.5);
  expect(box.y).toBeGreaterThan(812 / 3);
  const close = sheet(page).getByRole('button', { name: 'Close', exact: true });
  await expect(close).toBeInViewport({ ratio: 1 });

  await close.click();
  await expect(sheet(page)).toHaveCount(0);

  // The next word opens its own sheet; there is only ever one.
  await page.locator('.charts-ruleset .term', { hasText: 'No DAS' }).click();
  await expect(sheet(page)).toHaveCount(1);
  await expect(sheet(page).locator('.bottom-sheet-title')).toHaveText('DAS (double after split)');
});

test('Charts: Escape closes and gives focus back to the word; a tap above the sheet closes it', async ({ page }) => {
  await withProfile(page);
  await openCharts(page);
  const fab4 = page.locator('.index-group[data-group="illustrious"] .index-group-title .term');
  await fab4.click();
  await expect(sheet(page).locator('.bottom-sheet-title')).toHaveText('Illustrious 18');
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(fab4).toBeFocused();
  // Escape went to the sheet, not to the screen behind it.
  await expect(page.locator('.charts-heading')).toBeVisible();

  await fab4.click();
  await expect(sheet(page)).toBeVisible();
  await page.mouse.click(187, 60);
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.locator('.charts-heading')).toBeVisible();
});

test('Profile editor: the name in a toggle row opens the sheet without flipping the switch; the rest of the row still flips it', async ({
  page,
}) => {
  await withProfile(page, { rules: { das: true } });
  await openProfileEditor(page);
  const row = page.locator('.settings-toggle-row', { hasText: 'Double after split (DAS)' });
  const box = row.locator('input.settings-toggle');
  await expect(box).toBeChecked();

  await row.locator('.term').click();
  await expect(sheet(page).locator('.bottom-sheet-title')).toHaveText('DAS (double after split)');
  await expect(box).toBeChecked();
  await sheet(page).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(box).toBeChecked();

  // Owner 2026-12-12: the whole name is the word now (its circled "i" after it); the
  // rest of the row, the gap before the switch, is still the switch's label.
  const rowBox = (await row.boundingBox())!;
  const wordBox = (await row.locator('.term').boundingBox())!;
  const gapX = (wordBox.x + wordBox.width + rowBox.x + rowBox.width - 60) / 2 - rowBox.x;
  expect(gapX).toBeGreaterThan(wordBox.x + wordBox.width - rowBox.x + 8);
  await row.click({ position: { x: gapX, y: rowBox.height / 2 } });
  await expect(box).not.toBeChecked();
  await expect(sheet(page)).toHaveCount(0);
});

test('Flashcards: the rules chip opens its term, and a key typed in the sheet is not graded as an answer', async ({
  page,
}) => {
  await withProfile(page);
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  const chip = page.getByTestId('rules-chip').locator('.term').first();
  await chip.click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).locator('.bottom-sheet-title')).toHaveText(/^(Surrender|Double)$/);

  for (const k of ['h', 's', 'd', '1', '2']) await page.keyboard.press(k);
  await expect(page.locator('[data-testid="result-strip"] .hand-result')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  // Still on the drill, still unanswered.
  await expect(page.getByRole('button', { name: 'Hit', exact: true })).toBeEnabled();
  await expect(page.locator('[data-testid="result-strip"] .hand-result')).toHaveCount(0);
});

test('Home: the Next step copy and the welcome carry tappable words', async ({ page }) => {
  await page.goto('/?e2e=1');
  await expect(page.locator('.home-screen')).toBeVisible();
  await expect(page.locator('.next-step-title')).toHaveText('Learn basic strategy');
  await page.locator('.next-step-title .term').click();
  await expect(sheet(page).locator('.bottom-sheet-title')).toHaveText('Basic strategy');
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);

  const words = page.getByTestId('welcome-words');
  await expect(words).toHaveText('New words? Tap one: basic strategy, counting, deviations.');
  await words.locator('.term', { hasText: 'deviations' }).click();
  await expect(sheet(page)).toBeVisible();
  // Reading a word is not a welcome choice: the card stays.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('welcome-card')).toBeVisible();
});

test('Play gear: the What to check note opens its word over the sheet, and Escape closes only the word', async ({
  page,
}) => {
  await page.goto('/?seed=7&e2e=1');
  await page.locator('.tab-bar').getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Play settings' }).click();
  const gear = page.getByRole('dialog', { name: 'Play settings' });
  await gear.getByTestId('what-to-check-note').locator('.term').click();
  await expect(sheet(page).locator('.bottom-sheet-title')).toHaveText('Basic strategy');
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(gear).toBeVisible();
});
