import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { mulberry32 } from '../engine/cards';
import { DEFAULT_RULES } from '../engine/ruleset';
import type { StrategyRules } from '../engine/ruleset';
import { askedIndexSet } from './deviationQuiz';
import { publishedIndex } from './indexDisplay';
import {
  afterQueueAnswer, dealerOrder, dueToday, INDEX_CHOICES, indexReason, isKnown, learnChart, lessonPattern, lessonsFor,
  makeWalk, nextLesson, onlyWithoutSurrender, railCounts, upOf,
} from './learnDeviations';
import { daysAfter, finishStep, LEARN_KEY, learnDay, loadLearn, parseLearn, recordRecall } from '../store/learnStore';
import { _setStorage } from '../store/persist';
import { indexTestItemFor } from './indexTest';

const H17: StrategyRules = DEFAULT_RULES;
const S17: StrategyRules = { ...DEFAULT_RULES, s17: true };
const ALL: StrategyRules = { ...DEFAULT_RULES, ls: true, surrenderIndices: true, bjaExtras: true };
const DAY = 86_400_000;
const store = new Map<string, string>();
const NOW = new Date(2026, 11, 28, 12).getTime();

beforeEach(() => {
  store.clear();
  _setStorage({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) });
});
afterAll(() => _setStorage(null));

describe('lessons', () => {
  it.each([['H17', H17], ['S17', S17], ['everything on', ALL], ['1 deck', { ...H17, decks: 1 }]] as const)('%s: every asked index is in exactly one lesson', (_n, rules) => {
    const ids = lessonsFor(rules).flatMap((l) => l.devs.map((d) => d.id));
    expect([...ids].sort()).toEqual(askedIndexSet(rules).map((d) => d.id).sort());
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('starts with the owner’s five; 11 v A is a lesson only under S17', () => {
    expect(lessonsFor(H17)[0]!.devs.map((d) => d.id)).toEqual(['ins', '16v10', '15v10', '12v3', '12v2']);
    const doubles = (r: StrategyRules) => lessonsFor(r).find((l) => l.id === 'doubles')!.devs.map((d) => d.id);
    expect(doubles(H17)).not.toContain('11vA');
    expect(doubles(S17)).toContain('11vA');
  });
  it('skipping 10s leaves no split', () => {
    expect(lessonsFor(ALL, true).flatMap((l) => l.devs).some((d) => d.kind === 'pair10')).toBe(false);
  });
  it('every index has a reason and is on the answer pad', () => {
    for (const r of [H17, S17, ALL]) for (const d of askedIndexSet(r)) {
      expect(indexReason(d)).not.toMatch(/undefined|NaN/);
      expect(INDEX_CHOICES).toContain(publishedIndex(d));
    }
  });
  it('the 12 pattern holds for 6 decks', () => expect(lessonPattern(lessonsFor(H17)[0]!)).toContain('add up to 5'));
  it('16 v 10 says when it applies at a table with surrender', () => {
    const d = askedIndexSet(H17).find((x) => x.id === '16v10')!;
    const item = indexTestItemFor(d, H17, () => 0.99);
    const two = { ...item, cards: item.cards!.length === 2 ? item.cards : [{ rank: '10' as const, suit: 's' as const }, { rank: '6' as const, suit: 'h' as const }] };
    expect(onlyWithoutSurrender(d, two, { ...H17, ls: true })).toBe(true);
    expect(onlyWithoutSurrender(d, two, { ...H17, ls: false })).toBe(false);
  });
});

describe('walk', () => {
  it('crosses the index once, on the rail, not always on the same tap', () => {
    const below = new Set<number>();
    for (const d of askedIndexSet(ALL)) for (let s = 0; s < 12; s += 1) {
      const w = makeWalk(d, ALL, mulberry32(s));
      const i = w.counts.indexOf(w.item.index);
      below.add(i);
      expect(i).toBe(w.counts.length - 2);
      const rail = railCounts(w.counts);
      expect(rail).toHaveLength(10);
      for (const c of w.counts) expect(rail).toContain(c);
    }
    expect(below.size).toBe(3);
  });
});

describe('queue and orders', () => {
  it('a miss returns after three others; a right answer leaves', () => {
    expect(afterQueueAnswer([1, 2, 3, 4, 5], false)).toEqual([2, 3, 4, 1, 5]);
    expect(afterQueueAnswer([1, 2], false)).toEqual([2, 1]);
    expect(afterQueueAnswer([1], false)).toEqual([1]);
    expect(afterQueueAnswer([1, 2], true)).toEqual([2]);
  });
  it('the dealer round keeps each dealer card together', () => {
    const ups = dealerOrder(askedIndexSet(ALL), mulberry32(3)).map(upOf);
    expect(ups.filter((u, i) => u !== ups[i - 1]).length).toBe(new Set(ups).size);
  });
  it('the chart holds every index', () => {
    expect(learnChart(askedIndexSet(ALL)).flatMap((l) => l.cells).filter(Boolean)).toHaveLength(askedIndexSet(ALL).length);
  });
});

describe('progress', () => {
  it('learned takes three different days, not three answers', () => {
    for (let i = 0; i < 5; i += 1) recordRecall('16v10', H17, true, false, NOW);
    expect(isKnown(loadLearn(), '16v10', H17)).toBe(false);
    recordRecall('16v10', H17, true, false, NOW + DAY);
    recordRecall('16v10', H17, true, false, NOW + 2 * DAY);
    expect(isKnown(loadLearn(), '16v10', H17)).toBe(true);
    recordRecall('16v10', H17, false, false, NOW + 3 * DAY);
    expect(isKnown(loadLearn(), '16v10', H17)).toBe(false);
  });
  it('a copied answer earns nothing; an undo puts the days back', () => {
    recordRecall('ins', H17, true, true, NOW);
    expect(loadLearn().days).toEqual({});
    recordRecall('ins', H17, true, false, NOW)();
    expect(Object.values(loadLearn().days)).toEqual([[]]);
  });
  it('H17 and S17 numbers are learned separately where they differ', () => {
    for (let i = 0; i < 3; i += 1) recordRecall('16v9', H17, true, false, NOW + i * DAY);
    expect(isKnown(loadLearn(), '16v9', H17)).toBe(true);
    expect(isKnown(loadLearn(), '16v9', S17)).toBe(false);
  });
  it('due: taught, not learned, not yet right today', () => {
    const ls = lessonsFor(H17);
    expect(dueToday(loadLearn(), ls, H17, NOW)).toEqual([]);
    finishStep('first', 3);
    recordRecall('ins', H17, true, false, NOW);
    expect(dueToday(loadLearn(), ls, H17, NOW).map((d) => d.id)).toEqual(['16v10', '15v10', '12v3', '12v2']);
    expect(dueToday(loadLearn(), ls, H17, NOW + DAY)).toHaveLength(5);
    expect(nextLesson(loadLearn(), ls)!.id).toBe('first');
    finishStep('first', 4);
    finishStep('first', 1);
    expect(nextLesson(loadLearn(), ls)!.id).toBe('doubles');
  });
  it('survives a corrupt blob', () => {
    for (const raw of ['{', '[]', 'null', '{"days":{"a":5},"steps":{"x":"2"},"skipTens":"yes"}']) expect(parseLearn(raw)).toEqual({ days: {}, steps: {}, skipTens: false });
    store.set(LEARN_KEY, '{');
    expect(loadLearn().skipTens).toBe(false);
    expect(daysAfter([], false, learnDay(NOW))).toEqual([]);
  });
});
