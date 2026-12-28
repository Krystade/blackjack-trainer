import { describe, expect, it } from 'vitest';
import { LEAN_MIN, LEAN_WINDOW, leanText, missText, trayLean, type TrayRow } from './trayLean';

const rows = (errs: number[], tray: 'photo' | 'bar' = 'photo'): TrayRow[] =>
  errs.map((e) => ({ actualDecks: 3, guess: 3 + e, ...(tray === 'photo' ? { tray } : {}) }));
const rep = (n: number, ...pattern: number[]) => Array.from({ length: n }, (_, i) => pattern[i % pattern.length]!);

describe('trayLean', () => {
  it('says which way a steady misread goes', () => {
    expect(trayLean(rows(rep(12, 0.5, 0.25))).lean).toBe('many');
    expect(trayLean(rows(rep(12, -0.5, -0.25))).lean).toBe('few');
    expect(trayLean(rows(rep(10, 0.5))).lean).toBe('many'); // no scatter at all
  });

  it('calls scatter that cancels no lean, however big the misses', () => {
    expect(trayLean(rows(rep(20, 1, -1))).lean).toBeNull();
    expect(trayLean(rows([1.5, ...rep(11, 0.1, -0.1)])).lean).toBeNull(); // one bad miss is not a habit
  });

  it('ignores a steady but tiny offset', () => {
    expect(trayLean(rows(rep(20, 0.05))).lean).toBeNull();
  });

  it('needs enough answers', () => {
    expect(trayLean(rows(rep(LEAN_MIN - 1, 0.5))).lean).toBeNull();
    expect(leanText(trayLean(rows(rep(3, 0.5))))).toContain('3 so far');
  });

  it('counts photo answers only, the latest ones', () => {
    expect(trayLean(rows(rep(20, 0.5), 'bar'))).toEqual({ n: 0, mean: 0, lean: null });
    const l = trayLean([...rows(rep(30, 1)), ...rows(rep(LEAN_WINDOW, -0.5))]);
    expect(l).toEqual({ n: LEAN_WINDOW, mean: -0.5, lean: 'few' });
  });

  it('words the direction and what it does to the bets', () => {
    expect(missText(3, 2.6)).toBe('0.40 too many');
    expect(missText(2.5, 2.75)).toBe('0.25 too few');
    expect(missText(3, 3)).toBe('exact');
    expect(leanText(trayLean(rows(rep(12, 0.5))))).toBe(
      'Last 12 photos: you say 0.50 too many decks left on average. That makes your bets too small.',
    );
    expect(leanText(trayLean(rows(rep(12, -0.5))))).toContain('too few decks left on average. That makes your bets too big.');
  });
});
