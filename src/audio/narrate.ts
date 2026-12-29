import { MIC_STOPPED_LINE, MIC_TAP_TO_RESTART_LINE } from './micDeadCue';
import type { Card, Rank, Suit } from '../engine/cards';
import type { Action } from '../engine/deviations';
import type { GradedEvent, MistakeClass } from '../engine/grade';
import { handValue, isPair, pairRank } from '../engine/hand';
import type { Stats } from '../store/types';
import { speakableCount } from './voiceNumber';

const SUIT_NAMES: Record<Suit, string> = {
  s: 'spades',
  h: 'hearts',
  d: 'diamonds',
  c: 'clubs',
};

const RANK_NAMES: Record<Rank, string> = {
  A: 'ace',
  '2': 'two',
  '3': 'three',
  '4': 'four',
  '5': 'five',
  '6': 'six',
  '7': 'seven',
  '8': 'eight',
  '9': 'nine',
  '10': 'ten',
  J: 'jack',
  Q: 'queen',
  K: 'king',
};

// Plural rank names for "a pair of eights" style prompts.
const RANK_PLURAL: Record<Rank, string> = {
  A: 'aces',
  '2': 'twos',
  '3': 'threes',
  '4': 'fours',
  '5': 'fives',
  '6': 'sixes',
  '7': 'sevens',
  '8': 'eights',
  '9': 'nines',
  '10': 'tens',
  J: 'jacks',
  Q: 'queens',
  K: 'kings',
};

const NUMBER_WORDS: Record<number, string> = {
  0: 'zero',
  1: 'one',
  2: 'two',
  3: 'three',
  4: 'four',
  5: 'five',
  6: 'six',
  7: 'seven',
  8: 'eight',
  9: 'nine',
  10: 'ten',
  11: 'eleven',
  12: 'twelve',
  13: 'thirteen',
  14: 'fourteen',
  15: 'fifteen',
  16: 'sixteen',
  17: 'seventeen',
  18: 'eighteen',
  19: 'nineteen',
  20: 'twenty',
};

/** Speak a non-negative integer as a word, falling back to digits beyond the known range. */
export function numberWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

export function narrateRank(rank: Rank): string {
  return RANK_NAMES[rank];
}

/**
 * How much of a card is spoken. 'rank' ("queen") is what every drill and the
 * table use: suit is irrelevant to the count and roughly doubles every line.
 * 'full' ("queen of hearts") survives for the bot-action lines only.
 *
 * No default: every caller names the level, so a new call site cannot bring
 * the suits back by forgetting the argument (the Drive count check did, and
 * timed its pause on lines twice as long as the drill's).
 */
export type CardDetail = 'full' | 'rank';

export function narrateCard(card: Card, detail: CardDetail): string {
  if (detail === 'full') {
    return `${narrateRank(card.rank)} of ${SUIT_NAMES[card.suit]}`;
  }
  return narrateRank(card.rank);
}

export function narrateCards(cards: Card[], detail: CardDetail): string {
  return cards.map((card) => narrateCard(card, detail)).join(', ');
}

const DECK_WORDS: Record<number, string> = {
  0: 'zero',
  1: 'one',
  2: 'two',
  3: 'three',
  4: 'four',
  5: 'five',
  6: 'six',
  7: 'seven',
  8: 'eight',
};

/**
 * Decks remaining, spoken: "half a deck remaining", "two decks remaining",
 * "two and a half decks remaining".
 *
 * Words rather than digits because a shoe depth is always a small number with
 * at most a half on it, and "2.5" read by a synthesiser lands as "two point
 * five" -- which nobody says at a table.
 *
 * Lived in TrueCountDrillView until the produce-the-true-count drill needed
 * the same sentence for its eyes-free mode. Two copies of a spoken phrase is
 * two clip vocabularies that can drift.
 */
export function narrateDecksRemaining(decks: number): string {
  // Wave O: quarters too -- a two-deck side count snaps the last deck to
  // quarters, and 0.75 used to be read as "half a deck". Any other fraction
  // keeps the old reading (a half), as it always did.
  const whole = Math.floor(decks);
  const frac = decks - whole;
  const wholeWord = DECK_WORDS[whole] ?? String(whole);
  if (frac === 0) return `${wholeWord} ${whole === 1 ? 'deck' : 'decks'} remaining`;
  if (frac === 0.25) return whole === 0 ? 'a quarter of a deck remaining' : `${wholeWord} and a quarter decks remaining`;
  if (frac === 0.75) return whole === 0 ? 'three quarters of a deck remaining' : `${wholeWord} and three quarter decks remaining`;
  if (whole === 0) return 'half a deck remaining';
  return `${wholeWord} and a half decks remaining`;
}

/** Sentence-case a spoken fragment, so two of them can be joined. */
export function capitalizeSpoken(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function narrateTc(tc: number): string {
  if (tc === 0) return 'zero';
  if (tc > 0) return `plus ${numberWord(tc)}`;
  return `minus ${numberWord(Math.abs(tc))}`;
}

export function narrateTotal(total: number, soft: boolean): string {
  const word = numberWord(total);
  return soft ? `soft ${word}` : word;
}

export function narrateAction(action: Action): string {
  return action;
}

/**
 * Every label the answer echo can speak, and the echo itself.
 *
 * WHY THIS LIVES HERE rather than in the drill screen that says it. It used
 * to be built inline in ui/screens/Drills.tsx as `${zoneLabel(zone)}…`,
 * which put a spoken sentence somewhere `scripts/spokenPhrases.ts` cannot
 * see. The derivation only walks this module, so the echo was never in
 * `spoken-phrases.json`, never got a clip generated, and fell through the
 * cascade to live `speechSynthesis` -- a different voice, mid-drill, on every
 * single answer.
 *
 * The operator heard it and said so into the microphone (2026-09-20 log,
 * 7:16): "that previous audio was actually a different voice than the one
 * before it." The manifest confirms it: 578 clips, and no `Hit…`, no
 * `Hit.`, no bare `Hit`.
 *
 * This is the THIRD time a sentence living in a view has cost the recorded
 * voice -- the corrections and the read-backs were the first two, both
 * recorded in docs/BACKLOG.md. The rule that falls out of it: if the app can
 * SAY it, it is composed in this module, and the compiler is not what
 * enforces that -- `clipCoverage.test.ts` is.
 *
 * IT ENDS IN A FULL STOP, where the inline version trailed an ellipsis. The
 * ellipsis was prosody for live `speechSynthesis` -- a hint to trail off into
 * the verdict rather than land. A clip does not need the hint, because the
 * trailing is recorded into the audio itself; and the ellipsis actively cost
 * something, since this app's rule is that a clip IS a sentence. `…` is
 * not terminal punctuation to `splitIntoSentences`, so an echo ending in one
 * is not a sentence, and `spokenPhrases` rejects it for exactly that reason.
 * Widening the splitter to accept it would change segmentation for every
 * utterance in the app to buy back a hint nothing reads any more.
 */
export const ANSWER_ECHO_LABELS = [
  'Hit',
  'Stand',
  'Double',
  'Split',
  'Surrender',
  'Take',
  'Decline',
] as const;

export type AnswerEchoLabel = (typeof ANSWER_ECHO_LABELS)[number];

export function narrateAnswerEcho(label: string): string {
  return `${label}.`;
}

const SEAT_ORDINALS: Record<string, string> = {
  P1: 'one',
  P2: 'two',
  P3: 'three',
  P4: 'four',
  P5: 'five',
};

function narrateSeat(seatLabel: string): string {
  const ordinal = SEAT_ORDINALS[seatLabel] ?? seatLabel;
  return `Player ${ordinal}`;
}

const ACTION_VERB: Record<Action, string> = {
  hit: 'hits',
  stand: 'stands',
  double: 'doubles',
  split: 'splits',
  surrender: 'surrenders',
};

/**
 * TWO sentences, not one clause with a comma -- and that is a clip decision,
 * not a stylistic one.
 *
 * A clip is a sentence: clips.ts splits on terminal punctuation and looks each
 * piece up exactly. "Player two hits, ten of clubs." is ONE sentence, so
 * covering it would take a clip for every seat x action x card -- thirteen
 * hundred files a voice. Split, it takes twenty-five plus fifty-two, and the
 * table's most frequent utterance keeps the recorded voice instead of dropping
 * to live TTS on every bot turn (which, in a car, also drops the head unit:
 * live speech opens no media element -- see audio/mediaSession.ts).
 */
export function narrateBotAction(seatLabel: string, action: Action, card?: Card): string {
  const seat = narrateSeat(seatLabel);
  const verb = ACTION_VERB[action];
  if (card) {
    return `${seat} ${verb}. ${capitalize(narrateCard(card, 'full'))}.`;
  }
  return `${seat} ${verb}.`;
}

export function narrateDealerUp(up: Rank): string {
  return `Dealer shows ${narrateRank(up)}.`;
}

/** Spoken when the player wongs out (sits the round out). R5. */
/**
 * C-R5: the bet-miss lines (B2 #13), in clip-sized sentences. Two sentences
 * rather than one so the recorded voice can say them: "True count plus
 * three." is already a clip, so only the first sentence needed recording.
 */
export function narrateRampBets(units: number, tc: number): string {
  return `Your ramp bets ${numberWord(units)}. True count ${narrateTc(tc)}.`;
}

export function narrateRampPlays(tc: number): string {
  return `Your ramp plays. True count ${narrateTc(tc)}.`;
}

export function narrateRampSitsOut(tc: number): string {
  return `Your ramp sits out. True count ${narrateTc(tc)}.`;
}

/**
 * Wave J: the hand count a two-hand ramp called for, said after
 * `narrateRampBets` when the player opened the wrong number of hands -- the
 * stake line alone ("Your ramp bets eight") would be right about the stake and
 * silent about the miss. Its own utterance, so the recorded stake line keeps
 * its clips whether or not these two have been recorded yet.
 */
export function narrateRampHands(hands: number): string {
  return hands === 2 ? 'Two hands.' : 'One hand.';
}

/**
 * Wave J toggle rework: the In/Out toggle's new state, said on every change
 * -- by tap, voice, wheel, or a fresh shoe under "start each shoe out" -- so
 * eyes-free the player knows what the next forward press deals.
 */
export function narrateInOut(isIn: boolean): string {
  return isIn ? 'In.' : 'Out.';
}

export function narrateSitOut(): string {
  return 'Sitting out.';
}

/** Speak a settlement amount, sign-correct, with "point" for fractional values. */
function narrateAmount(net: number): string {
  const sign = net > 0 ? 'plus' : net < 0 ? 'minus' : 'plus';
  const abs = Math.abs(net);
  const whole = Math.trunc(abs);
  const frac = Math.round((abs - whole) * 10);
  const wholeWord = numberWord(whole);
  if (frac === 0) {
    return `${sign} ${wholeWord}`;
  }
  return `${sign} ${wholeWord} point ${numberWord(frac)}`;
}

export function narrateResult(
  result: 'win' | 'lose' | 'push' | 'blackjack' | 'surrender',
  net: number,
): string {
  switch (result) {
    case 'win':
      return `Win, ${narrateAmount(net)}.`;
    case 'lose':
      return `Lose, ${narrateAmount(net)}.`;
    case 'push':
      return 'Push.';
    case 'blackjack':
      return `Blackjack! ${capitalize(narrateAmount(net))}.`;
    case 'surrender':
      return `Surrender, ${narrateAmount(net)}.`;
  }
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function narrateHandResult(
  handIndex: number,
  handCount: number,
  result: 'win' | 'lose' | 'push' | 'blackjack' | 'surrender',
  net: number,
): string {
  if (handCount === 1) {
    return narrateResult(result, net);
  }
  return `Hand ${numberWord(handIndex + 1)}: ${narrateResult(result, net)}`;
}

/**
 * The opener alone distinguishes a shot-clock timeout from a wrong play, and
 * that is a deliberate minimum: it is ONE extra sentence, so the clip cascade
 * (audio/clips.ts splits on terminal punctuation and looks each piece up) covers
 * the whole timeout correction with a single new file per voice. Everything
 * after it is the same reason/expected/count the wrong-play correction already
 * says, and already has clips for.
 *
 * "Wrong." would not be false here, but it is the wrong lesson: the learner did
 * not pick the wrong play, they did not pick one, and eyes-free that distinction
 * is only available in the words.
 */
export function narrateCorrection(event: GradedEvent): string {
  if (event.correct) {
    return 'Correct.';
  }
  const opener = event.classification === 'timeout' ? 'Out of time.' : 'Wrong.';
  return `${opener} ${narrateReason(event.reason)} Correct play was ${narrateAction(event.expected as Action)}. True count was ${narrateTc(event.tc)}.`;
}

export function narrateCountPrompt(): string {
  return "What's the running count?";
}

export function narrateCountAnswer(rc: number): string {
  return `The count is ${narrateTc(rc)}.`;
}

/**
 * Wave X fix round 1: a Rewind's first line, the count it starts from -- the
 * one last answered right. The sentence the true-count drill already says
 * (narrateTcQuestion), so every value from -20 to +20 is recorded.
 */
export function narrateRewindFrom(rc: number): string {
  return `Running count ${narrateTc(rc)}.`;
}

/* ---------------------------------------------------------------- */
/* DRILL AND TABLE LINES that used to be composed inline in views.   */
/* Moved here so scripts/spokenPhrases.ts and the clip-coverage      */
/* tests can see them (docs/research/2026-10-05-sound-paths.md 2d).  */
/* ---------------------------------------------------------------- */

/**
 * The true-count drill's question. ENDS WITH A FULL STOP: the clip cascade
 * splits on terminal punctuation and every sentence must be a manifest key,
 * and "Two decks remaining" (no period) is not "Two decks remaining." -- so
 * all 492 questions fell to live TTS for want of one character.
 */
export function narrateTcQuestion(runningCount: number, decksRemaining: number): string {
  return `Running count ${narrateTc(runningCount)}. ${capitalizeSpoken(narrateDecksRemaining(decksRemaining))}.`;
}

/** The produce-the-true-count drill's second sentence. */
export const PRODUCE_TC_PROMPT = 'Produce the true count.';

/**
 * H5: Settings' "Test audio" line. Both sentences are recorded in every clip
 * voice (scripts/clipCoverage.test.ts): the button exists to check the voice
 * the car hears, and one unrecorded sentence sends the whole line to live TTS.
 */
export const TEST_AUDIO_LINE = 'Audio is working. True count plus three.';

export function narrateProduceTcPrompt(decksRemaining: number): string {
  return `${capitalizeSpoken(narrateDecksRemaining(decksRemaining))}. ${PRODUCE_TC_PROMPT}`;
}

/**
 * The flashcards wheel's self-check reveal: the answer echo, then the same
 * "Did you have it?" the quiz and mixed drills say. Was "hit. Had it?", a
 * sentence with no recording.
 */
export function narrateSelfCheckReveal(action: Action): string {
  return `${narrateAnswerEcho(capitalizeSpoken(narrateAction(action)))} ${DID_YOU_HAVE_IT}`;
}

/** Legal at the table but outside the quiz question. */
export function narrateActionNotAsked(action: Action): string {
  return `${capitalizeSpoken(narrateAction(action))} isn't part of this question.`;
}

/** Countdown mode's verdict: three short sentences, each one a clip. */
export function narrateCountdownVerdict(correct: boolean, hidden: Card, tag: number): string {
  return `${correct ? 'Correct.' : 'Wrong.'} The card left over was ${narrateCards([hidden], 'rank')}. ${speakableCount(tag)}.`;
}

/** What the table asks when a count check is due. */
export function narrateTableCountPrompt(stage: 'rc' | 'tc'): string {
  return stage === 'rc' ? narrateCountPrompt() : "What's the true count?";
}

/* ---------------------------------------------------------------- */
/* VOICE CONVERSATION (D2, docs/BACKLOG.md)                          */
/*                                                                   */
/* Every line the app says WHILE LISTENING -- the read-back it asks  */
/* you to confirm, the refusals, the "did you have it?" -- used to   */
/* be composed inline in CountDrillView, TrueCountDrillView and      */
/* Table, and so reached no clip. Clip segmentation is all-or-       */
/* nothing per utterance, so each of those fell to live TTS, and in  */
/* a car live speech opens no media element (see audio/clips.ts and  */
/* audio/mediaSession.ts) -- losing the head unit at exactly the     */
/* moment the app is asking a question and waiting for an answer.    */
/*                                                                   */
/* The backlog entry said deriving these meant importing a `.tsx`    */
/* into build tooling. That was true only because the SENTENCES      */
/* lived in the views; the one moving part, `speakableCount`, was    */
/* already in audio/voiceNumber.ts. Moving the sentences here is the */
/* whole fix -- scripts/spokenPhrases.ts derives them from this      */
/* module like everything else, and clipCoverage.test.ts holds them  */
/* against the shipped files.                                        */
/* ---------------------------------------------------------------- */

/** The count read back for confirmation: "minus 3. Correct?" */
export function narrateReadback(value: number): string {
  return `${speakableCount(value)}. Correct?`;
}

/**
 * Countdown mode asks for a Hi-Lo TAG, so a number outside -1..1 is refused.
 *
 * THREE SENTENCES, not one, and for the reason `narrateBotAction` is two: the
 * number is the only moving part, and as one sentence ("plus 3 is not a tag.")
 * it would need its own clip at every value the parser can return -- forty-odd
 * files a voice, for a line that only plays when you misspeak. Split at the
 * number, the first sentence is the SAME segment the read-back already needs
 * and the refusal costs exactly one new clip.
 */
export function narrateNotATag(value: number): string {
  return `${speakableCount(value)}. Not a tag. ${COUNTDOWN_TAG_PROMPT}`;
}

/** The refusal's middle sentence, as its own segment for the clip derivation. */
export const NOT_A_TAG = 'Not a tag.';

/**
 * The fixed conversational lines, as constants rather than inline literals.
 *
 * Not because a literal is unclear where it sits, but because a clip library
 * cannot be derived from strings scattered across three view files -- and a
 * line that drifts here without the clips being regenerated silently drops to
 * live TTS with no error anywhere. `scripts/spokenPhrases.test.ts` fails when
 * that happens, and it can only see what this module exports.
 */
export const COUNTDOWN_TAG_PROMPT = 'Plus one, zero, or minus one?';
export const CHECKPOINT_PROMPT = 'Running count so far?';
export const NO_TAG_YET = `I have no tag yet. ${COUNTDOWN_TAG_PROMPT}`;
export const NO_COUNT_YET = 'I have no count yet. What is it?';
export const NO_COUNT_YET_CHECKPOINT = `I have no count yet. ${CHECKPOINT_PROMPT}`;
export const NO_TRUE_COUNT_YET = 'I have no true count yet. What is it?';
/** The distraction's arithmetic, confirmed before it is graded like every
 *  other spoken number. Its own line rather than NO_COUNT_YET's: what is
 *  being asked for is a sum, and calling it "the count" mid-run is the one
 *  confusion this drill exists to create deliberately. */
export const NO_ANSWER_YET = 'I have no answer yet. What is it?';
export const DID_YOU_HAVE_IT = 'Did you have it?';
export const DECLINED_ANOTHER = 'Okay. Say yes when you want another.';
export const DECLINED_NEXT = 'Okay. Say yes when you want the next one.';
export const SAY_YES_AGAIN = 'Say yes to go again.';
export const SAY_YES_NEXT = 'Say yes for the next one.';

/** A19: the end of a review run, said eyes-free; recorded so it is not live TTS. */
export const REVIEW_DONE = 'Review done.';
export const ALL_DONE = 'All done.';

/** Every fixed conversational line, for the clip derivation to walk. */
export const VOICE_CONVERSATION_LINES: readonly string[] = [
  MIC_STOPPED_LINE,
  MIC_TAP_TO_RESTART_LINE,
  REVIEW_DONE,
  ALL_DONE,
  COUNTDOWN_TAG_PROMPT,
  NOT_A_TAG,
  CHECKPOINT_PROMPT,
  NO_TAG_YET,
  NO_COUNT_YET,
  NO_COUNT_YET_CHECKPOINT,
  NO_TRUE_COUNT_YET,
  NO_ANSWER_YET,
  DID_YOU_HAVE_IT,
  DECLINED_ANOTHER,
  DECLINED_NEXT,
  SAY_YES_AGAIN,
  SAY_YES_NEXT,
];

export function narrateInsuranceOffer(): string {
  return 'Insurance offered.';
}

export function narrateShuffle(): string {
  return 'Shuffling.';
}

function narrateHandTotalPhrase(cards: Card[]): string {
  if (isPair(cards)) {
    const rank = pairRank(cards)!;
    return `a pair of ${RANK_PLURAL[rank]}`;
  }
  const hv = handValue(cards);
  return narrateTotal(hv.total, hv.soft);
}

/**
 * The spoken form of a drill hand, for both prompt builders.
 *
 * SOFT non-pair hands are spoken card by card — "ace, three" rather than
 * "soft fourteen". A soft total alone forces the learner to re-derive the
 * composition that actually decides the play (A-3 vs A-7 are different rows
 * of the chart), and "soft fourteen" is the exact phrase beginners mishear as
 * a hard total. (A setting once offered the total instead; it was retired in
 * the 2026-10-05 settings cull for exactly that reason.) Hard hands and pairs
 * deliberately do NOT change:
 *  - a hard hand's play depends only on its total, so "ten, six" is more
 *    syllables for no teaching value over "sixteen";
 *  - a pair already names its own composition ("a pair of eights"), and the
 *    pair-splitting row is the one being drilled.
 * Suits are never spoken here — composition, not suit, is the whole point of
 * this phrasing, and lowercase bare rank words ("ace", "three") are also what
 * the clip manifests key on (see clips.ts's comma-split cascade), so this
 * phrasing stays clip-playable.
 */
export function narrateHandPhrase(cards: Card[]): string {
  if (!isPair(cards) && handValue(cards).soft) {
    return cards.map((card) => narrateRank(card.rank)).join(', ');
  }
  return narrateHandTotalPhrase(cards);
}

/** "Three cards." -- recorded in every clip voice (also the Variant drill's openers). */
export const CARD_COUNT_OPENERS: Readonly<Record<number, string>> = {
  3: 'Three cards.',
  4: 'Four cards.',
  5: 'Five cards.',
};

/**
 * 2026-12-28 (Jack): a hard hand of three or more cards says how many first.
 * It is spoken as its total, so "You have sixteen" alone hid why doubling and
 * surrender are off. A soft hand already reads its cards out.
 */
export function narrateHandSize(cards: Card[]): string {
  const opener = CARD_COUNT_OPENERS[cards.length];
  return opener && !handValue(cards).soft ? `${opener} ` : '';
}

export function narrateFlashcardPrompt(cards: Card[], up: Rank): string {
  return `${narrateHandSize(cards)}You have ${narrateHandPhrase(cards)}. ${narrateDealerUp(up)}`;
}

export function narrateQuizPrompt(cards: Card[] | null, up: Rank, tc: number): string {
  if (cards === null) {
    return `${narrateDealerUp(up)} ${narrateInsuranceOffer()} True count ${narrateTc(tc)}.`;
  }
  return `${narrateHandSize(cards)}You have ${narrateHandPhrase(cards)}. ${narrateDealerUp(up)} True count ${narrateTc(tc)}.`;
}

/**
 * Turn a `GradedEvent.reason` into something a voice can actually say.
 *
 * Reasons arrive in two shapes, and one of them is hostile to speech:
 *  - basic-strategy prose from strategy.ts — "Basic hit vs dealer 9";
 *  - Illustrious-18 INDEX LABELS from deviations.ts — "16 v 10: stand at
 *    TC ≥ 0", "13 v 2: stand at TC ≥ −1; hit below" (U+2212, not a hyphen),
 *    "10,10 v 5: split at TC ≥ +5", "16 v 9: stand at TC ≥ +4 (H17)".
 *
 * Those labels are written to be READ, in a table, by someone who already
 * knows the notation. Spoken raw they degrade to mush ("sixteen vee ten
 * colon..."), and — the reason this matters more than cosmetics — the clip
 * cascade in clips.ts keys on words, so a symbol-bearing string can never
 * match a pre-rendered Bella clip and silently falls back to robot-voice
 * live TTS. That happens at exactly the moment the learner most needs to
 * understand what they got wrong, and in eyes-free/driving use the spoken
 * correction is the ONLY channel they have. See docs/BACKLOG.md D2.
 *
 * Implemented as an ordered rewrite rather than a parser: the two shapes
 * share no grammar, new index labels get added by hand, and a rewrite that
 * meets an unfamiliar phrase degrades to "mostly right" instead of throwing.
 * Order matters and is load-bearing — see the comment on each step.
 */
export function narrateReason(reason: string): string {
  const trimmed = reason.trim();
  if (!trimmed) return '';

  // Strip terminal punctuation up front so step 9 can add exactly one back
  // without having to reason about what was already there.
  let s = trimmed.replace(/[.\s]+$/, '');

  // 1. Dealer-rule suffixes FIRST, while they are still bare tokens. Left
  //    alone they would reach the digit pass below and be spoken as
  //    "H seventeen".
  s = s.replace(/\s*\(H17\)/g, ', when the dealer hits soft seventeen');
  s = s.replace(/\s*\(S17\)/g, ', when the dealer stands soft seventeen');

  // 2. A pair matchup ("10,10 v 5") before the comma can be mistaken for a
  //    list separator. Backreference so only a genuine PAIR matches.
  //    NOT ^-anchored: the deviation quiz wraps labels in prose ("No index
  //    applies here — basic strategy. (near 10,10 v 5: split at ...)"), and an
  //    anchored rewrite left those to the digit pass, which said "ten,ten".
  s = s.replace(
    /(?<![\w,])(10|[AJQK2-9]),\1(?![\w,])/g,
    (_match, rank: Rank) => `a pair of ${RANK_PLURAL[rank]}`,
  );

  // 3. Both matchup spellings ("v" in index labels, "vs" in basic reasons).
  s = s.replace(/\bvs?\b/g, 'versus');

  // 4. Upcard LETTERS -> words. Two shapes reach here: the index label's
  //    "10 v A:" (now "versus A") and basic strategy's "vs dealer A" (now
  //    "versus dealer A"). Matching only the first left every basic reason
  //    against a face card speaking the bare letter — "cue", "jay", "kay" —
  //    and worse, "dealer A." is read as the article, so the upcard dropped
  //    out of the sentence entirely. That is ~5 of 13 upcards, on every table
  //    hand. Anchored on the preceding "versus" so the "A pair of..." from
  //    step 2 is untouched, and so the already-expanded H17/S17 clauses are
  //    out of reach.
  s = s.replace(
    /\bversus (dealer )?([AJQK])\b/g,
    (_match, dealer: string | undefined, rank: Rank) =>
      `versus ${dealer ?? ''}${RANK_NAMES[rank]}`,
  );

  // 5. Thresholds, before the generic digit pass, since these carry a sign
  //    and a comparison direction that the digit pass would destroy.
  //    Accepts BOTH the unicode minus deviations.ts actually writes and an
  //    ASCII hyphen, so a hand-typed label is never silently inverted.
  s = s.replace(/([≥≤])\s*([+−-]?\d+)/g, (_match, cmp: string, num: string) => {
    const value = Number(num.replace('−', '-').replace('+', ''));
    return `${narrateTc(value)} or ${cmp === '≥' ? 'higher' : 'lower'}`;
  });

  // 6. The abbreviation itself, after the thresholds have consumed their
  //    operands.
  s = s.replace(/\bTC\b/g, 'true count');

  // 7. Every remaining bare integer is a hand total or a dealer upcard.
  s = s.replace(/\b\d+\b/g, (match) => numberWord(Number(match)));

  // 8. Sentence case on the first letter, whatever it turned out to be.
  s = s.replace(/^([a-z])/, (c) => c.toUpperCase());

  // 9. Exactly one terminal stop, so the utterance lands instead of trailing.
  return `${s}.`;
}

/** Singular/plural wording pair for a countable noun. */
function pluralize(n: number, singular: string, plural: string): string {
  return n === 1 ? singular : plural;
}

const MISTAKE_SUMMARY_ORDER: Exclude<MistakeClass, 'correct'>[] = [
  'basic-error',
  'missed-deviation',
  'phantom-deviation',
  'wrong-anyway',
  'timeout',
  'self-report',
];

const MISTAKE_SUMMARY_LABELS: Record<Exclude<MistakeClass, 'correct'>, { singular: string; plural: string }> = {
  'basic-error': { singular: 'basic error', plural: 'basic errors' },
  'missed-deviation': { singular: 'missed deviation', plural: 'missed deviations' },
  'phantom-deviation': { singular: 'phantom deviation', plural: 'phantom deviations' },
  'wrong-anyway': { singular: 'wrong-anyway play', plural: 'wrong-anyway plays' },
  timeout: { singular: 'time-out', plural: 'time-outs' },
  'self-report': { singular: 'admitted miss', plural: 'admitted misses' },
};

/**
 * Speak a one-line summary: total decisions plus every nonzero mistake
 * tally, in a fixed order, with correct singular/plural wording.
 *
 * F14: it used to open "This session" while reading the lifetime blob. With
 * no range it now says "All time", which is what the tallies are. The mistake
 * tallies are undated counters, so a bounded range (Stats' picker) is read
 * from the dated, graded answers instead and says its own label.
 */
export function narrateStatsSummary(
  stats: Stats,
  range?: { label: string; right: number; total: number },
): string {
  if (range) {
    if (range.total === 0) return `${range.label}: no timed answers.`;
    const wrong = range.total - range.right;
    return `${range.label}: ${range.total} timed ${pluralize(range.total, 'answer', 'answers')}, ${
      wrong === 0 ? 'no mistakes' : `${wrong} ${pluralize(wrong, 'mistake', 'mistakes')}`
    }.`;
  }
  const decisions = Object.values(stats.mistakes).reduce((sum, n) => sum + n, 0);
  const decisionsPhrase = `${decisions} ${pluralize(decisions, 'decision', 'decisions')}`;

  const mistakeParts = MISTAKE_SUMMARY_ORDER.filter((cls) => stats.mistakes[cls] > 0).map((cls) => {
    const n = stats.mistakes[cls];
    const label = MISTAKE_SUMMARY_LABELS[cls];
    return `${n} ${pluralize(n, label.singular, label.plural)}`;
  });

  if (mistakeParts.length === 0) {
    return `All time: ${decisionsPhrase}, no mistakes.`;
  }
  return `All time: ${decisionsPhrase}, ${mistakeParts.join(', ')}.`;
}
