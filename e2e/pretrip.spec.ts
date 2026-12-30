import { test, expect, type Page } from '@playwright/test';

/**
 * Owner 2026-11-30 (note 5B): the pre-trip check -- five sections on the
 * active profile, no feedback until the end, every section must pass, results
 * kept. Answered here with whatever comes first, so it must end Not ready and
 * keep the result for the trend.
 */
test.use({ viewport: { width: 375, height: 812 } });
const D = new Date(Date.now() - 86_400_000).toISOString();
const STRONG = { 'hard-16-v-10': { right: 30, wrong: 0, lastAt: D }, 'soft-18-v-9': { right: 30, wrong: 0, lastAt: D }, 'pair-8-v-A': { right: 30, wrong: 0, lastAt: D } };
const SHOTS = process.env.PRETRIP_SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pretrip-${name}.png` });
}

test('pre-trip check: the Casino tab opens it, five sections run, results and trend are kept', async ({ page }) => {
  test.setTimeout(180_000);
  await page.clock.install();
  await page.addInitScript((s) => localStorage.setItem('bjtrainer.stats.v1', JSON.stringify({ version: 1, ...s })), { cellStats: STRONG });
  await page.goto('/?e2e=1');
  await page.locator('.tab-bar').getByRole('button', { name: 'Casino', exact: true }).click();
  await page.getByRole('button', { name: 'Pre-trip check', exact: true }).click();
  const screen = page.getByTestId('pretrip');
  await expect(screen).toContainText('no peeking, no hints');
  await shot(page, 'intro');
  await screen.getByRole('button', { name: 'Start', exact: true }).click();

  const progress = page.getByTestId('pretrip-progress');
  for (let guard = 0; guard < 200; guard++) {
    if (await page.getByTestId('pretrip-results').isVisible()) break;
    const section = await progress.getAttribute('data-section');
    if (section === 'basic' || section === 'index') {
      if (guard === 3) await shot(page, 'basic');
      const ins = screen.getByRole('button', { name: 'Decline', exact: true });
      if (await ins.isVisible()) await ins.click();
      else await page.locator('.action-bar button.action-btn:enabled').first().click();
    } else if (section === 'count') {
      await screen.getByRole('button', { name: 'Deal', exact: true }).click();
      await expect(page.getByTestId('pretrip-count-card')).toBeVisible();
      await page.clock.runFor(31_000);
      await page.locator('.numpad-btn', { hasText: /^0$/ }).click();
      await page.keyboard.press('Enter');
    } else if (section === 'tc') {
      await page.locator('.numpad-btn', { hasText: /^1$/ }).click();
      await page.keyboard.press('Enter');
    } else if (section === 'bet') {
      await screen.locator('.pretrip-choice').first().click();
    }
  }
  const results = page.getByTestId('pretrip-results');
  await expect(results).toBeVisible();
  await expect(results.locator('li[data-section]')).toHaveCount(5);
  await expect(results).toHaveAttribute('data-passed', 'false');
  await expect(page.getByTestId('pretrip-verdict')).toContainText('Not ready');
  await expect(results.getByRole('region', { name: 'Past checks' })).toBeVisible();
  await shot(page, 'results');
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('bjtrainer.pretrip.v1') ?? '[]').length);
  expect(kept).toBe(1);

  // Jack 2026-12-20: every miss is a tile with his answer and the right one, none cut off, and the answers are saved.
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bjtrainer.pretrip.v1') ?? '[]')[0].sections);
  const sections = Object.values(saved) as { misses: string[]; details?: { you: string; right: string }[] }[];
  const total = sections.reduce((n, x) => n + x.misses.length, 0);
  expect(total).toBeGreaterThan(8);
  for (const x of sections) expect(x.details ?? []).toHaveLength(x.misses.length);
  await expect(page.getByTestId('pretrip-misscard')).toHaveCount(total);
  const one = sections.find((x) => x.details && x.details.length > 0)!.details![0]!;
  await expect(results.getByLabel('you: ' + one.you).first()).toBeVisible();
  await expect(results.getByLabel('right: ' + one.right).first()).toBeVisible();

  // Owner 2026-12-03: "Drill these" replays the misses with the answer shown.
  await results.getByRole('button', { name: 'Drill these', exact: true }).click();
  await expect(progress).toContainText('left');
  const first = await progress.textContent();
  await answerAny(page, screen);
  const fb = page.getByTestId('pretrip-drill-feedback');
  await expect(fb).toBeVisible();
  await shot(page, 'drill-feedback');
  await fb.getByRole('button').click();
  await expect(fb.or(progress).or(page.getByTestId('pretrip-drill-done')).first()).toBeVisible();
  expect(first).toMatch(/\d+ left/);

  // Note 5C: the trip card, from the active profile.
  await page.getByRole('button', { name: 'Back', exact: true }).first().click();
  await page.getByRole('button', { name: 'Pre-trip check', exact: true }).click();
  await screen.getByRole('button', { name: 'Trip card', exact: true }).click();
  const card = page.getByTestId('trip-card');
  await expect(card).toContainText('Rules');
  await expect(card).toContainText('Your ramp');
  await expect(card.locator('.trip-indexes li')).toHaveCount(8);
  await shot(page, 'trip-card');
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(fits).toBe(true);
  await card.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(screen).toContainText('no peeking, no hints');
});

async function answerAny(page: Page, screen: ReturnType<Page['getByTestId']>) {
  const ins = screen.getByRole('button', { name: 'Decline', exact: true });
  if (await ins.isVisible()) return ins.click();
  const bar = page.locator('.action-bar button.action-btn:enabled');
  if (await bar.count()) return bar.first().click();
  const choice = screen.locator('.pretrip-choice');
  if (await choice.count()) return choice.first().click();
  await page.locator('.numpad-btn', { hasText: /^1$/ }).click();
  await page.keyboard.press('Enter');
}
