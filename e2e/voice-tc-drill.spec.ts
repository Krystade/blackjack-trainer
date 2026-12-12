import { test, expect, type Page } from '@playwright/test';
import { sayOnceListening, withSettings, withProfile } from './helpers';

/**
 * The true-count drill, answered out loud.
 *
 * Same shape as the count drill, for the same reason: eyes-free spoke a
 * question into the car and then wanted a keypad. The answer is a number, so
 * it is a PROPOSAL -- read back before anything is submitted, because a
 * misheard digit would otherwise score the attempt against an answer nobody
 * gave.
 */

async function withFakeEngine(page: Page): Promise<void> {
  await page.addInitScript(() => {
    class FakeRecognition {
      continuous = false;
      interimResults = true;
      lang = '';
      phrases: unknown[] = [];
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
          // Safari fires audiostart right after start; without it the app waits out AUDIOSTART_GRACE_MS.
          this.onaudiostart?.();
        }, 0);
      }

      abort(): void {
        this.onend?.();
      }
    }
    const w = window as unknown as Record<string, unknown>;
    w.SpeechRecognition = FakeRecognition;
    w.webkitSpeechRecognition = FakeRecognition;
  });
}

/** Say something, having first waited out whatever the app is saying. */
async function sayWhenListening(
  page: Page,
  transcript: string,
  alternatives: string[] = [],
): Promise<void> {
  await sayOnceListening(page, transcript, alternatives);
}

async function spoken(page: Page): Promise<string> {
  const log = await page.evaluate(
    () => (window as unknown as { __speechLog?: string[] }).__speechLog ?? [],
  );
  return log.join(' | ');
}

async function openTcDrill(page: Page, opts: { eyesFree: boolean }): Promise<void> {
  await withFakeEngine(page);
  await withProfile(page);
  await withSettings(page, { audio: { enabled: true, verbosity: 'full', answerPauseMs: 0 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'True count drill', exact: true }).click();
  if (opts.eyesFree) await page.getByLabel('Eyes-free audio').check();
  await page.locator('label', { hasText: 'Voice answers' }).locator('input').check();
  await expect(page.locator('.voice-status')).toHaveAttribute('data-voice-state', 'listening');
}

test('"yes" starts a question without touching Start', async ({ page }) => {
  await openTcDrill(page, { eyesFree: false });
  await expect(page.locator('.count-setup')).toBeVisible();

  await sayWhenListening(page, 'yes');
  await expect(page.locator('.count-setup')).toHaveCount(0);
});

test('a spoken true count becomes a proposal, not an answer', async ({ page }) => {
  await openTcDrill(page, { eyesFree: false });
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.count-voice')).toBeVisible();

  await sayWhenListening(page, 'minus two');
  await expect(page.locator('.count-voice-value')).toHaveText('−2');
  await expect(page.locator('.numpad')).toBeVisible();
});

/**
 * The spoken number reaches the grader, unaltered.
 *
 * Deliberately does NOT recompute the right answer: the app floors RC over
 * decks, and a spec that rounded instead would disagree with it about one
 * question in four -- which is exactly what this test did before. It asserts
 * what CAN be checked from outside: the value submitted is the value said,
 * and the verdict the app rendered agrees with the row it wrote.
 */
test('"yes" submits the proposal, and the graded row is what was said', async ({ page }) => {
  await openTcDrill(page, { eyesFree: false });
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.count-voice')).toBeVisible();

  await sayWhenListening(page, 'minus two');
  await expect(page.locator('.count-voice-value')).toHaveText('−2');
  await sayWhenListening(page, 'yes');

  // #54: eyes-on answers fast-advance; the verdict is the B1 strip.
  const strip = page.getByTestId('result-strip');
  await expect(strip).toBeVisible();
  const history = await page.evaluate(
    () =>
      JSON.parse(window.localStorage.getItem('bjtrainer.stats.v1') ?? '{}')?.trueCount?.history ?? [],
  );
  expect(history).toHaveLength(1);
  expect(history[0].guess).toBe(-2);
  expect(history[0].correct).toBe(history[0].guess === history[0].correctTc);
  await expect(strip).toHaveAttribute('data-tone', history[0].correct ? 'ok' : 'miss');
});

test('"yes" with nothing proposed submits nothing', async ({ page }) => {
  await openTcDrill(page, { eyesFree: false });
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.count-voice')).toBeVisible();

  await sayWhenListening(page, 'yes');
  // The refusal is the app's reaction; only once it is said does an absence
  // mean anything. And `.drill-result` alone proves nothing here -- eyes-on
  // answers fast-advance to the strip (#54), so a wrongly submitted "yes"
  // would never show a result screen. The strip and the stored row would.
  await expect.poll(() => spoken(page)).toContain('I have no true count yet');
  expect(await page.getByTestId('result-strip').count()).toBe(0);
  await expect(page.locator('.drill-result')).toHaveCount(0);
  const history = await page.evaluate(
    () =>
      JSON.parse(window.localStorage.getItem('bjtrainer.stats.v1') ?? '{}')?.trueCount?.history ?? [],
  );
  expect(history).toHaveLength(0);
});

test('a bare "no" clears the proposal and asks the question again', async ({ page }) => {
  await openTcDrill(page, { eyesFree: false });
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.count-voice')).toBeVisible();

  await sayWhenListening(page, 'four');
  await expect(page.locator('.count-voice-value')).toHaveText('+4');
  await sayWhenListening(page, 'no');
  await expect(page.locator('.count-voice-value')).toHaveCount(0);
  await expect(page.locator('.numpad')).toBeVisible();
});

/** The runner-up rescue: the winning reading parses as nothing at all. */
test('a true count ranked second by the engine is still heard', async ({ page }) => {
  await openTcDrill(page, { eyesFree: false });
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.count-voice')).toBeVisible();

  await sayWhenListening(page, 'my nurse tea', ['minus three']);
  await expect(page.locator('.count-voice-value')).toHaveText('−3');
});

test('"yes" claims the eyes-free self-check', async ({ page }) => {
  await openTcDrill(page, { eyesFree: true });
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'I had it' })).toBeVisible({ timeout: 15_000 });

  await sayWhenListening(page, 'yes');
  await expect(page.locator('.drill-result .result-correct')).toHaveText('Correct!');
});

test('a spoken self-report is recorded, and states no guess', async ({ page }) => {
  await openTcDrill(page, { eyesFree: true });
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'I missed it' })).toBeVisible({ timeout: 15_000 });

  await sayWhenListening(page, 'no');
  await expect(page.locator('.drill-result .result-wrong')).toHaveText('Wrong');

  const history = await page.evaluate(
    () =>
      JSON.parse(window.localStorage.getItem('bjtrainer.stats.v1') ?? '{}')?.trueCount?.history ?? [],
  );
  expect(history).toHaveLength(1);
  expect(history[0].correct).toBe(false);
  expect(history[0].guess).toBeUndefined();
});

test('"yes" on the result screen asks the next question', async ({ page }) => {
  await openTcDrill(page, { eyesFree: true });
  // Keep-going OFF, deliberately. With it on the drill asks the next question
  // by itself and deliberately does NOT offer "say yes for the next one" --
  // an offer followed a second later by the question arriving anyway is the
  // app talking over its own instruction. This test is about the offer, so it
  // has to be in the mode that makes one.
  await page.locator('label', { hasText: 'Keep going' }).locator('input').uncheck();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'I had it' })).toBeVisible({ timeout: 15_000 });
  await sayWhenListening(page, 'yes');
  await expect(page.locator('.drill-result')).toBeVisible();
  expect(await spoken(page)).toContain('Say yes for the next one');

  await sayWhenListening(page, 'yes');
  await expect(page.locator('.drill-result')).toHaveCount(0);
});

/**
 * Owner 2026-12-11: "repeat" says the WHOLE question again, in every phase --
 * it used to say only the proposal, the answer, or the verdict.
 */
async function askedCount(page: Page): Promise<number> {
  const log = await page.evaluate(
    () => (window as unknown as { __speechLog?: string[] }).__speechLog ?? [],
  );
  return log.filter((line) => line.includes('Running count')).length;
}

test('"repeat" with a proposal pending says the question, then the proposal', async ({ page }) => {
  await openTcDrill(page, { eyesFree: false });
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await sayWhenListening(page, 'minus two');
  await expect(page.locator('.count-voice-value')).toHaveText('−2');
  const before = await askedCount(page);

  await sayWhenListening(page, 'repeat');
  await expect.poll(() => askedCount(page)).toBe(before + 1);
  const log = await spoken(page);
  expect(log.slice(log.lastIndexOf('Running count'))).toContain('Correct?');
});

test('"repeat" on the eyes-free self-report says the question again', async ({ page }) => {
  await openTcDrill(page, { eyesFree: true });
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'I had it' })).toBeVisible({ timeout: 15_000 });
  const before = await askedCount(page);

  await sayWhenListening(page, 'repeat');
  await expect.poll(() => askedCount(page)).toBe(before + 1);
  const log = await spoken(page);
  expect(log.slice(log.lastIndexOf('Running count'))).toContain('Did you have it?');
});

test('"repeat" on the result says the question before the verdict', async ({ page }) => {
  await openTcDrill(page, { eyesFree: true });
  await page.locator('label', { hasText: 'Keep going' }).locator('input').uncheck();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'I had it' })).toBeVisible({ timeout: 15_000 });
  await sayWhenListening(page, 'yes');
  await expect(page.locator('.drill-result')).toBeVisible();
  const before = await askedCount(page);

  await sayWhenListening(page, 'repeat');
  await expect.poll(() => askedCount(page)).toBe(before + 1);
  const log = await spoken(page);
  expect(log.slice(log.lastIndexOf('Running count'))).toContain('Correct.');
});
