import { test, expect, type Page } from '@playwright/test';
import { withSettings } from './helpers';

/**
 * Owner 2027-01-01: Drive, then Cancel on the microphone prompt, soft-locked
 * the app. The dead mic's "tap anywhere to turn it back on" took EVERY tap,
 * "Turn off eyes-free" and Back included, and each one only asked again.
 */

/** An engine whose every start is refused, as after Cancel on the iOS prompt. */
async function withRefusedMic(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown> & { __micAsks: number };
    w.__micAsks = 0;
    class RefusedRecognition {
      onend: (() => void) | null = null;
      onerror: ((e: { error?: string }) => void) | null = null;
      start(): void {
        w.__micAsks++;
        setTimeout(() => {
          this.onerror?.({ error: 'not-allowed' });
          this.onend?.();
        }, 0);
      }
      abort(): void {
        this.onend?.();
      }
    }
    w.SpeechRecognition = RefusedRecognition;
    w.webkitSpeechRecognition = RefusedRecognition;
    window.localStorage.setItem('e2e.eyesFreeStill', '1');
  });
}

const asks = (page: Page) => page.evaluate(() => (window as unknown as { __micAsks: number }).__micAsks);
const deadLines = (page: Page) =>
  page.evaluate(() => ((window as unknown as { __speechLog?: string[] }).__speechLog ?? []).filter((t) => t.startsWith('The microphone has stopped')));

async function driveAndRefuse(page: Page): Promise<void> {
  await withRefusedMic(page);
  await withSettings(page, { audio: { enabled: true }, lastDrive: { mode: 'flash', voice: true } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drive: Flashcards' }).click();
  await expect(page.getByTestId('eyes-free-still')).toBeVisible();
  // Announced, which is also when the waking tap is armed.
  await expect.poll(() => deadLines(page).then((l) => l.length)).toBe(1);
}

test('Drive with the mic refused: one tap on Turn off eyes-free gives the screen back', async ({ page }) => {
  await driveAndRefuse(page);
  const before = await asks(page);

  await page.getByRole('button', { name: 'Turn off eyes-free' }).click();
  await expect(page.getByTestId('eyes-free-still')).toHaveCount(0);
  // The refused mic goes off with it, so nothing is left to take the next tap.
  await expect(page.getByRole('checkbox', { name: 'Voice answers' })).not.toBeChecked();
  expect(await asks(page), 'leaving asked for the microphone again').toBe(before);
  // Drive itself still opens with voice next time.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bjtrainer.settings.v1') ?? '{}').lastDrive)).toEqual({ mode: 'flash', voice: true });

  await page.locator('.drill-topbar').getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveCount(0);
});

test('Drive with the mic refused: a tap elsewhere on the card still asks again, and the button still works after', async ({ page }) => {
  await driveAndRefuse(page);
  const before = await asks(page);
  await page.getByText('Listen and answer out loud.').click();
  await expect.poll(() => asks(page)).toBe(before + 1);
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Turn off eyes-free' }).click();
  await expect(page.getByTestId('eyes-free-still')).toHaveCount(0);
});

async function voiceOnAndRefuse(page: Page): Promise<void> {
  await withRefusedMic(page);
  await withSettings(page, { audio: { enabled: true } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Voice answers' }).check();
  await expect.poll(() => deadLines(page).then((l) => l.length)).toBe(1);
}

test('eyes on, mic refused: Back and the Voice switch are never taken', async ({ page }) => {
  await voiceOnAndRefuse(page);
  const before = await asks(page);
  await page.getByRole('checkbox', { name: 'Voice answers' }).uncheck();
  await expect(page.locator('.voice-status')).toHaveCount(0);
  expect(await asks(page)).toBe(before);

  await page.getByRole('checkbox', { name: 'Voice answers' }).check();
  await expect(page.locator('.voice-status')).toHaveAttribute('data-voice-state', 'denied');
  await page.locator('.drill-topbar').getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.locator('.drill-heading')).toHaveCount(0);
});

test('eyes on, mic refused again on the waking tap: the next tap answers the card', async ({ page }) => {
  await voiceOnAndRefuse(page);
  const before = await asks(page);
  const stand = page.getByRole('button', { name: 'Stand', exact: true });
  await stand.click(); // the waking tap: asks, and is refused again
  await expect.poll(() => asks(page)).toBe(before + 1);
  await expect(page.locator('.voice-status')).toHaveAttribute('data-voice-state', 'denied');
  await page.waitForTimeout(300);
  const spoken = await page.evaluate(() => ((window as unknown as { __speechLog?: string[] }).__speechLog ?? []).length);
  await stand.click();
  await expect
    .poll(() => page.evaluate((n) => ((window as unknown as { __speechLog?: string[] }).__speechLog ?? []).length > n, spoken))
    .toBe(true);
  expect(await asks(page), 'it asked a third time').toBe(before + 1);
});
