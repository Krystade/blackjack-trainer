import { test, expect, type Page } from '@playwright/test';
import { withProfile, withSettings } from './helpers';

/** Owner 2026-12-30: "Don't know" on the Index test, and a review that neither scrolls nor strands its question. */
test.use({ viewport: { width: 375, height: 762 }, isMobile: true, hasTouch: true });

async function openQuiz(page: Page, drill: Record<string, unknown>) {
  await withSettings(page, { drill });
  await withProfile(page);
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills' }).first().click();
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();
}
const deck = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('bjtrainer.quizsr.v1') ?? '{}') as Record<string, { reviews: number }>);

test('Don’t know shows the index, counts as a miss with no guess, and can be undone', async ({ page }) => {
  await openQuiz(page, { quizAsk: 'index' });
  const ask = page.getByTestId('index-test-prompt');
  const id = (await ask.getAttribute('data-deviation-id'))!;
  const dontKnow = page.getByRole('button', { name: 'Don’t know' });
  const ok = page.getByRole('button', { name: 'OK', exact: true });
  await expect(ok).toBeDisabled(); // nothing typed, and Don't know is still open
  const okAt = (await ok.boundingBox())!;
  expect((await dontKnow.boundingBox())!.y).toBeGreaterThanOrEqual(okAt.y + okAt.height);
  await page.waitForTimeout(400); // past the answer-bounce guard
  await dontKnow.click();
  await expect(page.getByTestId('result-strip')).toHaveAttribute('data-tone', 'miss');
  const result = page.getByTestId('index-test-result');
  await expect(result).toContainText('Didn’t know');
  await expect(result).not.toContainText('you said');
  await expect(page.getByTestId('index-test-right-index')).toHaveText(/^Index [+−]?\d+$/);
  expect(Object.entries(await deck(page)).filter(([k]) => k.startsWith(`${id}#`)).map(([, c]) => c.reviews)).toEqual([1]);
  // The taller keypad still leaves the miss strip its room: nothing scrolls.
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(762);

  await page.getByRole('button', { name: 'Wrong tap' }).click();
  await expect(ask).toHaveAttribute('data-deviation-id', id);
  expect(Object.keys(await deck(page)).filter((k) => k.startsWith(`${id}#`))).toEqual([]);
});

test('the insurance question sits by its count, on the spot a hand is dealt', async ({ page }) => {
  await openQuiz(page, { quizAsk: 'play', quizIndex: 'ins', quizDistractorPct: 0 });
  const prompt = (await page.locator('.quiz-insurance-prompt').boundingBox())!;
  const tc = (await page.locator('.quiz-tc').boundingBox())!;
  expect(prompt.y - (tc.y + tc.height)).toBeLessThan(80);
  await expect(page.locator('.dealer-area .card-rank')).toHaveText('A');
});

test('a launch that read the whole screen’s height does not leave a drill scrolling', async ({ page }) => {
  // The phone: innerHeight says 812 for the launch reading, the page is 762, and no resize follows.
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q: string) =>
      q.includes('display-mode: standalone')
        ? ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList)
        : real(q);
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      get: () => (document.documentElement.style.getPropertyValue('--app-h') ? 762 : 812),
    });
  });
  await openQuiz(page, { quizAsk: 'play', quizIndex: 'ins', quizDistractorPct: 0 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBe(762);
});
