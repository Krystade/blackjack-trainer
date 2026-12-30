import { test, expect, type Page } from '@playwright/test';
import { answerAndReadStrip, shot, withSettings, withStats, readStats, goHomeAndNavigate, openCountOptions, submitZero } from './helpers';

/**
 * The feedback strip, with the spaced-repetition due time masked out.
 *
 * Several tests below prove that a keyboard answer and a click take the same
 * path by diffing the whole strip between two runs of the identical card.
 * The strip carries the card's SR line, which reads "due in 24h" on one side
 * of the twenty-four hour boundary and "due in 1 day" on the other -- and the
 * two runs render seconds apart, so the comparison failed on a clock rather
 * than on anything about keyboards. Everything else is still compared
 * character for character.
 */
async function stripText(page: Page): Promise<string> {
  return (await page.locator('.message-strip').innerText()).replace(
    /You'll see this again[^\n]*/g,
    "You'll see this again <time>",
  );
}


const SPEED_TIERS = ['Learning', 'Table-ready', 'Pro', 'Expert'];

/**
 * T0 gaps #14-23 (docs/research/2026-07-26-test-coverage-matrix.md §3): drill
 * sub-modes and keyboard-input parity that the original per-feature specs
 * above never drove. These three helpers mirror e2e/audio.spec.ts's
 * `__speechLog`/settings-readback idioms locally (e2e/helpers.ts is for
 * cross-suite reuse only) rather than importing from that spec file.
 */
declare global {
  interface Window {
    __speechLog?: string[];
  }
}

async function readSpeechLog(page: Page): Promise<string[]> {
  return page.evaluate(() => window.__speechLog ?? []);
}

/** Polls `window.__speechLog` until some entry matches `re`, or times out --
 * see audio.spec.ts's identical helper for why this is a poll, not a single
 * read (narration is paced by an async effect, even at 0ms configured pace). */
async function waitForSpeechLogMatch(page: Page, re: RegExp, timeoutMs = 10_000): Promise<void> {
  await page.waitForFunction(
    (source) => {
      const log = (window as unknown as { __speechLog?: string[] }).__speechLog;
      if (!log) return false;
      const regex = new RegExp(source);
      return log.some((l) => regex.test(l));
    },
    re.source,
    { timeout: timeoutMs },
  );
}

/**
 * Read back the persisted settings blob (`bjtrainer.settings.v1`) WITHOUT
 * navigating -- per the known trap, `withSettings`'s `page.addInitScript`
 * re-seeds this key on every navigation/reload, so a real (post-toggle) value
 * can only be read reliably by evaluating the live page's localStorage in
 * place, never after a reload.
 */
async function readSettings(page: Page): Promise<Record<string, unknown> | null> {
  return page.evaluate(() => {
    const json = window.localStorage.getItem('bjtrainer.settings.v1');
    return json ? (JSON.parse(json) as Record<string, unknown>) : null;
  });
}

test('count drill: flash 4 cards fast, submit RC, see result', async ({ page }) => {
  await withSettings(page, { drill: { countIntervalMs: 300, countLengthCards: 4, countGroup: 1 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await expect(page.locator('.drills-title')).toHaveText('Drills');
  await shot(page, '12-drills-picker');

  await page.getByRole('button', { name: 'Count drill', exact: true }).click();

  await openCountOptions(page);
  await expect(page.locator('.count-setup')).toBeVisible();
  await shot(page, '13-count-drill-setup');

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.count-flash-area')).toBeVisible();
  await shot(page, '14-count-drill-flashing');

  await expect(page.locator('.numpad')).toBeVisible({ timeout: 10_000 });
  await shot(page, '15-count-drill-answering');

  await page.locator('.numpad-btn', { hasText: /^3$/ }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();

  await expect(page.locator('.drill-result')).toBeVisible();
  await expect(page.locator('.result-correct, .result-wrong')).toBeVisible();
  await shot(page, '16-count-drill-result');

  await page.getByRole('button', { name: 'Back', exact: true }).click(); // E5: the result's one exit is the top bar's Back
  await expect(page.locator('.drills-picker')).toBeVisible();
});

/* R8/CM#1: the adversarial "Count bias" control clusters same-sign cards so */
/* the count runs through zero. This asserts the control persists the setting */
/* AND that a biased shoe drills end-to-end to a graded result (the setting   */
/* actually reaches makeCountDrill; the biasing MECHANIC is proven exactly in */
/* src/drills/countDrill.test.ts). */
test('count drill: Count bias control persists and a biased shoe drills to a graded result', async ({
  page,
}) => {
  await withSettings(page, { drill: { countIntervalMs: 200, countLengthCards: 6, countGroup: 1 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);
  await expect(page.locator('.count-setup')).toBeVisible();

  // Default is None; switch to Neg-first via the setup control.
  const biasRow = page.locator('.settings-row', { hasText: 'Count bias' });
  await expect(biasRow.getByRole('button', { name: 'None', exact: true })).toHaveClass(/segmented-btn-active/);
  await biasRow.getByRole('button', { name: 'Neg-first', exact: true }).click();
  await expect(biasRow.getByRole('button', { name: 'Neg-first', exact: true })).toHaveClass(
    /segmented-btn-active/,
  );
  const biasSettings = await readSettings(page);
  expect((biasSettings?.drill as { countBias?: string } | undefined)?.countBias).toBe('negative');

  // A biased run still reaches a normal graded finish (not stuck, not thrown).
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.count-flash-area')).toBeVisible();
  await expect(page.locator('.numpad')).toBeVisible({ timeout: 10_000 });
  await page.locator('.numpad-btn', { hasText: /^0$/ }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page.locator('.drill-result')).toBeVisible();
  await expect(page.locator('.result-correct, .result-wrong')).toBeVisible();
});

/**
 * Timed Challenge (speed ramp): a short deck + a fast (but floored) starting
 * pace keeps this deterministic and quick under `?e2e=1` (timers still run
 * for real there, they just aren't wall-clock-slow) -- 5 cards ramping down
 * from 300ms settle well within Playwright's default timeouts. Doesn't
 * assert on the exact tier (the drawn count/random RC entry make the
 * elapsed-time-driven tier non-deterministic across CI machines); asserts
 * the timed result block renders with a valid time, a benchmark-normalised
 * speed, and one of the four known tier labels.
 */
test('count drill: timed challenge auto-advances and reports elapsed time + speed tier', async ({ page }) => {
  await withSettings(page, {
    drill: { countLengthCards: 5, countGroup: 1, countTimedStartMs: 300 },
  });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);

  await page.getByLabel('Timed challenge (gets faster every card)').check();
  await expect(page.getByText('Starting pace')).toBeVisible();
  await shot(page, '59-timed-challenge-setup');

  await page.getByRole('button', { name: 'Start', exact: true }).click();

  // Auto-advances with no taps -- unlike manual mode, nothing here drives
  // the flash forward except the ramp effect itself.
  await expect(page.locator('.count-flash-area')).toBeVisible();
  await expect(page.locator('.count-timed-badge')).toBeVisible();
  await shot(page, '60-timed-challenge-flashing');

  await expect(page.locator('.numpad')).toBeVisible({ timeout: 10_000 });
  await page.locator('.numpad-btn', { hasText: /^3$/ }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();

  await expect(page.locator('.drill-result')).toBeVisible();
  await expect(page.locator('.timed-result')).toBeVisible();
  await shot(page, '61-timed-challenge-result');

  const time = await page.locator('.timed-result-time').innerText();
  expect(time).toMatch(/^\d+\.\ds$/);

  const spd = await page.locator('.timed-result-spd').innerText();
  expect(spd).toMatch(/^\d+\.\ds \/ deck$/);

  const tier = await page.locator('.timed-result-tier').innerText();
  expect(SPEED_TIERS).toContain(tier);

  await expect(page.locator('.timed-result-benchmark')).toContainText('table-ready');

  // Telemetry (docs/research/2026-07-21-priority-list.md item 8): a timed
  // run must persist to timedCount.history, and -- per the "do not
  // double-count" requirement -- must NOT also land in countDrill.history
  // (that section stays reserved for ordinary, non-timed runs).
  const stats = await readStats(page);
  const timedHistory = (stats?.timedCount as { history: unknown[] } | undefined)?.history ?? [];
  expect(timedHistory).toHaveLength(1);
  const timedEntry = timedHistory[0] as {
    cards: number;
    elapsedMs: number;
    secondsPerDeck: number;
    tier: string;
    correct: boolean;
  };
  expect(timedEntry.cards).toBe(5);
  expect(timedEntry.elapsedMs).toBeGreaterThan(0);
  expect(timedEntry.secondsPerDeck).toBeGreaterThan(0);
  expect(SPEED_TIERS.map((t) => t.toLowerCase())).toContain(timedEntry.tier);
  expect(typeof timedEntry.correct).toBe('boolean');
  const countDrillHistory = (stats?.countDrill as { history: unknown[] } | undefined)?.history ?? [];
  expect(countDrillHistory).toHaveLength(0);

  await page.getByRole('button', { name: 'Back', exact: true }).click(); // E5: the result's one exit is the top bar's Back
  await expect(page.locator('.drills-picker')).toBeVisible();
});

/**
 * R2 (docs/BACKLOG.md, accuracy-gated difficulty): with Adaptive difficulty
 * ON (the default), a history of accurate table-ready-tier runs should
 * unlock 'pro' and pace the NEXT run's ramp at pro's faster rate --
 * regardless of the configured "Starting pace" setting (2000ms/card here,
 * deliberately slow) and regardless of the un-earned 'learning' default a
 * fresh user would get. Proven two ways: the persisted history's new entry
 * records `attemptedTier: 'pro'`, and the run's measured elapsedMs is far
 * below what either the configured 2000ms/card or the learning-tier 900ms/
 * card pace would produce for 5 cards (~10000ms / ~4500ms respectively) --
 * pro's pace (drills/countSpeed.ts tierStartIntervalMs('pro') ~423ms/card)
 * finishes in ~2.1s.
 */
test('count drill: adaptive difficulty picks a faster start after a history of accurate runs', async ({
  page,
}) => {
  const accurateTableReadyRuns = Array.from({ length: 8 }, () => ({
    date: new Date().toISOString(),
    cards: 52,
    elapsedMs: 20_000,
    secondsPerDeck: 20,
    tier: 'table-ready',
    correct: true,
    attemptedTier: 'table-ready',
  }));
  await withStats(page, { timedCount: { history: accurateTableReadyRuns } });
  await withSettings(page, {
    drill: { countLengthCards: 5, countGroup: 1, countTimedStartMs: 2000 },
  });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);

  await page.getByLabel('Timed challenge (gets faster every card)').check();
  // Adaptive difficulty defaults to true -- left unchecked/untouched here to
  // exercise the shipped default rather than forcing it.
  await expect(page.getByLabel('Adaptive difficulty')).toBeChecked();
  await expect(page.locator('.count-toggle', { hasText: 'Adaptive difficulty' })).toContainText('(Pro, ');

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.count-flash-area')).toBeVisible();

  await expect(page.locator('.numpad')).toBeVisible({ timeout: 10_000 });
  await page.locator('.numpad-btn', { hasText: /^3$/ }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();

  await expect(page.locator('.drill-result')).toBeVisible();
  await expect(page.locator('.timed-result')).toBeVisible();

  const stats = await readStats(page);
  const timedHistory = (stats?.timedCount as { history: Record<string, unknown>[] } | undefined)?.history ?? [];
  expect(timedHistory).toHaveLength(9); // the 8 seeded + this run
  const newEntry = timedHistory[8]!;
  expect(newEntry.attemptedTier).toBe('pro');
  // Well under the learning-tier (900ms/card * 5 ~= 4500ms) and configured
  // (2000ms/card * 5 = 10000ms) baselines -- proves the FASTER, earned pace
  // was actually used, not just recorded.
  expect(newEntry.elapsedMs as number).toBeLessThan(3500);

  await expect(page.locator('.timed-result-gate')).toContainText('Unlocked: Pro');
});

/**
 * C2 (audit 2026-10-29): table-ready's pace used to round to 577 ms/card,
 * which is 30.004 s a deck -- 'learning' by classifySpeed -- so an adaptive
 * run at table-ready was filed as a learning run and pro was never offered.
 * The run must be recorded as the tier it was given.
 */
test('count drill: an adaptive run at table-ready is recorded as table-ready', async ({ page }) => {
  const heldLearningRuns = Array.from({ length: 8 }, () => ({
    date: new Date().toISOString(),
    cards: 52,
    elapsedMs: 40_000,
    secondsPerDeck: 40,
    tier: 'learning',
    correct: true,
    attemptedTier: 'learning',
  }));
  await withStats(page, { timedCount: { history: heldLearningRuns } });
  await withSettings(page, {
    drill: { countLengthCards: 5, countGroup: 1, countTimedStartMs: 2000 },
  });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);
  await page.getByLabel('Timed challenge (gets faster every card)').check();
  await expect(page.locator('.count-toggle', { hasText: 'Adaptive difficulty' })).toContainText('(Table-ready, ');

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.numpad')).toBeVisible({ timeout: 10_000 });
  await page.locator('.numpad-btn', { hasText: /^3$/ }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page.locator('.timed-result')).toBeVisible();

  const stats = await readStats(page);
  const timedHistory = (stats?.timedCount as { history: Record<string, unknown>[] } | undefined)?.history ?? [];
  expect(timedHistory).toHaveLength(9);
  expect(timedHistory[8]!.attemptedTier).toBe('table-ready');
});

test('true count drill: answering a question persists a trueCount history entry', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'True count drill', exact: true }).click();
  await expect(page.locator('.count-setup')).toBeVisible();

  expect(await readStats(page)).toBeNull(); // nothing persisted before the first attempt

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.numpad')).toBeVisible();

  // Submit a guess of 0 (typed: Wave A made an empty OK submit nothing) --
  // the point here is proving persistence happens, not exercising every
  // guess value.
  await submitZero(page);

  // #54: fast advance -- the B1 strip carries the result, no result screen.
  await expect(page.getByTestId('result-strip')).toBeVisible();
  await expect(page.locator('.drill-result')).toHaveCount(0);

  const stats = await readStats(page);
  const history = (stats?.trueCount as { history: unknown[] } | undefined)?.history ?? [];
  expect(history).toHaveLength(1);
  const entry = history[0] as {
    date: string;
    runningCount: number;
    decksRemaining: number;
    guess: number;
    correctTc: number;
    correct: boolean;
  };
  expect(entry.guess).toBe(0);
  expect(typeof entry.runningCount).toBe('number');
  expect(typeof entry.decksRemaining).toBe('number');
  expect(typeof entry.correctTc).toBe('number');
  expect(typeof entry.correct).toBe('boolean');
  // #54: graded against the profile's convention only (default floor), so
  // this is exact equality with the stated answer.
  expect(entry.correct).toBe(entry.guess === entry.correctTc);
  expect(new Date(entry.date).toString()).not.toBe('Invalid Date');
});

test('deck estimation drill: answering a question persists a deckEstimation history entry', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deck estimation', exact: true }).click();
  await expect(page.locator('.count-setup')).toBeVisible();

  expect(await readStats(page)).toBeNull(); // nothing persisted before the first attempt

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.deck-guess-grid')).toBeVisible();

  await page.locator('.deck-guess-btn').first().click();

  await expect(page.locator('.drill-result')).toBeVisible();
  await expect(page.locator('.result-correct, .result-wrong')).toBeVisible();

  const stats = await readStats(page);
  const history = (stats?.deckEstimation as { history: unknown[] } | undefined)?.history ?? [];
  expect(history).toHaveLength(1);
  const entry = history[0] as {
    date: string;
    actualDecks: number;
    guess: number;
    errorDecks: number;
    correct: boolean;
  };
  expect(entry.guess).toBe(0.5); // the first half-deck-stepped option
  expect(typeof entry.actualDecks).toBe('number');
  expect(entry.errorDecks).toBeCloseTo(Math.abs(entry.guess - entry.actualDecks), 10);
  expect(typeof entry.correct).toBe('boolean');
  expect(new Date(entry.date).toString()).not.toBe('Invalid Date');
});

test('flashcards: answer shows the result strip and the next card at once', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Flashcards');
  await shot(page, '17-flashcard-question');

  // B1: the answer deals the next card at once; the strip holds the
  // answered card's cell, and there is no Next to tap.
  await page.locator('.action-bar button.action-btn', { hasText: 'Stand' }).click();
  await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();
  await expect(page.locator('[data-testid="result-strip"] .hand-result')).toHaveAttribute('data-cell-id', /-v-/);
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await expect(page.locator('.action-bar button.action-btn', { hasText: 'Stand' })).toBeEnabled();
  await shot(page, '18-flashcard-feedback');
});

/**
 * R1 (docs/BACKLOG.md, decision-latency telemetry): answering a flashcard
 * must record a positive `elapsedMs` into stats.latencyHistory -- proof the
 * capture actually fires end-to-end (component mounts, prompt is shown,
 * `performance.now()` is read at draw time and again at grade time), not
 * just that the types compile. A tiny artificial delay before answering
 * guarantees elapsedMs is meaningfully > 0 rather than a flaky near-zero
 * timing race.
 */
test('flashcards: answering records a positive elapsedMs into stats.latencyHistory', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Flashcards');

  expect(await readStats(page)).toBeNull(); // nothing persisted before the first attempt

  await page.waitForTimeout(120); // ensure a non-trivial, deterministic elapsed time

  await page.locator('.action-bar button.action-btn', { hasText: 'Stand' }).click();
  await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();

  const stats = await readStats(page);
  const latencyHistory = (stats?.latencyHistory as { category: string; elapsedMs: number }[] | undefined) ?? [];
  expect(latencyHistory).toHaveLength(1);
  expect(latencyHistory[0]!.elapsedMs).toBeGreaterThan(0);
  expect(latencyHistory[0]!.elapsedMs).toBeGreaterThanOrEqual(100); // the waitForTimeout(120) floor, with slack
  expect(['hard', 'soft', 'pairs', 'surrender']).toContain(latencyHistory[0]!.category);
});

/**
 * R1 (docs/BACKLOG.md, decision-latency telemetry): the captured latency
 * must actually SURFACE on the Stats screen, next to that category's
 * existing accuracy -- not just sit unused in localStorage. Reads back
 * which category the answered card landed in (drawFlashcard's category is
 * seed-driven, so this doesn't pin a specific one) and checks that row's
 * median-decision figure is no longer the "no data" dash.
 */
test('flashcards: a graded answer surfaces a median decision time on the Stats screen', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Flashcards');

  await page.waitForTimeout(120);
  await page.locator('.action-bar button.action-btn', { hasText: 'Stand' }).click();
  await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();

  const stats = await readStats(page);
  const latencyHistory = (stats?.latencyHistory as { category: string; elapsedMs: number }[] | undefined) ?? [];
  expect(latencyHistory).toHaveLength(1);
  const category = latencyHistory[0]!.category;

  const CATEGORY_LABELS: Record<string, string> = {
    hard: 'Hard totals',
    soft: 'Soft totals',
    pairs: 'Pairs',
    surrender: 'Surrender',
  };

  await goHomeAndNavigate(page, '/?e2e=1', 'Stats');
  await expect(page.getByTestId('you-seg-stats')).toHaveAttribute('aria-selected', 'true');

  const row = page.locator('.category-row', { hasText: CATEGORY_LABELS[category] });
  await expect(row.locator('.category-latency')).not.toHaveText('—');
  await expect(row.locator('.category-latency')).toContainText('s');
});

/**
 * Keyboard input (operator request): pressing '2' must feed the exact same
 * handleAction the "Stand" ActionBar button calls -- not a parallel path
 * that merely looks similar. Proved by fixing Math.random (so the SAME
 * flashcard is drawn on both loads below) and diffing the full result --
 * feedback text AND persisted stats -- between a keyboard-driven answer and
 * a click-driven answer to the identical card.
 */
test('flashcards: pressing "2" answers Stand, grading identically to a click', async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 0.42;
  });

  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Flashcards');

  await page.keyboard.press('2');
  await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();
  const keyboardResult = await stripText(page);
  const keyboardStats = await readStats(page);

  // Reset both persisted stats and the flashcard weighting (which a wrong
  // answer would otherwise perturb) before replaying the identical seed via
  // a real click, so the two runs start from identical conditions.
  await page.evaluate(() => {
    window.localStorage.removeItem('bjtrainer.stats.v1');
    window.localStorage.removeItem('bjtrainer.flashsr.v1');
  });
  await page.reload();
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Flashcards');

  await page.locator('.action-bar button.action-btn', { hasText: 'Stand' }).click();
  await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();
  const clickResult = await stripText(page);
  const clickStats = await readStats(page);

  expect(keyboardResult).toBe(clickResult);

  // R1 (decision-latency telemetry): elapsedMs is real wall-clock time, so
  // the keyboard run and the click run will legitimately differ by a few ms
  // even for an "identical" answer -- that's not a grading divergence, it's
  // two separate button presses taking two separate amounts of time. Both
  // paths must still capture SOME positive latency (proving the shared
  // grade site fires either way); the grading-equivalence check below
  // normalizes elapsedMs out so it keeps comparing everything else
  // byte-for-byte, exactly as before this field existed.
  const keyboardLatency = (keyboardStats?.latencyHistory as { elapsedMs: number }[] | undefined) ?? [];
  const clickLatency = (clickStats?.latencyHistory as { elapsedMs: number }[] | undefined) ?? [];
  expect(keyboardLatency).toHaveLength(1);
  expect(clickLatency).toHaveLength(1);
  expect(keyboardLatency[0]!.elapsedMs).toBeGreaterThan(0);
  expect(clickLatency[0]!.elapsedMs).toBeGreaterThan(0);

  const normalizeLatency = (stats: Record<string, unknown> | null) => ({
    ...stats,
    latencyHistory: ((stats?.latencyHistory as { category: string; elapsedMs: number }[] | undefined) ?? []).map(
      (e) => ({ category: e.category, elapsedMs: 'NORMALIZED' }),
    ),
    // B3: per-cell stats stamp the wall-clock answer time, as latency does.
    cellStats: Object.fromEntries(
      Object.entries((stats?.cellStats as Record<string, { lastAt: string }> | undefined) ?? {}).map(([id, t]) => [
        id,
        { ...t, lastAt: 'NORMALIZED' },
      ]),
    ),
  });
  expect(normalizeLatency(keyboardStats)).toEqual(normalizeLatency(clickStats));
});

/**
 * Keyboard input (operator request): digits typed on the keyboard build the
 * SAME NumPad value the on-screen digit buttons build, and Enter calls the
 * same submit path as the OK button -- proved end-to-end by checking the
 * display echoes the typed digit and the result screen reflects the typed
 * value, exactly like e2e's existing tap-driven count-drill spec above.
 */
test('count drill: typed digit + Enter submits the running-count answer via keyboard', async ({ page }) => {
  await withSettings(page, { drill: { countIntervalMs: 300, countLengthCards: 4, countGroup: 1 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);
  await page.getByRole('button', { name: 'Start', exact: true }).click();

  await expect(page.locator('.numpad')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('3');
  await expect(page.locator('.numpad-display')).toHaveText('3');
  await page.keyboard.press('Enter');

  await expect(page.locator('.drill-result')).toBeVisible();
  await expect(page.locator('.result-correct, .result-wrong')).toBeVisible();
  await expect(page.locator('.result-detail')).toContainText('You entered 3');
});

/**
 * D1 part 2 (docs/BACKLOG.md, distraction training): the mid-drill
 * interruption generator (drills/distraction.ts, shipped part 1) actually
 * wired into the count drill. `distractionFreq: 'relentless'` fires on the
 * 3rd card shown (isDistractionPoint's fixed cadence -- deterministic given
 * only the index, no seed needed for WHEN it fires); `countLengthCards: 4`
 * makes that the ONLY interruption in the run (index 2 of 0..3), so the
 * stream resumes cleanly to a normal graded finish afterward. Math.random is
 * pinned (same idiom as the existing keyboard-vs-click parity test above)
 * purely so the whole run is fully reproducible, not because the trigger
 * itself needs a seed.
 *
 * Proves: the prompt appears mid-stream (not instead of the flash, not at
 * the start), answering it writes a distraction.history row with a real
 * elapsedMs, the stream resumes and reaches a normal graded result, and
 * countKept was back-filled to match the run's own final-count grade.
 */
test('count drill: relentless distractions interrupt mid-stream and grade countKept against the final count', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Math.random = () => 0.42;
  });
  await withSettings(page, {
    drill: {
      countIntervalMs: 200,
      countLengthCards: 4,
      countGroup: 1,
      distractionFreq: 'relentless',
    },
  });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);
  await expect(page.locator('.count-setup')).toBeVisible();

  // The setup screen's own control reflects the forced setting.
  const freqRow = page.locator('.settings-row', { hasText: 'Distractions' });
  await expect(freqRow.getByRole('button', { name: 'Relentless', exact: true })).toHaveClass(/segmented-btn-active/);

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.count-flash-area')).toBeVisible();
  await shot(page, '70-distraction-flashing');

  // Mid-stream: the flash pauses and a distraction challenge appears --
  // never at the very start (isDistractionPoint(0, ...) is always false).
  await expect(page.locator('.distraction-area')).toBeVisible({ timeout: 10_000 });
  const prompt = await page.locator('.distraction-prompt').innerText();
  expect(prompt.trim().length).toBeGreaterThan(0);
  await shot(page, '71-distraction-prompt');

  // Answer through the run: the jittered cadence (RV5) may fire more than one
  // distraction, so answer each numpad that appears until the FINAL running-
  // count numpad (shown with NO distraction-area) is submitted. The answer
  // values aren't asserted -- only that the stream resumes to a graded finish.
  for (let guard = 0; guard < 12; guard++) {
    await expect(page.locator('.numpad')).toBeVisible({ timeout: 10_000 });
    const isDistraction = await page
      .locator('.distraction-area')
      .isVisible()
      .catch(() => false);
    await page.locator('.numpad-btn', { hasText: /^3$/ }).click();
    await page.getByRole('button', { name: 'OK', exact: true }).click();
    if (!isDistraction) break; // that was the final count answer
  }

  await expect(page.locator('.drill-result')).toBeVisible();
  await expect(page.locator('.result-correct, .result-wrong')).toBeVisible();
  await shot(page, '72-distraction-result');

  const stats = await readStats(page);
  const distractionHistory =
    (stats?.distraction as { history: Record<string, unknown>[] } | undefined)?.history ?? [];
  // Jittered cadence (RV5): at least one distraction fired; assert the first.
  expect(distractionHistory.length).toBeGreaterThanOrEqual(1);
  const row = distractionHistory[0]!;
  expect(row.kind).toBe('near-count'); // the default distractionMode
  expect(typeof row.answerCorrect).toBe('boolean');
  expect(row.elapsedMs as number).toBeGreaterThan(0);

  // countKept was back-filled from the run's own final grade -- cross-check
  // against the SAME run's countDrill.history entry rather than re-deriving
  // correctness independently (there's exactly one of each here).
  const countDrillHistory =
    (stats?.countDrill as { history: Record<string, unknown>[] } | undefined)?.history ?? [];
  expect(countDrillHistory).toHaveLength(1);
  expect(row.countKept).toBe(countDrillHistory[0]!.correct);

  await page.getByRole('button', { name: 'Back', exact: true }).click(); // E5: the result's one exit is the top bar's Back
  await expect(page.locator('.drills-picker')).toBeVisible();
});

/**
 * D1 part 2: distractionFreq defaults to 'off', so an ordinary run (every
 * existing test/e2e's implicit assumption) never enters the 'distraction'
 * phase at all, regardless of run length -- proving the opt-in default keeps
 * pre-D1 behavior byte-for-byte unless a user explicitly turns it on.
 */
test('count drill: distractionFreq off (default) never shows a distraction, even across many cards', async ({
  page,
}) => {
  await withSettings(page, {
    drill: { countIntervalMs: 150, countLengthCards: 13, countGroup: 1 },
  });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);

  const freqRow = page.locator('.settings-row', { hasText: 'Distractions' });
  await expect(freqRow.getByRole('button', { name: 'Off', exact: true })).toHaveClass(/segmented-btn-active/);

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.count-flash-area')).toBeVisible();

  await expect(page.locator('.numpad')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.distraction-area')).toHaveCount(0);
  await page.locator('.numpad-btn', { hasText: /^3$/ }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();

  await expect(page.locator('.drill-result')).toBeVisible();
  const stats = await readStats(page);
  const distractionHistory =
    (stats?.distraction as { history: unknown[] } | undefined)?.history ?? [];
  expect(distractionHistory).toHaveLength(0);
});

test('deviation quiz: answer shows feedback with the index/label text', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Deviation quiz');
  await shot(page, '19-quiz-question');

  const insurancePrompt = page.locator('.quiz-insurance-prompt');
  if (await insurancePrompt.isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Decline insurance', exact: true }).click();
  } else {
    await page.locator('.action-bar button.action-btn', { hasText: 'Stand' }).click();
  }

  // B1: the label rides in the result strip (under a hit, or as the reason
  // for a miss), the next item already dealt and no Next button.
  await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();
  const strip = page.locator('[data-testid="result-strip"]');
  await expect(strip.locator('.quiz-label, .hand-result-reason')).not.toHaveText('');
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await shot(page, '20-quiz-feedback');
});

test('deviation quiz: "No-deviation hands" segmented control persists quizDistractorPct across reload', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();

  await page.locator('details.drill-options > summary').click();
  const mixRow = page.locator('.settings-row', { hasText: 'No-deviation hands' });
  await expect(mixRow.getByRole('button', { name: '0%', exact: true })).toHaveClass(/segmented-btn-active/);

  await mixRow.getByRole('button', { name: '50%', exact: true }).click();
  await expect(mixRow.getByRole('button', { name: '50%', exact: true })).toHaveClass(/segmented-btn-active/);

  await page.reload();
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();
  await page.locator('details.drill-options > summary').click();
  const mixRowAfterReload = page.locator('.settings-row', { hasText: 'No-deviation hands' });
  await expect(mixRowAfterReload.getByRole('button', { name: '50%', exact: true })).toHaveClass(/segmented-btn-active/);
});

/**
 * quizDistractorPct: 100 forces EVERY draw to be a distractor (see
 * drills/deviationQuiz.ts drawQuizItem) regardless of the item's own random
 * seed -- a deterministic path without needing to pin the seed itself.
 * Presentation is identical to a real item (no visual tell); only the
 * post-answer label differs, which is what this test pins down.
 */
test('deviation quiz distractors: quizDistractorPct 100 always shows the "no index applies" feedback label', async ({ page }) => {
  await withSettings(page, { drill: { quizDistractorPct: 100 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Deviation quiz');

  await expect(page.locator('.settings-row', { hasText: 'No-deviation hands' })).toHaveCount(1);
  await shot(page, '61-quiz-distractor-question');

  const insurancePrompt = page.locator('.quiz-insurance-prompt');
  if (await insurancePrompt.isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Decline insurance', exact: true }).click();
  } else {
    await page.locator('.action-bar button.action-btn', { hasText: 'Stand' }).click();
  }

  await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();
  await expect(page.locator('[data-testid="result-strip"]')).toContainText('No index applies here');
  await shot(page, '62-quiz-distractor-feedback');
});

/* ==================================================================== */
/* T0 gap #14 / #20: keyboard input parity across the remaining drills. */
/* Count drill's typed-digit + Enter and flashcards' "2" key are already */
/* covered above; these close manual-mode advance keys, deck estimation's */
/* typed-value grammar, the deviation quiz's shared keydown wiring, and   */
/* flashcards' 3/4/5 + Enter/Space-next.                                  */
/* ==================================================================== */

test('count drill: manual mode advances via Space, Enter, and ArrowRight, matching a tap', async ({ page }) => {
  await withSettings(page, { drill: { countManual: true, countLengthCards: 4, countGroup: 1 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);
  await page.getByRole('button', { name: 'Start', exact: true }).click();

  const tapZone = page.locator('.manual-tap-zone');
  await expect(tapZone).toBeVisible();
  await expect(tapZone.locator('.manual-tap-hint')).toContainText('1/4');

  await page.keyboard.press('Space');
  await expect(tapZone.locator('.manual-tap-hint')).toContainText('2/4');

  await page.keyboard.press('Enter');
  await expect(tapZone.locator('.manual-tap-hint')).toContainText('3/4');

  await page.keyboard.press('ArrowRight');
  await expect(tapZone.locator('.manual-tap-hint')).toContainText('4/4');

  // One more advance FROM the last card enters the answering phase --
  // exactly what the manual-tap-zone's onClick does for the same card.
  await page.keyboard.press('Space');
  await expect(page.locator('.numpad')).toBeVisible({ timeout: 10_000 });
});

test('deck estimation: typed digit + "." + Enter submits a half-deck guess via keyboard', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deck estimation', exact: true }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.deck-guess-grid')).toBeVisible();

  await expect(page.locator('.deck-guess-btn').first()).toBeEnabled(); // the tray photo is up
  await page.keyboard.press('2');
  await page.keyboard.press('.');
  // Mid-entry ("2.") is deliberately incomplete -- shows the "still typing"
  // ellipsis rather than resolving/highlighting a grid option.
  await expect(page.locator('.deck-typed-display')).toContainText('Typed: 2.');
  await expect(page.locator('.deck-guess-btn-typed')).toHaveCount(0);

  await page.keyboard.press('5');
  await expect(page.locator('.deck-typed-display')).toContainText('Typed: 2.5');
  await expect(page.locator('.deck-guess-btn-typed')).toHaveText('2.5');

  await page.keyboard.press('Enter');
  await expect(page.locator('.drill-result')).toBeVisible();
  await expect(page.locator('.result-detail').first()).toContainText('You guessed 2.5 decks');

  const stats = await readStats(page);
  const history = (stats?.deckEstimation as { history: { guess: number }[] } | undefined)?.history ?? [];
  expect(history).toHaveLength(1);
  expect(history[0]!.guess).toBe(2.5);
});

test('flashcards: keyboard 3/4/5 answer Double/Split/Surrender, grading identically to a click', async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 0.42;
  });

  const KEYS: { key: string; label: string }[] = [
    { key: '3', label: 'Double' },
    { key: '4', label: 'Split' },
    { key: '5', label: 'Surrender' },
  ];

  for (const { key, label } of KEYS) {
    await page.goto('/?e2e=1');
    await page.getByRole('button', { name: 'Drills', exact: true }).click();
    await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
    await expect(page.locator('.drill-heading')).toHaveText('Flashcards');

    // Unavailable actions are greyed AND disabled (operator item #3), so the
    // parity this spec guards is now two-sided: a key must do what its button
    // does, INCLUDING doing nothing when that button is disabled. Whether a
    // given seeded hand can split/surrender is read from the DOM rather than
    // hardcoded, so the spec survives a change of seed or ruleset.
    const button = page.locator('.action-bar button.action-btn', { hasText: label });
    if (await button.isDisabled()) {
      await page.keyboard.press(key);
      await expect(
        page.locator('.message-strip .result-correct, .message-strip .result-wrong'),
      ).toHaveCount(0);
      continue;
    }

    await page.keyboard.press(key);
    await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();
    const keyboardResult = await stripText(page);

    // Reset stats/weights (same idiom as the existing "pressing 2" spec)
    // before replaying the identical seed via a real click.
    await page.evaluate(() => {
      window.localStorage.removeItem('bjtrainer.stats.v1');
      window.localStorage.removeItem('bjtrainer.flashsr.v1');
    });
    await page.reload();
    await page.getByRole('button', { name: 'Drills', exact: true }).click();
    await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
    await expect(page.locator('.drill-heading')).toHaveText('Flashcards');

    await page.locator('.action-bar button.action-btn', { hasText: label }).click();
    await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();
    const clickResult = await stripText(page);

    expect(keyboardResult, `key "${key}" (${label}) should grade identically to a click`).toBe(clickResult);

    await page.evaluate(() => {
      window.localStorage.removeItem('bjtrainer.stats.v1');
      window.localStorage.removeItem('bjtrainer.flashsr.v1');
    });
  }
});

test('flashcards: with no Next step, Enter and Space neither grade nor skip the card on screen', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Flashcards');

  // B1: the answer itself deals the next card.
  await answerAndReadStrip(page, page.locator('.action-bar button.action-btn', { hasText: 'Stand' }));
  const resultId = await page.locator('[data-testid="result-strip"] .hand-result').getAttribute('data-result-id');
  const hand = await page.locator('.hand-cards').innerText();

  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  // A grade would replace the strip's result; a skip would redeal.
  await expect(page.locator('[data-testid="result-strip"] .hand-result')).toHaveAttribute('data-result-id', resultId!);
  expect(await page.locator('.hand-cards').innerText()).toBe(hand);
});

test('deviation quiz: keyboard action key grades identically to clicking the matching button', async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 0.42;
  });
  // Pinned to a real (non-insurance) index so the item is deterministically
  // an action item -- the shared 1-5 key->action map is already fully
  // proven by the flashcards spec above; this proves the QUIZ view's own
  // keydown handler is wired to that same map and grading path.
  await withSettings(page, { drill: { quizIndex: '16v10' } });

  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Deviation quiz');

  await page.keyboard.press('1'); // KEY_TO_ACTION['1'] = 'hit'
  await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();
  const keyboardResult = await stripText(page);
  expect(await readStats(page)).not.toBeNull();

  await page.evaluate(() => {
    window.localStorage.removeItem('bjtrainer.stats.v1');
    window.localStorage.removeItem('bjtrainer.quizsr.v1');
  });
  await page.reload();
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Deviation quiz');

  await page.locator('.action-bar button.action-btn', { hasText: 'Hit' }).click();
  await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();
  const clickResult = await stripText(page);

  expect(keyboardResult).toBe(clickResult);
});

test('deviation quiz: keyboard "1" takes insurance identically to clicking Take Insurance', async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 0.7;
  });
  await withSettings(page, { drill: { quizIndex: 'ins' } }); // forces every drawn item to insurance

  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();
  await expect(page.locator('.quiz-insurance-prompt')).toBeVisible();

  await page.keyboard.press('1');
  await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();
  const keyboardResult = await stripText(page);

  await page.evaluate(() => window.localStorage.removeItem('bjtrainer.stats.v1'));
  await page.reload();
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();
  await expect(page.locator('.quiz-insurance-prompt')).toBeVisible();

  await page.getByRole('button', { name: 'Take insurance', exact: true }).click();
  await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();
  const clickResult = await stripText(page);

  expect(keyboardResult).toBe(clickResult);
});

test('deviation quiz: keyboard "2" declines insurance identically to clicking Decline Insurance', async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 0.7;
  });
  await withSettings(page, { drill: { quizIndex: 'ins' } });

  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();
  await expect(page.locator('.quiz-insurance-prompt')).toBeVisible();

  await page.keyboard.press('2');
  await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();
  const keyboardResult = await stripText(page);

  await page.evaluate(() => window.localStorage.removeItem('bjtrainer.stats.v1'));
  await page.reload();
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();
  await expect(page.locator('.quiz-insurance-prompt')).toBeVisible();

  await page.getByRole('button', { name: 'Decline insurance', exact: true }).click();
  await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();
  const clickResult = await stripText(page);

  expect(keyboardResult).toBe(clickResult);
});

/* ==================================================================== */
/* T0 gap #15: Count drill Countdown mode (52-card, guess the hidden      */
/* card's tag) -- unit-tested (countDrill.test's makeCountdown) but never */
/* e2e'd end to end through the toggle -> tag-guess -> result path.       */
/* ==================================================================== */

test('count drill: Countdown mode reaches the tag-guess result and records a 52-card entry', async ({ page }) => {
  test.setTimeout(30_000);
  await withSettings(page, { drill: { countManual: true } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);
  await expect(page.locator('.count-setup')).toBeVisible();

  await page
    .locator('.count-toggle', { hasText: 'Countdown' })
    .locator('input[type="checkbox"]')
    .check();
  // Countdown mode disables the ordinary-drill-only Length/Group-size rows (2026-12-28: never removes them).
  const groupSize = page.locator('.settings-row', { hasText: 'Group size' });
  await expect(groupSize.getByRole('button', { name: '2', exact: true })).toBeDisabled();

  await page.getByRole('button', { name: 'Start', exact: true }).click();

  const tapZone = page.locator('.manual-tap-zone');
  await expect(tapZone).toBeVisible();

  // A countdown round is the full 52-card deck minus the one hidden card --
  // 51 shown cards, one manual tap per card (see makeCountdown/countDrill.ts).
  for (let i = 0; i < 51; i++) {
    await tapZone.click();
  }

  await expect(page.locator('.tag-guess')).toBeVisible();
  await page.locator('.tag-guess-btn', { hasText: '0' }).click();

  await expect(page.locator('.drill-result')).toBeVisible();
  await expect(page.locator('.result-correct, .result-wrong')).toBeVisible();

  const stats = await readStats(page);
  const history = (stats?.countDrill as { history: { cards: number }[] } | undefined)?.history ?? [];
  expect(history).toHaveLength(1);
  expect(history[0]!.cards).toBe(52);
});

/* ==================================================================== */
/* T0 gap #16: Count drill eyes-free STRICT mode -- unlike the honor-     */
/* system self-check (audio.spec Case 4), strict mode still shows the     */
/* graded NumPad and writes a countDrill.history entry.                   */
/* ==================================================================== */

test('count drill: eyes-free Strict mode grades via NumPad and speaks the verdict (unlike the honor self-check)', async ({
  page,
}) => {
  test.setTimeout(30_000);
  await withSettings(page, {
    audio: { enabled: true, verbosity: 'results' },
    drill: { countManual: false, countLengthCards: 4, countGroup: 1, countIntervalMs: 0 },
  });

  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);

  await page.getByLabel('Eyes-free audio').check();
  await page.getByLabel('Strict mode (enter the answer; graded)').check();
  await page.getByRole('button', { name: 'Start', exact: true }).click();

  // Strict mode still shows the graded NumPad -- the honor-system
  // self-check path (audio.spec Case 4) never shows a keypad at all.
  await expect(page.locator('.numpad')).toBeVisible({ timeout: 15_000 });

  await page.keyboard.press('3');
  await page.keyboard.press('Enter');

  await expect(page.locator('.drill-result')).toBeVisible();
  await expect(page.locator('.result-correct, .result-wrong')).toBeVisible();

  const log = await readSpeechLog(page);
  // The verdict is ONE utterance combining the judgement and the count
  // (CountDrillView builds `${'Correct.'|'Wrong.'} ${narrateCountAnswer(rc)}`),
  // so an equality check on 'Correct.' could never match. The spec types a
  // fixed 3 against four UNSEEDED cards, so it only ever passed on the runs
  // where the answer happened to be wrong and the 'Wrong. ' prefix matched.
  const verdictIndex = log.findIndex((l) => l.startsWith('Correct.') || l.startsWith('Wrong. '));
  expect(verdictIndex, `expected a spoken verdict in ${JSON.stringify(log)}`).toBeGreaterThanOrEqual(0);

  // Strict mode GRADES (unlike the self-check honor path, which never
  // writes stats) -- proven by an actual countDrill.history write.
  const stats = await readStats(page);
  const history = (stats?.countDrill as { history: unknown[] } | undefined)?.history ?? [];
  expect(history).toHaveLength(1);
});

/* ==================================================================== */
/* T0 gap #17: distraction cadence/mode variants -- only 'relentless' +   */
/* 'near-count' were e2e'd before; these close 'occasional' cadence and   */
/* 'generic' mode.                                                        */
/* ==================================================================== */

test('count drill: occasional distractions interrupt mid-stream (jittered, sparser than relentless)', async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 0.42;
  });
  await withSettings(page, {
    drill: { countIntervalMs: 150, countLengthCards: 8, countGroup: 1, distractionFreq: 'occasional' },
  });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);

  const freqRow = page.locator('.settings-row', { hasText: 'Distractions' });
  await expect(freqRow.getByRole('button', { name: 'Occasional', exact: true })).toHaveClass(/segmented-btn-active/);

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.count-flash-area')).toBeVisible();

  // Mid-stream (RV5: jittered cadence, one per 7-card window) at least one
  // distraction fires before the count answer; it's not the very first card.
  await expect(page.locator('.distraction-area')).toBeVisible({ timeout: 10_000 });

  // Answer through the run: answer each numpad until the FINAL count numpad
  // (no distraction-area) is submitted -- robust to how many distractions the
  // jittered cadence fires across the 8-card run.
  for (let guard = 0; guard < 12; guard++) {
    await expect(page.locator('.numpad')).toBeVisible({ timeout: 10_000 });
    const isDistraction = await page
      .locator('.distraction-area')
      .isVisible()
      .catch(() => false);
    await page.locator('.numpad-btn', { hasText: /^3$/ }).click();
    await page.getByRole('button', { name: 'OK', exact: true }).click();
    if (!isDistraction) break;
  }

  await expect(page.locator('.drill-result')).toBeVisible();

  const stats = await readStats(page);
  const distractionHistory =
    (stats?.distraction as { history: Record<string, unknown>[] } | undefined)?.history ?? [];
  expect(distractionHistory.length).toBeGreaterThanOrEqual(1);
  expect(distractionHistory[0]!.kind).toBe('near-count');
});

test('count drill: distraction type "Generic" poses plain arithmetic unrelated to the running count', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Math.random = () => 0.42;
  });
  await withSettings(page, {
    drill: {
      countIntervalMs: 150,
      countLengthCards: 4,
      countGroup: 1,
      distractionFreq: 'relentless',
      distractionMode: 'generic',
    },
  });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);

  const typeRow = page.locator('.settings-row', { hasText: 'Distraction type' });
  await expect(typeRow.getByRole('button', { name: 'Generic', exact: true })).toHaveClass(/segmented-btn-active/);

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.distraction-area')).toBeVisible({ timeout: 10_000 });

  // Generic operands are fixed 2..12 joined by + or × (drills/distraction.ts
  // GENERIC_MIN/MAX) -- never the near-count mode's count-relative operands.
  const prompt = await page.locator('.distraction-prompt').innerText();
  expect(prompt).toMatch(/^\d+ [+×] \d+$/);

  // Answer through the run (jittered cadence may fire more than one) until the
  // final count numpad (no distraction-area) is submitted.
  for (let guard = 0; guard < 12; guard++) {
    await expect(page.locator('.numpad')).toBeVisible({ timeout: 10_000 });
    const isDistraction = await page
      .locator('.distraction-area')
      .isVisible()
      .catch(() => false);
    await page.locator('.numpad-btn', { hasText: /^3$/ }).click();
    await page.getByRole('button', { name: 'OK', exact: true }).click();
    if (!isDistraction) break;
  }
  await expect(page.locator('.drill-result')).toBeVisible();

  const stats = await readStats(page);
  const distractionHistory =
    (stats?.distraction as { history: Record<string, unknown>[] } | undefined)?.history ?? [];
  expect(distractionHistory.length).toBeGreaterThanOrEqual(1);
  expect(distractionHistory[0]!.kind).toBe('generic');
});

/* ==================================================================== */
/* T0 gap #18: count group size 2/3 -- every prior e2e used group 1;      */
/* multi-card groups were unit-tested (countDrill.test) but never         */
/* rendered through the real UI.                                         */
/* ==================================================================== */

test('count drill: group size 2 and 3 flash multiple cards per flash step', async ({ page }) => {
  await withSettings(page, { drill: { countManual: true, countLengthCards: 6, countGroup: 3 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);

  const groupRow = page.locator('.settings-row', { hasText: 'Group size' });
  await expect(groupRow.getByRole('button', { name: '3', exact: true })).toHaveClass(/segmented-btn-active/);

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.manual-tap-zone')).toBeVisible();
  await expect(page.locator('.count-flash-cards .card')).toHaveCount(3);

  // CountDrillView's "Back" button exits all the way to the Drills picker
  // (its onBack prop is Drills.tsx's setMode('picker')), not back to this
  // drill's own setup phase -- re-enter via the picker rather than assuming
  // an in-place phase reset.
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.locator('.drills-picker')).toBeVisible();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);
  await expect(page.locator('.count-setup')).toBeVisible();

  await groupRow.getByRole('button', { name: '2', exact: true }).click();
  await expect(groupRow.getByRole('button', { name: '2', exact: true })).toHaveClass(/segmented-btn-active/);

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.manual-tap-zone')).toBeVisible();
  await expect(page.locator('.count-flash-cards .card')).toHaveCount(2);
});

/* ==================================================================== */
/* T0 gap #19: True Count drill eyes-free self-check + strict mode --     */
/* mirrors CountDrillView's precedent (audio.spec Case 4 / gap #16 above) */
/* but for TrueCountDrillView, which had zero eyes-free coverage.         */
/*                                                                       */
/* The eyes-free path used to end on "self-check, no grade recorded": it  */
/* spoke a true count into the car and recorded nothing, so the one mode  */
/* built for driving was the one mode that never said whether you were    */
/* right. It now asks, and takes the answer.                              */
/* ==================================================================== */

test('true count drill: eyes-free self-check asks and records; strict mode grades via NumPad', async ({
  page,
}) => {
  test.setTimeout(30_000);
  await withSettings(page, { audio: { enabled: true, verbosity: 'results', answerPauseMs: 300 } });

  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'True count drill', exact: true }).click();

  await page.getByLabel('Eyes-free audio').check();
  await page.getByRole('button', { name: 'Start', exact: true }).click();

  await expect(page.locator('.count-flash-progress')).toContainText('Listen for the running count');
  await expect(page.getByRole('button', { name: 'I had it' })).toBeVisible({ timeout: 10_000 });

  const selfCheckLog = await readSpeechLog(page);
  expect(selfCheckLog.some((l) => l.startsWith('Running count'))).toBe(true);
  expect(selfCheckLog.some((l) => l.startsWith('True count'))).toBe(true);
  expect(selfCheckLog.some((l) => l.includes('Did you have it?'))).toBe(true);
  // Nothing is recorded until the question is answered.
  expect(await readStats(page)).toBeNull();

  await page.getByRole('button', { name: 'I missed it' }).click();
  await expect(page.locator('.drill-result .result-wrong')).toHaveText('Wrong');
  await expect(page.locator('.result-detail')).toContainText('self-reported, and recorded');

  const reported = await readStats(page);
  const reportedHistory =
    ((reported?.trueCount as { history: Record<string, unknown>[] } | undefined)?.history ?? []);
  expect(reportedHistory).toHaveLength(1);
  expect(reportedHistory[0]!.correct).toBe(false);
  // An admitted miss states no number, so it must not claim one: a `guess`
  // equal to the right answer would show up as an exact hit in Stats.
  expect(reportedHistory[0]!.guess).toBeUndefined();

  // Fresh setup (component remount resets the local eyesFree/strictMode
  // state) -- this time with Strict mode on too.
  await page.getByRole('button', { name: 'Back to Drills', exact: true }).click();
  await page.getByRole('button', { name: 'True count drill', exact: true }).click();

  await page.getByLabel('Eyes-free audio').check();
  await page.getByLabel('Strict mode (enter the answer; graded)').check();
  await page.getByRole('button', { name: 'Start', exact: true }).click();

  await expect(page.locator('.numpad')).toBeVisible();
  await page.keyboard.press('0');
  await page.keyboard.press('Enter');

  await expect(page.locator('.drill-result')).toBeVisible();
  await expect(page.locator('.result-detail')).not.toContainText('self-check');

  const stats = await readStats(page);
  const history =
    ((stats?.trueCount as { history: Record<string, unknown>[] } | undefined)?.history ?? []);
  expect(history).toHaveLength(2);
  // The graded run DOES state a number, and keeps it.
  expect(history[1]!.guess).toBe(0);
});

/* ==================================================================== */
/* T0 gap #21: Deviation Quiz eyes-free ACTION ZonePad (non-insurance) -- */
/* audio.spec Case 5/6 cover flashcards' action zonepad and the quiz's    */
/* insurance-variant zonepad; the quiz's own non-insurance action zonepad */
/* path was never separately exercised.                                  */
/* ==================================================================== */

test('eyes-free deviation quiz: action ZonePad (non-insurance item), quadrant tap logs echo + verdict + chime', async ({
  page,
}) => {
  test.setTimeout(30_000);
  await withSettings(page, {
    audio: { enabled: true, verbosity: 'results' },
    drill: { quizIndex: '16v10' }, // forces a real (non-insurance) action item
  });

  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();
  await expect(page.locator('.dealer-area')).toBeVisible(); // non-insurance: cards render, not the insurance prompt

  await page.getByLabel('Eyes-free audio').check();
  const zonePad = page.locator('.zone-pad');
  await expect(zonePad).toBeAttached();
  await expect(page.locator('.zone-pad-quadrants')).toBeVisible(); // action mode, not the insurance halves

  // Tap the top-left quadrant of the pad's OWN bounding box -> 'hit'. Computed
  // from the pad rect (not a fixed viewport coordinate) because T0-BUG1's fix
  // starts the pad below the control strip: the pad no longer spans from y=0,
  // so a hardcoded (60,100) would land on the controls above it. 25%/25% is
  // well clear of the center 'surrender' circle regardless of the strip's
  // measured height (ZonePad hit-tests against this same rect).
  const box = await zonePad.boundingBox();
  if (!box) throw new Error('ZonePad has no bounding box');
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.25);

  await waitForSpeechLogMatch(page, /^Hit/);
  const log = await readSpeechLog(page);
  const echoIndex = log.findIndex((l) => l.startsWith('Hit'));
  expect(echoIndex, `expected the "Hit..." echo in ${JSON.stringify(log)}`).toBeGreaterThanOrEqual(0);

  const verdictIndex = log.findIndex((l, i) => i > echoIndex && (l === 'Correct.' || l.startsWith('Wrong. ')));
  expect(verdictIndex, `expected a verdict line in ${JSON.stringify(log)}`).toBeGreaterThanOrEqual(0);

  const chimeIndex = log.findIndex((l, i) => i > verdictIndex && (l === 'chime:good' || l === 'chime:bad'));
  expect(chimeIndex, `expected a chime after the verdict in ${JSON.stringify(log)}`).toBeGreaterThanOrEqual(0);

  expect(await readStats(page)).not.toBeNull();
});

/* ==================================================================== */
/* T0 gap #22: "Dim screen" (dimZones) toggle -- never exercised anywhere. */
/* ==================================================================== */

/**
 * T0-BUG1 REGRESSION GUARD (docs/BACKLOG.md "T0 status"): "Dim screen" is the
 * ONLY on-screen control for `audio.dimZones` anywhere in the app
 * (Settings.tsx has no copy of it), and it's `disabled={!eyesFree}` -- it can
 * only ever be checked while eyes-free is already on, which mounts the
 * `.zone-pad` overlay. The bug was that the pad (a fixed, opaque,
 * full-viewport `inset:0` overlay) physically covered this very checkbox, so
 * a real tap/click was intercepted -- reproducible in Playwright AND under a
 * real finger. The fix starts the pad BELOW the drill's control strip (a
 * `--zone-pad-top` offset measured from the strip's height), leaving the
 * toggle uncovered. This test therefore asserts a REAL `.check()` succeeds
 * (NO `force: true`, which would silently mask exactly the click-block the
 * bug was about); if the pad ever creeps back over the toggle, Playwright's
 * actionability check makes this fail again.
 */
test('flashcards: Dim screen toggle switches the ZonePad to hidden-but-tappable and persists dimZones', async ({
  page,
}) => {
  await withSettings(page, { audio: { enabled: true } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();

  await page.getByLabel('Eyes-free audio').check();
  const zonePad = page.locator('.zone-pad');
  await expect(zonePad).toBeAttached();
  await expect(zonePad).not.toHaveClass(/zone-pad-hidden/);

  // A REAL mouse/touch .check() -- no force -- must reach the toggle. Before
  // the T0-BUG1 fix this timed out with the ZonePad's opaque overlay
  // "intercepts pointer events"; now the pad starts below the control strip,
  // so the pointer hit-test lands on the checkbox itself. (It lives under
  // Options now, which is also above the pad.)
  await page.locator('details.drill-options > summary').click();
  await page.getByLabel(/Dim screen/).check();

  await expect(zonePad).toHaveClass(/zone-pad-hidden/);
  await expect(zonePad).toBeAttached(); // still attached/tappable, just visually dimmed

  // Read the just-saved value straight out of localStorage WITHOUT a reload
  // -- withSettings' addInitScript would re-seed the pre-toggle blob on any
  // subsequent navigation (the documented trap), so a reload would silently
  // read back the ORIGINAL seeded value, not what was just toggled.
  const settings = await readSettings(page);
  expect((settings?.audio as { dimZones?: boolean } | undefined)?.dimZones).toBe(true);
});

/* ==================================================================== */
/* T0 gap #23: Flashcards' INLINE Category segmented -- the Settings-     */
/* screen copy of this same control is also uncovered, but this closes    */
/* the more direct, always-visible inline one on the drill screen itself. */
/* ==================================================================== */

test('flashcards: inline Category segmented redraws from the chosen category and persists flashCategory', async ({
  page,
}) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();

  const categoryRow = page.locator('.settings-row', { hasText: 'Hands' });
  await expect(categoryRow.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await categoryRow.getByRole('button', { name: 'Pairs', exact: true }).click();
  await expect(categoryRow.getByRole('button', { name: 'Pairs', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(categoryRow.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'false');

  // Redraw actually respected the filter -- the graded answer's cellId is a
  // pair cell (drills/flashcards.ts: "pair-<rank>-v-<up>"), never hard/soft.
  await answerAndReadStrip(page, page.locator('.action-bar button.action-btn', { hasText: 'Stand' }));
  const cellId =
    (await page.locator('[data-testid="result-strip"] .hand-result').getAttribute('data-cell-id')) ?? '';
  expect(cellId.startsWith('pair-'), `expected a pair cell, got "${cellId}"`).toBe(true);

  const settings = await readSettings(page);
  expect((settings?.drill as { flashCategory?: string } | undefined)?.flashCategory).toBe('pairs');
  expect((settings?.drill as { scopes?: string[] } | undefined)?.scopes).toEqual(['pairs']);
});

/* ==================================================================== */
/* R4 (docs/BACKLOG.md): interleaved / mixed-session mode. Blends       */
/* flashcard items (basic strategy, NO true count) with deviation-quiz  */
/* items (count-dependent) in one session. Pinning Math.random makes    */
/* the interleave seed deterministic (randomSeed() = floor(0.42*1e9) =  */
/* 420000000), whose pickMixedType schedule is quiz,quiz,quiz,flash,    */
/* flash,flash (proven in src/drills/mixedSession.test.ts) -- so a      */
/* 6-item run deterministically grades BOTH a quiz-type and a           */
/* flashcard-type item. Every item grades through the SAME shared path  */
/* the standalone drills use (src/drills/gradeAnswer.ts), so both       */
/* histories populate from one session.                                 */
/* ==================================================================== */

test('mixed session: interleaves flashcard + quiz items, grading each through its standalone path', async ({
  page,
}) => {
  test.setTimeout(30_000);
  await page.addInitScript(() => {
    Math.random = () => 0.42;
  });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await expect(page.locator('.drills-title')).toHaveText('Drills');

  await page.getByRole('button', { name: 'Mixed', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Mixed');
  await shot(page, '80-mixed-session');

  // The seeded interleave for this pinned session (see mixedSession.test.ts).
  const EXPECTED_TYPES = ['quiz', 'quiz', 'quiz', 'flash', 'flash', 'flash'];
  let sawFlash = false;
  let sawQuiz = false;

  for (let i = 0; i < EXPECTED_TYPES.length; i++) {
    // E1 (deliberate change): every item now shows a true count, so the
    // screen no longer says which kind it is -- the kind is read from the
    // spec-only `data-item-type` instead of from `.quiz-tc` being there.
    await expect(page.locator('.action-bar')).toBeVisible();
    await expect(page.locator('.drill-screen > .quiz-tc')).toHaveCount(1);
    const type = await page.locator('.drill-screen').getAttribute('data-item-type');
    expect(type, `item ${i} type`).toBe(EXPECTED_TYPES[i]);

    // Answer via the SAME surfaces the standalone views expose. E2 (deliberate
    // change): answered RIGHT (the e2e-only `data-correct`), because a miss is
    // now dealt again 3-6 items later and that slot beats the type coin, so a
    // run of Stand answers no longer follows the pinned interleave.
    const correct = (await page.locator('.drill-screen').getAttribute('data-correct'))!;
    const btn =
      correct === 'take-insurance' || correct === 'decline-insurance'
        ? page.getByRole('button', { name: correct === 'take-insurance' ? 'Take insurance' : 'Decline insurance', exact: true })
        : page.locator('.action-bar button.action-btn', { hasText: correct.charAt(0).toUpperCase() + correct.slice(1) });
    await answerAndReadStrip(page, btn);

    // B1: the strip holds the answered item and the next one is already up.
    // A flashcard result carries its chart cell id; a quiz result its count.
    const result = page.locator('[data-testid="result-strip"] .hand-result');
    if (await result.getAttribute('data-cell-id')) sawFlash = true;
    else if (/at TC|Insurance/.test(await result.innerText())) sawQuiz = true;

    if (i === 0) await shot(page, '81-mixed-quiz-item-feedback');
  }

  // BOTH item types appeared and were graded across the seeded run.
  expect(sawFlash, 'a flashcard-type item must appear').toBe(true);
  expect(sawQuiz, 'a quiz-type item must appear').toBe(true);

  // Telemetry: one mixed session naturally populates BOTH histories through
  // the shared grade path. Every graded item (flash + quiz) captures an R1
  // latency; only the 3 real quiz items write perIndex (flashcards never do),
  // so the counts prove exactly which path each item took -- no drift.
  const stats = await readStats(page);
  const latency = (stats?.latencyHistory as { elapsedMs: number }[] | undefined) ?? [];
  expect(latency).toHaveLength(6);
  for (const l of latency) expect(l.elapsedMs).toBeGreaterThan(0);

  const categories = (stats?.categories as Record<string, { right: number; wrong: number }> | undefined) ?? {};
  const categoryGrades = Object.values(categories).reduce((sum, t) => sum + t.right + t.wrong, 0);
  // H1: the 3 real-index quiz items are index-only, so only the 3 flash items
  // reach the basic-strategy categories; `bySource` still counts all 6.
  expect(categoryGrades, 'only the flash items bump a category tally').toBe(3);
  const bySource = (stats?.bySource ?? {}) as Record<string, Record<string, { right: number; wrong: number }>>;
  const sourceGrades = Object.values(bySource)
    .flatMap((bucket) => Object.values(bucket))
    .reduce((sum, t) => sum + t.right + t.wrong, 0);
  expect(sourceGrades, 'every graded item bumps exactly one source tally').toBe(6);

  const perIndex = (stats?.perIndex as Record<string, { right: number; wrong: number }> | undefined) ?? {};
  const quizGrades = Object.values(perIndex).reduce((sum, t) => sum + t.right + t.wrong, 0);
  expect(quizGrades, 'the 3 quiz items graded through the quiz path (flashcards write no perIndex)').toBe(3);

  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.locator('.drills-picker')).toBeVisible();
});

/* R8/TS#6: pair-cancellation drill. Two cards, pick the net Hi-Lo tag. This  */
/* validates the full wiring deterministically WITHOUT pre-computing the      */
/* seed's net: it clicks a fixed answer, then reads the recorded telemetry    */
/* and asserts self-consistency (guess matches, net in range, correctness =   */
/* (net===0)). The net-computation itself is proven in the unit tests. */
test('pair cancellation: answering a pair grades it and records self-consistent telemetry', async ({
  page,
}) => {
  // A fixed stepping sequence, so each pair's seed differs and the pair after
  // the first is known to be a different one.
  await page.addInitScript(() => {
    let i = 0;
    Math.random = () => ((i++ * 0.37) % 1);
  });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Pair cancellation', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Pair cancellation');
  await expect(page.locator('.pair-cancel-cards .card')).toHaveCount(2);
  await shot(page, '90-pair-cancel');

  // Answer "0" (a fixed choice from the five −2..+2 buttons).
  const firstPair = await page.locator('.pair-cancel-cards .card-rank').allInnerTexts();
  const cardTexts = () => page.locator('.pair-cancel-cards .card').allTextContents();
  const firstShown = await cardTexts();
  await page.locator('.pair-cancel-answers button.action-btn', { hasText: /^0$/ }).click();
  const strip = page.getByTestId('pair-result');
  await expect(strip).toBeVisible();

  const stats = await readStats(page);
  const history = (stats?.pairCancel as { history: Record<string, number | boolean>[] } | undefined)?.history ?? [];
  expect(history).toHaveLength(1);
  const row = history[0]!;
  expect(row.guess).toBe(0);
  expect([-2, -1, 0, 1, 2]).toContain(row.net);
  expect(row.correct).toBe(row.net === 0); // grading is consistent with the shown net
  expect(row.cancelling).toBe(row.net === 0 ? row.cancelling : false);
  expect(row.elapsedMs as number).toBeGreaterThanOrEqual(0);

  // #21: no Next. The strip names the ANSWERED pair and its verdict, while the
  // answer buttons are already up for the next pair.
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await expect(strip.locator('.pair-result-hand')).toHaveText(firstPair.join(','));
  await expect(strip).toContainText(row.correct ? '✓' : '✗ was');
  if (row.cancelling) await expect(strip).toContainText('these cancel');
  await expect(page.locator('.pair-cancel-cards .card')).toHaveCount(2);
  await expect.poll(cardTexts).not.toEqual(firstShown);
  await expect(page.locator('.pair-cancel-answers button.action-btn')).toHaveCount(5);

  // The keyboard answers the next pair straight away; no Enter in between.
  await page.keyboard.press('3');
  await expect
    .poll(async () => ((await readStats(page))?.pairCancel as { history: unknown[] } | undefined)?.history.length)
    .toBe(2);
});

/* R9 / red-team #7: "messy" card presentation applies a small per-card         */
/* rotation/offset so the visual-recognition half of counting is trained. This  */
/* asserts the transform is actually applied to flashed cards when the toggle    */
/* is on (the jitter math is proven in src/drills/cardJitter.test.ts). */
test('count drill: Messy cards applies a per-card transform to the flashed cards', async ({ page }) => {
  await withSettings(page, { drill: { countIntervalMs: 500, countLengthCards: 4, countGroup: 1 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);
  await expect(page.locator('.count-setup')).toBeVisible();

  await page.getByRole('checkbox', { name: /Messy cards/ }).check();
  await page.getByRole('button', { name: 'Start', exact: true }).click();

  // A flashed card is wrapped in a .messy-card span carrying a translate+rotate.
  const messy = page.locator('.count-flash-cards .messy-card').first();
  await expect(messy).toBeVisible();
  const transform = await messy.evaluate((el) => (el as HTMLElement).style.transform);
  expect(transform).toContain('rotate');
  expect(transform).toContain('translate');
});

/* ET7: adversarial dealer-pace pressure — sudden fast bursts on the count-drill */
/* flash. Asserts the toggle persists AND a pressured run drills to a graded     */
/* result (the burst timing math is proven in src/drills/pacePressure.test.ts). */
test('count drill: Pace pressure toggle persists and a pressured run drills to a graded result', async ({
  page,
}) => {
  await withSettings(page, { drill: { countIntervalMs: 150, countLengthCards: 6, countGroup: 1 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);
  await expect(page.locator('.count-setup')).toBeVisible();

  const paceToggle = page.getByRole('checkbox', { name: /Pace pressure/ });
  await expect(paceToggle).not.toBeChecked();
  await paceToggle.check();
  await expect(paceToggle).toBeChecked();
  const settings = await readSettings(page);
  expect((settings?.drill as { pacePressure?: boolean } | undefined)?.pacePressure).toBe(true);

  // A pressured run still reaches a normal graded finish (bursts shorten some
  // intervals but never stall the drill).
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.count-flash-area')).toBeVisible();
  await expect(page.locator('.numpad')).toBeVisible({ timeout: 10_000 });
  await page.locator('.numpad-btn', { hasText: /^0$/ }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page.locator('.drill-result')).toBeVisible();
  await expect(page.locator('.result-correct, .result-wrong')).toBeVisible();
});

/* V3-2: the "produce a true count" drill — flash (maintain RC), judge the tray */
/* (estimate decks), enter the TRUE count. Validates the full flow + self-       */
/* consistent telemetry (the grading math is unit-tested in produceTcDrill.test).*/
test('produce the true count: flash then produce a TC, graded within tolerance and recorded', async ({
  page,
}) => {
  await withSettings(page, { drill: { countIntervalMs: 120, countLengthCards: 6, countGroup: 1 } });
  // A fake clock that runs in real time, so the absence below can be held
  // past every timer the round could still fire, without sleeping.
  await page.clock.install();
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Produce the true count', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Produce the true count');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.count-flash-area')).toBeVisible();

  // After the flash, the discard tray + numpad appear for the TC answer.
  await expect(page.locator('.numpad')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.table-discard-tray')).toBeVisible();
  await shot(page, '98-produce-tc');
  await page.locator('.numpad-btn', { hasText: /^0$/ }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();

  // Wave A (s05): the round stops on its result (strip over the tray, Next
  // below); the next 52 cards no longer start flashing under it.
  const strip = page.getByTestId('result-strip');
  await expect(strip).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeVisible();
  // "No longer start flashing" is a claim about a timer: the eyes-free path
  // starts the next round after the verdict's pause. Run the page's clock a
  // full minute on, then look once -- a retrying count(0) taken the moment
  // the strip appeared passed before any such timer could have fired.
  await page.clock.runFor(60_000);
  expect(await page.locator('.count-flash-area').count()).toBe(0);
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeVisible();

  const stats = await readStats(page);
  const history = (stats?.produceTc as { history: Record<string, number>[] } | undefined)?.history ?? [];
  expect(history).toHaveLength(1);
  const row = history[0]!;
  expect(row.produced).toBe(0);

  // Correctness is consistent with what the STRIP said, and with the
  // accepted range it names. Not recomputed from the tolerance rule here --
  // that is unit-tested; this asserts the visible things agree.
  const shownCorrect = (await strip.getAttribute('data-tone')) === 'ok';
  expect(row.correct).toBe(shownCorrect as unknown as number);

  const text = await strip.innerText();
  const range = /, ([+−]?\d+) to ([+−]?\d+) counts/.exec(text);
  if (!shownCorrect && range) {
    const lo = Number(range[1]!.replace('−', '-'));
    const hi = Number(range[2]!.replace('−', '-'));
    expect(0 >= lo && 0 <= hi).toBe(false);
  } else if (!shownCorrect) {
    expect(0 === (row.correctTc as number)).toBe(false);
  }
});

/* V3-4's soft "get fluent first" note on the picker gave way to the ladder's  */
/* "Start here" / "After: X" labels (Track 1, 2026-11-07): drills-labels.spec. */

/* R2's other half: an interruption you cannot yet absorb does not train        */
/* robustness, it makes the count wrong. Same soft nudge, on the count drill's  */
/* own Distractions control.                                                    */
test('count drill: turning distractions on before fluency says so, and still turns them on', async ({
  page,
}) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);

  const distractions = page.locator('.settings-row', { hasText: 'Distractions' });
  await expect(page.locator('.count-setup')).not.toContainText('get fluent at the plain count drill first');

  await distractions.getByRole('button', { name: 'Occasional', exact: true }).click();
  await expect(page.locator('.count-setup')).toContainText('get fluent at the plain count drill first');
  // Soft: the setting took effect regardless.
  await expect(distractions.getByRole('button', { name: 'Occasional', exact: true })).toHaveClass(
    /segmented-btn-active/,
  );
});

test('count drill: a fluent learner gets no distraction nudge', async ({ page }) => {
  // F15: the shared fluency rule counts paced runs of at least one deck,
  // at table pace (T2-2A: 550 ms a card).
  const history = Array.from({ length: 10 }, () => ({
    date: '2026-08-03T00:00:00.000Z',
    cards: 52,
    intervalMs: 550,
    correct: true,
  }));
  await withStats(page, { countDrill: { history } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);

  await page
    .locator('.settings-row', { hasText: 'Distractions' })
    .getByRole('button', { name: 'Occasional', exact: true })
    .click();
  await expect(page.locator('.count-setup')).not.toContainText('get fluent at the plain count drill first');
});

/* ==================================================================== */
/* The last row of the 2026-07-26 coverage matrix: the Deviation Quiz's  */
/* OWN Dim screen toggle. Its flashcards twin is covered above, and two  */
/* controls writing one setting is exactly how they drift -- the quiz    */
/* renders its own ZonePad, so nothing about the flashcards test proves  */
/* the quiz's pad obeys the flag.                                       */
/* ==================================================================== */

test('deviation quiz: Dim screen hides its own ZonePad while leaving it tappable', async ({ page }) => {
  await withSettings(page, { audio: { enabled: true } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Deviation quiz');

  await page.getByLabel('Eyes-free audio').check();
  const zonePad = page.locator('.zone-pad');
  await expect(zonePad).toBeAttached();
  await expect(zonePad).not.toHaveClass(/zone-pad-hidden/);

  await page.locator('details.drill-options > summary').click();
  await page.getByLabel(/Dim screen/).check();
  await expect(zonePad).toHaveClass(/zone-pad-hidden/);

  // Dimmed, not gone: a tap still answers, which is the whole point of the
  // setting -- the screen is dark in a car, the pad is not disabled.
  const box = await zonePad.boundingBox();
  if (!box) throw new Error('ZonePad has no bounding box');
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.25);
  await expect(page.locator('.message-strip .result-correct, .message-strip .result-wrong')).toBeVisible();

  const settings = await readSettings(page);
  expect((settings?.audio as { dimZones?: boolean } | undefined)?.dimZones).toBe(true);
});

/* ---------------------------------------------------------------- */
/* R1: the optional shot clock (drills/shotClock.ts).                */
/* ---------------------------------------------------------------- */

/**
 * The half of the shot clock that can only be proved in a browser: a real
 * `setTimeout` firing against a real component, grading a card nobody answered.
 *
 * Driven with the shortest offered limit and a real wait, rather than by
 * simulating a clock. What can go wrong here is timing plumbing -- an effect
 * that never arms, a timer cleared by the wrong dep, a stale run-id guard
 * swallowing the expiry -- and none of that shows up if the clock is faked.
 */
test('flashcards: the shot clock grades an unanswered card as a timeout', async ({ page }) => {
  await withSettings(page, { drill: { shotClockMs: 3000 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Flashcards');

  // The countdown is visible while the answer is awaited.
  await expect(page.getByTestId('shot-clock')).toBeVisible();
  expect(await readStats(page)).toBeNull();

  // Say nothing. The clock should grade it on its own -- no tap, no key.
  // B1: a timeout is a miss like any other -- to the strip, next card dealt.
  await expect(page.locator('[data-testid="result-strip"][data-tone="miss"]')).toBeVisible({ timeout: 8000 });
  await expect(page.locator('.message-strip')).toContainText('Out of time');

  const stats = await readStats(page);
  expect(stats, 'the timeout must have persisted a stats blob').not.toBeNull();
  const mistakes = stats!.mistakes as Record<string, number>;
  expect(mistakes.timeout).toBe(1);
  // Filed apart from the wrong-play taxonomy, which is the whole point of the
  // separate class -- freezing on a cell and misplaying it need different work.
  expect(mistakes['basic-error']).toBe(0);
  expect(mistakes['missed-deviation']).toBe(0);

  // The MEASURED time, not the nominal 3000 -- see the handler's comment.
  const latency = (stats!.latencyHistory as { elapsedMs: number }[]) ?? [];
  expect(latency).toHaveLength(1);
  expect(latency[0]!.elapsedMs).toBeGreaterThanOrEqual(2900);

  // Unpriced: there is no second action for the EV engine to price against.
  expect((stats!.evCost as { history: unknown[] }).history).toHaveLength(0);
});

/**
 * The complement, and the one that would catch the worst failure: a card
 * answered in time must never also be graded as a timeout. A timer left running
 * behind a correction would fire a few seconds later and score the learner
 * twice for one card -- once as they answered it, once as a freeze.
 */
test('flashcards: answering in time cancels the clock, and it never fires behind the correction', async ({ page }) => {
  await withSettings(page, { drill: { shotClockMs: 3000 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Flashcards');

  // B1: the answer deals the next card, whose own clock starts then. Answer
  // late-ish, then wait past the FIRST card's deadline but short of the
  // second's: a first-card timer left running would fire in that gap.
  await page.waitForTimeout(1500);
  await answerAndReadStrip(page, page.locator('.action-bar button.action-btn', { hasText: 'Stand' }));
  await page.waitForTimeout(2000);

  const stats = await readStats(page);
  expect(stats, 'the answered card must have persisted a stats blob').not.toBeNull();
  const mistakes = stats!.mistakes as Record<string, number>;
  expect(mistakes.timeout).toBe(0);
  const latency = (stats!.latencyHistory as { elapsedMs: number }[]) ?? [];
  expect(latency).toHaveLength(1);
});

/** Off is the default, and off must mean no bar and no deadline at all. */
test('flashcards: no shot clock is shown or enforced by default', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Flashcards');

  await expect(page.getByTestId('shot-clock')).toHaveCount(0);

  // Longer than the longest limit on offer, and still awaiting an answer.
  await page.waitForTimeout(4000);
  await expect(page.locator('.message-strip .mistake-card, [data-testid="result-strip"]')).toHaveCount(0);
  expect(await readStats(page)).toBeNull();
});

/** The deviation quiz runs the same clock through the same shared grade path. */
test('deviation quiz: the shot clock grades an unanswered item as a timeout', async ({ page }) => {
  await withSettings(page, { drill: { shotClockMs: 3000 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveText('Deviation quiz');

  await expect(page.getByTestId('shot-clock')).toBeVisible();
  await expect(page.locator('[data-testid="result-strip"][data-tone="miss"]')).toBeVisible({ timeout: 8000 });

  const stats = await readStats(page);
  expect(stats).not.toBeNull();
  expect((stats!.mistakes as Record<string, number>).timeout).toBe(1);
});

/** #52: "Show common hands more often" is gone. */
test('flashcards: there is no "Show common hands more often" option', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await page.locator('details.drill-options > summary').click();
  await expect(page.locator('.count-toggle', { hasText: 'Follow each hand with a look-alike' })).toBeVisible();
  await expect(page.getByText('Show common hands more often')).toHaveCount(0);
});

/**
 * The true-count drill's two usability faults, reported 2026-09-16 as
 * "especially the pausing, just not usable".
 */
test('true count drill: the answer pause starts when the question stops, not when it starts', async ({
  page,
}) => {
  test.setTimeout(30_000);
  // A long pause and a slow voice, so the two clocks are far apart: the
  // question alone takes seconds, and the old code would have answered
  // almost immediately after asking.
  await withSettings(page, {
    audio: { enabled: true, verbosity: 'results', answerPauseMs: 2000, rate: 1 },
  });

  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'True count drill', exact: true }).click();
  await page.getByLabel('Eyes-free audio').check();

  const started = Date.now();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'I had it' })).toBeVisible({ timeout: 15_000 });
  const elapsed = Date.now() - started;

  // The question is ~45 characters, about 2.8s of speech at rate 1, so the
  // answer must not arrive before roughly speech + pause. The old behaviour
  // answered at the bare 2000ms and would fail this outright.
  expect(elapsed).toBeGreaterThan(4000);
});

test('true count drill: it asks the next question on its own', async ({ page }) => {
  test.setTimeout(60_000);
  await withSettings(page, {
    audio: { enabled: true, verbosity: 'results', answerPauseMs: 300 },
  });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'True count drill', exact: true }).click();
  await page.getByLabel('Eyes-free audio').check();
  await page.getByRole('button', { name: 'Start', exact: true }).click();

  await page.getByRole('button', { name: 'I missed it' }).click({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'I missed it' })).toBeVisible({ timeout: 20_000 });

  const log = await page.evaluate(() => window.__speechLog ?? []);
  expect(log.filter((l) => l.startsWith('Running count')).length).toBeGreaterThan(1);
});

/**
 * #11: in a drill, Surrender is dark on soft hands (no chart surrenders one)
 * while hard hands keep it at a table that offers late surrender.
 */
for (const { category, enabled } of [
  { category: 'soft', enabled: false },
  { category: 'hard', enabled: true },
] as const) {
  test(`flashcards: Surrender is ${enabled ? 'live' : 'disabled'} on a ${category} hand`, async ({ page }) => {
    await withSettings(page, { drill: { flashCategory: category } });
    await page.goto('/?e2e=1');
    await page.getByRole('button', { name: 'Drills', exact: true }).click();
    await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
    const surrender = page.locator('.action-bar button.action-btn', { hasText: 'Surrender' });
    if (enabled) await expect(surrender).toBeEnabled();
    else await expect(surrender).toBeDisabled();
  });
}

test('count drill: distraction Difficulty "Hard" is chosen in the options and poses two-digit sums', async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 0.42;
  });
  await withSettings(page, {
    drill: {
      countIntervalMs: 150,
      countLengthCards: 4,
      countGroup: 1,
      distractionFreq: 'relentless',
      distractionMode: 'generic',
    },
  });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);

  const row = page.getByTestId('count-distraction-difficulty');
  await expect(row.getByRole('button', { name: 'Normal', exact: true })).toHaveClass(/segmented-btn-active/);
  await row.getByRole('button', { name: 'Hard', exact: true }).click();
  await expect(row.getByRole('button', { name: 'Hard', exact: true })).toHaveClass(/segmented-btn-active/);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('bjtrainer.settings.v1')!));
  expect(stored.drill.distractionDifficulty).toBe('hard');

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.distraction-area')).toBeVisible({ timeout: 10_000 });
  const prompt = (await page.locator('.distraction-prompt').innerText()).replace(/−/g, '-');
  const m = /^(\d+) ([+\-×]) (\d+)$/.exec(prompt);
  expect(m, prompt).not.toBeNull();
  expect(Math.max(Number(m![1]), Number(m![3]))).toBeGreaterThanOrEqual(12);
});

/** The arithmetic on screen, evaluated: real minus signs, × and ÷. */
function solveExpert(prompt: string): number {
  const m = /^\s*(-?\d+)\s*([+\-×÷])\s*\(?(-?\d+)\)?\s*$/.exec(prompt.replace(/−/g, '-'));
  if (!m) throw new Error(`unparsed distraction prompt: ${JSON.stringify(prompt)}`);
  const a = Number(m[1]);
  const b = Number(m[3]);
  return m[2] === '+' ? a + b : m[2] === '-' ? a - b : m[2] === '÷' ? a / b : a * b;
}

test('owner 2026-11-10: count drill Expert -- a .5 division typed with the .5 key is graded right, its whole part wrong', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    Math.random = () => 0.42;
  });
  await withSettings(page, {
    drill: {
      countIntervalMs: 150,
      countLengthCards: 40,
      countGroup: 1,
      distractionFreq: 'relentless',
      distractionMode: 'generic',
    },
  });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Count drill', exact: true }).click();
  await openCountOptions(page);
  const row = page.getByTestId('count-distraction-difficulty');
  await row.getByRole('button', { name: 'Expert', exact: true }).click();
  await expect(row.getByRole('button', { name: 'Expert', exact: true })).toHaveClass(/segmented-btn-active/);
  await expect(page.locator('.settings-note-row', { hasText: 'Division' })).toHaveText('Division with answers that can end in .5, like 63 ÷ 6.');
  expect((await page.evaluate(() => JSON.parse(localStorage.getItem('bjtrainer.settings.v1')!))).drill.distractionDifficulty).toBe('expert');
  await page.getByRole('button', { name: 'Start', exact: true }).click();

  // Every distraction answered right on the keypad, except the first .5 one,
  // which gets its whole part: graded exactly, it must be a wrong row.
  const intended: boolean[] = [];
  const asked: string[] = [];
  let halvesWrong = 0;
  let halvesRight = 0;
  for (let guard = 0; guard < 400; guard++) {
    const state = await page.evaluate(() => {
      if (document.querySelector('.drill-result')) return 'result' as const;
      const d = document.querySelector('.distraction-area .distraction-prompt');
      if (d) return { prompt: (d as HTMLElement).innerText };
      if (document.querySelector('.numpad')) return 'answer' as const;
      return 'flashing' as const;
    });
    if (state === 'result') break;
    if (state === 'flashing') {
      await page.waitForTimeout(150);
      continue;
    }
    const pad = page.locator('.numpad');
    if (state === 'answer') {
      await pad.locator('.numpad-btn', { hasText: /^3$/ }).click();
      await pad.locator('.numpad-ok').click();
      continue;
    }
    asked.push(state.prompt);
    const answer = solveExpert(state.prompt);
    await expect(pad.getByTestId('numpad-half')).toHaveCount(state.prompt.includes('÷') ? 1 : 0);
    let typed = answer;
    if (!Number.isInteger(answer)) {
      if (halvesWrong === 0) {
        typed = Math.trunc(answer);
        halvesWrong++;
      } else halvesRight++;
    }
    if (typed < 0) await pad.getByRole('button', { name: 'Plus or minus' }).click();
    for (const d of String(Math.trunc(Math.abs(typed)))) await pad.locator('.numpad-btn', { hasText: new RegExp(`^${d}$`) }).click();
    if (!Number.isInteger(typed)) {
      await pad.getByTestId('numpad-half').click();
      await expect(pad.locator('.numpad-display')).toHaveText(String(typed).replace('-', '−'));
    }
    await pad.locator('.numpad-ok').click();
    intended.push(typed === answer);
    await expect(page.locator('.distraction-prompt', { hasText: state.prompt })).toHaveCount(0, { timeout: 5000 }).catch(() => {});
  }
  await expect(page.locator('.drill-result')).toBeVisible({ timeout: 15_000 });
  expect(halvesWrong, asked.join(' | ')).toBe(1);
  expect(halvesRight, asked.join(' | ')).toBeGreaterThanOrEqual(1);
  const stats = await readStats(page);
  const rows = (stats.distraction?.history ?? []) as { answerCorrect: boolean }[];
  expect(rows.map((r) => r.answerCorrect), asked.join(' | ')).toEqual(intended);
});
