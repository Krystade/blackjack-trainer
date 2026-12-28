import { test, expect, type Page } from '@playwright/test';
import { withSettings, withProfile, submitZero, pastCountLeadIn } from './helpers';

/**
 * 2026-12-21 (Jack, option C): every drill's result screen carries a Next run
 * panel -- the settings changed between runs, live -- and "All settings"
 * opens the setup screen as left.
 */

async function openDrill(page: Page, name: string): Promise<void> {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
}

const stored = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('bjtrainer.settings.v1') ?? '{}'));

test('count drill: the result changes the pace for the next run, and All settings opens setup', async ({ page }) => {
  test.setTimeout(60_000); // two runs dealt in real time are ~21s on their own
  await withSettings(page, {
    audio: { enabled: false },
    drill: { countManual: false, countLengthCards: 13, countGroup: 1, countIntervalMs: 500 },
  });
  await openDrill(page, 'Count drill');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await pastCountLeadIn(page);
  await expect(page.locator('.numpad')).toBeVisible({ timeout: 20_000 });
  await submitZero(page);

  const panel = page.getByTestId('next-run');
  await expect(panel).toBeVisible();
  const pace = panel.locator('.settings-row', { hasText: 'Time per card' });
  await expect(pace.locator('.stepper-value')).toHaveText('500ms');
  await pace.locator('.stepper-btn').last().click();
  await expect(pace.locator('.stepper-value')).toHaveText('550ms');
  await expect(pace.locator('.stepper-aside')).toHaveText('28.6s a deck');
  await panel.getByRole('button', { name: 'On tap', exact: true }).click();
  await expect(pace.locator('.stepper-aside')).toHaveText('');
  await panel.getByRole('button', { name: 'Auto', exact: true }).click();
  expect((await stored(page)).drill.countIntervalMs).toBe(550);
  const length = panel.locator('.settings-row', { hasText: 'Length' });
  await length.locator('.stepper-btn').last().click();
  await expect(length.locator('.stepper-value')).toHaveText('26 cards');

  // New run deals with what the panel now says.
  await page.getByRole('button', { name: 'New run', exact: true }).click();
  await pastCountLeadIn(page);
  await expect(page.locator('.count-flash-progress')).toContainText('/ 26');

  // Back to a result, then All settings: the setup screen, settings as left.
  await expect(page.locator('.numpad')).toBeVisible({ timeout: 30_000 });
  await submitZero(page);
  await page.getByTestId('next-run').getByRole('button', { name: /All settings/ }).click();
  await expect(page.locator('.count-setup')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
  await expect(
    page.locator('.count-setup .settings-row', { hasText: 'Time per card' }).locator('.stepper-value'),
  ).toHaveText('550ms');
});

test('deck estimation: shoe size and resolution on the result; All settings opens setup', async ({ page }) => {
  await withProfile(page, { rules: { decks: 2 } });
  await openDrill(page, 'Deck estimation');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.waitForTimeout(700); // answerTooSoon guards a tap within the first instant
  await page.locator('.deck-guess-btn').first().click();
  const panel = page.getByTestId('next-run');
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Quarter', exact: true }).click();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.locator('.deck-guess-btn')).toHaveCount(8); // a 2-deck shoe in quarters
  await page.waitForTimeout(700);
  await page.locator('.deck-guess-btn').first().click();
  await page.waitForTimeout(700);
  await page.getByTestId('next-run').getByRole('button', { name: /All settings/ }).click();
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
});

test('produce the true count: the result carries the count weighting', async ({ page }) => {
  await withProfile(page, { rules: { decks: 1 } });
  await withSettings(page, { audio: { enabled: false }, drill: { countLengthCards: 4, countIntervalMs: 10, countGroup: 1 } });
  await openDrill(page, 'Produce the true count');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.numpad')).toBeVisible();
  await submitZero(page);
  const panel = page.getByTestId('next-run');
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Up', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Up', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', { name: /All settings/ }).click();
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
});
