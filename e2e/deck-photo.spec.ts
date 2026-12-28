import { test, expect, type Page } from '@playwright/test';
import { readStats, statsTab, withProfile, withStats } from './helpers';

/** 2026-12-28 (Jack): Deck estimation on real tray photos, and which way the reads lean. */

type Row = { actualDecks: number; guess: number; tray?: string };

async function startDrill(page: Page): Promise<void> {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deck estimation', exact: true }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
}

async function rows(page: Page): Promise<Row[]> {
  return ((await readStats(page))?.deckEstimation as { history: Row[] } | undefined)?.history ?? [];
}

const photoRows = (n: number, miss: number) =>
  Array.from({ length: n }, () => ({
    date: new Date().toISOString(), actualDecks: 3, guess: 3 + miss, errorDecks: Math.abs(miss), correct: false, tray: 'photo',
  }));

for (const decks of [2, 6, 8] as const) {
  test(`${decks}-deck shoe: the photo on screen is the count being graded, tray and all in frame`, async ({ page }) => {
    await withProfile(page, { rules: { decks } });
    await startDrill(page);
    const frame = page.locator('.deck-photo-frame');
    for (let i = 0; i < 4; i++) {
      await expect(frame).toHaveAttribute('data-tray', 'photo');
      const img = frame.locator('img');
      const shown = await img.evaluate((el: HTMLImageElement) => ({
        cards: Number(/(\d{3})\.webp$/.exec(el.src)![1]),
        width: el.naturalWidth,
        img: el.getBoundingClientRect().toJSON() as DOMRect,
        box: el.parentElement!.getBoundingClientRect().toJSON() as DOMRect,
      }));
      expect(shown.width).toBeGreaterThan(0);
      // The photo covers its window (a pixel of border and rounding allowed).
      expect(shown.img.left).toBeLessThanOrEqual(shown.box.left + 2);
      expect(shown.img.top).toBeLessThanOrEqual(shown.box.top + 2);
      expect(shown.img.right).toBeGreaterThanOrEqual(shown.box.right - 2);
      expect(shown.img.bottom).toBeGreaterThanOrEqual(shown.box.bottom - 2);

      await page.locator('.deck-guess-btn').last().click();
      const row = (await rows(page)).at(-1)!;
      expect(row.tray).toBe('photo');
      expect(Math.round((decks - row.actualDecks) * 52)).toBe(shown.cards);
      // The last button is the whole shoe, always too many.
      await expect(page.locator('.result-detail').first()).toContainText('too many');
      await page.waitForTimeout(700); // the double-tap guard on Next
      await page.getByRole('button', { name: 'Next', exact: true }).click();
    }
  });
}

test('a photo that will not load falls back to the drawn tray and is left out of the lean', async ({ page }) => {
  await page.route('**/tray/*.webp', (r) => r.abort());
  await startDrill(page);
  await expect(page.locator('.deck-tray-frame')).toBeVisible();
  await expect(page.locator('.deck-photo-frame')).toHaveCount(0);
  await page.locator('.deck-guess-btn').first().click();
  expect((await rows(page))[0]!.tray).toBeUndefined();
  await expect(page.getByTestId('deck-lean')).toContainText('0 so far');
});

test('a photo that hangs falls back too, and nothing can be answered before a tray shows', async ({ page }) => {
  await page.route('**/tray/*.webp', () => {}); // never answered
  await startDrill(page);
  await expect(page.locator('.deck-guess-btn').first()).toBeDisabled();
  await expect(page.locator('.deck-tray-frame')).toBeVisible({ timeout: 8000 });
  await expect(page.locator('.deck-guess-btn').first()).toBeEnabled();
});

test('the lean shows in the drill and in Stats', async ({ page }) => {
  await withStats(page, { deckEstimation: { history: photoRows(19, 0.5) } });
  await startDrill(page);
  await page.locator('.deck-guess-btn').last().click();
  await expect(page.getByTestId('deck-lean')).toContainText('too many decks left on average. That makes your bets too small.');

  await page.locator('.drill-back-btn', { hasText: 'Back' }).click();
  await page.locator('.tab-bar').getByRole('button', { name: 'Home', exact: true }).click();
  await page.locator('.home-stats-link').click();
  await statsTab(page, 'Drills');
  await expect(page.getByTestId('stats-deck-lean')).toContainText('too many decks left on average');
});

test('the photo credit links to the license that ships with them', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Deck estimation', exact: true }).click();
  const href = await page.locator('.deck-photo-credit a').evaluate((a: HTMLAnchorElement) => a.href);
  const text = await (await page.request.get(href)).text();
  expect(text).toContain('Copyright (c) 2022 Maros Hluska');
});
