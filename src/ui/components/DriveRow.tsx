import './driveRow.css';

export type DriveChoice = 'drill' | 'guided';

/**
 * Owner 2026-12-28: Home's one Drive control. It replaces "Drive: <drill>"
 * under Next step and the guided card's own Drive. The switch picks the last
 * eyes-free drill or a guided session and is remembered, so the usual one is a
 * single tap. With no drill driven yet there is nothing to switch.
 */
export function DriveRow({
  drill,
  guided,
  choice,
  onChoose,
  onDrive,
}: {
  /** The last eyes-free or voice drill, or null when there is none. */
  drill: string | null;
  /** The guided side's words, e.g. "Guided 15 min". */
  guided: string;
  choice: DriveChoice;
  onChoose: (c: DriveChoice) => void;
  onDrive: () => void;
}) {
  const option = (c: DriveChoice, text: string) => (
    <button type="button" role="radio" aria-checked={choice === c} className="drive-row-option" onClick={() => onChoose(c)}>
      {text}
    </button>
  );
  return (
    <section className="drive-row" aria-label="Drive">
      {drill ? (
        <div className="drive-row-choice" role="radiogroup" aria-label="What to drive">
          {option('drill', drill)}
          {option('guided', guided)}
        </div>
      ) : (
        <span className="drive-row-only">{guided}</span>
      )}
      <button
        type="button"
        className="u-btn drive-row-go"
        aria-label={`Drive: ${choice === 'drill' && drill ? drill : 'Guided session'}`}
        onClick={onDrive}
      >
        Drive
      </button>
    </section>
  );
}
