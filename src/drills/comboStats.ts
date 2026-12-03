/**
 * Owner 2026-11-30 (note 1): the same total is not equally easy in every
 * combination -- 10+5 reads as 15 at a glance, 8+7 has to be added. Every
 * graded HARD hand is tallied by its cards ("h15:7+8"), across all up cards
 * (the play of a hard total does not depend on the cards, so pooling the up
 * cards learns about ten times faster), and the drills deal the combos you are
 * slow on or miss more often. Learned from the answers alone: nothing here is
 * a guess about which combos are hard.
 *
 * Pure: callers load and save the tallies (store/stats.ts writes them in
 * applyEvents; buildHand.ts reads them through `comboWeightsFor`).
 */
import type { Card } from '../engine/cards';
import { rankValue } from '../engine/cards';
import { handValue } from '../engine/hand';

/** The last answers kept per combo, oldest first, '1' right and '0' wrong. */
export const COMBO_WINDOW = 30;
/** A combo needs this many answers before it is judged at all. */
export const COMBO_MIN_ANSWERS = 10;
/** Smoothing for the correct-answer pace. */
const PACE_ALPHA = 0.2;
/** Answer times past this are a distraction, not a reading time. */
const PACE_CAP_MS = 15_000;
/** Weights stay within these bounds so no combo ever disappears or dominates. */
export const WEIGHT_MIN = 0.5;
export const WEIGHT_MAX = 4;

export interface ComboTally {
  recent: string;
  /** Smoothed time on correct answers, ms; absent until one was timed. */
  paceMs?: number;
  n: number;
}

export type ComboStats = Record<string, ComboTally>;

/**
 * The combo key of a hard hand: "h15:7+8", values sorted, every ten-value
 * card a 10, an ace a 1. Null for a soft hand, a pair, or a one-card hand.
 */
export function comboKey(cards: readonly Card[]): string | null {
  if (cards.length < 2) return null;
  const v = handValue([...cards]);
  if (v.soft || v.total > 21) return null;
  if (cards.length === 2 && rankValue(cards[0]!.rank) === rankValue(cards[1]!.rank)) return null;
  const values = cards.map((c) => (c.rank === 'A' ? 1 : rankValue(c.rank))).sort((a, b) => a - b);
  return `h${v.total}:${values.join('+')}`;
}

/** The hard total a key is for. */
export function comboTotal(key: string): number {
  return Number(key.slice(1, key.indexOf(':')));
}

/** The cards part of a key, as the player reads it: "8 + 7". */
export function comboLabel(key: string): string {
  return key
    .slice(key.indexOf(':') + 1)
    .split('+')
    .map((v) => (v === '1' ? 'A' : v))
    .reverse()
    .join(' + ');
}

export function recordCombo(t: ComboTally | undefined, correct: boolean, elapsedMs: number | undefined): ComboTally {
  const recent = ((t?.recent ?? '') + (correct ? '1' : '0')).slice(-COMBO_WINDOW);
  let paceMs = t?.paceMs;
  if (correct && typeof elapsedMs === 'number' && Number.isFinite(elapsedMs) && elapsedMs > 0) {
    const ms = Math.min(elapsedMs, PACE_CAP_MS);
    paceMs = paceMs === undefined ? ms : paceMs + PACE_ALPHA * (ms - paceMs);
  }
  return { recent, n: (t?.n ?? 0) + 1, ...(paceMs !== undefined ? { paceMs: Math.round(paceMs) } : {}) };
}

export function missRate(t: ComboTally): number {
  if (t.recent.length === 0) return 0;
  let wrong = 0;
  for (const ch of t.recent) if (ch === '0') wrong += 1;
  return wrong / t.recent.length;
}

function judged(t: ComboTally | undefined): t is ComboTally {
  return !!t && t.n >= COMBO_MIN_ANSWERS;
}

/**
 * How much harder a combo is than its siblings (the other combos of the same
 * total with enough answers): its miss rate above theirs, plus how much slower
 * it is, as a fraction of their pace. 0 when it is no harder, or when there is
 * nothing judged to compare it with.
 */
export function comboDifficulty(key: string, stats: ComboStats | undefined): number {
  const t = stats?.[key];
  if (!stats || !judged(t)) return 0;
  const total = comboTotal(key);
  const sibs = Object.entries(stats).filter(([k, s]) => k !== key && judged(s) && comboTotal(k) === total).map(([, s]) => s);
  if (sibs.length === 0) return 0;
  const sibMiss = sibs.reduce((a, s) => a + missRate(s), 0) / sibs.length;
  const paced = sibs.filter((s) => s.paceMs !== undefined);
  const sibPace = paced.length > 0 ? paced.reduce((a, s) => a + s.paceMs!, 0) / paced.length : undefined;
  const missPart = Math.max(0, missRate(t) - sibMiss);
  const pacePart = t.paceMs !== undefined && sibPace ? Math.max(0, t.paceMs / sibPace - 1) : 0;
  return missPart * 4 + pacePart;
}

/** The draw weight of each key: 1 for an even share, more for a harder combo. */
export function comboWeights(keys: readonly string[], stats: ComboStats | undefined): number[] {
  return keys.map((k) => Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, 1 + 2 * comboDifficulty(k, stats))));
}

export interface ComboRow {
  key: string;
  label: string;
  missRate: number;
  paceMs?: number;
  n: number;
  hard: boolean;
}

/**
 * Stats' "Hardest combos": totals that have two or more judged combos and a
 * clear hard one, hardest total first, each total's combos hardest first.
 */
export function hardestCombos(stats: ComboStats | undefined, maxTotals = 6): { total: number; rows: ComboRow[] }[] {
  if (!stats) return [];
  const byTotal = new Map<number, string[]>();
  for (const [k, t] of Object.entries(stats)) {
    if (!judged(t)) continue;
    const total = comboTotal(k);
    byTotal.set(total, [...(byTotal.get(total) ?? []), k]);
  }
  const groups: { total: number; top: number; rows: ComboRow[] }[] = [];
  for (const [total, keys] of byTotal) {
    if (keys.length < 2) continue;
    const scored = keys.map((k) => ({ k, d: comboDifficulty(k, stats) })).sort((a, b) => b.d - a.d);
    if (scored[0]!.d < HARD_THRESHOLD) continue;
    groups.push({
      total,
      top: scored[0]!.d,
      rows: scored.map(({ k, d }) => {
        const t = stats[k]!;
        return { key: k, label: comboLabel(k), missRate: missRate(t), paceMs: t.paceMs, n: t.n, hard: d >= HARD_THRESHOLD };
      }),
    });
  }
  return groups.sort((a, b) => b.top - a.top).slice(0, maxTotals).map(({ total, rows }) => ({ total, rows }));
}

/** A combo this much harder than its siblings is called out (25% slower, or ~6 points more misses). */
export const HARD_THRESHOLD = 0.25;

/**
 * The drill's one-line note after an answer on a combo that is clearly harder
 * than the total's others: "8 + 7 is your slow 15. You take 0.9 s on 10 + 5."
 * Null when it is not, or not judged yet.
 */
export function comboNote(key: string | null, stats: ComboStats | undefined): string | null {
  if (!key || !stats || comboDifficulty(key, stats) < HARD_THRESHOLD) return null;
  const t = stats[key]!;
  const total = comboTotal(key);
  const sibs = Object.entries(stats)
    .filter(([k, s]) => k !== key && judged(s) && comboTotal(k) === total)
    .sort((a, b) => comboDifficulty(a[0], stats) - comboDifficulty(b[0], stats));
  const [easyKey, easy] = sibs[0]!;
  const slower = t.paceMs !== undefined && easy.paceMs !== undefined && t.paceMs > easy.paceMs * (1 + HARD_THRESHOLD);
  if (slower) {
    return `${comboLabel(key)} is your slow ${total}. You take ${(easy.paceMs! / 1000).toFixed(1)} s on ${comboLabel(easyKey)}.`;
  }
  return `${comboLabel(key)} is your shakiest ${total}: ${Math.round((1 - missRate(t)) * 100)}% right, ${Math.round((1 - missRate(easy)) * 100)}% on ${comboLabel(easyKey)}.`;
}

/** A right answer this slow, against the total's quickest judged combo, earns the note. */
export function comboSlowAnswer(key: string, elapsedMs: number | undefined, stats: ComboStats): boolean {
  if (typeof elapsedMs !== 'number') return false;
  const total = comboTotal(key);
  const paces = Object.entries(stats)
    .filter(([k, s]) => k !== key && judged(s) && comboTotal(k) === total && s.paceMs !== undefined)
    .map(([, s]) => s.paceMs!);
  if (paces.length === 0) return false;
  return elapsedMs > Math.min(...paces) * (1 + HARD_THRESHOLD);
}

/**
 * The inverse of recordCombo for a "Wrong tap" (store/undoEvent.ts). The
 * window and count are exact; the pace is un-smoothed (to within a rounding
 * millisecond), and dropped when the undone answer was its only timed one.
 * Undefined when the tally is back to nothing.
 */
export function comboUndone(t: ComboTally | undefined, correct: boolean, elapsedMs: number | undefined): ComboTally | undefined {
  if (!t || t.n <= 1) return undefined;
  const recent = t.recent.slice(0, -1);
  let paceMs = t.paceMs;
  if (correct && paceMs !== undefined && typeof elapsedMs === 'number' && Number.isFinite(elapsedMs) && elapsedMs > 0) {
    const ms = Math.min(elapsedMs, PACE_CAP_MS);
    const allSeen = t.n <= COMBO_WINDOW;
    if (allSeen && !recent.includes('1')) paceMs = undefined;
    else paceMs = Math.max(1, (paceMs - PACE_ALPHA * ms) / (1 - PACE_ALPHA));
  }
  return { recent, n: t.n - 1, ...(paceMs !== undefined ? { paceMs: Math.round(paceMs) } : {}) };
}
