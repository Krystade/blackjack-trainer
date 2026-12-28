import { test, expect } from '@playwright/test';
import { withSettings } from './helpers';

/**
 * UI soak, 2026-12-28: a flight from the shoe starts at an offset measured
 * from where the card will land. When the hands re-wrap while it is still in
 * the air, the landing place moves and the offset does not, and the card
 * passes the right edge: the page, and every sheet on it, grew to as much as
 * 445px on a 375px phone. Which taps do that is a matter of milliseconds, so
 * this carries a card out itself.
 */
test.use({ viewport: { width: 375, height: 762 } });

test('a card in flight past the edge never makes the page wider than the phone', async ({ page }) => {
  await withSettings(page, { countCheckEvery: 0 });
  await page.goto('/?e2e=1&seed=2');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.locator('.deal-btn').click();
  await expect(page.locator('.hands-row [data-cid]').first()).toBeVisible();
  await page.waitForTimeout(1200); // the deal's own flights are over (not skipped: after Skip the old page hid this)
  const at = await page.evaluate(async () => {
    const card = [...document.querySelectorAll<HTMLElement>('.hands-row [data-cid]')].at(-1)!;
    card.style.animation = 'none';
    card.style.transform = 'translate(220px, 0)';
    await new Promise((ok) => setTimeout(ok, 200));
    scrollTo(200, 0);
    return { slid: window.scrollX, card: card.getBoundingClientRect().right, page: document.documentElement.scrollWidth };
  });
  expect(at.card + at.slid, 'the card must really be past the edge').toBeGreaterThan(385);
  expect(at.page).toBe(375);
  expect(at.slid, 'the page must not drag sideways').toBe(0);
});
