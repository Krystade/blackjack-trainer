import { test, expect, type Page } from '@playwright/test';

/**
 * NO FORM CONTROL UNDER 16PX, MEASURED (see scripts/controlFontSize.test.ts
 * for the static half).
 *
 * iOS zooms the page when a text field, textarea or select with a computed
 * font-size under 16px takes focus. The static test reads the stylesheets;
 * this one measures computed sizes on the screens that hold controls, which
 * also covers controls sized by `font: inherit` from wherever they sit.
 */

test.use({ viewport: { width: 375, height: 762 } });

const CONTROLS =
  'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=hidden]), select, textarea';

/** Every rendered control on the page: [description, computed px]. */
async function controlSizes(page: Page): Promise<[string, number][]> {
  return page.evaluate((sel) => {
    const out: [string, number][] = [];
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const name =
        el.tagName.toLowerCase() +
        (el.className ? '.' + String(el.className).trim().split(/\s+/).join('.') : '') +
        (el.getAttribute('aria-label') ? `[${el.getAttribute('aria-label')}]` : '');
      out.push([name, parseFloat(getComputedStyle(el).fontSize)]);
    }
    return out;
  }, CONTROLS);
}

async function expectNoSmallControls(page: Page, atLeast = 1): Promise<void> {
  const sizes = await controlSizes(page);
  test.info().annotations.push({ type: 'controls', description: sizes.map(([n, px]) => `${n} ${px}`).join(' | ') });
  expect(sizes.length, 'no controls found: the screen did not open').toBeGreaterThanOrEqual(atLeast);
  expect(sizes.filter(([, px]) => px < 16).map(([n, px]) => `${n} ${px}px`)).toEqual([]);
}

async function openTab(page: Page, tab: string): Promise<void> {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: tab, exact: true }).first().click();
}

// Owner 2026-12-11 (settings hub): the list holds the search box; every group is a page of its own.
const HUB_GROUPS = ['counting', 'betting', 'rules', 'seats', 'checks', 'sound', 'car', 'drills', 'look', 'advanced'];

test('Settings: the search box and every group', async ({ page }) => {
  await openTab(page, 'Settings');
  await expectNoSmallControls(page, 1);
  let seen = 0;
  for (const group of HUB_GROUPS) {
    await page.getByTestId(`hub-row-${group}`).click();
    await page.locator('.hub-page').waitFor();
    seen += (await controlSizes(page)).length;
    await expectNoSmallControls(page, 0);
    await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  }
  expect(seen, 'the groups hold the selects and fields').toBeGreaterThanOrEqual(3);
});

test('Casino: directory search and Paste JSON', async ({ page }) => {
  await openTab(page, 'Casino');
  await page.getByRole('button', { name: 'Paste JSON' }).click();
  await expectNoSmallControls(page, 1);
});

test('Casino: add a casino form', async ({ page }) => {
  await openTab(page, 'Casino');
  await page.getByRole('button', { name: 'Add a casino' }).click();
  await expectNoSmallControls(page, 2);
});

test('A new profile: its name and bankroll fields', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.locator('.home-profile-chip').click();
  await page.getByRole('button', { name: 'New profile', exact: true }).click();
  await page.getByTestId('hub-row-rules').click();
  await expectNoSmallControls(page, 1);
  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  await page.getByTestId('hub-row-betting').click();
  await expectNoSmallControls(page, 2);
  // The CVCX paste box (a seeded custom profile only) is held by the static check.
});

test('Drills: deviation quiz and the deck picker', async ({ page }) => {
  await openTab(page, 'Drills');
  await page.getByRole('button', { name: 'Deviation quiz', exact: true }).click();
  await expectNoSmallControls(page, 0);
  await openTab(page, 'Drills');
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await expectNoSmallControls(page, 0);
});

test('the check is discriminating: a 13.6px select is caught', async ({ page }) => {
  await openTab(page, 'Settings');
  await page.getByTestId('hub-row-sound').click();
  await page.addStyleTag({ content: '.settings-select { font-size: 13.6px !important; }' });
  const small = (await controlSizes(page)).filter(([, px]) => px < 16);
  expect(small.length).toBeGreaterThan(0);
});
