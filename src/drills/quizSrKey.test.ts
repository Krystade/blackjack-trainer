import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _setStorage, exportAll, importAll } from '../store/persist';
import { _setStorage as _setProfilesStorage, getActiveProfile } from '../store/profiles';
import { DEFAULT_RULES } from '../engine/ruleset';
import type { StrategyRules } from '../engine/ruleset';
import { EMPTY_STATS } from '../store/types';
import { generateAllCells } from './flashcards';
import type { Flashcard } from './flashcards';
import { correctPlay } from '../engine/strategy';
import { FULL_CTX } from './fallbackHand';
import { migrateQuizSrKeys, quizSrKey, quizSrView } from './quizSrKey';
import { QUIZ_SR_KEY, gradeFlashcardAnswer, gradeIndexTestAnswer, gradeQuizAnswer, loadQuizSr, loadQuizSrStore, undoSrAnswer } from './gradeAnswer';
import { drawQuizItem } from './deviationQuiz';
import { indexTestItemFor, indexTestSet } from './indexTest';
import { drawSpeedQuestion } from './speedDrill';
import { gradeSpeedAnswer } from './speedGrade';
import type { SrCard, SrDeck } from './spacedRepetition';
import { summarizeSrDeck } from './srStatus';
import { dueForReview } from '../ui/screens/ladderRules';
import { homeLadderContext } from '../ui/screens/ladderContext';
import { activeIndices } from '../ui/screens/readiness';

/** Spec 2026-12-12 §5 for the index cards: `<DeviationId>#<index under the rules>`. */
const NOW = 1_700_000_000_000;
const DAY = 86_400_000;
const H17: StrategyRules = { ...DEFAULT_RULES, s17: false };
const S17: StrategyRules = { ...DEFAULT_RULES, s17: true };

let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  const ls = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  _setStorage(ls);
  _setProfilesStorage(ls);
  vi.stubGlobal('window', { localStorage: ls });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const card = (over: Partial<SrCard> = {}): SrCard => ({
  box: 2, dueAt: NOW - 1, lastSeenAt: NOW - 3 * DAY, lapses: 0, reviews: 3,
  state: 'review', stability: 3, difficulty: 5, step: 0, scheduledDays: 3, firstSeenAt: NOW - 9 * DAY, ...over,
});

const stored = (): SrDeck => JSON.parse(store.get(QUIZ_SR_KEY) ?? '{}') as SrDeck;
const quizItem = (id: '16v9' | '16v10', rules: StrategyRules) => drawQuizItem(7, id, rules, 0, {}, NOW);
const indexItem = (id: string, rules: StrategyRules) => indexTestItemFor(indexTestSet(rules).find((d) => d.id === id)!, rules, () => 0.5);

describe('§5 index key derivation', () => {
  it('a key is the id plus its published index under the rules', () => {
    expect(quizSrKey('16v10', H17)).toBe('16v10#0');
    expect(quizSrKey('16v10', S17)).toBe('16v10#0');
    expect([quizSrKey('16v9', H17), quizSrKey('16v9', S17)]).toEqual(['16v9#4', '16v9#5']);
    expect([quizSrKey('10vA', H17), quizSrKey('10vA', S17)]).toEqual(['10vA#3', '10vA#4']);
    // `lte` entries key by the published (stand) index, not the stored hit threshold.
    expect([quizSrKey('12v6', H17), quizSrKey('12v6', S17)]).toEqual(['12v6#-3', '12v6#-1']);
    expect(quizSrKey('13v2', H17)).toBe('13v2#-1');
    expect([quizSrKey('sur15vA', H17), quizSrKey('sur15vA', S17)]).toEqual(['sur15vA#-1', 'sur15vA#1']);
    expect(quizSrKey('sur15v10', S17)).toBe(quizSrKey('sur15v10', H17));
    expect(quizSrKey('A8v6', H17)).toBe('A8v6#0');
  });

  it('11 v A: H17 never deviates (its play), S17 doubles at +1', () => {
    expect(quizSrKey('11vA', H17)).toBe('11vA#double');
    expect(quizSrKey('11vA', S17)).toBe('11vA#1');
  });

  it('insurance: single deck takes at +2, two decks and the shoe share +3', () => {
    expect(quizSrKey('ins', { ...H17, decks: 1 })).toBe('ins#2');
    expect(quizSrKey('ins', { ...H17, decks: 2 })).toBe('ins#3');
    expect(quizSrKey('ins', { ...S17, decks: 8 })).toBe('ins#3');
  });

  it('the surrender and extras switches do not change a key; an index the rules never carry throws', () => {
    const off: StrategyRules = { ...H17, surrenderIndices: false, bjaExtras: false };
    const on: StrategyRules = { ...H17, surrenderIndices: true, bjaExtras: true };
    expect([quizSrKey('sur16v9', off), quizSrKey('sur16v9', on)]).toEqual(['sur16v9#0', 'sur16v9#0']);
    expect([quizSrKey('16vA', off), quizSrKey('16vA', on)]).toEqual(['16vA#3', '16vA#3']);
    expect(() => quizSrKey('sur16v9', S17)).toThrow();
    expect(() => quizSrKey('16vA', S17)).toThrow();
    expect(() => quizSrKey('sur15v10', { ...H17, decks: 2 })).toThrow();
  });
});

describe('§5 profile switch', () => {
  it('H17 and S17 index 16 v 9 differently: two cards, each scheduled on its own', () => {
    gradeQuizAnswer(quizItem('16v9', H17), 'hit', H17, 900, loadQuizSr(H17), NOW);
    expect(Object.keys(stored())).toEqual(['16v9#4']);
    expect(loadQuizSr(H17)['16v9']!.reviews).toBe(1);
    expect(loadQuizSr(S17)['16v9']).toBeUndefined();

    gradeIndexTestAnswer(indexItem('16v9', S17), 5, S17, NOW + 1000);
    expect(Object.keys(stored()).sort()).toEqual(['16v9#4', '16v9#5']);
    expect(loadQuizSr(S17)['16v9']!.reviews).toBe(1);
    expect(loadQuizSr(H17)['16v9']!.lastSeenAt).toBe(NOW);
  });

  it('both index 16 v 10 at 0: the quiz, the Index test and a With-count flashcard share one card', () => {
    gradeQuizAnswer(quizItem('16v10', H17), 'stand', H17, 900, loadQuizSr(H17), NOW);
    gradeIndexTestAnswer(indexItem('16v10', S17), 0, S17, NOW + 60_000);
    const cell = generateAllCells().find((c) => c.id === 'hard-16-v-10')!;
    const atPlus2: Flashcard = { cards: cell.cards, up: cell.up, correct: correctPlay(cell.cards, cell.up, 0, FULL_CTX, H17).action, cellId: cell.id, tc: 2 };
    expect(gradeFlashcardAnswer(atPlus2, 'stand', H17, 900, {}, NOW + 120_000).srUndo.key).toBe('16v10#0');
    expect(Object.keys(stored())).toEqual(['16v10#0']);
    expect(loadQuizSr(H17)['16v10']).toEqual(loadQuizSr(S17)['16v10']);
    expect(loadQuizSr(S17)['16v10']!.reviews).toBe(3);
  });

  it('a Speed miss on an index lands on that index card', () => {
    let q = null;
    for (let seed = 1; seed < 500 && !q?.deviationId; seed++) q = drawSpeedQuestion('deviation', { ids: ['hard-12-v-3'], weights: null }, S17, seed);
    const g = gradeSpeedAnswer(q!, !q!.answer, 900, NOW, S17)!;
    expect(g.srUndo.key).toBe(quizSrKey(q!.deviationId!, S17));
    expect(Object.keys(stored())).toEqual([g.srUndo.key]);
  });

  it('undo puts back the card of the index that was answered', () => {
    store.set(QUIZ_SR_KEY, JSON.stringify({ '16v9#4': card(), '16v9#5': card({ box: 4 }) }));
    const before = store.get(QUIZ_SR_KEY);
    const r = gradeQuizAnswer(quizItem('16v9', S17), 'hit', S17, 900, loadQuizSr(S17), NOW);
    expect(r.srUndo!.key).toBe('16v9#5');
    expect(r.nextDeck['16v9']).not.toEqual(card({ box: 4 }));
    expect(quizSrView(undoSrAnswer(r.srUndo!), S17)['16v9']).toEqual(card({ box: 4 }));
    expect(store.get(QUIZ_SR_KEY)).toBe(before);
  });

  it('Stats shows the index id, never the suffix, and only the active rules\' cards', () => {
    store.set(QUIZ_SR_KEY, JSON.stringify({ '16v9#4': card({ lapses: 3 }), '16v9#5': card({ lapses: 9 }), '16v10#0': card({ lapses: 1 }) }));
    const s = summarizeSrDeck(loadQuizSr(H17), activeIndices(H17).length, NOW);
    expect(s.mostLapsed.map((e) => e.key)).toEqual(['16v9', '16v10']);
    expect(s.mostLapsed[0]!.lapses).toBe(3);
  });
});

describe('§5 migration of plain index keys', () => {
  it('moves each plain key to its index under the rules; idempotent; unknown ids left alone', () => {
    const plain = { '16v9': card(), '16v10': card({ box: 3 }), sur16v9: card({ box: 1 }), junk: card() };
    const once = migrateQuizSrKeys(plain, S17);
    // S17 carries no 16 v 9 surrender index, so that card waits, plain, for a profile that does.
    expect(once).toEqual({ '16v9#5': card(), '16v10#0': card({ box: 3 }), sur16v9: card({ box: 1 }), junk: card() });
    expect(migrateQuizSrKeys(once, S17)).toEqual(once);
    expect(migrateQuizSrKeys(once, H17)).toEqual({ '16v9#5': card(), '16v10#0': card({ box: 3 }), 'sur16v9#0': card({ box: 1 }), junk: card() });
  });

  it('when both the plain and the keyed card exist, the one seen more recently wins', () => {
    const older = card({ lastSeenAt: NOW - 5 * DAY, box: 1 });
    const newer = card({ lastSeenAt: NOW - DAY, box: 4 });
    expect(migrateQuizSrKeys({ '16v9': newer, '16v9#4': older }, H17)).toEqual({ '16v9#4': newer });
    expect(migrateQuizSrKeys({ '16v9': older, '16v9#4': newer }, H17)).toEqual({ '16v9#4': newer });
  });

  it('loads under the ACTIVE profile and the first write stores the migrated keys', () => {
    expect(getActiveProfile().rules.s17).toBe(false);
    store.set(QUIZ_SR_KEY, JSON.stringify({ '16v9': card(), '16v10': card() }));
    expect(Object.keys(loadQuizSrStore()).sort()).toEqual(['16v10#0', '16v9#4']);
    // An S17 reader sees the shared index only.
    expect(Object.keys(loadQuizSr(S17))).toEqual(['16v10']);
    gradeIndexTestAnswer(indexItem('15v10', H17), 4, H17, NOW);
    expect(Object.keys(stored()).sort()).toEqual(['15v10#4', '16v10#0', '16v9#4']);
  });

  it('a backup round-trips the keyed deck; an old backup with plain keys migrates on load', () => {
    store.set(QUIZ_SR_KEY, JSON.stringify({ '16v9#5': card(), '16v10#0': card({ box: 4 }) }));
    const backup = exportAll();
    store.set(QUIZ_SR_KEY, '{}');
    expect(importAll(backup).ok).toBe(true);
    expect(stored()).toEqual({ '16v9#5': card(), '16v10#0': card({ box: 4 }) });
    expect(loadQuizSr(S17)).toEqual({ '16v9': card(), '16v10': card({ box: 4 }) });

    const old = JSON.parse(backup) as Record<string, unknown>;
    old.quizSr = { '16v10': card({ box: 5 }) };
    expect(importAll(JSON.stringify(old)).ok).toBe(true);
    expect(loadQuizSr(H17)['16v10']).toEqual(card({ box: 5 }));
  });
});

describe('§6 Home reads the same keyed index cards', () => {
  it("Home's due indexes are the active rules' cards only, as the drills read them", () => {
    store.set(
      QUIZ_SR_KEY,
      JSON.stringify({
        '16v9#4': card(), // H17's 16 v 9, due
        '16v9#5': card({ dueAt: NOW + DAY }), // S17's, not due
        '16v10#0': card(), // shared, due
      }),
    );
    const profile = getActiveProfile();
    for (const [rules, due] of [[H17, ['16v10', '16v9']], [S17, ['16v10']]] as const) {
      const ctx = homeLadderContext(EMPTY_STATS, { ...profile, rules }, NOW);
      expect(dueForReview({}, ctx.quizSr!, activeIndices(rules).map((d) => d.id), NOW).indexes.sort()).toEqual(due);
      expect(ctx.quizSr).toEqual(loadQuizSr(rules));
    }
  });
});
