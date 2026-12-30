import './driveRow.css';

/**
 * Home's Drive control: one tap back into the last drill run eyes-free or by
 * voice. No such drill yet, no row (ui/driveLaunch.ts).
 */
export function DriveRow({ drill, onDrive }: { drill: string; onDrive: () => void }) {
  return (
    <section className="drive-row" aria-label="Drive">
      <span className="drive-row-drill">{drill}</span>
      <button type="button" className="u-btn drive-row-go" aria-label={`Drive: ${drill}`} onClick={onDrive}>
        Drive
      </button>
    </section>
  );
}
