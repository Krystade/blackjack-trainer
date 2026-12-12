import { describe, expect, it } from 'vitest';
import { matchOffsets, normaliseQuery } from './hubSearch';

describe('settings hub search: matching a label', () => {
  it('ignores case and extra space', () => {
    expect(normaliseQuery('  True   COUNT ')).toBe('true count');
    expect(matchOffsets('True count rounding', 'ROUND')).toEqual([11]);
    expect(matchOffsets('True count rounding', 'true  count')).toEqual([0]);
  });

  it('finds every occurrence, and nothing for an empty query', () => {
    expect(matchOffsets('Round and round', 'round')).toEqual([0, 10]);
    expect(matchOffsets('Volume', '   ')).toEqual([]);
    expect(matchOffsets('Volume', 'speech')).toEqual([]);
  });
});
