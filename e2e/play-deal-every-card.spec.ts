import { test, expect, type Page } from '@playwright/test';
import { withProfile, withSettings } from './helpers';

/**
 * Owner 2026-12-28: "When playing normal full hands, I want each card dealt
 * out. I don't want the default to be skipping straight to the final cards."
 *
 * Two things skipped: the dealer's hole card, draws and the result all landed
 * with the player's last action; and from the second round on, a card the same
 * colour as the one it replaced reused its element, so its entrance never ran.
 * Nothing here sets the deal speed: this is the default.
 */
test.use({ viewport: { width: 375, height: 812 } });

type Shot = { t: number; dealer: string[]; result: boolean; bank: string; stand: boolean; insurance: boolean };

/** Log every change of the felt with its time, and every card's entrance. */
async function watch(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __felt: unknown[]; __anims: string[] };
    w.__felt = [];
    w.__anims = [];
    let last = '';
    const look = () => {
      const s = {
        dealer: [...document.querySelectorAll('.dealer-area .card')].map((c) => c.getAttribute('data-card') ?? 'down'),
        result: document.querySelector('.message-result') !== null,
        bank: document.querySelector('.topbar-stat')?.textContent ?? '',
        stand: [...document.querySelectorAll<HTMLButtonElement>('.action-btn')].some((b) => !b.disabled),
        insurance: document.querySelector('.bottom-sheet') !== null,
      };
      const key = JSON.stringify(s);
      if (key !== last) w.__felt.push({ t: performance.now(), ...s });
      last = key;
    };
    new MutationObserver(look).observe(document, { childList: true, subtree: true, attributes: true, characterData: true });
    document.addEventListener('animationstart', (e) => {
      if ((e.target as Element).closest('.table-screen') && /^card-/.test(e.animationName)) w.__anims.push(e.animationName);
    }, true);
  });
}
const log = (page: Page) => page.evaluate(() => (window as unknown as { __felt: Shot[] }).__felt);

async function start(page: Page, seed: number): Promise<void> {
  await page.goto(`/?seed=${seed}&e2e=1`);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
}
const deal = (page: Page) => page.getByRole('button', { name: 'Deal', exact: true }).click();

test('after Stand: the hole card turns, each dealer card lands a beat apart, and only then the result and the money', async ({ page }) => {
  test.setTimeout(120_000);
  await withSettings(page, { feedbackMode: 'test', countCheckEvery: 0 });
  await withProfile(page, { name: 'Every Card' });
  await watch(page);
  let checked = 0;
  for (let seed = 1; seed <= 30 && checked < 2; seed++) {
    await start(page, seed);
    await deal(page);
    if ((await page.locator('.table-screen[data-phase="player"]').count()) === 0) continue;
    const from = (await log(page)).length;
    await page.getByRole('button', { name: 'Stand', exact: true }).click(); // waits for the deal
    await expect(page.locator('.message-result').first()).toBeVisible();
    const after = (await log(page)).slice(from);
    const final = after.at(-1)!;
    if (final.dealer.length < 4) continue; // want at least two draws
    checked++;
    const at = (n: number) => after.find((s) => s.dealer.length === n && !s.dealer.includes('down'))!;
    const beats = [...Array(final.dealer.length - 1).keys()].map((i) => at(i + 2));
    for (let i = 1; i < beats.length; i++) expect(beats[i]!.t - beats[i - 1]!.t).toBeGreaterThan(200);
    const result = after.find((s) => s.result)!;
    expect(result.t - beats.at(-1)!.t).toBeGreaterThan(200);
    // The bankroll gives nothing away before that.
    expect(new Set(after.filter((s) => s.t < result.t).map((s) => s.bank)).size).toBe(1);
  }
  expect(checked).toBe(2);
});

test('the buttons are off until the opening cards are down', async ({ page }) => {
  await withSettings(page, { feedbackMode: 'test', countCheckEvery: 0 });
  await withProfile(page, { name: 'Every Card Buttons', seats: { playerHands: 1, bots: 3, botMistakePct: 0, playerPosition: 0 } });
  await watch(page);
  for (let seed = 1; seed <= 10; seed++) {
    await start(page, seed);
    await deal(page);
    if ((await page.locator('.table-screen[data-phase="player"]').count()) === 0) continue;
    await expect(page.getByRole('button', { name: 'Stand', exact: true })).toBeEnabled();
    const l = await log(page);
    const first = l.find((s) => s.dealer.length > 0)!;
    expect(l.find((s) => s.stand)!.t - first.t).toBeGreaterThan(9 * 300 - 50); // ten cards
    return;
  }
  throw new Error('no playable seed');
});

test('every card of every round makes an entrance, not only the first round\'s', async ({ page }) => {
  await withSettings(page, { feedbackMode: 'test', countCheckEvery: 0, dealSpeedMs: 100 });
  await withProfile(page, { name: 'Every Entrance' });
  await watch(page);
  await start(page, 3);
  for (let round = 1; round <= 5; round++) {
    await page.evaluate(() => { (window as unknown as { __anims: string[] }).__anims = []; });
    await deal(page);
    const stand = page.getByRole('button', { name: 'Stand', exact: true });
    const decline = page.getByRole('button', { name: 'Decline', exact: true });
    const next = page.getByRole('button', { name: 'Deal', exact: true });
    for (;;) {
      await expect(stand.and(page.locator(':enabled')).or(decline).or(next.and(page.locator(':enabled'))).first()).toBeVisible();
      if ((await next.isVisible()) && (await next.isEnabled())) break;
      if (await decline.isVisible()) await decline.click();
      else await stand.click();
    }
    const cards = await page.locator('.table-screen [data-cid], .table-screen .dealer-area .card:not([data-cid]), .table-screen .hand-cards .card:not([data-cid])').count();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __anims: string[] }).__anims.filter((a) => a !== 'card-flip').length), { message: `round ${round}` })
      .toBe(cards);
  }
});

test('Skip mid-deal still deals the dealer\'s cards out later in the round', async ({ page }) => {
  await withSettings(page, { feedbackMode: 'test', countCheckEvery: 0, dealSpeedMs: 1000 });
  await withProfile(page, { name: 'Every Card Skip' });
  for (let seed = 1; seed <= 10; seed++) {
    await start(page, seed);
    await deal(page);
    if ((await page.locator('.table-screen[data-phase="player"]').count()) === 0) continue;
    const skip = page.locator('.fast-forward-btn');
    await skip.click();
    await expect(skip).toHaveCount(0);
    await page.getByRole('button', { name: 'Stand', exact: true }).click();
    // The hole card has not turned yet, and there is no result to see.
    expect(await page.locator('.dealer-area .card-back').count()).toBe(1);
    expect(await page.locator('.message-result').count()).toBe(0);
    await skip.click();
    await expect(page.locator('.dealer-area .card-back')).toHaveCount(0);
    await expect(page.locator('.message-result').first()).toBeVisible();
    return;
  }
  throw new Error('no playable seed');
});
