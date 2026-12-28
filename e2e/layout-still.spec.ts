import { test, expect, type Locator, type Page } from '@playwright/test';
import { withSettings, openCountOptions } from './helpers';

/**
 * 2026-12-28 (owner): choosing an option must not move the page. Notes that
 * came and went with a value, and rows a mode removed, pushed everything --
 * sometimes the very switch just tapped. A sub-form opening under its own
 * switch is allowed to push what is below it; it never moves the switch.
 */
test.use({ viewport: { width: 375, height: 762 } });

async function openDrill(page: Page, name: string) {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
}

/** Tap `control` and hold every one of `still` (and the control) to within 1.5px. */
async function staysPut(control: Locator, still: Locator[] = []) {
  await control.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const all = [control, ...still];
  const at = () => Promise.all(all.map(async (l) => (await l.boundingBox())!));
  const before = await at();
  await control.click();
  await control.page().waitForTimeout(250);
  const after = await at();
  before.forEach((b, i) => {
    expect(Math.abs(after[i]!.y - b.y), `#${i} moved down/up`).toBeLessThanOrEqual(1.5);
    // Bold active labels nudge a control up to 3px sideways; a wrap or slide is far more.
    expect(Math.abs(after[i]!.x - b.x), `#${i} moved sideways`).toBeLessThanOrEqual(4);
  });
}

const row = (page: Page, text: string) => page.locator('.settings-row', { hasText: text }).first();
const pick = (page: Page, text: string, name: string) => row(page, text).getByRole('button', { name, exact: true });
const box = (page: Page, text: string) => page.locator('label', { hasText: text }).locator('input');

test('count drill: choosing a value moves nothing', async ({ page }) => {
  await openDrill(page, 'Count drill');
  await openCountOptions(page);
  const start = page.locator('.count-setup .settings-note-row, .count-setup .easy-first-note').last();
  await staysPut(pick(page, 'Checkpoints', '1'), [start]);
  await staysPut(pick(page, 'Checkpoints', '1\u00a0or\u00a02'), [start]);
  const messy = page.locator('label', { hasText: 'Messy cards' });
  for (const v of ['Neg-first', 'Pos-first', 'Big', 'None']) await staysPut(pick(page, 'Count bias', v), [messy]);
  await staysPut(box(page, 'Pace pressure'), [row(page, 'Count bias')]);
  await staysPut(box(page, 'Step the pace up'), [row(page, 'Next card')]);
});

test('count drill: a mode switch never moves itself', async ({ page }) => {
  await openDrill(page, 'Count drill');
  await openCountOptions(page);
  const messy = page.locator('label', { hasText: 'Messy cards' });
  await staysPut(pick(page, 'Next card', 'On tap'), [messy]);
  await staysPut(pick(page, 'Next card', 'Auto'), [messy]);
  for (let i = 0; i < 2; i++) await staysPut(box(page, 'Countdown'), [row(page, 'Next card'), messy]);
  for (let i = 0; i < 2; i++) await staysPut(box(page, 'Timed challenge'), [row(page, 'Next card')]);
  for (let i = 0; i < 2; i++) await staysPut(box(page, 'Eyes-free audio'), [row(page, 'Next card')]);
});

test('true count drill: Strict and Practice never move each other', async ({ page }) => {
  await openDrill(page, 'True count drill');
  await box(page, 'Eyes-free audio').check();
  await staysPut(box(page, 'Practice only'), [box(page, 'Strict mode'), box(page, 'Keep going')]);
  await staysPut(box(page, 'Strict mode'), [box(page, 'Practice only'), box(page, 'Keep going')]);
});

test('Play gear: the checks and the shoe settings stay put', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Play settings' }).click();
  const sheet = page.getByRole('dialog', { name: 'Play settings' });
  const check = (name: string) => sheet.getByRole('checkbox', { name, exact: true });
  const players = sheet.locator('.settings-row', { hasText: 'Players with you' });
  await staysPut(check('Count checks'), [players]);
  await staysPut(check('Deviations'), [players]);
  await staysPut(check('Bet checks'), [players]);
});

test('Index test: an answer does not move the keypad', async ({ page }) => {
  await openDrill(page, 'Deviation quiz');
  await page.getByRole('button', { name: 'Index test', exact: true }).click();
  const five = page.locator('.numpad').getByRole('button', { name: '5', exact: true });
  await five.click();
  const before = (await five.boundingBox())!.y;
  await page.locator('.numpad-ok').click();
  await expect(page.getByTestId('index-test-result')).toBeVisible();
  await page.waitForTimeout(300);
  expect(Math.abs((await five.boundingBox())!.y - before)).toBeLessThanOrEqual(2);
});

test('Variant hands: eyes-free leaves Back and its own switch tappable', async ({ page }) => {
  await withSettings(page, { audio: { enabled: true } });
  await openDrill(page, 'Variant hands');
  const eyesFree = box(page, 'Eyes-free');
  await eyesFree.check();
  await expect(page.locator('.zone-pad')).toBeVisible();
  await eyesFree.uncheck({ timeout: 3000 });
  await expect(page.locator('.zone-pad')).toHaveCount(0);
});

for (const drill of ['Deviation quiz', 'Mixed']) {
  test(`${drill}: a wrong answer never scrolls the page`, async ({ page }) => {
    // His phone's home-indicator inset; headless reports none.
    await page.addInitScript(() => {
      let i = 0;
      Math.random = () => (i++ * 0.37) % 1;
      document.addEventListener('DOMContentLoaded', () => {
        const s = document.createElement('style');
        s.textContent = ':root{--safe-bottom:34px !important}';
        document.head.appendChild(s);
      });
    });
    await openDrill(page, drill);
    let misses = 0;
    for (let i = 0; i < 8; i++) {
      await page.locator('.action-bar button:enabled').nth(i % 2).click();
      await page.waitForTimeout(500);
      if (await page.locator('[data-testid="result-strip"][data-tone="miss"]').count()) misses++;
      expect(await page.evaluate(() => window.scrollY), `answer ${i + 1}`).toBeLessThanOrEqual(1);
    }
    expect(misses).toBeGreaterThan(1);
  });
}

test('Charts: tapping a cell below an open note keeps that cell under the finger', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Charts', exact: true }).click();
  const cells = page.locator('[data-index-cell]');
  const rows = await cells.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.indexCell!.split(':').slice(0, 2).join(':')));
  await cells.first().click();
  await expect(page.getByTestId('chart-index-note')).toBeVisible();
  await staysPut(cells.nth(rows.findIndex((r) => r !== rows[0])));
});
