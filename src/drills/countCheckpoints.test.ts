import { describe, it, expect } from 'vitest';
import {
  checkpointIndices,
  minStretch,
  summarizeCheckpoints,
  type CheckpointResult,
} from './countCheckpoints';

function row(atGroup: number, cardsShown: number, actual: number, answer: number): CheckpointResult {
  return { atGroup, cardsShown, actual, answer };
}

const singles = (n: number) => Array.from({ length: n }, () => 1);
const SEEDS = Array.from({ length: 400 }, (_, i) => i + 1);

/** Cards in each stretch: start to first stop, stop to stop, last stop to the end. */
function stretches(sizes: readonly number[], stops: readonly number[]): number[] {
  const ends = [...stops, sizes.length - 1];
  return ends.map((end, i) => sizes.slice(i ? ends[i - 1]! + 1 : 0, end + 1).reduce((a, b) => a + b, 0));
}

describe('checkpointIndices', () => {
  it('asks for nothing when the setting is off', () => {
    expect(checkpointIndices(singles(52), 'off', 1)).toEqual([]);
  });

  it("'one' always stops once; 'few' stops once or twice, about equally often", () => {
    for (const seed of SEEDS) expect(checkpointIndices(singles(52), 'one', seed)).toHaveLength(1);
    const lengths = SEEDS.map((seed) => checkpointIndices(singles(52), 'few', seed).length);
    expect(new Set(lengths)).toEqual(new Set([1, 2]));
    const twos = lengths.filter((n) => n === 2).length / lengths.length;
    expect(twos).toBeGreaterThan(0.4);
    expect(twos).toBeLessThan(0.6);
  });

  it('a 52-card run has at least 10 cards before each of three checks, 15 before each of two', () => {
    for (const seed of SEEDS) {
      const stops = checkpointIndices(singles(52), 'few', seed);
      expect(Math.min(...stretches(singles(52), stops))).toBeGreaterThanOrEqual(stops.length === 2 ? 10 : 15);
    }
  });

  it('counts the minimum in cards, not groups, whatever the group size or run length', () => {
    const runs = [
      singles(10), singles(20), singles(312),
      Array.from({ length: 26 }, () => 2),
      [...Array.from({ length: 17 }, () => 3), 1],
      [14, 11, 17, 12, 15, 13], // table rounds
    ];
    for (const sizes of runs) {
      const total = sizes.reduce((a, b) => a + b, 0);
      for (const seed of SEEDS) {
        const stops = checkpointIndices(sizes, 'few', seed);
        expect(stops.length).toBeGreaterThanOrEqual(1);
        expect(Math.min(...stretches(sizes, stops))).toBeGreaterThanOrEqual(minStretch(total, stops.length));
        // Never the first group, never the last; ascending, no repeats.
        expect(stops[0]).toBeGreaterThanOrEqual(1);
        expect(stops.at(-1)).toBeLessThanOrEqual(sizes.length - 2);
        if (stops.length === 2) expect(stops[1]).toBeGreaterThan(stops[0]!);
      }
    }
  });

  it('is deterministic in the seed, and different seeds move the stops', () => {
    expect(checkpointIndices(singles(52), 'few', 7)).toEqual(checkpointIndices(singles(52), 'few', 7));
    const seen = new Set(SEEDS.map((seed) => checkpointIndices(singles(52), 'few', seed).join(',')));
    // Vacuity guard: if the seed did nothing this would be 1.
    expect(seen.size).toBeGreaterThan(50);
  });

  it('yields fewer stops, or none, than asked for on a run too short to hold them', () => {
    // 3 groups: only index 1 is a valid stop, so 'few' can never have two.
    for (const seed of SEEDS) expect(checkpointIndices(singles(3), 'few', seed)).toEqual([1]);
    // 2 groups: first and last are both excluded, so there is nowhere to stop.
    expect(checkpointIndices(singles(2), 'few', 1)).toEqual([]);
    expect(checkpointIndices(singles(1), 'one', 1)).toEqual([]);
    expect(checkpointIndices([], 'one', 1)).toEqual([]);
  });
});

describe('summarizeCheckpoints', () => {
  it('counts what was right', () => {
    const r = summarizeCheckpoints([row(10, 11, 4, 4), row(30, 31, -2, 1)], false);
    expect(r.correct).toBe(1);
    expect(r.total).toBe(2);
  });

  it('a clean run reports no drift segment and no cancellation', () => {
    const r = summarizeCheckpoints([row(10, 11, 4, 4), row(30, 31, -2, -2)], true);
    expect(r.cancelled).toBe(false);
    expect(r.firstDriftSegment).toBeNull();
  });

  it('RT#12: a correct final count over a wrong checkpoint is flagged as cancelled', () => {
    // The exact case the old grading called perfect: drifted at the first
    // checkpoint, and something later cancelled it back out.
    const r = summarizeCheckpoints([row(10, 11, 4, 5), row(30, 31, -2, -2)], true);
    expect(r.cancelled).toBe(true);
  });

  it('a wrong final count is not "cancelled" -- it is just wrong', () => {
    const r = summarizeCheckpoints([row(10, 11, 4, 5)], false);
    expect(r.cancelled).toBe(false);
  });

  it('a correct final count with every checkpoint right is not cancelled', () => {
    expect(summarizeCheckpoints([row(10, 11, 4, 4)], true).cancelled).toBe(false);
  });

  it('localizes the first drift to the segment between the last clean stop and it', () => {
    const r = summarizeCheckpoints([row(10, 11, 4, 4), row(30, 31, -2, 1)], true);
    expect(r.firstDriftSegment).toEqual({ fromCard: 12, toCard: 31 });
  });

  it('a drift at the FIRST checkpoint opens the segment at card 1', () => {
    const r = summarizeCheckpoints([row(10, 11, 4, 9), row(30, 31, -2, -2)], false);
    expect(r.firstDriftSegment).toEqual({ fromCard: 1, toCard: 11 });
  });

  it('reports the FIRST drift, not the last', () => {
    const r = summarizeCheckpoints([row(10, 11, 4, 9), row(30, 31, -2, 7)], false);
    expect(r.firstDriftSegment?.toCard).toBe(11);
  });

  it('no checkpoints is an empty report, never a false clean bill', () => {
    const r = summarizeCheckpoints([], true);
    expect(r.total).toBe(0);
    expect(r.correct).toBe(0);
    expect(r.cancelled).toBe(false);
    expect(r.firstDriftSegment).toBeNull();
  });
});

describe('summarizeCheckpoints: adjusted grading (#46)', () => {
  it('grades the first checkpoint absolutely', () => {
    const r = summarizeCheckpoints([row(10, 11, 4, 5)], false);
    expect(r.results[0]).toMatchObject({ expected: 4, correct: false, from: null });
  });

  it('grades a later checkpoint from the previous ANSWER plus the true change since', () => {
    // Said +3 when it was +4 (one off), then counted the next stretch
    // (true change -6) perfectly: +3 - 6 = -3. Absolutely wrong, adjusted right.
    const r = summarizeCheckpoints([row(10, 11, 4, 3), row(30, 31, -2, -3)], false);
    expect(r.results[1]).toMatchObject({
      expected: -3,
      correct: true,
      from: { answer: 3, cardsShown: 11 },
    });
    expect(r.correct).toBe(1);
  });

  it('an absolutely right later checkpoint after a miss is an adjusted MISS', () => {
    // Off by one at the first stop, then "right" at the second: the second
    // stretch must have held a compensating error.
    const r = summarizeCheckpoints([row(10, 11, 4, 3), row(30, 31, -2, -2)], false);
    expect(r.results[1]).toMatchObject({ expected: -3, correct: false });
    expect(r.correct).toBe(0);
  });

  it('chains from each previous answer, not from the first', () => {
    const r = summarizeCheckpoints(
      [row(5, 6, 2, 2), row(10, 11, 5, 4), row(20, 21, 1, 0)],
      false,
    );
    // third: from the second answer (4) + (1 - 5) = 0
    expect(r.results[2]).toMatchObject({ expected: 0, correct: true, from: { answer: 4, cardsShown: 11 } });
  });

  it('the final stretch is graded from the last checkpoint answer, alongside the absolute verdict', () => {
    const r = summarizeCheckpoints([row(10, 11, 4, 3)], false, { cardsShown: 52, actual: 1, answer: 0 });
    // Absolute: wrong (0 vs 1). Adjusted: 3 + (1 - 4) = 0, right.
    expect(r.finalStretch).toEqual({
      cardsShown: 52,
      actual: 1,
      answer: 0,
      expected: 0,
      correct: true,
      from: { answer: 3, cardsShown: 11 },
    });
  });

  it('no final stretch without checkpoints or without a final answer', () => {
    expect(summarizeCheckpoints([], true, { cardsShown: 52, actual: 0, answer: 0 }).finalStretch).toBeNull();
    expect(summarizeCheckpoints([row(10, 11, 4, 4)], true).finalStretch).toBeNull();
    // A checkpoint on the final card leaves an empty last stretch: nothing to grade.
    expect(summarizeCheckpoints([row(10, 52, 4, 4)], false, { cardsShown: 52, actual: 4, answer: 3 }).finalStretch).toBeNull();
  });

  it('cancellation stays an ABSOLUTE judgement', () => {
    // First checkpoint absolutely wrong, final count right: still cancelled,
    // whatever the adjusted grades say.
    const r = summarizeCheckpoints([row(10, 11, 4, 5), row(30, 31, -2, -1)], true);
    expect(r.results[1]!.correct).toBe(true); // adjusted: 5 + (-6) = -1
    expect(r.cancelled).toBe(true);
  });
});
