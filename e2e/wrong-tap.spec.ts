import { test, expect, type Page } from '@playwright/test';
import { readStats, shownHandRightPlay, withSettings, withStats } from './helpers';
import { EMPTY_STATS } from '../src/store/types';

/**
 * #22 "Wrong tap": a miss on the B1 strip can be withdrawn until the next
 * answer. Withdrawing it must leave Stats and the spaced-repetition deck
 * exactly as they were before the answer (plus one misclick), and in mastery
 * put the run back where it was.
 *
 * Each hand drill is driven by answering the first enabled button until the
 * strip shows a miss. The state is read BEFORE every answer, so whichever
 * answer turns out to be the miss, its "before" is known exactly.
 */

async function openDrill(page: Page, name: string) {
  // A full blob from the start, so "before" is comparable even when the very
  // first answer is the miss.
  await withStats(page, EMPTY_STATS as unknown as Record<string, unknown>);
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
}

async function snapshot(page: Page, srKeys: string[]) {
  return page.evaluate((keys) => {
    const read = (k: string) => {
      const raw = window.localStorage.getItem(k);
      return raw ? (JSON.parse(raw) as unknown) : null;
    };
    // An SR deck nobody has written yet and an empty one are the same deck.
    return { stats: read('bjtrainer.stats.v1'), sr: keys.map((k) => read(k) ?? {}) };
  }, srKeys);
}

/** The item on screen: its SR key (e2e only) and the hand as drawn. */
async function shownItem(page: Page) {
  return page.evaluate(() => ({
    key: document.querySelector('[data-item-key]')?.getAttribute('data-item-key') ?? null,
    hand: document.querySelector('.hands-row')?.textContent ?? document.querySelector('.quiz-insurance-prompt')?.textContent ?? null,
    up: document.querySelector('.dealer-area')?.textContent ?? null,
    tc: document.querySelector('.quiz-tc')?.textContent ?? null,
  }));
}

/** Answer with the first enabled button until a miss is on the strip; return
 *  the state as it was just before the miss, and the item that was missed. */
async function answerUntilMiss(page: Page, srKeys: string[]) {
  const strip = page.locator('[data-testid="result-strip"]');
  for (let i = 0; i < 40; i += 1) {
    const before = { ...(await snapshot(page, srKeys)), item: await shownItem(page) };
    const result = strip.locator('.hand-result');
    const prevId = (await result.count()) > 0 ? await result.getAttribute('data-result-id') : null;
    await page.locator('.action-bar button:not([disabled])').first().click();
    await expect(result).toHaveCount(1);
    if (prevId !== null) await expect(result).not.toHaveAttribute('data-result-id', prevId);
    if ((await strip.getAttribute('data-tone')) === 'miss') return before;
  }
  throw new Error('no miss in 40 answers');
}

for (const [drill, srKeys] of [
  ['Flashcards', ['bjtrainer.flashsr.v1']],
  ['Deviation quiz', ['bjtrainer.quizsr.v1']],
  ['Mixed', ['bjtrainer.flashsr.v1', 'bjtrainer.quizsr.v1']],
] as const) {
  test(`wrong tap (${drill}): the miss leaves Stats and the review deck as they were, and counts a misclick`, async ({ page }) => {
    await openDrill(page, drill);
    const before = await answerUntilMiss(page, [...srKeys]);

    const strip = page.locator('[data-testid="result-strip"]');
    await strip.getByRole('button', { name: 'Wrong tap', exact: true }).click();
    await expect(strip.getByTestId('hand-result-undone')).toContainText('Not counted:');
    await expect(strip.getByRole('button', { name: 'Wrong tap' })).toHaveCount(0);

    const after = await snapshot(page, [...srKeys]);
    const beforeStats = (before.stats ?? {}) as Record<string, unknown>;
    expect(after.sr).toEqual(before.sr);
    expect(after.stats).toEqual({ ...beforeStats, misclicks: ((beforeStats.misclicks as number) ?? 0) + 1 });
    // Spec 2026-12-12 §7: Anki returns you to the card -- the same one is asked again.
    expect(await shownItem(page)).toEqual(before.item);
  });
}

test('undo is offered only until the next answer; a correct strip offers "Undo" and it leaves no misclick', async ({ page }) => {
  await openDrill(page, 'Flashcards');
  await answerUntilMiss(page, []);
  const strip = page.locator('[data-testid="result-strip"]');
  await expect(strip.getByRole('button', { name: 'Wrong tap' })).toHaveCount(1);

  // A CORRECT strip carries "Undo", and the miss before it can no longer be
  // withdrawn. Answer the shown hand's basic-strategy play.
  const before = { ...(await snapshot(page, ['bjtrainer.flashsr.v1'])), item: await shownItem(page) };
  const prevId = await strip.locator('.hand-result').getAttribute('data-result-id');
  await page.locator('.action-bar button.action-btn', { hasText: await shownHandRightPlay(page) }).click();
  await expect(strip.locator('.hand-result')).not.toHaveAttribute('data-result-id', prevId!);
  await expect(strip).toHaveAttribute('data-tone', 'ok');
  await expect(strip.getByRole('button', { name: 'Wrong tap' })).toHaveCount(0);
  // The text fades after 2.5s; a mis-tap noticed later can still be undone.
  await expect(strip).toHaveClass(/result-strip--faded-keep/);
  await expect(strip.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();

  await strip.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(strip.getByTestId('hand-result-undone')).toContainText('Not counted:');
  await expect(strip.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  const after = await snapshot(page, ['bjtrainer.flashsr.v1']);
  expect(after.sr).toEqual(before.sr);
  expect(after.stats).toEqual(before.stats);
  expect(await shownItem(page)).toEqual(before.item);
});

test('eyes-free: a two-finger tap on the blind pad undoes the last answer and asks that card again', async ({ page }) => {
  await withStats(page, EMPTY_STATS as unknown as Record<string, unknown>);
  await withSettings(page, { audio: { enabled: true, answerPauseMs: 0 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await page.getByLabel('Eyes-free audio').check();
  const pad = page.locator('.zone-pad');
  await expect(page.locator('.zone-pad-quadrants')).toBeVisible();

  const before = { ...(await snapshot(page, ['bjtrainer.flashsr.v1'])), item: await shownItem(page) };
  // Hit (top-left quadrant), right or wrong; the auto-advance then deals the next card.
  let box = (await pad.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.1, box.y + box.height * 0.1);
  await expect.poll(async () => (await snapshot(page, ['bjtrainer.flashsr.v1'])).sr).not.toEqual(before.sr);
  // Past the spoken correction to the next card, where the pad is back.
  await page.locator('.drill-next-btn').click();
  await expect(page.locator('.zone-pad-quadrants')).toBeVisible();
  expect(await shownItem(page)).not.toEqual(before.item);

  box = (await pad.boundingBox())!;
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 4, bubbles: true, isPrimary: false };
  await pad.dispatchEvent('pointerdown', { ...at, pointerId: 11, isPrimary: true });
  await pad.dispatchEvent('pointerdown', { ...at, pointerId: 12 });
  await pad.dispatchEvent('pointerup', { ...at, pointerId: 12 });
  await pad.dispatchEvent('pointerup', { ...at, pointerId: 11, isPrimary: true });

  await expect.poll(async () => (await snapshot(page, ['bjtrainer.flashsr.v1'])).sr).toEqual(before.sr);
  expect(await shownItem(page)).toEqual(before.item);
  const stats = (await snapshot(page, [])).stats as Record<string, unknown>;
  const beforeStats = before.stats as Record<string, unknown>;
  expect({ ...stats, misclicks: undefined }).toEqual({ ...beforeStats, misclicks: undefined });
});

test('wrong tap (mastery): the run goes back to where it was, the same hand returns, Stats show the misclick', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('bjtrainer.masteryrun.v1', JSON.stringify({ scope: 'all', seed: 12345, index: 110 }));
  });
  await openDrill(page, 'Mastery challenge');
  const progress = page.locator('[data-testid="mastery-progress"]');
  await expect(progress).toContainText('110 / 330 cleared');
  const before = await readStats(page);

  // Stand on 4,4 v 4 is wrong under every rule set (see mastery-challenge.spec #10).
  await page.locator('.action-bar button.action-btn', { hasText: 'Stand' }).click();
  await expect(progress).toContainText('0 / 330 cleared');

  const strip = page.locator('[data-testid="result-strip"]');
  await strip.getByRole('button', { name: 'Wrong tap', exact: true }).click();
  await expect(progress).toContainText('110 / 330 cleared');
  await expect(strip.getByTestId('hand-result-undone')).toHaveText('Not counted: 4,4 v 4');
  await expect(page.locator('.hands-row .card-rank')).toHaveText(['4', '4']);
  await expect(page.locator('.dealer-area .card-rank')).toHaveText(['4']);

  const after = await readStats(page);
  expect(after).toEqual({ ...(before ?? {}), misclicks: 1 });

  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.locator('.tab-bar').getByRole('button', { name: 'Home', exact: true }).click();
  await page.locator('.home-stats-link').click();
  await expect(page.getByTestId('stats-misclicks')).toContainText('1');
});
