import { Term } from '../../glossary';
import { SrBadge } from '../../components/SrBadge';
import { useEffect, useRef, useState } from 'react';
import { sayMomentAtPause } from '../../../habits/moment';
import type { Profile, Settings } from '../../../store/types';
import type { Card, Rank } from '../../../engine/cards';
import { strategyRulesFor } from '../../../store/profiles';
import {
  afterIndexAnswer,
  answerWasShown,
  drawIndexTestItem,
  indexTestItemFor,
  NEW_INDEX_SESSION,
  type IndexTestSession,
  indexTestPlayLine,
  indexTestPrompt,
  narrateIndexTestCorrection,
  narrateIndexTestPrompt,
  type IndexTestItem,
} from '../../../drills/indexTest';
import { gradeIndexTestAnswer, loadQuizSr, undoSrAnswer } from '../../../drills/gradeAnswer';
import { quizSrView } from '../../../drills/quizSrKey';
import { NOTHING_TO_UNDO_TEXT, UNDONE_TEXT, undoLabel, withdrawAnswer } from '../../wrongTap';
import type { AnswerChannel, SrDeck } from '../../../drills/spacedRepetition';
import { SCREEN_CHANNEL, VOICE_CHANNEL } from '../../../drills/spacedRepetition';
import { formatReviewPlain } from '../../../drills/srStatus';
import { signed } from '../../../drills/signed';
import { autoAdvanceDelayMs, spokenPauseFor } from '../../../drills/answerHold';
import { NumPad } from '../../components/NumPad';
import { ResultStrip } from '../../components/ResultStrip';
import { PlayingCard } from '../../components/PlayingCard';
import { handText, releaseAnswerFocus } from '../../handResult';
import { answerTooSoon } from '../../answerBounce';
import { focusSwallowsKey } from '../../keyboardFocus';
import { useAudio } from '../../../audio/useAudio';
import { cancelSpeech, speak } from '../../../audio/speech';
import { speechOptsFrom } from '../../../audio/speechOpts';
import { narrateReadback, NO_ANSWER_YET } from '../../../audio/narrate';
import { affirmsProposal, parseCountSpeech, speakableCount, COUNT_BIAS_PHRASES } from '../../../audio/voiceNumber';
import { detectVoiceSupport, VOICE_ACTIONS } from '../../../audio/voiceRecognition';
import type { VoiceAction } from '../../../audio/voiceRecognition';
import { requestWakeLock, releaseWakeLock } from '../../../audio/wakeLock';
import { useVoiceControl } from '../../useVoiceControl';
import { useWheelCommand } from '../../useWheelCommand';
import { useWheelNumber } from '../../useWheelNumber';
import { useVoiceToggle, usePushToTalk, startPushToTalk } from '../../voiceSession';
import { useEyesFreeToggle } from '../../eyesFreeSession';
import { DrillModeControls } from './DrillModeControls';
import { QuizAskSwitch } from './QuizAskSwitch';
import { InsuranceDeal, ReviewStatusLine } from './HandDrillParts';
import { DealerRows, IndexPad } from './LearnParts';
import type { Deviation } from '../../../engine/deviations';
import { afterQueueAnswer, indexReason } from '../../../drills/learnDeviations';
import './indexTest.css';
import './indexTestFit.css';
import { RungProgressLine } from './RungProgressLine';
import { DRILL_RUNG } from './rungProgress';

/** The answered item, frozen for the strip: never the live next item. */
interface IndexResult {
  id: number;
  correct: boolean;
  cards: Card[] | null;
  up: Rank;
  /** null: "Don't know". */
  answer: number | null;
  index: number;
  playLine: string;
  review: string | null;
  /** Spec 2026-12-12 §7: withdrawn, so it no longer counts anywhere. */
  undone?: boolean;
}

/** Spec §7: the last answer, while it can be withdrawn. */
interface IndexUndo {
  id: number;
  item: IndexTestItem;
  graded: ReturnType<typeof gradeIndexTestAnswer>;
  /** Puts back the index's card and this session's shown-answer memory. */
  revert: () => void;
}

/** A finite recall: a lesson's step 3, today's review or the dealer card round. */
export interface IndexLesson {
  title: string;
  devs: readonly Deviation[];
  /** Shows what is already answered against the same dealer card. */
  byDealer?: boolean;
  onDone: () => void;
}

function randomSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff);
}

/**
 * B3: the Deviation quiz's "Index test". The hand is shown and the answer is
 * the index -- a signed true count, typed, spoken or pressed out on the wheel.
 * Grades through `gradeIndexTestAnswer` (the quiz's SR deck and Stats).
 */
export function IndexTestView({
  settings,
  activeProfile,
  onBack,
  onSettingsChange,
  lesson,
}: {
  settings: Settings;
  activeProfile: Profile;
  onBack: () => void;
  onSettingsChange: (settings: Settings) => void;
  /** Owner 2026-12-28: recall exactly these numbers, each until right, then done. */
  lesson?: IndexLesson;
}) {
  const rules = strategyRulesFor(activeProfile);
  const srDeckRef = useRef<SrDeck>(loadQuizSr(rules));
  const lessonItem = (dev: Deviation) => indexTestItemFor(dev, rules, Math.random);
  const [queue, setQueueState] = useState<readonly Deviation[]>(lesson?.devs ?? []);
  const queueRef = useRef(queue);
  const setQueue = (q: readonly Deviation[]) => {
    queueRef.current = q;
    setQueueState(q);
  };
  const [missReason, setMissReason] = useState<string | null>(null);
  const [item, setItem] = useState<IndexTestItem>(() =>
    lesson ? lessonItem(lesson.devs[0]!) : drawIndexTestItem(randomSeed(), rules, srDeckRef.current, Date.now()),
  );
  const [phase, setPhase] = useState<'answering' | 'feedback'>('answering');
  const phaseRef = useRef<'answering' | 'feedback'>('answering');
  // #29: the keypad's value is the one answer state -- typed, spoken or
  // pressed out on the wheel -- so OK and "yes" submit the same thing.
  const [padValue, setPadValue] = useState('');
  const pending = /\d/.test(padValue) ? parseInt(padValue, 10) : null;
  const setPending = (v: number | null) => setPadValue(v === null ? '' : String(v));
  const [result, setResult] = useState<IndexResult | null>(null);
  // Spec §7: a ref as well, as a spoken "undo" can arrive through an older closure.
  const [undo, setUndoState] = useState<IndexUndo | null>(null);
  const undoRef = useRef<IndexUndo | null>(null);
  const setUndo = (u: IndexUndo | null) => {
    undoRef.current = u;
    setUndoState(u);
  };
  // Spec §7: the index an undo asks again is announced "Undone." first, and
  // is the next draw.
  const undonePrefixRef = useRef(false);
  const pinnedRef = useRef<IndexTestItem | null>(null);
  const resultIdRef = useRef(0);
  const correctionRef = useRef('');
  const runIdRef = useRef(0);
  const advanceTimerRef = useRef<number | null>(null);
  const promptShownAtRef = useRef(performance.now());
  // #24 (R8): what this session has answered and missed, for the draw and the review.
  const sessionRef = useRef<IndexTestSession>(NEW_INDEX_SESSION);

  const audio = useAudio(settings.audio);
  const [eyesFree, setEyesFree] = useEyesFreeToggle('deviation-quiz');
  const [voiceOn, setVoiceOn] = useVoiceToggle('deviation-quiz');
  const pushToTalkOpen = usePushToTalk();
  const [voiceSupported] = useState(() => detectVoiceSupport().api);
  const spoken = eyesFree || voiceOn;

  const say = (text: string) => speak(text, speechOptsFrom(settings.audio, { interrupt: true }));

  const clearAdvanceTimer = () => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  };
  useEffect(() => clearAdvanceTimer, []);

  useEffect(() => {
    if (!settings.audio.enabled) setEyesFree(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.audio.enabled]);

  useEffect(() => {
    if (eyesFree) void requestWakeLock();
    else void releaseWakeLock();
  }, [eyesFree]);
  useEffect(() => () => void releaseWakeLock(), []);

  // The question, said on every new item -- eyes-free or answering out loud.
  useEffect(() => {
    const undone = undonePrefixRef.current ? `${UNDONE_TEXT} ` : '';
    undonePrefixRef.current = false;
    if (spoken) say(undone + narrateIndexTestPrompt(item));
    else audio.sayFull(undone + narrateIndexTestPrompt(item));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item, eyesFree, voiceOn]);

  const wheelResetRef = useRef<() => void>(() => {});

  const next = () => {
    runIdRef.current += 1;
    clearAdvanceTimer();
    if (lesson && queueRef.current.length === 0) {
      lesson.onDone();
      return;
    }
    wheelResetRef.current();
    phaseRef.current = 'answering';
    setPhase('answering');
    setPending(null);
    setItem(pinnedRef.current ?? (lesson ? lessonItem(queueRef.current[0]!) : drawIndexTestItem(randomSeed(), rules, srDeckRef.current, Date.now(), sessionRef.current.recent)));
    pinnedRef.current = null;
    promptShownAtRef.current = performance.now();
  };

  const submit = (answer: number | null, channel: AnswerChannel = SCREEN_CHANNEL) => {
    if (phaseRef.current !== 'answering') return;
    // Review fix (c), as in the quiz: the second touch of a bounce.
    if (answerTooSoon(promptShownAtRef.current)) return;
    const now = Date.now();
    const shown = answerWasShown(sessionRef.current, item.deviationId);
    // Spec 2026-12-12 §1: the measured time grades a slow index Hard.
    const elapsedMs = performance.now() - promptShownAtRef.current;
    const graded = gradeIndexTestAnswer(item, answer, rules, now, channel, shown, elapsedMs);
    srDeckRef.current = graded.nextDeck;
    const sessionBefore = sessionRef.current;
    sessionRef.current = afterIndexAnswer(sessionRef.current, item.deviationId, graded.correct);
    const queueBefore = queueRef.current;
    if (lesson) {
      setMissReason(graded.correct ? null : indexReason(queueBefore[0]!));
      setQueue(afterQueueAnswer(queueBefore, graded.correct));
    }
    resultIdRef.current += 1;
    setUndo({
      id: resultIdRef.current,
      item,
      graded,
      revert: () => {
        srDeckRef.current = quizSrView(undoSrAnswer(graded.srUndo), rules);
        sessionRef.current = sessionBefore;
        graded.learnUndo();
        setQueue(queueBefore);
        setMissReason(null);
      },
    });
    setResult({
      id: resultIdRef.current,
      correct: graded.correct,
      cards: item.cards,
      up: item.up,
      answer,
      index: item.index,
      playLine: indexTestPlayLine(item),
      review: formatReviewPlain(graded.nextDeck[item.deviationId], now),
    });
    setPending(null);
    audio.ding(graded.correct ? 'good' : 'bad');
    if (!spoken) {
      // B1 fast advance: grade, freeze, the next item in the same handler.
      releaseAnswerFocus();
      next();
      return;
    }
    const text = narrateIndexTestCorrection(item, graded.correct);
    correctionRef.current = text;
    speak(text, speechOptsFrom(settings.audio, { interrupt: true }));
    phaseRef.current = 'feedback';
    setPhase('feedback');
    const runId = runIdRef.current;
    advanceTimerRef.current = window.setTimeout(() => {
      advanceTimerRef.current = null;
      if (runIdRef.current !== runId) return;
      next();
    }, autoAdvanceDelayMs(settings.audio.answerPauseMs, spokenPauseFor(text, settings.audio.rate) + sayMomentAtPause(settings.audio)));
  };

  const repeatPrompt = () => say(narrateIndexTestPrompt(item));

  /** Spec §7: withdraw the last answer and ask the same index again. */
  const undoLast = (): boolean => {
    const u = undoRef.current;
    if (!u) return false;
    setUndo(null);
    withdrawAnswer({ resultId: u.id, event: u.graded.event, cellBefore: u.graded.cellBefore, revert: u.revert });
    setResult((r) => (r && r.id === u.id ? { ...r, undone: true } : r));
    undonePrefixRef.current = true;
    pinnedRef.current = { ...u.item };
    next();
    return true;
  };
  const undoButton = (correct: boolean) => (
    <button type="button" className="hand-result-wrongtap" onClick={() => undoLast()}>
      {undoLabel(correct)}
    </button>
  );

  const handleBack = () => {
    cancelSpeech();
    clearAdvanceTimer();
    void releaseWakeLock();
    onBack();
  };

  /** Numbers count only while an answer is due: in feedback they are noise. */
  const onTranscript = (heard: string, offered: readonly string[] = [heard]): string | null => {
    if (phaseRef.current !== 'answering') return null;
    const readings = offered.length > 0 ? offered : [heard];
    // A7: "yes, minus three" after the readback confirms; it is not a new proposal.
    if (affirmsProposal(readings, pending)) {
      onAction('yes');
      return `confirmed ${speakableCount(pending!)}`;
    }
    let parsed: ReturnType<typeof parseCountSpeech> = null;
    for (const reading of readings) {
      parsed = parseCountSpeech(reading);
      if (parsed) break;
    }
    if (!parsed) return null;
    const value = parsed.kind === 'value' ? parsed.value : (pending ?? 0) + parsed.delta;
    // Review of A1: the standing value said again (or a fragment of its own
    // readback heard back) is not proposed and read out a second time.
    if (value === pending) return `index ${speakableCount(value)} again`;
    setPending(value);
    say(narrateReadback(value));
    return `index ${speakableCount(value)}`;
  };

  const onAction = (action: VoiceAction) => {
    if (action === 'undo') {
      if (!undoLast()) say(NOTHING_TO_UNDO_TEXT);
      return;
    }
    if (phaseRef.current === 'feedback') {
      if (action === 'yes') next();
      else if (action === 'repeat') say(correctionRef.current);
      return;
    }
    if (action === 'yes') {
      if (pending === null) say(NO_ANSWER_YET);
      else submit(pending, VOICE_CHANNEL);
    } else if (action === 'no') {
      setPending(null);
      repeatPrompt();
    } else if (action === 'repeat') {
      if (pending === null) repeatPrompt();
      else say(narrateReadback(pending));
    }
  };

  const wheelNumber = useWheelNumber({
    readback: (v) => say(narrateReadback(v)),
    commit: (v) => submit(v, VOICE_CHANNEL),
  });
  wheelResetRef.current = wheelNumber.reset;

  useWheelCommand((command) => {
    if (settings.drill.wheelMode === 'talk') {
      if (command === 'forward') {
        startPushToTalk('index-test');
        audio.ding('attention');
      } else {
        repeatPrompt();
      }
      return;
    }
    if (phaseRef.current === 'answering') {
      setPending(wheelNumber.press(command));
      return;
    }
    if (command === 'forward') next();
    else say(correctionRef.current);
  });

  const voice = useVoiceControl({
    enabled: voiceOn || pushToTalkOpen,
    onAction,
    onTranscript,
    onNotUnderstood: () => audio.ding('again'),
    // C-R4: second miss on this question repeats it; later misses alternate tone and re-ask.
    escalation: {
      promptKey: [phase, item],
      reask: () => onAction('repeat'),
    },
    biasPhrases: [...Object.keys(VOICE_ACTIONS), ...COUNT_BIAS_PHRASES],
    onListening: () => audio.dingWhenQuiet('ready'),
    context: 'index-test',
  });

  // Enter/Space go on from a correction; while answering NumPad owns the keys.
  useEffect(() => {
    if (phase !== 'feedback') return;
    const onKey = (e: KeyboardEvent) => {
      if (focusSwallowsKey(e.key)) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, item]);

  return (
    <div className="drill-screen index-test-screen">
      <div className="drill-topbar">
        <button type="button" className="drill-back-btn" onClick={handleBack}>
          Back
        </button>
        <div className="drill-heading">{lesson ? lesson.title : <><Term id="deviation">Deviation</Term> quiz</>}</div>
        {settings.audio.enabled && (
          <button type="button" className="repeat-btn" onClick={audio.replay}>
            Repeat
          </button>
        )}
      </div>

      <div className="drill-inline-controls">
        {lesson ? (
          <ReviewStatusLine text={`Recall the number · ${queue.length} to go`} />
        ) : (
          <QuizAskSwitch settings={settings} onSettingsChange={onSettingsChange} />
        )}
        <DrillModeControls
          settings={settings}
          onSettingsChange={onSettingsChange}
          eyesFree={eyesFree}
          onEyesFreeChange={(on) => {
            if (!on) clearAdvanceTimer();
            setEyesFree(on);
          }}
          voiceSupported={voiceSupported}
          voiceOn={voiceOn}
          onVoiceChange={setVoiceOn}
          voiceStatus={voice.status}
          dimOption={false}
        />
      </div>

      <div className="index-test-ask" data-testid="index-test-prompt" data-deviation-id={item.deviationId}>
        {indexTestPrompt(item)}
      </div>

      <SrBadge card={srDeckRef.current[item.deviationId]} now={Date.now()} />
      {item.cards !== null ? (
        // Dealer and hand side by side: the keypad needs the height.
        <div className="index-test-table">
          <div className="dealer-area">
            <PlayingCard card={{ rank: item.up, suit: 's' }} />
          </div>
          <div className="hands-row">
            <div className="player-hand">
              <div className="hand-cards">
                {item.cards.map((c, i) => (
                  <PlayingCard key={i} card={c} />
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <InsuranceDeal />
      )}

      {lesson?.byDealer && <DealerRows devs={lesson.devs} left={queue} current={item} />}

      <div className="message-strip">
        {result && (
          <ResultStrip
            id={result.id}
            tone={result.correct || result.undone ? 'ok' : 'miss'}
            // A right answer's Undo outlasts the fade, until the next answer (spec §7).
            keep={result.correct && undo?.id === result.id ? undoButton(result.correct) : undefined}
          >
            <div className="index-test-result" data-testid="index-test-result">
              {/* #28: two lines, not four, so a miss strip and the keypad
                  fit an 812-tall phone with its insets. */}
              {result.undone ? (
                <div className="hand-result-undone" data-testid="hand-result-undone">
                  {`Not counted: ${handText(result.cards, result.up)}`}
                </div>
              ) : result.correct ? (
                <div className="index-test-verdict">
                  {`Correct! ${handText(result.cards, result.up)} — index ${signed(result.index)}`}
                </div>
              ) : (
                // #22: "Wrong tap" ends the verdict line; its own row pushed OK under the home indicator.
                <div className="index-test-line index-test-head">
                  <span>
                    <span className="index-test-verdict">{result.answer === null ? 'Didn’t know' : 'Wrong'}</span>
                    <span className="index-test-hand">
                      {/* An insurance miss in full wrapped both lines and pushed OK under the home indicator. */}
                      {` · ${result.cards === null ? 'Insurance' : handText(result.cards, result.up)}${result.answer === null ? '' : ` · you said ${signed(result.answer)}`}`}
                    </span>
                  </span>
                  {undo?.id === result.id && undoButton(false)}
                </div>
              )}
              <div className="index-test-line">
                <span className="index-test-right-index" data-testid="index-test-right-index">
                  {`Index ${signed(result.index)}`}
                </span>
                {' · '}
                <span className="index-test-play-line" data-testid="index-test-play-line">
                  {result.cards === null ? result.playLine.replace('Take insurance', 'Take it') : result.playLine}
                </span>
              </div>
              {result.review && !spoken && <div className="index-test-review">{result.review}</div>}
            </div>
          </ResultStrip>
        )}
        {missReason && <div className="learn-reason" data-testid="learn-reason">{missReason}</div>}
        {result && !spoken && !lesson && (
          // L-3: the Home ladder rung this drill feeds. H4: not while the
          // drill is spoken -- nobody is reading it, and its line pushed OK
          // under the home indicator once the listening line was up.
          <RungProgressLine rung={DRILL_RUNG.indextest} profile={activeProfile} />
        )}
      </div>

      {phase === 'answering' && lesson ? (
        <IndexPad said={pending} onPick={(v) => submit(v)} onDontKnow={() => submit(null)} />
      ) : phase === 'answering' ? (
        <NumPad label="Index (true count)" value={padValue} onValueChange={setPadValue} onSubmit={(v) => submit(v)} onDontKnow={() => submit(null)} />
      ) : (
        <div className="action-bar">
          <button type="button" className="drill-next-btn" onClick={() => next()}>
            Next
          </button>
        </div>
      )}
    </div>
  );
}
