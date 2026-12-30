import { test, expect, type Page } from '@playwright/test';
import { withSettings } from './helpers';

const scopeChip = (page: Page, name: string) =>
  page.locator('.settings-row', { hasText: 'Hands' }).getByRole('button', { name, exact: true });

/** Home marks one current step, and its row opens the drill on what it is about. */
const current = (page: Page) => page.locator('.ladder-row[aria-current="step"]');

async function seedStats(page: import('@playwright/test').Page, cellStats: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  await page.addInitScript(([cs, ex]) => {
    if (window.localStorage.getItem('e2e.noReseed') === '1') return;
    window.localStorage.setItem('bjtrainer.stats.v1', JSON.stringify({ version: 1, cellStats: cs, ...ex }));
  }, [cellStats, extra] as const);
}

test('a fresh install is sent to basic strategy', async ({ page }) => {
  await page.goto('/?e2e=1');
  const card = current(page);
  await expect(card).toHaveAttribute('data-launch', 'flash');
  await expect(card).toContainText('Basic strategy');
  await expect(card).toContainText('0/3 categories on target');
  await card.click();
  await expect(page.locator('.tab-bar [aria-current="page"]')).toContainText('Drills');
  // The row opens the drill itself, not the picker.
  await expect(page.locator('.drill-heading')).toHaveText('Flashcards');
});

const STRONG = {
  'hard-16-v-10': { right: 30, wrong: 0, lastAt: '' },
  'soft-18-v-9': { right: 30, wrong: 0, lastAt: '' },
  'pair-8-v-A': { right: 30, wrong: 0, lastAt: '' },
};

test('without a sweep on record, Mastery is next', async ({ page }) => {
  await seedStats(page, STRONG);
  await page.goto('/?e2e=1');
  await expect(current(page)).toHaveAttribute('data-launch', 'mastery');
});

/* s02 (review) / B2: once every category meets the goal, the basic rung is a done row. */
test('once all three categories meet the goal, the basic rung is ticked', async ({ page }) => {
  await seedStats(page, STRONG);
  await page.goto('/?e2e=1');
  const card = current(page);
  await expect(card).toHaveAttribute('data-launch', 'mastery');
  await expect(page.locator('[data-rung="basic"]')).toHaveAttribute('data-state', 'done');
});

test('with a sweep on record, the next step moves past Mastery', async ({ page }) => {
  await seedStats(page, STRONG, { masterySweepsCompleted: 1 });
  await page.goto('/?e2e=1');
  await expect(current(page)).not.toHaveAttribute('data-launch', 'mastery');
});

/*
 * F21 / s01 / s07: the row opens the drill on what the step names -- the hand
 * type it is about, on the chart -- not on whatever scope or deck was saved
 * last. Hard and Soft are done here, so the step is about Pairs.
 */
test('the row opens Flashcards on the hand type the step names, on the chart deck', async ({ page }) => {
  await seedStats(page, {
    'hard-16-v-10': { right: 30, wrong: 0, lastAt: '' },
    'soft-18-v-9': { right: 30, wrong: 0, lastAt: '' },
  });
  await withSettings(page, {
    drill: { deck: 'custom', scopes: ['hard'], flashCategory: 'hard', custom: { tiers: {}, painted: {}, mix: { focus: 60, regular: 30, rare: 10 } } },
  });
  await page.goto('/?e2e=1');
  const card = current(page);
  await expect(card).toContainText('2/3 categories on target');
  await card.click();
  await expect(page.locator('.drill-heading')).toHaveText('Flashcards');
  await expect(scopeChip(page, 'Pairs')).toHaveAttribute('aria-pressed', 'true');
  await expect(scopeChip(page, 'Hard')).toHaveAttribute('aria-pressed', 'false');
  await expect(scopeChip(page, 'Soft')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('combobox', { name: 'Deck', exact: true })).toHaveValue('chart');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bjtrainer.settings.v1') ?? '{}').drill);
  expect(saved.deck).toBe('chart');
  expect(saved.scopes).toEqual(['pairs']);
});

test('the Mastery step sweeps the whole chart even after a Custom session', async ({ page }) => {
  await seedStats(page, STRONG);
  await withSettings(page, {
    drill: { deck: 'custom', scopes: ['soft'], flashCategory: 'soft', custom: { tiers: {}, painted: {}, mix: { focus: 60, regular: 30, rare: 10 } } },
  });
  await page.goto('/?e2e=1');
  const card = current(page);
  await expect(card).toHaveAttribute('data-launch', 'mastery');
  await card.click();
  await expect(page.getByTestId('mastery-progress')).toContainText('0 / 330 cleared');
});
