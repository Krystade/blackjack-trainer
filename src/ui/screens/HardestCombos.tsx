import { COMBO_MIN_ANSWERS, hardestCombos, type ComboStats } from '../../drills/comboStats';
import './hardestCombos.css';

/**
 * Note 1 (owner 2026-11-30): the hard totals where one combo is clearly harder
 * for you than the others -- slower, or missed more -- from every drill and Play.
 */
export function HardestCombos({ combos }: { combos: ComboStats | undefined }) {
  const groups = hardestCombos(combos);
  if (groups.length === 0) {
    return (
      <p className="stats-detail" data-testid="combos-empty">
        Nothing stands out yet. Each combo needs {COMBO_MIN_ANSWERS} answers, and a total needs two combos to compare.
      </p>
    );
  }
  return (
    <div className="combos" data-testid="hardest-combos">
      <p className="stats-detail">Same total, same play, different cards. The drills deal the slow ones more often.</p>
      <table className="combos-table">
        <thead>
          <tr>
            <th scope="col">Hand</th>
            <th scope="col">Cards</th>
            <th scope="col" className="num">Right</th>
            <th scope="col" className="num">Time</th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.total}>
            {g.rows.map((r, i) => (
              <tr key={r.key} className={r.hard ? 'is-hard' : undefined} data-combo={r.key}>
                <td>{i === 0 ? `Hard ${g.total}` : ''}</td>
                <td className="combo-cards">{r.label}</td>
                <td className="num">{Math.round((1 - r.missRate) * 100)}%</td>
                <td className="num">{r.paceMs === undefined ? '—' : `${(r.paceMs / 1000).toFixed(1)} s`}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <p className="stats-detail">Bold: slower or missed more than your other cards for that total. Last 30 answers per combo.</p>
    </div>
  );
}
