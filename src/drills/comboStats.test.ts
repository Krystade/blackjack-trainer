import { describe, it, expect } from 'vitest';
import type { Card, Rank } from '../engine/cards';
import {
  COMBO_MIN_ANSWERS,
  comboDifficulty,
  comboKey,
  comboLabel,
  comboNote,
  comboWeights,
  hardestCombos,
  recordCombo,
  WEIGHT_MAX,
  type ComboStats,
  type ComboTally,
} from './comboStats';

const cards = (...r: Rank[]): Card[] => r.map((rank) => ({ rank, suit: 's' }));

/** A tally of `n` answers, `wrong` of them misses, at `paceMs`. */
function tally(n: number, wrong: number, paceMs: number): ComboTally {
  let t: ComboTally | undefined;
  for (let i = 0; i < n; i++) t = recordCombo(t, i >= wrong, paceMs);
  // the misses carry no pace; reset it to exactly paceMs for the test
  return { ...t!, paceMs };
}

describe('comboKey', () => {
  it('keys hard hands by sorted values, tens as 10, aces as 1', () => {
    expect(comboKey(cards('8', '7'))).toBe('h15:7+8');
    expect(comboKey(cards('7', '8'))).toBe('h15:7+8');
    expect(comboKey(cards('K', '5'))).toBe('h15:5+10');
    expect(comboKey(cards('J', '5'))).toBe('h15:5+10');
    expect(comboKey(cards('4', '5', '7'))).toBe('h16:4+5+7');
    expect(comboKey(cards('7', '8', 'A'))).toBe('h16:1+7+8');
  });
  it('skips soft hands, pairs, busts and one card', () => {
    expect(comboKey(cards('A', '6'))).toBeNull();
    expect(comboKey(cards('8', '8'))).toBeNull();
    expect(comboKey(cards('K', 'Q'))).toBeNull();
    expect(comboKey(cards('10', '9', '5'))).toBeNull();
    expect(comboKey(cards('9'))).toBeNull();
  });
  it('labels a key as the player reads it', () => {
    expect(comboLabel('h15:7+8')).toBe('8 + 7');
    expect(comboLabel('h16:1+7+8')).toBe('8 + 7 + A');
  });
});

describe('recordCombo', () => {
  it('keeps a window, counts answers, and smooths pace on correct answers only', () => {
    let t = recordCombo(undefined, true, 2000);
    expect(t).toEqual({ recent: '1', n: 1, paceMs: 2000 });
    t = recordCombo(t, false, 9000);
    expect(t.paceMs).toBe(2000);
    t = recordCombo(t, true, 1000);
    expect(t.paceMs).toBe(1800);
    expect(t.recent).toBe('101');
    expect(t.n).toBe(3);
  });
  it('caps a distracted answer time', () => {
    expect(recordCombo(undefined, true, 600_000).paceMs).toBe(15_000);
  });
});

describe('difficulty and weights', () => {
  const stats: ComboStats = {
    'h15:7+8': tally(20, 4, 2100),
    'h15:6+9': tally(20, 1, 1400),
    'h15:5+10': tally(20, 0, 900),
  };

  it('a slower, shakier combo is harder than its siblings; the easy one is not', () => {
    expect(comboDifficulty('h15:7+8', stats)).toBeGreaterThan(1);
    expect(comboDifficulty('h15:5+10', stats)).toBe(0);
  });

  it('weights favour the hard combo and stay bounded', () => {
    const [hard, mid, easy] = comboWeights(['h15:7+8', 'h15:6+9', 'h15:5+10'], stats);
    expect(hard).toBeGreaterThan(mid!);
    expect(mid).toBeGreaterThanOrEqual(easy!);
    expect(easy).toBe(1);
    expect(hard).toBeLessThanOrEqual(WEIGHT_MAX);
  });

  it('even shares until a combo has enough answers', () => {
    const young: ComboStats = { 'h15:7+8': tally(COMBO_MIN_ANSWERS - 1, 5, 5000), 'h15:5+10': tally(20, 0, 900) };
    expect(comboWeights(['h15:7+8', 'h15:5+10'], young)).toEqual([1, 1]);
    expect(comboWeights(['h15:7+8'], undefined)).toEqual([1]);
  });

  it('other totals never count as siblings', () => {
    const mixed: ComboStats = { 'h15:7+8': tally(20, 0, 2000), 'h13:3+10': tally(20, 0, 800) };
    expect(comboDifficulty('h15:7+8', mixed)).toBe(0);
  });
});

describe('what the player sees', () => {
  const stats: ComboStats = {
    'h15:7+8': tally(20, 0, 2100),
    'h15:5+10': tally(20, 0, 900),
    'h13:4+9': tally(20, 0, 1000),
    'h13:3+10': tally(20, 0, 980),
  };

  it('Hardest combos lists only totals with a clear hard combo, hardest first', () => {
    const groups = hardestCombos(stats);
    expect(groups.map((g) => g.total)).toEqual([15]);
    expect(groups[0]!.rows.map((r) => r.label)).toEqual(['8 + 7', '10 + 5']);
    expect(groups[0]!.rows.map((r) => r.hard)).toEqual([true, false]);
  });

  it('the drill note names the slow combo and the quick one', () => {
    expect(comboNote('h15:7+8', stats)).toBe('8 + 7 is your slow 15. You take 0.9 s on 10 + 5.');
    expect(comboNote('h15:5+10', stats)).toBeNull();
    expect(comboNote('h13:4+9', stats)).toBeNull();
    expect(comboNote(null, stats)).toBeNull();
  });

  it('a combo missed more, at the same pace, is called shaky', () => {
    const s: ComboStats = { 'h16:7+9': tally(20, 6, 1000), 'h16:6+10': tally(20, 0, 1000) };
    expect(comboNote('h16:7+9', s)).toBe('9 + 7 is your shakiest 16: 70% right, 100% on 10 + 6.');
  });
});

import { pickComposition } from './buildHand';
import { applyEvents } from '../store/stats';
import { loadStats } from '../store/persist';
import type { GradedEvent } from '../engine/grade';
import { rankValue } from '../engine/cards';

describe('the deal and the tally', () => {
  const mulberry = (seed: number) => () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const lowOf = (h: [Card, Card]) => Math.min(rankValue(h[0].rank), rankValue(h[1].rank));

  it('with no history the draw is the plain even pick', () => {
    for (const seed of [1, 2, 3, 42]) {
      expect(pickComposition(15, mulberry(seed), undefined)).toEqual(pickComposition(15, mulberry(seed), {}));
    }
  });

  it('a slow combo is dealt more often', () => {
    const stats: ComboStats = { 'h15:7+8': tally(20, 4, 2400), 'h15:6+9': tally(20, 0, 1000), 'h15:5+10': tally(20, 0, 900) };
    const rng = mulberry(7);
    let sevens = 0;
    for (let i = 0; i < 3000; i++) if (lowOf(pickComposition(15, rng, stats)!) === 7) sevens += 1;
    expect(sevens / 3000).toBeGreaterThan(0.5); // one in three when even
  });

  it('applyEvents tallies hard hands by combo across up cards, and skips soft hands', () => {
    const ev = (hand: string, correct: boolean): GradedEvent =>
      ({ kind: 'action', category: 'hard', correct, classification: correct ? 'correct' : 'basic', taken: 'stand', expected: 'stand', reason: '', tc: 0, hand, elapsedMs: 1500, source: 'flashcard', at: '2026-12-01T08:00:00Z' }) as unknown as GradedEvent;
    const s = applyEvents(loadStats(), [ev('8,7 v 10', true), ev('7,8 v 6', false), ev('K,5 v 2', true), ev('A,6 v 3', true)]);
    expect(s.comboStats?.['h15:7+8']).toEqual({ recent: '10', n: 2, paceMs: 1500 });
    expect(s.comboStats?.['h15:5+10']?.n).toBe(1);
    expect(Object.keys(s.comboStats ?? {})).toHaveLength(2);
  });
});

import { multiCardHard } from './buildHand';

describe('multi-card combos (Q4)', () => {
  const mulberry = (seed: number) => () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  it('no history: the plain draw, unchanged', () => {
    for (const seed of [1, 5, 9]) expect(multiCardHard(16, mulberry(seed), undefined)).toEqual(multiCardHard(16, mulberry(seed), {}));
  });
  it('a slow 3-card combo comes back more often, as the same cards', () => {
    const stats: ComboStats = { 'h16:4+5+7': tally(20, 5, 3000), 'h16:6+10': tally(20, 0, 900), 'h16:7+9': tally(20, 0, 1000) };
    const rng = mulberry(3);
    let hits = 0;
    for (let i = 0; i < 2000; i++) {
      const h = multiCardHard(16, rng, stats)!;
      if (comboKey(h) === 'h16:4+5+7') hits += 1;
    }
    expect(hits / 2000).toBeGreaterThan(0.4);
  });
});

import { undoGradedEvent } from '../store/undoEvent';

describe('Wrong tap undoes the combo tally', () => {
  const ev = (hand: string, correct: boolean, elapsedMs = 1500): GradedEvent =>
    ({ kind: 'action', category: 'hard', correct, classification: correct ? 'correct' : 'basic', taken: 'stand', expected: 'stand', reason: '', tc: 0, hand, elapsedMs, source: 'flashcard', at: '2026-12-01T08:00:00Z' }) as unknown as GradedEvent;
  it('a first answer leaves no combo trace', () => {
    const s0 = loadStats();
    const e = ev('8,7 v 10', true);
    expect(undoGradedEvent(applyEvents(s0, [e]), e).comboStats).toBeUndefined();
  });
  it('a later answer restores the tally', () => {
    const s1 = applyEvents(loadStats(), [ev('8,7 v 10', true, 2000), ev('7,8 v 6', false)]);
    const e = ev('8,7 v 2', true, 1000);
    const back = undoGradedEvent(applyEvents(s1, [e]), e).comboStats!['h15:7+8']!;
    expect(back.recent).toBe('10');
    expect(back.n).toBe(2);
    expect(Math.abs(back.paceMs! - 2000)).toBeLessThanOrEqual(2);
  });
});

describe('the deal follows the weights (owner 2026-12-03 check)', () => {
  it('a slow 8 + 7 is dealt far more often than an easy 10 + 5', () => {
    let s = 7;
    const rng = () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32);
    const keys = ['h15:7+8', 'h15:6+9', 'h15:5+10'];
    const stats: ComboStats = { 'h15:7+8': tally(20, 5, 2600), 'h15:6+9': tally(20, 0, 1000), 'h15:5+10': tally(20, 0, 900) };
    const n: Record<string, number> = {};
    for (let i = 0; i < 4000; i++) {
      const k = comboKey(pickComposition(15, rng, stats)!)!;
      n[k] = (n[k] ?? 0) + 1;
    }
    const even: Record<string, number> = {};
    for (let i = 0; i < 4000; i++) {
      const k = comboKey(pickComposition(15, rng, {})!)!;
      even[k] = (even[k] ?? 0) + 1;
    }
    expect(keys.every((k) => k in even)).toBe(true);
    expect(n['h15:7+8']! / even['h15:7+8']!).toBeGreaterThan(1.5);
    expect(n['h15:5+10']!).toBeLessThan(even['h15:5+10']!);
  });
});
