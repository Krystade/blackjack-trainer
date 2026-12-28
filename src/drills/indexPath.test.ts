import { describe, expect, it } from 'vitest';
import { groupByIndex } from './indexPath';
import { askedIndexSet } from './deviationQuiz';
import { DEFAULT_RULES } from '../engine/ruleset';
import { publishedIndex } from './indexDisplay';

const devs = askedIndexSet(DEFAULT_RULES);

describe('indices by count', () => {
  it('groups by published index, highest first, every index once', () => {
    const groups = groupByIndex(devs);
    const values = groups.map((g) => g.value);
    expect(values).toEqual([...values].sort((a, b) => b - a));
    expect(groups.flatMap((g) => g.ids).sort()).toEqual(devs.map((d) => d.id).sort());
    for (const g of groups) for (const id of g.ids) expect(publishedIndex(devs.find((d) => d.id === id)!)).toBe(g.value);
  });
});
