import { useEffect, useRef, useState } from 'react';
import { onHabitEvent, type HabitEvent } from '../../habits/progressStore';
import { ACHIEVEMENTS } from '../../habits/achievements';
import './habitToasts.css';

/** How long a habit banner stays up. */
export const HABIT_TOAST_MS = 4000;

function textFor(e: HabitEvent): string {
  if (e.kind === 'goal') return e.streak > 1 ? `Day ${e.streak} – goal met` : 'Daily goal met';
  if (e.kind === 'backfill') return `You’ve earned ${e.count} achievement${e.count === 1 ? '' : 's'} from your history`;
  const titles = e.ids.map((id) => ACHIEVEMENTS.find((a) => a.id === id)?.title ?? id);
  return titles.length === 1 ? `Achievement: ${titles[0]}` : `${titles.length} achievements: ${titles.join(', ')}`;
}

interface Toast {
  id: number;
  kind: HabitEvent['kind'];
  text: string;
  /** The achievements a tap opens: an unlock's own, none for the history summary. Absent: not tappable. */
  opens?: string[];
}

/**
 * Wave N: the goal-met banner and unlock toasts; each goes away on its own.
 *
 * Owner 2026-12-28: a tap on an achievement banner opens Progress at it. The
 * goal banner takes no taps, and while the screen is being tapped blind
 * (eyes-free, a zone pad, a running field test) none does: a tap meant for
 * what is under it still lands there (habitToasts.css).
 */
export function HabitToasts({ onOpenAchievements }: { onOpenAchievements: (ids: string[]) => void }) {
  const [queue, setQueue] = useState<Toast[]>([]);
  const seq = useRef(0);
  useEffect(
    () =>
      onHabitEvent((e) => {
        const id = ++seq.current;
        setQueue((q) => [...q, { id, kind: e.kind, text: textFor(e), opens: e.kind === 'unlock' ? e.ids : e.kind === 'backfill' ? [] : undefined }].slice(-3));
        window.setTimeout(() => setQueue((q) => q.filter((t) => t.id !== id)), HABIT_TOAST_MS);
      }),
    [],
  );
  if (queue.length === 0) return null;
  return (
    <div className="habit-toasts" role="status" aria-live="polite">
      {queue.map(({ id, kind, text, opens }) => {
        const props = { className: `habit-toast is-${kind}`, 'data-testid': `habit-toast-${kind}` };
        const body = (
          <>
            <span className="habit-toast-icon" aria-hidden="true">{kind === 'goal' ? '\u{1F525}' : '★'}</span>
            {text}
          </>
        );
        if (!opens) return <div key={id} {...props}>{body}</div>;
        return (
          <button
            key={id}
            type="button"
            {...props}
            onClick={() => {
              setQueue((q) => q.filter((t) => t.id !== id));
              onOpenAchievements(opens);
            }}
          >
            {body}
            <span className="habit-toast-go" aria-hidden="true">›</span>
          </button>
        );
      })}
    </div>
  );
}
