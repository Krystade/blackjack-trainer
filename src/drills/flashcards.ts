import type { Card, Rank } from '../engine/cards';
import { mulberry32 } from '../engine/cards';
import { basicPlay, correctPlay } from '../engine/strategy';
import type { PlayContext } from '../engine/strategy';
import { FULL_CTX, THREE_CARD_CTX, maybeFallback } from './fallbackHand';
import { chartLookup } from '../engine/basicStrategy';
import { handValue, isPair } from '../engine/hand';
import { drawCountTc } from './withCount';
import type { Action } from '../engine/deviations';
import { DEFAULT_RULES } from '../engine/ruleset';
import type { StrategyRules } from '../engine/ruleset';
import { eitherOrder, makeHardHand, maybeMultiCard } from './buildHand';
import { srQueuePick } from './spacedRepetition';
import { confusabilityWeight } from './confusability';
import type { SrDeck } from './spacedRepetition';
import { filterCellsByScopes } from './handScope';
import type { HandScope } from './handScope';

export interface Flashcard {
  /** Two cards, or (#27) three for a fallback hand. */
  cards: Card[];
  up: Rank;
  correct: Action;
  cellId: string;
  /** #27: what the hand may do. Absent = everything (a fresh two-card hand). */
  ctx?: PlayContext;
  /** #53: the true count shown and graded at. Absent = no count (TC 0). */
  tc?: number;
}

/** The ctx a flashcard is graded and offered under. */
export function flashCtx(card: Pick<Flashcard, 'ctx' | 'cards'>): PlayContext {
  // Soak 2026-12-28: a multi-card hand (no `ctx` of its own) is graded as it is
  // drawn -- double and surrender are gone. Under FULL_CTX a 3-card 16 v 8 at a
  // high count wanted a surrender that hand does not have.
  return card.ctx ?? (card.cards.length > 2 ? THREE_CARD_CTX : FULL_CTX);
}

/** #27 / #53: optional extras for a draw. All off = the draw is unchanged. */
export interface FlashOptions {
  fallbacks?: boolean;
  withCount?: boolean;
}

/**
 * Cell ID format: "hard-16-v-9", "soft-18-v-A", "pair-8-v-10"
 */
export interface Cell {
  id: string;
  cards: [Card, Card];
  up: Rank;
}

/**
 * Generate all possible flashcard cells.
 * Categories:
 * - hard: hard totals 5-19, built from two non-pair non-ace cards
 *   (4 and 20 are excluded: only constructible as pairs)
 * - soft: soft hands A+x (A with another card making soft totals 13-20)
 * - pairs: all pair ranks (A,2,3,4,5,6,7,8,9,10)
 * Universe size: (15 hard + 8 soft + 10 pair) x 10 upcards = 330 cells.
 */
export function generateAllCells(): Cell[] {
  const cells: Cell[] = [];
  const upcards: Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];

  // Helper to build a cell
  function addCell(id: string, cards: [Card, Card], up: Rank) {
    cells.push({ id, cards, up });
  }

  // Hard totals: 5-19 (aces excluded — A+x is always soft; pairs excluded).
  for (const up of upcards) {
    for (let total = 5; total <= 19; total++) {
      const hand = makeHardHand(total);
      if (hand) {
        addCell(`hard-${total}-v-${up}`, hand, up);
      }
    }
  }

  // Soft totals: A+x makes soft 13-20
  // A+2 = soft 13, A+3 = soft 14, ..., A+9 = soft 20
  for (const up of upcards) {
    for (let softTotal = 13; softTotal <= 20; softTotal++) {
      // A counts as 11, so the other card must be softTotal - 11
      const otherValue = softTotal - 11;
      if (otherValue >= 2 && otherValue <= 9) {
        // Find a card with that value
        const otherRank = otherValue === 10 ? '10' : String(otherValue) as Rank;
        addCell(
          `soft-${softTotal}-v-${up}`,
          [{ rank: 'A', suit: 's' }, { rank: otherRank, suit: 's' }],
          up,
        );
      }
    }
  }

  // Pairs: A, 2-9, 10
  const pairRanks: Rank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
  for (const up of upcards) {
    for (const rank of pairRanks) {
      addCell(`pair-${rank}-v-${up}`, [{ rank, suit: 's' }, { rank, suit: 'h' }], up);
    }
  }

  return cells;
}

/**
 * Shared by drawFlashcard (weighted, single draw) and the Mastery Challenge
 * (walks the whole filtered list) so the category->prefix mapping can never
 * drift between the two consumers.
 */
export function filterCellsByCategory<T extends { id: string }>(
  cells: T[],
  category: 'all' | 'hard' | 'soft' | 'pairs' | readonly HandScope[],
): T[] {
  // #13: a multi-select scope is a set of categories.
  if (typeof category !== 'string') return filterCellsByScopes(cells, category);
  if (category === 'all') return cells;
  if (category === 'pairs') return cells.filter((c) => c.id.startsWith('pair-'));
  return cells.filter((c) => c.id.startsWith(category + '-'));
}

/**
 * Draw the next flashcard from the specified category: the spaced-repetition
 * queue (srQueuePick, spec §3) over the scoped deck.
 *
 * @param category - 'all', 'hard', 'soft', or 'pairs', or (#13) a set of
 *   the last three
 * @param srDeck - spaced-repetition deck (cellId -> SrCard) the queue reads
 * @param now - wall-clock epoch ms, for due-ness and today's new-card count
 * @param seed - Optional seed for reproducibility
 * @param byConfusability - #52 forced follow: with probability 0.5 the cell
 *   is drawn ONLY from `previousCellId`'s confusable set (confusabilityWeight
 *   > 1, within the category), queue order within it; otherwise the whole deck.
 * @param previousCellId - The cell just answered: the look-alike anchor, and
 *   never dealt straight back while another cell can be.
 * @param rules - Optional ruleset (defaults to DEFAULT_RULES); selects the
 *   chart/deviations the correct action is graded against — additive param,
 *   omitting it preserves v1 (H17 6-deck) behavior exactly. Note: which cell
 *   is drawn depends only on category/srDeck/now/seed, never on rules.
 * @param deckWeights - B2 deck sources: when given, only cells in this map
 *   are dealt, and each one's value here (a Custom tier, or 1) weights the
 *   queue's random picks. Omitted or null = the whole scoped chart. An empty
 *   deck throws; callers check first.
 * @returns A flashcard with correct action
 */
export function drawFlashcard(
  category: 'all' | 'hard' | 'soft' | 'pairs' | readonly HandScope[],
  srDeck: SrDeck,
  now: number,
  seed?: number,
  rules: StrategyRules = DEFAULT_RULES,
  byConfusability = false,
  previousCellId: string | null = null,
  deckWeights: ReadonlyMap<string, number> | null = null,
  options: FlashOptions = {},
): Flashcard {
  const rng = mulberry32(seed ?? Date.now());

  // Generate all cells
  const allCells = generateAllCells();

  // Filter by category, then (B2) by the deck
  const scoped = filterCellsByCategory(allCells, category);
  const cells = deckWeights ? scoped.filter((c) => (deckWeights.get(c.id) ?? 0) > 0) : scoped;
  if (cells.length === 0) throw new Error('drawFlashcard: the deck has no cells in this scope');
  const weight = deckWeights ? (id: string) => deckWeights.get(id)! : undefined;

  // #52: "Follow with a look-alike" is a forced follow, not a soft bias: on
  // the coin, the queue runs over the look-alikes only. The coin is only
  // tossed when the option is on AND there is a previous cell.
  let pool = cells;
  if (byConfusability && previousCellId) {
    const followers = cells.filter((c) => confusabilityWeight(c.id, previousCellId) > 1);
    if (rng() < 0.5 && followers.length > 0) pool = followers;
  }
  // Spec §3: the minute learning steps re-show a miss, so the E2 re-deal is gone.
  const picked = srQueuePick(
    pool.map((c) => c.id),
    srDeck,
    now,
    rng,
    { previous: previousCellId, ...(weight ? { weight } : {}) },
  );
  const baseCell = pool.find((c) => c.id === picked.id)!;

  // V4-2 (docs/BACKLOG.md): the cell fixes the TOTAL; the cards that make it
  // up are drawn fresh. Hard 16 used to be 6+10 every time it was ever shown,
  // which lets a learner memorise a card pair that does not transfer to the
  // 9+7 they get dealt. The cellId is deliberately untouched -- it keys the
  // SR deck, and varying the composition must not reset anyone's schedule.
  // Wave M: a soft hand is dealt ace-first or ace-second, half each.
  const varied = baseCell.id.startsWith('hard-')
    ? makeHardHand(Number(baseCell.id.split('-')[1]), rng)
    : baseCell.id.startsWith('soft-')
      ? eitherOrder(baseCell.cards, rng)
      : null;
  const cell: Cell = varied ? { ...baseCell, cards: varied } : baseCell;

  // #27: sometimes the hand is dealt so double/surrender is gone. Draws
  // nothing from the rng when off, so the rest of the draw is unchanged.
  const fallback = maybeFallback(cell.cards, cell.up, rules, rng, options.fallbacks === true);
  // Owner 2026-11-06: a hard 12-16 the chart hits or stands is sometimes dealt
  // as three to five cards. Same total, same play (H/S cells only, so no
  // double or surrender is lost).
  const multi = fallback ? null : multiCardFor(cell, rules, rng);
  const cards = fallback ? fallback.cards : multi ?? cell.cards;
  const ctx = fallback ? fallback.ctx : multi ? THREE_CARD_CTX : FULL_CTX;

  // #53: a count to play the hand at, biased toward its index. Drawn only
  // when on, after everything else, so the rest of the draw is unchanged.
  const tc = options.withCount ? drawCountTc(cards, cell.up, ctx, rules, rng) : undefined;

  // Get correct action
  // C10: a card with no count shown is a basic-strategy question -- the chart,
  // no indices (TC 0 with indices on made 16 v 10 a stand).
  const advice = tc === undefined ? basicPlay(cards, cell.up, ctx, rules) : correctPlay(cards, cell.up, tc, ctx, rules);

  return {
    cards,
    up: cell.up,
    correct: advice.action,
    cellId: cell.id,
    ...(fallback ? { ctx } : {}),
    ...(tc !== undefined ? { tc } : {}),
  };
}

/** Owner 2026-11-06: the multi-card deal for a hard 12-16 H/S cell, or null. */
function multiCardFor(cell: { cards: Card[]; up: Rank }, rules: StrategyRules, rng: () => number): Card[] | null {
  if (isPair(cell.cards)) return null;
  const hv = handValue(cell.cards);
  if (hv.soft) return null;
  const play = chartLookup(cell.cards, cell.up, rules);
  if (play !== 'H' && play !== 'S') return null;
  return maybeMultiCard(hv.total, rng);
}
