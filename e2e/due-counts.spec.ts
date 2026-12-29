import { test, expect, type Page } from '@playwright/test';
import { generateAllCells } from '../src/drills/flashcards';
import { withProfile, withSettings } from './helpers';

/** Owner 2026-12-28: the due-for-review counts on Home and in the Drills list. */

test.use({ viewport: { width: 375, height: 812 } });

const CELLS = generateAllCells().map((c) => c.id);

async function seed(page: Page, cells: number, indexes: string[]) {
  await withSettings(page, {});
  await withProfile(page);
  await page.addInitScript(([flash, quiz]) => {
    const past = Date.now() - 86_400_000;
    const card = { box: 2, dueAt: past, lastSeenAt: past - 86_400_000, lapses: 0, reviews: 3 };
    const deck = (ids: readonly string[]) => JSON.stringify(Object.fromEntries(ids.map((id) => [id, card])));
    localStorage.setItem('bjtrainer.stats.v1', JSON.stringify({ version: 1, cellStats: { 'hard-16-v-10': { right: 3, wrong: 0, lastAt: new Date().toISOString() } } }));
    localStorage.setItem('bjtrainer.flashsr.v1', deck(flash));
    localStorage.setItem('bjtrainer.quizsr.v1', deck(quiz));
  }, [CELLS.slice(0, cells), indexes] as const);
  await page.goto('/?e2e=1');
}

test('Home and the Drills list show the same counts, below the Next step threshold', async ({ page }) => {
  await seed(page, 7, ['16v10', '12v3']);
  await expect(page.getByTestId('due-cells')).toHaveText('7 flashcards');
  await expect(page.getByTestId('due-indexes')).toHaveText('2 deviations');
  await expect(page.getByTestId('next-step-due')).toHaveText('7 flashcards · 2 deviations due');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await expect(page.getByTestId('drill-due-flash')).toHaveText('7 due');
  await expect(page.getByTestId('drill-due-quiz')).toHaveText('2 due');
  await expect(page.locator('.drills-nav-due')).toHaveCount(2);
});

test('each Home count starts a review of exactly those cards', async ({ page }) => {
  await seed(page, 7, ['16v10', '12v3']);
  await page.getByTestId('due-cells').click();
  await expect(page.locator('.drill-heading')).toHaveText('Review · 7 due');
  await expect(page.getByText('7 cells due · 7 left')).toBeVisible();
});

test('the deviations count opens the quiz', async ({ page }) => {
  await seed(page, 0, ['16v10']);
  await expect(page.getByTestId('due-cells')).toHaveCount(0);
  await expect(page.getByTestId('due-indexes')).toHaveText('1 deviation');
  await page.getByTestId('due-indexes').click();
  await expect(page.locator('.drill-heading')).toHaveText('Review · 1 due');
});

test('nothing due: Home says so and the Drills list stays plain', async ({ page }) => {
  await seed(page, 0, []);
  await expect(page.getByTestId('due-row')).toContainText('None right now');
  await expect(page.getByTestId('next-step-due')).toHaveCount(0);
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await expect(page.locator('.drills-nav-due')).toHaveCount(0);
});
