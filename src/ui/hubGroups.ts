import type { Profile, Settings } from '../store/types';
import { DEFAULT_TC_ROUNDING } from '../engine/count';
import { FAB_4_MIN_DECKS } from '../engine/deviations';
import { wongExitTcOf } from '../engine/wong';
import { signed } from '../drills/signed';
import { shotClockLabel } from '../drills/shotClock';
import { THEMES, normalizeTheme } from './theme';
import { cutDecksOf, gradesDeviations } from './profileOptions';
import { checksShown } from './whatToCheck';
import { dealerPaceSec } from './dealerPace';

/**
 * Owner 2026-12-11 (settings hub): every setting in one Settings screen, in
 * these groups. The first five edit the ACTIVE profile; the rest the app.
 * settingsRegistry.ts gives every setting one of these as its home.
 */
export type HubGroupId =
  | 'counting'
  | 'betting'
  | 'rules'
  | 'seats'
  | 'checks'
  | 'sound'
  | 'car'
  | 'drills'
  | 'look'
  | 'advanced';

export type HubSection = 'profile' | 'app' | 'advanced';

/** The icon tile's colour: a theme token pair, so every theme keeps its contrast. */
export type HubTone = 'accent' | 'double' | 'stand' | 'split' | 'hit' | 'surrender';

export interface HubGroup {
  id: HubGroupId;
  name: string;
  section: HubSection;
  icon: string;
  tone: HubTone;
}

// U+FE0E keeps iOS from drawing a glyph as a colour emoji.
export const HUB_GROUPS: readonly HubGroup[] = [
  { id: 'counting', name: 'Counting', section: 'profile', icon: '+1', tone: 'double' },
  { id: 'betting', name: 'Betting & bankroll', section: 'profile', icon: '$', tone: 'stand' },
  { id: 'rules', name: 'Table rules', section: 'profile', icon: '▤', tone: 'surrender' },
  { id: 'seats', name: 'Seats & dealer', section: 'profile', icon: '☺︎', tone: 'split' },
  { id: 'checks', name: 'What Play checks', section: 'profile', icon: '✓', tone: 'hit' },
  { id: 'sound', name: 'Sound & voice', section: 'app', icon: '♪', tone: 'double' },
  { id: 'car', name: 'Car & wheel', section: 'app', icon: '⊙', tone: 'surrender' },
  { id: 'drills', name: 'Drills', section: 'app', icon: '◐', tone: 'split' },
  { id: 'look', name: 'Look & feel', section: 'app', icon: '☼︎', tone: 'stand' },
  { id: 'advanced', name: 'Advanced', section: 'advanced', icon: '⋯', tone: 'surrender' },
];

/** Advanced has no heading: its one row already says it. */
export const HUB_SECTION_TITLES: Record<HubSection, string | null> = {
  profile: 'Blackjack · this profile',
  app: 'The app',
  advanced: null,
};

export function hubGroup(id: HubGroupId): HubGroup {
  return HUB_GROUPS.find((g) => g.id === id)!;
}

const ROUNDING_NAME = { floor: 'Floor', truncate: 'Truncate', round: 'Round' } as const;
const DEPTH_NAME = { whole: 'whole', half: '½', quarter: '¼' } as const;
const WEIGHTING_NAME = { none: 'Random', negative: 'Down', positive: 'Up', big: 'Big' } as const;
const ROUTE_NAME = { auto: 'auto', phone: 'phone speaker', bluetooth: 'Bluetooth' } as const;

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The one line under a group's row on the hub: what it is set to now. */
export function groupSummary(id: HubGroupId, profile: Profile, settings: Settings): string {
  const parts = ((): Array<string | false> => {
    switch (id) {
      case 'counting': {
        const { rules } = profile;
        const fab4 = profile.surrenderIndices === true && rules.ls && rules.decks >= FAB_4_MIN_DECKS;
        return [
          ROUNDING_NAME[profile.tcRounding ?? DEFAULT_TC_ROUNDING],
          `Fab 4 ${fab4 ? 'on' : 'off'}`,
          profile.bjaExtras === true && !rules.s17 && 'BJA extras',
          `deck estimation ${DEPTH_NAME[profile.playDepth ?? 'half']}`,
          !gradesDeviations(profile) && 'no deviations',
        ];
      }
      case 'betting': {
        const units = profile.spread.map((r) => r.units);
        return profile.betSpreadOn
          ? [
              `Ramp ${Math.min(...units)}–${Math.max(...units)}`,
              profile.unitDollars !== undefined && `$${profile.unitDollars} unit`,
              `wong out at ${signed(wongExitTcOf(profile.wongExitTc))}`,
            ]
          : [
              'Flat bets',
              profile.unitDollars !== undefined && `$${profile.unitDollars} unit`,
              `bankroll ${profile.bankrollStart}`,
            ];
      }
      case 'rules': {
        const r = profile.rules;
        return [
          plural(r.decks, 'deck', 'decks'),
          r.s17 ? 'S17' : 'H17',
          r.das && 'DAS',
          r.ls && 'LS',
          r.rsa && 'RSA',
          r.bj65 ? '6:5' : '3:2',
          profile.hotShoe === true && 'hot shoe',
        ];
      }
      case 'seats': {
        const { seats } = profile;
        return [
          seats.playerHands > 1 && `${seats.playerHands} hands`,
          seats.bots === 0 ? 'Solo' : `${seats.bots} with you`,
          `cut card ${cutDecksOf(profile)} behind`,
          settings.dealerPaceOn === true ? `pace ${dealerPaceSec(settings)}s` : 'pace off',
        ];
      }
      case 'checks': {
        const on = checksShown(profile, settings);
        return [
          'Basic strategy',
          on.count && `count every ${profile.countCheckEvery}`,
          on.deviations && 'deviations',
          on.bets && 'bets',
          on.dealerMistakes && 'dealer mistakes',
          on.distractions && 'distractions',
        ];
      }
      case 'sound': {
        const a = settings.audio;
        if (!a.enabled) return ['Off'];
        return [
          `Volume ${Math.round(a.volume * 100)}%`,
          `rate ${a.rate.toFixed(1)}×`,
          `answer pause ${(a.answerPauseMs / 1000).toFixed(1)} s`,
        ];
      }
      case 'car':
        return [
          settings.drill.wheelMode === 'answer' ? 'Wheel answers' : 'Wheel talks',
          `route ${ROUTE_NAME[settings.audio.audioRoute ?? 'auto']}`,
          settings.audio.dimZones && 'dim screen',
        ];
      case 'drills':
        return [
          `Shot clock ${shotClockLabel(settings.drill.shotClockMs)}`,
          `weighting ${WEIGHTING_NAME[settings.drill.countBias]}`,
        ];
      case 'look': {
        const theme = THEMES.find((t) => t.id === normalizeTheme(settings.theme))!;
        const goal = settings.habits?.goal ?? 'normal';
        return [
          theme.name,
          settings.handedness === 'left' ? 'left-handed' : 'right-handed',
          `goal ${goal[0]!.toUpperCase()}${goal.slice(1)}`,
        ];
      }
      case 'advanced': {
        const taught = Object.keys(settings.audio.voiceAliases ?? {}).length;
        return [taught === 0 ? 'No words taught' : `${plural(taught, 'word', 'words')} taught`, 'tests', 'log', 'offline'];
      }
    }
  })();
  return parts.filter((p): p is string => typeof p === 'string').join(' · ');
}

/**
 * A one-shot hand-off into the hub: a tab gear's "All settings" opens it at
 * that tab's group. `exitOnBack`: Back leaves for where it came from rather
 * than the hub's list. Read once by the hub on mount, and cleared as read.
 */
export interface HubLaunch {
  group: HubGroupId;
  exitOnBack?: boolean;
}

let pending: HubLaunch | null = null;

export function setHubLaunch(l: HubLaunch): void {
  pending = l;
}

export function takeHubLaunch(): HubLaunch | null {
  const l = pending;
  pending = null;
  return l;
}
