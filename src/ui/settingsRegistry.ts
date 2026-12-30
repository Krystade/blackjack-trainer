import type { HubGroupId } from './hubGroups';

/**
 * Owner 2026-11-06 (settings overhaul, step 1): every setting the app stores,
 * with its ONE home and the shortcut sheets that may also show it.
 * settingsRegistry.test.ts holds the surfaces to it so a setting cannot
 * quietly gain a second home or drift between copies.
 *
 * Owner 2026-12-11 (settings hub): the home is the Settings hub group the
 * setting is in (ui/hubGroups.ts). A drill's own options (`inDrill`) are
 * drawn in that drill's Options fold; their group is Drills, which says so.
 * Shortcuts: the tab gear sheets ('play', 'charts', 'drills').
 */
export type SettingHome = HubGroupId;
export type SettingShortcut = 'play' | 'charts' | 'drills';

export interface SettingEntry {
  /** Storage path: 'profile.<field>' or 'settings.<field>'. */
  path: string;
  /** The control's label, the same on every surface. Null: no single control (a list, a picker). */
  label: string | null;
  home: SettingHome;
  shortcuts?: SettingShortcut[];
  /** Drawn in each drill's own Options, not on the hub's Drills page. */
  inDrill?: true;
}

const p = (path: string, label: string | null, home: SettingHome, shortcuts?: SettingShortcut[]): SettingEntry => ({
  path,
  label,
  home,
  shortcuts,
});

export const SETTINGS_REGISTRY: readonly SettingEntry[] = [
  // ---- Sound & voice ----
  p('settings.audio.enabled', 'Audio enabled', 'sound'),
  p('settings.audio.volume', 'Volume', 'sound'),
  p('settings.audio.chimeVolume', 'Chime volume', 'sound'),
  p('settings.audio.rate', 'Speech rate', 'sound'),
  p('settings.audio.muted', null, 'sound'),
  p('settings.audio.verbosity', 'Verbosity', 'sound'),
  p('settings.audio.voiceURI', 'Voice', 'sound'),
  p('settings.audio.useClips', null, 'sound'),
  p('settings.audio.clipVoice', 'Clip voice', 'sound'),
  p('settings.audio.answerPauseMs', 'Answer pause', 'sound'),

  // ---- Car & wheel ----
  p('settings.drill.wheelMode', 'The two wheel buttons', 'car'),
  p('settings.audio.audioRoute', 'Audio route', 'car'),
  p('settings.audio.routeStrategy', null, 'car'),
  p('settings.audio.dimZones', 'Dim screen (tap zones stay live)', 'car'),

  // ---- Look & feel ----
  p('settings.theme', null, 'look'),
  p('settings.handedness', 'Handedness', 'look'),
  p('settings.habits.goal', null, 'look'),

  // ---- Advanced ----
  p('settings.audio.voiceAliases', null, 'advanced'),

  // ---- Counting (the profile) ----
  p('profile.tcRounding', 'True count rounding', 'counting'),
  p('profile.surrenderIndices', 'Surrender deviations (Fab 4)', 'counting'),
  p('profile.bjaExtras', 'BJA H17 extra deviations', 'counting'),
  p('profile.playDepth', 'Deck estimation', 'counting', ['play']),
  p('profile.gradeDeviations', 'Grade with deviations', 'counting'),

  // ---- Betting & bankroll (the profile) ----
  p('profile.betSpreadOn', 'Vary bets with the count', 'betting'),
  p('profile.spread', null, 'betting'),
  p('profile.coverBets', 'Cover bets: allow one step off the ramp', 'betting'),
  p('profile.bankrollStart', 'Starting bankroll', 'betting'),
  p('profile.unitDollars', '$ per unit', 'betting'),
  p('profile.wongExitTc', 'Get out at TC', 'betting'),
  p('profile.wongInTc', 'Get in at TC ≥', 'betting'),
  p('profile.startShoeOut', 'Start each shoe out', 'betting'),
  p('profile.cvcx', null, 'betting'),
  p('profile.sideBet', null, 'betting'),
  // Track 3 / D11: a display setting (every profile), with a live shortcut in Play's gear.
  p('settings.showChips', 'Show chips', 'betting', ['play']),

  // ---- Table rules (the profile) ----
  p('profile.name', 'Profile name', 'rules'),
  p('profile.rules.decks', null, 'rules', ['charts']),
  p('profile.rules.s17', null, 'rules', ['charts']),
  p('profile.rules.das', 'Double after split (DAS)', 'rules', ['charts']),
  p('profile.rules.ls', 'Late surrender (LS)', 'rules', ['charts']),
  p('profile.rules.rsa', 'Resplit aces (RSA)', 'rules'),
  p('profile.rules.bj65', '6:5 blackjack payout', 'rules'),
  p('profile.dealerAlwaysPlaysOut', 'Dealer always shows the hole card', 'rules'),
  p('profile.hotShoe', 'Hot shoe (practice)', 'rules'),

  // ---- Seats & dealer (the profile, and the app-wide dealer) ----
  p('profile.seats.playerHands', 'Your hands per round', 'seats'),
  p('profile.seats.bots', 'Players with you', 'seats', ['play']),
  p('profile.seats.botMistakePct', 'Bot mistakes', 'seats'),
  p('profile.seats.playerPosition', 'Your seat', 'seats'),
  p('profile.penetration', 'Cut card', 'seats'),
  p('profile.cutDecks', null, 'seats'),
  p('profile.cutVary', 'Vary ±0.5 decks', 'seats'),
  p('settings.feedbackMode', 'Feedback', 'seats', ['play']),
  p('settings.dealSpeedMs', 'Deal speed', 'seats', ['play']),
  p('settings.dealerPaceOn', 'Dealer pace clock', 'seats'),
  p('settings.dealerPaceSec', 'Dealer pace', 'seats'),
  p('settings.dealerMistakesMode', null, 'seats'),
  p('settings.losingShoe', 'Losing shoe', 'seats', ['play']),

  // ---- What Play checks (T1-1B) ----
  p('profile.playChecks.count', 'Count checks', 'checks'),
  p('profile.playChecks.deviations', 'Deviations', 'checks'),
  p('profile.playChecks.bets', 'Bet checks', 'checks'),
  p('settings.tableChecks.dealerMistakes', 'Dealer mistakes', 'checks'),
  p('settings.tableChecks.distractions', 'Distractions', 'checks'),
  // Owner 2026-11-09: under the Distractions switch, while it is on.
  p('settings.playDistractionFreq', 'How often', 'checks'),
  p('settings.playDistractionDifficulty', 'Difficulty', 'checks'),
  // Owner 2026-11-10: Sums, Other table or Mix, with the two above.
  p('settings.playDistractionType', 'Kind', 'checks'),
  p('profile.countCheckEvery', 'Count check every', 'checks'),
  p('profile.countCheckAsk', 'Count checks ask', 'checks'),

  // ---- Drills: drill-wide on the hub, the rest in each drill's Options ----
  p('settings.drill.shotClockMs', 'Shot clock', 'drills', ['drills']),
  // Owner 2026-11-06: one weighting for the Count, True count and Produce the true count drills.
  p('settings.drill.countBias', 'Weighting', 'drills'),
  ...[
    'flashCategory', 'scopes', 'deck', 'custom', 'customListId', 'markers', 'fallbacks', 'withCount', 'speedMode',
    'countTableMode', 'countTableRounds', 'countTableDeal', 'countShowHiLo', 'countGroup', 'countIntervalMs',
    'countLengthCards', 'countManual', 'quizIndex', 'quizAsk', 'countTimedStartMs', 'quizDistractorPct', 'timedAdaptive',
    'distractionFreq', 'distractionMode', 'distractionDifficulty', 'countCheckpoints', 'flashByConfusability',
    'depthResolution', 'messyCards', 'pacePressure', 'countPaceRamp',
  ].map((k): SettingEntry => ({ ...p(`settings.drill.${k}`, null, 'drills'), inDrill: true })),
];

/**
 * Stored but not settings: identity, versioning, bookkeeping, and the legacy
 * copies that predate profiles (migrated into the profile on load).
 */
export const NOT_SETTINGS: readonly string[] = [
  'profile.id',
  'settings.version',
  'settings.lastDrive',
  'settings.driveChoice',
  'settings.betSpreadOn',
  'settings.spread',
  'settings.bankrollStart',
  'settings.countCheckEvery',
  'settings.penetration',
  'settings.dealerMistakes',
  'profile.backCount',
  'profile.bankrollNow',
];

export function settingEntry(path: string): SettingEntry | undefined {
  return SETTINGS_REGISTRY.find((e) => e.path === path);
}
