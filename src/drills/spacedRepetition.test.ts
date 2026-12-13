import { describe, it, expect, afterAll } from 'vitest';
import {
  reviewCard,
  isDue,
  isGapReview,
  srWeight,
  boxFor,
  migrateSrCard,
  migrateSrDeck,
  leechWarning,
  dueAfterDays,
  MAX_BOX,
  SR_NEW_WEIGHT,
  SR_NOT_DUE_FLOOR,
  OVERDUE_CAP_DAYS,
  FLUENT_MS,
  PACE_ALPHA,
  LEECH_LAPSES,
  MAX_INTERVAL_DAYS,
  SCREEN_CHANNEL,
  BLIND_TAP_CHANNEL,
  VOICE_CHANNEL,
  channelBit,
  type ReviewContext,
  type SrCard,
} from './spacedRepetition';
import { IDLE_ANSWER_MS } from './idleAnswer';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
// Set at import, not in beforeAll: module-level clock constants below are
// built with the local Date constructor and must see the LA zone (CI runs UTC).
const saved: string | undefined = env.TZ;
env.TZ = 'America/Los_Angeles';
afterAll(() => {
  if (saved === undefined) delete env.TZ;
  else env.TZ = saved;
});

const DAY = 24 * 60 * 60 * 1000;
const MIN = 60_000;
/** Local wall-clock time in Los Angeles; day `d` of December 2026. */
const at = (d: number, h = 18, mi = 0) => new Date(2026, 11, d, h, mi).getTime();
const T0 = at(7);
const FLUENT = { elapsedMs: 1500 };

/** A review-state card scheduled `days` out, last seen at `seen`. */
function reviewState(days: number, seen = T0, extra: Partial<SrCard> = {}): SrCard {
  return {
    box: boxFor('review', days),
    dueAt: dueAfterDays(seen, days),
    lastSeenAt: seen,
    lapses: 0,
    reviews: 4,
    state: 'review',
    stability: days,
    difficulty: 5,
    step: 0,
    scheduledDays: days,
    firstSeenAt: seen - 10 * DAY,
    ...extra,
  };
}

/** Learn a new card today and then review it on every due day, `n` times. */
function journey(n: number, ctx: ReviewContext = FLUENT): SrCard {
  let c = reviewCard(reviewCard(undefined, true, T0, ctx), true, T0 + 10 * MIN, ctx);
  for (let i = 0; i < n; i++) c = reviewCard(c, true, c.dueAt + 4 * 60 * MIN, ctx);
  return c;
}

describe('reviewCard: learning steps (1m 10m)', () => {
  it('a new card: Again 1m, Hard 5.5m, Good 10m -- all still learning', () => {
    const again = reviewCard(undefined, false, T0);
    const hard = reviewCard(undefined, true, T0, { elapsedMs: FLUENT_MS });
    const good = reviewCard(undefined, true, T0, FLUENT);
    expect([again.dueAt, hard.dueAt, good.dueAt]).toEqual([T0 + MIN, T0 + 5.5 * MIN, T0 + 10 * MIN]);
    for (const c of [again, hard, good]) {
      expect(c.state).toBe('learning');
      expect(c.box).toBe(0);
      expect(c.lapses).toBe(0);
      expect(c.firstSeenAt).toBe(T0);
    }
    expect([again.step, hard.step, good.step]).toEqual([0, 0, 1]);
  });

  it('on the last step: Again restarts, Hard repeats 10m, Good graduates', () => {
    const step1 = reviewCard(undefined, true, T0, FLUENT);
    const t = T0 + 10 * MIN;
    expect(reviewCard(step1, false, t)).toMatchObject({ state: 'learning', step: 0, dueAt: t + MIN });
    expect(reviewCard(step1, true, t, { elapsedMs: 5000 })).toMatchObject({ state: 'learning', step: 1, dueAt: t + 10 * MIN });
    expect(reviewCard(step1, true, t, FLUENT)).toMatchObject({ state: 'review', step: 0, scheduledDays: 1, box: 1 });
  });

  it('a learning card left overnight graduates on the FSRS interval, at least a day', () => {
    const step1 = reviewCard(undefined, true, T0, FLUENT);
    const c = reviewCard(step1, true, at(8, 8), FLUENT);
    expect(c.state).toBe('review');
    expect(c.scheduledDays).toBeGreaterThanOrEqual(1);
    expect(c.dueAt).toBe(dueAfterDays(at(8, 8), c.scheduledDays!));
  });
});

describe('reviewCard: review cards', () => {
  it('a miss is a lapse: relearning on the 10m step, lower stability', () => {
    const c = reviewState(7);
    const missed = reviewCard(c, false, at(14, 9));
    expect(missed).toMatchObject({ state: 'relearning', step: 0, box: 0, lapses: 1, scheduledDays: 0 });
    expect(missed.dueAt).toBe(at(14, 9) + 10 * MIN);
    expect(missed.stability!).toBeLessThan(c.stability!);
  });

  it('a miss while relearning is not a second lapse; Good leaves relearning on the FSRS interval', () => {
    const missed = reviewCard(reviewState(7), false, at(14, 9));
    const again = reviewCard(missed, false, at(14, 9, 10));
    expect(again).toMatchObject({ state: 'relearning', lapses: 1, dueAt: at(14, 9, 10) + 10 * MIN });
    const relearned = reviewCard(again, true, at(14, 9, 20), FLUENT);
    expect(relearned.state).toBe('review');
    expect(relearned.scheduledDays).toBeGreaterThanOrEqual(1);
    expect(relearned.lapses).toBe(1);
  });

  it('Hard never schedules further than Good', () => {
    const c = reviewState(7);
    const now = at(14, 9);
    const hard = reviewCard(c, true, now, { elapsedMs: 6000 });
    const good = reviewCard(c, true, now, FLUENT);
    expect(hard.scheduledDays!).toBeLessThan(good.scheduledDays!);
    expect(hard.stability!).toBeLessThan(good.stability!);
  });

  it('review intervals grow, come due at 4am, and never pass the maximum', () => {
    const c = journey(12);
    expect(c.scheduledDays!).toBeGreaterThan(30);
    expect(c.scheduledDays!).toBeLessThanOrEqual(MAX_INTERVAL_DAYS);
    expect(new Date(c.dueAt).getHours()).toBe(4);
    expect(c.box).toBe(MAX_BOX);
  });

  it('fuzz is deterministic: the same answer on the same card schedules the same day', () => {
    const c = reviewState(20);
    const now = at(27, 9);
    expect(reviewCard(c, true, now, FLUENT)).toEqual(reviewCard(c, true, now, FLUENT));
    // ...and it is seeded by the card, so another card's interval can differ.
    const seen = new Set<number>();
    for (let i = 0; i < 20; i++) seen.add(reviewCard({ ...c, firstSeenAt: T0 - i * DAY }, true, now, FLUENT).scheduledDays!);
    expect(seen.size).toBeGreaterThan(1);
  });

  it('does not mutate the input card', () => {
    const c = reviewState(3);
    const snapshot = JSON.stringify(c);
    reviewCard(c, true, at(10, 9));
    reviewCard(c, false, at(10, 9));
    expect(JSON.stringify(c)).toBe(snapshot);
  });
});

describe('reviewCard: the grade table', () => {
  const c = reviewState(7);
  const now = at(14, 9);
  const good = reviewCard(c, true, now, FLUENT);
  const hard = reviewCard(c, true, now, { elapsedMs: 6000 });

  it('FLUENT_MS exactly is slow (Hard); just under is Good', () => {
    expect(reviewCard(c, true, now, { elapsedMs: FLUENT_MS }).scheduledDays).toBe(hard.scheduledDays);
    expect(reviewCard(c, true, now, { elapsedMs: FLUENT_MS - 1 }).scheduledDays).toBe(good.scheduledDays);
  });

  it('an unmeasured answer grades Good; an answer shown first grades Hard', () => {
    expect(reviewCard(c, true, now).scheduledDays).toBe(good.scheduledDays);
    expect(reviewCard(c, true, now, { answerShown: true, elapsedMs: 500 }).scheduledDays).toBe(hard.scheduledDays);
  });

  it('an answer over the idle cap grades Hard but its time stays out of paceMs', () => {
    const idle = reviewCard({ ...c, paceMs: 1200 }, true, now, { elapsedMs: IDLE_ANSWER_MS + 1000 });
    expect(idle.scheduledDays).toBe(hard.scheduledDays);
    expect(idle.paceMs).toBe(1200);
  });

  it('the channel no longer caps the interval: screen-only and voice schedule alike', () => {
    const screen = reviewCard(c, true, now, { ...FLUENT, channel: SCREEN_CHANNEL });
    const voice = reviewCard(c, true, now, { ...FLUENT, channel: VOICE_CHANNEL });
    expect(screen.scheduledDays).toBe(voice.scheduledDays);
    expect(journey(12, { elapsedMs: 500, channel: SCREEN_CHANNEL }).box).toBe(MAX_BOX);
  });
});

describe('reviewCard: pace and channels are still recorded', () => {
  it('paceMs starts at the first measured answer and eases toward later ones', () => {
    const first = reviewCard(undefined, true, T0, { elapsedMs: 1000 });
    expect(first.paceMs).toBe(1000);
    const second = reviewCard(first, true, T0 + DAY, { elapsedMs: 2000 });
    expect(second.paceMs).toBeCloseTo(1000 + PACE_ALPHA * 1000, 6);
  });

  it('a miss leaves paceMs alone -- a timeout measures staring, not recall', () => {
    const fast = reviewCard(undefined, true, T0, { elapsedMs: 800 });
    expect(reviewCard(fast, false, T0 + DAY, { elapsedMs: 60_000 }).paceMs).toBe(800);
  });

  it('channelBit is one stable bit per half, so the mask is one small number', () => {
    expect(channelBit(SCREEN_CHANNEL)).toBe(0);
    expect(channelBit(BLIND_TAP_CHANNEL)).toBe(1);
    expect(channelBit({ eyesFree: false, handsFree: true })).toBe(2);
    expect(channelBit(VOICE_CHANNEL)).toBe(3);
  });

  it('the mask accumulates every channel passed, and a miss adds none', () => {
    const tapped = reviewCard(undefined, true, T0, { channel: SCREEN_CHANNEL });
    expect(tapped.channels).toBe(0);
    const spoken = reviewCard(tapped, true, T0 + DAY, { channel: VOICE_CHANNEL });
    expect(spoken.channels).toBe(channelBit(VOICE_CHANNEL));
    const thenBlind = reviewCard(spoken, true, T0 + 2 * DAY, { channel: BLIND_TAP_CHANNEL });
    expect(thenBlind.channels).toBe(channelBit(VOICE_CHANNEL) | channelBit(BLIND_TAP_CHANNEL));
    expect(reviewCard(tapped, false, T0 + DAY, { channel: VOICE_CHANNEL }).channels).toBe(0);
  });
});

describe('box is derived from the scheduled interval', () => {
  it('0 while (re)learning, then 1 <= 1d, 2 <= 3d, 3 <= 7d, 4 <= 14d, 5 beyond', () => {
    expect(boxFor('learning', 0)).toBe(0);
    expect(boxFor('relearning', 0)).toBe(0);
    expect([1, 2, 3, 4, 7, 8, 14, 15, 30, 31, 400].map((d) => boxFor('review', d))).toEqual([
      1, 2, 2, 3, 3, 4, 4, 5, 5, 5, 5,
    ]);
  });
});

describe('migration of Leitner cards (spec §2)', () => {
  const leitner = (box: number, lapses = 0): SrCard =>
    ({ box, dueAt: T0 + DAY, lastSeenAt: T0, lapses, reviews: 6, paceMs: 1800, channels: 3, learningStep: 1 }) as SrCard;

  it('box 0 becomes learning at step 0 (relearning if it has lapsed), due unchanged', () => {
    expect(migrateSrCard(leitner(0))).toEqual({
      box: 0, dueAt: T0 + DAY, lastSeenAt: T0, lapses: 0, reviews: 6, paceMs: 1800, channels: 3,
      state: 'learning', step: 0, scheduledDays: 0, firstSeenAt: T0,
    });
    expect(migrateSrCard(leitner(0, 2)).state).toBe('relearning');
  });

  it('box >= 1 becomes review with stability = the old interval and difficulty 5 + lapses', () => {
    const c = migrateSrCard(leitner(3, 2));
    expect(c).toEqual({
      box: 3, dueAt: T0 + DAY, lastSeenAt: T0, lapses: 2, reviews: 6, paceMs: 1800, channels: 3,
      state: 'review', stability: 7, difficulty: 7, step: 0, scheduledDays: 7, firstSeenAt: T0,
    });
    expect(migrateSrCard(leitner(5, 9)).difficulty).toBe(10);
    expect([1, 2, 3, 4, 5].map((b) => migrateSrCard(leitner(b)).box)).toEqual([1, 2, 3, 4, 5]);
  });

  it('is idempotent, and a deck needing nothing comes back as the same object', () => {
    const deck = { a: leitner(0), b: leitner(4, 1) };
    const once = migrateSrDeck(deck);
    expect(once).not.toBe(deck);
    expect(migrateSrDeck(once)).toBe(once);
    expect(JSON.stringify(migrateSrDeck(JSON.parse(JSON.stringify(once)) as typeof once))).toBe(JSON.stringify(once));
  });

  it('reviewCard migrates a Leitner card it is handed', () => {
    const c = reviewCard(leitner(3), true, at(8, 9), FLUENT);
    expect(c.state).toBe('review');
    expect(c.scheduledDays!).toBeGreaterThanOrEqual(1);
  });
});

describe('leeches (spec §4)', () => {
  /** Lapse a card `n` times, relearning it between lapses. */
  function lapse(n: number): { prev: SrCard; next: SrCard }[] {
    let c = reviewState(7);
    let now = at(14, 9);
    const out: { prev: SrCard; next: SrCard }[] = [];
    for (let i = 0; i < n; i++) {
      const next = reviewCard(c, false, now);
      out.push({ prev: c, next });
      c = reviewCard(next, true, now + 10 * MIN, FLUENT);
      now = c.dueAt + 5 * 60 * MIN;
    }
    return out;
  }

  it('flags a leech at 8 lapses and warns then and every 4 lapses after', () => {
    const steps = lapse(17);
    const warned = steps.map(({ prev, next }) => leechWarning(prev, next));
    const at8 = steps[LEECH_LAPSES - 1]!.next;
    expect(at8.lapses).toBe(8);
    expect(at8.leech).toBe(true);
    expect(steps[6]!.next.leech).toBeUndefined();
    expect(warned.map((w, i) => (w ? i + 1 : 0)).filter(Boolean)).toEqual([8, 12, 16]);
  });

  it('a correct answer never warns, and the flag stays', () => {
    const [last] = lapse(8).slice(-1);
    const relearned = reviewCard(last!.next, true, at(30, 9), FLUENT);
    expect(leechWarning(last!.next, relearned)).toBe(false);
    expect(relearned.leech).toBe(true);
  });
});

describe('isDue / isGapReview', () => {
  it('a new (undefined) item is always due but is never a gap review', () => {
    expect(isDue(undefined, T0)).toBe(true);
    expect(isGapReview(undefined, T0)).toBe(false);
  });

  it('isDue flips exactly at dueAt', () => {
    const c = reviewState(1);
    expect(isDue(c, c.dueAt - 1)).toBe(false);
    expect(isDue(c, c.dueAt)).toBe(true);
  });

  it('a gap review is a due review-state card at least a day after it was last seen', () => {
    const c = reviewState(3);
    expect(isGapReview(c, c.dueAt)).toBe(true);
    expect(isGapReview(c, c.dueAt - 1)).toBe(false);
    // Learning cards are not retention tests, however long ago they were seen.
    expect(isGapReview({ ...c, state: 'learning', box: 0 }, c.dueAt)).toBe(false);
    // Due, but seen earlier the same day: not a gap.
    expect(isGapReview({ ...c, dueAt: T0, lastSeenAt: T0 - 60 * MIN }, T0)).toBe(false);
  });
});

describe('srWeight ordering', () => {
  it('an unseen item weighs SR_NEW_WEIGHT; a not-due one the floor', () => {
    expect(srWeight(undefined, T0)).toBe(SR_NEW_WEIGHT);
    expect(srWeight(reviewState(3), T0)).toBe(SR_NOT_DUE_FLOOR);
  });

  it('a just-missed card on its 10m relearning step outweighs the floor (spec §3 learn-ahead)', () => {
    const lapsed = reviewCard(reviewState(3), false, T0);
    expect(lapsed.state).toBe('relearning');
    expect(srWeight(lapsed, T0)).toBe(1);
    expect(srWeight(lapsed, T0 - 30 * 60_000)).toBe(SR_NOT_DUE_FLOOR);
  });

  it('a due item weighs 1 + overdueDays + (MAX_BOX - box), overdue-ness capped', () => {
    const learning = reviewCard(undefined, false, T0);
    expect(srWeight(learning, learning.dueAt)).toBe(1 + MAX_BOX);
    expect(srWeight(learning, learning.dueAt + 3 * DAY)).toBe(1 + 3 + MAX_BOX);
    expect(srWeight(learning, learning.dueAt + 999 * DAY)).toBe(1 + OVERDUE_CAP_DAYS + MAX_BOX);
    const mastered = reviewState(60);
    expect(srWeight(mastered, mastered.dueAt)).toBe(1);
  });

  it('the weight ordering holds: new >= due-learning > due-mastered > not-due', () => {
    const learning = reviewCard(undefined, false, T0);
    const mastered = reviewState(60);
    const now = T0;
    expect(srWeight(undefined, now)).toBeGreaterThanOrEqual(srWeight(learning, learning.dueAt));
    expect(srWeight(learning, learning.dueAt)).toBeGreaterThan(srWeight(mastered, mastered.dueAt));
    expect(srWeight(mastered, mastered.dueAt)).toBeGreaterThan(srWeight(reviewState(3), T0));
  });
});
