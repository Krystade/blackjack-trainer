import type { Card, Rank, Suit } from '../engine/cards';
import { Shoe } from '../engine/cards';
import { hiLoTag, trueCount, type TcRounding } from '../engine/count';
import { makePairCancel } from './pairCancellation';
import { shuffle } from './learnDeviations';

/**
 * Owner 2026-12-28: the decks behind Learn to count and Learn the true count.
 * Pure; the views hold the queues. Practice only: nothing here is written to
 * Stats, so a lesson never moves the Count drill's figures.
 */

const RANKS: readonly Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SUITS: readonly Suit[] = ['s', 'h', 'd', 'c'];

export const COUNT_STEPS = ['Card values', 'Pairs', 'Short runs'] as const;
export const TC_STEPS = ['Whole decks', 'Half decks', 'Below zero'] as const;

export interface TagQuestion {
  cards: Card[];
  net: number;
}

/** Step 1: every rank once. */
export function valueQuestions(rng: () => number): TagQuestion[] {
  return shuffle(RANKS, rng).map((rank) => ({ cards: [{ rank, suit: SUITS[Math.floor(rng() * 4)]! }], net: hiLoTag(rank) }));
}

/** Step 2: pairs, half of them forced to cancel. */
export const PAIR_QUESTIONS = 14;
export function pairQuestions(rng: () => number): TagQuestion[] {
  return Array.from({ length: PAIR_QUESTIONS }, () => {
    const { cards, net } = makePairCancel(Math.floor(rng() * 0x7fffffff), 0.4);
    return { cards: [...cards], net };
  });
}

export interface CountRunPlan {
  cards: Card[];
  /** The running count is shown after this many cards at most, then hidden. */
  shownFor: number;
}

/** Step 3: the total fades out: all the way, half the way, only the first card, never. */
export const RUN_CARDS = 10;
export const RUN_SHOWN = [RUN_CARDS, 5, 1, 0] as const;
export function runPlan(stage: number, rng: () => number): CountRunPlan {
  const shoe = new Shoe({ decks: 1, seed: Math.floor(rng() * 0x7fffffff) });
  return { cards: Array.from({ length: RUN_CARDS }, () => shoe.draw()), shownFor: RUN_SHOWN[stage]! };
}

export function runningTotal(cards: readonly Card[], upTo = cards.length): number {
  return cards.slice(0, upTo).reduce((s, c) => s + hiLoTag(c.rank), 0);
}

export interface TcQuestion {
  rc: number;
  decks: number;
  answer: number;
}

export const TC_QUESTIONS = 10;

/** The questions of a true count step (1 to 3), each different, never more decks than the shoe leaves. */
export function tcQuestions(step: number, shoeDecks: number, rounding: TcRounding, rng: () => number): TcQuestion[] {
  const most = Math.max(1, shoeDecks - 1);
  const whole = Array.from({ length: most }, (_, i) => i + 1);
  // Half a deck up to the shoe less half: 0.5, 1.5, ...
  const halves = Array.from({ length: Math.max(1, shoeDecks) }, (_, i) => i + 0.5);
  const depths = step === 1 ? whole : step === 2 ? halves : [...whole, ...halves];
  const all: TcQuestion[] = [];
  for (const decks of depths) {
    for (let n = 1; n <= 16; n += 1) {
      const rc = step === 3 ? -n : n;
      const answer = trueCount(rc, decks, rounding);
      if (Math.abs(answer) <= 8) all.push({ rc, decks, answer });
    }
  }
  // Dividing by one deck teaches nothing twice: at most two of them.
  let ones = 0;
  const picked = shuffle(all, rng).filter((q) => q.decks !== 1 || shoeDecks <= 2 || (ones += 1) <= 2);
  return picked.slice(0, TC_QUESTIONS);
}
