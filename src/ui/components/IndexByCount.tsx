import type { Deviation } from '../../engine/deviations';
import { groupByIndex, type IndexGroup } from '../../drills/indexPath';
import { signed } from '../../drills/signed';
import { toEntry } from '../screens/indexChart';
import './indexByCount.css';

/**
 * Owner 2026-11-06: the indices grouped by the count they change at --
 * "+3: insurance, 12 v 2 stand, 10 v A double, 9 v 7 double" -- highest
 * first, then 0, then the counts below zero.
 */
export function IndexByCountList({ devs }: { devs: readonly Deviation[] }) {
  const byId = new Map(devs.map((d) => [d.id, d]));
  const groups = groupByIndex(devs);
  const below = groups.filter((g) => g.value < 0);
  const rest = groups.filter((g) => g.value >= 0);
  const block = (g: IndexGroup) => (
    <div
      className="ibc-group"
      key={g.value}
      data-index-value={g.value}
    >
      <div className="ibc-value">{g.value === 0 ? '0' : signed(g.value)}</div>
      <ul className="ibc-rows">
        {g.ids.map((id) => {
          const e = toEntry(byId.get(id)!);
          return (
            <li key={id} className="ibc-row">
              <span className="ibc-hand">
                {e.hand} <span className="ibc-v">v</span> {e.dealer}
              </span>
              <span className="ibc-play" data-family={e.family}>
                {e.play}
                {e.below !== null && <span className="ibc-below"> · {e.below}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
  return (
    <div className="ibc" data-testid="index-by-count">
      <p className="ibc-note">At this count or higher, make the play.</p>
      {rest.map(block)}
      {below.length > 0 && (
        <>
          <p className="ibc-note ibc-note-below">Below zero: stand at this count or higher, hit below it.</p>
          {below.map(block)}
        </>
      )}
    </div>
  );
}
