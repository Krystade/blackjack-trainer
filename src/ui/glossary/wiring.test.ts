import { describe, expect, it } from 'vitest';
import charts from '../screens/Charts.tsx?raw';
import rulesChip from '../components/RulesChip.tsx?raw';
import profileGroups from '../screens/ProfileGroups.tsx?raw';
import trueCount from '../screens/drills/TrueCountDrillView.tsx?raw';
import produceTc from '../screens/drills/ProduceTcDrillView.tsx?raw';
import deckEst from '../screens/drills/DeckEstimationView.tsx?raw';
import indexTest from '../screens/drills/IndexTestView.tsx?raw';
import sideCount from '../screens/drills/SideCountDrillView.tsx?raw';
import countDrill from '../screens/drills/CountDrillView.tsx?raw';
import betSizing from '../screens/drills/BetSizingView.tsx?raw';
import ladderCard from '../screens/LadderCard.tsx?raw';
import drills from '../screens/Drills.tsx?raw';
import welcome from '../screens/WelcomeCard.tsx?raw';
import switchSuggestion from '../screens/SwitchSuggestion.tsx?raw';
import playControls from '../components/ProfilePlayControls.tsx?raw';
import tabSettings from '../components/TabSettingsButton.tsx?raw';
import { TERMS } from './terms';

/**
 * T2-2B: where the glossary is wired. A source check, so a refactor that
 * drops a screen's Term fails here rather than silently.
 */
const WIRED: Record<string, string> = {
  'Charts.tsx': charts,
  'RulesChip.tsx': rulesChip,
  // Owner 2026-12-11: the profile's controls moved from the edit form to the settings hub.
  'ProfileGroups.tsx': profileGroups,
  'TrueCountDrillView.tsx': trueCount,
  'ProduceTcDrillView.tsx': produceTc,
  'DeckEstimationView.tsx': deckEst,
  'IndexTestView.tsx': indexTest,
  'SideCountDrillView.tsx': sideCount,
  'CountDrillView.tsx': countDrill,
  'LadderCard.tsx': ladderCard,
  'Drills.tsx': drills,
  'WelcomeCard.tsx': welcome,
  'SwitchSuggestion.tsx': switchSuggestion,
  'ProfilePlayControls.tsx': playControls,
  'TabSettingsButton.tsx': tabSettings,
};

describe('glossary wiring', () => {
  it.each(Object.entries(WIRED))('%s renders a Term', (_name, src) => {
    expect(src).toMatch(/<Term(Text)?\b/);
  });

  it('every literal Term id in the wired screens is a real term', () => {
    for (const [name, src] of Object.entries(WIRED)) {
      for (const m of src.matchAll(/<Term id="([^"]+)"/g)) expect(TERMS, `${name}: ${m[1]}`).toHaveProperty(m[1]);
      for (const m of src.matchAll(/\bterm="([^"]+)"/g)) expect(TERMS, `${name}: ${m[1]}`).toHaveProperty(m[1]);
    }
  });

  it('Bet sizing is left to its own track (no Term there)', () => {
    expect(betSizing).not.toMatch(/<Term\b/);
  });

  it("the profile's $ per unit row stays as it was (another track adds a row under it)", () => {
    const line = profileGroups.split(/\r?\n/).find((l) => l.includes('label="$ per unit"'));
    expect(line).toBeDefined();
    expect(line).toContain('value={draft.unitDollars}');
  });
});
