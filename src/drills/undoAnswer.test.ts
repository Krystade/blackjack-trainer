import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _setStorage, loadStats, saveStats } from '../store/persist';
import { DEFAULT_RULES } from '../engine/ruleset';
import type { RuleSet } from '../engine/ruleset';
import { correctPlay } from '../engine/strategy';
import { mulberry32 } from '../engine/cards';
import type { GradedEvent } from '../engine/grade';
import { generateAllCells } from './flashcards';
import { flashSrKey } from './flashSrKey';
import { quizSrKey } from './quizSrKey';
import type { Flashcard } from './flashcards';
import { drawQuizItem } from './deviationQuiz';
import {
  FLASH_SR_KEY,
  QUIZ_SR_KEY,
  SELF_REPORT_HAD,
  SELF_REPORT_MISSED,
  TIMEOUT_ANSWER,
  gradeFlashcardAnswer,
  gradeIndexTestAnswer,
  gradeQuizAnswer,
  loadFlashSr,
  loadQuizSr,
  undoSrAnswer,
} from './gradeAnswer';
import type { SrAnswerUndo } from './gradeAnswer';
import type { SrCard, SrDeck } from './spacedRepetition';
import { indexTestItemFor, indexTestSet } from './indexTest';
import { drawSpeedQuestion } from './speedDrill';
import { gradeSpeedAnswer } from './speedGrade';
import { gradeChartTest, recordChartTest, undoChartTest } from './chartTest';
import { basicPlay } from '../engine/strategy';
import { FULL_CTX } from './fallbackHand';
import type { Action, DeviationId } from '../engine/deviations';
import { recordMisclick } from '../store/undoEvent';
import { applyEvents } from '../store/stats';
import { undoLabel, undoOffered, withdrawAnswer } from '../ui/wrongTap';
import { matchVoiceAction } from '../audio/voiceRecognition';
import { matchGuidedCommand } from '../guided/voiceCommands';
import type { CellTally } from '../store/cellStats';

/**
 * Spec 2026-12-12 §7: an undo, right or wrong, puts the SR card back
 * byte-identical and takes the answer out of Stats, through the same grade
 * results each drill view hands to its undo (`srUndo`, `cellBefore`).
 */
const NOW = 1_700_000_000_000;
const DAY = 86_400_000;
const H17: RuleSet = { ...DEFAULT_RULES, s17: false };
let store: Map<string, string>;

beforeEach(() => {
  store = new Map();
  const ls = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  _setStorage(ls);
  // The SR decks read window.localStorage directly; the same map holds both.
  vi.stubGlobal('window', { localStorage: ls });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** A learned card due now, so grading it is a gap review with a retention row. */
const reviewCardDue = (over: Partial<SrCard> = {}): SrCard => ({
  box: 2, dueAt: NOW - 1, lastSeenAt: NOW - 3 * DAY, lapses: 0, reviews: 3,
  state: 'review', stability: 3, difficulty: 5, step: 0, scheduledDays: 3, firstSeenAt: NOW - 9 * DAY, ...over,
});

/** Stored decks and Stats before any answer, so "after" can be compared byte for byte.
 * `flash` is by cell id and `quiz` by index id; each is stored under its H17 key (spec §5). */
function seed(flash: SrDeck, quiz: SrDeck) {
  store.set(FLASH_SR_KEY, JSON.stringify(Object.fromEntries(Object.entries(flash).map(([id, c]) => [flashSrKey(id, H17), c]))));
  store.set(QUIZ_SR_KEY, JSON.stringify(Object.fromEntries(Object.entries(quiz).map(([id, c]) => [quizSrKey(id as DeviationId, H17), c]))));
  saveStats(loadStats());
  return { flash: store.get(FLASH_SR_KEY), quiz: store.get(QUIZ_SR_KEY), stats: statsNow() };
}

function cardFor(id: string, tc?: number): Flashcard {
  const cell = generateAllCells().find((c) => c.id === id)!;
  const correct = correctPlay(cell.cards, cell.up, 0, { canDouble: true, canSplit: true, canSurrender: true }, H17).action;
  return { cards: cell.cards, up: cell.up, correct, cellId: cell.id, ...(tc === undefined ? {} : { tc }) };
}

/**
 * Stats as an undo leaves them. `practiceDays` is excluded: persistGrade (F10)
 * marks the day of an UNTIMED answer (Index test, Speed) and an undo cannot
 * tell whether the day was already marked, so the day stays practised.
 */
function statsNow() {
  const { practiceDays: _day, ...rest } = loadStats();
  void _day;
  return rest;
}

/** What every view's undo does: Stats out via withdrawAnswer, then the SR card back. */
function undo(event: GradedEvent, srUndo: SrAnswerUndo | null, cellBefore: CellTally | null) {
  withdrawAnswer({ resultId: 1, event, cellBefore, revert: () => srUndo && undoSrAnswer(srUndo) });
}

const other = (a: string) => (a === 'stand' ? 'hit' : 'stand');

describe('Flashcards: undo after a right or a wrong answer', () => {
  for (const right of [true, false]) {
    it(`${right ? 'correct' : 'miss'} on a gap review: SR card byte-identical, Stats as before${right ? '' : ' plus one misclick'}`, () => {
      const card = cardFor('hard-16-v-10');
      const before = seed({ 'hard-12-v-2': reviewCardDue({ box: 4 }), [card.cellId]: reviewCardDue() }, {});
      const taken = right ? card.correct : other(card.correct);
      const r = gradeFlashcardAnswer(card, taken, H17, 1800, loadFlashSr(H17), NOW, undefined, true);
      expect(r.event.correct).toBe(right);
      expect(loadStats().retention.history).toHaveLength(1);
      expect(store.get(FLASH_SR_KEY)).not.toBe(before.flash);

      undo(r.event, r.srUndo, r.cellBefore);
      expect(store.get(FLASH_SR_KEY)).toBe(before.flash);
      expect(store.get(QUIZ_SR_KEY)).toBe(before.quiz);
      expect(statsNow()).toEqual(right ? before.stats : { ...before.stats, misclicks: 1 });
    });
  }

  it('a never-seen card leaves the deck again', () => {
    const card = cardFor('pair-8-v-10');
    const before = seed({ 'hard-12-v-2': reviewCardDue() }, {});
    const r = gradeFlashcardAnswer(card, card.correct, H17, 900, loadFlashSr(H17), NOW);
    undo(r.event, r.srUndo, r.cellBefore);
    expect(store.get(FLASH_SR_KEY)).toBe(before.flash);
    expect(statsNow()).toEqual(before.stats);
  });

  it('a With-count card answered on its index puts back the INDEX card (quiz deck), not the cell', () => {
    const card = cardFor('hard-16-v-10', 3);
    const before = seed({ [card.cellId]: reviewCardDue() }, { '16v10': reviewCardDue({ box: 3 }) });
    const r = gradeFlashcardAnswer(card, 'stand', H17, 1200, loadFlashSr(H17), NOW);
    expect(r.event.deviationId).toBe('16v10');
    expect(r.srUndo).toEqual({ deck: 'quiz', key: '16v10#0', prev: reviewCardDue({ box: 3 }) });
    undo(r.event, r.srUndo, r.cellBefore);
    expect(store.get(QUIZ_SR_KEY)).toBe(before.quiz);
    expect(store.get(FLASH_SR_KEY)).toBe(before.flash);
    expect(statsNow()).toEqual(r.event.correct ? before.stats : { ...before.stats, misclicks: 1 });
  });
});

describe('Deviation quiz wiring: the grade result is what the undo restores', () => {
  for (const right of [true, false]) {
    it(`${right ? 'correct' : 'miss'}: the index card byte-identical, Stats withdrawn`, () => {
      const item = drawQuizItem(7, '16v10', H17, 0, {}, NOW);
      const before = seed({}, { '16v10': reviewCardDue(), '15v10': reviewCardDue({ box: 1 }) });
      const taken = right ? item.correct : other(item.correct);
      const r = gradeQuizAnswer(item, taken, H17, 2500, loadQuizSr(H17), NOW);
      expect(r.srUndo).toEqual({ deck: 'quiz', key: '16v10#0', prev: reviewCardDue() });
      expect(store.get(QUIZ_SR_KEY)).not.toBe(before.quiz);
      undo(r.event, r.srUndo, r.cellBefore);
      expect(store.get(QUIZ_SR_KEY)).toBe(before.quiz);
      expect(statsNow()).toEqual(right ? before.stats : { ...before.stats, misclicks: 1 });
    });
  }

  it('a distractor has nothing scheduled to put back', () => {
    const distractor = Array.from({ length: 200 }, (_, s) => drawQuizItem(s, undefined, H17, 100, {}, NOW)).find((i) => !i.deviationId)!;
    expect(gradeQuizAnswer(distractor, distractor.correct, H17, 900, {}, NOW).srUndo).toBeNull();
  });
});

describe('Mixed wiring: one session over both decks', () => {
  it('a flash answer then a quiz answer: each undo restores only its own deck, byte-identical', () => {
    const card = cardFor('soft-18-v-9');
    const item = drawQuizItem(3, '16v10', H17, 0, {}, NOW);
    const before = seed({ [card.cellId]: reviewCardDue() }, { '16v10': reviewCardDue({ box: 4 }) });

    const flash = gradeFlashcardAnswer(card, other(card.correct), H17, 1500, loadFlashSr(H17), NOW);
    expect(flash.srUndo.deck).toBe('flash');
    undo(flash.event, flash.srUndo, flash.cellBefore);
    expect(store.get(FLASH_SR_KEY)).toBe(before.flash);
    expect(store.get(QUIZ_SR_KEY)).toBe(before.quiz);

    const quiz = gradeQuizAnswer(item, item.correct, H17, 1500, loadQuizSr(H17), NOW + 1000);
    undo(quiz.event, quiz.srUndo, quiz.cellBefore);
    expect(store.get(FLASH_SR_KEY)).toBe(before.flash);
    expect(store.get(QUIZ_SR_KEY)).toBe(before.quiz);
    expect(statsNow()).toEqual({ ...before.stats, misclicks: 1 });
  });

  it("E1: a Mixed flashcard at a count that hits an index is undone in the quiz deck", () => {
    const card = cardFor('hard-16-v-10', 2);
    const before = seed({ [card.cellId]: reviewCardDue() }, {});
    const r = gradeFlashcardAnswer(card, 'stand', H17, 1500, loadFlashSr(H17), NOW);
    expect(r.srUndo.deck).toBe('quiz');
    undo(r.event, r.srUndo, r.cellBefore);
    expect(store.get(QUIZ_SR_KEY)).toBe(before.quiz);
    expect(store.get(FLASH_SR_KEY)).toBe(before.flash);
    expect(statsNow()).toEqual(r.event.correct ? before.stats : { ...before.stats, misclicks: 1 });
  });
});

describe('Speed, Index test and Chart test undo', () => {
  const chart = { ids: generateAllCells().map((c) => c.id), weights: null };

  it('Speed: a miss leaves Stats and its review deck exactly; a correct answer wrote nothing to undo', () => {
    const q = drawSpeedQuestion('double', chart, H17, 11)!;
    const before = seed({ [q.cellId]: reviewCardDue() }, {});
    expect(gradeSpeedAnswer(q, q.answer, 900, NOW, H17)).toBeNull();
    const g = gradeSpeedAnswer(q, !q.answer, 900, NOW, H17)!;
    expect(store.get(FLASH_SR_KEY)).not.toBe(before.flash);
    undo(g.event, g.srUndo, g.cellBefore);
    expect(store.get(FLASH_SR_KEY)).toBe(before.flash);
    expect(statsNow()).toEqual({ ...before.stats, misclicks: 1 });
  });

  for (const answer of [0, 3]) {
    it(`Index test (${answer === 0 ? 'correct' : 'miss'}): returns the card before, and the undo restores it`, () => {
      const dev = indexTestSet(H17).find((d) => d.id === '16v10')!;
      const item = indexTestItemFor(dev, H17, mulberry32(4));
      const before = seed({}, { '16v10': reviewCardDue() });
      const r = gradeIndexTestAnswer(item, answer, H17, NOW, undefined, false, 1500);
      expect(r.srUndo).toEqual({ deck: 'quiz', key: '16v10#0', prev: reviewCardDue() });
      undo(r.event, r.srUndo, r.cellBefore);
      expect(store.get(QUIZ_SR_KEY)).toBe(before.quiz);
      expect(statsNow()).toEqual(r.correct ? before.stats : { ...before.stats, misclicks: 1 });
    });
  }

  it('Chart test: the whole check is withdrawn, each missed card byte-identical, one misclick per miss', () => {
    const painted: Record<string, Action> = {};
    for (const id of ['soft-18-v-9', 'soft-13-v-5', 'soft-20-v-6']) {
      const cell = generateAllCells().find((c) => c.id === id)!;
      painted[id] = basicPlay(cell.cards, cell.up, FULL_CTX, H17).action;
    }
    painted['soft-18-v-9'] = 'stand';
    painted['soft-13-v-5'] = 'hit';
    const r = gradeChartTest(painted, H17, 'soft');
    const before = seed({ 'soft-18-v-9': reviewCardDue() }, {});
    const record = recordChartTest(r, NOW, H17);
    expect(record.events.length).toBeGreaterThanOrEqual(2);
    undoChartTest(record);
    expect(store.get(FLASH_SR_KEY)).toBe(before.flash);
    expect(statsNow()).toEqual({ ...before.stats, misclicks: record.events.length });
  });
});

describe('what is offered and counted', () => {
  const ev = (correct: boolean, taken: string): GradedEvent =>
    ({ kind: 'action', category: 'hard', correct, classification: correct ? 'correct' : 'basic-error', taken, expected: 'hit', reason: '', tc: 0, hand: 'hard-16-v-10' }) as GradedEvent;

  it('undo is offered after right and wrong answers, never a timeout or an admitted miss', () => {
    expect(undoOffered(ev(true, 'hit'))).toBe(true);
    expect(undoOffered(ev(false, 'stand'))).toBe(true);
    expect(undoOffered(ev(true, SELF_REPORT_HAD))).toBe(true);
    expect(undoOffered(ev(false, TIMEOUT_ANSWER))).toBe(false);
    expect(undoOffered(ev(false, SELF_REPORT_MISSED))).toBe(false);
    expect([undoLabel(true), undoLabel(false)]).toEqual(['Undo', 'Wrong tap']);
  });

  it('the misclick counter counts withdrawn misses only', () => {
    const base = loadStats();
    expect(recordMisclick(applyEvents(base, [ev(true, 'hit')]), ev(true, 'hit'))).toEqual(base);
    expect(recordMisclick(applyEvents(base, [ev(false, 'stand')]), ev(false, 'stand')).misclicks).toBe(1);
  });

  it('voice: "undo", "undo that", "scratch that" parse as undo, and no guided command takes them', () => {
    for (const said of ['undo', 'Undo that', 'scratch that']) {
      expect(matchVoiceAction(said)).toBe('undo');
      expect(matchGuidedCommand(said, [said], null, 'running')).toBeNull();
    }
    expect(matchVoiceAction('stand')).toBe('stand');
  });
});
