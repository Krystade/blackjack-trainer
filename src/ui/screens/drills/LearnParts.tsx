import type { ReactNode } from 'react';
import type { Deviation } from '../../../engine/deviations';
import type { IndexTestItem } from '../../../drills/indexTest';
import { INDEX_CHOICES, upOf } from '../../../drills/learnDeviations';
import { publishedIndex } from '../../../drills/indexDisplay';
import { signed } from '../../../drills/signed';
import { toEntry } from '../indexChart';
import './learn.css';

/** Pieces the three learn modes share. */

export function LearnTop({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="drill-topbar">
      <button type="button" className="drill-back-btn" onClick={onBack}>
        Back
      </button>
      <div className="drill-heading">{title}</div>
    </div>
  );
}

/** Four segments: finished, the one being done, the rest. */
export function StepBar({ done, current, total }: { done: number; current?: number; total: number }) {
  return (
    <div className="learn-steps" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <i key={i} data-state={i === current ? 'current' : i < done ? 'done' : undefined} />
      ))}
    </div>
  );
}

export function StepHead({ step, total, name, right }: { step: number; total: number; name: string; right?: ReactNode }) {
  return (
    <div className="learn-stephead">
      <div className="learn-stephead-row">
        <span data-testid="learn-step">
          Step {step} of {total} · {name}
        </span>
        <span>{right}</span>
      </div>
      <StepBar done={step - 1} current={step - 1} total={total} />
    </div>
  );
}

/** One tap answers a number. `said` is the number spoken or pressed out so far. */
export function IndexPad({ said, onPick, onDontKnow }: { said: number | null; onPick: (v: number) => void; onDontKnow: () => void }) {
  return (
    <div className="learn-pad" role="group" aria-label="Index (true count)">
      {INDEX_CHOICES.map((v) => (
        <button key={v} type="button" data-value={v} className={said === v ? 'is-said' : undefined} onClick={() => onPick(v)}>
          {signed(v)}
        </button>
      ))}
      <button type="button" className="learn-dont-know" onClick={onDontKnow}>
        Don’t know
      </button>
    </div>
  );
}

/** The dealer card round: every hand that changes against this card, filled in as it is recalled. */
export function DealerRows({ devs, left, current }: { devs: readonly Deviation[]; left: readonly Deviation[]; current: IndexTestItem }) {
  const up = current.up;
  const open = new Set(left.map((d) => d.id));
  return (
    <div className="learn-dealer-rows" data-testid="learn-dealer-rows">
      {devs
        .filter((d) => upOf(d) === up)
        .map((d) => {
          const e = toEntry(d);
          return (
            <div key={d.id} className="learn-dealer-row" data-current={d.id === current.deviationId || undefined}>
              <span>
                {e.hand} <small>{e.play.toLowerCase()} from</small>
              </span>
              <b>{open.has(d.id) ? '?' : signed(publishedIndex(d))}</b>
            </div>
          );
        })}
    </div>
  );
}
