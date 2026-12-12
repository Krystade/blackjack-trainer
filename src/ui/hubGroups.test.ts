import { describe, expect, it } from 'vitest';
import { HUB_GROUPS, groupSummary, setHubLaunch, takeHubLaunch } from './hubGroups';
import { makeDefaultProfile } from '../store/profiles';
import { DEFAULT_SETTINGS } from '../store/types';
import type { Profile, Settings } from '../store/types';

const base = (): { profile: Profile; settings: Settings } => ({
  profile: makeDefaultProfile(),
  settings: structuredClone(DEFAULT_SETTINGS),
});

describe('settings hub groups (owner 2026-12-11)', () => {
  it('has ten groups, the five profile ones first, Advanced last', () => {
    expect(HUB_GROUPS.map((g) => g.id)).toEqual([
      'counting', 'betting', 'rules', 'seats', 'checks', 'sound', 'car', 'drills', 'look', 'advanced',
    ]);
    expect(HUB_GROUPS.filter((g) => g.section === 'profile')).toHaveLength(5);
    expect(HUB_GROUPS.at(-1)!.section).toBe('advanced');
  });

  it('every summary is one non-empty line', () => {
    const { profile, settings } = base();
    for (const g of HUB_GROUPS) {
      const s = groupSummary(g.id, profile, settings);
      expect(s.length, g.id).toBeGreaterThan(0);
      expect(s).not.toMatch(/\n|false|undefined|NaN/);
    }
  });

  it('summaries follow the current values, not fixed text', () => {
    const { profile, settings } = base();
    profile.tcRounding = 'floor';
    profile.rules = { ...profile.rules, decks: 2, s17: true, das: false, ls: false, bj65: true };
    profile.betSpreadOn = true;
    profile.spread = [{ minTc: -99, units: 1 }, { minTc: 3, units: 12 }];
    profile.unitDollars = 25;
    profile.wongExitTc = -1;
    profile.seats = { ...profile.seats, bots: 2 };
    profile.playChecks = { count: true, deviations: false, bets: true };
    profile.countCheckEvery = 7;
    settings.audio = { ...settings.audio, enabled: false };
    settings.drill = { ...settings.drill, wheelMode: 'answer', shotClockMs: 8000, countBias: 'big' };
    settings.theme = 'bone-ink';
    settings.handedness = 'left';

    expect(groupSummary('counting', profile, settings)).toMatch(/^Floor · Fab 4 off · deck estimation ½$/);
    expect(groupSummary('betting', profile, settings)).toBe('Ramp 1–12 · $25 unit · wong out at −1');
    expect(groupSummary('rules', profile, settings)).toBe('2 decks · S17 · 6:5');
    expect(groupSummary('seats', profile, settings)).toMatch(/^2 with you · cut card [\d.]+ behind · pace off$/);
    expect(groupSummary('checks', profile, settings)).toBe('Basic strategy · count every 7 · bets');
    expect(groupSummary('sound', profile, settings)).toBe('Off');
    expect(groupSummary('car', profile, settings)).toBe('Wheel answers · route auto');
    expect(groupSummary('drills', profile, settings)).toBe('Shot clock 8s · weighting Big');
    expect(groupSummary('look', profile, settings)).toBe('Bone & Ink · left-handed · goal Normal');
  });

  it('the launch is handed across one navigation and cleared as read', () => {
    expect(takeHubLaunch()).toBeNull();
    setHubLaunch({ group: 'checks', exitOnBack: true });
    expect(takeHubLaunch()).toEqual({ group: 'checks', exitOnBack: true });
    expect(takeHubLaunch()).toBeNull();
  });
});
