import { LearnTop, StepBar } from './LearnParts';
import './learn.css';

/** The front page of a learn mode that is one lesson in a few steps. */
export function LearnStepsHub({
  title,
  steps,
  notes,
  done,
  onStep,
  onBack,
  drillLabel,
  onDrill,
}: {
  title: string;
  steps: readonly string[];
  notes: readonly string[];
  done: number;
  onStep: (step: number) => void;
  onBack: () => void;
  drillLabel: string;
  onDrill: () => void;
}) {
  const finished = done >= steps.length;
  return (
    <div className="drill-screen" data-testid="learn-hub">
      <LearnTop title={title} onBack={onBack} />
      <div className="learn-body">
        <button type="button" className="learn-go" onClick={() => (finished ? onDrill() : onStep(done + 1))}>
          {finished ? drillLabel : `${done === 0 ? 'Start' : 'Continue'}: ${steps[done]}`}
        </button>
        {steps.map((name, i) => (
          <button
            key={name}
            type="button"
            className="learn-lesson"
            data-current={i === done || undefined}
            aria-label={`${name}${i < done ? ', done' : ''}`}
            onClick={() => onStep(i + 1)}
          >
            <span className="learn-lesson-name">
              {i + 1} · {name}
            </span>
            <span className="learn-lesson-count">{i < done ? 'Done' : i === done ? 'Next' : 'Not started'}</span>
            <span className="learn-lesson-note">{notes[i]}</span>
            <StepBar done={i < done ? 1 : 0} total={1} />
          </button>
        ))}
      </div>
    </div>
  );
}
