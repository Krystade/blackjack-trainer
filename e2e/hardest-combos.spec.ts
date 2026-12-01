import { test, expect, type Page } from '@playwright/test';
import { withStats, statsTab } from './helpers';

const t = (n: number, wrong: number, paceMs: number) => ({ recent: '0'.repeat(wrong) + '1'.repeat(n - wrong), n, paceMs });
const section = (page: Page) =>
  page.locator('details.stats-section').filter({ has: page.locator('summary', { hasText: 'Hardest combos' }) });

async function open(page: Page) {
  await page.goto('/?e2e=1');
  await page.locator('.home-stats-link').click();
  await statsTab(page, 'Over time');
}

// Note 1 (owner 2026-11-30): same total, different cards, judged on your answers.
test('Hardest combos lists the slow combo first and leaves even totals out', async ({ page }) => {
  await withStats(page, {
    comboStats: {
      'h15:7+8': t(20, 4, 2100), 'h15:6+9': t(20, 1, 1400), 'h15:5+10': t(20, 0, 900),
      'h12:2+10': t(15, 0, 900), 'h12:3+9': t(15, 0, 950),
    },
  });
  await open(page);
  const s = section(page);
  const rows = s.locator('tr[data-combo]');
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toHaveAttribute('data-combo', 'h15:7+8');
  await expect(rows.first()).toContainText('8 + 7');
  await expect(rows.first()).toContainText('80%');
  await expect(rows.first()).toContainText('2.1 s');
  await expect(s.locator('tr.is-hard')).toHaveCount(1);
  if (process.env.COMBO_SHOT) await s.screenshot({ path: process.env.COMBO_SHOT });
});

test('Hardest combos with too little data says so', async ({ page }) => {
  await open(page);
  const s = section(page);
  await expect(s.getByTestId('combos-empty')).toBeVisible();
});
