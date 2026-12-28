import { Term } from '../../glossary';
import { CountWeighting } from './CountWeighting';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DrillIntroCard } from './DrillIntroCard';
import { PRODUCETC_INTRO_KEY, useDrillIntro } from './useDrillIntro';
import { produceTcExample } from '../../../drills/workedExamples';
import { sayMomentAtPause } from '../../../habits/moment';
import type { Profile, Settings } from '../../../store/types';
import {
  makeProduceTcRound,
  gradeProducedTc,
  producedTcBand,
  produceTcSlack,
} from '../../../drills/produceTcDrill';
import type { ProduceTcRound } from '../../../drills/produceTcDrill';
import { DEFAULT_TC_ROUNDING } from '../../../engine/count';
import type { TcRounding } from '../../../engine/count';
import { tcWorking, tcConventionNote, signedTc, tcWrongLead } from '../../../drills/tcFeedback';
import { signed } from '../../../drills/signed';
import { ResultStrip } from '../../components/ResultStrip';
import { answerTooSoon } from '../../answerBounce';
import './tcResultStrip.css';
import { PlayingCard } from '../../components/PlayingCard';
import { NumPad } from '../../components/NumPad';
import { useAudio } from '../../../audio/useAudio';
import { speak, getLastSpoken } from '../../../audio/speech';
import { speechOptsFrom } from '../../../audio/speechOpts';
import { answerPauseDelayMs, nextQuestionDelayMs } from '../../../audio/answerPause';
import { requestWakeLock, releaseWakeLock } from '../../../audio/wakeLock';
import {
  narrateCards,
  narrateTc,
  narrateReadback,
  narrateProduceTcPrompt,
  narrateDecksRemaining,
  capitalizeSpoken,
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
import {
  depthTolerance,
  formatDepthSlack,
  isLastDeckTightened,
} from '../../../drills/depthResolution';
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
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/**
 * V3-2 (docs/BACKLOG.md, red-team v3): the "produce a true count" drill. Unlike
 * the true-count drill (which hands you RC + decks), here you MAINTAIN the count
 * as cards flash, ESTIMATE decks-remaining from a discard tray, and PRODUCE the
 * true count from the two — the real live-table composition.
 *
 * EYES-FREE CHANGES ONE OF THOSE THREE, and it has to. Judging a discard tray
 * is a visual act; there is no way to hear a tray. So the eyes-free version
 * STATES the depth ("two and a half decks remaining") after reading the cards
 * out, and what remains under test is the other two thirds: holding a running
 * count through a stream you cannot see, and converting it. That is still the
 * part that fails at a table, and it was previously the one voice drill you
 * could not run in a car — the gap the operator named on 2026-09-16.
 *
 * The depth tolerance goes with the tray. Eyes-on, the band exists because you
 * READ the tray and could be half a deck out; told the depth outright, there is
 * nothing to forgive, so the eyes-free path grades on the stated depth exactly
 * as the true-count drill does.
 */
/**
 * V4-3 (docs/BACKLOG.md): the shoe size comes from the ACTIVE PROFILE.
 *
 * It used to be a hardcoded 6 here AND separately in the drill module, while
 * the app happily runs 1-, 2-, 6- and 8-deck profiles. A double-deck player
 * was being drilled on 6-deck conversions: the divisor range they actually
 * face is 0.5-2, and every question they ever saw ran to 6.
 */
type Phase = 'setup' | 'flashing' | 'answering' | 'selfcheck' | 'selfreport' | 'result';

export function ProduceTcDrillView({
  settings,
  autoStart = false,
  activeProfile,
  onBack,
  onSettingsChange,
}: {
  settings: Settings;
  /** C-R3: opened by Home's Drive tap -- skip the setup screen and go. */
  autoStart?: boolean;
  activeProfile: Profile;
  onBack: () => void;
  // Needed so the eyes-free toggle can enable audio itself rather than sitting
  // disabled and pointing at another screen -- see ui/audioGate.ts.
  onSettingsChange: (settings: Settings) => void;
}) {
  const totalDecks = activeProfile.rules.decks;
  const audio = useAudio(settings.audio);
  const resolution = settings.drill.depthResolution;
  const [round, setRound] = useState<ProduceTcRound>(() =>
    makeProduceTcRound(
      settings.drill.countLengthCards,
      settings.drill.countGroup,
      randomSeed(),
      totalDecks,
      activeProfile.tcRounding,
      settings.drill.countBias,
    ),
  );

  const [phase, setPhaseState] = useState<Phase>('setup');
  /**
   * The phase, readable synchronously -- see the same ref in CountDrillView.
   * A steering-wheel press arrives from outside React, and two of them can
   * land in one tick.
   */
  const phaseRef = useRef<Phase>('setup');
  const wheelResetRef = useRef<() => void>(() => {});
  const setPhase = (next: Phase): void => {
    if (next === 'answering') answerShownAtRef.current = performance.now();
    if (next === 'result') resultShownAtRef.current = performance.now();
    phaseRef.current = next;
    wheelResetRef.current();
    setPendingTc(null);
    setPhaseState(next);
  };

  const [shownIndex, setShownIndex] = useState(0);
  const [answer, setAnswer] = useState<{ produced: number; correct: boolean } | null>(null);
  const [honorCheck, setHonorCheck] = useState(false);
  const rounding = activeProfile.tcRounding ?? DEFAULT_TC_ROUNDING;
  /** #54: the last graded answer for the B1 strip, with its own round. */
  const [lastResult, setLastResult] = useState<StripResult | null>(null);
  const runIdRef = useRef(0);
  // Wave A (s05): when the keypad (answering) and the result came up, so a
  // double-tap's second touch is not taken as an answer or as Next.
  const answerShownAtRef = useRef(performance.now());
  const resultShownAtRef = useRef(performance.now());

  const [eyesFree, setEyesFree] = useEyesFreeToggle('produce-tc-drill');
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

  const [voiceOn, setVoiceOn] = useVoiceToggle('produce-tc-drill');
  const pushToTalkOpen = usePushToTalk();
  // T2-2B: the worked example, once, before the first run (D6: never on an autoStart).
  const intro = useDrillIntro(PRODUCETC_INTRO_KEY, () => ({
    historyEmpty: loadStats().produceTc.history.length === 0,
    eyesFree,
    voiceOn,
    autoStart,
  }));
  const produceExample = useMemo(() => produceTcExample(rounding), [rounding]);
  const voiceSupport = detectVoiceSupport();

  /**
   * Nothing spoken is submitted directly: a number is a PROPOSAL, read back
   * and confirmed. Same contract as every other counting surface here.
   */
  const [pendingTc, setPendingTc] = useState<number | null>(null);

  const groups = round.round.groups;

  useEffect(() => {
    if (!settings.audio.enabled) setEyesFree(false);
  }, [settings.audio.enabled, setEyesFree]);

  /** Say something, unconditionally -- eyes-free, a reply IS the output. */
  const sayBack = (text: string, interrupt = false) => {
    speak(text, speechOptsFrom(settings.audio, interrupt ? { interrupt: true } : {}));
  };

  const decksSentence = capitalizeSpoken(narrateDecksRemaining(round.decksRemaining));
  const narrateAnswer = (): string => `True count ${narrateTc(round.correctTc)}.`;

  // Flash the groups on the configured interval, then ask.
  useEffect(() => {
    if (phase !== 'flashing') return undefined;
    const runId = runIdRef.current;
    const isLast = shownIndex >= groups.length - 1;
    const t = setTimeout(() => {
      if (runIdRef.current !== runId) return;
      if (isLast) setPhase(eyesFree && !strictMode ? 'selfcheck' : 'answering');
      else setShownIndex((i) => i + 1);
    }, settings.drill.countIntervalMs);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, shownIndex, groups.length, settings.drill.countIntervalMs, eyesFree, strictMode]);

  // Read each group out. Eyes-free speaks regardless of verbosity and
  // interrupts, so a fast interval cuts the previous card off rather than
  // letting narration queue and fall behind the stream -- the count drill's
  // precedent, and the same reason.
  useEffect(() => {
    if (phase !== 'flashing') return;
    const g = groups[shownIndex];
    if (!g) return;
    if (eyesFree) {
      speak(
        narrateCards(g, 'rank'),
        speechOptsFrom(settings.audio, { interrupt: true }),
      );
    } else {
      audio.sayFull(narrateCards(g, 'rank'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, shownIndex, groups, eyesFree]);

  // The depth, which cannot be seen with the eyes shut, stated on the way into
  // the answer.
  useEffect(() => {
    if (phase !== 'answering') return;
    if (eyesFree) sayBack(narrateProduceTcPrompt(round.decksRemaining), true);
    else audio.sayFull(narrateProduceTcPrompt(round.decksRemaining));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  /**
   * The honour-system self-check: say the depth, wait, say the answer, ask.
   * No keypad and no guess recorded -- only whether it was had.
   */
  useEffect(() => {
    if (phase !== 'selfcheck') return undefined;
    const runId = runIdRef.current;
    const asked = narrateProduceTcPrompt(round.decksRemaining);
    sayBack(asked, true);
    const t = setTimeout(() => {
      if (runIdRef.current !== runId) return;
      sayBack(narrateAnswer());
      sayBack(DID_YOU_HAVE_IT);
      setHonorCheck(true);
      setPhase('selfreport');
      // The pause starts when the question STOPS -- audio/answerPause.ts.
    }, answerPauseDelayMs(asked, settings.audio));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);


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
    if (phase === 'result') void releaseWakeLock();
  }, [phase]);

  useEffect(() => {
    return () => {
      void releaseWakeLock();
    };
  }, []);

  const recordResult = (produced: number | null, correct: boolean): void => {
    const stats = loadStats();
    saveStats({
      ...stats,
      produceTc: {
        history: [
          ...stats.produceTc.history,
          {
            date: new Date().toISOString(),
            // A self-report says WHETHER it was had, never what was said, so
            // no guess is written -- recording the right answer there would
            // report every admitted miss as an exact hit in Stats.
            ...(produced === null ? {} : { produced }),
            correctTc: round.correctTc,
            correct,
          },
        ],
      },
    });
  };

  const submit = (produced: number) => {
    // Wave A (s05): a bounce on OK, not an answer.
    if (answerTooSoon(answerShownAtRef.current)) return;
    // V5-5: the forgiveness band is the depth slack the player has signed up
    // for, not a fixed half deck. Grading and the explanation below read the
    // SAME value, or the result screen states a range the grader did not use.
    //
    // Eyes-free there is no slack to grant: the depth was stated, not read off
    // a tray, so nothing was estimated and nothing needs forgiving.
    const slack = produceTcSlack(eyesFree, round.decksRemaining, resolution);
    const correct = gradeProducedTc(produced, round, slack, rounding);
    setAnswer({ produced, correct });
    setHonorCheck(false);
    setLastResult((prev) => ({ id: (prev?.id ?? 0) + 1, correct, produced, round, slack }));
    audio.ding(correct ? 'good' : 'bad');

    const verdict = `${correct ? 'Correct.' : 'Wrong.'} ${narrateAnswer()}`;
    if (eyesFree) sayBack(verdict, true);
    else audio.sayFull(verdict);

    recordResult(produced, correct);
    // Wave A (s05 high): BOTH channels stop on the result. Eyes-on used to go
    // straight into the next round (#54's fast advance), so the next 52 cards
    // started flashing under the strip you were reading and a miss in round 2
    // could come from reading round 1's verdict. Fast advance suits the
    // one-second TC drill, not a 40-second count: the next round starts on
    // Next. Eyes-free keeps its timers, which pace from the spoken verdict.
    setPhase('result');
  };

  /** Next from the result, unless it is the second touch of the OK tap. */
  const nextFromResult = () => {
    if (answerTooSoon(resultShownAtRef.current)) return;
    start();
  };

  const handleSelfReport = (correct: boolean) => {
    sayBack(correct ? 'Correct.' : 'Wrong.', true);
    setAnswer({ produced: round.correctTc, correct });
    setPhase('result');
    recordResult(null, correct);
  };

  const start = () => {
    intro.dismiss();
    runIdRef.current += 1;
    setRound(
      makeProduceTcRound(
        settings.drill.countLengthCards,
        settings.drill.countGroup,
        randomSeed(),
        totalDecks,
        activeProfile.tcRounding,
        settings.drill.countBias,
      ),
    );
    setShownIndex(0);
    setAnswer(null);
    setHonorCheck(false);
    setPhase('flashing');
    if (eyesFree) void requestWakeLock();
  };

  const handleBack = () => {
    void releaseWakeLock();
    onBack();
  };

  /**
   * First refusal on every transcript, for the thing the command vocabulary
   * deliberately does not contain: a number.
   */
  const interpretSpeech = (heard: string, offered: readonly string[] = [heard]): string | null => {
    if (phaseRef.current !== 'answering') return null;
    const readings = offered.length > 0 ? offered : [heard];
    // A7: "yes, minus three" after the readback confirms; it is not a new proposal.
    if (affirmsProposal(readings, pendingTc)) {
      handleVoiceCommand('yes');
      return `confirmed ${speakableCount(pendingTc!)}`;
    }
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

  const handleVoiceCommand = (action: VoiceAction) => {
    switch (phaseRef.current) {
      case 'setup':
        if (action === 'yes') start();
        return;

      case 'answering':
        if (action === 'yes') {
          if (pendingTc === null) {
            sayBack(NO_TRUE_COUNT_YET, true);
            return;
          }
          const confirmed = pendingTc;
          setPendingTc(null);
          submit(confirmed);
          return;
        }
        if (action === 'no') {
          setPendingTc(null);
          sayBack(narrateProduceTcPrompt(round.decksRemaining), true);
          return;
        }
        if (action === 'repeat') {
          sayBack(
            pendingTc === null
              ? narrateProduceTcPrompt(round.decksRemaining)
              : narrateReadback(pendingTc),
            true,
          );
        }
        return;

      case 'selfreport':
        if (action === 'yes') handleSelfReport(true);
        else if (action === 'no') handleSelfReport(false);
        else if (action === 'repeat') {
          sayBack(narrateAnswer(), true);
          sayBack(DID_YOU_HAVE_IT);
        }
        return;

      case 'result':
        if (action === 'yes') start();
        else if (action === 'repeat') sayBack(`${narrateAnswer()} ${SAY_YES_NEXT}`, true);
        else if (action === 'no') sayBack(DECLINED_NEXT, true);
        return;

      // 'flashing' and 'selfcheck' are the app's turn to talk.
      default:
        return;
    }
  };

  const wheelNumber = useWheelNumber({
    readback: (value) => sayBack(narrateReadback(value), true),
    commit: (value) => {
      setPendingTc(null);
      submit(value);
    },
  });
  wheelResetRef.current = wheelNumber.reset;

  useWheelCommand((command) => {
    if (settings.drill.wheelMode === 'talk') {
      if (command === 'forward') {
        startPushToTalk('produce-tc-drill');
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

  // C-R3: Home's Drive tap opened this drill -- start it, once, on mount.
  useEffect(() => {
    if (autoStart) start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const voice = useVoiceControl({
    enabled: voiceOn || pushToTalkOpen,
    onAction: handleVoiceCommand,
    onTranscript: interpretSpeech,
    onNotUnderstood: () => audio.ding('again'),
    // C-R4: second miss on this question repeats it; later misses alternate tone and re-ask.
    escalation: {
      promptKey: [phase, round],
      reask: () => handleVoiceCommand('repeat'),
    },
    biasPhrases: [...Object.keys(VOICE_ACTIONS), ...COUNT_BIAS_PHRASES],
    onListening: () => audio.dingWhenQuiet('ready'),
    context: 'produce-tc-drill',
  });

  // Offer the next round out loud, and take the recogniser's restart gap on
  // the result screen -- the only reliably quiet moment in the drill.
  useEffect(() => {
    if (!voiceOn || phase !== 'result') return;
    voice.cycleIfStale();
    // Only OFFER the next one when nobody is going to ask it automatically.
    // "Say yes for the next one" followed a second later by the next one
    // arriving anyway is the app talking over its own instruction.
    if (!(eyesFree && keepGoing)) sayBack(SAY_YES_NEXT);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceOn, phase]);

  const currentGroup = shownIndex < groups.length ? groups[shownIndex] : null;
  const dealtFraction = (totalDecks - round.decksRemaining) / totalDecks;
  const fillPct = Math.min(98, Math.max(2, dealtFraction * 100));

  // 2026-12-21 (option C): drawn by the setup screen and again in the result's Next run panel.
  const weightingRow = (
    <CountWeighting settings={settings} onSettingsChange={onSettingsChange} />
  );
  /** 2026-12-21 (Jack): from the result to the setup screen, settings as left. */
  const backToSetup = () => {
    runIdRef.current += 1;
    void releaseWakeLock();
    setPhase('setup');
  };

  // In setup it sits under the switches, so turning voice on never moves them.
  const statusBar = (voiceOn || pushToTalkOpen) && <VoiceStatusBar status={voice.status} />;

  return (
    <div className="drill-screen">
      <div className="drill-topbar">
        <button type="button" className="drill-back-btn" onClick={handleBack}>
          Back
        </button>
        <div className="drill-heading">Produce the <Term id="tc">true count</Term></div>
      </div>

      {phase !== 'setup' && statusBar}

      {phase === 'setup' && (
        <div className="count-setup">
          <DrillIntroCard example={produceExample} open={intro.open} onDismiss={intro.dismiss} />
          {weightingRow}
          <label className="count-toggle">
            <input
              type="checkbox"
              checked={eyesFree}
              onChange={(e) => {
                if (e.target.checked && !settings.audio.enabled) {
                  enableAudioNow(settings, onSettingsChange);
                }
                setEyesFree(e.target.checked);
              }}
            />
            Eyes-free audio
          </label>
          {eyesFree && settings.audio.enabled && (
            <>
              <label className="count-toggle">
                <input
                  type="checkbox"
                  checked={strictMode}
                  onChange={(e) => setStrictMode(e.target.checked)}
                />
                Strict mode (enter the answer; graded)
              </label>
              <label className="count-toggle">
                <input
                  type="checkbox"
                  checked={keepGoing}
                  onChange={(e) => setKeepGoing(e.target.checked)}
                />
                Keep going (next question on its own)
              </label>
              {/* Stated rather than left to be discovered: the tray is the one
                  third of this drill that cannot survive the eyes shutting. */}
              <div className="settings-row settings-note-row u-note">
                Eyes-free, the cards are read out and you are told the decks remaining, so
                this drills keeping the count and converting it, not reading the tray.
                Graded exactly, since nothing is estimated.
              </div>
            </>
          )}
          {voiceSupport.api && (
            <label className="count-toggle">
              <input
                type="checkbox"
                checked={voiceOn}
                onChange={(e) => setVoiceOn(e.target.checked)}
              />
              Voice answers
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

      {/* Eyes-on, the result is the strip, read over the tray it was judged
          from; Next is at the foot of the screen, below the tray. */}
      {lastResult && !eyesFree && phase === 'result' && (
        <div className="tc-strip-wrap produce-tc-result">
          <ResultStrip id={lastResult.id} tone={lastResult.correct ? 'ok' : 'miss'}>
            <ProduceResultLine result={lastResult} rounding={rounding} />
          </ResultStrip>
          {/* L-3: no Home ladder rung reads this drill's history, so no line. */}
          <RungProgressLine rung={DRILL_RUNG.producetc} profile={activeProfile} />
        </div>
      )}

      {phase === 'flashing' && (
        <div className="count-flash-area">
          {eyesFree ? (
            <div className="count-flash-progress">Listen to the cards and keep the running count</div>
          ) : (
            <>
              <div className="count-flash-cards">
                {currentGroup?.map((c, i) => (
                  <PlayingCard key={i} card={c} />
                ))}
              </div>
              <div className="count-flash-progress">
                {shownIndex + 1} / {groups.length} — keep the running count
              </div>
            </>
          )}
        </div>
      )}

      {phase === 'selfcheck' && (
        <div className="count-flash-area">
          <div className="count-flash-progress">Say the true count…</div>
        </div>
      )}

      {(phase === 'answering' || phase === 'result') && !eyesFree && (
        <>
          {/* An instruction for the question, not the answer under review. */}
          {phase === 'answering' && (
            <div className="settings-row settings-note-row">
              Read decks remaining from the tray, then enter the true count.
            </div>
          )}
          <div className="table-discard-tray" aria-label="Discard tray">
            <span className="table-discard-label">Discard</span>
            <div className="table-discard-frame">
              <div className="table-discard-fill" style={{ width: `${fillPct}%` }} />
            </div>
          </div>
          {/* V4-3: the shoe size is the profile's now, so the tray alone is
              ambiguous -- a half-full tray is 1 deck left in a 2-deck shoe and
              3 in a 6-deck one. Same line DeckEstimationView carries. */}
          <div className="deck-tray-context deck-tray-context-flow">{totalDecks}-deck shoe</div>
        </>
      )}

      {(phase === 'answering' || phase === 'result') && eyesFree && (
        <div className="settings-row settings-note-row">{decksSentence}.</div>
      )}

      {/* Wave A review: a direct child of the screen, so it sits at the foot
          (margin-top: auto) rather than between the strip and the tray. */}
      {lastResult && !eyesFree && phase === 'result' && (
        <>
          {!autoStart && (
            <NextRunPanel onAllSettings={backToSetup}>
              {weightingRow}
            </NextRunPanel>
          )}
          <DrillPrimaryBar label="Next" onPrimary={nextFromResult} secondaryLabel="Back to Drills" onSecondary={handleBack} />
        </>
      )}

      {phase === 'answering' && (
        <>
          {pendingTc !== null && (
            <div className="count-voice" data-pending={true}>
              Heard: {formatSigned(pendingTc)} — say “yes” to submit, or wait for the wheel.
            </div>
          )}
          <NumPad label="Enter the true count" onSubmit={submit} />
        </>
      )}

      {phase === 'selfreport' && (
        <div className="drill-result">
          <div className="result-detail">The true count was {formatSigned(round.correctTc)}.</div>
          <button type="button" className="drill-replay-btn" onClick={() => handleSelfReport(true)}>
            I had it
          </button>
          <button type="button" className="drill-back-btn" onClick={() => handleSelfReport(false)}>
            I missed it
          </button>
        </div>
      )}

      {phase === 'result' && answer && eyesFree && (
        <div className="drill-result">
          <div className={answer.correct ? 'result-correct' : 'result-wrong'}>
            {answer.correct ? 'Correct!' : 'Wrong'}
          </div>
          <div className="result-detail">
            {honorCheck ? (
              <>
                Self-reported, and recorded. The true count was {formatSigned(round.correctTc)} (running
                count {formatSigned(round.round.finalRc)} ÷ {formatDecks(round.decksRemaining)}{' '}
                decks).
              </>
            ) : (
              <>
                You entered {signedTc(answer.produced)}.{' '}
                {tcWorking(round.round.finalRc, round.decksRemaining, rounding)}.
                {(() => {
                  const note = answer.correct
                    ? null
                    : tcConventionNote(answer.produced, round.round.finalRc, round.decksRemaining, rounding, 0);
                  return note ? <> {note}.</> : null;
                })()}
                {(() => {
                  // Say what was actually accepted, or the grade looks arbitrary:
                  // the range comes from reading the tray a resolution's worth
                  // either way, and it is far wider late in the shoe than early.
                  // Eyes-free there is no range at all -- the depth was stated.
                  if (eyesFree) return null;
                  const slack = eyesFree ? 0 : depthTolerance(round.decksRemaining, resolution);
                  const band = producedTcBand(round, slack, rounding);
                  return band.min === band.max ? null : (
                    <>
                      {' '}
                      Reading the tray {formatDepthSlack(slack)} either way puts it between{' '}
                      {formatSigned(band.min)} and {formatSigned(band.max)}, so anything in that
                      range counts.
                      {isLastDeckTightened(round.decksRemaining, resolution) && (
                        <> A tighter range than usual &mdash; this is the last deck.</>
                      )}
                    </>
                  );
                })()}
              </>
            )}
          </div>
          {!autoStart && (
            <NextRunPanel onAllSettings={backToSetup}>
              {weightingRow}
            </NextRunPanel>
          )}
          <DrillPrimaryBar label="Next" onPrimary={nextFromResult} secondaryLabel="Back to Drills" onSecondary={handleBack} />
        </div>
      )}
    </div>
  );
}

interface StripResult {
  id: number;
  correct: boolean;
  produced: number;
  round: ProduceTcRound;
  slack: number;
}

/** The B1 strip's text for a produced true count. */
function ProduceResultLine({ result, rounding }: { result: StripResult; rounding: TcRounding }) {
  const { round, produced, correct, slack } = result;
  const rc = round.round.finalRc;
  const working = tcWorking(rc, round.decksRemaining, rounding);
  // The same accepted-range sentence the old result screen carried: without
  // it the grade looks arbitrary, since the band is far wider late in a shoe.
  const band = producedTcBand(round, slack, rounding);
  const range =
    band.min === band.max
      ? ''
      : ` Reading the tray ${formatDepthSlack(slack)} either way, ${signedTc(band.min)} to ${signedTc(band.max)} counts.`;
  if (correct) {
    return (
      <span data-testid="tc-strip-text">
        Correct! {working}.{range}
      </span>
    );
  }
  const note = tcConventionNote(produced, rc, round.decksRemaining, rounding, slack);
  // Wave A: answer first (the whole accepted range when the tray reading
  // widens it), and no em dash against a minus sign.
  const answer = band.min === band.max ? signedTc(band.min) : `${signedTc(band.min)} to ${signedTc(band.max)}`;
  return (
    <span data-testid="tc-strip-text">
      {tcWrongLead(answer, produced, note)} {working}.
      {band.min === band.max ? '' : ` Reading the tray ${formatDepthSlack(slack)} either way, that whole range counts.`}
    </span>
  );
}
