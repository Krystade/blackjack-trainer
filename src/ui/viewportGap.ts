/**
 * WAVE I: `--vp-gap`, MEASURED INSTEAD OF ASSUMED.
 *
 * app.css sets `--vp-gap: calc(100svh - 100vh)` in the installed app and moves
 * every bottom-pinned bar (the tab bar, the drill bars, the sheets) down by
 * it. That encodes one WebKit bug (237961/316008): in a standalone,
 * `viewport-fit=cover` app, `position: fixed; bottom: 0` resolved against a
 * box short by the status-bar inset, so bars floated ~47px up.
 *
 * Jack's screenshot (2026-10-18, iPhone 13 mini, iOS home-screen app) shows
 * the opposite: the tab bar ~50px too LOW, its labels cut off by the bottom
 * of the screen. `svh` is still short there, but a fixed `bottom: 0` now
 * lands on the real bottom edge -- so subtracting the gap pushes the bar off
 * the screen. Which of the two a phone does is not knowable from CSS.
 *
 * So the gap is measured: a zero-height fixed probe at `bottom: 0` says where
 * the fixed box actually ends, and `innerHeight` says where the viewport ends.
 * Both are in the viewport's own coordinates. Their difference is exactly how
 * far a pinned bar must move: ~-47px on the old WebKit, 0 on one that resolves
 * fixed boxes against the whole viewport. Only in standalone; a browser tab
 * keeps app.css's own value (0 there).
 *
 * 2026-10-19: NOT `screen.height`, which Wave I used. Jack's phone draws the
 * web view BELOW the status bar (screen 812, viewport ~762), so the probe
 * ending at 762 read as a -50px gap against the screen and the tab bar was
 * pushed 50px off the bottom again, labels cut in half. A rect and the screen
 * are different frames; a rect and `innerHeight` are the same one.
 */

/** The largest correction believed: a status bar plus slack. Anything beyond is a bad reading. */
const MAX_GAP_PX = 120;
/** When to read again after launch. */
const SETTLE_MS = [250, 1000, 3000];

/**
 * How far to move bottom-pinned bars (CSS px, never positive): where a fixed
 * `bottom: 0` box ends, less the viewport height (`innerHeight`). 0 when they agree, when the
 * fixed box reaches further than the viewport, or when a reading is unusable.
 */
export function vpGapPx(fixedBottom: number, viewportHeight: number): number {
  if (!Number.isFinite(fixedBottom) || !Number.isFinite(viewportHeight) || viewportHeight <= 0) return 0;
  const gap = fixedBottom - viewportHeight;
  if (gap >= -0.5 || gap < -MAX_GAP_PX) return 0;
  return Math.round(gap);
}

/**
 * 2026-12-20: `--app-h` MEASURED TOO. app.css sizes every screen to `100vh` in
 * the installed app (svh was 47px short on the 2026-10 WebKit). On Jack's
 * phone now `100vh` is the whole 812px screen while the viewport is ~762, so
 * every screen was 50px taller than the phone and scrolled with nothing below
 * (his Mastery challenge screenshots). `innerHeight` IS the box a screen must
 * fill, on either WebKit. null for an unusable reading: app.css's value stays.
 */
export function appHeightPx(viewportHeight: number): number | null {
  if (!Number.isFinite(viewportHeight) || viewportHeight < 200) return null;
  return Math.floor(viewportHeight);
}

/**
 * 2026-12-30: Jack's review screen still scrolled 50px. Its layout fits only an
 * `--app-h` of 812 over a 762px page, so the one reading at launch was the
 * whole screen (his phone has logged `innerHeight` 812 at load) and no resize
 * event followed when the page settled below the status bar. So the page is
 * watched, not just the event (watchViewportGap), and with no top inset --
 * nothing drawn under the status bar -- a fixed box shorter than `innerHeight`
 * is the page itself, not WebKit 237961: `innerHeight` is the stale one.
 */
export function pageHeightPx(innerHeight: number, fixedBottom: number, safeTop: number): number {
  const short = fixedBottom > 0 && fixedBottom < innerHeight && innerHeight - fixedBottom <= MAX_GAP_PX;
  return safeTop === 0 && short ? fixedBottom : innerHeight;
}

/** Measure once and publish `--vp-gap` and `--app-h` on <html>. Returns the gap set, or null outside standalone. */
export function applyViewportGap(doc: Document = document): number | null {
  const win = doc.defaultView;
  if (!win || !win.matchMedia('(display-mode: standalone)').matches) return null;
  const probe = (css: string) => {
    const el = doc.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = `${css};left:0;width:0;visibility:hidden;pointer-events:none`;
    doc.body.appendChild(el);
    return el;
  };
  const fixed = probe('position:fixed;bottom:0;height:0');
  const inset = probe('position:fixed;top:0;height:env(safe-area-inset-top, 0px)');
  const fixedBottom = fixed.getBoundingClientRect().bottom;
  const height = pageHeightPx(win.innerHeight, fixedBottom, inset.getBoundingClientRect().height);
  const gap = vpGapPx(fixedBottom, height);
  fixed.remove();
  inset.remove();
  doc.documentElement.style.setProperty('--vp-gap', `${gap}px`);
  const appH = appHeightPx(height);
  if (appH !== null) doc.documentElement.style.setProperty('--app-h', `${appH}px`);
  return gap;
}

/** Measure now and again whenever the viewport can have changed. */
export function watchViewportGap(): void {
  if (typeof window === 'undefined' || !window.matchMedia('(display-mode: standalone)').matches) return;
  const run = () => requestAnimationFrame(() => applyViewportGap());
  run();
  window.addEventListener('resize', run);
  window.visualViewport?.addEventListener('resize', run);
  window.addEventListener('pageshow', run);
  // The launch reading can be the whole screen, and iOS may settle the page
  // without a resize event: read again while it settles, and at every tap,
  // before the tap's own screen is laid out.
  for (const ms of SETTLE_MS) window.setTimeout(run, ms);
  window.addEventListener('pointerdown', run, { passive: true });
  window.addEventListener('orientationchange', run);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') run();
  });
}
