import { mulberry32 } from '../engine/cards';

/**
 * MID-RUN COUNT CHECKPOINTS (RT#12 / RV9, docs/BACKLOG.md).
 *
 * The count drill graded one number at the end, so a +1 slip and a -1 slip in
 * the same run scored as a perfect count. That is not a scoring quibble: it is
 * the app reporting a clean run to someone who made two errors, and it is the
 * "missed cards you don't know you missed" failure mode the red-team filed
 * twice. A wrong run was barely better -- "off by 3" says nothing about WHERE
 * the count was lost, which is the only part a learner can act on.
 *
 * A checkpoint pauses the flash at a chosen group, asks for the running count
 * SO FAR, records it, and resumes. Nothing is said about the answer until the
 * run is over: telling you mid-run would hand you a corrected count for free
 * and destroy the rest of the measurement. What you get at the end is the
 * segment the drift entered in.
 */

export type CheckpointFreq = 'off' | 'one' | 'few';

/**
 * The most checkpoints each setting asks for. 'few' is one OR two, drawn per
 * run (Jack, 2026-12-28): always two meant the second stop announced that only
 * the final count was left. Never a per-card rate: the point is to localize an
 * error, not to turn the count into a quiz.
 */
const FREQ_MAX: Record<Exclude<CheckpointFreq, 'off'>, number> = {
  one: 1,
  few: 2,
};

/**
 * The fewest cards before any check, as a share of an even split. A 52-card
 * run gets at least 10 cards before each of three checks, or 15 before each of
 * two. Even slices used to allow a 9 / 39 / 4 split, where the last stretch
 * tested nothing and the middle one localized nothing. Scaled rather than
 * fixed, so short runs still stop and long ones still spread out.
 */
const MIN_SHARE = 0.6;

/** Fewest cards before each check of a run with `stops` checkpoints and a final count. */
export function minStretch(totalCards: number, stops: number): number {
  return Math.max(1, Math.floor((MIN_SHARE * totalCards) / (stops + 1)));
}

/**
 * The groups a run should stop at, ascending. `groupSizes` is the cards in
 * each group (or table round), in order.
 *
 * Every stretch -- run start to first stop, stop to stop, last stop to the
 * final count -- holds at least `minStretch` cards. The stops are drawn evenly
 * from all the placements that allow, so they stay unpredictable.
 * Deterministic in `seed`, so a replayed run stops in the same places.
 *
 * Never the first group (there is nothing to have lost yet) and never the last
 * (that is the final answer, which is already graded). A run too short, or too
 * lumpy, to hold its checkpoints yields fewer, or none -- the caller must not
 * assume it got what it asked for.
 */
export function checkpointIndices(
  groupSizes: readonly number[],
  freq: CheckpointFreq,
  seed: number,
): number[] {
  if (freq === 'off') return [];
  const rng = mulberry32(seed >>> 0);
  let shown = 0;
  const cardsAt = groupSizes.map((n) => (shown += n));
  const total = shown;
  const last = groupSizes.length - 2;

  for (let stops = 1 + Math.floor(rng() * FREQ_MAX[freq]); stops >= 1; stops--) {
    const min = minStretch(total, stops);
    const placements: number[][] = [];
    for (let a = 1; a <= last; a++) {
      if (cardsAt[a]! < min) continue;
      if (stops === 1) {
        if (total - cardsAt[a]! >= min) placements.push([a]);
        continue;
      }
      for (let b = a + 1; b <= last; b++) {
        if (cardsAt[b]! - cardsAt[a]! >= min && total - cardsAt[b]! >= min) placements.push([a, b]);
      }
    }
    if (placements.length > 0) return placements[Math.floor(rng() * placements.length)]!;
  }
  return [];
}

/** One answered checkpoint: what was asked for, and what came back. */
export interface CheckpointResult {
  /** Group index the run paused at. */
  atGroup: number;
  /** Cards shown through that group inclusive -- what the report speaks in. */
  cardsShown: number;
  /** The true running count through that group. */
  actual: number;
  /** What the user said it was. */
  answer: number;
}

/**
 * #46: a checkpoint graded on the stretch since the previous answer.
 *
 * Absolute grading punished one slip at every later stop: miss a single card
 * early, count the rest perfectly, and every checkpoint after it read as
 * wrong -- the report then pointed at stretches that were counted cleanly.
 * So each stop after the first is graded on its own stretch: the user's
 * PREVIOUS answer plus the true change since then. The first stop has no
 * previous answer and is graded absolutely.
 */
export interface GradedCheckpoint extends Omit<CheckpointResult, 'atGroup'> {
  /** What the answer should have been, given the user's previous answer. */
  expected: number;
  /** answer === expected. */
  correct: boolean;
  /** The previous answer this stretch was graded from; null when absolute. */
  from: { answer: number; cardsShown: number } | null;
}

export interface CheckpointReport {
  results: readonly (CheckpointResult & GradedCheckpoint)[];
  /** Checkpoints right under the adjusted grading. */
  correct: number;
  total: number;
  /**
   * The run ended on the right number but did not stay on it. This is RT#12
   * itself: two errors that cancelled, which the old grading called perfect.
   * An ABSOLUTE judgement -- some checkpoint was off the true count.
   */
  cancelled: boolean;
  /**
   * Cards shown at the START of the segment the first drift appeared in, and
   * at its end -- i.e. the stretch of the run to go back and look at. Null
   * when every checkpoint was right.
   */
  firstDriftSegment: { fromCard: number; toCard: number } | null;
  /**
   * The last stretch, from the final checkpoint to the end of the run, graded
   * the same adjusted way. Shown beside the run's verdict, which stays
   * absolute. Null when the run had no checkpoints or no final answer.
   */
  finalStretch: GradedCheckpoint | null;
}

/** Grade one stop against the previous one (or absolutely, with none). */
function gradeStretch(
  stop: { cardsShown: number; actual: number; answer: number },
  prev: { cardsShown: number; actual: number; answer: number } | undefined,
): GradedCheckpoint {
  const expected = prev ? prev.answer + (stop.actual - prev.actual) : stop.actual;
  return {
    cardsShown: stop.cardsShown,
    actual: stop.actual,
    answer: stop.answer,
    expected,
    correct: stop.answer === expected,
    from: prev ? { answer: prev.answer, cardsShown: prev.cardsShown } : null,
  };
}

/**
 * Read the checkpoints back against the final grade.
 *
 * `finalCorrect` is the ordinary end-of-run verdict, passed in rather than
 * recomputed: this module never sees the cards, and the two numbers must agree
 * about the same run. `final` is the end-of-run answer itself, when there was
 * one, so the last stretch can be graded too.
 */
export function summarizeCheckpoints(
  results: readonly CheckpointResult[],
  finalCorrect: boolean,
  final?: { cardsShown: number; actual: number; answer: number },
): CheckpointReport {
  const graded = results.map((r, i) => ({ ...gradeStretch(r, results[i - 1]), atGroup: r.atGroup }));
  const correct = graded.filter((r) => r.correct).length;
  // Up to the first miss every earlier answer was the true count, so the
  // adjusted and absolute grades agree there: the first adjusted miss is
  // where the count first went wrong.
  const firstWrongIndex = graded.findIndex((r) => !r.correct);
  const firstWrong = firstWrongIndex >= 0 ? graded[firstWrongIndex] : undefined;
  // The drift entered somewhere between the last clean checkpoint and the
  // first wrong one. With no clean checkpoint before it, the segment opens at
  // the first card of the run.
  const priorClean = firstWrongIndex > 0 ? graded[firstWrongIndex - 1] : undefined;
  const last = results[results.length - 1];
  return {
    results: graded,
    correct,
    total: results.length,
    cancelled: finalCorrect && results.some((r) => r.answer !== r.actual),
    firstDriftSegment: firstWrong
      ? { fromCard: (priorClean?.cardsShown ?? 0) + 1, toCard: firstWrong.cardsShown }
      : null,
    // A checkpoint on the last card leaves no stretch after it to grade.
    finalStretch: final && last && final.cardsShown > last.cardsShown ? gradeStretch(final, last) : null,
  };
}
