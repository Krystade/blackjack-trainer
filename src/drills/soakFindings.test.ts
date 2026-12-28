import { describe, expect, it } from 'vitest';
import type { Card, Rank } from '../engine/cards';
import { mulberry32 } from '../engine/cards';
import { DEFAULT_RULES } from '../engine/ruleset';
import { DEFAULT_SPREAD } from '../engine/game';
import { multiCardHard } from './buildHand';
import { threeCardVersion } from './fallbackHand';
import { flashCtx } from './flashcards';
import { buildFlashcardEvent } from './gradeAnswer';
import { drillLegalActions, rulesChipLabels } from './legalActions';
import { makeBetSizingScenario } from './betSizing';

const hand = (...r: Rank[]): Card[] => r.map((rank, i) => ({ rank, suit: (['s', 'h', 'd', 'c'] as const)[i % 4]! }));

/** Found by the 2026-12-28 soak (scripts/soak). */
describe('soak findings, drills', () => {
  const rules = { ...DEFAULT_RULES, surrenderIndices: true };
  const card = { cards: hand('8', '5', '3'), up: '8' as Rank, correct: 'hit' as const, cellId: 'hard-16-v-8', tc: 5 };

  it('a 3-card 16 v 8 at a high count is a hit: surrender needs two cards', () => {
    expect(buildFlashcardEvent(card, 'hit', rules, 1000).event.correct).toBe(true);
    expect(buildFlashcardEvent({ ...card, cards: hand('10', '6') }, 'surrender', rules, 1000).event.correct).toBe(true);
  });

  it('a multi-card hand offers neither Double nor Surrender, and the chip says so', () => {
    expect(drillLegalActions(card.cards, rules, '8')).toEqual(['hit', 'stand']);
    expect(rulesChipLabels(flashCtx(card), rules, card)).toEqual(['No surrender', 'No double']);
    expect(drillLegalActions(hand('10', '6'), rules, '8')).toEqual(['hit', 'stand', 'double', 'surrender']);
  });

  it('no hand holds the same card twice', () => {
    const distinct = (cs: Card[]) => new Set(cs.map((c) => c.rank + c.suit)).size === cs.length;
    for (let seed = 0; seed < 3000; seed++) {
      expect(distinct(multiCardHard(12 + (seed % 5), mulberry32(seed), undefined)!)).toBe(true);
      expect(distinct(threeCardVersion(hand('A', '2'), mulberry32(seed))!)).toBe(true);
    }
  });

  it('Bet sizing: a full shoe has a running count of 0', () => {
    let full = 0;
    for (let seed = 0; seed < 3000; seed++) {
      const s = makeBetSizingScenario(seed, 1, DEFAULT_SPREAD);
      if (s.cardsDealt === 0) { full++; expect(s.rc).toBe(0); }
    }
    expect(full).toBeGreaterThan(0);
  });
});
