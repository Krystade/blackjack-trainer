import type { SrCard, SrDueCounts } from '../../drills/spacedRepetition';
import { CAUGHT_UP_TEXT, MAX_BOX } from '../../drills/spacedRepetition';
import { flashDueCounts } from '../screens/ladderRules';
import './srBadge.css';

/**
 * Owner 2026-11-06: a small spaced-repetition meter on the hand, top left
 * (the rules chip has the top right). Filled dots: how far along the
 * schedule this hand is. "New" before its first answer; amber when due.
 * Spec §3: `caughtUp` adds a quiet "All caught up" -- nothing is due, so this
 * hand is review-ahead practice.
 */
export function SrBadge({ card, now, caughtUp = false }: { card: SrCard | undefined; now: number; caughtUp?: boolean }) {
  const caught = caughtUp ? (
    <span className="sr-caught-up" data-testid="sr-caught-up" role="status">
      {CAUGHT_UP_TEXT}
    </span>
  ) : null;
  if (!card || card.reviews === 0) {
    return (
      <div className="sr-badge-row">
        <span className="sr-badge sr-badge-new" data-testid="sr-badge" data-state="new" aria-label="New hand">
          New
        </span>
        {caught}
      </div>
    );
  }
  const due = card.dueAt <= now;
  const filled = Math.max(0, Math.min(MAX_BOX, card.box));
  return (
    <div className="sr-badge-row">
      <span
        className={`sr-badge${due ? ' sr-badge-due' : ''}`}
        data-testid="sr-badge"
        data-state={due ? 'due' : 'learning'}
        data-box={filled}
        role="img"
        aria-label={`Spaced repetition: ${filled} of ${MAX_BOX}${due ? ', due' : ''}`}
      >
        {Array.from({ length: MAX_BOX }, (_, i) => (
          <span key={i} className={`sr-dot${i < filled ? ' sr-dot-on' : ''}`} />
        ))}
      </span>
      {caught}
    </div>
  );
}

/** The flashcard deck's "N due" and "N learning": flashDueCounts, the numbers Home reads. */
export function dueCount(deck: Record<string, SrCard>, now: number): Pick<SrDueCounts, 'review' | 'learning'> {
  const { review, learning } = flashDueCounts(deck, now);
  return { review, learning };
}
