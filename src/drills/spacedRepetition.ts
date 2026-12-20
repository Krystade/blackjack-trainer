/**
 * The spaced-repetition scheduler for the flashcard deck (`bjtrainer.flashsr.v1`)
 * and the deviation quiz deck (`bjtrainer.quizsr.v1`): Anki's v3 scheduler with
 * FSRS-6 and Anki's default deck options (spec
 * docs/superpowers/specs/2026-12-12-anki-fsrs-design.md). It replaced the RV4
 * Leitner ladder; `box` survives only as a display bucket derived from the
 * scheduled interval, and old Leitner cards are migrated on load
 * (`migrateSrDeck`).
 *
 * The memory model (stability, difficulty, retrievability, fuzz) is ts-fsrs's
 * FSRSAlgorithm; the state machine around it is written here so review cards
 * can come due at 4am local (`dueAfterDays`) and elapsed time is counted in
 * local days with a 4am rollover, as Anki counts it.
 *
 * PURE + DETERMINISTIC: every function takes the current time as an explicit
 * `now` (epoch ms) -- nothing reads `Date.now()` here -- and fuzz is seeded by
 * the card's first-seen time and review count (Anki seeds by card id and reps),
 * so the same answer on the same card always schedules the same way.
 */

import { FSRS, generatorParameters, Rating, type FSRSState, type Grade } from 'ts-fsrs';
import { IDLE_ANSWER_MS } from './idleAnswer';
import { weightedIndex } from './weightedDraw';

export type SrState = 'new' | 'learning' | 'review' | 'relearning';

/** Keyed by `cellId` (flashcards) or `DeviationId` (deviation quiz). */
export interface SrCard {
  /**
   * Display bucket 0..MAX_BOX derived from `state` and `scheduledDays`
   * (`boxFor`): 0 while (re)learning, then 1 <= 1d, 2 <= 3d, 3 <= 7d,
   * 4 <= 14d, 5 beyond. Badges, Stats and retention rows read it.
   */
  box: number;
  /** Epoch ms the item is next due for review. */
  dueAt: number;
  /** Epoch ms of the last review. */
  lastSeenAt: number;
  /** Times a REVIEW-state card was missed -- genuine retention failures. */
  lapses: number;
  /** Total reviews (telemetry, and the fuzz seed). */
  reviews: number;
  /**
   * Smoothed answer time on CORRECT answers, in ms; absent until this item has
   * been answered correctly once against a measured clock.
   *
   * Correct answers only, deliberately: a miss is frequently a shot-clock
   * timeout or an attempt abandoned halfway, and folding those durations in
   * would measure how long the learner stared rather than how fast they can
   * recall this cell.
   */
  paceMs?: number;
  /**
   * Bitmask of the channels this item has been answered correctly through
   * (see `channelBit`). Recorded for Stats; it no longer caps the interval.
   */
  channels?: number;
  /*
   * FSRS fields. Absent only on a Leitner card written before FSRS, which
   * `migrateSrCard` fills in on load.
   */
  state?: SrState;
  /** FSRS stability: days until recall probability falls to 90%. */
  stability?: number;
  /** FSRS difficulty, 1..10. */
  difficulty?: number;
  /** Index into the (re)learning steps while (re)learning; 0 otherwise. */
  step?: number;
  /** The interval, in days, the last answer scheduled; 0 while (re)learning. */
  scheduledDays?: number;
  /** Epoch ms of the first review (a migrated card: its last review). */
  firstSeenAt?: number;
  /** Set at LEECH_LAPSES lapses (Anki's tag-only leech action). */
  leech?: boolean;
}

/**
 * HOW AN ANSWER REACHED THE APP -- the difference between knowing a cell and
 * being able to USE it.
 *
 * `eyesFree`: the question did not need looking at.
 * `handsFree`: the answer did not need touching.
 *
 * The two halves are genuinely independent, which is why they are two booleans
 * and not one difficulty rating: the ZonePad's blind five-zone tap is eyes-free
 * but hands-on, voice is both, and an ActionBar click is neither.
 */
export interface AnswerChannel {
  eyesFree: boolean;
  handsFree: boolean;
}

/** Read off the screen and tapped in -- the easiest channel, and the default. */
export const SCREEN_CHANNEL: AnswerChannel = { eyesFree: false, handsFree: false };

/** The blind five-zone pad: the screen is not being looked at, but it is being touched. */
export const BLIND_TAP_CHANNEL: AnswerChannel = { eyesFree: true, handsFree: false };

/** Spoken. The only channel that survives a steering wheel, and the hardest. */
export const VOICE_CHANNEL: AnswerChannel = { eyesFree: true, handsFree: true };

/** A stable bit per channel, so `SrCard.channels` stays one small number. */
export function channelBit(channel: AnswerChannel): number {
  return (channel.eyesFree ? 1 : 0) | (channel.handsFree ? 2 : 0);
}

export type SrDeck = Record<string, SrCard>;

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

/**
 * The display buckets' upper edges (days -> ms): box b holds review cards
 * scheduled at most BOX_INTERVALS_MS[b] away; the last box is open-ended.
 * Retention bands are edged on the same days.
 */
export const BOX_INTERVALS_MS: readonly number[] = [0, 1, 3, 7, 14, 30].map((d) => d * DAY_MS);
export const MAX_BOX = BOX_INTERVALS_MS.length - 1; // 5

/**
 * B17 / R7: a review card comes due at 4am local on the N-th CALENDAR day after
 * the one it was answered on, not N*24h to the minute. It is also Anki's "next
 * day starts at", so elapsed days roll over at the same hour (`srDay`).
 */
export const SR_DUE_HOUR = 4;

/**
 * 4am local on the `days`-th calendar day after `now`; `now` itself for 0 or
 * fewer. Built with the Date constructor so a DST change in between moves
 * nothing. Track 3 (3B): the rung re-tests share it.
 */
export function dueAfterDays(now: number, days: number): number {
  if (days <= 0) return now;
  const day = new Date(now);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days, SR_DUE_HOUR).getTime();
}

/** Anki's day number: local calendar days, turning over at SR_DUE_HOUR. DST-safe. */
function srDay(ms: number): number {
  const d = new Date(ms);
  const day = Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
  return d.getHours() < SR_DUE_HOUR ? day - 1 : day;
}

/**
 * The answer time at or above which a CORRECT answer is graded Hard, not Good.
 *
 * Recall and reconstruction are different skills, and only the first survives a
 * real table: four seconds is long enough to say a play you know and far too
 * short to walk the chart in your head.
 */
export const FLUENT_MS = 4000;

/**
 * Weight of the newest sample in `SrCard.paceMs`.
 *
 * An EWMA rather than a mean, because the interesting question is "how fast am
 * I on this cell NOW" -- a cell drilled to fluency last month should not be
 * dragged down forever by the first fumbling answers. 0.4 settles within a
 * handful of reviews while still ignoring a single distracted one.
 */
export const PACE_ALPHA = 0.4;

/* Anki's default deck options (spec §1). */
/** Learning steps, minutes. */
export const LEARNING_STEPS_MIN: readonly number[] = [1, 10];
/** Relearning steps, minutes. */
export const RELEARNING_STEPS_MIN: readonly number[] = [10];
/** Interval, days, a card leaving its learning steps on the day it was learned. */
export const GRADUATING_INTERVAL_DAYS = 1;
export const DESIRED_RETENTION = 0.9;
export const MAX_INTERVAL_DAYS = 36500;
/** Anki's leech threshold, and how many further lapses until it warns again. */
export const LEECH_LAPSES = 8;
export const LEECH_WARN_EVERY = 4;

/** Draw-weight for an unseen item — high, so new material surfaces. */
export const SR_NEW_WEIGHT = 8;
/** Draw-weight for an item scheduled ahead (not yet due) — small but non-zero,
 * so nothing starves when little is due. */
export const SR_NOT_DUE_FLOOR = 0.25;
/** Overdue-ness (days) is capped before it feeds the weight, so a months-stale
 * item can't dominate the entire draw. */
export const OVERDUE_CAP_DAYS = 30;

/* Only the memory-model methods are used; the step lists here are informational. */
const fsrs = new FSRS(
  generatorParameters({
    request_retention: DESIRED_RETENTION,
    maximum_interval: MAX_INTERVAL_DAYS,
    enable_fuzz: true,
    enable_short_term: true,
    learning_steps: ['1m', '10m'],
    relearning_steps: ['10m'],
  }),
);

/** The display bucket for a card in `state` scheduled `scheduledDays` out. */
export function boxFor(state: SrState, scheduledDays: number): number {
  if (state !== 'review') return 0;
  const b = BOX_INTERVALS_MS.findIndex((ms, i) => i > 0 && scheduledDays * DAY_MS <= ms);
  return b === -1 ? MAX_BOX : b;
}

/**
 * Bring a Leitner card (no `state`) onto FSRS, spec §2. Idempotent: a card that
 * already has a state comes back as the same object. Due date, lapses, reviews,
 * pace and channels are kept.
 */
export function migrateSrCard(card: SrCard): SrCard {
  if (card.state !== undefined) return card;
  const { learningStep: _dropped, ...kept } = card as SrCard & { learningStep?: number };
  const box = Math.max(0, Math.min(MAX_BOX, Math.round(Number(card.box)) || 0));
  const firstSeenAt = card.lastSeenAt;
  if (box === 0) {
    return { ...kept, box: 0, state: card.lapses > 0 ? 'relearning' : 'learning', step: 0, scheduledDays: 0, firstSeenAt };
  }
  const days = Math.round(BOX_INTERVALS_MS[box]! / DAY_MS);
  return {
    ...kept,
    box: boxFor('review', days),
    state: 'review',
    stability: days,
    difficulty: Math.min(10, Math.max(1, 5 + card.lapses)),
    step: 0,
    scheduledDays: days,
    firstSeenAt,
  };
}

/** `migrateSrCard` over a deck; returns the same deck when nothing needed it. */
export function migrateSrDeck(deck: SrDeck): SrDeck {
  let out: SrDeck | null = null;
  for (const [key, card] of Object.entries(deck)) {
    // Stored bytes: an entry that is not a card is left for its reader to reject.
    if (typeof card !== 'object' || card === null) continue;
    const next = migrateSrCard(card);
    if (next !== card) (out ??= { ...deck })[key] = next;
  }
  return out ?? deck;
}

/** What the caller observed about an answer beyond right-or-wrong. */
export interface ReviewContext {
  /**
   * How long the answer took, in ms. Omitted means UNMEASURED, which grades as
   * fluent. An answer over the idle cap (IDLE_ANSWER_MS) still grades as slow,
   * but its time is kept out of `paceMs`.
   */
  elapsedMs?: number;
  /** Which channel the answer came through; recorded in `channels`. */
  channel?: AnswerChannel;
  /**
   * #24 (R8): the right answer was on screen (or just spoken) after a miss of
   * this item. Correct then is a copy, not a recall, so it grades Hard.
   */
  answerShown?: boolean;
}

/** Spec §1 grade table: wrong -> Again; slow or copied -> Hard; else Good. No Easy. */
function ratingFor(correct: boolean, ctx: ReviewContext): Grade {
  if (!correct) return Rating.Again;
  const slow = ctx.elapsedMs !== undefined && ctx.elapsedMs >= FLUENT_MS;
  return slow || ctx.answerShown === true ? Rating.Hard : Rating.Good;
}

/** Anki's Hard delay for a (re)learning step, in minutes. */
function hardStepMinutes(steps: readonly number[], step: number): number {
  if (step > 0) return steps[step]!;
  return steps.length > 1 ? (steps[0]! + steps[1]!) / 2 : steps[0]! * 1.5;
}

/**
 * Apply a graded answer to an item's schedule, returning the next `SrCard`
 * (pure -- never mutates the input). Anki v3 + FSRS-6:
 *
 * - New / learning / relearning cards walk minute steps (1m 10m; relearning
 *   10m). Again restarts at step 0, Hard repeats the step, Good moves on; Good
 *   on the last step graduates to review.
 * - Review cards: Again is a lapse (relearning, 10m); Hard / Good take the FSRS
 *   interval, due at 4am on that day, Hard never beyond Good.
 * - An early correct review never schedules shorter than the interval it was
 *   given; a review on the same day as the last one never schedules further
 *   than that interval (tomorrow, for a card leaving its steps today).
 */
export function reviewCard(
  card: SrCard | undefined,
  correct: boolean,
  now: number,
  ctx: ReviewContext = {},
): SrCard {
  const prev = card === undefined ? undefined : migrateSrCard(card);
  const rating = ratingFor(correct, ctx);
  const state: SrState = prev?.state ?? 'new';
  const elapsedDays = prev === undefined ? 0 : Math.max(0, srDay(now) - srDay(prev.lastSeenAt));
  const memory: FSRSState | null =
    prev?.stability && prev.difficulty ? { stability: prev.stability, difficulty: prev.difficulty } : null;
  const firstSeenAt = prev?.firstSeenAt ?? now;
  const reviews = (prev?.reviews ?? 0) + 1;
  const prevScheduled = prev?.scheduledDays ?? 0;
  // Anki seeds review fuzz by card id and reps; a card's first-seen time is its id here.
  fsrs.seed = `${firstSeenAt}_${reviews}`;
  const memoryAfter = (g: Grade) => fsrs.next_state(memory, elapsedDays, g);

  let lapses = prev?.lapses ?? 0;
  let next: FSRSState;
  let nextState: SrState;
  let step = 0;
  let scheduledDays = 0;
  let dueAt: number;

  if (state === 'review') {
    if (rating === Rating.Again) {
      lapses += 1;
      next = memoryAfter(Rating.Again);
      nextState = 'relearning';
      dueAt = now + RELEARNING_STEPS_MIN[0]! * MINUTE_MS;
    } else {
      const hard = memoryAfter(Rating.Hard);
      const good = memoryAfter(Rating.Good);
      let hardDays: number = fsrs.next_interval(hard.stability, elapsedDays);
      let goodDays: number = fsrs.next_interval(good.stability, elapsedDays);
      hardDays = Math.min(hardDays, goodDays);
      goodDays = Math.max(goodDays, hardDays + 1);
      if (elapsedDays < prevScheduled) goodDays = Math.max(goodDays, prevScheduled);
      next = rating === Rating.Hard ? hard : good;
      scheduledDays = rating === Rating.Hard ? hardDays : goodDays;
      // Same day as the last review: never further out than the interval it already had.
      if (elapsedDays === 0) scheduledDays = Math.min(scheduledDays, Math.max(1, prevScheduled));
      nextState = 'review';
      dueAt = dueAfterDays(now, scheduledDays);
    }
  } else {
    const relearning = state === 'relearning';
    const steps = relearning ? RELEARNING_STEPS_MIN : LEARNING_STEPS_MIN;
    const at = Math.min(prev?.step ?? 0, steps.length - 1);
    next = memoryAfter(rating);
    nextState = relearning ? 'relearning' : 'learning';
    if (rating === Rating.Again) {
      dueAt = now + steps[0]! * MINUTE_MS;
    } else if (rating === Rating.Hard) {
      step = at;
      dueAt = now + hardStepMinutes(steps, at) * MINUTE_MS;
    } else if (at + 1 < steps.length) {
      step = at + 1;
      dueAt = now + steps[step]! * MINUTE_MS;
    } else {
      // Graduates: FSRS decides, except a new card learned today comes back tomorrow.
      scheduledDays =
        relearning || elapsedDays > 0 ? fsrs.next_interval(next.stability, elapsedDays) : GRADUATING_INTERVAL_DAYS;
      nextState = 'review';
      dueAt = dueAfterDays(now, scheduledDays);
    }
  }

  let paceMs = prev?.paceMs;
  let channels = prev?.channels;
  if (correct) {
    if (ctx.elapsedMs !== undefined && ctx.elapsedMs <= IDLE_ANSWER_MS) {
      paceMs = paceMs === undefined ? ctx.elapsedMs : paceMs + PACE_ALPHA * (ctx.elapsedMs - paceMs);
    }
    if (ctx.channel) channels = (channels ?? 0) | channelBit(ctx.channel);
  }
  const leech = prev?.leech === true || lapses >= LEECH_LAPSES;

  return {
    box: boxFor(nextState, scheduledDays),
    dueAt,
    lastSeenAt: now,
    lapses,
    reviews,
    ...(paceMs === undefined ? {} : { paceMs }),
    ...(channels === undefined ? {} : { channels }),
    state: nextState,
    stability: next.stability,
    difficulty: next.difficulty,
    step,
    scheduledDays,
    firstSeenAt,
    ...(leech ? { leech } : {}),
  };
}

/**
 * Spec §4: this answer made the card a leech, or lapsed it another
 * LEECH_WARN_EVERY times since -- the moments Anki warns. `prev` is the card
 * before the answer, `next` after it.
 */
export function leechWarning(prev: SrCard | undefined, next: SrCard | undefined): boolean {
  if (!next || next.lapses <= (prev?.lapses ?? 0) || next.lapses < LEECH_LAPSES) return false;
  return (next.lapses - LEECH_LAPSES) % LEECH_WARN_EVERY === 0;
}

/** The result-strip line for a leech warning. */
export const LEECH_TEXT = 'Leech — this one keeps slipping';

/** True when an item should be drawn now: unseen items are always due; a seen
 * item is due once `now` reaches its `dueAt`. */
export function isDue(card: SrCard | undefined, now: number): boolean {
  if (!card) return true;
  return now >= card.dueAt;
}

/**
 * True when reviewing this item NOW is a genuine RETENTION test: a review-state
 * card (it has left its learning steps), due, and at least one day since it was
 * last seen -- not a repeat seconds later. Retention telemetry records only these.
 */
export function isGapReview(card: SrCard | undefined, now: number): boolean {
  if (!card) return false;
  const c = migrateSrCard(card);
  return c.state === 'review' && now >= c.dueAt && srDay(now) - srDay(c.lastSeenAt) >= 1;
}

/**
 * Draw weight for an item, feeding the existing `weightedIndex` selection.
 * Ordering by design: unseen (SR_NEW_WEIGHT) ≥ due-and-overdue-low-box >
 * due-just-now-high-box ≥ 1 > not-due (SR_NOT_DUE_FLOOR). More overdue and
 * lower-box (shorter interval, needs more work) ⇒ heavier.
 */
export function srWeight(card: SrCard | undefined, now: number): number {
  if (!card) return SR_NEW_WEIGHT;
  if (now >= card.dueAt) {
    const overdueDays = Math.min((now - card.dueAt) / DAY_MS, OVERDUE_CAP_DAYS);
    return 1 + overdueDays + (MAX_BOX - card.box);
  }
  // Spec §3: a (re)learning step inside the learn-ahead window is low-stability work, not "scheduled ahead".
  if (card.state !== 'review' && card.dueAt - now <= LEARN_AHEAD_MS) return 1;
  return SR_NOT_DUE_FLOOR;
}

/* ---- Spec §3 / §6: the queue and the due counts ---- */

/** Anki's default new cards per day, per deck. */
export const NEW_PER_DAY = 20;
/** Anki's learn-ahead limit: a learning card due this soon is shown when nothing else is. */
export const LEARN_AHEAD_MS = 20 * MINUTE_MS;

/** Where a queue pick came from; 'practice' is the "all caught up" review-ahead. */
export type SrQueueTier = 'learning' | 'review' | 'new' | 'ahead' | 'practice';

/** A stored entry as a card, or undefined (unseen) for one that is not a card. */
function cardIn(deck: SrDeck, id: string): SrCard | undefined {
  const c = Object.prototype.hasOwnProperty.call(deck, id) ? deck[id] : undefined;
  if (typeof c !== 'object' || c === null || !Number.isFinite(c.dueAt)) return undefined;
  return migrateSrCard(c);
}

/** Cards first seen on today's SR day (4am rollover) -- today's new cards. */
function newSeenToday(deck: SrDeck, now: number): number {
  const today = srDay(now);
  let n = 0;
  for (const c of Object.values(deck)) {
    if (typeof c === 'object' && c !== null && Number.isFinite(c.firstSeenAt) && srDay(c.firstSeenAt!) === today) n++;
  }
  return n;
}

/** Cards seen before today and answered again today -- today's reviews, for the new/review mix. */
function reviewedToday(deck: SrDeck, now: number): number {
  const today = srDay(now);
  let n = 0;
  for (const c of Object.values(deck)) {
    if (typeof c !== 'object' || c === null || !Number.isFinite(c.lastSeenAt)) continue;
    const first = Number.isFinite(c.firstSeenAt) ? c.firstSeenAt! : c.lastSeenAt;
    if (srDay(c.lastSeenAt) === today && srDay(first) < today) n++;
  }
  return n;
}

/** How many more new cards today allows. */
export function srNewAllowance(deck: SrDeck, now: number): number {
  return Math.max(0, NEW_PER_DAY - newSeenToday(deck, now));
}

interface PoolSplit {
  /** (Re)learning, due now, earliest first. */
  learning: string[];
  /** Review state, due now. */
  review: string[];
  /** (Re)learning, due within LEARN_AHEAD_MS, earliest first. */
  ahead: string[];
  unseen: string[];
  seen: string[];
}

function splitPool(ids: readonly string[], deck: SrDeck, now: number): PoolSplit {
  const out: PoolSplit = { learning: [], review: [], ahead: [], unseen: [], seen: [] };
  for (const id of ids) {
    const c = cardIn(deck, id);
    if (!c) {
      out.unseen.push(id);
      continue;
    }
    out.seen.push(id);
    if (c.state === 'review') {
      if (c.dueAt <= now) out.review.push(id);
    } else if (c.dueAt <= now) out.learning.push(id);
    else if (c.dueAt <= now + LEARN_AHEAD_MS) out.ahead.push(id);
  }
  const byDue = (a: string, b: string) => deck[a]!.dueAt - deck[b]!.dueAt;
  out.learning.sort(byDue);
  out.ahead.sort(byDue);
  return out;
}

export interface SrDueCounts {
  /** (Re)learning cards due now. */
  learning: number;
  /** Review cards due now. */
  review: number;
  /** New cards on offer today: min(today's remaining allowance, unseen in the pool). */
  new: number;
}

/** The due ids behind `srDueCounts`, sorted. Home's review offer hands these over. */
export function srDueIds(deck: SrDeck, now: number, pool?: readonly string[]): { learning: string[]; review: string[] } {
  const split = splitPool(pool ?? Object.keys(deck ?? {}), deck ?? {}, now);
  return { learning: [...split.learning].sort(), review: split.review.sort() };
}

/**
 * Spec §6: Anki's three numbers for `deck`, over `opts.pool` (the ids the
 * drill can deal; default the deck's own keys, which has no unseen ids).
 * The flashcard badge, Home and the review-session offer all read this.
 */
export function srDueCounts(deck: SrDeck, now: number, opts: { pool?: readonly string[] } = {}): SrDueCounts {
  const split = splitPool(opts.pool ?? Object.keys(deck ?? {}), deck ?? {}, now);
  return {
    learning: split.learning.length,
    review: split.review.length,
    new: Math.min(srNewAllowance(deck ?? {}, now), split.unseen.length),
  };
}

export interface SrQueueOptions {
  /** The item just answered: not dealt straight back while anything else can be. */
  previous?: string | null;
  /** A draw weight per id (a Custom deck's tiers) for the random picks; default 1. */
  weight?: (id: string) => number;
}

/**
 * Spec §3, Anki v3's queue, for one draw from `ids` (non-empty):
 * 1. (re)learning cards due now, earliest first;
 * 2. due reviews (earliest due day first, random within a day) mixed evenly
 *    with new cards while today's new count is under NEW_PER_DAY;
 * 3. learning cards due within LEARN_AHEAD_MS;
 * 4. "all caught up": review ahead -- seen cards not yet seen today, soonest
 *    due day first, the least recently seen within a day; then the least
 *    recently seen (unseen ones only if nothing is seen).
 */
export function srQueuePick(
  ids: readonly string[],
  deck: SrDeck,
  now: number,
  rng: () => number,
  opts: SrQueueOptions = {},
): { id: string; tier: SrQueueTier } {
  if (ids.length === 0) throw new Error('srQueuePick: nothing to draw from');
  const prev = opts.previous ?? null;
  const others = prev === null ? ids : ids.filter((id) => id !== prev);
  const cands = others.length > 0 ? others : ids;
  const split = splitPool(cands, deck, now);
  const weighted = (pool: readonly string[]) =>
    pool[weightedIndex(rng, pool.map((id) => (opts.weight ? opts.weight(id) : 1)))]!;

  if (split.learning.length > 0) return { id: split.learning[0]!, tier: 'learning' };

  const newCount = Math.min(srNewAllowance(deck, now), split.unseen.length);
  const reviews = split.review;
  if (reviews.length > 0 || newCount > 0) {
    let takeNew = reviews.length === 0;
    if (!takeNew && newCount > 0) {
      // Even mix: deal whichever kind is further behind its share of today's total.
      const newDone = newSeenToday(deck, now);
      const revDone = reviewedToday(deck, now);
      takeNew = (newDone + 1) / (newDone + newCount) < (revDone + 1) / (revDone + reviews.length);
    }
    if (takeNew) return { id: weighted(split.unseen), tier: 'new' };
    const firstDay = Math.min(...reviews.map((id) => srDay(deck[id]!.dueAt)));
    const day = reviews.filter((id) => srDay(deck[id]!.dueAt) === firstDay);
    return { id: weighted(day), tier: 'review' };
  }

  if (split.ahead.length > 0) return { id: split.ahead[0]!, tier: 'ahead' };

  if (split.seen.length === 0) return { id: weighted(split.unseen), tier: 'practice' };
  // Like an Anki review-ahead deck, which holds each card once: cards not yet
  // seen today go first, soonest due day first. Ordering by due day alone
  // looped forever on 2026-12-19: an early answer moves a card's due date only
  // a day or two out, so the same soonest pair stayed soonest. Once every card
  // has been seen today, the least recently seen comes next, a round robin.
  const today = srDay(now);
  const seenToday = (id: string) => srDay(deck[id]!.lastSeenAt) === today;
  const order = (a: string, b: string) => {
    const ta = seenToday(a);
    const tb = seenToday(b);
    if (ta !== tb) return ta ? 1 : -1;
    const byDay = ta ? 0 : srDay(deck[a]!.dueAt) - srDay(deck[b]!.dueAt);
    return byDay || deck[a]!.lastSeenAt - deck[b]!.lastSeenAt;
  };
  return { id: [...split.seen].sort(order)[0]!, tier: 'practice' };
}

/** Nothing in `ids` is due, learnable ahead or new today: the drill is reviewing ahead. */
export function srCaughtUp(ids: readonly string[], deck: SrDeck, now: number): boolean {
  return ids.length > 0 && srQueuePick(ids, deck, now, () => 0).tier === 'practice';
}

/** What the drill says once when it runs out of due cards. */
export const CAUGHT_UP_TEXT = 'All caught up';

/**
 * #22 "Wrong tap": put one item's schedule back to what it was before the
 * answer that is being withdrawn. `prev` is the card as it stood before
 * `reviewCard` ran; `undefined` means the item had never been reviewed, so it
 * leaves the deck entirely and is drawn as new again. Pure; the input deck is
 * not mutated.
 */
export function restoreSrCard(deck: SrDeck, key: string, prev: SrCard | undefined): SrDeck {
  const next = { ...deck };
  if (prev === undefined) delete next[key];
  else next[key] = prev;
  return next;
}
