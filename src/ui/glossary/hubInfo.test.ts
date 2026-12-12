import { describe, expect, it } from 'vitest';
import settingsHub from '../screens/SettingsHub.tsx?raw';
import settings from '../screens/Settings.tsx?raw';
import profileGroups from '../screens/ProfileGroups.tsx?raw';
import audioRoute from '../screens/AudioRouteSettings.tsx?raw';
import countWeighting from '../screens/drills/CountWeighting.tsx?raw';
import playControls from '../components/ProfilePlayControls.tsx?raw';
import tableControls from '../components/TableControls.tsx?raw';
import termsSrc from './terms.ts?raw';
import { HUB_GROUPS } from '../hubGroups';
import { TERMS, type TermId } from './terms';

/**
 * Owner 2026-12-12 (settings info marks): every hub group page's title opens
 * a sheet about the group, and every setting entry added for the hub is drawn
 * by a control the hub renders. A source check, like wiring.test.ts.
 */
const HUB_SOURCES = [settingsHub, settings, profileGroups, audioRoute, countWeighting, playControls, tableControls];

/** The ids listed after the hub's settings comment in the TermId union. */
function settingIds(): TermId[] {
  const union = termsSrc.slice(termsSrc.indexOf('export type TermId'), termsSrc.indexOf('export interface TermEntry'));
  const after = union.slice(union.indexOf('settings a beginner may not follow'));
  return [...after.matchAll(/\| '([^']+)'/g)].map((m) => m[1] as TermId);
}

describe('settings hub info marks', () => {
  it('every hub group has a title sheet, and the page title opens it', () => {
    for (const g of HUB_GROUPS) {
      const id = `hub-${g.id}` as TermId;
      expect(TERMS, g.id).toHaveProperty(id);
      expect(TERMS[id].label, g.id).toBe(g.name);
    }
    expect(settingsHub).toContain('<Term id={`hub-${group.id}`}>');
  });

  it('lists the settings entries (the check below can find them)', () => {
    const ids = settingIds();
    expect(ids.length).toBeGreaterThanOrEqual(25);
    for (const id of ids) expect(TERMS, id).toHaveProperty(id);
  });

  it.each(settingIds())('%s is drawn by a hub control', (id) => {
    const quoted = new RegExp(`["'\`]${id}["'\`]`);
    expect(HUB_SOURCES.some((src) => quoted.test(src))).toBe(true);
  });

  it('the check can fail (an id nothing draws is caught)', () => {
    expect(HUB_SOURCES.some((src) => /["'`]not-a-setting["'`]/.test(src))).toBe(false);
  });
});
