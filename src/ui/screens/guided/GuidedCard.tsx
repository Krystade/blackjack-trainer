import { useState } from 'react';
import type { Screen } from '../../App';
import type { Profile, Settings } from '../../../store/types';
import { loadStats } from '../../../store/persist';
import { localDayKey } from '../../../store/practiceDays';
import { habitClock } from '../../../habits/clock';
import { PRESETS, planBlurb, planSession, segmentDef, type GuidedPreset } from '../../../guided/plan';
import { isResumable, resume, type GuidedSession } from '../../../guided/session';
import { loadGuided } from '../../../guided/store';
import { GUIDED_INTRO, driveIntroLine, introLine } from '../../../guided/lines';
import { launchGuided } from './launchGuided';
import { planInputFor, startGuided } from './guidedStart';
import type { Ladder } from '../nextStep';
import './guidedCard.css';

/**
 * Wave L (lane v): Home's guided session card -- a length (5 / 15 / 30 min)
 * and Start. Eyes-free it starts from Home's one Drive row (DriveRow), at the
 * length chosen here. An unfinished session from today offers Resume first.
 */
export function GuidedCard({
  settings,
  activeProfile,
  onSettingsChange,
  onNavigate,
  ladder,
  preset,
  onPreset,
}: {
  settings: Settings;
  activeProfile: Profile;
  onSettingsChange: (s: Settings) => void;
  onNavigate: (screen: Screen) => void;
  /** Home's ladder, so the card describes the plan from the same judgement. */
  ladder?: Ladder;
  /** Held by Home: the Drive row starts the same length. */
  preset: GuidedPreset;
  onPreset: (p: GuidedPreset) => void;
}) {
  const [store] = useState(() => loadGuided());
  // B33: the habit clock, so the guided day moves with every other habit day.
  const nowMs = habitClock();
  const today = localDayKey(new Date(nowMs));
  const active = isResumable(store.active, today, nowMs) ? store.active : null;

  const launch = (session: GuidedSession, spoken: string | null) =>
    launchGuided(session, spoken, { settings, onSettingsChange, onNavigate });

  const start = (drive: boolean) => launch(startGuided(preset, drive, loadStats(), activeProfile, Date.now()), drive ? driveIntroLine(preset) : introLine(preset));
  // Track 1 (1A): the line says what THIS preset's plan covers -- only the
  // steps reached so far, and which one joins next.
  const blurb = active ? '' : (() => {
    const input = planInputFor(loadStats(), activeProfile, Date.now(), ladder);
    return planBlurb(planSession(preset, input), input);
  })();

  if (active) {
    const seg = active.plan[active.index]!;
    return (
      <section className="guided-card" aria-label="Guided session" data-state="resume">
        <div className="guided-card-head">
          <div className="guided-card-text">
            <h2 className="guided-card-title">Guided session</h2>
            <p className="guided-card-why">
              Unfinished from today: {segmentDef(seg.id).label}, segment {active.index + 1} of {active.plan.length}
              {active.drive ? ' (Drive)' : ''}.
            </p>
          </div>
        </div>
        <div className="guided-card-buttons">
          <button type="button" className="u-btn guided-card-go" onClick={() => launch(resume(active), GUIDED_INTRO)}>
            Resume
          </button>
          <button type="button" className="u-btn guided-card-alt" onClick={() => start(active.drive)}>
            Start over
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="guided-card" aria-label="Guided session" data-state="start">
      <div className="guided-card-head">
        <div className="guided-card-text">
          <h2 className="guided-card-title">Guided session</h2>
        </div>
        <div className="guided-card-presets" role="radiogroup" aria-label="Length">
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={preset === p}
              aria-label={`${p} minutes`}
              className="guided-card-preset"
              onClick={() => onPreset(p)}
            >
              {p}
              <span className="guided-card-preset-unit">m</span>
            </button>
          ))}
        </div>
      </div>
      <p className="guided-card-why" data-testid="guided-card-blurb">{blurb}</p>
      <div className="guided-card-buttons is-single">
        <button type="button" className="u-btn guided-card-go" onClick={() => start(false)}>
          Start<span className="guided-card-go-more"> guided session</span>
        </button>
      </div>
    </section>
  );
}
