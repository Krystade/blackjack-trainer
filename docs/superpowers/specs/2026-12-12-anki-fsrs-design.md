# Anki-matching spaced repetition (FSRS) — design

Status: approved 2026-12-12. Replaces the RV4 Leitner ladder (2026-07-30 spec) for
the flashcard deck (`bjtrainer.flashsr.v1`) and the deviation quiz deck
(`bjtrainer.quizsr.v1`). Goal: behave like Anki (v3 scheduler + FSRS, default deck
options) as closely as a binary right/wrong drill allows.

Out of scope (owner ruling): Play-table answers feeding SR or getting an undo;
multi-step or persistent undo (undo stays one step, until the next answer).

## 1. Scheduler (Anki defaults)

Use `ts-fsrs` (MIT, open-spaced-repetition, exact version pinned) for the FSRS-6
memory model with Anki's default deck options:

| Option | Value |
|---|---|
| Learning steps | 1m 10m |
| Graduating interval / easy interval | 1d / 4d (FSRS decides once graduated) |
| Relearning steps | 10m |
| Desired retention | 0.90 |
| Maximum interval | 36500 days |
| Fuzz | on (Anki `fuzz.rs` ranges; never under 2.5 d) |
| Default FSRS-6 parameters | ts-fsrs defaults |
| Next day starts at | 4am local (unchanged: `SR_DUE_HOUR`) |

- **Review-state cards are day-based** like Anki: the next due time is
  `dueAfterDays(now, intervalDays)` (4am local, calendar-day count, DST-safe).
- **Learning/relearning cards are minute-based**: due `now + step`.
- **Elapsed time** is the real time since the last review (FSRS uses it), so an
  early review gets less stability gain and a late correct one gets more. An early
  correct review never schedules shorter than the original due (Anki:
  `Good = max(elapsed*…, scheduled)`), and late reviews use the real elapsed days.
- **Same-day reviews** of review cards use FSRS-6 short-term stability; they never
  push a card that is due tomorrow to "in a few days".

### Grades (binary drill → Anki buttons)

| Answer | Rating |
|---|---|
| Wrong, timeout, self-reported miss | Again |
| Right but slow (≥ `FLUENT_MS` 4s, incl. answers over the 30s idle cap) or right after the answer was shown | Hard |
| Right and fluent (or unmeasured) | Good |

No Easy (the drill has no way to say it). The answer channel (screen / blind tap /
voice) no longer caps the interval; `channels` is still recorded for stats.
The 30s idle cap still drops the TIME from stats, but the SR grade treats an
answer over 30s as slow (Hard), not unmeasured. Index test passes its measured time.

### Required behaviours (permanent tests)

a. New card, right once today, not seen again → due tomorrow (step 10m carries over;
   shows as due next session day). Right again after the 10m step → graduates, due
   tomorrow (4am).
b. New card wrong then right → still learning (10m step); one more right → tomorrow.
c. Right today (graduated), right tomorrow → due in a few days (> 1).
d. Right twice today → due tomorrow, not later.
e. Review card due in y days: right at y−1 → next interval ≥ the originally planned
   one and grows from real elapsed; right at y+2 → longer than on-time.
f. Any undo restores the card byte-identical.

## 2. Card state and migration

`SrCard` gains: `state` ('new'|'learning'|'review'|'relearning'), `stability`,
`difficulty`, `step`, `scheduledDays`, `firstSeenAt`, `leech?`. `box` stays as a
DERIVED display bucket from `scheduledDays` (0 = learning/relearning, 1 ≤ 1d,
2 ≤ 3d, 3 ≤ 7d, 4 ≤ 14d, 5 > 14d) so badges, Stats and retention keep working.

Migration on load (idempotent, no data loss): an old Leitner card (no `state`)
becomes: box 0 → learning (or relearning if lapses > 0) at step 0, due unchanged;
box ≥ 1 → review with `stability = old interval days`, `difficulty =
clamp(5 + lapses, 1, 10)`, `scheduledDays = old interval`, due unchanged. Lapses,
reviews, paceMs, channels kept. `firstSeenAt = lastSeenAt` (unknown → old cards
never count toward today's new-card limit).

## 3. Queue (Anki v3 order)

Per deck, each draw:
1. Intraday learning/relearning cards whose due ≤ now (earliest first).
2. Due review cards (due ≤ now), sorted by due date then random, mixed evenly
   with new cards while today's new count < **20** (Anki default new/day;
   counted by `firstSeenAt` local day, 4am rollover). Reviews/day 200.
3. Learn-ahead: learning cards due within 20 minutes, if nothing above.
4. Nothing left → "All caught up" practice: draw not-due cards (soonest due
   first); answers still go through FSRS (early-review rules), like an Anki
   custom-study "review ahead" deck with rescheduling on.
Avoid the same card twice in a row when another option exists.
Drills that use `srWeight` (mastery, guided start, index test ordering) keep a
weight derived from the new state (due + overdue ratio + low stability heavier).

## 4. Leeches

At 8 lapses → `leech: true` (Anki default action: tag only), warning repeats every
4 further lapses. Shown on the result strip ("Leech — this one keeps slipping")
and in Stats' most-lapsed list. No auto-suspend.

## 5. Rule profiles

A flashcard's SR key includes the correct answer under the active rules:
`<cellId>#<actionCode>`. Profiles where the play is the same share one card; where
it differs (H17 vs S17, DAS, surrender) each answer has its own schedule.
Migration maps an old `<cellId>` key to `<cellId>#<answer under active profile>`.

## 6. Due counts

One function `srDueCounts(deck, now)` → `{ learning, review, new }` used by the
badge, Home and the review-session offer.

## 7. Undo

- Offered after every graded answer (right or wrong), except a timeout or a
  self-reported miss. Label: "Wrong tap" on a miss, "Undo" on a correct answer.
- Restores the SR card (and Stats) exactly, then re-asks that same card next,
  like Anki's undo returning you to the card.
- Eyes-free / car mode: spoken "undo" (also "scratch that") and the blind pad
  get it; spoken confirmation "Undone".
- Speed drill, Index test, Chart test get the same undo.
- One step only, cleared by the next answer (unchanged).

## 8. Concurrency

Every SR write re-reads the stored deck and replaces only the answered key, so a
stale screen or second tab can't overwrite newer cards.
