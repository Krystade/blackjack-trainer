/**
 * Which actions are actually available for a DRILL hand (operator item #3).
 *
 * The table already computes this: `Game.legalActionsForHand` gates the
 * ActionBar so Split is dark unless the hand is a pair. The drills did not --
 * `Drills.tsx` passed `legal: ALL_ACTIONS`, so every button was live on every
 * card, including Split on a 10,6. That is a false affordance: it offers a
 * play that cannot exist, and it costs the learner the single strongest
 * recognition cue the real table gives them for free ("this is a pair hand").
 *
 * This module is the drill-side counterpart. It is deliberately NOT the
 * engine's function: a drill hand has no game state (no split depth, no
 * post-split restrictions, no bankroll), only its cards -- two, or three to five
 * where a drill deals a multi-card hand -- so the rules collapse to something small enough to state plainly.
 *
 * INVARIANT, and the reason this is tested rather than inlined: an action may
 * only be withheld when it could never be the graded-correct answer. Greying
 * out a button that `correctPlay()` might return would make the right play
 * physically unreachable and grade the learner wrong for the UI's mistake.
 */

import type { Card, Rank } from '../engine/cards';
import type { Action } from '../engine/deviations';
import type { RuleSet, StrategyRules } from '../engine/ruleset';
import type { PlayContext } from '../engine/strategy';
import { handValue, isPair } from '../engine/hand';
import { chartLookup, upIndex } from '../engine/basicStrategy';
import { indexSetFor } from '../engine/deviations';

/**
 * #11: may a DRILL offer surrender on this hand?
 *
 * Hard hands: whenever the table offers late surrender, as before.
 *
 * Soft hands and pairs: only where the active chart actually surrenders.
 * No chart surrenders a soft hand, and the pair cells that do are a handful
 * (7,7 v 10 single deck, 8,8 v A six-deck H17, ...), so on every other pair
 * and soft hand the button was a play that could never be right. Derived from
 * the chart, not listed: `chartLookup` routes a pair to its PAIRS row first,
 * and `getChart` has already resolved Rp by DAS and stripped every R cell
 * when surrender is off. No index surrenders a soft hand. A pair cell that
 * does not split is played as its hard total (F18), so a Fab 4 surrender index
 * on that total surrenders it -- 7,7 v 10 is a 14 v 10 -- but only when the
 * rules carry surrender indices, exactly as the grader reads them.
 * legalActions.test.ts checks that across every ruleset and count rather than
 * trusting this comment.
 *
 * Drills only. At the table surrender stays a legal choice on A,2, and taking
 * it is a graded mistake rather than a dark button.
 */
function drillOffersSurrender(cards: Card[], up: Rank, rules: StrategyRules): boolean {
  if (!rules.ls) return false;
  // Soak 2026-12-28: a hand of three or more cards has drawn; surrender is gone.
  if (cards.length > 2) return false;
  const pair = isPair(cards);
  const hv = handValue(cards);
  if (!pair && !hv.soft) return true;
  const cell = chartLookup(cards, up, rules);
  if (cell === 'Rh' || cell === 'Rs' || cell === 'Rp') return true;
  if (!pair || hv.soft || cell === 'P') return false;
  // F18 (Wave A): a pair cell that does not split is played as its hard total,
  // so a surrender index on that total (7,7 v 10 is a 14 v 10) can make
  // surrender the graded answer. Read from `indexSetFor(rules)`, the set the
  // grader itself uses: every drill passes the same rules to this and to its
  // grader, so a plain RuleSet (surrender indices undefined, i.e. off) never
  // surrenders here, and neither does the grade.
  const idx = upIndex(up);
  return indexSetFor(rules).some(
    (d) => d.active && d.kind === 'surrender' && d.total === hv.total && d.up !== undefined && upIndex(d.up) === idx,
  );
}

export function drillLegalActions(cards: Card[], rules: StrategyRules, up: Rank, ctx?: PlayContext): Action[] {
  // #27: a fallback hand (three cards, or a pair with surrender off) says
  // what it has lost; anything it withholds can never be the graded answer,
  // because the grader runs `correctPlay` under the same ctx.
  if (ctx) {
    return drillLegalActions(cards, rules, up).filter(
      (a) =>
        (a !== 'double' || ctx.canDouble) &&
        (a !== 'surrender' || ctx.canSurrender) &&
        (a !== 'split' || ctx.canSplit),
    );
  }
  // Hit and stand are unconditional -- there is no two-card hand that forbids
  // either (a dealt blackjack is settled before the player ever acts, so it
  // never reaches a drill prompt).
  const actions: Action[] = ['hit', 'stand'];

  // Soak 2026-12-28: only on the first two cards. Multi-card hands (3-5 cards)
  // used to light Double, a play no table offers on them.
  if (cards.length === 2) actions.push('double');

  // The operator's motivating case. `isPair` normalizes ten-value ranks, so
  // K,Q splits exactly as the PAIRS chart row expects.
  if (isPair(cards)) actions.push('split');

  // `getChart()` runs `stripLs`, resolving every Rh/Rs cell to its fallback
  // when late surrender is off -- so with ls:false, surrender is not merely
  // discouraged, it is unreachable in the graded answer set. With it on, soft
  // hands and most pairs still never surrender (#11, see above).
  if (drillOffersSurrender(cards, up, rules)) actions.push('surrender');

  return actions;
}

/**
 * #26: the rules chip shown on every drill and quiz prompt, BEFORE the
 * answer, so "is surrender even on the table here?" is never a guess.
 *
 * It states the CONTEXT the prompt is graded under, plus one fact about the
 * hand: on a hand where the drills do not offer surrender at all (#11 greys
 * the button -- soft hands, and pairs outside the chart's few surrender
 * cells) it says "No surrender", so the chip never reads "Surrender OK" beside
 * a dark Surrender button. That leaks nothing the button does not already
 * show. Where surrender IS offered, the chip keeps the grading context, so on
 * a hard hand it does not hint whether surrender is the answer.
 *
 * - `canSurrender`: the grader's ctx says surrender is available AND the
 *   rules offer it (with `ls` off the chart has no R cells at all).
 * - `canDouble`: false only for a hand that cannot double ("No double").
 * - `hand`: the prompt's two cards and the dealer's card. Omitted only where
 *   there is no hand to judge.
 */
export function rulesChipLabels(
  ctx: { canSurrender: boolean; canDouble: boolean },
  rules: RuleSet,
  hand?: { cards: Card[]; up: Rank },
): string[] {
  const offered = hand ? drillOffersSurrender(hand.cards, hand.up, rules) : rules.ls;
  const labels = [ctx.canSurrender && rules.ls && offered ? 'Surrender OK' : 'No surrender'];
  if (!ctx.canDouble) labels.push('No double');
  return labels;
}
