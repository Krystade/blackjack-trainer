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
  const gap = vpGapPx(fixed.getBoundingClientRect().bottom, win.innerHeight);
  fixed.remove();
  doc.documentElement.style.setProperty('--vp-gap', `${gap}px`);
  const appH = appHeightPx(win.innerHeight);
  if (appH !== null) doc.documentElement.style.setProperty('--app-h', `${appH}px`);
  return gap;
}

/** Measure now and again whenever the viewport can have changed. */
export function watchViewportGap(): void {
  if (typeof window === 'undefined' || !window.matchMedia('(display-mode: standalone)').matches) return;
  const run = () => requestAnimationFrame(() => applyViewportGap());
  run();
  window.addEventListener('resize', run);
  window.addEventListener('orientationchange', run);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') run();
  });
}
