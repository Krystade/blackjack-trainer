import type { Screen } from '../../App';
import type { Settings } from '../../../store/types';
import { saveSettings } from '../../../store/persist';
import type { GuidedSession } from '../../../guided/session';
import { noteGuidedPriorModes, setGuidedLaunch } from '../../../guided/launch';
import { setDrillLaunch } from '../../drillLaunch';
import { isEyesFreeOn, setEyesFreeOn } from '../../eyesFreeSession';
import { isVoiceOn, setVoiceOn } from '../../voiceSession';
import { withAudioEnabled } from '../../audioGate';
import { speak } from '../../../audio/speech';
import { speechOptsFrom } from '../../../audio/speechOpts';

/**
 * Open a guided session from Home: the guided card's Start and Resume, and the
 * Drive row. A Drive session's first line is spoken here, inside the tap that
 * unlocks audio.
 */
export function launchGuided(
  session: GuidedSession,
  spoken: string | null,
  {
    settings,
    onSettingsChange,
    onNavigate,
  }: { settings: Settings; onSettingsChange: (s: Settings) => void; onNavigate: (screen: Screen) => void },
): void {
  noteGuidedPriorModes({ eyesFree: isEyesFreeOn(), voice: isVoiceOn() });
  if (session.drive) {
    const next = settings.audio.enabled ? settings : withAudioEnabled(settings);
    if (next !== settings) {
      saveSettings(next);
      onSettingsChange(next);
    }
    setEyesFreeOn(true, 'guided-start');
    setVoiceOn(true, 'guided-start');
    if (spoken) speak(spoken, { ...speechOptsFrom(next.audio, { interrupt: true }), protect: true });
  } else {
    setEyesFreeOn(false, 'guided-start');
    setVoiceOn(false, 'guided-start');
  }
  setGuidedLaunch(session);
  setDrillLaunch('guided');
  onNavigate('drills');
}
