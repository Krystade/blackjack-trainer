import { useEffect, useRef } from 'react';
import { ResultStrip } from './ResultStrip';
import { revealAboveBar } from '../revealAboveBar';
import { plainCellLabel } from '../../drills/cellLabel';
import { CLASS_COPY } from '../mistakeCopy';
import {
  correctLine,
  isTimeout,
  progressLostLine,
  resultHandLine,
  resultPlayLabel,
  undoneLine,
  type HandResult,
} from '../handResult';
import { undoLabel } from '../wrongTap';
import './handResultStrip.css';
import './wrongTap.css';
import './handResultIndex.css';

/**
 * B1 `HandResultStrip`: the previous hand's result, shown while the next hand
 * is already up (#8, #14, #17), built on the shared ResultStrip shell.
 *
 * Everything printed comes from `result`, a snapshot taken when the answer
 * was graded (ui/handResult.ts) -- never from the hand now on screen. "Show
 * on chart" hands that snapshot back to the caller for the same reason (#10).
 *
 * - Correct: one line, "Correct! A,2 v 7 — Hit", fading after 2.5s.
 * - Wrong: the exact cards, what you played, the right play, the reason, and
 *   in mastery the progress the miss cost. It stays until the next answer.
 */
/**
 * D6: the strip is about the hand BEFORE the one on screen, and in Mixed the
 * two can carry different true counts ("TC +5" above, "at TC -1" in the box).
 * A muted eyebrow on the same line says so without costing height.
 */
export function LastHand({ text = 'Last hand' }: { text?: string }) {
  return (
    <span className="hand-result-eyebrow" data-testid="last-hand-eyebrow">
      {text}
    </span>
  );
}

export function HandResultStrip({
  result,
  onShowChart,
  onWrongTap,
}: {
  result: HandResult;
  /** Opens the chart on the ANSWERED hand. Omitted when there is no chart
   *  cell for it (an insurance question). */
  onShowChart?: (result: HandResult) => void;
  /** #22 / spec 2026-12-12 §7: withdraws this answer ("Wrong tap" on a miss,
   *  "Undo" on a correct one). Passed only while it can still be withdrawn,
   *  i.e. until the next answer, and never in Play's test mode. */
  onWrongTap?: () => void;
}) {
  // D5: a miss is the strip that must be read; lift it out from under the
  // sticky answer bar on a short phone.
  const missRef = useRef<HTMLDivElement>(null);
  const isMiss = !result.undone && !result.correct;
  useEffect(() => {
    if (isMiss) revealAboveBar(missRef.current);
  }, [isMiss, result.id]);

  if (result.undone) {
    return (
      <ResultStrip id={result.id} tone="ok">
        <div className="hand-result" data-cell-id={result.cellId} data-result-id={result.id}>
          <div className="hand-result-row">
            <LastHand />
            <div className="hand-result-undone" data-testid="hand-result-undone">
              {undoneLine(result)}
            </div>
          </div>
        </div>
      </ResultStrip>
    );
  }

  const sr = result.sr ? (
    <div className="feedback-sr hand-result-sr" data-box={result.sr.box}>
      {result.sr.text}
    </div>
  ) : null;

  // #53: whether an index applied, right or wrong.
  const indexNote = result.indexNote ? (
    <div className="hand-result-index" data-testid="hand-result-index">
      {result.indexNote}
    </div>
  ) : null;

  if (result.correct) {
    // Kept past the fade, until the next answer (spec §7).
    const undo = onWrongTap && (
      <button type="button" className="hand-result-wrongtap" onClick={onWrongTap}>
        {undoLabel(true)}
      </button>
    );
    return (
      <ResultStrip id={result.id} tone="ok" keep={undo}>
        <div className="hand-result" data-cell-id={result.cellId} data-result-id={result.id}>
          <div className="hand-result-row">
            <LastHand />
            <div className="hand-result-ok result-correct">{correctLine(result)}</div>
          </div>
          {result.label && <div className="hand-result-label quiz-label">{result.label}</div>}
          {indexNote}
          {/* Right or wrong, the table this was asked for is worth saying. */}
          {result.note && <p className="hand-result-note quiz-table-note">{result.note}</p>}
          {sr}
        </div>
      </ResultStrip>
    );
  }

  const copy =
    result.classification && result.classification !== 'correct'
      ? CLASS_COPY[result.classification]
      : undefined;
  const reason = plainCellLabel(result.reason);

  return (
    <ResultStrip id={result.id} tone="miss">
      <div ref={missRef} className="hand-result" data-cell-id={result.cellId} data-result-id={result.id}>
        <div className="hand-result-head">
          <LastHand />
          {/* `result-wrong` is the app-wide hook for a graded miss. */}
          <span className="hand-result-verdict result-wrong">{isTimeout(result) ? 'Too slow' : 'Wrong'}</span>
          <span className="hand-result-hand" data-testid="hand-result-hand">
            {resultHandLine(result)}
          </span>
          {onWrongTap && (
            <button type="button" className="hand-result-wrongtap" onClick={onWrongTap}>
              {undoLabel(false)}
            </button>
          )}
        </div>
        {result.progressLost && (
          <div className="hand-result-lost mastery-reset-banner" role="alert">
            {progressLostLine(result.progressLost)}
          </div>
        )}
        <div className="hand-result-plays">
          <span className="hand-result-play">
            You played <strong data-testid="hand-result-taken">{resultPlayLabel(result.taken)}</strong>
          </span>
          <span className="hand-result-play">
            Right play <strong data-testid="hand-result-expected">{resultPlayLabel(result.expected)}</strong>
          </span>
        </div>
        {indexNote}
        <div className="hand-result-foot">
          <p className="hand-result-reason">
            {copy && <span className="hand-result-class">{copy.label}. </span>}
            {reason}
          </p>
          {onShowChart && (
            <button type="button" className="hand-result-chart-btn" onClick={() => onShowChart(result)}>
              Show on chart
            </button>
          )}
        </div>
        {/* No table note on a miss: at 375x812 it pushed the next hand's
            answer buttons below the fold. The rules chip (#26) has already
            said, before the answer, that surrender was off, and "Show on
            chart" opens the overlay's own note reconciling the graded play
            with the chart cell. */}
        {sr}
      </div>
    </ResultStrip>
  );
}
