import { describe, expect, it } from 'vitest';
import { appHeightPx, pageHeightPx, vpGapPx } from './viewportGap';

describe('vpGapPx', () => {
  it('is 0 when a fixed bottom:0 box ends on the screen edge (current iOS, every browser tab)', () => {
    expect(vpGapPx(812, 812)).toBe(0);
  });

  it('moves bars down by the shortfall when the fixed box stops short (WebKit 237961)', () => {
    expect(vpGapPx(765, 812)).toBe(-47);
    expect(vpGapPx(642.6, 693)).toBe(-50);
  });

  it('never moves bars up, and ignores sub-pixel noise', () => {
    expect(vpGapPx(830, 812)).toBe(0);
    expect(vpGapPx(811.7, 812)).toBe(0);
  });

  it('measures against the viewport, so a web view drawn under the status bar reads no gap', () => {
    // Jack's phone, 2026-10-19: screen 812, viewport 762, probe ends at 762.
    expect(vpGapPx(762, 762)).toBe(0);
  });

  it('distrusts readings no status bar explains', () => {
    expect(vpGapPx(500, 812)).toBe(0);
    expect(vpGapPx(Number.NaN, 812)).toBe(0);
    expect(vpGapPx(812, 0)).toBe(0);
  });
});

describe('appHeightPx', () => {
  it('sizes screens to the viewport, not the screen (iPhone 13 mini home-screen app: 762 of 812)', () => {
    expect(appHeightPx(762)).toBe(762);
    expect(appHeightPx(812)).toBe(812);
  });

  it('rounds down, so a fractional viewport never leaves a 1px scroll', () => {
    expect(appHeightPx(761.6)).toBe(761);
  });

  it('keeps the CSS value for a reading no phone gives', () => {
    expect(appHeightPx(0)).toBeNull();
    expect(appHeightPx(Number.NaN)).toBeNull();
  });
});

describe('pageHeightPx', () => {
  it('is the page, not a stale whole-screen reading, when nothing is drawn under the status bar', () => {
    // Jack's phone, 2026-12-30: innerHeight 812 at launch over a 762px page.
    expect(pageHeightPx(812, 762, 0)).toBe(762);
  });
  it('keeps innerHeight where the page is drawn under the status bar (WebKit 237961)', () => {
    expect(pageHeightPx(812, 765, 47)).toBe(812);
  });
  it('keeps innerHeight when the two agree or the probe is unusable', () => {
    expect(pageHeightPx(762, 762, 0)).toBe(762);
    expect(pageHeightPx(762, 0, 0)).toBe(762);
    expect(pageHeightPx(812, 400, 0)).toBe(812);
  });
});
