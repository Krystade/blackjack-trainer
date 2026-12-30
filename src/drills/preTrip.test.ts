import { describe, it, expect } from 'vitest';
import { getActiveProfile, strategyRulesFor } from '../store/profiles';
import { BASIC_HANDS, buildCheck, isRight, missDetail, overallPassed, sectionPassed, verdictLine, SECTION_ORDER } from './preTrip';
import type { Card, Rank } from '../engine/cards';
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
    expect(verdictLine({ sections, passed: false })).toBe('Not ready: 2 deviations missed');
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

describe('missDetail (Jack 2026-12-20: what was wrong, not only the right answer)', () => {
  const c = (rank: Rank, suit: Card['suit'] = 's'): Card => ({ rank, suit });
  it('a play miss keeps the hand, the count and both answers', () => {
    const d = missDetail({ kind: 'play', cards: [c('10'), c('6', 'h')], up: '10', tc: 1, correct: 'stand', legal: ['hit', 'stand'], label: 'x' }, 'hit');
    expect(d).toEqual({ prompt: '10,6 v 10', cards: [c('10'), c('6', 'h')], up: '10', tag: 'at +1', you: 'hit', right: 'stand' });
  });
  it('a basic-strategy miss has no count tag', () => {
    expect(missDetail({ kind: 'play', cards: [c('A'), c('7')], up: '9', correct: 'hit', legal: ['hit', 'stand'], label: 'x' }, 'stand').tag).toBeUndefined();
  });
  it('insurance, the count and the true count read as words and signed numbers', () => {
    expect(missDetail({ kind: 'insurance', up: 'A', tc: 3, take: true, label: 'x' }, false)).toMatchObject({ prompt: 'Insurance', tag: 'at +3', you: 'decline', right: 'take' });
    expect(missDetail({ kind: 'count', cards: [], correct: 2, label: 'x' }, 0)).toMatchObject({ prompt: 'End of the deck', you: '0', right: '+2' });
    expect(missDetail({ kind: 'tc', rc: 7, decks: 2.5, correct: 3, label: 'x' }, 2)).toMatchObject({ prompt: 'RC +7 ÷ 2.5 decks', you: '+2', right: '+3' });
  });
  it('a bet miss shows the true count and how it was worked', () => {
    expect(missDetail({ kind: 'bet', rc: 7, decks: 2.5, tc: 3, options: [], correct: 4, label: 'x' }, 2)).toMatchObject({ prompt: 'TC +3', tag: 'RC +7 ÷ 2.5', you: '2u', right: '4u' });
  });
});
