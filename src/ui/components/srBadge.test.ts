import { describe, it, expect } from 'vitest';
import { mulberry32 } from '../../engine/cards';
import { generateAllCells } from '../../drills/flashcards';
import { dueAfterDays, type SrCard, type SrDeck, type SrState } from '../../drills/spacedRepetition';
import { dueForReview, flashDueCounts } from '../screens/ladderRules';
import { dueCount } from './SrBadge';

/* Spec 2026-12-12 §6: the drill's "N due" and Home's "Review N due" are one count. */

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 7, 18).getTime();
const CELLS = generateAllCells().map((c) => c.id);

/** A deck of every kind: Leitner and FSRS cards, due and not, plus junk and non-cell keys. */
function mixedDeck(seed: number): SrDeck {
  const rng = mulberry32(seed);
  const states: (SrState | undefined)[] = [undefined, 'learning', 'relearning', 'review'];
  const deck: SrDeck = {};
  for (const id of CELLS) {
    if (rng() < 0.4) continue;
    const state = states[Math.floor(rng() * states.length)];
    const dueAt = NOW + Math.round((rng() - 0.5) * 6 * DAY);
    const card: SrCard = { box: Math.floor(rng() * 6), dueAt, lastSeenAt: NOW - 2 * DAY, lapses: 0, reviews: 2 };
    deck[id] = state === undefined ? card : { ...card, state, scheduledDays: state === 'review' ? 3 : 0, firstSeenAt: NOW - 5 * DAY };
  }
  deck['not-a-cell'] = { box: 3, dueAt: NOW - DAY, lastSeenAt: NOW - 4 * DAY, lapses: 0, reviews: 2 };
  deck[CELLS[0]!] = { dueAt: Number.NaN } as unknown as SrCard;
  return deck;
}

describe('the badge and Home agree (spec §6)', () => {
  it('SrBadge dueCount is flashDueCounts, and its "due" is exactly the cells Home offers to review', () => {
    let nonTrivial = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const deck = mixedDeck(seed);
      const badge = dueCount(deck, NOW);
      const home = dueForReview(deck, {}, [], NOW);
      const counts = flashDueCounts(deck, NOW);
      expect(badge).toEqual({ review: counts.review, learning: counts.learning });
      expect(badge.review).toBe(home.cells.length);
      if (badge.review > 0 && badge.learning > 0) nonTrivial++;
    }
    expect(nonTrivial).toBeGreaterThan(20);
  });

  it('a card missed today (relearning) is learning on both, not due', () => {
    const deck: SrDeck = {
      [CELLS[5]!]: { box: 0, dueAt: NOW - 1, lastSeenAt: NOW - 600_000, lapses: 1, reviews: 5, state: 'relearning', step: 0, scheduledDays: 0, firstSeenAt: NOW - 9 * DAY },
      [CELLS[6]!]: { box: 2, dueAt: dueAfterDays(NOW - 3 * DAY, 2), lastSeenAt: NOW - 3 * DAY, lapses: 0, reviews: 3, state: 'review', scheduledDays: 2, firstSeenAt: NOW - 9 * DAY },
    };
    expect(dueCount(deck, NOW)).toEqual({ review: 1, learning: 1 });
    expect(dueForReview(deck, {}, [], NOW).cells).toEqual([CELLS[6]]);
  });
});
