/**
 * Owner 2026-12-03 (note 5C): the trip card. One screen to glance at on the
 * floor, built from the active casino profile: the rules, the ramp, the
 * indexes that matter on those rules, and the bankroll. Pure.
 */
import type { RuleSet } from '../engine/ruleset';
import type { StrategyRules } from '../engine/ruleset';
import type { SpreadRow } from '../engine/game';
import { askedIndexSet } from './deviationQuiz';
import { signedNum } from './preTrip';

/** How many indexes the card lists (the top of the asked set, in its order). */
export const TRIP_INDEXES = 8;

export function tripRulesLine(r: RuleSet): string {
  return [
    `${r.decks} deck${r.decks === 1 ? '' : 's'}`,
    r.s17 ? 'S17' : 'H17',
    r.das ? 'DAS' : 'no DAS',
    r.ls ? 'late surrender' : 'no surrender',
    r.bj65 ? '6:5' : '3:2',
  ].join(' · ');
}

/** The ramp as "TC ≤1 1u", "TC 2 2u", …, "TC 5+ 8u". */
export function tripRamp(spread: readonly SpreadRow[]): { tc: string; units: number }[] {
  const rows = [...spread].sort((a, b) => a.minTc - b.minTc);
  return rows.map((row, i) => {
    const last = i === rows.length - 1;
    const tc = i === 0 && rows.length > 1 ? `≤${signedNum(rows[1]!.minTc - 1)}` : last && rows.length > 1 ? `${signedNum(row.minTc)}+` : signedNum(row.minTc);
    return { tc: `TC ${tc}`, units: row.units };
  });
}

export function tripIndexes(rules: StrategyRules, n = TRIP_INDEXES): string[] {
  return askedIndexSet(rules)
    .slice(0, n)
    .map((d) => d.label.replace(/; .*$/, '').replace(/TC ≥ /, '').replace(/: /, ' '));
}

export function money(n: number | undefined): string | null {
  if (n === undefined || !Number.isFinite(n) || n <= 0) return null;
  return `$${Math.round(n).toLocaleString('en-US')}`;
}
