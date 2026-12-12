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

/**
 * Owner 2026-12-11: eyes-free covers the running drill with one static card
 * whose only control turns eyes-free off. Setup stays usable until Start.
 */
test('the still card covers a running eyes-free drill and its button turns eyes-free off', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('e2e.eyesFreeStill', '1'));
  await withProfile(page);
  await withSettings(page, { audio: { enabled: true, verbosity: 'full', answerPauseMs: 0 } });
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'True count drill', exact: true }).click();
  const card = page.getByTestId('eyes-free-still');

  await page.getByLabel('Eyes-free audio').check();
  await expect(card).toHaveCount(0); // setup: still configurable

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(card).toBeVisible();
  // It is on top: the centre of the screen hits the card, not the drill.
  const hit = await page.evaluate(() => {
    const el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    return !!el?.closest('[data-testid="eyes-free-still"]');
  });
  expect(hit).toBe(true);
  await expect(card).toHaveText(/Eyes-free.*This screen won.t change.*Turn off eyes-free/s);

  await card.getByRole('button', { name: 'Turn off eyes-free' }).click();
  await expect(card).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-eyes-free', '');
});
