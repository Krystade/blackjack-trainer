import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mulberry32 } from '../engine/cards';
import {
  reviewCard,
  srQueuePick,
  srCaughtUp,
  srDueCounts,
  srNewAllowance,
  dueAfterDays,
  boxFor,
  NEW_PER_DAY,
  LEARN_AHEAD_MS,
  type SrCard,
  type SrDeck,
  type SrQueueTier,
} from './spacedRepetition';
import { drawFlashcard } from './flashcards';

/* Spec 2026-12-12 §3 (queue) and §6 (due counts). */

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
let saved: string | undefined;
beforeAll(() => {
  saved = env.TZ;
  env.TZ = 'America/Los_Angeles';
});
afterAll(() => {
  if (saved === undefined) delete env.TZ;
  else env.TZ = saved;
});

const DAY = 24 * 60 * 60 * 1000;
const MIN = 60_000;
/** Local wall-clock time; day `d` of December 2026. */
const at = (d: number, h = 18, mi = 0) => new Date(2026, 11, d, h, mi).getTime();
const NOW = at(7);
const FLUENT = { elapsedMs: 1500 };
const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

/** A review card first seen long ago, due at `dueAt`, last seen `seen`. */
function review(dueAt: number, seen = dueAt - 3 * DAY, extra: Partial<SrCard> = {}): SrCard {
  return {
    box: boxFor('review', 3),
    dueAt,
    lastSeenAt: seen,
    lapses: 0,
    reviews: 4,
    state: 'review',
    stability: 3,
    difficulty: 5,
    step: 0,
    scheduledDays: 3,
    firstSeenAt: seen - 10 * DAY,
    ...extra,
  };
}

/** A card first learned at `seen`, in its 10m learning step. */
function learning(dueAt: number, seen = NOW - 5 * MIN): SrCard {
  return { box: 0, dueAt, lastSeenAt: seen, lapses: 0, reviews: 1, state: 'learning', stability: 2, difficulty: 5, step: 1, scheduledDays: 0, firstSeenAt: seen };
}

const tierOf = (pool: readonly string[], deck: SrDeck, now: number, previous: string | null = null) =>
  srQueuePick(pool, deck, now, mulberry32(7), { previous }).tier;

describe('srQueuePick: the tiers, in order', () => {
  const deck: SrDeck = {
    l: learning(NOW - MIN),
    r: review(NOW - DAY),
    a: learning(NOW + 15 * MIN),
    p: review(NOW + 2 * DAY),
  };
  const pool = ['l', 'r', 'a', 'p', 'u1', 'u2'];

  it('due learning first, then due reviews / new, then learn-ahead, then practice', () => {
    const seen: SrQueueTier[] = [];
    const d: SrDeck = { ...deck };
    let left = [...pool];
    while (left.length > 0) {
      const { id, tier } = srQueuePick(left, d, NOW, mulberry32(left.length));
      seen.push(tier);
      left = left.filter((x) => x !== id);
    }
    expect(seen[0]).toBe('learning');
    // A review and two new cards in some mix, then the rest.
    expect([...seen.slice(1, 4)].sort()).toEqual(['new', 'new', 'review']);
    expect(seen.slice(4)).toEqual(['ahead', 'practice']);
  });

  it('a learning card due beyond the learn-ahead limit waits for practice', () => {
    const d: SrDeck = { x: learning(NOW + LEARN_AHEAD_MS + MIN), y: review(NOW + 5 * DAY) };
    // Practice deals the card not yet seen today first; x comes back through learn-ahead.
    expect(srQueuePick(['x', 'y'], d, NOW, mulberry32(1))).toEqual({ id: 'y', tier: 'practice' });
    expect(srQueuePick(['x', 'y'], d, NOW + 2 * MIN, mulberry32(1))).toEqual({ id: 'x', tier: 'ahead' });
  });

  it('due reviews come earliest due day first', () => {
    const d: SrDeck = { old: review(NOW - 5 * DAY), recent: review(NOW - DAY) };
    for (let s = 1; s < 20; s++) expect(srQueuePick(['recent', 'old'], d, NOW, mulberry32(s)).id).toBe('old');
  });
});

describe('srQueuePick: 10 due reviews and 100 unseen', () => {
  const due = ids('due', 10);
  const unseen = ids('new', 100);
  const start = (): SrDeck => Object.fromEntries(due.map((id, i) => [id, review(dueAfterDays(NOW - 3 * DAY, 2) - i * MIN)]));

  /** Draw and answer right, five seconds apart, `n` times. */
  function run(n: number) {
    let deck = start();
    let previous: string | null = null;
    const picks: { id: string; tier: SrQueueTier }[] = [];
    for (let i = 0; i < n; i++) {
      const now = NOW + i * 5000;
      const pick = srQueuePick([...due, ...unseen], deck, now, mulberry32(1000 + i), { previous });
      picks.push(pick);
      deck = { ...deck, [pick.id]: reviewCard(deck[pick.id], true, now, FLUENT) };
      previous = pick.id;
    }
    return picks;
  }

  it('the review picks are exactly the 10 due cards, each once, before any practice', () => {
    const picks = run(80);
    const reviews = picks.filter((p) => p.tier === 'review');
    expect(reviews.map((p) => p.id).sort()).toEqual([...due].sort());
    const lastReview = picks.findIndex((p) => p === reviews[reviews.length - 1]);
    expect(picks.slice(0, lastReview).some((p) => p.tier === 'practice' || p.tier === 'ahead')).toBe(false);
  });

  it('new cards stop at NEW_PER_DAY for the day', () => {
    const picks = run(80);
    expect(picks.filter((p) => p.tier === 'new')).toHaveLength(NEW_PER_DAY);
  });

  it('the reviews are mixed evenly through the new cards, not bunched at either end', () => {
    const mixed = run(30).filter((p) => p.tier === 'review' || p.tier === 'new').map((p) => (p.tier === 'review' ? 'R' : 'N'));
    // 10 reviews against 20 new: one review in every three cards.
    expect(mixed.join('')).toBe('NRN'.concat('NRN'.repeat(9)));
  });
});

describe('srQueuePick: the new-card limit', () => {
  /** 20 cards learned today (18:00 on the 7th), graduated and due in 3 days. */
  const learnedToday = (): SrDeck =>
    Object.fromEntries(ids('t', NEW_PER_DAY).map((id) => [id, review(dueAfterDays(NOW, 3), NOW, { firstSeenAt: NOW })]));
  const pool = [...ids('t', NEW_PER_DAY), ...ids('u', 50)];

  it('counts new cards by first-seen day: 19 today leaves one', () => {
    const deck = learnedToday();
    delete deck.t0;
    expect(srNewAllowance(deck, NOW)).toBe(1);
    expect(srDueCounts(deck, NOW, { pool }).new).toBe(1);
  });

  it('after 20 today no new card is dealt until 4am, when the allowance is back', () => {
    const deck = learnedToday();
    expect(srDueCounts(deck, NOW, { pool }).new).toBe(0);
    expect(tierOf(pool, deck, NOW)).toBe('practice');
    expect(tierOf(pool, deck, at(8, 3, 59))).toBe('practice');
    expect(srDueCounts(deck, at(8, 4, 0), { pool }).new).toBe(NEW_PER_DAY);
    expect(tierOf(pool, deck, at(8, 4, 0))).toBe('new');
  });

  it('a migrated card (first seen = last seen, long ago) never counts toward today', () => {
    const deck: SrDeck = { old: review(NOW + DAY, NOW - 9 * DAY, { firstSeenAt: NOW - 9 * DAY }) };
    expect(srNewAllowance(deck, NOW)).toBe(NEW_PER_DAY);
  });
});

describe('srQueuePick: caught up', () => {
  it('nothing due, nothing ahead, no new left: practice, soonest due day first', () => {
    const deck: SrDeck = { far: review(NOW + 9 * DAY), soon: review(NOW + DAY), mid: review(NOW + 3 * DAY) };
    expect(srCaughtUp(['far', 'soon', 'mid'], deck, NOW)).toBe(true);
    expect(srQueuePick(['far', 'soon', 'mid'], deck, NOW, mulberry32(3))).toEqual({ id: 'soon', tier: 'practice' });
  });

  it('within a due day, the least recently seen first, so practice walks the deck', () => {
    const due = dueAfterDays(NOW, 1);
    const deck: SrDeck = { a: review(due, NOW - MIN), b: review(due, NOW - 3 * MIN), c: review(due, NOW - 2 * MIN) };
    expect(srQueuePick(['a', 'b', 'c'], deck, NOW, mulberry32(3)).id).toBe('b');
  });

  it('is not caught up while anything is due, ahead or new', () => {
    const base: SrDeck = { x: review(NOW + DAY) };
    expect(srCaughtUp(['x'], base, NOW)).toBe(true);
    expect(srCaughtUp(['x', 'unseen'], base, NOW)).toBe(false);
    expect(srCaughtUp(['x', 'y'], { ...base, y: review(NOW - MIN) }, NOW)).toBe(false);
    expect(srCaughtUp(['x', 'y'], { ...base, y: learning(NOW + 10 * MIN) }, NOW)).toBe(false);
  });

  it('practice walks the whole deck: two cards just relearned do not ping-pong forever (bug 2026-12-19)', () => {
    // Field report: 9,9 v 7 and A,7 v 7 missed and relearned today, now due tomorrow
    // and in 2 days; every other card due later. Practice dealt those two
    // alternately, endlessly, because answering early keeps them the soonest due.
    const rest = ids('c', 8);
    let deck: SrDeck = {
      ...Object.fromEntries(rest.map((id, i) => [id, review(NOW + (5 + i) * DAY, NOW - 4 * DAY)])),
      nines: review(dueAfterDays(NOW, 1), NOW - MIN, { lapses: 1 }),
      soft18: review(dueAfterDays(NOW, 2), NOW - 2 * MIN, { lapses: 1 }),
    };
    const pool = [...rest, 'nines', 'soft18'];
    let previous: string | null = null;
    const dealt: string[] = [];
    for (let i = 0; i < 10; i++) {
      const now = NOW + i * 5000;
      const pick = srQueuePick(pool, deck, now, mulberry32(50 + i), { previous });
      expect(pick.tier).toBe('practice');
      dealt.push(pick.id);
      deck = { ...deck, [pick.id]: reviewCard(deck[pick.id], true, now, FLUENT) };
      previous = pick.id;
    }
    // Ten draws over ten cards: each card once, the two seen today last.
    expect([...dealt].sort()).toEqual([...pool].sort());
    expect(dealt.slice(-2).sort()).toEqual(['nines', 'soft18']);
  });

  it('a caught-up pool of nothing but unseen cards (allowance spent elsewhere) still deals', () => {
    const spent = Object.fromEntries(ids('t', NEW_PER_DAY).map((id) => [id, review(NOW + 3 * DAY, NOW, { firstSeenAt: NOW })]));
    expect(srQueuePick(['u0', 'u1'], spent, NOW, mulberry32(1)).tier).toBe('practice');
  });
});

describe('srQueuePick: no immediate repeat', () => {
  it('the card just answered is not dealt again while another can be, even if it is the one due', () => {
    const deck: SrDeck = { due: learning(NOW - MIN), other: review(NOW + 5 * DAY) };
    expect(srQueuePick(['due', 'other'], deck, NOW, mulberry32(1), { previous: 'due' }).id).toBe('other');
    expect(srQueuePick(['due', 'other'], deck, NOW, mulberry32(1)).id).toBe('due');
  });

  it('a pool of one deals it again', () => {
    expect(srQueuePick(['only'], { only: learning(NOW + MIN) }, NOW, mulberry32(1), { previous: 'only' }).id).toBe('only');
  });

  it('drawFlashcard never deals the previous cell twice in a row', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const deck: SrDeck = { 'hard-16-v-10': learning(NOW - MIN) };
      const card = drawFlashcard(['hard'], deck, NOW, seed, undefined, false, 'hard-16-v-10');
      expect(card.cellId).not.toBe('hard-16-v-10');
    }
  });
});

describe('drawFlashcard runs the queue within its filtered pool', () => {
  it('a due cell outside the scope is not dealt; one inside is dealt first', () => {
    const deck: SrDeck = { 'soft-18-v-9': learning(NOW - 2 * MIN), 'hard-12-v-2': learning(NOW - MIN) };
    for (let seed = 1; seed <= 30; seed++) {
      expect(drawFlashcard('hard', deck, NOW, seed).cellId).toBe('hard-12-v-2');
      expect(drawFlashcard('all', deck, NOW, seed).cellId).toBe('soft-18-v-9');
    }
  });

  it('a Custom deck deals only its own cells', () => {
    const weights = new Map([['hard-12-v-2', 1], ['hard-13-v-2', 3]]);
    const deck: SrDeck = { 'soft-18-v-9': learning(NOW - MIN) };
    for (let seed = 1; seed <= 30; seed++) {
      expect(weights.has(drawFlashcard('all', deck, NOW, seed, undefined, false, null, weights).cellId)).toBe(true);
    }
  });
});

describe('srDueCounts', () => {
  it('learning and review due now; new = min(allowance, unseen in the pool)', () => {
    const deck: SrDeck = {
      l: learning(NOW - MIN),
      la: learning(NOW + MIN),
      r: review(NOW - DAY),
      rn: review(NOW + DAY),
      junk: { dueAt: Number.NaN } as unknown as SrCard,
    };
    // A stored entry that is not a card is drawn as new, so it counts as one.
    expect(srDueCounts(deck, NOW)).toEqual({ learning: 1, review: 1, new: 1 });
    expect(srDueCounts(deck, NOW, { pool: ['l', 'r', 'u1', 'u2', 'u3'] })).toEqual({ learning: 1, review: 1, new: 3 });
    // l and la were first seen today: two of today's new cards.
    expect(srDueCounts(deck, NOW, { pool: ids('u', 40) }).new).toBe(NEW_PER_DAY - 2);
  });
});
