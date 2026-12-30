import type { Ladder, StartTarget } from './nextStep';
import './stepsCard.css';
import './ladderSkipped.css';

/**
 * Owner 2026-12-29 (option J1): Home's list of the seven steps, in casino
 * order, each one tap from its drill. It replaced the Next step card. Every
 * row opens, ahead ones too: the ladder recommends, it never gates. What is
 * due for review is the row above this card (DueRow).
 */
export function StepsCard({ ladder, onStart }: { ladder: Ladder; onStart: (t: StartTarget) => void }) {
  const { rungs, current } = ladder;
  return (
    <section className="steps-card" aria-label="Your steps">
      <ol className="ladder">
        {rungs.map((rung, i) => {
          // 1C: a rung the welcome skipped is muted and marked, never ticked.
          // 3B: a passed rung whose re-test is due reads rusty (still passed).
          const state = rung.rust === 'rusty' ? 'rusty' : rung.passed ? 'done' : rung.skipped ? 'skipped' : i === current ? 'current' : 'locked';
          const suffix = state === 'rusty' ? 'rusty: re-test due' : state === 'done' ? 'done' : state === 'skipped' ? 'skipped' : state === 'current' ? 'current' : 'not yet';
          // Two drills share this step. Until it is passed it opens the one
          // still owed; after that, the true count drill.
          const start: StartTarget = rung.id === 'tc' && state === 'done' ? { kind: 'truecount' } : rung.start;
          return (
            <li key={rung.id}>
              <button
                type="button"
                className="ladder-row"
                data-rung={rung.id}
                data-state={state}
                data-launch={start.kind}
                aria-current={state === 'current' ? 'step' : undefined}
                aria-label={`${i + 1}. ${rung.label}, ${suffix}`}
                onClick={() => onStart(start)}
              >
                <span className="ladder-mark" aria-hidden="true">
                  {state === 'done' ? '✓' : state === 'skipped' ? '–' : state === 'rusty' ? '↻' : i + 1}
                </span>
                <span className="ladder-label">{rung.label}</span>
                {state === 'skipped' && <span className="ladder-skipped">skipped</span>}
                {(state === 'current' || state === 'rusty') && <span className="ladder-progress">{rung.progress}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
