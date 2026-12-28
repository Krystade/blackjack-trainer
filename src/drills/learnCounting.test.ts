import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../engine/cards';
import { trueCount } from '../engine/count';
import { pairQuestions, RUN_CARDS, RUN_SHOWN, runningTotal, runPlan, TC_QUESTIONS, tcQuestions, valueQuestions } from './learnCounting';
import { takeOne } from '../ui/screens/drills/reviewSession';

describe('learn to count', () => {
  it('asks every rank once', () => {
    const q = valueQuestions(mulberry32(1));
    expect(new Set(q.map((x) => x.cards[0]!.rank)).size).toBe(13);
    expect(q.filter((x) => x.net === 1)).toHaveLength(5);
    expect(q.filter((x) => x.net === -1)).toHaveLength(5);
  });
  it('pairs carry their own net, with cancelling pairs among them', () => {
    const q = Array.from({ length: 10 }, (_, s) => pairQuestions(mulberry32(s))).flat();
    for (const x of q) expect(runningTotal(x.cards)).toBe(x.net);
    expect(q.filter((x) => x.net === 0).length / q.length).toBeGreaterThan(0.4);
  });
  it('the total is shown for less of each run', () => {
    expect([...RUN_SHOWN].sort((a, b) => b - a)).toEqual([...RUN_SHOWN]);
    expect(runPlan(0, mulberry32(1))).toMatchObject({ shownFor: RUN_CARDS });
    expect(runPlan(3, mulberry32(1)).shownFor).toBe(0);
  });
});

describe('learn the true count', () => {
  it.each([1, 2, 6, 8])('%i decks: each step asks its own kind, answers in the profile’s rounding', (decks) => {
    for (const rounding of ['floor', 'truncate', 'round'] as const) for (const step of [1, 2, 3]) {
      const q = tcQuestions(step, decks, rounding, mulberry32(step));
      if (decks > 2) expect(q).toHaveLength(TC_QUESTIONS);
      expect(q.length).toBeGreaterThanOrEqual(4); // one deck: only half a deck left to divide by
      for (const x of q) {
        expect(x.answer).toBe(trueCount(x.rc, x.decks, rounding));
        expect(x.decks).toBeLessThanOrEqual(decks);
        if (step === 1) expect(Number.isInteger(x.decks)).toBe(true);
        if (step === 2) expect(Number.isInteger(x.decks)).toBe(false);
        expect(x.rc < 0).toBe(step === 3);
      }
    }
  });
});

it('takeOne removes one copy', () => {
  expect(takeOne(['a', 'b', 'a'], 'a')).toEqual(['b', 'a']);
  expect(takeOne(['a'], 'z')).toEqual(['a']);
});
