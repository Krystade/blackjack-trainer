import { test, expect, type Page } from '@playwright/test';
import { withSettings } from './helpers';

/** Owner 2026-12-28: the three learn modes, played through as a person would. */

const H17: Record<string, number> = {
  ins: 3, '16v10': 0, '15v10': 4, '12v3': 2, '12v2': 3, '9v2': 1, '9v7': 3, '10vA': 3, '10v10': 4,
  '12v4': 0, '13v2': -1, '12v5': -2, '13v3': -2, '12v6': -3, '16v9': 4, TTv5: 5, TTv6: 4,
};

async function open(page: Page, name: string) {
  await page.goto('/?e2e=1');
  await page.locator('.tab-bar').getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
}
const learn = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('bjtrainer.learn.v1') ?? '{}'));
/** Answers counted toward today's goal, and so the streak. */
const goalAnswers = (page: Page) =>
  page.evaluate(() => {
    const days = JSON.parse(localStorage.getItem('bjtrainer.progress.v1') ?? '{}').days ?? {};
    return (Object.values(days) as { answers: number }[]).reduce((n, d) => n + d.answers, 0);
  });
const seedLearn = (page: Page, blob: unknown) =>
  page.addInitScript((b) => { if (!localStorage.getItem('bjtrainer.learn.v1')) localStorage.setItem('bjtrainer.learn.v1', b); }, JSON.stringify(blob));

/** A tap right after a new question is taken for a double tap (answerBounce). */
const settle = (page: Page) => page.waitForTimeout(380);

async function walkAll(page: Page) {
  const w = page.getByTestId('learn-walk');
  for (let i = 0; i < 80 && (await w.count()) > 0; i += 1) {
    const go = w.locator('.learn-go');
    if (await go.count()) { await go.click(); continue; }
    const at = Number(await w.getAttribute('data-tc')) >= Number(await w.getAttribute('data-index'));
    const plays = await w.locator('[data-play]').evaluateAll((b) => b.map((x) => (x as HTMLElement).dataset.play!));
    // Above the index: the play that is not hit / decline; below zero indexes stand at and hit below, the same.
    const below = plays.includes('decline-insurance') ? 'decline-insurance' : plays.includes('hit') ? 'hit' : 'stand';
    await w.locator(`[data-play="${at ? plays.find((p) => p !== below) : below}"]`).click();
  }
}
async function recallAll(page: Page) {
  const ask = page.getByTestId('index-test-prompt');
  const pad = page.locator('.learn-pad');
  for (let i = 0; i < 30 && (await pad.count()) > 0; i += 1) {
    await settle(page);
    const id = (await ask.getAttribute('data-deviation-id'))!;
    await pad.locator(`[data-value="${H17[id]}"]`).click();
  }
}

test('a deviation lesson: see, walk, recall, mix, then the next lesson opens', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, 'Learn deviations');
  await expect(page.locator('[data-lesson="first"]')).toContainText('16 v 10?');
  await page.getByRole('button', { name: 'Start: First five' }).click();
  await expect(page.locator('.learn-see')).toHaveCount(5);
  await page.getByRole('button', { name: 'Next: walk the count' }).click();
  await walkAll(page);
  // Owner 2026-12-29: every count walked (three or more a hand) is an answer toward the streak.
  expect(await goalAnswers(page)).toBeGreaterThanOrEqual(15);

  // Step 3: a miss gives the reason and comes back; the copied answer earns no day.
  await expect(page.getByTestId('review-status')).toHaveText('Recall the number · 5 to go');
  await settle(page);
  const first = (await page.getByTestId('index-test-prompt').getAttribute('data-deviation-id'))!;
  await page.locator('.learn-pad [data-value="-3"]').click();
  await expect(page.getByTestId('learn-reason')).toContainText('10s');
  await expect(page.getByTestId('review-status')).toHaveText('Recall the number · 5 to go');
  await recallAll(page);
  const saved = await learn(page);
  expect(saved.steps.first).toBe(3);
  expect(Object.keys(saved.days)).toHaveLength(4);
  expect(Object.keys(saved.days).some((k) => k.startsWith(`${first}#`))).toBe(false);

  // Step 4: ten rights, two each.
  await expect(page.getByTestId('review-status')).toHaveText('Mix them · 10 right to go');
  const screen = page.locator('.drill-screen');
  for (let i = 0; i < 40 && (await page.getByTestId('learn-hub').count()) === 0; i += 1) {
    await settle(page);
    const c = (await screen.getAttribute('data-correct'))!;
    const name = c === 'take-insurance' ? 'Take insurance' : c === 'decline-insurance' ? 'Decline insurance' : c[0]!.toUpperCase() + c.slice(1);
    await page.locator('.action-bar').getByRole('button', { name, exact: true }).click();
  }
  await expect(page.getByRole('button', { name: 'Continue: Doubles, step 1' }).or(page.getByRole('button', { name: 'Start: Doubles' }))).toBeVisible();
  expect((await learn(page)).steps.first).toBe(4);
});

test('today’s review counts a day; three days and it is learned', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-28T12:00:00') });
  await seedLearn(page, { steps: { first: 4 }, days: { 'ins#3': ['2026-12-25', '2026-12-26'], '16v10#0': ['2026-12-28'] } });
  await page.clock.resume();
  await open(page, 'Learn deviations');
  // 16 v 10 was right today already.
  await page.getByRole('button', { name: 'Today’s review: 4 deviations' }).click();
  await recallAll(page);
  await expect(page.locator('[data-lesson="first"]')).toContainText('1 of 5 learned');
  await expect(page.getByRole('button', { name: /Today’s review/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Your chart' }).click();
  await expect(page.locator('.learn-chart [data-state="known"]')).toHaveText('+3');
  await expect(page.locator('.learn-chart [data-state="blank"]')).toHaveCount(12);
});

test('by dealer card fills the rows in; skipping 10s hides the splits', async ({ page }) => {
  await seedLearn(page, { steps: { first: 4 }, days: {} });
  await open(page, 'Learn deviations');
  await page.getByRole('button', { name: 'By dealer card' }).click();
  await expect(page.getByTestId('learn-dealer-rows').locator('[data-current]')).toHaveCount(1);
  await recallAll(page);
  await expect(page.locator('[data-lesson="high"]')).toContainText('10,10 v 5');
  await page.getByLabel('Skip splitting 10s').check();
  await expect(page.locator('[data-lesson="high"]')).not.toContainText('10,10');
});

test('undo in a recall puts the question and the day back', async ({ page }) => {
  await seedLearn(page, { steps: { first: 4 }, days: {} });
  await open(page, 'Learn deviations');
  await page.getByRole('button', { name: /Today’s review/ }).click();
  await settle(page);
  const id = (await page.getByTestId('index-test-prompt').getAttribute('data-deviation-id'))!;
  await page.locator(`.learn-pad [data-value="${H17[id]}"]`).click();
  await expect(page.getByTestId('review-status')).toContainText('4 to go');
  await page.locator('.hand-result-wrongtap').click();
  await expect(page.getByTestId('review-status')).toContainText('5 to go');
  await expect(page.getByTestId('index-test-prompt')).toHaveAttribute('data-deviation-id', id);
  expect(Object.values((await learn(page)).days).flat()).toEqual([]);
});

test('a saved "Learn by count" quiz opens on all indices', async ({ page }) => {
  await withSettings(page, { drill: { quizIndex: 'path' } });
  await open(page, 'Deviation quiz');
  await expect(page.locator('.quiz-index-select')).toHaveValue('all');
});

test('learn to count, start to finish', async ({ page }) => {
  await open(page, 'Learn to count');
  await page.getByRole('button', { name: 'Start: Card values' }).click();
  const tags = page.getByTestId('learn-tags');
  for (let i = 0; i < 60 && (await tags.count()) > 0; i += 1) await tags.locator(`[data-value="${await tags.getAttribute('data-net')}"]`).click();
  const tagged = await goalAnswers(page);
  expect(tagged).toBeGreaterThan(0);
  const run = page.getByTestId('learn-run');
  for (let r = 0; r < 4; r += 1) {
    await expect(run).toContainText(`Run ${r + 1} of 4`);
    for (let i = 0; i < 10; i += 1) await run.locator('.learn-go').click();
    await page.keyboard.type((await run.getAttribute('data-total'))!);
    await page.keyboard.press('Enter');
    await run.locator('.learn-go').click();
  }
  expect(await goalAnswers(page)).toBe(tagged + 4);
  await page.getByRole('button', { name: 'Go to the Count drill' }).click();
  await expect(page.locator('.drill-heading, .count-setup').first()).toBeVisible();
});

test('learn the true count, start to finish, with a miss explained', async ({ page }) => {
  await open(page, 'Learn the true count');
  await page.getByRole('button', { name: 'Start: Whole decks' }).click();
  const tc = page.getByTestId('learn-tc');
  await page.keyboard.type('99');
  await page.keyboard.press('Enter');
  await expect(tc.locator('.learn-note')).toContainText('No:');
  await expect(tc).toContainText('10 to go');
  expect(await goalAnswers(page)).toBe(1);
  for (let i = 0; i < 40 && (await tc.count()) > 0; i += 1) {
    await page.keyboard.type((await tc.getAttribute('data-answer'))!);
    await page.keyboard.press('Enter');
  }
  await expect(page.getByRole('button', { name: 'Go to the True count drill' })).toBeVisible();
});
