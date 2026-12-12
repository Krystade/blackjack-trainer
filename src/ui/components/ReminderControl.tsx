import { useEffect, useState } from 'react';
import { disableReminder, enableReminder, loadReminder, onReminderChange, timeLabel, type ReminderSettings } from '../../platform/reminder';
import './reminderControl.css';

/**
 * Owner 2026-11-30 (note 4): Settings > Daily goal's nightly reminder -- a
 * switch and a time (9:00 PM by default).
 */
export function ReminderControl() {
  const [r, setR] = useState<ReminderSettings>(loadReminder);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => onReminderChange(setR), []);

  const turnOn = async (at: string) => {
    setBusy(true);
    setError(null);
    const err = await enableReminder(at).catch((e: unknown) => `Could not turn it on: ${String(e)}`);
    setBusy(false);
    if (err) setError(err);
  };

  return (
    <div className="reminder-control" data-testid="reminder-control" data-hub-item="Nightly reminder">
      <label className="reminder-row">
        <span className="reminder-text">
          <span className="reminder-title" data-hub-label>Nightly reminder</span>
          <span className="reminder-note">If the day&rsquo;s goal isn&rsquo;t met by {timeLabel(r.at)}.</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="reminder-switch"
          checked={r.enabled}
          disabled={busy}
          aria-label="Nightly reminder"
          onChange={(e) => (e.target.checked ? void turnOn(r.at) : void disableReminder())}
        />
      </label>
      {r.enabled && (
        <label className="reminder-row">
          <span className="reminder-title">Time</span>
          <input
            type="time"
            className="reminder-time"
            value={r.at}
            disabled={busy}
            onChange={(e) => e.target.value && void turnOn(e.target.value)}
          />
        </label>
      )}
      {error && <p className="reminder-error" role="alert">{error}</p>}
    </div>
  );
}

/** The streak card's one-time offer after a lost streak, while the reminder is off. */
export function ReminderOffer({ lostKey, onDone }: { lostKey: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const r = loadReminder();
  const answer = (patch: Partial<ReminderSettings> = {}) => {
    // saveReminder through enable/disable would drop promptSeenFor; write it last.
    const now = loadReminder();
    localStorage.setItem('bjtrainer.reminder.v1', JSON.stringify({ ...now, ...patch, promptSeenFor: lostKey }));
    onDone();
  };
  return (
    <div className="reminder-offer" data-testid="reminder-offer">
      <p className="reminder-offer-text">Streak lost. Want a reminder at {timeLabel(r.at)} when the day isn&rsquo;t done?</p>
      <div className="reminder-offer-actions">
        <button
          type="button"
          className="u-btn u-btn-primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const err = await enableReminder(r.at).catch((e: unknown) => String(e));
            setBusy(false);
            if (err) setError(err);
            else answer();
          }}
        >
          Remind me
        </button>
        <button type="button" className="u-btn" onClick={() => answer()}>
          No thanks
        </button>
      </div>
      {error && <p className="reminder-error" role="alert">{error}</p>}
    </div>
  );
}
