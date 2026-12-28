import type { Card, Rank, Suit } from '../engine/cards';
import { RANKS, rankValue } from '../engine/cards';
import { comboWeights } from './comboStats';
import type { ComboStats } from './comboStats';
import { weightedIndex } from './weightedDraw';
import { currentComboStats } from '../store/comboSource';

const TEN_FACES: readonly Rank[] = ['10', 'J', 'Q', 'K'];
const SUITS: readonly Suit[] = ['s', 'h', 'd', 'c'];

/**
 * The distinct two-card HARD rank pairs that make `total`, by VALUE: the four
 * ten-value ranks are one rank here. Each pair is [low, high], low < high, no
 * aces (A+x is soft) and no equal values (those are pair cells).
 *
 * Hard 16 is [[6, 10], [7, 9]] -- two compositions, not the five that
 * `hardCompositions` lists by face.
 */
export function rankPairsForTotal(total: number): [number, number][] {
  const out: [number, number][] = [];
  for (let low = 2; low <= 10; low++) {
    const high = total - low;
    if (high > low && high <= 10) out.push([low, high]);
  }
  return out;
}

/**
 * #18 (spec 2026-10-13): THE one way a drill builds a hard two-card hand.
 *
 * Uniform over the distinct rank pairs for the total (`rankPairsForTotal`),
 * so hard 16 is 10+6 or 9+7, each half the time. The old draw was uniform
 * over FACES, which made 16 a 9+7 only one time in five, because 6+10, 6+J,
 * 6+Q and 6+K were four separate options.
 *
 * Everything after the rank pair is cosmetic and drawn from the same rng:
 * which ten-value face, each card's suit, and which card is dealt first.
 * None of it changes the total or the graded play (buildHand.test.ts pins
 * that the play of a two-card hard hand depends on the total only).
 *
 * Used by mastery, flashcards, the deviation quiz and Mixed. Pairs and soft
 * hands are built elsewhere and are unchanged. `null` when the total has no
 * hard two-card composition (4 and 20 exist only as pairs).
 */
export function pickComposition(
  total: number,
  rng: () => number,
  combos: ComboStats | undefined = currentComboStats(),
): [Card, Card] | null {
  const pairs = rankPairsForTotal(total);
  if (pairs.length === 0) return null;
  // Note 1 (owner 2026-11-30): a combo you are slow on or miss deals more
  // often (comboStats.ts). All-even weights keep the plain uniform pick, so a
  // seeded draw with no history is exactly what it always was.
  const weights = comboWeights(pairs.map(([l, h]) => `h${total}:${l}+${h}`), combos);
  const index = weights.every((w) => w === 1) ? Math.floor(rng() * pairs.length) : weightedIndex(rng, weights);
  const [low, high] = pairs[index] ?? pairs[0]!;
  const card = (value: number): Card => ({
    rank: value === 10 ? (TEN_FACES[Math.floor(rng() * TEN_FACES.length)] ?? '10') : (String(value) as Rank),
    suit: SUITS[Math.floor(rng() * SUITS.length)] ?? 's',
  });
  const a = card(low);
  const b = card(high);
  return rng() < 0.5 ? [a, b] : [b, a];
}

/**
 * A SOFT two-card hand in either order, half the time each (Wave M).
 *
 * Owner, 2026-10-20: every soft hand read "ace, four", never "four, ace" --
 * the cells store the ace first. A real table deals the ace second half the
 * time, and reading "four, ace" as soft 15 is the skill. Order is cosmetic:
 * the cell id (the SR key) and the graded play depend on the cards as a set
 * (buildHand.test.ts pins both).
 */
export function eitherOrder(cards: [Card, Card], rng: () => number): [Card, Card] {
  return rng() < 0.5 ? cards : [cards[1], cards[0]];
}

/**
 * Every two-card HARD composition of `total`, in a stable order.
 *
 * V4-2 (docs/BACKLOG.md): the drills used to show ONE fixed pair per total,
 * forever -- hard 16 was 6+10 every single time it was ever drawn. That
 * teaches the wrong thing twice over. A learner can memorise the card PAIR
 * instead of the total, which does not transfer to the 9+7 they will actually
 * be dealt; and recognising "this is a hard 16" from an unfamiliar
 * composition is itself a skill the drill then never touches.
 *
 * Face cards are included rather than collapsed to '10'. A jack has to READ
 * as a ten at speed, and the ten-family being four of the thirteen ranks
 * means a uniform pick over these compositions already leans toward
 * ten-heavy hands the way a real shoe does.
 *
 * - Aces excluded: A+x is always soft two-card, so it cannot be a hard total.
 * - Equal VALUES excluded: those are pair cells (which also rules out 10+J).
 * - Constructible range 5..19; 4 and 20 exist only as pairs.
 * - Each unordered pair appears once (6+10, never also 10+6).
 */
export function hardCompositions(total: number): [Card, Card][] {
  const out: [Card, Card][] = [];
  for (let i = 0; i < RANKS.length; i++) {
    const r1 = RANKS[i]!;
    if (r1 === 'A') continue;
    for (let j = i + 1; j < RANKS.length; j++) {
      const r2 = RANKS[j]!;
      if (r2 === 'A') continue;
      const v1 = rankValue(r1);
      const v2 = rankValue(r2);
      if (v1 === v2) continue;
      if (v1 + v2 !== total) continue;
      out.push([
        { rank: r1, suit: 's' },
        { rank: r2, suit: 'h' },
      ]);
    }
  }
  return out;
}

/**
 * Build a concrete two-card HARD hand for a given total.
 *
 * Without `rng` this returns the FIRST composition, which is exactly what it
 * always returned -- the fixed representative `generateAllCells` stores for
 * a cell. Pass an rng to draw a composition instead: that is
 * `pickComposition` (#18), uniform over rank pairs, deterministic in the
 * caller's seed like everything else in drills/.
 *
 * The hand's basic-strategy action is a function of the TOTAL for two-card
 * hard hands -- no two-card hard play in either chart is
 * composition-dependent -- so varying the cards cannot change what the right
 * answer is. `flashcards.test.ts` pins that rather than assuming it.
 *
 * Shared by flashcards.ts and deviationQuiz.ts so both build hard hands
 * identically.
 */
export function makeHardHand(total: number, rng?: () => number): [Card, Card] | null {
  const options = hardCompositions(total);
  if (options.length === 0) return null;
  if (!rng) return options[0]!;
  return pickComposition(total, rng);
}

/**
 * Owner 2026-11-06: a hard total can look like more than two cards -- 16 as
 * 9,7 or 4,5,7 or 7,8,A or 2,2,2,9,A. One index question in four on a hard
 * 12-16 hit/stand index is dealt as three to five cards. The total and the
 * play are the same; reading the hand is the skill.
 */
export const MULTI_CARD_RATE = 0.25;
export const MULTI_CARD_TOTALS = { min: 12, max: 16 } as const;

/**
 * A seeded 3-5 card HARD hand totalling `total` (an ace counts 1, which every
 * hard 12+ forces). Three cards most often, five rarely. null off 12-16.
 */
export function multiCardHard(
  total: number,
  rng: () => number,
  combos: ComboStats | undefined = currentComboStats(),
): Card[] | null {
  if (total < MULTI_CARD_TOTALS.min || total > MULTI_CARD_TOTALS.max) return null;
  // Note 1 (Q4): a 3-5 card combo you are slow on or miss comes back. Each
  // judged multi-card combo of this total draws with its weight above even;
  // the fresh random hand keeps weight 1. No excess: the plain draw, rng
  // untouched, so a seeded deal with no history is what it always was.
  const keys = Object.keys(combos ?? {}).filter((k) => k.startsWith(`h${total}:`) && k.split('+').length >= 3 && k.split('+').length <= 5);
  const excess = comboWeights(keys, combos).map((w) => Math.max(0, w - 1));
  if (excess.some((e) => e > 0)) {
    const i = weightedIndex(rng, [1, ...excess]);
    if (i > 0) return dealValues(comboValues(keys[i - 1]!), rng);
  }
  const u = rng();
  const n = u < 0.6 ? 3 : u < 0.9 ? 4 : 5;
  // Built card by card within the range that still lets the rest fit (each
  // later card 1-10), ten-values weighted four to one as in a shoe.
  const vals: number[] = [];
  let left = total;
  for (let k = 0; k < n - 1; k++) {
    const after = n - 1 - k;
    const lo = Math.max(1, left - 10 * after);
    const hi = Math.min(10, left - after);
    const opts: number[] = [];
    for (let v = lo; v <= hi; v++) for (let w = 0; w < (v === 10 ? 4 : 1); w++) opts.push(v);
    const v = opts[Math.floor(rng() * opts.length)]!;
    vals.push(v);
    left -= v;
  }
  vals.push(left);
  // Hard: an ace counted 11 would bust the hand (total + 10 > 21), always
  // true from 12 up.
  return noRepeats(vals.map((v) => valueCard(v, rng)));
}

/**
 * Soak 2026-12-28: no card twice in one hand -- a single deck has one ace of
 * clubs. A repeat takes the next suit its rank has free; the rng is untouched.
 */
export function noRepeats(cards: Card[]): Card[] {
  const used = new Set<string>();
  return cards.map((c) => {
    const at = SUITS.indexOf(c.suit);
    const suit = SUITS.map((_, k) => SUITS[(at + k) % 4]!).find((s) => !used.has(c.rank + s)) ?? c.suit;
    used.add(c.rank + suit);
    return suit === c.suit ? c : { ...c, suit };
  });
}

function valueCard(v: number, rng: () => number): Card {
  return {
    rank: v === 1 ? 'A' : v === 10 ? (TEN_FACES[Math.floor(rng() * TEN_FACES.length)] ?? '10') : (String(v) as Rank),
    suit: SUITS[Math.floor(rng() * SUITS.length)] ?? 's',
  };
}

function comboValues(key: string): number[] {
  return key.slice(key.indexOf(':') + 1).split('+').map(Number);
}

/** A combo's values as cards, in a shuffled order (the order is the reading skill). */
function dealValues(values: number[], rng: () => number): Card[] {
  const vals = [...values];
  for (let i = vals.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [vals[i], vals[j]] = [vals[j]!, vals[i]!];
  }
  return noRepeats(vals.map((v) => valueCard(v, rng)));
}

/** MULTI_CARD_RATE of the time, a multi-card version of hard `total`; else null. */
export function maybeMultiCard(total: number, rng: () => number): Card[] | null {
  if (total < MULTI_CARD_TOTALS.min || total > MULTI_CARD_TOTALS.max) return null;
  if (rng() >= MULTI_CARD_RATE) return null;
  return multiCardHard(total, rng);
}
