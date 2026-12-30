/**
 * Owner 2026-11-30 (note 5B): the pre-trip check. About ten minutes on the
 * active casino profile's rules, no peeking and no hints, and every section
 * has to pass by the ladder's own pass mark:
 *
 *   Basic strategy   40 hands at 90% (the ladder's category goal)
 *   Count a deck     52 cards at a deck in 30 s, running count exact
 *   True count       10 conversions, 8 right (the ladder's drill window)
 *   Every index once each asked index on the profile's rules, at 90%
 *   Bet ramp         10 spots, 8 right
 *
 * Results are kept (PRETRIP_KEY) so the check shows a trend before each trip.
 * Pure but for load/save.
 */
import type { Card, Rank } from '../engine/cards';
import type { Action } from '../engine/deviations';
import type { StrategyRules } from '../engine/ruleset';
import type { TcRounding } from '../engine/count';
import type { SpreadRow } from '../engine/game';
import { drawFlashcard } from './flashcards';
import { askedIndexSet, drawQuizItem, quizLegalActions } from './deviationQuiz';
import { drillLegalActions } from './legalActions';
import { makeCountDrill } from './countDrill';
import { makeTrueCountQuestion } from './trueCountDrill';
import { betAnswerLabel, betSizingOptions, correctBetAnswer, gradeBetSizing, makeBetSizingScenario, scenarioDecksRemaining, scenarioTc, type BetGradeProfile } from './betSizing';
import type { BetAnswer } from './betSizing';

export const PRETRIP_KEY = 'bjtrainer.pretrip.v1';
export const BASIC_HANDS = 40;
export const BASIC_TARGET = 0.9;
export const COUNT_CARDS = 52;
/** The ladder's count pace: a deck in 30 s. */
export const COUNT_MS_PER_CARD = Math.round(30_000 / 52);
export const TC_QUESTIONS = 10;
export const BET_QUESTIONS = 10;
export const WINDOW_NEEDED = 8;
export const INDEX_TARGET = 0.9;
const HISTORY_MAX = 50;

export type SectionId = 'basic' | 'count' | 'tc' | 'index' | 'bet';
export const SECTION_ORDER: readonly SectionId[] = ['basic', 'count', 'tc', 'index', 'bet'];
export const SECTION_LABEL: Record<SectionId, string> = {
  basic: `Basic strategy, ${BASIC_HANDS} hands`,
  count: 'Count a deck in 30 s',
  tc: `True count, ${TC_QUESTIONS}`,
  index: 'Every deviation once',
  bet: `Bet ramp, ${BET_QUESTIONS} spots`,
};

/** A question answered with the play buttons (basic strategy and the indexes). */
export interface PlayQuestion {
  kind: 'play';
  cards: Card[];
  up: Rank;
  /** Shown for an index question; absent for basic strategy (count 0). */
  tc?: number;
  correct: Action;
  /** The buttons offered (the drills' own legality). */
  legal: Action[];
  /** How a miss is listed: "16 v 10 stand at 0". */
  label: string;
}
export interface InsuranceQuestion {
  kind: 'insurance';
  up: Rank;
  tc: number;
  take: boolean;
  label: string;
}
export interface TcQuestion {
  kind: 'tc';
  rc: number;
  decks: number;
  correct: number;
  label: string;
}
export interface BetQuestion {
  kind: 'bet';
  rc: number;
  decks: number;
  tc: number;
  options: BetAnswer[];
  correct: BetAnswer;
  label: string;
}
export interface CountQuestion {
  kind: 'count';
  cards: Card[];
  correct: number;
  label: string;
}
export type Question = PlayQuestion | InsuranceQuestion | TcQuestion | BetQuestion | CountQuestion;

export interface CheckProfile extends BetGradeProfile {
  name: string;
  decks: number;
  spread: readonly SpreadRow[];
  tcRounding?: TcRounding;
}

const handLabel = (cards: readonly Card[], up: Rank) => `${cards.map((c) => c.rank).join(',')} v ${up}`;

/** Every section's questions, from one seed. */
export function buildCheck(rules: StrategyRules, profile: CheckProfile, seed: number): Record<SectionId, Question[]> {
  let s = seed >>> 0;
  const next = () => (s = (s + 0x9e3779b9) >>> 0);

  const basic: Question[] = [];
  let prev: string | null = null;
  for (let i = 0; i < BASIC_HANDS; i++) {
    const f = drawFlashcard('all', {}, 0, next(), rules, false, prev);
    prev = f.cellId;
    basic.push({ kind: 'play', cards: f.cards, up: f.up, correct: f.correct, legal: drillLegalActions(f.cards, rules, f.up, f.ctx), label: `${handLabel(f.cards, f.up)}: ${f.correct}` });
  }

  const run = makeCountDrill(COUNT_CARDS, 1, next());
  const count: Question[] = [{ kind: 'count', cards: run.groups.flat(), correct: run.finalRc, label: `the deck ended at ${signedNum(run.finalRc)}` }];

  const tc: Question[] = [];
  for (let i = 0; i < TC_QUESTIONS; i++) {
    const q = makeTrueCountQuestion(next(), { maxDecks: Math.max(1, profile.decks - 0.5), rounding: profile.tcRounding, shoeDecks: profile.decks });
    tc.push({ kind: 'tc', rc: q.runningCount, decks: q.decksRemaining, correct: q.correctTc, label: `RC ${signedNum(q.runningCount)}, ${q.decksRemaining} decks: TC ${signedNum(q.correctTc)}` });
  }

  const index: Question[] = askedIndexSet(rules).map((d) => {
    const item = drawQuizItem(next(), d.id, rules);
    if (item.cards === null || item.correct === 'take-insurance' || item.correct === 'decline-insurance') {
      const take = item.correct === 'take-insurance';
      return { kind: 'insurance', up: item.up, tc: item.tc, take, label: `insurance at ${signedNum(item.tc)}: ${take ? 'take' : 'decline'}` };
    }
    const legal = quizLegalActions(item, rules);
    return { kind: 'play', cards: item.cards, up: item.up, tc: item.tc, correct: item.correct, legal: legal.length > 0 ? legal : drillLegalActions(item.cards, rules, item.up), label: `${handLabel(item.cards, item.up)} at ${signedNum(item.tc)}: ${item.correct}` };
  });

  const bet: Question[] = [];
  const options = betSizingOptions(profile.spread);
  for (let i = 0; i < BET_QUESTIONS; i++) {
    const sc = makeBetSizingScenario(next(), profile.decks, profile.spread, 0.5, profile.wongExitTc);
    const t = scenarioTc(sc, profile.tcRounding);
    const correct = correctBetAnswer(t, profile.spread, profile.wongExitTc);
    bet.push({ kind: 'bet', rc: sc.rc, decks: scenarioDecksRemaining(sc), tc: t, options, correct, label: `TC ${signedNum(t)}: ${betAnswerLabel(correct)}` });
  }

  return { basic, count, tc, index, bet };
}

export function signedNum(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0';
}

/** Whether an answer is right. Bets are graded the way the Bet sizing drill grades them. */
export function isRight(q: Question, answer: string | number | boolean, profile: BetGradeProfile): boolean {
  switch (q.kind) {
    case 'play':
      return answer === q.correct;
    case 'insurance':
      return answer === q.take;
    case 'tc':
    case 'count':
      return answer === q.correct;
    case 'bet':
      return gradeBetSizing(answer as BetAnswer, q.tc, profile);
  }
}

/**
 * Jack 2026-12-20: "more info on what was wrong". A miss as the results tile
 * draws it: the question, the hand when there is one, what he answered and
 * what was right. Saved with the result (plain JSON).
 */
export interface MissDetail {
  prompt: string;
  cards?: Card[];
  up?: Rank;
  /** "at +3" for an index, the working for a bet. */
  tag?: string;
  you: string;
  right: string;
}

export function missDetail(q: Question, answer: string | number | boolean): MissDetail {
  switch (q.kind) {
    case 'play':
      return { prompt: handLabel(q.cards, q.up), cards: q.cards, up: q.up, ...(q.tc !== undefined ? { tag: `at ${signedNum(q.tc)}` } : {}), you: String(answer), right: q.correct };
    case 'insurance':
      return { prompt: 'Insurance', tag: `at ${signedNum(q.tc)}`, you: answer ? 'take' : 'decline', right: q.take ? 'take' : 'decline' };
    case 'count':
      return { prompt: 'End of the deck', you: signedNum(Number(answer)), right: signedNum(q.correct) };
    case 'tc':
      return { prompt: `RC ${signedNum(q.rc)} ÷ ${q.decks} ${q.decks === 1 ? "deck" : "decks"}`, you: signedNum(Number(answer)), right: signedNum(q.correct) };
    case 'bet':
      return { prompt: `TC ${signedNum(q.tc)}`, tag: `RC ${signedNum(q.rc)} ÷ ${q.decks}`, you: betAnswerLabel(answer as BetAnswer), right: betAnswerLabel(q.correct) };
  }
}

export interface SectionResult {
  n: number;
  right: number;
  passed: boolean;
  /** Labels of the missed questions (what to drill). */
  misses: string[];
  /** Each miss with his answer (checks from 2026-12-20 on). */
  details?: MissDetail[];
}

export function sectionPassed(id: SectionId, n: number, right: number): boolean {
  if (n === 0) return true;
  switch (id) {
    case 'basic':
      return right / n >= BASIC_TARGET;
    case 'count':
      return right === n;
    case 'tc':
    case 'bet':
      return right >= Math.min(WINDOW_NEEDED, n);
    case 'index':
      return right / n >= INDEX_TARGET;
  }
}

export interface CheckResult {
  at: number;
  profile: string;
  sections: Partial<Record<SectionId, SectionResult>>;
  passed: boolean;
  ms: number;
}

export function overallPassed(sections: Partial<Record<SectionId, SectionResult>>): boolean {
  return SECTION_ORDER.every((id) => sections[id]?.passed === true);
}

/** "Not ready: 2 deviations missed" / "Ready". */
export function verdictLine(r: Pick<CheckResult, 'sections' | 'passed'>): string {
  if (r.passed) return 'Ready for the casino';
  const failed = SECTION_ORDER.filter((id) => r.sections[id] && !r.sections[id]!.passed);
  if (failed.length === 1) {
    const id = failed[0]!;
    if (id === 'count') return 'Not ready: the count was off';
    const m = r.sections[id]!.misses.length;
    const noun: Record<Exclude<SectionId, 'count'>, [string, string]> = { basic: ['hand', 'hands'], tc: ['true count', 'true counts'], index: ['deviation', 'deviations'], bet: ['bet', 'bets'] };
    return `Not ready: ${m} ${noun[id][m === 1 ? 0 : 1]} missed`;
  }
  return `Not ready: ${failed.length} sections to pass`;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadPreTrip(): CheckResult[] {
  try {
    const raw = JSON.parse(storage()?.getItem(PRETRIP_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? (raw.filter((r) => r && typeof r === 'object' && typeof (r as CheckResult).at === 'number') as CheckResult[]) : [];
  } catch {
    return [];
  }
}

export function savePreTrip(r: CheckResult): CheckResult[] {
  const all = [...loadPreTrip(), r].slice(-HISTORY_MAX);
  try {
    storage()?.setItem(PRETRIP_KEY, JSON.stringify(all));
  } catch {
    /* full storage */
  }
  return all;
}
