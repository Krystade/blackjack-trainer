import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _setStorage, exportAll, importAll } from '../store/persist';
import { _setStorage as _setProfilesStorage, getActiveProfile } from '../store/profiles';
import { DEFAULT_RULES } from '../engine/ruleset';
import type { RuleSet } from '../engine/ruleset';
import { correctPlay } from '../engine/strategy';
import { EMPTY_STATS } from '../store/types';
import { ALL_PAINT_CELL_IDS } from './cellSelection';
import { generateAllCells } from './flashcards';
import type { Flashcard } from './flashcards';
import { FULL_CTX } from './fallbackHand';
import { flashSrCellId, flashSrKey, flashSrView, migrateFlashSrKeys } from './flashSrKey';
import {
  FLASH_SR_KEY,
  QUIZ_SR_KEY,
  gradeFlashcardAnswer,
  gradeIndexTestAnswer,
  gradeQuizAnswer,
  loadFlashSr,
  loadFlashSrStore,
  loadQuizSr,
  undoSrAnswer,
} from './gradeAnswer';
import { drawQuizItem } from './deviationQuiz';
import { indexTestItemFor, indexTestSet } from './indexTest';
import { drawSpeedQuestion } from './speedDrill';
import { gradeSpeedAnswer } from './speedGrade';
import { gradeChartTest, recordChartTest } from './chartTest';
import type { SrCard, SrDeck } from './spacedRepetition';
import { summarizeSrDeck } from './srStatus';
import { dueCount } from '../ui/components/SrBadge';
import { dueForReview } from '../ui/screens/ladderRules';
import { homeLadderContext } from '../ui/screens/ladderContext';

/** Spec 2026-12-12 §5 (rule profiles) and §8 (concurrency). */
const NOW = 1_700_000_000_000;
const DAY = 86_400_000;
const H17: RuleSet = { ...DEFAULT_RULES, s17: false };
const S17: RuleSet = { ...DEFAULT_RULES, s17: true };
// 6D DAS: A,7 v 2 doubles under H17 and stands under S17; 16 v 10 surrenders under both.
const DIFFERS = 'soft-18-v-2';
const SAME = 'hard-16-v-10';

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

function flashcard(id: string, rules: RuleSet): Flashcard {
  const cell = generateAllCells().find((c) => c.id === id)!;
  return { cards: cell.cards, up: cell.up, correct: correctPlay(cell.cards, cell.up, 0, FULL_CTX, rules).action, cellId: id };
}

const stored = (): SrDeck => JSON.parse(store.get(FLASH_SR_KEY) ?? '{}') as SrDeck;

describe('§5 key derivation', () => {
  it('a key is the cell id plus its two-card play under the rules', () => {
    expect(flashSrKey(SAME, H17)).toBe('hard-16-v-10#R');
    expect(flashSrKey(SAME, { ...H17, ls: false })).toBe('hard-16-v-10#H');
    expect(flashSrKey(DIFFERS, H17)).toBe('soft-18-v-2#D');
    expect(flashSrKey(DIFFERS, S17)).toBe('soft-18-v-2#S');
    expect(flashSrKey('pair-8-v-10', H17)).toBe('pair-8-v-10#P');
    expect(flashSrCellId('soft-18-v-2#D')).toBe('soft-18-v-2');
  });

  it('every flashcard and chart-test cell has a key; an unknown id throws rather than writing a stray card', () => {
    for (const c of generateAllCells()) expect(flashSrKey(c.id, S17).startsWith(`${c.id}#`)).toBe(true);
    for (const id of ALL_PAINT_CELL_IDS) expect(() => flashSrKey(id, H17)).not.toThrow();
    expect(() => flashSrKey('hard-21-v-2', H17)).toThrow();
  });
});

describe('§5 profile switch', () => {
  it('H17 and S17 play A,7 v 2 differently: two cards, each scheduled on its own', () => {
    gradeFlashcardAnswer(flashcard(DIFFERS, H17), 'stand', H17, 1000, loadFlashSr(H17), NOW);
    expect(Object.keys(stored())).toEqual(['soft-18-v-2#D']);
    expect(loadFlashSr(H17)[DIFFERS]).toMatchObject({ lapses: 0, state: 'learning' });
    expect(loadFlashSr(S17)[DIFFERS]).toBeUndefined();

    gradeFlashcardAnswer(flashcard(DIFFERS, S17), 'stand', S17, 1000, loadFlashSr(S17), NOW + 1000);
    expect(Object.keys(stored()).sort()).toEqual(['soft-18-v-2#D', 'soft-18-v-2#S']);
    expect(loadFlashSr(S17)[DIFFERS]!.reviews).toBe(1);
    expect(loadFlashSr(H17)[DIFFERS]!.lastSeenAt).toBe(NOW);
  });

  it('both play 16 v 10 the same: one shared card', () => {
    gradeFlashcardAnswer(flashcard(SAME, H17), 'surrender', H17, 1000, loadFlashSr(H17), NOW);
    gradeFlashcardAnswer(flashcard(SAME, S17), 'surrender', S17, 1000, loadFlashSr(S17), NOW + 60_000);
    expect(Object.keys(stored())).toEqual(['hard-16-v-10#R']);
    expect(loadFlashSr(H17)[SAME]).toEqual(loadFlashSr(S17)[SAME]);
    expect(loadFlashSr(H17)[SAME]!.reviews).toBe(2);
  });

  it('undo puts back the card of the play that was answered', () => {
    store.set(FLASH_SR_KEY, JSON.stringify({ 'soft-18-v-2#D': card(), 'soft-18-v-2#S': card({ box: 4 }) }));
    const before = store.get(FLASH_SR_KEY);
    const r = gradeFlashcardAnswer(flashcard(DIFFERS, S17), 'hit', S17, 1000, loadFlashSr(S17), NOW);
    expect(r.srUndo.key).toBe('soft-18-v-2#S');
    expect(flashSrView(undoSrAnswer(r.srUndo), S17)[DIFFERS]).toEqual(card({ box: 4 }));
    expect(store.get(FLASH_SR_KEY)).toBe(before);
  });

  it('Stats shows the cell name, never the suffix', () => {
    store.set(FLASH_SR_KEY, JSON.stringify({ 'soft-18-v-2#D': card({ lapses: 3 }), 'hard-16-v-10#R': card({ lapses: 1 }) }));
    const s = summarizeSrDeck(loadFlashSr(H17), generateAllCells().length, NOW);
    expect(s.mostLapsed.map((e) => e.key)).toEqual(['soft-18-v-2', 'hard-16-v-10']);
  });
});

describe('§5 migration of plain cell keys', () => {
  it('moves each plain key to its play under the active profile; idempotent; unknown keys left alone', () => {
    const plain = { [DIFFERS]: card(), [SAME]: card({ box: 3 }), junk: card() };
    const once = migrateFlashSrKeys(plain, S17);
    expect(once).toEqual({ 'soft-18-v-2#S': card(), 'hard-16-v-10#R': card({ box: 3 }), junk: card() });
    expect(migrateFlashSrKeys(once, S17)).toEqual(once);
    expect(migrateFlashSrKeys(once, H17)).toEqual(once);
  });

  it('when both the plain and the keyed card exist, the one seen more recently wins', () => {
    const older = card({ lastSeenAt: NOW - 5 * DAY, box: 1 });
    const newer = card({ lastSeenAt: NOW - DAY, box: 4 });
    expect(migrateFlashSrKeys({ [SAME]: newer, 'hard-16-v-10#R': older }, H17)).toEqual({ 'hard-16-v-10#R': newer });
    expect(migrateFlashSrKeys({ [SAME]: older, 'hard-16-v-10#R': newer }, H17)).toEqual({ 'hard-16-v-10#R': newer });
  });

  it('loads under the ACTIVE profile and the first write stores the migrated keys', () => {
    expect(getActiveProfile().rules.s17).toBe(false);
    store.set(FLASH_SR_KEY, JSON.stringify({ [DIFFERS]: card(), [SAME]: card() }));
    expect(Object.keys(loadFlashSrStore()).sort()).toEqual(['hard-16-v-10#R', 'soft-18-v-2#D']);
    // An S17 reader sees the shared play only.
    expect(Object.keys(loadFlashSr(S17))).toEqual([SAME]);
    gradeFlashcardAnswer(flashcard('pair-8-v-10', H17), 'split', H17, 1000, loadFlashSr(H17), NOW);
    expect(Object.keys(stored()).sort()).toEqual(['hard-16-v-10#R', 'pair-8-v-10#P', 'soft-18-v-2#D']);
  });

  it('a backup round-trips the keyed deck; an old backup with plain keys migrates on load', () => {
    store.set(FLASH_SR_KEY, JSON.stringify({ 'soft-18-v-2#S': card(), 'hard-16-v-10#R': card({ box: 4 }) }));
    const backup = exportAll();
    store.set(FLASH_SR_KEY, '{}');
    expect(importAll(backup).ok).toBe(true);
    expect(stored()).toEqual({ 'soft-18-v-2#S': card(), 'hard-16-v-10#R': card({ box: 4 }) });
    expect(loadFlashSr(S17)).toEqual({ [DIFFERS]: card(), [SAME]: card({ box: 4 }) });

    const old = JSON.parse(backup) as Record<string, unknown>;
    old.flashSr = { [SAME]: card({ box: 5 }) };
    expect(importAll(JSON.stringify(old)).ok).toBe(true);
    expect(loadFlashSr(H17)[SAME]).toEqual(card({ box: 5 }));
  });
});

describe('§6 the badge and Home read the same keyed cards', () => {
  it('drill "N due" and Home review offer agree, and count only the active play', () => {
    store.set(
      FLASH_SR_KEY,
      JSON.stringify({
        'soft-18-v-2#D': card(), // H17 play, due
        'soft-18-v-2#S': card(), // S17 play, due -- not an H17 card
        'hard-16-v-10#R': card(), // shared, due
        'pair-8-v-10#P': card({ dueAt: NOW + DAY }),
      }),
    );
    const profile = getActiveProfile();
    for (const rules of [H17, S17]) {
      const p = { ...profile, rules };
      const home = dueForReview(homeLadderContext(EMPTY_STATS, p, NOW).flashSr!, {}, [], NOW);
      expect(dueCount(loadFlashSr(rules), NOW).review).toBe(home.cells.length);
      expect(home.cells.sort()).toEqual([SAME, DIFFERS].sort());
    }
  });
});

describe('§8 two tabs, two stale snapshots: both answers survive', () => {
  it('flashcards', () => {
    store.set(FLASH_SR_KEY, JSON.stringify({ [flashSrKey('pair-8-v-10', H17)]: card() }));
    const tabA = loadFlashSr(H17);
    const tabB = loadFlashSr(H17);
    gradeFlashcardAnswer(flashcard(SAME, H17), 'surrender', H17, 1000, tabA, NOW);
    const b = gradeFlashcardAnswer(flashcard(DIFFERS, H17), 'double', H17, 1000, tabB, NOW + 1);
    expect(Object.keys(stored()).sort()).toEqual(['hard-16-v-10#R', 'pair-8-v-10#P', 'soft-18-v-2#D']);
    expect(Object.keys(b.nextDeck).sort()).toEqual(['hard-16-v-10', 'pair-8-v-10', 'soft-18-v-2']);
  });

  it('the same card answered in both tabs keeps both reviews', () => {
    const tabA = loadFlashSr(H17);
    const tabB = loadFlashSr(H17);
    gradeFlashcardAnswer(flashcard(SAME, H17), 'surrender', H17, 1000, tabA, NOW);
    gradeFlashcardAnswer(flashcard(SAME, H17), 'surrender', H17, 1000, tabB, NOW + 60_000);
    expect(loadFlashSr(H17)[SAME]!.reviews).toBe(2);
  });

  it('quiz, Index test, Speed and Chart test writers', () => {
    const quizA = loadQuizSr();
    const quizB = loadQuizSr();
    gradeQuizAnswer(drawQuizItem(7, '16v10', H17, 0, {}, NOW), 'stand', H17, 900, quizA, NOW);
    const item = indexTestItemFor(indexTestSet(H17).find((d) => d.id === '15v10')!, H17, () => 0.5);
    gradeIndexTestAnswer(item, 4, quizB, NOW + 1);
    expect(Object.keys(JSON.parse(store.get(QUIZ_SR_KEY)!) as SrDeck).sort()).toEqual(['15v10', '16v10']);

    const flashStale = loadFlashSr(H17);
    const q = drawSpeedQuestion('double', { ids: generateAllCells().map((c) => c.id), weights: null }, H17, 11)!;
    gradeSpeedAnswer(q, !q.answer, 900, NOW, H17);
    const painted = { [DIFFERS]: 'hit' as const };
    recordChartTest(gradeChartTest(painted, H17, 'soft'), NOW, H17);
    gradeFlashcardAnswer(flashcard(SAME, H17), 'surrender', H17, 1000, flashStale, NOW + 2);
    const keys = Object.keys(stored());
    expect(keys).toContain(flashSrKey(q.cellId, H17));
    expect(keys).toContain('soft-18-v-2#D');
    expect(keys).toContain('hard-16-v-10#R');
  });
});
