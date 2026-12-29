import { useState } from 'react';
import type { Card } from '../../../engine/cards';
import { afterQueueAnswer } from '../../../drills/learnDeviations';
import {
  COUNT_STEPS,
  pairQuestions,
  runningTotal,
  runPlan,
  RUN_SHOWN,
  valueQuestions,
  type TagQuestion,
} from '../../../drills/learnCounting';
import { hiLoTag } from '../../../engine/count';
import { signed } from '../../../drills/signed';
import { noteLearnAnswer } from '../../../habits/progressStore';
import { finishStep, loadLearn } from '../../../store/learnStore';
import { PlayingCard } from '../../components/PlayingCard';
import { NumPad } from '../../components/NumPad';
import { useEyesFreeSetup } from '../../eyesFreeSession';
import { LearnTop, StepHead } from './LearnParts';
import { LearnStepsHub } from './LearnStepsHub';
import './learn.css';

const NOTES = [
  '2 to 6 are +1, 7 to 9 are 0, 10 to ace are −1.',
  'Read two cards as one number. A low card and a high card cancel to 0.',
  'Ten cards, one at a time. The running count shows less and less.',
];

/** Owner 2026-12-28: Learn to count. Card values, pairs that cancel, then short runs with the total fading out. */
export function LearnCountView({ onBack, onDrill }: { onBack: () => void; onDrill: () => void }) {
  const [step, setStep] = useState<number | null>(null);
  useEyesFreeSetup(true);
  const go = (s: number | null) => {
    window.scrollTo(0, 0);
    setStep(s);
  };
  if (step === null) {
    return (
      <LearnStepsHub
        title="Learn to count"
        steps={COUNT_STEPS}
        notes={NOTES}
        done={loadLearn().steps.count ?? 0}
        onStep={go}
        onBack={onBack}
        drillLabel="Go to the Count drill"
        onDrill={onDrill}
      />
    );
  }
  const done = () => {
    finishStep('count', step);
    go(step < COUNT_STEPS.length ? step + 1 : null);
  };
  const props = { step, onBack: () => go(null), onDone: done };
  return step === 3 ? <RunStep {...props} /> : <TagStep key={step} {...props} />;
}

function TagStep({ step, onBack, onDone }: { step: number; onBack: () => void; onDone: () => void }) {
  const [queue, setQueue] = useState<TagQuestion[]>(() => (step === 1 ? valueQuestions : pairQuestions)(Math.random));
  const [last, setLast] = useState<{ right: boolean; q: TagQuestion } | null>(null);
  const q = queue[0]!;
  const choices = step === 1 ? [-1, 0, 1] : [-2, -1, 0, 1, 2];
  const answer = (v: number) => {
    noteLearnAnswer();
    const right = v === q.net;
    const rest = afterQueueAnswer(queue, right);
    setLast({ right, q });
    if (rest.length === 0) onDone();
    else setQueue(rest);
  };
  return (
    <div className="drill-screen" data-testid="learn-tags" data-net={q.net}>
      <LearnTop title="Learn to count" onBack={onBack} />
      <StepHead step={step} total={COUNT_STEPS.length} name={COUNT_STEPS[step - 1]!} right={`${queue.length} to go`} />
      <div className="learn-stage">
        <Cards cards={q.cards} />
      </div>
      <div className="learn-note" data-tone={last && !last.right ? 'miss' : undefined} role="status">
        {last ? (
          <>
            <b>
              {last.right ? 'Right' : 'No'}: {last.q.cards.map((c) => `${c.rank} is ${signed(hiLoTag(c.rank))}`).join(', ')}
              {last.q.cards.length > 1 ? `, so ${signed(last.q.net)}` : ''}.
            </b>{' '}
            {!last.right && NOTES[step - 1]}
          </>
        ) : (
          NOTES[step - 1]
        )}
      </div>
      <Answers choices={choices} onPick={answer} />
    </div>
  );
}

function RunStep({ step, onBack, onDone }: { step: number; onBack: () => void; onDone: () => void }) {
  const [stage, setStage] = useState(0);
  const [plan, setPlan] = useState(() => runPlan(0, Math.random));
  const [at, setAt] = useState(0);
  const [result, setResult] = useState<{ right: boolean; said: number } | null>(null);
  const over = at >= plan.cards.length;
  const total = runningTotal(plan.cards);
  const start = (s: number) => {
    setStage(s);
    setPlan(runPlan(s, Math.random));
    setAt(0);
    setResult(null);
  };
  const next = () => {
    if (!result?.right) start(stage);
    else if (stage + 1 < RUN_SHOWN.length) start(stage + 1);
    else onDone();
  };
  const shown = at < plan.shownFor;
  return (
    <div className="drill-screen" data-testid="learn-run" data-total={total}>
      <LearnTop title="Learn to count" onBack={onBack} />
      <StepHead
        step={step}
        total={COUNT_STEPS.length}
        name={COUNT_STEPS[2]}
        right={`Run ${stage + 1} of ${RUN_SHOWN.length}`}
      />
      {!over ? (
        <>
          <div className="learn-stage">
            <Cards cards={[plan.cards[at]!]} />
            <div>
              Card {at + 1} of {plan.cards.length}
            </div>
            <div className="learn-big">{shown ? signed(runningTotal(plan.cards, at + 1)) : '?'}</div>
          </div>
          <div className="learn-note">{shown ? 'The number is the running count with this card in it.' : 'Keep the running count yourself.'}</div>
          <div className="learn-answers">
            <button type="button" className="learn-go" onClick={() => setAt(at + 1)}>
              Next card
            </button>
          </div>
        </>
      ) : result ? (
        <>
          <div className="learn-stage">
            <div className="learn-big">{signed(total)}</div>
          </div>
          <div className="learn-note" data-tone={result.right ? undefined : 'miss'} role="status">
            <b>{result.right ? 'Right.' : `No: it was ${signed(total)}, not ${signed(result.said)}.`}</b>{' '}
            {plan.cards.map((c, i) => `${c.rank} ${signed(runningTotal(plan.cards, i + 1))}`).join(' · ')}
          </div>
          <div className="learn-answers">
            <button type="button" className="learn-go" onClick={next}>
              {!result.right ? 'Try another run' : stage + 1 < RUN_SHOWN.length ? 'Next run' : 'Finish'}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="learn-stage">What is the running count?</div>
          <NumPad label="Running count" onSubmit={(v) => {
              noteLearnAnswer();
              setResult({ right: v === total, said: v });
            }}
          />
        </>
      )}
    </div>
  );
}

function Cards({ cards }: { cards: readonly Card[] }) {
  return (
    <div className="learn-stage-cards">
      {cards.map((c, i) => (
        <PlayingCard key={i} card={c} />
      ))}
    </div>
  );
}

function Answers({ choices, onPick }: { choices: readonly number[]; onPick: (v: number) => void }) {
  return (
    <div className="learn-answers" role="group" aria-label="Hi-Lo value">
      {choices.map((v) => (
        <button key={v} type="button" data-value={v} onClick={() => onPick(v)}>
          {signed(v)}
        </button>
      ))}
    </div>
  );
}
