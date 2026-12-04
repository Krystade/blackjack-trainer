import { describe, expect, it } from 'vitest';
import { tripIndexes, tripRamp, tripRulesLine, money } from './tripCard';

const rules = { decks: 6, s17: false, das: true, ls: true, rsa: false, bj65: false } as const;

describe('trip card', () => {
  it('reads the rules in one line', () => {
    expect(tripRulesLine(rules)).toBe('6 decks · H17 · DAS · late surrender · 3:2');
  });
  it('reads the ramp low to high, open at both ends', () => {
    const r = tripRamp([{ minTc: 5, units: 8 }, { minTc: -99, units: 1 }, { minTc: 2, units: 2 }]);
    expect(r).toEqual([{ tc: 'TC ≤+1', units: 1 }, { tc: 'TC +2', units: 2 }, { tc: 'TC +5+', units: 8 }]);
  });
  it('lists the top indexes in published form, insurance first', () => {
    const xs = tripIndexes(rules);
    expect(xs.length).toBe(8);
    expect(xs[0]).toBe('Insurance take at +3');
    expect(xs).toContain('16 v 10 stand at 0');
    expect(xs.join()).not.toMatch(/below|TC ≥/);
  });
  it('shows money only when set', () => {
    expect(money(2500)).toBe('$2,500');
    expect(money(0)).toBeNull();
    expect(money(undefined)).toBeNull();
  });
});
