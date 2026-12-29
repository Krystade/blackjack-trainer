import { test, expect, type Page } from '@playwright/test';
import { readStoredDiagnostics, sayOnceListening, submitZero, withProfile, withSettings, withStats } from './helpers';
import { answersSentence, driveIntroLine } from '../src/guided/lines';
import { driveTransitionCapMs } from '../src/guided/transitionCap';
import { DRIVE_INTRO_LISTEN_MS } from '../src/guided/transitionCap';

/**
 * Wave L (lane v): the guided session. One tap on Home runs warm-up, speed and
 * the rest back to back; each segment ends on its target and the next starts
 * through a short transition, by tap or, in Drive, by voice.
 *
 * Deterministic: a profile past basic strategy (PAST_BASIC: every category on
 * target and a sweep, so counting is the current step) always plans the same
 * 5-minute session -- warm-up, speed and the running count (src/guided/plan.ts;
 * Track 1: only the steps reached) -- whose targets the spec reads from the
 * plan the app stored rather than restating them; a fresh profile plans
 * warm-up and speed alone. Every hand is answered with the play the drill
 * itself advertises (`data-advice`), and the one time target is driven by
 * Playwright's clock.
 */

/** Basic strategy and the repair rung passed: counting is the current step, so it is reached. */
const PAST_BASIC = {
  cellStats: {
    'hard-16-v-10': { right: 30, wrong: 0, lastAt: '' },
    'soft-18-v-9': { right: 30, wrong: 0, lastAt: '' },
    'pair-8-v-A': { right: 30, wrong: 0, lastAt: '' },
  },
  masterySweepsCompleted: 1,
};

const GUIDED_KEY = 'bjtrainer.guided.v1';
const PROGRESS_KEY = 'bjtrainer.progress.v1';

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function base(page: Page): Promise<void> {
  await withProfile(page);
  await withSettings(page, {
    audio: { enabled: true, verbosity: 'full', answerPauseMs: 0 },
    drill: { countIntervalMs: 50, countManual: false, countLengthCards: 10 },
  });
}

/** A guided session already in the store, seeded once per tab (a reload keeps what the app wrote). */
async function seedGuided(page: Page, active: Record<string, unknown>): Promise<void> {
  const blob = JSON.stringify({ version: 1, active: { version: 1, startedAt: Date.now(), day: today(), ...active }, history: [], completed: 0 });
  await page.addInitScript(
    ({ key, json }) => {
      if (window.sessionStorage.getItem('e2e.guidedSeeded') === '1') return;
      window.sessionStorage.setItem('e2e.guidedSeeded', '1');
      window.localStorage.setItem(key, json);
    },
    { key: GUIDED_KEY, json: blob },
  );
}

async function spoken(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __speechLog?: string[] }).__speechLog ?? []);
}

type Planned = { id: string; target: { kind: 'answers'; n: number } | { kind: 'time'; ms: number } };

/** The plan of the session in progress, as the app stored it. */
async function storedPlan(page: Page): Promise<Planned[]> {
  return page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}').active.plan, GUIDED_KEY);
}

function answers(p: Planned): number {
  if (p.target.kind !== 'answers') throw new Error(`${p.id} has a time target`);
  return p.target.n;
}

const strip = (page: Page) => page.getByTestId('guided-strip-progress');
const running = (page: Page, seg: string) => page.locator(`[data-testid="guided-running"][data-segment="${seg}"]`);

/** Answer one hand with the drill's own advised play, and wait for the strip to count it. */
async function answerAdvised(page: Page): Promise<void> {
  const before = await strip(page).textContent();
  const bar = page.locator('.action-bar[data-advice]');
  const advice = (await bar.getAttribute('data-advice'))!;
  await bar.getByRole('button', { name: advice[0]!.toUpperCase() + advice.slice(1), exact: true }).click();
  await expect(strip(page)).not.toHaveText(before!);
}

/** Answer an answer-target segment to its target, checking the count at every step. */
async function answerSegment(page: Page, seg: string, n: number): Promise<void> {
  await expect(running(page, seg)).toBeVisible({ timeout: 8000 });
  for (let i = 1; i <= n; i++) {
    await answerAdvised(page);
    if (i < n) await expect(strip(page)).toHaveText(`${i}/${n}`);
  }
}

test('tap: Home to summary, auto-advancing, crediting the day and "Guided start"', async ({ page }) => {
  await base(page);
  await withStats(page, PAST_BASIC);
  await page.goto('/?e2e=1');
  const card = page.locator('.guided-card');
  await card.getByRole('radio', { name: /^5/ }).click();
  await card.getByRole('button', { name: 'Start guided session' }).click();

  // The transition starts the segment by itself (no tap on Start now).
  await expect(page.locator('[data-testid="guided-transition"][data-segment="warmup"]')).toBeVisible();
  const plan = await storedPlan(page);
  expect(plan.map((p) => p.id)).toEqual(['warmup', 'speed', 'count']);
  const [warm, speed] = [answers(plan[0]!), answers(plan[1]!)];
  await expect(page.getByText(`${warm} answers · segment 1 of 3`)).toBeVisible();
  await answerSegment(page, 'warmup', warm);

  await expect(page.locator('[data-testid="guided-transition"][data-segment="speed"]')).toBeVisible();
  await answerSegment(page, 'speed', speed);

  await expect(running(page, 'count')).toBeVisible({ timeout: 8000 });
  await page.locator('.guided-strip').getByRole('button', { name: 'Skip', exact: true }).click();

  const summary = page.getByTestId('guided-summary');
  await expect(summary).toHaveAttribute('data-outcome', 'completed');
  await expect(page.getByTestId('guided-summary-pct')).toHaveText('100%');
  await expect(summary.locator('tr[data-segment="warmup"]')).toContainText(`${warm}/${warm}`);
  await expect(summary.locator('tr[data-segment="speed"]')).toContainText(`${speed}/${speed}`);
  await expect(summary.locator('tr[data-segment="count"]')).toContainText('skipped');

  // Credited like any drill, through the habit hooks: 25 answers today, and the achievement.
  const progress = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), PROGRESS_KEY);
  expect(progress.days[today()].answers).toBe(warm + speed);
  expect(progress.earned['guided-1']).toBeTruthy();
  const guided = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), GUIDED_KEY);
  expect(guided).toMatchObject({ active: null, completed: 1 });
});

test('time target: ends on the first answer after the time, never on the clock alone', async ({ page }) => {
  await base(page);
  await seedGuided(page, {
    preset: 5,
    drive: false,
    plan: [
      { id: 'count', minutes: 1, target: { kind: 'time', ms: 60_000 }, weak: true },
      { id: 'deviations', minutes: 1, target: { kind: 'answers', n: 5 }, weak: true, indexes: [] },
    ],
    index: 0,
    progress: [
      { answers: 0, right: 0, activeMs: 0 },
      { answers: 0, right: 0, activeMs: 0 },
    ],
    phase: 'intro',
  });
  await page.clock.install();
  await page.goto('/?e2e=1');
  await page.locator('.guided-card').getByRole('button', { name: 'Resume', exact: true }).click();
  await page.getByRole('button', { name: 'Start now' }).click();
  await expect(running(page, 'count')).toBeVisible();

  await expect(page.locator('.numpad')).toBeVisible({ timeout: 20_000 });
  await submitZero(page);
  await expect(page.getByRole('button', { name: 'New run' })).toBeVisible();

  await page.clock.fastForward(65_000);
  await expect(strip(page)).toHaveText('0:00');
  // Time is up, but a run is not cut off: still the count segment.
  await expect(running(page, 'count')).toBeVisible();

  await page.getByRole('button', { name: 'New run' }).click();
  await expect(page.locator('.numpad')).toBeVisible({ timeout: 20_000 });
  await submitZero(page);
  await expect(page.locator('[data-testid="guided-transition"][data-segment="deviations"]')).toBeVisible();
});

async function openFlashcards(page: Page): Promise<void> {
  await page.locator('.tab-bar').getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await expect(page.locator('.action-bar[data-advice]')).toBeVisible();
}

async function withFakeEngine(page: Page): Promise<void> {
  await page.addInitScript(() => {
    class FakeRecognition {
      continuous = false;
      interimResults = true;
      lang = '';
      onstart: (() => void) | null = null;
      onaudiostart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((e: { error?: string }) => void) | null = null;
      onresult: ((e: unknown) => void) | null = null;
      constructor() {
        (window as unknown as { __rec: FakeRecognition }).__rec = this;
      }
      start(): void {
        setTimeout(() => {
          this.onstart?.();
          this.onaudiostart?.();
        }, 0);
      }
      stop(): void {
        this.onend?.();
      }
      abort(): void {
        this.onend?.();
      }
    }
    const w = window as unknown as Record<string, unknown>;
    w.SpeechRecognition = FakeRecognition;
    w.webkitSpeechRecognition = FakeRecognition;
    // A cancel goes in the speech log too, so a line cut off by one shows as
    // followed by it.
    const synth = window.speechSynthesis;
    if (synth) {
      synth.cancel = () => {
        const log = ((window as unknown as { __speechLog?: string[] }).__speechLog ??= []);
        log.push('cancel');
      };
    }
  });
}

function fire(page: Page, text: string): Promise<void> {
  return page.evaluate((t) => {
    const rec = (window as unknown as { __rec?: { onresult?: (e: unknown) => void } }).__rec;
    rec?.onresult?.({ results: [[{ transcript: t }]] });
  }, text);
}

/**
 * Answer by voice and judge it by the strip, not by the "heard" line: that
 * line still shows the previous answer until this one lands, so reading it
 * cannot tell a dropped word (said into the tail of the app's own speech)
 * from a counted one. Said again only if the strip did not move.
 */
async function answerByVoice(page: Page, word: string, expected: string): Promise<void> {
  await expect(async () => {
    await expect(page.locator('.voice-status')).toHaveAttribute('data-voice-state', 'listening', { timeout: 2000 });
    await fire(page, word);
    await expect(strip(page)).toHaveText(expected, { timeout: 1500 });
  }).toPass({ timeout: 20_000 });
}

/**
 * A command takes the drill (and its status bar) off the screen, so there is
 * no "heard" line to read back: wait for an open microphone where there is a
 * status bar, say it, and judge it by what it does. Said again only if the
 * word landed in the app's own speech and was dropped.
 */
async function sayCommand(page: Page, text: string, done: () => Promise<void>): Promise<void> {
  await expect(async () => {
    const status = page.locator('.voice-status');
    if (await status.count()) await expect(status).toHaveAttribute('data-voice-state', 'listening', { timeout: 1000 });
    await fire(page, text);
    await done();
  }).toPass({ timeout: 20_000 });
}

test('Drive: spoken transitions, answers and commands by voice, an answer is never a skip', async ({ page }) => {
  test.setTimeout(90_000);
  await withFakeEngine(page);
  await base(page);
  await withStats(page, PAST_BASIC);
  await page.goto('/?e2e=1');
  const card = page.locator('.guided-card');
  await card.getByRole('radio', { name: /^5/ }).click();
  await page.getByRole('button', { name: 'Drive: Guided session' }).click();

  await expect(running(page, 'warmup')).toBeVisible({ timeout: 15_000 });
  const plan = await storedPlan(page);
  const warm = answers(plan[0]!);
  expect(await spoken(page)).toEqual(
    expect.arrayContaining(['Guided session. Five minutes. Say skip segment, pause session or end session any time.', `First: warm-up. ${answersSentence(warm)}`]),
  );

  // An answer by voice is counted.
  await answerByVoice(page, 'stand', `1/${warm}`);

  // While a drill runs, the bare words are not commands: "split" heard as a
  // lone "skip" (the phone gives one reading), with or without a runner-up,
  // and "plus" heard as "pause", leave the segment where it is.
  for (const [said, alts] of [['skip', []], ['skip', ['split them']], ['pause', []]] as const) {
    await sayOnceListening(page, said, [...alts]);
    // A full round trip after it: the warm-up's own microphone still takes an
    // answer (a pause would have closed it, a skip moved to the next segment).
    await sayOnceListening(page, 'stand');
    await expect(running(page, 'warmup')).toBeVisible();
  }

  await sayCommand(page, 'pause session', () => expect(page.getByTestId('guided-paused')).toBeVisible({ timeout: 1000 }));
  await expect.poll(async () => (await spoken(page)).at(-1)).toBe('Paused.');

  await sayCommand(page, 'resume', () => expect(page.getByTestId('guided-paused')).toBeHidden({ timeout: 1000 }));
  await expect(running(page, 'warmup')).toBeVisible({ timeout: 15_000 });
  expect(await spoken(page)).toContain('Resuming warm-up.');

  await sayCommand(page, 'skip segment', () => expect(page.locator('[data-segment="speed"]')).toBeVisible({ timeout: 1000 }));
  await expect.poll(() => spoken(page)).toContain(`Skipped. Next: speed. ${answersSentence(answers(plan[1]!))}`);

  // The transition listens for a beat after its line, and there (no answer
  // expected) a bare word is a command.
  const transitionMic = page.locator('[data-testid="guided-transition"][data-segment="speed"] .voice-status');
  await expect(async () => {
    await expect(transitionMic).toHaveAttribute('data-voice-state', 'listening', { timeout: 1000 });
    await fire(page, 'pause');
    await expect(page.getByTestId('guided-paused')).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await sayCommand(page, 'resume', () => expect(page.getByTestId('guided-paused')).toBeHidden({ timeout: 1000 }));

  // Speed in Drive is answered by voice like the warm-up, and every answer
  // counts (right or wrong); its microphone also takes the session's commands.
  await expect(running(page, 'speed')).toBeVisible({ timeout: 15_000 });
  const speedN = answers(plan[1]!);
  await answerByVoice(page, 'stand', `1/${speedN}`);
  await answerByVoice(page, 'hit', `2/${speedN}`);
  await sayCommand(page, 'skip segment', () => expect(page.locator('[data-segment="count"]')).toBeVisible({ timeout: 1000 }));
  await expect(running(page, 'count')).toBeVisible({ timeout: 15_000 });

  // Paused over the count, whose unmount cancels speech: the line is said
  // after that, not cut off by it.
  await sayCommand(page, 'pause session', () => expect(page.getByTestId('guided-paused')).toBeVisible({ timeout: 1000 }));
  await expect.poll(async () => (await spoken(page)).filter((x) => x === 'Paused.' || x === 'cancel').at(-1)).toBe('Paused.');
  expect((await spoken(page)).slice(-6)).toContain('cancel');

  await sayCommand(page, 'end session', () => expect(page.getByTestId('guided-summary')).toBeVisible({ timeout: 1000 }));
  await expect(page.getByTestId('guided-summary')).toHaveAttribute('data-outcome', 'ended');
  await expect.poll(async () => (await spoken(page)).some((s) => s.startsWith('Guided session ended.'))).toBe(true);
  const progress = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), PROGRESS_KEY);
  expect(progress.earned?.['guided-1']).toBeUndefined();

  // Over: the page answers as it did before the session (tapped, no microphone).
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await openFlashcards(page);
  await expect(page.locator('label', { hasText: 'Eyes-free audio' }).locator('input')).not.toBeChecked();
  await expect(page.locator('label', { hasText: 'Voice answers' }).locator('input')).not.toBeChecked();
});

test('interrupted: a reload leaves a resume point on Home, with the answers kept', async ({ page }) => {
  await base(page);
  await page.goto('/?e2e=1');
  const card = page.locator('.guided-card');
  await card.getByRole('radio', { name: /^5/ }).click();
  await card.getByRole('button', { name: 'Start guided session' }).click();
  await expect(running(page, 'warmup')).toBeVisible({ timeout: 8000 });
  const warm = answers((await storedPlan(page))[0]!);
  await answerAdvised(page);
  await expect(strip(page)).toHaveText(`1/${warm}`);
  await answerAdvised(page);
  await expect(strip(page)).toHaveText(`2/${warm}`);

  await page.reload();
  const home = page.locator('.tab-bar').getByRole('button', { name: 'Home', exact: true });
  if (!(await card.isVisible())) await home.click();
  await expect(card).toHaveAttribute('data-state', 'resume');
  // A fresh profile: warm-up and speed, the steps reached so far (Track 1).
  await expect(card).toContainText('Warm-up, segment 1 of 2');
  await card.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(page.getByText('Picking up')).toBeVisible();
  await expect(page.getByText(`2 of ${warm} answers · segment 1 of 2`)).toBeVisible();
  await expect(running(page, 'warmup')).toBeVisible({ timeout: 8000 });
  await expect(strip(page)).toHaveText(`2/${warm}`);
});

/* Track 1 (1A): a session covers only the steps reached, and the card says so. */
test('a fresh profile: the card names warm-up and speed, and 15 minutes plans just those two', async ({ page }) => {
  await base(page);
  await page.goto('/?e2e=1');
  const card = page.locator('.guided-card');
  await card.getByRole('radio', { name: /^15/ }).click();
  await expect(card.getByTestId('guided-card-blurb')).toHaveText(
    "Warm-up and speed for now. Running count joins after weak cells and a full sweep.",
  );
  await card.getByRole('button', { name: 'Start guided session' }).click();
  await expect(page.locator('[data-testid="guided-transition"][data-segment="warmup"]')).toBeVisible();
  const plan = await storedPlan(page);
  expect(plan.map((p) => p.id)).toEqual(['warmup', 'speed']);
  // The freed minutes went to the step being learned.
  const mins = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}').active.plan.map((p: { minutes: number }) => p.minutes), GUIDED_KEY);
  expect(mins).toEqual([11, 4]);
  await expect(page.locator('.guided-rail-item')).toHaveCount(2);
});

test('past basic strategy: the card names the count too, and says what joins next', async ({ page }) => {
  await base(page);
  await withStats(page, PAST_BASIC);
  await page.goto('/?e2e=1');
  const card = page.locator('.guided-card');
  await card.getByRole('radio', { name: /^15/ }).click();
  await expect(card.getByTestId('guided-card-blurb')).toHaveText(
    "Warm-up, speed and running count for now. True count joins after running count at table pace.",
  );
});

test('paused, then Home: Resume picks the segment up, not a second pause screen', async ({ page }) => {
  await base(page);
  await page.goto('/?e2e=1');
  const card = page.locator('.guided-card');
  await card.getByRole('radio', { name: /^5/ }).click();
  await card.getByRole('button', { name: 'Start guided session' }).click();
  await expect(running(page, 'warmup')).toBeVisible({ timeout: 8000 });
  const warm = answers((await storedPlan(page))[0]!);
  await answerAdvised(page);
  await page.locator('.guided-strip').getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByTestId('guided-paused')).toBeVisible();

  // The only way out of a running session: Pause, then the tab bar.
  await page.locator('.tab-bar').getByRole('button', { name: 'Home', exact: true }).click();
  await expect(card).toHaveAttribute('data-state', 'resume');
  await card.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(page.locator('[data-testid="guided-transition"][data-segment="warmup"]')).toBeVisible();
  await expect(page.getByTestId('guided-paused')).toHaveCount(0);
  await expect(page.getByText('Picking up')).toBeVisible();
  await expect(running(page, 'warmup')).toBeVisible({ timeout: 8000 });
  await expect(strip(page)).toHaveText(`1/${warm}`);
});

test('no segment shows a drill switch for how to answer: the session decides', async ({ page }) => {
  await base(page);
  const ids = ['warmup', 'speed', 'count', 'truecount', 'deviations', 'bets'];
  await seedGuided(page, {
    preset: 15,
    drive: false,
    plan: ids.map((id) =>
      id === 'count' || id === 'truecount'
        ? { id, minutes: 1, target: { kind: 'time', ms: 60_000 }, weak: false }
        : { id, minutes: 1, target: { kind: 'answers', n: 5 }, weak: false, ...(id === 'warmup' ? { cells: [] } : {}), ...(id === 'deviations' ? { indexes: [] } : {}) },
    ),
    index: 0,
    progress: ids.map(() => ({ answers: 0, right: 0, activeMs: 0 })),
    phase: 'intro',
  });
  await page.goto('/?e2e=1');
  await page.locator('.guided-card').getByRole('button', { name: 'Resume', exact: true }).click();
  for (const id of ids) {
    await expect(page.locator(`[data-testid="guided-transition"][data-segment="${id}"]`)).toBeVisible();
    await page.getByRole('button', { name: 'Start now' }).click();
    await expect(running(page, id)).toBeVisible();
    // The drill is up (its heading), and offers no switch of its own --
    // nor a Back beside the strip's Pause (D14: both paused the session).
    await expect(page.locator('.guided-host .drill-heading').first()).toBeVisible();
    await expect(page.locator('.guided-host').getByRole('button', { name: 'Back', exact: true })).toBeHidden();
    const pause = (await page.locator('.guided-strip').getByRole('button', { name: 'Pause', exact: true }).boundingBox())!;
    expect(pause.height, 'the strip Pause is under 44px').toBeGreaterThanOrEqual(44);
    await expect(page.getByText('Eyes-free audio', { exact: true }), id).toBeHidden();
    await expect(page.getByText('Voice answers', { exact: true }), id).toBeHidden();
    await page.locator('.guided-strip').getByRole('button', { name: 'Skip', exact: true }).click();
  }
  await expect(page.getByTestId('guided-summary')).toBeVisible();
});

test('a count run is never cut off: past the cap mid-run, the segment waits for its answer', async ({ page }) => {
  await base(page);
  await seedGuided(page, {
    preset: 5,
    drive: false,
    plan: [
      { id: 'count', minutes: 1, target: { kind: 'time', ms: 60_000 }, weak: true },
      { id: 'deviations', minutes: 1, target: { kind: 'answers', n: 5 }, weak: true, indexes: [] },
    ],
    index: 0,
    progress: [
      { answers: 0, right: 0, activeMs: 0 },
      { answers: 0, right: 0, activeMs: 0 },
    ],
    phase: 'intro',
  });
  await page.clock.install();
  await page.goto('/?e2e=1');
  await page.locator('.guided-card').getByRole('button', { name: 'Resume', exact: true }).click();
  await page.getByRole('button', { name: 'Start now' }).click();
  await expect(running(page, 'count')).toBeVisible();
  // The first run's answer is being asked for: mid-run, nothing answered yet.
  await expect(page.locator('.numpad')).toBeVisible({ timeout: 20_000 });

  // Well past the cap (time + a minute): neither ended nor idled.
  await page.clock.fastForward(150_000);
  await expect(strip(page)).toHaveText('0:00');
  await expect(running(page, 'count')).toBeVisible();
  await expect(page.getByTestId('guided-paused')).toHaveCount(0);

  // The run's answer is its end, and with the time up, the segment's.
  await submitZero(page);
  await expect(page.locator('[data-testid="guided-transition"][data-segment="deviations"]')).toBeVisible();
});

test('tapped, the session closes a microphone left on, and gives it back after', async ({ page }) => {
  await withFakeEngine(page);
  await base(page);
  await page.goto('/?e2e=1');
  await openFlashcards(page);
  await page.locator('label', { hasText: 'Voice answers' }).locator('input').check();
  await expect(page.locator('.voice-status')).toHaveAttribute('data-voice-state', 'listening');

  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.locator('.tab-bar').getByRole('button', { name: 'Home', exact: true }).click();
  const card = page.locator('.guided-card');
  await card.getByRole('radio', { name: /^5/ }).click();
  await card.getByRole('button', { name: 'Start guided session' }).click();
  await expect(running(page, 'warmup')).toBeVisible({ timeout: 8000 });
  await expect(page.locator('.action-bar[data-advice]')).toBeVisible();
  // No microphone over a tapped segment (its switch is hidden there).
  await expect(page.locator('.voice-status')).toHaveCount(0);

  await page.locator('.guided-strip').getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await openFlashcards(page);
  await expect(page.locator('label', { hasText: 'Voice answers' }).locator('input')).toBeChecked();
  await expect(page.locator('label', { hasText: 'Eyes-free audio' }).locator('input')).not.toBeChecked();
});

test('time with the page hidden is not segment time', async ({ page }) => {
  await base(page);
  await page.addInitScript(() => {
    const w = window as unknown as { __vis: DocumentVisibilityState };
    w.__vis = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => w.__vis });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => w.__vis === 'hidden' });
  });
  await seedGuided(page, {
    preset: 5,
    drive: false,
    plan: [{ id: 'count', minutes: 3, target: { kind: 'time', ms: 180_000 }, weak: true }],
    index: 0,
    progress: [{ answers: 0, right: 0, activeMs: 0 }],
    phase: 'intro',
  });
  await page.clock.install();
  await page.goto('/?e2e=1');
  await page.locator('.guided-card').getByRole('button', { name: 'Resume', exact: true }).click();
  await page.getByRole('button', { name: 'Start now' }).click();
  await expect(running(page, 'count')).toBeVisible();
  await page.clock.fastForward(10_000);
  await expect(strip(page)).toHaveText(/^2:5\d$/);

  const setVisibility = (v: 'hidden' | 'visible') =>
    page.evaluate((state) => {
      (window as unknown as { __vis: string }).__vis = state;
      document.dispatchEvent(new Event('visibilitychange'));
    }, v);
  await setVisibility('hidden');
  await page.clock.fastForward(600_000);
  await setVisibility('visible');
  await page.clock.fastForward(1_000);
  // Ten minutes away cost the segment nothing: still about 2:50 to go.
  await expect(strip(page)).toHaveText(/^2:[45]\d$/);
  await expect(running(page, 'count')).toBeVisible();
});

test('320: the summary keeps its heading clear of the achievement toast that lands with it', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await base(page);
  await seedGuided(page, {
    preset: 5,
    drive: false,
    plan: [
      { id: 'warmup', minutes: 2, target: { kind: 'answers', n: 10 }, weak: true, cells: [] },
      { id: 'speed', minutes: 1, target: { kind: 'answers', n: 5 }, weak: true },
      { id: 'count', minutes: 2, target: { kind: 'time', ms: 120_000 }, weak: true },
    ],
    index: 2,
    progress: [
      { answers: 10, right: 9, activeMs: 60_000, done: true },
      { answers: 5, right: 5, activeMs: 30_000, done: true },
      { answers: 0, right: 0, activeMs: 0 },
    ],
    phase: 'intro',
  });
  await page.goto('/?e2e=1');
  await page.locator('.guided-card').getByRole('button', { name: 'Resume', exact: true }).click();
  await page.getByRole('button', { name: 'Skip segment' }).click();
  await expect(page.getByTestId('guided-summary')).toHaveAttribute('data-outcome', 'completed');
  const toast = page.getByTestId('habit-toast-unlock');
  await expect(toast).toBeVisible();
  const t = (await toast.boundingBox())!;
  for (const sel of ['.guided-summary .guided-kicker', '.guided-summary-title', '[data-testid="guided-summary-pct"]']) {
    const b = (await page.locator(sel).boundingBox())!;
    expect(b.y, `${sel} is under the toast`).toBeGreaterThanOrEqual(t.y + t.height);
  }
});

/**
 * A9: the beat after a Drive transition line is the only place a bare "skip"
 * is a command, and starting the segment unmounts that microphone, throwing
 * away a result still in flight. The car has delivered results 2258ms after
 * the speech ended, so the window must outlast that.
 */
test('Drive: the transition microphone listens long enough after its line for a late result', async ({ page }) => {
  test.setTimeout(60_000);
  await withFakeEngine(page);
  await base(page);
  await page.addInitScript(() => {
    const w = window as unknown as { __transitionGoneAt?: number };
    new MutationObserver(() => {
      if (w.__transitionGoneAt === undefined && document.querySelector('[data-testid="guided-running"]')) {
        w.__transitionGoneAt = Math.round(performance.now());
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto('/?e2e=1');
  const card = page.locator('.guided-card');
  await card.getByRole('radio', { name: /^5/ }).click();
  await page.getByRole('button', { name: 'Drive: Guided session' }).click();
  await expect(running(page, 'warmup')).toBeVisible({ timeout: 15_000 });

  const goneAt = await page.evaluate(() => (window as unknown as { __transitionGoneAt?: number }).__transitionGoneAt);
  expect(goneAt).toBeDefined();
  await expect
    .poll(async () => {
      const raw = await readStoredDiagnostics(page);
      const rows = raw ? (JSON.parse(raw) as Array<{ event?: string; ms?: number; detail?: Record<string, unknown> }>) : [];
      // The transition line's own end (its start plus the harness's estimate,
      // which is when e2e reports it ended). Not the last deafen-until-now: the
      // harness runs the tap's intro line alongside instead of queueing it, and
      // since A9 that line (with the command hint) can outlast the window.
      const line = rows.filter(
        (r) => r.event === 'deafen' && r.detail?.context === 'guided-intro' && String(r.detail?.said ?? '').startsWith('First:'),
      );
      const end = line.length > 0 ? line[line.length - 1]!.ms! + Number(line[line.length - 1]!.detail!.ms) : null;
      return end !== null && end <= goneAt! ? goneAt! - end : null;
    }, { timeout: 10_000 })
    .toBeGreaterThanOrEqual(2500);
});

/**
 * Review of A9: the first Drive transition's cap is computed from the measured
 * clips it queues behind (intro, hint, first line) plus the beat and 3 s.
 */
test('Drive: the first transition cap is the measured lines, the listen beat and 3 s', async ({ page }) => {
  test.setTimeout(60_000);
  await withFakeEngine(page);
  await base(page);
  await page.goto('/?e2e=1');
  const card = page.locator('.guided-card');
  await card.getByRole('radio', { name: /^5/ }).click();
  await page.getByRole('button', { name: 'Drive: Guided session' }).click();
  await expect(running(page, 'warmup')).toBeVisible({ timeout: 15_000 });
  const plan = await storedPlan(page);
  const first = `First: warm-up. ${answersSentence(answers(plan[0]!))}`;
  const want = driveTransitionCapMs([driveIntroLine(5), first], DRIVE_INTRO_LISTEN_MS);
  await expect
    .poll(async () => {
      const raw = await readStoredDiagnostics(page);
      const rows = raw ? (JSON.parse(raw) as Array<{ event?: string; detail?: Record<string, unknown> }>) : [];
      return rows.find((r) => r.event === 'transition-cap')?.detail?.ms ?? null;
    }, { timeout: 10_000 })
    .toBe(Math.round(want));
});
