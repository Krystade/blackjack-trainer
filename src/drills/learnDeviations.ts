import type { Rank } from '../engine/cards';
import type { Deviation, DeviationId } from '../engine/deviations';
import type { StrategyRules } from '../engine/ruleset';
import { correctPlay } from '../engine/strategy';
import { askedIndexSet, entryCtx } from './deviationQuiz';
import { publishedIndex } from './indexDisplay';
import { indexTestItemFor, type IndexTestItem } from './indexTest';
import { signed } from './signed';
import { daysFor, learnDay, LEARNED_DAYS, type LearnProgress } from '../store/learnStore';

/**
 * Owner 2026-12-28 ("need heavier learning assistance on deviations"): the
 * deviations taught in small lessons before anything quizzes them.
 *
 * Which indexes exist, and every number, come from the profile's own set
 * (askedIndexSet). Only the grouping is written here.
 */

export type LessonId = 'first' | 'doubles' | 'low' | 'high' | 'surrender' | 'extras';

export interface Lesson {
  id: LessonId;
  name: string;
  devs: Deviation[];
}

export const LESSON_STEPS = ['See them', 'Walk the count', 'Recall the number', 'Mix them'] as const;

const PLAN: { id: LessonId; name: string; ids: readonly DeviationId[] }[] = [
  { id: 'first', name: 'First five', ids: ['ins', '16v10', '15v10', '12v3', '12v2'] },
  { id: 'doubles', name: 'Doubles', ids: ['9v2', '9v7', '10vA', '10v10', '11vA'] },
  { id: 'low', name: '12 and 13, low counts', ids: ['12v4', '13v2', '12v5', '13v3', '12v6'] },
  { id: 'high', name: 'High counts', ids: ['16v9', 'TTv6', 'TTv5'] },
];

/** The lessons under these rules, in teaching order; an empty one is left out. */
export function lessonsFor(rules: StrategyRules, skipTens = false): Lesson[] {
  const set = askedIndexSet(rules).filter((d) => !(skipTens && d.kind === 'pair10'));
  const byId = new Map(set.map((d) => [d.id, d]));
  const planned = PLAN.map((p) => ({ id: p.id, name: p.name, devs: p.ids.flatMap((id) => byId.get(id) ?? []) }));
  const named = new Set(PLAN.flatMap((p) => p.ids));
  const rest = set.filter((d) => !named.has(d.id));
  return [
    ...planned,
    { id: 'surrender' as const, name: 'Surrender', devs: rest.filter((d) => d.kind === 'surrender') },
    { id: 'extras' as const, name: 'H17 extras', devs: rest.filter((d) => d.kind !== 'surrender') },
  ].filter((l) => l.devs.length > 0);
}

export function isKnown(p: LearnProgress, id: DeviationId, rules: StrategyRules): boolean {
  return daysFor(p, id, rules).length >= LEARNED_DAYS;
}

/** The steps finished, 0 to 4. */
export function stepsDone(p: LearnProgress, lesson: LessonId): number {
  return Math.min(LESSON_STEPS.length, p.steps[lesson] ?? 0);
}

/** Taught: the lesson's numbers have been recalled once. */
export function taughtDevs(p: LearnProgress, lessons: readonly Lesson[]): Deviation[] {
  return lessons.filter((l) => stepsDone(p, l.id) >= 3).flatMap((l) => l.devs);
}

/** Taught, not learned yet, and not already recalled right today. */
export function dueToday(p: LearnProgress, lessons: readonly Lesson[], rules: StrategyRules, now: number): Deviation[] {
  const today = learnDay(now);
  return taughtDevs(p, lessons).filter((d) => {
    const days = daysFor(p, d.id, rules);
    return days.length < LEARNED_DAYS && !days.includes(today);
  });
}

/** The lesson to go on with: the first with steps left. */
export function nextLesson(p: LearnProgress, lessons: readonly Lesson[]): Lesson | null {
  return lessons.find((l) => stepsDone(p, l.id) < LESSON_STEPS.length) ?? null;
}

/** Why the play changes, in one line. */
export function indexReason(dev: Deviation): string {
  if (dev.kind === 'insurance') return 'Insurance pays when the dealer has a 10 underneath. At this count enough of the cards left are 10s.';
  if (dev.kind === 'surrender') return 'More 10s left: you bust more and the dealer makes more strong hands, so half the bet back is the better deal.';
  if (dev.kind === 'pair10') return `More 10s left: each split 10 is likely to catch another, and the dealer’s ${dev.up} busts more.`;
  if (dev.dir === 'lte') {
    return dev.kind === 'soft'
      ? `Fewer 10s left: the dealer’s ${dev.up} busts less, so keep the hand you have.`
      : `Fewer 10s left: hitting ${dev.total} busts less, and the dealer’s ${dev.up} busts less too.`;
  }
  if (dev.action === 'stand') {
    return weakUp(dev.up!)
      ? `More 10s left: hitting ${dev.total} busts more, and the dealer’s ${dev.up} busts more too.`
      : `More 10s left: hitting ${dev.total} busts more often.`;
  }
  if (dev.kind === 'soft' || dev.total! <= 8) return `More 10s left: the dealer’s ${dev.up} busts more, so get more money out.`;
  return `More 10s left: a 10 on your ${dev.total} makes ${dev.total! + 10}.`;
}

const weakUp = (up: Rank) => ['2', '3', '4', '5', '6'].includes(up);

/** A number pattern in the lesson, said only when this profile's numbers have it. */
export function lessonPattern(lesson: Lesson): string | null {
  const at = (id: DeviationId) => {
    const d = lesson.devs.find((x) => x.id === id);
    return d ? publishedIndex(d) : null;
  };
  if (lesson.id === 'first') {
    const [two, three] = [at('12v2'), at('12v3')];
    return two !== null && three !== null && two + 2 === 5 && three + 3 === 5
      ? '12 against a 2 or 3: the dealer’s card and the count add up to 5.'
      : null;
  }
  if (lesson.id === 'low') {
    const row = [at('12v4'), at('12v5'), at('12v6')];
    if (row.some((n) => n === null)) return null;
    const list = row.map((n) => signed(n!)).join(', ');
    return `12 against 4, 5, 6: ${list}. Below the number you hit; at it, you still stand.`;
  }
  if (lesson.id === 'doubles') {
    const [nine2, nine7] = [at('9v2'), at('9v7')];
    return nine2 !== null && nine7 !== null ? `9 doubles at ${signed(nine2)} against a 2 and ${signed(nine7)} against a 7.` : null;
  }
  return null;
}

/** True when the table's surrender takes this hand first, so the index is for when you can't surrender. */
export function onlyWithoutSurrender(dev: Deviation, item: IndexTestItem, rules: StrategyRules): boolean {
  if (!rules.ls || dev.kind === 'surrender' || !item.cards) return false;
  const ctx = { ...entryCtx(dev), canSurrender: true };
  return correctPlay(item.cards.slice(0, 2), item.up, item.index, ctx, rules).action === 'surrender' && item.cards.length === 2;
}

/* ---- Walk the count ---- */

export interface Walk {
  dev: Deviation;
  item: IndexTestItem;
  /** The counts asked, going up: one to three below the index, then it and one above. */
  counts: number[];
}

/** `below` varies, so the play does not always change on the same tap. */
export function makeWalk(dev: Deviation, rules: StrategyRules, rng: () => number): Walk {
  const item = indexTestItemFor(dev, rules, rng);
  const below = 1 + Math.floor(rng() * 3);
  return { dev, item, counts: Array.from({ length: below + 2 }, (_, i) => item.index - below + i) };
}

/** The ten counts drawn on the rail: −3 to +6, moved when a walk goes past an end. */
export function railCounts(counts: readonly number[]): number[] {
  const lo = Math.min(...counts);
  const hi = Math.max(...counts);
  const start = lo < -3 ? lo : hi > 6 ? hi - 9 : -3;
  return Array.from({ length: 10 }, (_, i) => start + i);
}

/* ---- Queues ---- */

/** A right answer leaves the queue; a miss comes back a few cards later. */
export const MISS_GAP = 3;
export function afterQueueAnswer<T>(queue: readonly T[], correct: boolean): T[] {
  const [head, ...rest] = queue;
  if (head === undefined) return [];
  if (correct) return rest;
  const at = Math.min(MISS_GAP, rest.length);
  return [...rest.slice(0, at), head, ...rest.slice(at)];
}

export function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** The numbers offered as answers: every index in the app, and the gaps between. */
export const INDEX_CHOICES = [-3, -2, -1, 0, 1, 2, 3, 4, 5, 6] as const;

/* ---- Dealer card round and chart ---- */

export const UPS: readonly Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];
/** Insurance is asked against an ace. */
export const upOf = (dev: Deviation): Rank => dev.up ?? 'A';

/** Every index grouped by dealer card, the cards in a random order. */
export function dealerOrder(devs: readonly Deviation[], rng: () => number): Deviation[] {
  return shuffle(UPS, rng).flatMap((up) => shuffle(devs.filter((d) => upOf(d) === up), rng));
}

export interface ChartLine {
  label: string;
  cells: (Deviation | null)[];
}

const handLabel = (d: Deviation): string =>
  d.kind === 'insurance' ? 'Ins' : d.kind === 'pair10' ? '10,10' : d.kind === 'soft' ? `A,${d.total! - 11}` : d.kind === 'surrender' ? `${d.total} sur` : String(d.total);

/** The progress chart: one line per hand, a column per dealer card. */
export function learnChart(devs: readonly Deviation[]): ChartLine[] {
  const rank = (d: Deviation) => ['hard', 'soft', 'pair10', 'surrender', 'insurance'].indexOf(d.kind) * 100 + (d.total ?? 0);
  const lines = new Map<string, Deviation[]>();
  for (const d of [...devs].sort((a, b) => rank(a) - rank(b))) lines.set(handLabel(d), [...(lines.get(handLabel(d)) ?? []), d]);
  return [...lines].map(([label, ds]) => ({ label, cells: UPS.map((up) => ds.find((d) => upOf(d) === up) ?? null) }));
}
