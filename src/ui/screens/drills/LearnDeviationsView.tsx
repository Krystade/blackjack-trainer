import { useState } from 'react';
import type { Profile, Settings } from '../../../store/types';
import type { Deviation } from '../../../engine/deviations';
import type { StrategyRules } from '../../../engine/ruleset';
import { strategyRulesFor } from '../../../store/profiles';
import { noteLearnAnswer } from '../../../habits/progressStore';
import { daysFor, finishStep, LEARNED_DAYS, loadLearn, setSkipTens } from '../../../store/learnStore';
import {
  dealerOrder,
  dueToday,
  indexReason,
  isKnown,
  learnChart,
  lessonPattern,
  lessonsFor,
  LESSON_STEPS,
  makeWalk,
  nextLesson,
  onlyWithoutSurrender,
  railCounts,
  shuffle,
  stepsDone,
  taughtDevs,
  UPS,
  type Lesson,
  type Walk,
} from '../../../drills/learnDeviations';
import { publishedIndex } from '../../../drills/indexDisplay';
import { indexTestItemFor, indexTestPlayLine, type IndexTestItem } from '../../../drills/indexTest';
import { signed } from '../../../drills/signed';
import { toEntry } from '../indexChart';
import { useEyesFreeSetup } from '../../eyesFreeSession';
import { DealtHand } from './HandDrillParts';
import { DeviationQuizView } from './DeviationQuizView';
import { IndexTestView } from './IndexTestView';
import { LearnTop, StepBar, StepHead } from './LearnParts';
import './learn.css';

type Phase =
  | { at: 'hub' }
  | { at: 'chart' }
  | { at: 'step'; lesson: Lesson; step: number; mix: string[] }
  | { at: 'recall'; title: string; devs: Deviation[]; byDealer?: boolean };

/** Earlier indexes added to a lesson's Mix step. */
const MIX_EARLIER = 3;

/**
 * Owner 2026-12-28: Learn deviations. Small lessons that teach before they
 * ask: see the numbers, walk the count up each hand, recall the number, then
 * mix them with earlier ones. Steps 3 and 4 are the Index test and the
 * Deviation quiz on the lesson's own indexes, so voice, eyes-free, undo and
 * Stats work exactly as they do there.
 */
export function LearnDeviationsView({
  settings,
  activeProfile,
  onSettingsChange,
  onBack,
}: {
  settings: Settings;
  activeProfile: Profile;
  onSettingsChange: (s: Settings) => void;
  onBack: () => void;
}) {
  const rules = strategyRulesFor(activeProfile);
  const [phase, setPhase] = useState<Phase>({ at: 'hub' });
  // Only the spoken steps may be covered by the eyes-free card.
  useEyesFreeSetup(phase.at === 'hub' || phase.at === 'chart' || (phase.at === 'step' && phase.step <= 2));

  const go = (p: Phase) => {
    window.scrollTo(0, 0);
    setPhase(p);
  };
  const hub = () => go({ at: 'hub' });
  const openStep = (lesson: Lesson, step: number) => {
    const p = loadLearn();
    const mine = new Set(lesson.devs.map((d) => d.id));
    const earlier = taughtDevs(p, lessonsFor(rules, p.skipTens)).filter((d) => !mine.has(d.id));
    const mix = [...lesson.devs, ...shuffle(earlier, Math.random).slice(0, MIX_EARLIER)].map((d) => d.id as string);
    // Recall asks in a new order; See and Walk keep the lesson's.
    const devs = step === 3 ? shuffle(lesson.devs, Math.random) : lesson.devs;
    go({ at: 'step', lesson: { ...lesson, devs }, step, mix });
  };

  const drill = { settings, activeProfile, onSettingsChange, onBack: hub };

  if (phase.at === 'step') {
    const { lesson, step, mix } = phase;
    const done = () => {
      finishStep(lesson.id, step);
      const whole = lessonsFor(rules, loadLearn().skipTens).find((l) => l.id === lesson.id);
      if (step < LESSON_STEPS.length && whole) openStep(whole, step + 1);
      else hub();
    };
    if (step === 1) return <SeeStep lesson={lesson} rules={rules} onBack={hub} onDone={done} />;
    if (step === 2) return <WalkStep lesson={lesson} rules={rules} onBack={hub} onDone={done} />;
    if (step === 3) return <IndexTestView {...drill} lesson={{ title: lesson.name, devs: lesson.devs, onDone: done }} />;
    return <DeviationQuizView {...drill} reviewIds={mix} onReviewDone={done} lesson={{ title: lesson.name }} />;
  }
  if (phase.at === 'recall') {
    return <IndexTestView {...drill} lesson={{ title: phase.title, devs: phase.devs, byDealer: phase.byDealer, onDone: hub }} />;
  }
  if (phase.at === 'chart') return <LearnChart rules={rules} onBack={hub} />;
  return (
    <LearnHub
      rules={rules}
      onBack={onBack}
      onLesson={openStep}
      onChart={() => go({ at: 'chart' })}
      onReview={(devs) => go({ at: 'recall', title: 'Today’s review', devs: shuffle(devs, Math.random) })}
      onDealer={(devs) => go({ at: 'recall', title: 'By dealer card', devs: dealerOrder(devs, Math.random), byDealer: true })}
    />
  );
}

/** "10,10 v 6", "15 v A", "Insurance". */
function handName(d: Deviation): string {
  const e = toEntry(d);
  return d.kind === 'insurance' ? 'Insurance' : `${e.hand} v ${e.dealer}`;
}

type NumberState = 'known' | 'taught' | 'blank';

function numberState(d: Deviation, p: ReturnType<typeof loadLearn>, taught: ReadonlySet<string>, rules: StrategyRules): NumberState {
  if (isKnown(p, d.id, rules)) return 'known';
  return taught.has(d.id) || daysFor(p, d.id, rules).length > 0 ? 'taught' : 'blank';
}

function LearnHub({
  rules,
  onBack,
  onLesson,
  onChart,
  onReview,
  onDealer,
}: {
  rules: StrategyRules;
  onBack: () => void;
  onLesson: (lesson: Lesson, step: number) => void;
  onChart: () => void;
  onReview: (devs: Deviation[]) => void;
  onDealer: (devs: Deviation[]) => void;
}) {
  const [progress, setProgress] = useState(loadLearn);
  const lessons = lessonsFor(rules, progress.skipTens);
  const taughtList = taughtDevs(progress, lessons);
  const taught = new Set<string>(taughtList.map((d) => d.id));
  const due = dueToday(progress, lessons, rules, Date.now());
  const upNext = nextLesson(progress, lessons);
  const stepOf = (l: Lesson) => {
    const n = stepsDone(progress, l.id);
    return n >= LESSON_STEPS.length ? 1 : n + 1;
  };

  return (
    <div className="drill-screen" data-testid="learn-hub">
      <LearnTop title="Learn deviations" onBack={onBack} />
      <div className="learn-body">
        {due.length > 0 && (
          <button type="button" className="learn-go" onClick={() => onReview(due)}>
            Today’s review: {due.length} deviation{due.length === 1 ? '' : 's'}
          </button>
        )}
        {upNext && (
          <button type="button" className={due.length > 0 ? 'u-btn' : 'learn-go'} onClick={() => onLesson(upNext, stepOf(upNext))}>
            {stepOf(upNext) === 1 ? `Start: ${upNext.name}` : `Continue: ${upNext.name}, step ${stepOf(upNext)}`}
          </button>
        )}
        {!upNext && due.length === 0 && <p>Nothing left for today.</p>}
        <div className="learn-pair">
          <button type="button" className="u-btn" onClick={onChart}>
            Your chart
          </button>
          <button type="button" className="u-btn" disabled={taughtList.length === 0} onClick={() => onDealer(taughtList)}>
            By dealer card
          </button>
        </div>
        <p>
          Finishing a lesson’s steps opens the next one. A deviation is learned once you recall its number right on {LEARNED_DAYS} different days; a miss takes a day
          off.
        </p>
        {lessons.map((l, i) => {
          const known = l.devs.filter((d) => isKnown(progress, d.id, rules)).length;
          const steps = stepsDone(progress, l.id);
          return (
            <button
              key={l.id}
              type="button"
              className="learn-lesson"
              data-lesson={l.id}
              data-current={l.id === upNext?.id || undefined}
              aria-label={`${l.name}: ${known} of ${l.devs.length} learned, ${steps} of ${LESSON_STEPS.length} steps done`}
              onClick={() => onLesson(l, stepOf(l))}
            >
              <span className="learn-lesson-top">
                <span className="learn-lesson-name">
                  {i + 1} · {l.name}
                </span>
                <span className="learn-lesson-count">
                  {steps >= LESSON_STEPS.length && known < l.devs.length ? 'Steps done · ' : ''}
                  {known} of {l.devs.length} learned
                </span>
              </span>
              <span className="learn-chips">
                {l.devs.map((d) => {
                  const s = numberState(d, progress, taught, rules);
                  return (
                    <span key={d.id} className="learn-chip" data-state={s}>
                      {handName(d)}
                      <b>{s === 'blank' ? '?' : signed(publishedIndex(d))}</b>
                    </span>
                  );
                })}
              </span>
              <StepBar done={steps} total={LESSON_STEPS.length} />
            </button>
          );
        })}
        <label className="settings-row">
          <span className="settings-label">Skip splitting 10s</span>
          <input
            type="checkbox"
            checked={progress.skipTens}
            onChange={(e) => {
              setSkipTens(e.target.checked);
              setProgress(loadLearn());
            }}
          />
        </label>
        <p>Splitting 10s draws attention at a table, so many counters leave it out.</p>
      </div>
    </div>
  );
}

function LearnChart({ rules, onBack }: { rules: StrategyRules; onBack: () => void }) {
  const [progress] = useState(loadLearn);
  const lessons = lessonsFor(rules, progress.skipTens);
  const devs = lessons.flatMap((l) => l.devs);
  const taught = new Set<string>(taughtDevs(progress, lessons).map((d) => d.id));
  const known = devs.filter((d) => isKnown(progress, d.id, rules)).length;
  return (
    <div className="drill-screen">
      <LearnTop title="Your chart" onBack={onBack} />
      <div className="learn-body">
        <p>
          {known} of {devs.length} learned. Green is learned, gold needs more days, ? is not taught yet.
        </p>
        <div className="learn-chart" data-testid="learn-chart">
          <span />
          {UPS.map((u) => (
            <span key={u}>{u}</span>
          ))}
          {learnChart(devs).flatMap((line) => [
            <span key={line.label} className="learn-chart-hand">
              {line.label}
            </span>,
            ...line.cells.map((d, i) => {
              const s = d ? numberState(d, progress, taught, rules) : 'none';
              return (
                <span key={`${line.label}-${UPS[i]}`} data-state={s}>
                  {d ? (s === 'blank' ? '?' : signed(publishedIndex(d))) : ''}
                </span>
              );
            }),
          ])}
        </div>
        <p>Columns are the dealer’s card. At the number or higher, make the play.</p>
      </div>
    </div>
  );
}

interface StepProps {
  lesson: Lesson;
  rules: StrategyRules;
  onBack: () => void;
  onDone: () => void;
}

function SeeStep({ lesson, rules, onBack, onDone }: StepProps) {
  const pattern = lessonPattern(lesson);
  // A two-card hand, so the surrender note can be worked out.
  const [items] = useState(() => lesson.devs.map((d) => indexTestItemFor(d, rules, () => 0.999)));
  const noSurrender = lesson.devs.filter((d, i) => onlyWithoutSurrender(d, items[i]!, rules));
  return (
    <div className="drill-screen">
      <LearnTop title={lesson.name} onBack={onBack} />
      <StepHead step={1} total={LESSON_STEPS.length} name={LESSON_STEPS[0]} />
      <div className="learn-body">
        {lesson.devs.map((d, i) => (
          <div className="learn-see" key={d.id}>
            <strong>{handName(d)}</strong>
            <b>{signed(publishedIndex(d))}</b>
            <small>
              {indexTestPlayLine(items[i]!)}. {indexReason(d)}
            </small>
          </div>
        ))}
        {pattern && <p>{pattern}</p>}
        {noSurrender.length > 0 && (
          <p>
            {noSurrender.map(handName).join(' and ')}: at your table, surrender comes first. These deviations are for when you can’t, like after a hit.
          </p>
        )}
      </div>
      <div className="learn-answers">
        <button type="button" className="learn-go" onClick={onDone}>
          Next: walk the count
        </button>
      </div>
    </div>
  );
}

const PLAY_NAME: Record<IndexTestItem['playAt'] | IndexTestItem['playBelow'], string> = {
  hit: 'Hit',
  stand: 'Stand',
  double: 'Double',
  split: 'Split',
  surrender: 'Surrender',
  'take-insurance': 'Take it',
  'decline-insurance': 'Decline',
};
/** Under a count on the rail, where a word has 30 px. */
const PLAY_SHORT: typeof PLAY_NAME = { ...PLAY_NAME, stand: 'Std', double: 'Dbl', surrender: 'Sur', 'take-insurance': 'Take', 'decline-insurance': 'No' };

function WalkStep({ lesson, rules, onBack, onDone }: StepProps) {
  const [queue, setQueue] = useState<Walk[]>(() => lesson.devs.map((d) => makeWalk(d, rules, Math.random)));
  const [at, setAt] = useState(0);
  const [last, setLast] = useState<{ right: boolean; tc: number } | null>(null);
  const [missed, setMissed] = useState(false);
  const walk = queue[0]!;
  const { item, dev, counts } = walk;
  const over = at >= counts.length;
  const now = over ? null : counts[at]!;
  const playFor = (tc: number) => (tc >= item.index ? item.playAt : item.playBelow);

  const answer = (play: string) => {
    if (now === null) return;
    noteLearnAnswer();
    const right = play === playFor(now);
    if (!right) setMissed(true);
    setLast({ right, tc: now });
    setAt(at + 1);
  };
  const nextHand = () => {
    // A hand with a miss is walked again, last, on new cards and a new start.
    const rest = [...queue.slice(1), ...(missed ? [makeWalk(dev, rules, Math.random)] : [])];
    if (rest.length === 0) {
      onDone();
      return;
    }
    setQueue(rest);
    setAt(0);
    setLast(null);
    setMissed(false);
  };
  // The two plays in one fixed order, so the right one is not always the same side of the screen.
  const plays = (['hit', 'stand', 'double', 'split', 'surrender', 'take-insurance', 'decline-insurance'] as const).filter(
    (p) => p === item.playAt || p === item.playBelow,
  );

  return (
    <div className="drill-screen" data-testid="learn-walk" data-tc={now ?? undefined} data-index={item.index}>
      <LearnTop title={lesson.name} onBack={onBack} />
      <StepHead step={2} total={LESSON_STEPS.length} name={LESSON_STEPS[1]} right={`${queue.length} hand${queue.length === 1 ? '' : 's'} left`} />
      <div className="quiz-tc">{now === null ? handName(dev) : `TC ${signed(now)}`}</div>
      <DealtHand cards={item.cards} up={item.up} />
      <div className="learn-rail" aria-hidden="true">
        {railCounts(counts).map((tc) => {
          const i = counts.indexOf(tc);
          const shown = over || (i >= 0 && i < at);
          return (
            <div key={tc} data-side={shown ? (tc >= item.index ? 'at' : 'below') : undefined} data-now={tc === now || undefined}>
              {signed(tc)}
              <small>{shown ? PLAY_SHORT[playFor(tc)] : ''}</small>
            </div>
          );
        })}
      </div>
      <div className="learn-note" data-tone={last && !last.right ? 'miss' : undefined} role="status">
        {over ? (
          <>
            <b>{indexTestPlayLine(item)}.</b> {indexReason(dev)}
          </>
        ) : last ? (
          <>
            <b>
              {last.right ? 'Right' : 'No'}: at {signed(last.tc)} you {PLAY_NAME[playFor(last.tc)].toLowerCase()}.
            </b>{' '}
            {!last.right && indexReason(dev)}
          </>
        ) : (
          <>The count goes up one at a time. Say when the play changes.</>
        )}
      </div>
      <div className="learn-answers">
        {over ? (
          <button type="button" className="learn-go" onClick={nextHand}>
            {queue.length === 1 && !missed ? 'Next: recall the numbers' : 'Next hand'}
          </button>
        ) : (
          plays.map((p) => (
            <button key={p} type="button" data-play={p} onClick={() => answer(p)}>
              {PLAY_NAME[p]}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
