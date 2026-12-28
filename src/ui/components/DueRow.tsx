import type { DueCount } from '../screens/ladderRules';
import './dueCounts.css';

/**
 * Owner 2026-12-28: how many cards are due, at the top of Home. Next step only
 * says so past its own threshold (REVIEW_DUE_MIN); this row says it at any
 * count. Each figure starts a review of exactly those cards.
 */
export function DueRow({ due, onCells, onIndexes }: { due: DueCount; onCells: () => void; onIndexes: () => void }) {
  const cells = due.cells.length;
  const indexes = due.indexes.length;
  return (
    <section className="due-row" aria-label="Due for review" data-testid="due-row">
      <span className="due-row-label">Due for review</span>
      {due.total === 0 && <span className="due-row-none">None right now</span>}
      {cells > 0 && (
        <button type="button" className="due-row-btn" data-testid="due-cells" onClick={onCells}>
          <b>{cells}</b> {cells === 1 ? 'flashcard' : 'flashcards'}
        </button>
      )}
      {indexes > 0 && (
        <button type="button" className="due-row-btn" data-testid="due-indexes" onClick={onIndexes}>
          <b>{indexes}</b> {indexes === 1 ? 'deviation' : 'deviations'}
        </button>
      )}
    </section>
  );
}
