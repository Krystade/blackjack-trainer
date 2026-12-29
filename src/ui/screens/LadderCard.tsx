import { TermText } from '../glossary';
import type { DueCount } from './ladderRules';
import type { Ladder, NextStep, StartTarget } from './nextStep';
import { Fragment } from 'react';
import './ladderSkipped.css';
import './casinoReady.css';
import { casinoVerdict } from './casinoReady';
import { CATEGORY_TARGET, MIN_CATEGORY_ANSWERS, goalPct, pctDown } from './handProgress';

/** "14 flashcards · 3 deviations", whichever are due. */
function DueText({ due }: { due: DueCount }) {
  const parts = [
    { n: due.cells.length, one: 'flashcard', many: 'flashcards' },
    { n: due.indexes.length, one: 'deviation', many: 'deviations' },
  ].filter((p) => p.n > 0);
  return parts.map((p, i) => (
    <Fragment key={p.one}>
      {i > 0 && ' · '}
      <b>{p.n}</b> {p.n === 1 ? p.one : p.many}
    </Fragment>
  ));
}

/**
 * B2: Home's Next step card. The step (title, why, one gold Start) over the
 * seven rungs in casino order. Every row opens its own drill, locked ones
 * too: the ladder recommends, it never gates.
 */
export function LadderCard({
  ladder,
  onStart,
  onPreTrip,
  due,
}: {
  ladder: Ladder;
  /** Note 5B: open the pre-trip check. */
  onPreTrip?: () => void;
  /** Owner 2026-12-28: what is due for review, said beside "Next step". */
  due?: DueCount;
  /** A review step carries its due cells or indexes; a rung row only its target. */
  onStart: (t: StartTarget & Pick<NextStep, 'reviewCells' | 'reviewIndexes'>) => void;
}) {
  const { step, rungs, current } = ladder;
  // A brand-new player has nothing to judge yet; Start stays above the fold.
  const verdict = rungs.some((r) => r.passed) ? casinoVerdict(rungs) : null;
  return (
    <section className="next-step" aria-label="Next step" data-step={step.kind} data-card={step.card}>
      {verdict && (
      <p className="casino-verdict" data-ready={verdict.ready ? 'true' : 'false'}>
        <span className="casino-verdict-mark" aria-hidden="true">{verdict.ready ? '♠' : '○'}</span>
        <span className="casino-verdict-title">{verdict.title}</span>
        {onPreTrip && (
          <button type="button" className="u-btn casino-verdict-check" onClick={onPreTrip}>
            Pre-trip check
          </button>
        )}
        <span className="casino-verdict-detail">{verdict.detail}</span>
      </p>
      )}
      <div className="next-step-label">
        <span className="readiness-label">Next step</span>
        {due && due.total > 0 && (
          <span className="readiness-label next-step-due" data-testid="next-step-due">
            <DueText due={due} /> due
          </span>
        )}
      </div>
      <div className="next-step-head">
        <div className="next-step-text">
          {/* T2-2B: the step's jargon is tappable here, where it is not inside a button (the rows are). */}
          <h2 className="next-step-title">
            <TermText text={step.title} />
          </h2>
          <p className="next-step-why">
            <TermText text={step.why} />
          </p>
        </div>
        {/* W13: the one gold primary on Home. */}
        <button
          type="button"
          className="u-btn u-btn-primary next-step-btn"
          data-launch={step.kind}
          onClick={() => onStart(step)}
        >
          Start
        </button>
      </div>
      {/* s02: per-category progress while basic strategy is the rung. */}
      {current === 0 && step.progress && (
        <ul className="next-step-progress" aria-label="Basic strategy progress">
          {step.progress.map((c) => (
            <li
              key={c.prefix}
              className="next-step-progress-row"
              data-hand={c.prefix}
              data-on-target={c.onTarget ? 'true' : 'false'}
            >
              <span className="next-step-progress-label">{c.label}</span>
              <span className="next-step-progress-value">
                {c.thin
                  ? `${c.n}/${MIN_CATEGORY_ANSWERS} answers`
                  : c.onTarget
                    ? `✓ ${goalPct(c.pct)}`
                    : `${goalPct(c.pct)} (goal ${pctDown(CATEGORY_TARGET)})`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <ol className="ladder">
        {rungs.map((rung, i) => {
          // 1C: a rung the welcome skipped is muted and marked, never ticked.
          // 3B: a passed rung whose re-test is due reads rusty (still passed).
          const state = rung.rust === 'rusty' ? 'rusty' : rung.passed ? 'done' : rung.skipped ? 'skipped' : i === current ? 'current' : 'locked';
          const suffix = state === 'rusty' ? 'rusty: re-test due' : state === 'done' ? 'done' : state === 'skipped' ? 'skipped' : state === 'current' ? 'current' : 'not yet';
          return (
            <li key={rung.id}>
              <button
                type="button"
                className="ladder-row"
                data-rung={rung.id}
                data-state={state}
                aria-current={state === 'current' ? 'step' : undefined}
                aria-label={`${i + 1}. ${rung.label}, ${suffix}`}
                onClick={() => onStart(rung.start)}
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
