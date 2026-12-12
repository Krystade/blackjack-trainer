import { describe, expect, it } from 'vitest';
import { NOT_SETTINGS, SETTINGS_REGISTRY } from './settingsRegistry';
import { HUB_GROUPS } from './hubGroups';
import types from '../store/types.ts?raw';
import settingsScreen from './screens/Settings.tsx?raw';
import settingsHub from './screens/SettingsHub.tsx?raw';
import profileGroups from './screens/ProfileGroups.tsx?raw';
import playControls from './components/ProfilePlayControls.tsx?raw';
import tabSheets from './components/TabSettingsButton.tsx?raw';
import tableControls from './components/TableControls.tsx?raw';
import audioRoute from './screens/AudioRouteSettings.tsx?raw';
import countWeighting from './screens/drills/CountWeighting.tsx?raw';
import whatToCheck from './whatToCheck.ts?raw';

const FILES: Record<string, string> = {
  '../store/types.ts': types,
  './screens/Settings.tsx': settingsScreen,
  './screens/SettingsHub.tsx': settingsHub,
  './screens/ProfileGroups.tsx': profileGroups,
  './components/ProfilePlayControls.tsx': playControls,
  './components/TabSettingsButton.tsx': tabSheets,
  './components/TableControls.tsx': tableControls,
  './screens/AudioRouteSettings.tsx': audioRoute,
  './screens/drills/CountWeighting.tsx': countWeighting,
  './whatToCheck.ts': whatToCheck,
};
const src = (f: string) => FILES[f]!;

/** Field names declared in an interface (or a nested `drill: {` block) of types.ts. */
function fields(block: RegExp): string[] {
  const t = src('../store/types.ts');
  const start = t.search(block);
  expect(start, `${block} found in types.ts`).toBeGreaterThanOrEqual(0);
  const out: string[] = [];
  let depth = 0;
  for (const line of t.slice(start).split('\n').slice(1)) {
    if (depth === 0) {
      const m = /^\s+([a-zA-Z0-9]+)\??:/.exec(line);
      if (m) out.push(m[1]!);
      if (/^\}/.test(line) || /^  \};/.test(line)) break;
    }
    depth += (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length;
    if (depth < 0) break;
  }
  return out;
}

/**
 * Owner 2026-12-11 (settings hub): what the hub draws. The app's groups are
 * in Settings.tsx (Drills in SettingsHub.tsx), the profile's in
 * ProfileGroups.tsx, from the shared controls the gear sheets draw too.
 */
const HUB_FILES = [
  './screens/Settings.tsx',
  './screens/SettingsHub.tsx',
  './screens/ProfileGroups.tsx',
  './components/ProfilePlayControls.tsx',
  './components/TableControls.tsx',
  './screens/AudioRouteSettings.tsx',
  './screens/drills/CountWeighting.tsx',
  // T1-1B: the What-to-check switches; their labels live in whatToCheck.ts.
  './whatToCheck.ts',
];
const SHORTCUT_FILES = ['./components/TabSettingsButton.tsx', './components/ProfilePlayControls.tsx', './components/TableControls.tsx', './screens/Settings.tsx'];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The label as a string literal, or as JSX text between two tags. */
const drawn = (text: string, label: string) =>
  text.includes(`"${label}"`) || text.includes(`'${label}'`) || new RegExp(`>\\s*${escape(label)}\\s*<`).test(text);

describe('settings registry (owner 2026-11-06)', () => {
  const paths = SETTINGS_REGISTRY.map((e) => e.path);

  it('lists each setting once', () => {
    expect(paths.length).toBe(new Set(paths).size);
    expect(paths.filter((x) => NOT_SETTINGS.includes(x))).toEqual([]);
  });

  it.each([
    ['profile', /^export interface Profile \{/m],
    ['settings', /^export interface Settings \{/m],
    ['settings.audio', /^export interface AudioSettings \{/m],
  ])('covers every field of %s', (prefix, re) => {
    const known = new Set([...paths, ...NOT_SETTINGS]);
    const missing = fields(re)
      .map((f) => `${prefix}.${f}`)
      .filter((k) => !known.has(k) && ![...known].some((x) => x.startsWith(`${k}.`)));
    expect(missing).toEqual([]);
  });

  it('covers every drill option', () => {
    const t = src('../store/types.ts');
    const body = t.slice(t.indexOf('  drill: {', t.indexOf('export interface Settings')));
    const drill = [...body.slice(0, body.indexOf('\n  };')).matchAll(/^    ([a-zA-Z0-9]+)\??:/gm)].map((m) => `settings.drill.${m[1]}`);
    expect(drill.length).toBeGreaterThan(10);
    expect(drill.filter((k) => !paths.includes(k))).toEqual([]);
  });

  // C1 (owner 2026-12-11): nothing is left without a place in Settings.
  it('maps every setting to a settings hub group', () => {
    const groups = new Set<string>(HUB_GROUPS.map((g) => g.id));
    expect(SETTINGS_REGISTRY.filter((e) => !groups.has(e.home)).map((e) => `${e.path} -> ${e.home}`)).toEqual([]);
    // Every group holds something, and only Drills holds the drills' own options.
    for (const g of HUB_GROUPS) expect(SETTINGS_REGISTRY.some((e) => e.home === g.id), g.id).toBe(true);
    expect(SETTINGS_REGISTRY.filter((e) => e.inDrill && e.home !== 'drills')).toEqual([]);
  });

  it('draws each labelled setting in the hub, and its shortcuts with the same label', () => {
    const problems: string[] = [];
    for (const e of SETTINGS_REGISTRY) {
      if (e.label === null || e.inDrill) continue;
      const has = (files: string[]) => files.some((f) => drawn(src(f), e.label!));
      if (!has(HUB_FILES)) problems.push(`${e.path}: "${e.label}" not drawn in the hub (${e.home})`);
      if (e.shortcuts?.some((s) => s !== 'drills') && !has(SHORTCUT_FILES)) problems.push(`${e.path}: "${e.label}" not in its shortcut sheet`);
    }
    expect(problems).toEqual([]);
  });

  it('the label check can fail: a label nothing draws is reported', () => {
    expect(HUB_FILES.some((f) => drawn(src(f), 'A setting nobody draws'))).toBe(false);
    expect(drawn('<span className="settings-label">Shot clock</span>', 'Shot clock')).toBe(true);
  });
});
