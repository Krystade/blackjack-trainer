/**
 * Which way the tray reads are off (2026-12-28, Jack).
 *
 * Misses that scatter both ways mostly cancel; reading the same way every time
 * does not. Too many decks left shrinks every true count (bets too small), too
 * few inflates it (bets too big). The drill only ever showed the size of a miss.
 *
 * Photo answers only: a lean on the drawn bar says nothing about a real tray.
 */
export interface TrayRow {
  guess: number;
  actualDecks: number;
  tray?: 'photo';
}

/** The answers a lean is read from, and the fewest that can show one. */
export const LEAN_WINDOW = 20;
export const LEAN_MIN = 10;
/** Smaller than this is not worth correcting, in decks. */
export const LEAN_FLOOR = 0.1;

export interface TrayLean {
  /** Photo answers in the window. */
  n: number;
  /** Average signed miss in decks: above 0 = said too many left. */
  mean: number;
  /** null = no clear lean, or too few answers to say. */
  lean: 'many' | 'few' | null;
}

export function trayLean(rows: readonly TrayRow[]): TrayLean {
  const errs = rows
    .filter((r) => r.tray === 'photo')
    .slice(-LEAN_WINDOW)
    .map((r) => r.guess - r.actualDecks);
  const n = errs.length;
  if (n === 0) return { n, mean: 0, lean: null };
  const mean = errs.reduce((a, b) => a + b, 0) / n;
  if (n < LEAN_MIN || Math.abs(mean) < LEAN_FLOOR) return { n, mean, lean: null };
  // Two standard errors: the scatter of these same answers says how far a
  // person with no lean could have averaged by chance.
  const variance = errs.reduce((a, e) => a + (e - mean) ** 2, 0) / (n - 1);
  if (Math.abs(mean) <= 2 * Math.sqrt(variance / n)) return { n, mean, lean: null };
  return { n, mean, lean: mean > 0 ? 'many' : 'few' };
}

/** One miss in words: "0.40 too many", "0.25 too few", "exact". */
export function missText(guess: number, actual: number): string {
  const miss = guess - actual;
  const size = Math.abs(miss).toFixed(2);
  if (size === '0.00') return 'exact';
  return `${size} too ${miss > 0 ? 'many' : 'few'}`;
}

/** The running line under a result and in Stats. */
export function leanText(l: TrayLean): string {
  if (l.n < LEAN_MIN) return `High or low: shows after ${LEAN_MIN} photo answers (${l.n} so far).`;
  if (l.lean === null) return `Last ${l.n} photos: no clear lean high or low.`;
  const size = Math.abs(l.mean).toFixed(2);
  return l.lean === 'many'
    ? `Last ${l.n} photos: you say ${size} too many decks left on average. That makes your bets too small.`
    : `Last ${l.n} photos: you say ${size} too few decks left on average. That makes your bets too big.`;
}
