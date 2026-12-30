import { beforeEach, describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, evaluateAchievements } from '../habits/achievements';
import { contextFor, loadProgress } from '../habits/progressStore';
import { loadStats, _setStorage } from '../store/persist';
import { GUIDED_KEY, guidedCompletedCount } from './store';

/** Guided sessions were removed; what was earned with them is not. */
describe('guided leftovers', () => {
  let map: Map<string, string>;
  beforeEach(() => {
    map = new Map();
    _setStorage({ getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) } as unknown as Storage);
  });
  const shown = () => evaluateAchievements(contextFor(loadStats(), loadProgress())).map((s) => s.def.id).filter((id) => id.startsWith('guided'));

  it('never earned: the two achievements are not offered', () => {
    expect(ACHIEVEMENTS.filter((a) => a.retired).map((a) => a.id)).toEqual(['guided-1', 'guided-7']);
    expect(shown()).toEqual([]);
  });

  it('a stored count still earns what it reached, and only that', () => {
    map.set(GUIDED_KEY, JSON.stringify({ version: 1, active: null, history: [], completed: 3 }));
    expect(guidedCompletedCount()).toBe(3);
    expect(shown()).toEqual(['guided-1']);
  });
});
