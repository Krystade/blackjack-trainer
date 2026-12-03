import { describe, it, expect } from 'vitest';
// @ts-expect-error plain JS worker
import { due, localNow } from '../worker/reminder.js';

const sub = { endpoint: 'https://web.push.apple.com/x' };
const at9pmLA = new Date('2026-12-02T05:10:00Z'); // 21:10 on Dec 1 in Los Angeles
const base = { enabled: true, sub, tz: 'America/Los_Angeles', at: '21:00' };

describe('reminder worker', () => {
  it('reads local day and time', () => {
    expect(localNow('America/Los_Angeles', at9pmLA)).toEqual({ day: '2026-12-01', time: '21:10' });
  });
  it('due after the time, once a day, not when met', () => {
    expect(due(base, at9pmLA)).toBe('2026-12-01');
    expect(due({ ...base, at: '21:30' }, at9pmLA)).toBe(false);
    expect(due({ ...base, sent: '2026-12-01' }, at9pmLA)).toBe(false);
    expect(due({ ...base, day: '2026-12-01', met: true }, at9pmLA)).toBe(false);
    expect(due({ ...base, day: '2026-11-30', met: true }, at9pmLA)).toBe('2026-12-01');
    expect(due({ ...base, enabled: false }, at9pmLA)).toBe(false);
  });
});
