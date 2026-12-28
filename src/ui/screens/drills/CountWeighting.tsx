import type { Settings } from '../../../store/types';
import type { CountDrillBias } from '../../../drills/countDrill';
import { Segmented } from '../Settings';
import { Term } from '../../glossary';

/**
 * Owner 2026-11-06: one weighting, shared by the Count drill, the True count
 * drill and Produce the true count (settings.drill.countBias).
 */
export function CountWeighting({
  settings,
  onSettingsChange,
}: {
  settings: Settings;
  onSettingsChange: (s: Settings) => void;
}) {
  const value = settings.drill.countBias;
  return (
    <>
      <div className="settings-row">
        <span className="settings-label">
          <Term id="weighting">Weighting</Term>
        </span>
        <Segmented<CountDrillBias>
          options={[
            { value: 'none', label: 'Random' },
            { value: 'negative', label: 'Down' },
            { value: 'positive', label: 'Up' },
            { value: 'big', label: 'Big' },
          ]}
          value={value}
          onChange={(v) => onSettingsChange({ ...settings, drill: { ...settings.drill, countBias: v } })}
        />
      </div>
    </>
  );
}
