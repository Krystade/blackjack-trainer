import { useState } from 'react';
import type { Profile } from '../../../store/types';
import { DEFAULT_TC_ROUNDING } from '../../../engine/count';
import { afterQueueAnswer } from '../../../drills/learnDeviations';
import { TC_STEPS, tcQuestions, type TcQuestion } from '../../../drills/learnCounting';
import { gradeTcConversion, tcAnswer, tcConventionNote, tcWorking } from '../../../drills/tcFeedback';
import { trueCountExample } from '../../../drills/workedExamples';
import { plainNumber, signed } from '../../../drills/signed';
import { noteLearnAnswer } from '../../../habits/progressStore';
import { finishStep, loadLearn } from '../../../store/learnStore';
import { NumPad } from '../../components/NumPad';
import { useEyesFreeSetup } from '../../eyesFreeSession';
import { LearnTop, StepHead } from './LearnParts';
import { LearnStepsHub } from './LearnStepsHub';
import './learn.css';

/** Owner 2026-12-28: Learn the true count. Whole decks, half decks, then below zero, in the profile's rounding. */
export function LearnTrueCountView({ activeProfile, onBack, onDrill }: { activeProfile: Profile; onBack: () => void; onDrill: () => void }) {
  const rounding = activeProfile.tcRounding ?? DEFAULT_TC_ROUNDING;
  const [step, setStep] = useState<number | null>(null);
  useEyesFreeSetup(true);
  const notes = [
    'Divide the running count by the decks left. 6 with 3 decks left is 2.',
    'Dividing by 1½ or 2½: double both numbers first. 5 ÷ 2½ is 10 ÷ 5.',
    trueCountExample(rounding).lines[1]!,
  ];
  const go = (s: number | null) => {
    window.scrollTo(0, 0);
    setStep(s);
  };
  if (step === null) {
    return (
      <LearnStepsHub
        title="Learn the true count"
        steps={TC_STEPS}
        notes={notes}
        done={loadLearn().steps.tc ?? 0}
        onStep={go}
        onBack={onBack}
        drillLabel="Go to the True count drill"
        onDrill={onDrill}
      />
    );
  }
  return (
    <DivideStep
      key={step}
      step={step}
      note={notes[step - 1]!}
      profile={activeProfile}
      onBack={() => go(null)}
      onDone={() => {
        finishStep('tc', step);
        go(step < TC_STEPS.length ? step + 1 : null);
      }}
    />
  );
}

function DivideStep({ step, note, profile, onBack, onDone }: { step: number; note: string; profile: Profile; onBack: () => void; onDone: () => void }) {
  const rounding = profile.tcRounding ?? DEFAULT_TC_ROUNDING;
  const [queue, setQueue] = useState<TcQuestion[]>(() => tcQuestions(step, profile.rules.decks, rounding, Math.random));
  const [last, setLast] = useState<{ right: boolean; said: number; q: TcQuestion } | null>(null);
  const q = queue[0]!;
  const answer = (said: number) => {
    noteLearnAnswer();
    const right = gradeTcConversion(said, q.rc, q.decks, rounding);
    const rest = afterQueueAnswer(queue, right);
    setLast({ right, said, q });
    if (rest.length === 0) onDone();
    else setQueue(rest);
  };
  const why = last && !last.right ? tcConventionNote(last.said, last.q.rc, last.q.decks, rounding) : null;
  return (
    <div className="drill-screen" data-testid="learn-tc" data-answer={q.answer}>
      <LearnTop title="Learn the true count" onBack={onBack} />
      <StepHead step={step} total={TC_STEPS.length} name={TC_STEPS[step - 1]!} right={`${queue.length} to go`} />
      <div className="learn-stage">
        <div>
          Running count {signed(q.rc)}, {plainNumber(q.decks)} deck{q.decks === 1 ? '' : 's'} left
        </div>
        <div className="learn-big">
          {signed(q.rc)} ÷ {plainNumber(q.decks)} = ?
        </div>
      </div>
      <div className="learn-note" data-tone={last && !last.right ? 'miss' : undefined} role="status">
        {last ? (
          <>
            <b>{last.right ? 'Right.' : `No: ${tcAnswer(last.q.rc, last.q.decks, rounding)}, not ${signed(last.said)}.`}</b>{' '}
            {tcWorking(last.q.rc, last.q.decks, rounding)}
            {why ? `. ${why}` : ''}
          </>
        ) : (
          note
        )}
      </div>
      <NumPad label="True count" onSubmit={answer} />
    </div>
  );
}
