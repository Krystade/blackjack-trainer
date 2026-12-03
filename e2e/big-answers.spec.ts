import { test, expect, type Page } from '@playwright/test';

/**
 * Owner 2026-11-30: Flashcards' answer layout -- Hit | Stand big on top,
 * Surrender | Double | Split below -- in every drill answered with the play
 * buttons. Judged on the rendered boxes, not the class name: Hit and Stand
 * share the top row and are taller than the bottom row's buttons.
 */
const DRILLS: { name: string; init?: string }[] = [
  { name: 'Flashcards' },
  { name: 'Mastery challenge' },
  { name: 'Deviation quiz' },
  { name: 'Mixed' },
  { name: 'Variant hands', init: 'switch' },
];

async function boxOf(page: Page, label: string) {
  const box = await page.locator('.action-bar-actions button.action-btn', { hasText: new RegExp(`^${label}$`) }).boundingBox();
  if (!box) throw new Error(`no ${label} button`);
  return box;
}

for (const drill of DRILLS) {
  test(`${drill.name}: answers in two rows, Hit and Stand big on top`, async ({ page }) => {
    if (drill.init) {
      const preset = drill.init;
      await page.addInitScript((p) => localStorage.setItem('bjtrainer.variant.v1', p), preset);
    }
    // An insurance question (Deviation quiz, Mixed) has no play buttons: a
    // fresh page draws again.
    for (let tries = 0; ; tries++) {
      await page.goto('/?e2e=1');
      await page.getByRole('button', { name: 'Drills', exact: true }).click();
      await page.getByRole('button', { name: drill.name, exact: true }).click();
      const bar = page.locator('.action-bar-actions');
      const ins = page.getByRole('button', { name: 'Decline insurance' });
      await expect(bar.or(ins).first()).toBeVisible();
      if (await bar.isVisible()) break;
      if (tries >= 8) throw new Error('only insurance questions drawn');
    }

    const hit = await boxOf(page, 'Hit');
    const stand = await boxOf(page, 'Stand');
    const double = await boxOf(page, 'Double');
    const split = await boxOf(page, 'Split');
    const surrender = await boxOf(page, 'Surrender');

    expect(Math.abs(hit.y - stand.y)).toBeLessThan(1);
    expect(hit.x).toBeLessThan(stand.x);
    for (const low of [double, split, surrender]) {
      expect(low.y).toBeGreaterThan(hit.y + hit.height - 1);
      expect(hit.height).toBeGreaterThan(low.height + 4);
      expect(Math.abs(low.y - double.y)).toBeLessThan(1);
    }
    expect(surrender.x).toBeLessThan(double.x);
    expect(double.x).toBeLessThan(split.x);
  });
}

test('a short phone keeps the one-row bar', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Mastery challenge', exact: true }).click();
  const hit = await boxOf(page, 'Hit');
  const split = await boxOf(page, 'Split');
  expect(Math.abs(hit.y - split.y)).toBeLessThan(1);
});

test('Rules differences: a play question answers from the bottom bar, Hit and Stand big', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Rules differences', exact: true }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const bar = page.locator('.rules-diff-play');
  await expect(bar).toBeVisible();
  const hit = await bar.getByRole('button', { name: 'Hit', exact: true }).boundingBox();
  const vh = page.viewportSize()!.height;
  // Some questions offer only Hit and Stand: then they are the bottom row.
  if ((await bar.locator('button:not(.is-big)').count()) === 0) {
    expect(hit!.height).toBeGreaterThanOrEqual(64);
    expect(hit!.y + hit!.height).toBeGreaterThan(vh - 60);
    return;
  }
  const other = await bar.locator('button:not(.is-big)').first().boundingBox();
  expect(hit!.height).toBeGreaterThan(other!.height + 4);
  expect(other!.y).toBeGreaterThan(hit!.y + hit!.height - 1);
  expect(other!.y + other!.height).toBeGreaterThan(vh - 60);
});

test('Pair cancellation: tall answers, 0 the widest', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Pair cancellation', exact: true }).click();
  const btns = page.locator('.pair-cancel-answers .action-btn');
  const boxes = await btns.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ w: r.width, h: r.height })));
  expect(boxes).toHaveLength(5);
  for (const b of boxes) expect(b.h).toBeGreaterThanOrEqual(64);
  expect(boxes[2].w).toBeGreaterThan(boxes[0].w + 4);
});
