import { describe, expect, it } from 'vitest';
import { MAX_ZOOM, MIN_ZOOM, TRAY_BOX, TRAY_MARGIN, makeTrayView } from './trayPhoto';

describe('makeTrayView', () => {
  const views = Array.from({ length: 2000 }, (_, i) => makeTrayView(i * 104729));

  it('always covers the frame and keeps the whole tray in it', () => {
    const eps = 1e-9;
    for (const { zoom, x, y } of views) {
      expect(zoom).toBeGreaterThanOrEqual(MIN_ZOOM);
      expect(zoom).toBeLessThanOrEqual(MAX_ZOOM);
      for (const [o, lo, hi] of [[x, TRAY_BOX.left, TRAY_BOX.right], [y, TRAY_BOX.top, TRAY_BOX.bottom]] as const) {
        expect(o).toBeLessThanOrEqual(eps);
        expect(o + zoom).toBeGreaterThanOrEqual(1 - eps);
        expect(o + zoom * lo).toBeGreaterThanOrEqual(TRAY_MARGIN - eps);
        expect(o + zoom * hi).toBeLessThanOrEqual(1 - TRAY_MARGIN + eps);
      }
    }
  });

  it('really moves: zoom and both offsets spread', () => {
    const spread = (f: (v: (typeof views)[number]) => number) => Math.max(...views.map(f)) - Math.min(...views.map(f));
    expect(spread((v) => v.zoom)).toBeGreaterThan(0.2);
    // The tray's own position in the frame, not just the photo's corner.
    expect(spread((v) => v.x + v.zoom * TRAY_BOX.left)).toBeGreaterThan(0.1);
    expect(spread((v) => v.y + v.zoom * TRAY_BOX.bottom)).toBeGreaterThan(0.1);
  });
});
