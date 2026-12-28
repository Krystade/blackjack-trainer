import { Term } from '../../glossary';
import { CountWeighting } from './CountWeighting';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DrillIntroCard } from './DrillIntroCard';
import { TRUECOUNT_INTRO_KEY, useDrillIntro } from './useDrillIntro';
import { trueCountExample } from '../../../drills/workedExamples';
import { sayMomentAtPause } from '../../../habits/moment';
import type { Profile, Settings } from '../../../store/types';
import { makeTrueCountQuestion, trueCountDrillDepths } from '../../../drills/trueCountDrill';
import { DEFAULT_TC_ROUNDING } from '../../../engine/count';
import type { TcRounding } from '../../../engine/count';
import { gradeTcConversion, tcWorking, tcConventionNote, signedTc, tcAnswer, tcWrongLead } from '../../../drills/tcFeedback';
import { signed } from '../../../drills/signed';
import { ResultStrip } from '../../components/ResultStrip';
import { answerTooSoon } from '../../answerBounce';
import './tcResultStrip.css';
import type { TrueCountQuestion } from '../../../drills/trueCountDrill';
import { NumPad } from '../../components/NumPad';
import { Stepper } from '../Settings';
import { useAudio } from '../../../audio/useAudio';
import { speak, getLastSpoken } from '../../../audio/speech';
import { speechOptsFrom } from '../../../audio/speechOpts';
import { answerPauseDelayMs, nextQuestionDelayMs } from '../../../audio/answerPause';
import { requestWakeLock, releaseWakeLock } from '../../../audio/wakeLock';
import {
  narrateTc,
  narrateReadback,
  narrateTcQuestion as narrateTcQuestionSentence,
  NO_TRUE_COUNT_YET,
  DID_YOU_HAVE_IT,
  DECLINED_NEXT,
  SAY_YES_NEXT,
} from '../../../audio/narrate';
import { loadStats, saveStats } from '../../../store/persist';
import { enableAudioNow } from '../../audioGate';
import { useVoiceControl } from '../../useVoiceControl';
import { useWheelCommand } from '../../useWheelCommand';
import { useWheelNumber } from '../../useWheelNumber';
import { detectVoiceSupport, VOICE_ACTIONS } from '../../../audio/voiceRecognition';
import type { VoiceAction } from '../../../audio/voiceRecognition';
import { affirmsProposal, parseCountSpeech, speakableCount, COUNT_BIAS_PHRASES } from '../../../audio/voiceNumber';
import { VoiceStatusBar } from '../../components/VoiceStatusBar';
import { useVoiceToggle, usePushToTalk, startPushToTalk } from '../../voiceSession';
import { useEyesFreeSetup, useEyesFreeToggle } from '../../eyesFreeSession';
import { DrillPrimaryBar } from '../../components/DrillPrimaryBar';
import { NextRunPanel } from '../../components/NextRunPanel';
import { RungProgressLine } from './RungProgressLine';
import { DRILL_RUNG } from './rungProgress';

function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000_000);
}

/** Wave A: a real minus sign (U+2212); 0 reads "+0" here, as before. */
function formatSigned(n: number): string {
  return signed(n, { plusZero: true });
}

function formatDecks(n: number): string {
  // C20: 0.75 is a depth now; toFixed(1) would show it as 0.8.
  return String(n);
}

function narrateTcQuestion(q: TrueCountQuestion): string {
  return narrateTcQuestionSentence(q.runningCount, q.decksRemaining);
}

function narrateTcAnswer(correctTc: number): string {
  return `True count ${narrateTc(correctTc)}.`;
}

// 'selfcheck' is the eyes-free honor-system self-check: prompt spoken, a
// pause, then the answer spoken -- no keypad, no grading (mirrors
// CountDrillView's precedent). 'answering' still shows the NumPad (visual
// flow AND eyes-free "strict mode").
type TcPhase =
  | 'setup'
  | 'answering'
  | 'selfcheck'
  /**
   * The answer has been spoken and the drill is asking whether you had it.
   *
   * Without this the eyes-free path ended on "self-check, no grade
   * recorded": it spoke a true count into the car and then recorded
   * nothing, so the one mode built for driving was the one mode that never
   * told you whether you were right. Same gap, and same fix, as the count
   * drill.
   */
  | 'selfreport'
  /**
   * Practice only: ask, pause, say the answer, ask the next one. No report,
   * no grade, no history row.
   *
   * Asked for on 2026-09-16: "a no interaction mode where it just gives some
   * time to say the counts but then will [sovereignly] continue without
   * detecting an answer and state the correct answer after a pause just for
   * practice". Every other eyes-free path in this app still needs SOMETHING
   * back -- a word, a zone, a wheel press -- and each of those is a thing
   * that can fail in a car, at which point the drill stops dead and the
   * silence is indistinguishable from a dead microphone. This mode asks for
   * nothing, so nothing can fail.
   *
   * It records nothing, and that is the point rather than a shortcut: a
   * self-report nobody gave would be a fabricated result, and the honest
   * name for a rep with no answer taken is practice.
   */
  | 'practice'
  | 'result';

/**
 * V4-3 (docs/BACKLOG.md): the deck range opens on the ACTIVE PROFILE's shoe.
 *
 * The Stepper stays a deliberate override -- practising a range wider than
 * your own shoe is useful -- but it used to open on 6 for everyone, so a
 * double-deck player's default rep was a divisor they never meet.
 */
export function TrueCountDrillView({
  settings,
  autoStart = false,
  activeProfile,
  onBack,
  onSettingsChange,
  onMidRun,
}: {
  settings: Settings;
  /** C-R3: opened by Home's Drive tap -- skip the setup screen and go. */
  autoStart?: boolean;
  activeProfile: Profile;
  onBack: () => void;
  // Needed so the eyes-free toggle can enable audio itself rather than
  // sitting disabled and pointing at another screen -- see ui/audioGate.ts.
  onSettingsChange: (settings: Settings) => void;
  /** Wave L (guided session): as CountDrillView's -- a question in progress, or between questions. */
  onMidRun?: (midRun: boolean) => void;
}) {
  const [phase, setPhaseState] = useState<TcPhase>('setup');
  /**
   * The phase, readable SYNCHRONOUSLY.
   *
   * The steering wheel needs this and React's render state cannot give it.
   * A press arrives from `navigator.mediaSession`, outside React, and two
   * presses can land in the same tick -- a double-press on the wheel, which
   * is an ordinary human thing to do. The second one would then be handled
   * by the closure from the render BEFORE the first press changed anything,
   * so a press meant as "plus one" was read against the setup screen and
   * silently restarted the drill with a new question. Eyes-free that is
   * invisible: the count you were entering is gone and the question you are
   * answering is not the one you heard.
   *
   * Writing the ref in the setter rather than in an effect is the whole
   * point -- an effect does not run between two presses in the same tick.
   */
  const phaseRef = useRef<TcPhase>('setup');
  /**
   * Abandon a standing wheel proposal, synchronously.
   *
   * Held in a ref because the entry is created below this point, and called
   * from `setPhase` rather than from an effect on `phase` -- which is where
   * it was, and which was wrong in a way only the wheel could expose: the
   * effect runs after React commits, so presses made in the NEW phase in the
   * meantime were wiped by a reset belonging to the old one. Entering "plus
   * four" immediately after the question lost all four presses.
   */
  const wheelResetRef = useRef<() => void>(() => {});
  const onMidRunRef = useRef(onMidRun);
  onMidRunRef.current = onMidRun;
  const setPhase = (next: TcPhase): void => {
    phaseRef.current = next;
    wheelResetRef.current();
    setPhaseState(next);
    onMidRunRef.current?.(next !== 'setup' && next !== 'result');
  };
  const [question, setQuestion] = useState<TrueCountQuestion | null>(null);
  const [wasCorrect, setWasCorrect] = useState(false);
  const [enteredValue, setEnteredValue] = useState(0);
  /**
   * #54: the last graded answer, snapshotted for the B1 strip. Eyes-on, an
   * answer goes straight to the next question and this is all that is left
   * of it -- so it holds its own copy of the question, never the live one.
   */
  const [lastResult, setLastResult] = useState<{
    id: number;
    correct: boolean;
    guess: number;
    q: TrueCountQuestion;
  } | null>(null);
  const rounding = activeProfile.tcRounding ?? DEFAULT_TC_ROUNDING;
  const [maxDecks, setMaxDecks] = useState<number>(activeProfile.rules.decks);
  const audio = useAudio(settings.audio);

  // Eyes-free audio: local UI state, not persisted -- per-session choices
  // scoped to this drill screen, matching CountDrillView's precedent.
  const [eyesFree, setEyesFree] = useEyesFreeToggle('true-count-drill');
  useEyesFreeSetup(phase === 'setup'); // the still card waits for Start
  const [strictMode, setStrictMode] = useState(false);
  /**
   * Keep asking without being asked to.
   *
   * The drill used to stop dead after every question and wait to be told to
   * go again. Eyes-on that is one tap; eyes-free in a car it is the whole
   * problem -- the app falls silent, and silence is indistinguishable from
   * the microphone having died, which is the exact confusion the diagnostic
   * log exists to resolve. A drill you have to restart by hand between
   * questions is not a drill you can practise with while driving.
   *
   * On by default, and only offered eyes-free: on screen the Next button is
   * right there and taking the choice away would be worse than leaving it.
   */
  const [keepGoing, setKeepGoing] = useState(true);
  /** Practice only -- see the 'practice' phase. Off by default: a mode that
   * records nothing should never be entered by accident. */
  const [practice, setPractice] = useState(false);

  // True when the just-finished 'result' came from the honor-system
  // self-check path (spoken answer, no keypad) rather than a graded entry.
  const [honorCheck, setHonorCheck] = useState(false);
  // Bumped on every start() so a stale setTimeout from a previous run can
  // recognize itself as stale and no-op even though the effect's own
  // cleanup already clears its timer on teardown -- belt-and-suspenders
  // per the timer-discipline lesson (CountDrillView precedent).
  const runIdRef = useRef(0);
  /**
   * Owner 2026-12-11: "repeat" says the WHOLE question again, in every phase.
   * Bumped by a repeat during the timed phases ('selfcheck', 'practice') so
   * their effect re-runs: the question is said again (interrupting) and the
   * pause before the answer restarts from the end of the repeat, instead of
   * the answer landing on top of it -- or, in 'selfcheck', nothing at all.
   */
  const [askAgain, setAskAgain] = useState(0);

  // VOICE. Off until asked for: a toggle that survived a reload would open a
  // microphone on page load.
  const [voiceSupported] = useState(() => detectVoiceSupport().api);
  // Remembered for the life of the page load, not the life of this screen:
  // a toggle forgotten on every navigation is indistinguishable, in a car,
  // from a microphone that failed. See ui/voiceSession.ts.
  const [voiceOn, setVoiceOn] = useVoiceToggle('true-count-drill');
  const pushToTalkOpen = usePushToTalk();
  // T2-2B: the worked example, once, before the first run (D6: never on an autoStart).
  const intro = useDrillIntro(TRUECOUNT_INTRO_KEY, () => ({
    historyEmpty: loadStats().trueCount.history.length === 0,
    eyesFree,
    voiceOn,
    autoStart,
  }));
  const tcExample = useMemo(() => trueCountExample(rounding), [rounding]);
  /**
   * A spoken true count, heard but not yet submitted.
   *
   * Nothing spoken is submitted directly. A misheard digit here would score
   * the attempt against an answer nobody gave, so a number is a PROPOSAL,
   * read back and confirmed -- the same contract the table's count check and
   * the count drill both run on.
   */
  const [pendingTc, setPendingTc] = useState<number | null>(null);

  // Eyes-free requires audio to be enabled; if the user disables audio
  // (e.g. via Settings) while it's checked, drop it rather than leave a
  // checked-but-disabled control.
  useEffect(() => {
    if (!settings.audio.enabled) setEyesFree(false);
  }, [settings.audio.enabled, setEyesFree]);

  // Announce the question when entering 'answering' (visual mode: only at
  // verbosity 'full'; eyes-free "strict mode", which also lands on
  // 'answering', always hears it). The eyes-free honor-system path never
  // reaches 'answering' -- it has its own prompt+pause+answer effect below.
  useEffect(() => {
    if (phase !== 'answering' || !question) return;
    if (eyesFree) {
      speak(narrateTcQuestion(question), speechOptsFrom(settings.audio));
    } else {
      audio.sayFull(narrateTcQuestion(question));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, question, eyesFree]);

  // Eyes-free honor-system self-check: speak the prompt, wait the
  // configured pause, then speak the answer -- no keypad, no grading.
  // Guards against a stale timer two ways: the effect's own cleanup (fires
  // automatically when `phase` changes away from 'selfcheck', e.g. a fast
  // Next) AND a runId comparison inside the callback.
  useEffect(() => {
    if (phase !== 'selfcheck' || !question) return undefined;
    const runId = runIdRef.current;
    const asked = narrateTcQuestion(question);
    speak(asked, speechOptsFrom(settings.audio, askAgain > 0 ? { interrupt: true } : {}));
    const t = setTimeout(() => {
      if (runIdRef.current !== runId) return;
      speak(narrateTcAnswer(question.correctTc), speechOptsFrom(settings.audio));
      speak('Did you have it?', speechOptsFrom(settings.audio));
      setHonorCheck(true);
      setPhase('selfreport');
      // The pause starts when the QUESTION STOPS, not when it starts -- see
      // audio/answerPause.ts. Passing the raw setting here gave two tenths of
      // a second to convert a count.
    }, answerPauseDelayMs(asked, settings.audio));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, askAgain]);

  /**
   * The practice loop: question, pause, answer, gap, next question.
   *
   * One effect and two timers rather than a phase per beat, because the whole
   * loop is one uninterrupted stretch of the app talking and the operator
   * thinking -- there is no state in between that anything else needs to see.
   * Both timers are guarded by runId AND cleaned up by the effect, like every
   * other timer in this file: `start()` bumps runId, so the question a
   * cancelled loop was about to ask can recognise itself as stale.
   */
  useEffect(() => {
    if (phase !== 'practice' || !question) return undefined;
    const runId = runIdRef.current;
    const asked = narrateTcQuestion(question);
    speak(asked, speechOptsFrom(settings.audio, askAgain > 0 ? { interrupt: true } : {}));

    let nextTimer: number | undefined;
    const answerTimer = window.setTimeout(() => {
      if (runIdRef.current !== runId) return;
      const answer = narrateTcAnswer(question.correctTc);
      speak(answer, speechOptsFrom(settings.audio));
      nextTimer = window.setTimeout(() => {
        if (runIdRef.current !== runId) return;
        start();
      }, nextQuestionDelayMs(answer, settings.audio));
    }, answerPauseDelayMs(asked, settings.audio));

    return () => {
      clearTimeout(answerTimer);
      if (nextTimer !== undefined) clearTimeout(nextTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, question, askAgain]);

  // Release the wake lock as soon as the drill ends (result reached), and
  // unconditionally on unmount -- releaseWakeLock() is a safe no-op when no
  // lock is held.

  // Ask the next one on its own. Timed from the END of the verdict just
  // spoken (audio/answerPause.ts) so the question never lands on top of it,
  // and guarded by runId like every other timer here so a fast Back or a
  // manual Next cannot be followed by a ghost question.
  useEffect(() => {
    if (phase !== 'result' || !eyesFree || !keepGoing) return undefined;
    const runId = runIdRef.current;
    const t = setTimeout(
      () => {
        if (runIdRef.current !== runId) return;
        start();
      },
      nextQuestionDelayMs(getLastSpoken() ?? '', settings.audio) + sayMomentAtPause(settings.audio),
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, eyesFree, keepGoing]);

  useEffect(() => {
    if (phase === 'result') {
      void releaseWakeLock();
    }
  }, [phase]);

  useEffect(() => {
    return () => {
      void releaseWakeLock();
    };
  }, []);

  // Wave A (s05): when the question on screen appeared. The keypad stays up
  // between questions (fast advance), so the second tap of a double-tap on OK
  // used to land on the NEXT question and grade a phantom 0 the learner never
  // saw -- and push the real answer's result off the strip.
  const questionShownAtRef = useRef(performance.now());

  const start = () => {
    intro.dismiss();
    runIdRef.current += 1;
    setAskAgain(0); // a fresh question is asked once, not as a repeat
    questionShownAtRef.current = performance.now();
    // Wave E E3 (W2-12): trays no deeper than Play's cut, and more of the
    // depths missed lately.
    const q = makeTrueCountQuestion(randomSeed(), {
      ...trueCountDrillDepths(activeProfile, maxDecks),
      // C20: Play's quarter-deck last deck on a 1- or 2-deck shoe.
      shoeDecks: activeProfile.rules.decks,
      rounding: activeProfile.tcRounding,
      history: loadStats().trueCount.history,
      bias: settings.drill.countBias,
    });
    setQuestion(q);
    setHonorCheck(false);
    setPhase(
      eyesFree && !strictMode ? (practice ? 'practice' : 'selfcheck') : 'answering',
    );
    if (eyesFree) {
      void requestWakeLock();
    }
  };

  const handleBack = () => {
    void releaseWakeLock();
    onBack();
  };

  const handleSubmit = (value: number) => {
    if (!question) return;
    if (answerTooSoon(questionShownAtRef.current)) return;
    // #54: the profile's convention ONLY. Accepting floor, round or truncate
    // put "Correct!" above a different stated answer and trained no rule.
    const correct = gradeTcConversion(value, question.runningCount, question.decksRemaining, rounding);
    setWasCorrect(correct);
    setEnteredValue(value);
    setHonorCheck(false);
    setLastResult((prev) => ({ id: (prev?.id ?? 0) + 1, correct, guess: value, q: question }));
    // Eyes-on: fast advance -- the strip carries the result, no Next tap.
    // Eyes-free keeps the result phase: its timers and voice "yes" pace the
    // next question from the end of the spoken verdict.
    if (!eyesFree) start();
    else setPhase('result');

    // Graded attempt (unlike the honor-system self-check path above, which
    // never reaches here) -- record telemetry so Stats can show accuracy
    // and the too-high/too-low error breakdown. Mirrors CountDrillView's
    // finishRun precedent: loadStats -> append -> saveStats.
    const stats = loadStats();
    saveStats({
      ...stats,
      trueCount: {
        history: [
          ...stats.trueCount.history,
          {
            date: new Date().toISOString(),
            runningCount: question.runningCount,
            decksRemaining: question.decksRemaining,
            guess: value,
            correctTc: question.correctTc,
            correct,
          },
        ],
      },
    });

    const verdict = `${correct ? 'Correct.' : 'Wrong.'} ${narrateTcAnswer(question.correctTc)}`;
    if (eyesFree) {
      speak(verdict, speechOptsFrom(settings.audio));
    } else {
      audio.sayFull(verdict);
    }
  };

  /**
   * The eyes-free verdict, recorded like a keypad run -- with one deliberate
   * difference: no `guess` is written. The operator said whether they had
   * it, never what they had, and putting the right answer in that field
   * would report every admitted miss as an exact hit in Stats.
   */
  const handleSelfReport = (correct: boolean) => {
    if (!question) return;
    speak(correct ? 'Correct.' : 'Wrong.', speechOptsFrom(settings.audio, { interrupt: true }));
    setWasCorrect(correct);
    setPhase('result');

    const stats = loadStats();
    saveStats({
      ...stats,
      trueCount: {
        history: [
          ...stats.trueCount.history,
          {
            date: new Date().toISOString(),
            runningCount: question.runningCount,
            decksRemaining: question.decksRemaining,
            correctTc: question.correctTc,
            correct,
            selfReport: true, // C12
          },
        ],
      },
    });
  };

  /** Say something, unconditionally -- a voice reply IS the output channel. */
  const sayBack = (text: string, interrupt = false) => {
    speak(text, speechOptsFrom(settings.audio, interrupt ? { interrupt: true } : {}));
  };

  /** The result, said again on request -- the screen is not being looked at. */
  const resultSpeech = (): string =>
    question === null
      ? ''
      : `${wasCorrect ? 'Correct.' : 'Wrong.'} ${narrateTcAnswer(question.correctTc)} ${SAY_YES_NEXT}`;

  /**
   * First refusal on every transcript, for the thing the command vocabulary
   * deliberately does not contain: a number. Only while an answer is due --
   * outside 'answering' a number is someone reading a road sign.
   */
  const interpretTcSpeech = (heard: string, offered: readonly string[] = [heard]): string | null => {
    if (phase !== 'answering') return null;
    const readings = offered.length > 0 ? offered : [heard];
    // A7: "yes, minus three" after the readback confirms; it is not a new proposal.
    if (affirmsProposal(readings, pendingTc)) {
      handleVoiceCommand('yes');
      return `confirmed ${speakableCount(pendingTc!)}`;
    }

    // Every reading is tried, best first: over a car microphone the count
    // often ranks second, and this is a question that is tedious to repeat.
    let parsed: ReturnType<typeof parseCountSpeech> = null;
    for (const reading of readings) {
      parsed = parseCountSpeech(reading);
      if (parsed) break;
    }
    if (!parsed) return null;

    const next = parsed.kind === 'value' ? parsed.value : (pendingTc ?? 0) + parsed.delta;
    // Review of A1: the standing value said again (or a fragment of its own
    // readback heard back) is not proposed and read out a second time.
    if (next === pendingTc) return `true count ${speakableCount(next)} again`;
    setPendingTc(next);
    sayBack(narrateReadback(next), true);
    return `true count ${speakableCount(next)}`;
  };

  /**
   * Phase-shaped, like the count drill's: the same "yes" starts a question,
   * confirms a proposal, and claims the self-check. Nothing here navigates
   * -- a misheard word costs one "no", never the run.
   */
  const handleVoiceCommand = (action: VoiceAction) => {
    switch (phase) {
      case 'setup':
        if (action === 'yes') start();
        return;

      case 'answering': {
        if (action === 'yes') {
          if (pendingTc === null) {
            sayBack(NO_TRUE_COUNT_YET, true);
            return;
          }
          const confirmed = pendingTc;
          setPendingTc(null);
          handleSubmit(confirmed);
          return;
        }
        if (action === 'no') {
          setPendingTc(null);
          if (question) sayBack(narrateTcQuestion(question), true);
          return;
        }
        // Owner 2026-12-11: the whole question, then the number heard so far.
        if (action === 'repeat' && question) {
          sayBack(narrateTcQuestion(question), true);
          if (pendingTc !== null) sayBack(narrateReadback(pendingTc));
        }
        return;
      }

      case 'selfreport':
        if (action === 'yes') handleSelfReport(true);
        else if (action === 'no') handleSelfReport(false);
        else if (action === 'repeat' && question) {
          sayBack(narrateTcQuestion(question), true);
          sayBack(narrateTcAnswer(question.correctTc));
          sayBack(DID_YOU_HAVE_IT);
        }
        return;

      case 'result':
        if (action === 'yes') start();
        else if (action === 'repeat' && question) {
          sayBack(narrateTcQuestion(question), true);
          sayBack(resultSpeech());
        } else if (action === 'no') sayBack(DECLINED_NEXT, true);
        return;

      // Practice: nothing is being graded, so the only two useful things to
      // say are "get on with it" and "say that again".
      case 'practice':
        if (action === 'yes') start();
        else if (action === 'repeat') setAskAgain((n) => n + 1);
        return;

      // 'selfcheck': the question has been asked and the answer is still
      // coming. A repeat asks it again and restarts the pause.
      case 'selfcheck':
        if (action === 'repeat') setAskAgain((n) => n + 1);
        return;

      default:
        return;
    }
  };


  /**
   * Entering the true count from the wheel: forward is plus one, back is
   * minus one, quiet submits (audio/wheelNumber.ts). This is the drill the
   * wheel matters most in -- the whole answer is a small signed number, which
   * is exactly what two buttons can say and what one affirmative cannot.
   */
  const wheelNumber = useWheelNumber({
    readback: (value) => sayBack(narrateReadback(value), true),
    commit: (value) => {
      setPendingTc(null);
      handleSubmit(value);
    },
  });

  // The steering wheel. Deliberately NOT gated on `voiceOn`: the wheel only
  // reaches this app when the microphone is OFF (an open mic switches the car
  // to its hands-free call route and the wheel's buttons go to that call), so
  // gating it on voice would arm it in exactly the state where it cannot work.
  // See audio/wheelCommands.ts.
  //
  // Each phase decides what a direction means. Where an answer is due the
  // buttons walk the number; on the self-check they are the two verdicts;
  // elsewhere forward goes on and back says it again.
  useWheelCommand((command) => {
    // Push-to-talk mode: forward OPENS THE MICROPHONE instead of answering.
    // A mode rather than an extra gesture -- there are two buttons and three
    // things to say with them (see DrillSettings.wheelMode). Back still
    // repeats, which is the one meaning worth keeping in every mode.
    if (settings.drill.wheelMode === 'talk') {
      if (command === 'forward') {
        startPushToTalk('true-count-drill');
        // A cue, because the window is invisible and the Bluetooth route
        // takes a moment to flip: without it there is no way to tell
        // "listening now" from "pressed nothing".
        audio.ding('attention');
      } else {
        handleVoiceCommand('repeat');
      }
      return;
    }
    switch (phaseRef.current) {
      case 'answering':
        setPendingTc(wheelNumber.press(command));
        return;
      case 'selfreport':
        handleVoiceCommand(command === 'forward' ? 'yes' : 'no');
        return;
      default:
        handleVoiceCommand(command === 'forward' ? 'yes' : 'repeat');
    }
  });

  // A proposal belongs to one question: a timer armed under the last one must
  // not submit into this one. Registered rather than run from an effect --
  // see `wheelResetRef`.
  wheelResetRef.current = wheelNumber.reset;

  // C-R3: Home's Drive tap opened this drill -- start it, once, on mount.
  useEffect(() => {
    if (autoStart) start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const voice = useVoiceControl({
    // The push-to-talk window opens the microphone exactly as the toggle
    // does; the only difference is that something closes it again.
    enabled: voiceOn || pushToTalkOpen,
    onAction: handleVoiceCommand,
    onTranscript: interpretTcSpeech,
    // Eyes-free, a rejection is silence, and silence looks the same as a dead
    // microphone. A short cue says "say it again".
    onNotUnderstood: () => audio.ding('again'),
    // C-R4: second miss on this question repeats it; later misses alternate tone and re-ask.
    escalation: {
      promptKey: [phase, question],
      reask: () => handleVoiceCommand('repeat'),
    },
    biasPhrases: [...Object.keys(VOICE_ACTIONS), ...COUNT_BIAS_PHRASES],
    onListening: () => audio.dingWhenQuiet('ready'),
    context: 'true-count-drill',
  });

  // A proposal belongs to one question.
  useEffect(() => {
    setPendingTc(null);
  }, [phase]);

  // Offer the next question out loud, and take the restart gap here -- the
  // result screen is the only reliably quiet moment in this drill.
  useEffect(() => {
    if (!voiceOn || phase !== 'result') return;
    voice.cycleIfStale();
    // Only OFFER the next one when nobody is going to ask it automatically.
    // "Say yes for the next one" followed a second later by the next one
    // arriving anyway is the app talking over its own instruction.
    if (!(eyesFree && keepGoing)) sayBack(SAY_YES_NEXT);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceOn, phase]);

  // 2026-12-21 (option C): drawn by the setup screen and again in the result's Next run panel.
  const weightingRow = (
    <CountWeighting settings={settings} onSettingsChange={onSettingsChange} />
  );
  const maxDecksRow = (
    <Stepper
      label="Max decks remaining"
      value={maxDecks}
      min={1}
      max={8}
      step={1}
      format={(v) => `${v} decks`}
      onChange={setMaxDecks}
    />
  );
  /** 2026-12-21 (Jack): from the result to the setup screen, settings as left. */
  const backToSetup = () => {
    runIdRef.current += 1;
    void releaseWakeLock();
    setPhase('setup');
  };

  // In setup it sits under the switches, so turning voice on never moves them.
  const statusBar = voiceOn && (
        <VoiceStatusBar
          status={voice.status}
          hint={
            <>
              Say: yes &middot; no &middot; repeat &mdash; and the true count itself,
              &ldquo;minus two&rdquo;
            </>
          }
        />
      );

  return (
    <div className="drill-screen">
      <div className="drill-topbar">
        <button type="button" className="drill-back-btn" onClick={handleBack}>
          Back
        </button>
        <div className="drill-heading"><Term id="tc">True count</Term> drill</div>
      </div>

      {/* Deliberately NOT the full command vocabulary: the play words do
          nothing here, and listing them would invite a driver to say
          something the screen has just promised will work. */}
      {phase !== 'setup' && statusBar}

      {phase === 'setup' && (
        <div className="count-setup">
          <DrillIntroCard example={tcExample} open={intro.open} onDismiss={intro.dismiss} />
          {weightingRow}
          {maxDecksRow}

          <label className="count-toggle">
            <input
              type="checkbox"
              checked={eyesFree}
              onChange={(e) => {
                // Tapping this IS a request for audio, so honour it rather
                // than refusing. The control used to sit disabled whenever
                // `audio.enabled` was false -- the shipped default -- which
                // made the app's driving mode a dead checkbox curable only
                // from another screen. See ui/audioGate.ts.
                if (e.target.checked && !settings.audio.enabled) {
                  enableAudioNow(settings, onSettingsChange);
                }
                setEyesFree(e.target.checked);
              }}
            />
            Eyes-free audio
          </label>
          {eyesFree && settings.audio.enabled && (
            <label className="count-toggle">
              <input
                type="checkbox"
                checked={strictMode}
                onChange={(e) => setStrictMode(e.target.checked)}
              />
              Strict mode (enter the answer; graded)
            </label>
          )}
          {eyesFree && settings.audio.enabled && (
            <label className="count-toggle">
              <input
                type="checkbox"
                disabled={strictMode}
                checked={practice && !strictMode}
                onChange={(e) => setPractice(e.target.checked)}
              />
              Practice only (no answer needed, nothing recorded)
            </label>
          )}
          {eyesFree && settings.audio.enabled && (
            <label className="count-toggle">
              <input
                type="checkbox"
                disabled={practice && !strictMode}
                checked={keepGoing}
                onChange={(e) => setKeepGoing(e.target.checked)}
              />
              Keep going (next question on its own)
            </label>
          )}


          {voiceSupported && (
            <label className="count-toggle">
              <input
                type="checkbox"
                checked={voiceOn}
                onChange={(e) => {
                  // Answering out loud is worthless without hearing the
                  // reply, so this turns audio on the way Eyes-free does.
                  if (e.target.checked && !settings.audio.enabled) {
                    enableAudioNow(settings, onSettingsChange);
                  }
                  setVoiceOn(e.target.checked);
                }}
              />
              Voice answers (say the true count, and &ldquo;yes&rdquo; to start)
            </label>
          )}

          {statusBar}
          <DrillPrimaryBar
            label="Start"
            variant="start"
            onPrimary={() => {
              setLastResult(null);
              start();
            }}
          />
        </div>
      )}

      {phase === 'selfcheck' && (
        <div className="count-flash-area">
          <div className="count-flash-progress">Listen for the running count and decks remaining&hellip;</div>
        </div>
      )}

      {phase === 'answering' && question && (
        <>
          {lastResult && !eyesFree && (
            <div className="tc-strip-wrap">
              <ResultStrip id={lastResult.id} tone={lastResult.correct ? 'ok' : 'miss'}>
                <TcResultLine result={lastResult} rounding={rounding} />
              </ResultStrip>
              {/* L-3: the Home ladder rung this drill feeds. */}
              <RungProgressLine rung={DRILL_RUNG.truecount} profile={activeProfile} />
            </div>
          )}
          <div className="count-flash-area">
            <div className="quiz-tc">Running count {signedTc(question.runningCount)}</div>
            <div className="tag-guess-label">Decks remaining {formatDecks(question.decksRemaining)}</div>
          </div>
          {/* The spoken proposal, shown as well as said. The keypad stays:
              voice is an addition, not a replacement, and has to survive a
              refused microphone and a passenger. */}
          {voiceOn && (
            <div className="count-voice" data-pending={pendingTc !== null}>
              {pendingTc === null ? (
                <span className="count-voice-hint">
                  Say the true count &mdash; &ldquo;minus two&rdquo;. Then &ldquo;plus&rdquo; or
                  &ldquo;minus&rdquo; to nudge it, &ldquo;yes&rdquo; to submit.
                </span>
              ) : (
                <>
                  <span className="count-voice-value">{formatSigned(pendingTc)}</span>
                  <span className="count-voice-hint">
                    &ldquo;yes&rdquo; to submit &middot; &ldquo;no&rdquo; to start over
                  </span>
                </>
              )}
            </div>
          )}
          <NumPad label="Enter the true count" onSubmit={handleSubmit} />
        </>
      )}

      {/*
        Eyes-free verdict. Two zones splitting the whole area so either can
        be hit without looking -- the same reasoning as the count drill's,
        and the reason these are not a pair of ordinary buttons.
      */}
      {/* Practice: the question is on screen too, because "nothing is being
          recorded" is exactly the sort of thing you want confirmed with a
          glance before you set off. */}
      {phase === 'practice' && question && (
        <div className="selfreport-area" data-testid="tc-practice">
          <div className="selfreport-question">{narrateTcQuestion(question)}</div>
          <div className="selfreport-voice-hint">
            Practice only &mdash; say it out loud; nothing is recorded.
          </div>
        </div>
      )}

      {phase === 'selfreport' && question && (
        <div className="selfreport-area">
          <div className="selfreport-question">
            The true count was {formatSigned(question.correctTc)}. Did you have it?
          </div>
          {voiceOn && (
            <div className="selfreport-voice-hint">or say &ldquo;yes&rdquo; / &ldquo;no&rdquo;</div>
          )}
          <button
            type="button"
            className="selfreport-zone selfreport-yes"
            onClick={() => handleSelfReport(true)}
          >
            I had it
          </button>
          <button
            type="button"
            className="selfreport-zone selfreport-no"
            onClick={() => handleSelfReport(false)}
          >
            I missed it
          </button>
        </div>
      )}

      {phase === 'result' && honorCheck && question && (
        <div className="drill-result">
          <div className={wasCorrect ? 'result-correct' : 'result-wrong'}>
            {wasCorrect ? 'Correct!' : 'Wrong'}
          </div>
          <div className="result-question">
            Running count {signedTc(question.runningCount)} &middot;{' '}
            {question.decksRemaining} {question.decksRemaining === 1 ? 'deck' : 'decks'} remaining
          </div>
          <div className="result-detail">
            The true count was {formatSigned(question.correctTc)} &mdash; self-reported, and recorded
          </div>
          {/* L-3: the Home ladder rung this drill feeds. */}
          <RungProgressLine rung={DRILL_RUNG.truecount} profile={activeProfile} />
          {!autoStart && (
            <NextRunPanel onAllSettings={backToSetup}>
              {weightingRow}
              {maxDecksRow}
            </NextRunPanel>
          )}
          <DrillPrimaryBar label="Next" onPrimary={start} secondaryLabel="Back to Drills" onSecondary={handleBack} />
        </div>
      )}

      {phase === 'result' && !honorCheck && question && (
        <div className="drill-result">
          <div className={wasCorrect ? 'result-correct' : 'result-wrong'}>
            {wasCorrect ? 'Correct!' : 'Wrong'}
          </div>
          <div className="result-question">
            Running count {signedTc(question.runningCount)} &middot;{' '}
            {question.decksRemaining} {question.decksRemaining === 1 ? 'deck' : 'decks'} remaining
          </div>
          <div className="result-detail">
            You entered {signedTc(enteredValue)}.{' '}
            {tcWorking(question.runningCount, question.decksRemaining, rounding)}.
            {(() => {
              const note = wasCorrect
                ? null
                : tcConventionNote(enteredValue, question.runningCount, question.decksRemaining, rounding);
              return note ? <> {note}.</> : null;
            })()}
          </div>
          {/* L-3: the Home ladder rung this drill feeds. */}
          <RungProgressLine rung={DRILL_RUNG.truecount} profile={activeProfile} />
          {!autoStart && (
            <NextRunPanel onAllSettings={backToSetup}>
              {weightingRow}
              {maxDecksRow}
            </NextRunPanel>
          )}
          <DrillPrimaryBar label="Next" onPrimary={start} secondaryLabel="Back to Drills" onSecondary={handleBack} />
        </div>
      )}
    </div>
  );
}

/** The B1 strip's text: verdict, the exact working, and any convention slip. */
function TcResultLine({
  result,
  rounding,
}: {
  result: { correct: boolean; guess: number; q: TrueCountQuestion };
  rounding: TcRounding;
}) {
  const { q, guess, correct } = result;
  const working = tcWorking(q.runningCount, q.decksRemaining, rounding);
  if (correct) return <span data-testid="tc-strip-text">Correct! {working}</span>;
  const note = tcConventionNote(guess, q.runningCount, q.decksRemaining, rounding);
  // Wave A: answer first, and no em dash against a minus sign.
  return (
    <span data-testid="tc-strip-text">
      {tcWrongLead(tcAnswer(q.runningCount, q.decksRemaining, rounding), guess, note)} {working}.
    </span>
  );
}
