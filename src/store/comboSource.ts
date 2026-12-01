import type { ComboStats } from '../drills/comboStats';

const STATS_KEY = 'bjtrainer.stats.v1';
let lastJson: string | null = null;
let cached: ComboStats | undefined;

/**
 * Note 1 (owner 2026-11-30): the per-combo tallies the hard-hand draw weighs,
 * read from the saved stats. Re-parsed only when the saved blob changed, since
 * a drill draws a hand after every answer. Undefined outside a browser or with
 * nothing saved, which leaves every draw even.
 */
export function currentComboStats(): ComboStats | undefined {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return undefined;
    const json = window.localStorage.getItem(STATS_KEY);
    if (json === lastJson) return cached;
    lastJson = json;
    const parsed = json ? (JSON.parse(json) as { comboStats?: unknown }) : null;
    const c = parsed?.comboStats;
    cached = c && typeof c === 'object' && !Array.isArray(c) ? (c as ComboStats) : undefined;
    return cached;
  } catch {
    cached = undefined;
    return undefined;
  }
}
