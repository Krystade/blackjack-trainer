import { test, expect } from '@playwright/test';
import { withProfile, withSettings } from './helpers';

/**
 * Owner 2026-12-11: eyes-free is for driving, so while it is on nothing on
 * any screen moves -- no animation, no transition. Probed with an element
 * that asks for both, so the test fails if the rule goes missing anywhere.
 */
test('eyes-free stops every animation and transition', async ({ page }) => {
  await withProfile(page);
  await withSettings(page, { audio: { enabled: true, verbosity: 'full', answerPauseMs: 0 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'True count drill', exact: true }).click();

  const probe = () =>
    page.evaluate(() => {
      let el = document.getElementById('motion-probe');
      if (!el) {
        el = document.createElement('div');
        el.id = 'motion-probe';
        el.style.animation = 'probe-spin 1s infinite';
        el.style.transition = 'opacity 300ms';
        document.body.appendChild(el);
      }
      const cs = getComputedStyle(el);
      return { animation: cs.animationName, transition: cs.transitionDuration };
    });

  expect(await probe()).toEqual({ animation: 'probe-spin', transition: '0.3s' });

  await page.getByLabel('Eyes-free audio').check();
  await expect(page.locator('html')).toHaveAttribute('data-eyes-free', '');
  expect(await probe()).toEqual({ animation: 'none', transition: '0s' });

  // Still on after leaving the drill: the rule is page-wide, not per screen.
  await page.getByRole('button', { name: /back/i }).first().click();
  expect(await probe()).toEqual({ animation: 'none', transition: '0s' });
});
