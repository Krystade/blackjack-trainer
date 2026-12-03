import { describe, it, expect } from 'vitest';
import { lostStreakKey, timeLabel } from './reminder';

const met = (...keys: string[]) => Object.fromEntries(keys.map((k) => [k, { answers: 50, activeMs: 600_000, met: true }])) as never;

describe('reminder', () => {
  it('labels the time', () => {
    expect(timeLabel('21:00')).toBe('9:00 PM');
    expect(timeLabel('00:05')).toBe('12:05 AM');
    expect(timeLabel('12:30')).toBe('12:30 PM');
  });
  it('a broken streak of 2+ days is offered once, keyed by its last day', () => {
    expect(lostStreakKey(met('2026-11-25', '2026-11-26', '2026-11-27'), '2026-11-30')).toBe('2026-11-27');
  });
  it('no offer while the streak lives, or for a lone day', () => {
    expect(lostStreakKey(met('2026-11-28', '2026-11-29'), '2026-11-30')).toBeNull();
    expect(lostStreakKey(met('2026-11-27'), '2026-11-30')).toBeNull();
    expect(lostStreakKey({}, '2026-11-30')).toBeNull();
  });
  it('still offered on the first day of a new streak', () => {
    expect(lostStreakKey(met('2026-11-25', '2026-11-26', '2026-11-30'), '2026-11-30')).toBe('2026-11-26');
  });
});
