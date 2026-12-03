import { describe, it, expect } from 'vitest';
import { getActiveProfile, strategyRulesFor } from '../store/profiles';
import { BASIC_HANDS, buildCheck, isRight, overallPassed, sectionPassed, verdictLine, SECTION_ORDER } from './preTrip';
import { askedIndexSet } from './deviationQuiz';

const profile = getActiveProfile();
const rules = strategyRulesFor(profile);
const cp = { ...profile, decks: profile.rules.decks };

describe('pre-trip check', () => {
  it('builds every section from one seed, the same each time', () => {
    const a = buildCheck(rules, cp, 7);
    expect(a.basic).toHaveLength(BASIC_HANDS);
    expect(a.count[0]!.kind).toBe('count');
    expect((a.count[0] as { cards: unknown[] }).cards).toHaveLength(52);
    expect(a.tc).toHaveLength(10);
    expect(a.index).toHaveLength(askedIndexSet(rules).length);
    expect(a.bet).toHaveLength(10);
    expect(JSON.stringify(buildCheck(rules, cp, 7))).toBe(JSON.stringify(a));
  });
  it('the right answer grades right', () => {
    const c = buildCheck(rules, cp, 3);
    for (const id of SECTION_ORDER) for (const q of c[id]) {
      const ans = q.kind === 'play' ? q.correct : q.kind === 'insurance' ? q.take : q.correct;
      expect(isRight(q, ans, cp)).toBe(true);
    }
  });
  it('pass marks are the ladder\'s', () => {
    expect(sectionPassed('basic', 40, 36)).toBe(true);
    expect(sectionPassed('basic', 40, 35)).toBe(false);
    expect(sectionPassed('count', 1, 0)).toBe(false);
    expect(sectionPassed('tc', 10, 8)).toBe(true);
    expect(sectionPassed('bet', 10, 7)).toBe(false);
    expect(sectionPassed('index', 18, 16)).toBe(false);
    expect(sectionPassed('index', 18, 17)).toBe(true);
  });
  it('every section must pass; the verdict names what to drill', () => {
    const ok = { n: 10, right: 10, passed: true, misses: [] };
    const sections = { basic: ok, count: ok, tc: ok, bet: ok, index: { n: 18, right: 16, passed: false, misses: ['a', 'b'] } };
    expect(overallPassed(sections)).toBe(false);
    expect(verdictLine({ sections, passed: false })).toBe('Not ready: 2 indexes missed');
    expect(overallPassed({ ...sections, index: ok })).toBe(true);
  });
});

describe('pre-trip buttons', () => {
  it('the right play is always among the buttons offered', () => {
    for (const seed of [1, 2, 3]) {
      const c = buildCheck(rules, cp, seed);
      for (const q of [...c.basic, ...c.index]) if (q.kind === 'play') expect(q.legal).toContain(q.correct);
    }
  });
});
