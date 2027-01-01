import { setEyesFreeOn, useEyesFreeStillShown } from '../eyesFreeSession';
import { isMicRefused, setVoiceOn } from '../voiceSession';
import './eyesFreeStill.css';

/**
 * Owner 2026-12-11: eyes-free is for driving, so while it is on the screen
 * shows nothing worth a glance -- no cards, no counts, no answers, nothing
 * that changes -- just this card over every screen, and one button (for when
 * parked) that turns eyes-free off and gives the screen back.
 *
 * Off under automation (`?e2e=1` or navigator.webdriver) unless a spec opts in with localStorage
 * `e2e.eyesFreeStill = '1'`: the audio specs drive the drill underneath, and
 * a card intercepting their taps would test the card, not the drill.
 */
export function EyesFreeStill() {
  const shown = useEyesFreeStillShown();
  if (!shown || !enabledHere()) return null;
  return (
    <div className="ef-still" role="dialog" aria-modal="true" aria-labelledby="ef-still-title" data-testid="eyes-free-still">
      <div className="ef-still-mid">
        <div className="ef-still-title" id="ef-still-title">
          Eyes-free
        </div>
        <div className="ef-still-sub">
          Listen and answer out loud.
          <br />
          This screen won&rsquo;t change.
        </div>
      </div>
      <button type="button" className="ef-still-off" onClick={turnOff}>
        Turn off eyes-free
      </button>
    </div>
  );
}

function turnOff(): void {
  // Eyes-free first: Home's Drive remembers the drill as it was last driven,
  // voice included, and a refused mic is not a change of mind about that.
  setEyesFreeOn(false, 'still-card');
  if (isMicRefused()) setVoiceOn(false, 'still-card-mic-refused');
}

function enabledHere(): boolean {
  if (typeof window === 'undefined') return false;
  // Any automated browser (navigator.webdriver), not only ?e2e=1: the audio
  // and offline projects run without the flag. A real phone never sets it.
  if (!window.location.search.includes('e2e=1') && !navigator.webdriver) return true;
  try {
    return window.localStorage.getItem('e2e.eyesFreeStill') === '1';
  } catch {
    return false;
  }
}
