import { test, expect } from '@playwright/test';

/**
 * Content must not run under the iPhone status bar, and the page must not be
 * DRAWN under it at all.
 *
 * History: the PWA work set `viewport-fit=cover` and a `black-translucent`
 * status bar, which let the web view extend UNDER the clock; nothing reserved
 * that space, so the operator's screenshot showed "Back to Home" with the time
 * printed through it. The `--safe-top` reservation below fixed that.
 *
 * 2026-12-08: iOS 26 frosts the top ~92px of any page drawn under the status
 * bar, so the installed app's header was always blurred, reservation or not
 * (solid and sticky headers did not help on the phone). index.html therefore
 * declares NO status-bar style: the page starts below an opaque bar painted in
 * theme-color, and env(safe-area-inset-top) is 0 in portrait. The first block
 * pins that down; the inset specs after it still prove the reservation works
 * should any device or mode report a top inset again.
 *
 * `env()` cannot be simulated from a test, which is exactly why the CSS reads
 * it once into `--safe-top`. These specs override that variable with a real
 * iPhone inset (47px on a 13 mini) and assert content actually moves -- so
 * the rule is verified rather than eyeballed.
 */

const STATUS_BAR_META = 'apple-mobile-web-app-status-bar-style';

/** The status-bar style the document declares, or null when it declares none. */
async function statusBarStyle(page: import('@playwright/test').Page): Promise<string | null> {
  return page.evaluate(
    (name) => document.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? null,
    STATUS_BAR_META,
  );
}

/** A status-bar meta in markup, ignoring HTML comments (index.html explains the omission in one). */
function declaresStatusBarStyle(html: string): boolean {
  return new RegExp(`<meta[^>]*${STATUS_BAR_META}`, 'i').test(html.replace(/<!--[\s\S]*?-->/g, ''));
}

/** Top of the highest text on the page, in CSS px from the top of the viewport. */
async function topmostText(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(() => {
    let min = Infinity;
    for (const el of document.querySelectorAll('body *')) {
      for (const node of el.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent!.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const r = range.getBoundingClientRect();
        if (r.height > 0) min = Math.min(min, r.top);
      }
    }
    return min;
  });
}

/** theme-color and the body background, both as rgb() strings. */
async function themeColorAndBackground(page: import('@playwright/test').Page): Promise<{ meta: string; bg: string }> {
  return page.evaluate(() => {
    const n = parseInt(document.querySelector('meta[name="theme-color"]')!.getAttribute('content')!.slice(1), 16);
    return {
      meta: `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`,
      bg: getComputedStyle(document.body).backgroundColor,
    };
  });
}

/**
 * WebKit's choice of the top edge (github.com/rexdotsh/ios-pwa-top-blur,
 * "WebKit's rules" 3-8): hit-test the top centre 4px down ignoring
 * pointer-events, walk up to the first fixed or sticky box, and accept it if
 * it spans >= 90% of (viewport - 8px), is more than 10px tall, visible and
 * declares a background colour. That colour is what iOS paints behind the
 * status bar; with no candidate iOS 26 frosts the top of the page instead.
 */
async function topEdgeCandidate(
  page: import('@playwright/test').Page,
): Promise<{ who: string; color: string } | null> {
  return page.evaluate(() => {
    const off = document.createElement('style');
    off.textContent = '* { pointer-events: auto !important; }';
    document.head.append(off);
    const vw = document.documentElement.clientWidth;
    let el = document.elementFromPoint(vw / 2, 4);
    off.remove();
    for (; el && el !== document.documentElement; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
      const r = el.getBoundingClientRect();
      const ok =
        r.top <= 4 &&
        r.width >= 0.9 * (vw - 8) &&
        r.height > 10 &&
        cs.visibility === 'visible' &&
        Number(cs.opacity) >= 0.1 &&
        cs.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
        cs.backdropFilter === 'none';
      if (!ok) return null; // the first fixed/sticky box ends the walk either way
      return { who: el.className || el.tagName, color: cs.backgroundColor };
    }
    return null;
  });
}

test.describe('no translucent status bar (iOS 26 top blur)', () => {
  test.use({ viewport: { width: 375, height: 762 } });

  test('index.html declares no status-bar style and keeps viewport-fit=cover', async ({ page }) => {
    // The served source, so a tag added anywhere in the markup is caught even
    // if something later removed it from the live DOM.
    const html = await (await page.request.get('/')).text();
    expect(declaresStatusBarStyle(html), 'index.html declares a status-bar style again').toBe(false);

    await page.goto('/?e2e=1');
    expect(await statusBarStyle(page)).toBeNull();
    // Still needed: the tab bar pads by env(safe-area-inset-bottom).
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/);
  });

  test('the tag checks are discriminating: a translucent tag is seen in markup and in the DOM', async ({ page }) => {
    const tag = `<meta name="${STATUS_BAR_META}" content="black-translucent" />`;
    expect(declaresStatusBarStyle(`<head>${tag}</head>`)).toBe(true);
    expect(declaresStatusBarStyle(`<head><!-- ${tag} --></head>`)).toBe(false);
    await page.goto('/?e2e=1');
    await page.evaluate((t) => document.head.insertAdjacentHTML('beforeend', t), tag);
    expect(await statusBarStyle(page)).toBe('black-translucent');
  });

  // With the page below the bar, the real top inset is 0: every header starts
  // at the top of the page with no phantom band reserved above it (a
  // hard-coded inset would show up here as a gap), and nothing is cut off.
  for (const [tab, root] of [
    ['Home', '.home-screen'],
    ['Play', '.table-screen'],
    ['Charts', '.charts-screen'],
    ['Settings', '.settings-screen'],
  ] as const) {
    test(`${tab}: header sits at the top of the page, clear of it, no reserved band`, async ({ page }) => {
      await page.goto('/?e2e=1');
      await page.getByRole('button', { name: tab, exact: true }).first().click();
      await expect(page.locator(root)).toBeVisible();
      expect(await page.evaluate(() => getComputedStyle(document.body).paddingTop)).toBe('0px');
      const top = await topmostText(page);
      expect(top, 'header text is cut off at the top of the page').toBeGreaterThanOrEqual(0);
      expect(top, 'a band is reserved above the header').toBeLessThan(40);
    });
  }

  test('the header check is discriminating: a hard-coded top inset is caught', async ({ page }) => {
    await page.goto('/?e2e=1');
    await page.getByRole('button', { name: 'Charts', exact: true }).first().click();
    await expect(page.locator('.charts-screen')).toBeVisible();
    await page.addStyleTag({ content: ':root { --safe-top: 47px; }' });
    expect(await topmostText(page)).toBeGreaterThanOrEqual(40);
  });

  // The opaque bar is painted in theme-color, so it must be the page's own
  // background on every theme (the pre-paint script and applyTheme both set it).
  for (const theme of ['midnight-felt', 'bone-ink', 'amoled-night', 'slate-copper']) {
    test(`${theme}: theme-color is the page background`, async ({ page }) => {
      await page.addInitScript(
        (t) => localStorage.setItem('bjtrainer.settings.v1', JSON.stringify({ version: 1, theme: t })),
        theme,
      );
      await page.goto('/?e2e=1');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const { meta, bg } = await themeColorAndBackground(page);
      expect(meta).toBe(bg);
    });
  }

  // The blur only goes when WebKit finds a top edge (removing the tag was not
  // enough on the phone, 2026-12-08). Every tab, every theme: the edge exists
  // and its colour is the page background. (That the top row of every screen
  // is that colour too, so there is no step, is checked on rendered pixels.)
  for (const theme of ['midnight-felt', 'bone-ink', 'amoled-night', 'slate-copper']) {
    test(`${theme}: every tab gives iOS a top edge in the page colour`, async ({ page }) => {
      await page.addInitScript(
        (t) => localStorage.setItem('bjtrainer.settings.v1', JSON.stringify({ version: 1, theme: t })),
        theme,
      );
      // A fresh load per tab: Play hides the tab bar.
      for (const tab of ['Home', 'Play', 'Drills', 'Charts', 'You', 'Casino', 'Settings']) {
        await page.goto('/?e2e=1');
        await page.getByRole('button', { name: tab, exact: true }).first().click();
        const edge = await topEdgeCandidate(page);
        const { bg } = await themeColorAndBackground(page);
        expect(edge, `${tab}: no top edge, so iOS 26 blurs the header`).not.toBeNull();
        expect(edge!.color, `${tab}: status bar colour`).toBe(bg);
      }
    });
  }

  test('the top-edge check is discriminating: without the strip Home has no edge', async ({ page }) => {
    await page.goto('/?e2e=1');
    await expect(page.locator('.status-strip')).toHaveCount(1);
    await page.evaluate(() => document.querySelector('.status-strip')!.remove());
    expect(await topEdgeCandidate(page)).toBeNull();
  });

  test('the theme-color check is discriminating: a page background that drifts is caught', async ({ page }) => {
    await page.goto('/?e2e=1');
    await page.addStyleTag({ content: 'body { background: rgb(1, 2, 3) !important; }' });
    const { meta, bg } = await themeColorAndBackground(page);
    expect(meta).not.toBe(bg);
  });
});

const INSET = 47;

test.use({ viewport: { width: 375, height: 812 } });

async function withInset(page: import('@playwright/test').Page): Promise<void> {
  await page.addStyleTag({ content: `:root { --safe-top: ${INSET}px; }` });
}

const SCREENS: [string, string][] = [
  ['Home', '.home-screen'],
  ['Charts', '.charts-screen'],
  ['Settings', '.settings-screen'],
];

for (const [tab, root] of SCREENS) {
  test(`${tab}: nothing paints under the status bar`, async ({ page }) => {
    await page.goto('/?e2e=1');
    await page.getByRole('button', { name: tab, exact: true }).click();
    await expect(page.locator(root)).toBeVisible();
    await withInset(page);

    // Every element that owns text must start below the inset.
    const offenders = await page.evaluate((inset) => {
      const out: string[] = [];
      for (const el of document.querySelectorAll('body *')) {
        for (const node of el.childNodes) {
          if (node.nodeType !== Node.TEXT_NODE || !node.textContent!.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const r = range.getBoundingClientRect();
          if (r.height === 0) continue;
          if (r.top < inset) {
            const cls = typeof el.className === 'string' && el.className ? el.className : el.tagName;
            out.push(`${cls} top=${Math.round(r.top)} "${node.textContent!.trim().slice(0, 30)}"`);
          }
        }
      }
      return [...new Set(out)];
    }, INSET);

    expect(offenders).toEqual([]);
  });
}

/**
 * Proof the specs above can fail: without the reservation, the same page at
 * the same inset DOES paint text in the status-bar strip. Without this, a
 * regression that removed the padding would still show an empty offender
 * list only if something else happened to be keeping content down.
 */
test('the check is discriminating: removing the reservation reintroduces the overlap', async ({
  page,
}) => {
  // Charts, because its topbar sits flush against the screen root -- this is
  // the exact screen from the operator's screenshot. (Home has generous top
  // padding of its own, so it would mask the regression and make this control
  // pass for the wrong reason.)
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Charts', exact: true }).click();
  await expect(page.locator('.charts-screen')).toBeVisible();
  // The header bar is also sticky at `--safe-top` since #24, which on its own
  // keeps it out of the strip -- so that goes too, or this control would pass
  // without the check ever seeing text in the status bar.
  await page.addStyleTag({
    content: `:root { --safe-top: ${INSET}px; } body { padding-top: 0 !important; } .charts-screen { padding-top: 0 !important; } .charts-topbar { position: static !important; }`,
  });

  const topMost = await page.evaluate(() => {
    let min = Infinity;
    for (const el of document.querySelectorAll('body *')) {
      for (const node of el.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent!.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const r = range.getBoundingClientRect();
        if (r.height > 0) min = Math.min(min, r.top);
      }
    }
    return min;
  });

  expect(topMost).toBeLessThan(INSET);
});

/**
 * ...INCLUDING THE FIELD TEST, which was the one full-screen root left out.
 *
 * It is not a tab, so the loop above could not reach it, and nobody added it
 * by hand — so `.fieldtest-screen` was missing from the `padding-top:
 * var(--safe-top)` list in primitives.css while every other root had it.
 * Measured on a running step at a 59px inset: the topbar occupied y=0..68 and
 * Pause y=10..58, entirely inside the status bar, with the step counter under
 * the battery. Pause is the only exit that keeps the run.
 *
 * Both screens of it: the gate is what an interrupted drive comes back to,
 * and the running screen is where the protocol is actually done.
 */
for (const where of ['gate', 'running'] as const) {
  test(`Field test (${where}): nothing paints under the status bar`, async ({ page }) => {
    await page.goto('/?e2e=1');
    await page.getByRole('button', { name: 'Settings' }).first().click();
    await page.getByTestId('settings-testkit-open').click();
    await page.getByTestId('fieldtest-open').click();
    await expect(page.getByTestId('fieldtest-screen')).toBeVisible();
    if (where === 'running') {
      const start = page.getByTestId('fieldtest-start');
      await start.click();
      if ((await page.getByTestId('fieldtest-title').count()) === 0) await start.click();
      await expect(page.getByTestId('fieldtest-title')).toBeVisible();
    }
    await withInset(page);

    const offenders = await page.evaluate((inset) => {
      const out: string[] = [];
      for (const el of document.querySelectorAll('body *')) {
        for (const node of el.childNodes) {
          if (node.nodeType !== Node.TEXT_NODE || !node.textContent!.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const r = range.getBoundingClientRect();
          if (r.height > 0 && r.top < inset) {
            out.push(`${el.tagName.toLowerCase()} "${node.textContent!.trim().slice(0, 40)}"`);
          }
        }
      }
      return [...new Set(out)];
    }, INSET);

    expect(offenders, 'text is printed under the status bar').toEqual([]);

    // AND THE CONTROL ITSELF, not only its text: Pause is a 48px target whose
    // top half was inside the inset, where the system takes the touch.
    if (where === 'running') {
      const box = await page.getByTestId('fieldtest-pause').boundingBox();
      expect(box, 'Pause is not on the screen at all').toBeTruthy();
      expect(box!.y, 'the Pause button starts inside the status bar').toBeGreaterThanOrEqual(INSET);
    }
  });
}

/**
 * ...and that check can fail. Same page, same inset, reservation removed.
 */
test('the field-test check is discriminating', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Settings' }).first().click();
  await page.getByTestId('settings-testkit-open').click();
  await page.getByTestId('fieldtest-open').click();
  await expect(page.getByTestId('fieldtest-screen')).toBeVisible();
  // Since B1 the bar also sticks at `--safe-top` (muteSeat.css), which on its
  // own keeps it out of the strip, so that goes too (as in the Charts control).
  await page.addStyleTag({
    content: `:root { --safe-top: ${INSET}px; } body { padding-top: 0 !important; } .fieldtest-screen { padding-top: 0 !important; } .fieldtest-topbar { position: static !important; }`,
  });
  const topMost = await page.evaluate(() => {
    let min = Infinity;
    for (const el of document.querySelectorAll('.fieldtest-screen *')) {
      for (const node of el.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent!.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const r = range.getBoundingClientRect();
        if (r.height > 0) min = Math.min(min, r.top);
      }
    }
    return min;
  });
  expect(topMost, 'without the reservation nothing sat in the inset either').toBeLessThan(INSET);
});
