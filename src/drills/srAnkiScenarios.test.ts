import { describe, it, expect, afterAll } from 'vitest';
import { dueAfterDays, isDue, restoreSrCard, reviewCard, type SrCard, type SrDeck } from './spacedRepetition';

/**
 * Spec 2026-12-12 (Anki FSRS), "Required behaviours" a-f: the owner's
 * scenarios, run against the real scheduler on a Los Angeles clock.
 */
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
// Set at import, not in beforeAll: module-level clock constants below are
// built with the local Date constructor and must see the LA zone (CI runs UTC).
const saved: string | undefined = env.TZ;
env.TZ = 'America/Los_Angeles';
afterAll(() => {
  if (saved === undefined) delete env.TZ;
  else env.TZ = saved;
});

/** Local wall-clock time in Los Angeles. */
const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const MIN = 60_000;
const FLUENT = { elapsedMs: 1500 };

const MON_EVENING = at(2026, 12, 14, 18, 0);
const TUE_4AM = at(2026, 12, 15, 4);

/** A new card answered right twice today, 10 minutes apart: graduated. */
function graduatedMonday(): SrCard {
  const first = reviewCard(undefined, true, MON_EVENING, FLUENT);
  return reviewCard(first, true, MON_EVENING + 10 * MIN, FLUENT);
}

describe('Anki FSRS scenarios (spec 2026-12-12)', () => {
  it('a. right once today and not seen again: the 10m step carries over and it is due next session day', () => {
    const once = reviewCard(undefined, true, MON_EVENING, FLUENT);
    expect(once.state).toBe('learning');
    expect(once.step).toBe(1);
    expect(once.dueAt).toBe(MON_EVENING + 10 * MIN);
    expect(isDue(once, at(2026, 12, 15, 7, 30))).toBe(true);
  });

  it('a. right again after the 10m step: graduates, due tomorrow at 4am', () => {
    const c = graduatedMonday();
    expect(c.state).toBe('review');
    expect(c.scheduledDays).toBe(1);
    expect(c.dueAt).toBe(TUE_4AM);
  });

  it('b. wrong then right: still learning on the 10m step; one more right: tomorrow', () => {
    const wrong = reviewCard(undefined, false, MON_EVENING, FLUENT);
    expect(wrong.state).toBe('learning');
    expect(wrong.dueAt).toBe(MON_EVENING + 1 * MIN);
    const right = reviewCard(wrong, true, MON_EVENING + 2 * MIN, FLUENT);
    expect(right.state).toBe('learning');
    expect(right.dueAt).toBe(MON_EVENING + 12 * MIN);
    const again = reviewCard(right, true, MON_EVENING + 13 * MIN, FLUENT);
    expect(again.state).toBe('review');
    expect(again.dueAt).toBe(TUE_4AM);
    expect(again.lapses).toBe(0);
  });

  it('c. graduated today, right tomorrow: due in a few days', () => {
    const tue = at(2026, 12, 15, 8);
    const c = reviewCard(graduatedMonday(), true, tue, FLUENT);
    expect(c.state).toBe('review');
    expect(c.scheduledDays).toBeGreaterThan(1);
    expect(c.dueAt).toBeGreaterThanOrEqual(dueAfterDays(tue, 2));
  });

  it('d. right twice today: due tomorrow, and more right answers today do not push it later', () => {
    let c = graduatedMonday();
    expect(c.dueAt).toBe(TUE_4AM);
    for (const mins of [30, 60, 240]) {
      c = reviewCard(c, true, MON_EVENING + mins * MIN, FLUENT);
      expect(c.dueAt, `+${mins}m`).toBe(TUE_4AM);
    }
    // A slow (Hard) same-day answer cannot push it later either.
    expect(reviewCard(c, true, MON_EVENING + 300 * MIN, { elapsedMs: 6000 }).dueAt).toBe(TUE_4AM);
  });

  it('e. early, on time and late reviews of a card due in y days', () => {
    const tue = at(2026, 12, 15, 8);
    const card = reviewCard(graduatedMonday(), true, tue, FLUENT);
    const y = card.scheduledDays!;
    expect(y).toBeGreaterThan(1);
    const day = (n: number) => new Date(2026, 11, 15 + n, 8).getTime();

    const onTime = reviewCard(card, true, day(y), FLUENT);
    const early = reviewCard(card, true, day(y - 1), FLUENT);
    const late = reviewCard(card, true, day(y + 2), FLUENT);

    // Early: never shorter than the interval it had; memory grows from the real gap.
    expect(early.scheduledDays!).toBeGreaterThanOrEqual(y);
    expect(early.stability!).toBeGreaterThan(card.stability!);
    expect(early.stability!).toBeLessThan(onTime.stability!);
    // Late: a longer gap remembered earns a longer interval than on time.
    expect(late.stability!).toBeGreaterThan(onTime.stability!);
    expect(late.scheduledDays!).toBeGreaterThan(onTime.scheduledDays!);
  });

  it('e. an early review of a difficult card still keeps at least its planned interval', () => {
    const seen = at(2026, 12, 1, 8);
    const y = 7;
    const card: SrCard = {
      box: 3, dueAt: dueAfterDays(seen, y), lastSeenAt: seen, lapses: 5, reviews: 20,
      state: 'review', stability: 2, difficulty: 10, step: 0, scheduledDays: y, firstSeenAt: seen - 60 * 86_400_000,
    };
    const early = reviewCard(card, true, at(2026, 12, 1 + y - 1, 8), FLUENT);
    expect(early.scheduledDays!).toBeGreaterThanOrEqual(y);
    expect(early.stability!).toBeGreaterThan(card.stability!);
  });

  it('f. undo restores the card byte-identical', () => {
    const before = reviewCard(graduatedMonday(), true, at(2026, 12, 15, 8), FLUENT);
    const deck: SrDeck = { 'hard-16-v10': before, other: graduatedMonday() };
    const snapshot = JSON.stringify(deck);
    for (const [correct, ctx] of [
      [true, FLUENT],
      [true, { elapsedMs: 9000 }],
      [false, FLUENT],
    ] as const) {
      const prev = deck['hard-16-v10'];
      const answered = { ...deck, 'hard-16-v10': reviewCard(prev, correct, at(2026, 12, 22, 8), ctx) };
      expect(JSON.stringify(answered)).not.toBe(snapshot);
      expect(JSON.stringify(restoreSrCard(answered, 'hard-16-v10', prev))).toBe(snapshot);
    }
    // A never-seen card leaves the deck again.
    const fresh = { ...deck, newcard: reviewCard(undefined, true, MON_EVENING, FLUENT) };
    expect(JSON.stringify(restoreSrCard(fresh, 'newcard', undefined))).toBe(snapshot);
    expect(JSON.stringify(deck)).toBe(snapshot);
  });
});
