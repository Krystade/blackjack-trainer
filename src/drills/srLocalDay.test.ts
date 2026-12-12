import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { dueAfterDays, isDue, isGapReview, reviewCard, srWeight, SR_NOT_DUE_FLOOR, type SrCard } from './spacedRepetition';
import { formatReviewPlain } from './srStatus';

/**
 * B17: a learned card comes due at the start of a LOCAL day (4am turnover),
 * not N*24h to the minute after it was answered, so the morning commute sees
 * what the evening drive promoted.
 */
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

/** Local wall-clock time in Los Angeles. */
const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

describe('spaced repetition due by local day (B17)', () => {
  it('a cell promoted to box 2 on the Monday drive home is due on the Thursday morning commute', () => {
    const mon = at(2026, 10, 26, 17, 45);
    const box1: SrCard = { box: 1, dueAt: mon - 1, lastSeenAt: mon - 86_400_000, lapses: 0, reviews: 3 };
    const c = reviewCard(box1, true, mon);
    expect(c.box).toBe(2);
    expect(c.dueAt).toBe(at(2026, 10, 29, 4));
    const thuCommute = at(2026, 10, 29, 7, 30);
    expect(isDue(c, thuCommute)).toBe(true);
    expect(isGapReview(c, thuCommute)).toBe(true);
    expect(srWeight(c, thuCommute)).toBeGreaterThan(SR_NOT_DUE_FLOOR);
    // ...and still not on Wednesday evening.
    expect(isDue(c, at(2026, 10, 28, 20))).toBe(false);
  });

  it('a miss is due again on the 1m learning step, not tomorrow', () => {
    const t = at(2026, 10, 26, 17, 45);
    expect(reviewCard(undefined, false, t).dueAt).toBe(t + 60_000);
  });

  it('R7: an answer between midnight and 4am is never due minutes later, or a day early', () => {
    const late = at(2026, 10, 27, 3, 59);
    // One day: the next morning, not one minute on.
    expect(dueAfterDays(late, 1)).toBe(at(2026, 10, 28, 4));
    // Three days on, not two.
    expect(dueAfterDays(late, 3)).toBe(at(2026, 10, 30, 4));
    for (const h of [0, 1, 2, 3]) {
      for (const days of [1, 3, 7, 14, 30]) {
        const t = at(2026, 10, 27, h, 30);
        expect(dueAfterDays(t, days) - t, `${h}:30 ${days}d`).toBeGreaterThanOrEqual(days * 86_400_000 - 3_600_000);
      }
    }
    expect(dueAfterDays(at(2026, 10, 27, 5), 1)).toBe(at(2026, 10, 28, 4));
    // Said plainly: a card learned at 3:30am and graduated at 3:40 is back "tomorrow".
    const t = at(2026, 10, 27, 3, 30);
    const c = reviewCard(reviewCard(undefined, true, t), true, t + 600_000);
    expect(c.dueAt).toBe(at(2026, 10, 28, 4));
    expect(formatReviewPlain(c, t + 600_000)).toBe("You'll see this again tomorrow");
  });

  it('the end of daylight saving (1 Nov 2026) does not move the due hour', () => {
    expect(dueAfterDays(at(2026, 10, 29, 18), 7)).toBe(at(2026, 11, 5, 4));
    expect(new Date(dueAfterDays(at(2026, 10, 29, 18), 7)).getHours()).toBe(4);
  });

  it('says "tomorrow" for a card learned on the evening drive, then "in N days"', () => {
    const t = at(2026, 10, 26, 17, 45);
    const c = reviewCard(reviewCard(undefined, true, t), true, t + 600_000);
    expect(c.box).toBe(1);
    expect(formatReviewPlain(c, t + 600_000)).toBe("You'll see this again tomorrow");
    const next = at(2026, 10, 27, 8);
    const c2 = reviewCard(c, true, next);
    expect(c2.scheduledDays!).toBeGreaterThan(1);
    expect(formatReviewPlain(c2, next)).toBe(`You'll see this again in ${c2.scheduledDays} days`);
  });
});
