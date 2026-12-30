import { handValue } from '../engine/hand';
import { describe, it, expect } from 'vitest';
import { mulberry32 } from '../engine/cards';
import { correctPlay, insuranceCorrect } from '../engine/strategy';
import { DEFAULT_RULES } from '../engine/ruleset';
import type { StrategyRules } from '../engine/ruleset';
import { entryCtx } from './deviationQuiz';
import { reviewCard } from './spacedRepetition';
import {
  indexTestSet, indexTestItemFor, everyCardsFor, everyIndexTestItem, gradeIndexTest, publishedIndex, indexTestPlayLine,
  indexTestPrompt, drawIndexTestItem, buildIndexTestEvent, DONT_KNOW_ANSWER, NEW_INDEX_SESSION, afterIndexAnswer, answerWasShown,
} from './indexTest';

const H17_ALL: StrategyRules = { ...DEFAULT_RULES, surrenderIndices: true, bjaExtras: true };
const S17_ALL: StrategyRules = { ...DEFAULT_RULES, s17: true, surrenderIndices: true, bjaExtras: true };

const H17_PUBLISHED: Record<string, number> = {
  ins: 3, '16v10': 0, '15v10': 4, TTv5: 5, TTv6: 4, '10v10': 4, '12v3': 2, '12v2': 3,
  '9v2': 1, '10vA': 3, '9v7': 3, '16v9': 4, '13v2': -1, '12v4': 0, '12v5': -2, '12v6': -3, '13v3': -2,
  sur15v9: 2, sur15v10: 0, sur15vA: -1, sur16v8: 4, sur16v9: 0, sur14v10: 3,
  '16vA': 3, '15vA': 5, '8v6': 2, A8v4: 3, A8v5: 1, A8v6: 0, A6v2: 1, TTv4: 6,
};
const S17_PUBLISHED: Record<string, number> = {
  ins: 3, '16v10': 0, '15v10': 4, TTv5: 5, TTv6: 4, '10v10': 4, '12v3': 2, '12v2': 3,
  '11vA': 1, '9v2': 1, '10vA': 4, '9v7': 3, '16v9': 5, '13v2': -1, '12v4': 0, '12v5': -2, '12v6': -1, '13v3': -2,
  sur15v9: 2, sur15v10: 0, sur15vA: 1, sur14v10: 3,
};

for (const [name, rules, published] of [
  ['H17', H17_ALL, H17_PUBLISHED],
  ['S17', S17_ALL, S17_PUBLISHED],
] as const) {
  describe(`Index test grades every ${name} index`, () => {
    it('asks exactly the published set (inactive 11 v A under H17 is never asked)', () => {
      expect(indexTestSet(rules).map((d) => d.id).sort()).toEqual(Object.keys(published).sort());
    });
    for (const dev of indexTestSet(rules)) {
      it(`${dev.id}: index ${published[dev.id]} is right, one either side is wrong`, () => {
        const want = published[dev.id]!;
        const item = indexTestItemFor(dev, rules, mulberry32(7));
        expect(publishedIndex(dev)).toBe(want);
        expect(item.index).toBe(want);
        expect(gradeIndexTest(item, want)).toBe(true);
        expect(gradeIndexTest(item, want + 1)).toBe(false);
        expect(gradeIndexTest(item, want - 1)).toBe(false);
      });
      it(`${dev.id}: the index is the count where the engine's play changes`, () => {
        const item = indexTestItemFor(dev, rules, mulberry32(7));
        if (item.cards === null) {
          expect(insuranceCorrect(item.index, rules)).toBe(true);
          expect(insuranceCorrect(item.index - 1, rules)).toBe(false);
          return;
        }
        const ctx = entryCtx(dev);
        expect(correctPlay(item.cards, item.up, item.index, ctx, rules).action).toBe(item.playAt);
        expect(correctPlay(item.cards, item.up, item.index - 1, ctx, rules).action).toBe(item.playBelow);
        expect(item.playAt).not.toBe(item.playBelow);
      });
    }
  });
}

describe('Index test copy and events', () => {
  it('single deck takes insurance at +2', () => {
    const ins = indexTestSet({ ...DEFAULT_RULES, decks: 1 }).find((d) => d.id === 'ins')!;
    expect(indexTestItemFor(ins, { ...DEFAULT_RULES, decks: 1 }, mulberry32(1)).index).toBe(2);
  });
  it('names the play, never the number, and the play line uses a real minus', () => {
    const d13 = indexTestSet(H17_ALL).find((d) => d.id === '13v2')!;
    const item = indexTestItemFor(d13, H17_ALL, mulberry32(2));
    expect(indexTestPrompt(item)).toBe('Index to stand?');
    expect(indexTestPlayLine(item)).toBe('Stand at TC ≥ −1; hit below');
    const s16 = indexTestSet(H17_ALL).find((d) => d.id === 'sur16v9')!;
    expect(indexTestPrompt(indexTestItemFor(s16, H17_ALL, mulberry32(2)))).toBe('Index to surrender?');
  });
  it('an event is an index event: per-index tally, no cell, no latency, no price', () => {
    const d = indexTestSet(H17_ALL).find((x) => x.id === '16v10')!;
    const item = indexTestItemFor(d, H17_ALL, mulberry32(3));
    const wrong = buildIndexTestEvent(item, 2);
    expect(wrong).toMatchObject({ kind: 'action', source: 'quiz', correct: false, classification: 'missed-deviation', deviationId: '16v10', taken: '2', expected: '0' });
    expect(wrong.elapsedMs).toBeUndefined();
    expect(wrong.evCost).toBeUndefined();
    expect(buildIndexTestEvent(item, 0).correct).toBe(true);
  });
  it('draws are weighted by the review deck', () => {
    // Every index but 12 v 4 reviewed and not due (weight SR_NOT_DUE_FLOOR 0.25); 12 v 4 new (SR_NEW_WEIGHT 8).
    const later = { box: 5, dueAt: 1e12, lastSeenAt: 0, lapses: 0, reviews: 4 };
    const deck = Object.fromEntries(indexTestSet(H17_ALL).filter((d) => d.id !== '12v4').map((d) => [d.id, later]));
    const count = (srDeck: object) =>
      Array.from({ length: 200 }, (_, s) => drawIndexTestItem(s + 1, H17_ALL, srDeck as never, 10)).filter((i) => i.deviationId === '12v4').length;
    expect(count(deck)).toBeGreaterThan(count({}) * 3);
  });
});

describe('#24 (R8): the Index test never repeats the item just answered', () => {
  const rules = { ...DEFAULT_RULES };
  const set = indexTestSet(rules);
  // Every index learned and not due, except one just missed (box 0, due now).
  const deckWithMiss = (missed: string) =>
    Object.fromEntries(set.map((d) => [d.id, d.id === missed
      ? { box: 0, dueAt: 0, lastSeenAt: 1, lapses: 1, reviews: 4 }
      : { box: 2, dueAt: 4e12, lastSeenAt: 1, lapses: 0, reviews: 3 }]));

  it('a just-missed item is never drawn next, and the last two are avoided', () => {
    for (let seed = 0; seed < 300; seed++) {
      expect(drawIndexTestItem(seed, rules, deckWithMiss('16v10'), 1000, ['16v10']).deviationId).not.toBe('16v10');
      const two = drawIndexTestItem(seed, rules, deckWithMiss('12v3'), 1000, ['16v10', '12v3']).deviationId;
      expect(['16v10', '12v3']).not.toContain(two);
    }
  });

  it('still draws when every item is excluded', () => {
    const all = set.map((d) => d.id);
    expect(all).toContain(drawIndexTestItem(3, rules, {}, 0, all).deviationId);
  });

  it('a correct answer to an item missed this session grades Hard: box 0, the learning step repeated', () => {
    let session = NEW_INDEX_SESSION;
    session = afterIndexAnswer(session, '16v10', false);
    expect(answerWasShown(session, '16v10')).toBe(true);
    expect(answerWasShown(session, '12v3')).toBe(false);
    const missed = reviewCard(undefined, false, 1000);
    const copied = reviewCard(missed, true, 2000, { answerShown: true });
    expect(copied).toMatchObject({ box: 0, state: 'learning', step: 0, dueAt: 2000 + 330_000 });
    // ...and the copy clears it: the next correct recall promotes.
    session = afterIndexAnswer(session, '16v10', true);
    expect(answerWasShown(session, '16v10')).toBe(false);
    expect(session.recent).toEqual(['16v10', '16v10']);
  });
});

/**
 * Wave M review S5: the Index test dealt every soft hand ace-first, and the
 * deviation quiz's close soft distractors did too while its real soft items
 * were 50/50 -- a tell. Both now deal the ace first or second.
 */
describe('soft hands in both orders (Index test and quiz distractors)', () => {
  const order = (cards: readonly { rank: string }[]) =>
    cards[0]!.rank === 'A' ? 'first' : cards[1]!.rank === 'A' ? 'second' : 'none';

  it('the Index test deals soft indexes ace-first and ace-second, graded the same', () => {
    const softs = indexTestSet(H17_ALL).filter((d) => d.kind === 'soft');
    expect(softs.length).toBeGreaterThan(0);
    const seen = { first: 0, second: 0, none: 0 };
    for (const dev of softs) {
      for (let seed = 0; seed < 60; seed++) {
        const item = indexTestItemFor(dev, H17_ALL, mulberry32(seed));
        seen[order(item.cards!)]++;
        expect(item.index).toBe(H17_PUBLISHED[dev.id]);
      }
    }
    expect(seen.none).toBe(0);
    expect(seen.first).toBeGreaterThan(softs.length * 15);
    expect(seen.second).toBeGreaterThan(softs.length * 15);
  });

  it('the quiz deals its soft distractors in both orders, like its real soft items', async () => {
    const { drawQuizItem } = await import('./deviationQuiz');
    const { handValue } = await import('../engine/hand');
    const tally: Record<string, number> = {};
    for (let seed = 1; seed <= 6000; seed++) {
      const item = drawQuizItem(seed, undefined, H17_ALL, 0.5);
      if (!item.cards || item.cards[0]!.rank === item.cards[1]!.rank || !handValue(item.cards).soft) continue;
      const k = `${item.isDistractor ? 'distractor' : 'real'}/${order(item.cards)}`;
      tally[k] = (tally[k] ?? 0) + 1;
    }
    expect(tally['distractor/first'] ?? 0, JSON.stringify(tally)).toBeGreaterThan(0);
    expect(tally['distractor/second'] ?? 0, JSON.stringify(tally)).toBeGreaterThan(0);
  });
});

describe('review N2: the Index test hands are enumerated, not sampled', () => {
  const key = (cards: readonly { rank: string; suit: string }[] | null) => (cards ? cards.map((c) => `${c.rank}${c.suit}`).join(',') : 'none');

  for (const [name, rules] of [
    ['H17', H17_ALL],
    ['S17', S17_ALL],
  ] as const) {
    it(`every hand a seeded draw deals is in everyCardsFor (${name})`, () => {
      for (const dev of indexTestSet(rules)) {
        const all = new Set(everyCardsFor(dev).map(key));
        expect(all.size).toBe(everyCardsFor(dev).length); // no duplicates
        for (let seed = 0; seed < 400; seed++) {
          const item = indexTestItemFor(dev, rules, mulberry32(seed));
          if (dev.kind === 'insurance') expect(item.cards).toBeNull();
          // Owner 2026-11-06: a 3-5 card hand is the same hard total, not one of the two-card set.
          else if (item.cards!.length > 2) expect(handValue(item.cards!)).toEqual({ total: dev.total, soft: false });
          else expect(all.has(key(item.cards)), `${dev.id} seed ${seed}: ${key(item.cards)}`).toBe(true);
        }
      }
    });
  }

  it('each item on an enumerated hand is graded like the drawn one', () => {
    for (const dev of indexTestSet(H17_ALL)) {
      const drawn = indexTestItemFor(dev, H17_ALL, mulberry32(1));
      for (const item of everyIndexTestItem(dev, H17_ALL)) {
        expect({ ...item, cards: null }).toEqual({ ...drawn, cards: null });
      }
    }
  });

  it('hard 16 v 10: both rank pairs, every ten-value face, suit and order', () => {
    const dev = indexTestSet(H17_ALL).find((d) => d.id === '16v10')!;
    // [6,10]: 1 x 4 faces; [7,9]: 1 x 1; each x 16 suit pairs x 2 orders.
    expect(everyCardsFor(dev)).toHaveLength((4 + 1) * 16 * 2);
  });
});

describe('Don’t know (owner 2026-12-30)', () => {
  it('is a miss with no number', () => {
    for (const dev of indexTestSet(DEFAULT_RULES)) {
      const item = indexTestItemFor(dev, DEFAULT_RULES, () => 0.5);
      const event = buildIndexTestEvent(item, null);
      expect(event.correct).toBe(false);
      expect(event.taken).toBe(DONT_KNOW_ANSWER);
    }
  });
});
