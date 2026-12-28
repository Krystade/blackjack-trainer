import { mulberry32 } from '../engine/cards';

/**
 * Real photos of a discard tray, one per card count (2026-12-28, Jack).
 *
 * The drawn bar was always exactly as tall as the shoe, so it trained reading
 * a fraction, not a stack. The photos are Maros Hluska's (MIT, see
 * public/tray/LICENSE.txt): a 6-deck tray filled one card at a time, cropped
 * here to a square around the tray. The file name is the card count.
 *
 * Every shoe the drill offers is covered: it deals at most 85% of 8 decks,
 * 354 cards. The source runs to 364, but its last three are one photo.
 */
export const TRAY_PHOTO_MAX = 354;

export function trayPhotoUrl(cardsDealt: number, base: string): string {
  return `${base}tray/${String(cardsDealt).padStart(3, '0')}.webp`;
}

/** Every photo, for Settings > Offline. */
export function trayPhotoUrls(base: string): string[] {
  return Array.from({ length: TRAY_PHOTO_MAX + 1 }, (_, n) => trayPhotoUrl(n, base));
}

/** Where the tray sits in every photo, as fractions of the photo's side (the camera drifted a little, so this bounds them all). */
export const TRAY_BOX = { left: 0.19, right: 0.81, top: 0.15, bottom: 0.86 } as const;

export const MIN_ZOOM = 1.08;
export const MAX_ZOOM = 1.34;
/** Clear space kept between the tray and the frame, as a fraction of the frame. */
export const TRAY_MARGIN = 0.02;

/** How a photo is placed in its square frame: its size and offset, as fractions of the frame. */
export interface TrayView {
  zoom: number;
  x: number;
  y: number;
}

/**
 * A random zoom and position, so neither the stack's height in pixels nor its
 * place on screen gives the depth away: the tray itself is the only ruler, as
 * at a table. The photo always covers the frame and the whole tray is always
 * inside it.
 */
export function makeTrayView(seed: number): TrayView {
  const rng = mulberry32(seed);
  const zoom = MIN_ZOOM + rng() * (MAX_ZOOM - MIN_ZOOM);
  const offset = (lo: number, hi: number) => {
    const min = Math.max(1 - zoom, TRAY_MARGIN - zoom * lo);
    const max = Math.min(0, 1 - TRAY_MARGIN - zoom * hi);
    return min + rng() * (max - min);
  };
  const x = offset(TRAY_BOX.left, TRAY_BOX.right);
  const y = offset(TRAY_BOX.top, TRAY_BOX.bottom);
  return { zoom, x, y };
}
