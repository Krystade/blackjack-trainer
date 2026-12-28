import { getStorage } from './persist';
import { quizSrKey } from '../drills/quizSrKey';
import type { DeviationId } from '../engine/deviations';
import type { RuleSet } from '../engine/ruleset';

/**
 * Owner 2026-12-28: the learn modes' progress, one small blob. Read fresh from
 * storage at every use and written read-modify-write, never cached.
 *
 * - `days`: per index (under its key for the rules, so H17 and S17 numbers are
 *   learned separately), the local days its number was recalled right, at most
 *   LEARNED_DAYS of them. That many different days and it is learned.
 * - `steps`: steps finished per lesson.
 */
export const LEARN_KEY = 'bjtrainer.learn.v1';

/** Right on this many different days and an index is learned. */
export const LEARNED_DAYS = 3;

export type LearnTrack = 'count' | 'tc';

export interface LearnProgress {
  days: Record<string, string[]>;
  steps: Record<string, number>;
  skipTens: boolean;
}

type IndexRules = Pick<RuleSet, 'decks' | 's17'>;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Anything unreadable reads as nothing learned; it never throws. */
export function parseLearn(raw: string | null): LearnProgress {
  const out: LearnProgress = { days: {}, steps: {}, skipTens: false };
  if (!raw) return out;
  try {
    const p: unknown = JSON.parse(raw);
    if (!isRecord(p)) return out;
    if (isRecord(p.days)) {
      for (const [k, v] of Object.entries(p.days)) {
        if (Array.isArray(v)) out.days[k] = [...new Set(v.filter((d): d is string => typeof d === 'string'))].slice(-LEARNED_DAYS);
      }
    }
    if (isRecord(p.steps)) {
      for (const [k, v] of Object.entries(p.steps)) if (typeof v === 'number' && Number.isInteger(v) && v > 0) out.steps[k] = v;
    }
    out.skipTens = p.skipTens === true;
  } catch {
    // Unreadable: start again.
  }
  return out;
}

export function loadLearn(): LearnProgress {
  try {
    return parseLearn(getStorage().getItem(LEARN_KEY));
  } catch {
    return parseLearn(null);
  }
}

function update(change: (p: LearnProgress) => LearnProgress): void {
  try {
    getStorage().setItem(LEARN_KEY, JSON.stringify(change(loadLearn())));
  } catch {
    // Blocked or full storage: the lesson still runs, it is just not remembered.
  }
}

/** The local calendar day, 'YYYY-MM-DD'. */
export function learnDay(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The days after one recall: right adds today; a miss takes the newest day back, so the index is asked again. */
export function daysAfter(days: readonly string[], correct: boolean, today: string): string[] {
  if (!correct) return days.slice(0, -1);
  return days.includes(today) ? [...days] : [...days, today].slice(-LEARNED_DAYS);
}

/**
 * Record a recalled number. `copied` (the answer was shown after a miss this
 * session) earns no day. Returns the undo, for a withdrawn answer.
 */
export function recordRecall(id: DeviationId, rules: IndexRules, correct: boolean, copied: boolean, now: number): () => void {
  if (correct && copied) return () => {};
  const key = quizSrKey(id, rules);
  const before = loadLearn().days[key] ?? [];
  const after = daysAfter(before, correct, learnDay(now));
  if (after.length === before.length) return () => {};
  const put = (days: string[]) => update((p) => ({ ...p, days: { ...p.days, [key]: days } }));
  put(after);
  return () => put([...before]);
}

export function daysFor(p: LearnProgress, id: DeviationId, rules: IndexRules): readonly string[] {
  return p.days[quizSrKey(id, rules)] ?? [];
}

/** Marks `step` (1-based) of a lesson finished; an earlier step redone changes nothing. */
export function finishStep(lesson: string, step: number): void {
  update((p) => ({ ...p, steps: { ...p.steps, [lesson]: Math.max(p.steps[lesson] ?? 0, step) } }));
}

export function setSkipTens(skipTens: boolean): void {
  update((p) => ({ ...p, skipTens }));
}
