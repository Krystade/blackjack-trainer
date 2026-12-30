import { Suspense, startTransition, useEffect, useLayoutEffect, useState } from 'react';
import './app.css';
import './themeCues.css';
import './formControls.css';
// Wave X: a long press never selects text in the game (fields and logs opt back in).
import './selectGuard.css';
import { Home } from './screens/Home';
import { Drills } from './screens/Drills';
import { SettingsHub } from './screens/SettingsHub';
import { Charts } from './screens/Charts';
import { TabBar } from './components/TabBar';
import { MuteButton } from './components/MuteButton';
import { StorageToast } from './components/StorageToast';
import { HabitToasts } from './components/HabitToasts';
import { installHabits, ensureBackfilled } from '../habits/progressStore';
import { isEyesFreeOn } from './eyesFreeSession';
import { EyesFreeStill } from './components/EyesFreeStill';
import { KIT_PROGRESS_KEY, parseProgress } from '../diag/testKit';
import { fieldTestRunIsResumable } from '../diag/fieldTestRun';
import { loadSettings, saveSettings } from '../store/persist';
import { applyTheme, normalizeTheme } from './theme';
import { getActiveProfile } from '../store/profiles';
import { subscribeToExternalWrites, OWNED_KEYS } from '../store/crossTab';
import type { Settings as SettingsData, Profile } from '../store/types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TabSettingsContext, type TabSettingsContextValue } from './tabSettingsContext';
import { patchActiveProfile } from './profileOptions';
import { startDiagnostics } from '../diag/environment';
import { diag } from '../diag/diagnosticLog';
import { invokeWheelCommand, type WheelCommand } from '../audio/wheelCommands';
import { releaseAudioFocus } from '../audio/audioFocus';
import { installAudioUnlock } from '../audio/unlock';
import { isE2eAudioMode, setChimeLevels } from '../audio/speech';
import { effectiveVolume } from '../audio/volume';
import { installAudioContextKeepAlive } from '../audio/audioContext';
import { setRoutePreferences } from '../audio/audioRoute';
import { useActivityLive } from './activityLive';
import { mayLeave } from './leaveGuard';
import { noteNavigation } from './tableKeep';
import { clearSavedTable } from './tableResumeSlot';
import { lazyScreen, preloadWhenIdle } from './lazyScreen';

// F11 (W2-24): rarely opened screens, each its own chunk (see lazyScreen.ts).
// Everything a drill or the table needs stays in the entry chunk.
const FieldTest = lazyScreen('fieldtest', () => import('./screens/FieldTest').then((m) => m.FieldTest));
const TestKit = lazyScreen('testkit', () => import('./screens/TestKit').then((m) => m.TestKit));
const ProfileEditor = lazyScreen('profiles', () => import('./screens/ProfileEditor').then((m) => m.ProfileEditor));
// Wave J: the real-play notebook. Opened at a casino, never in the car, so it
// waits in its own chunk (precached like the rest for an offline casino floor).
const SideBets = lazyScreen('sidebets', () => import('./screens/SideBets').then((m) => m.SideBets));
const Casino = lazyScreen('casino', () => import('./screens/casino/Casino').then((m) => m.Casino));
// Wave O: not needed at first paint (the entry chunk had grown to 845KB).
// Never opened eyes-free, so a chunk fetch on first open costs no drill.
const Stats = lazyScreen('stats', () => import('./screens/Stats').then((m) => m.Stats));
// Play: the table, its game engine glue and the side-bet tables it plays.
const Table = lazyScreen('table', () => import('./screens/Table').then((m) => m.Table));
const Progress = lazyScreen('progress', () => import('./screens/Progress').then((m) => m.Progress));
// Note 5B: the pre-trip check.
const PreTripCheck = lazyScreen('pretrip', () => import('./screens/PreTripCheck').then((m) => m.PreTripCheck));

/** The screens above that are their own chunk (navigate opens them in a transition). */
const LAZY_SCREENS: ReadonlySet<string> = new Set(['fieldtest', 'testkit', 'profiles', 'sidebets', 'casino', 'table', 'stats', 'progress', 'pretrip']);
// Last, so the mute seat (B1) wins the cascade over every sheet above it.
import './muteSeat.css';
// Wave I: shell fit at 320 and 375 (tab bar above the home indicator, Home's one-row head).
import './layoutFit.css';

declare global {
  interface Window {
    /**
     * Deliver a steering-wheel press from a test. Present only under `?e2e=1`.
     *
     * A real press arrives through `navigator.mediaSession`, which a page
     * cannot trigger and Playwright cannot reach -- the car is the only thing
     * that can send one. Without a seam the entire wheel path would be
     * untestable end to end, which is unacceptable for the one input method
     * that has to work with the screen unwatched.
     */
    __wheelPress?: (command: WheelCommand) => boolean;
  }
}

export type Screen =
  | 'home'
  | 'table'
  | 'drills'
  | 'stats'
  | 'settings'
  | 'profiles'
  | 'charts'
  | 'fieldtest'
  | 'testkit'
  | 'casino'
  | 'sidebets'
  | 'progress'
  | 'pretrip';

/** Human names for the "Back to ..." affordance. */
const SCREEN_LABEL: Record<Screen, string> = {
  home: 'Home',
  table: 'the table',
  drills: 'Drills',
  stats: 'Stats',
  settings: 'Settings',
  profiles: 'Profiles',
  charts: 'Charts',
  fieldtest: 'the field test',
  testkit: 'the test kit',
  casino: 'Casino',
  sidebets: 'Side bets',
  progress: 'Progress',
  pretrip: 'the pre-trip check',
};

/**
 * A deliberate render throw, reachable ONLY by adding `?crash=1` to the URL.
 *
 * An error boundary that is never exercised is an error boundary that does
 * not work, and React needs a genuine render-time throw to trigger one --
 * there is no way to fake that from a test without a seam. This is that
 * seam: no UI references it, nothing links to it, and a user who never types
 * the parameter can never reach it. e2e/error-boundary.spec.ts drives it.
 */
function CrashOnDemand(): never {
  throw new Error('Deliberate crash for the error-boundary harness (?crash=1)');
}

declare global {
  interface Window {
    /**
     * D1b, e2e only (`?e2e=1`): throw from inside the screen that is up, while
     * it is still mounted -- an eyes-free drill mid-run, say -- rather than
     * from a page that crashes on load as `?crash=1` does.
     */
    __bjCrashScreen?: () => void;
  }
}

function App() {
  /**
   * A reload mid-protocol comes back to the protocol, not to Home.
   *
   * Nothing here persists which screen was open, so every reload landed on
   * Home — and the update check reloads the app on purpose, from a visibility
   * change, which a phone call answered and hung up is enough to trigger. The
   * operator, driving, then met the Home screen with no line playing and the
   * way back through a start gate they cannot read.
   *
   * Only the field test, and only while a run is recent: it is the one screen
   * with state a reload can lose, and `fieldTestRunIsResumable` bounds it in
   * time so one abandoned run does not own every future launch. The run is
   * still restored as inactive, so this opens the start gate and Resume is
   * still a deliberate tap — see `coerce`.
   */
  const [screen, setScreen] = useState<Screen>(() => {
    // The test kit reloads the page on purpose (it is one of its experiments)
    // and must land back on the step after the reload, not on Home.
    let kitResumable = false;
    try {
      kitResumable = parseProgress(localStorage.getItem(KIT_PROGRESS_KEY), Date.now()) !== null;
    } catch {
      kitResumable = false;
    }
    if (kitResumable) return 'testkit';
    return fieldTestRunIsResumable() ? 'fieldtest' : 'home';
  });
  /**
   * Where a Charts visit came FROM, so reviewing a chart mid-session can hand
   * you back to what you were doing. Charts is reachable from the tab bar at
   * any moment, and it used to offer only "Back to Home" -- which threw away
   * whatever drill or table you had open to go and check a cell.
   */
  const [chartsReturn, setChartsReturn] = useState<Screen>('home');
  /** Where a Settings visit came from, as `chartsReturn` (D3): All settings
   * in a gear sheet, then "Back to Home", lost the table it came from. */
  const [settingsReturn, setSettingsReturn] = useState<Screen>('home');
  /** The achievements Progress opens at (an unlock banner tapped; [] = the section's top), until it is left. */
  const [achFocus, setAchFocus] = useState<readonly string[] | null>(null);
  /** Where the profile list was opened from: Settings' Profile row, or Home's chip. */
  const [profilesReturn, setProfilesReturn] = useState<Screen>('home');
  const [settings, setSettings] = useState<SettingsData>(() => {
    const loaded = loadSettings();
    // Review N2: seeded with the settings themselves, before any child mounts.
    // The effect below runs after every child's effects, so a chime fired from
    // a child's mount effect on a muted cold load would otherwise read the
    // module default (volume 1). Idempotent: it only stores two numbers.
    setChimeLevels(effectiveVolume(loaded.audio), loaded.audio.chimeVolume);
    setRoutePreferences(loaded.audio.audioRoute, loaded.audio.routeStrategy);
    return loaded;
  });
  const [activeProfile, setActiveProfileState] = useState<Profile>(() => getActiveProfile());
  /**
   * Bumped to deal a new table on purpose (#33). The Table's key already
   * changes with the profile's content, but a bankroll reset or the losing
   * shoe can leave the shell's copy of the profile byte-identical while the
   * table still has to be rebuilt to read them.
   */
  const [tableEpoch, setTableEpoch] = useState(0);

  // Navigating away from the profiles screen re-reads the active profile,
  // since the picker/editor there can change it (select / save-while-active).
  // Publish the selected theme to <html>, where themes.css's [data-theme]
  // token blocks key off it. Runs on mount too, so a stored choice is applied
  // before the first paint the user notices.
  useEffect(() => {
    applyTheme(normalizeTheme(settings.theme));
  }, [settings.theme]);

  // The page-level watchers, installed once and left running.
  //
  // Deliberately here rather than in the voice hook: the events that explain a
  // dead microphone -- the page being hidden, frozen or unloaded, the audio
  // route flipping, permission changing -- happen precisely when the voice
  // hook is NOT mounted to see them, and a log that starts when listening
  // starts cannot record why listening stopped.
  // Test seam for the steering wheel; see Window.__wheelPress above.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!window.location.search.includes('e2e=1')) return;
    window.__wheelPress = (command) => invokeWheelCommand(command);
  }, []);

  useEffect(() => {
    startDiagnostics();
  }, []);

  // Wave O (review S2): Play, Stats and Progress are lazy; fetch them once the
  // first paint is done and the thread is idle, so their first open is instant.
  useEffect(() => preloadWhenIdle([Table, Stats, Progress]), []);

  // Wave N: count every stats save toward the daily goal, and on a first run
  // rebuild the habit record from history (one quiet summary toast).
  // Before the first render, so Home's first paint already has the record.
  useState(() => {
    installHabits({ isDrive: isEyesFreeOn });
    ensureBackfilled();
    return 0;
  });

  // AN UPDATE RELOAD WAITS WHILE A RUN IS OPEN (F2). The table holds a shoe and
  // the drill screen holds a drill; reloading either from the visibility change
  // a phone call causes landed the driver on a silent Home. Held per screen
  // here, so it covers every drill view without each one opting in; a view can
  // still hold it itself with useActivityLive. Being on the Drills picker also
  // holds it, which costs only a short wait: the update applies on the next
  // foreground event after leaving, and on every fresh launch (which opens on
  // Home).
  useActivityLive(
    `screen:${screen}`,
    screen === 'table' || screen === 'drills' || screen === 'fieldtest' || screen === 'testkit',
  );

  // Which screen is up, for the one layout rule that is per-screen rather than
  // per-component: where the mute disc is seated (muteSeat.css).
  //
  // Wave X (item 9): both of these are LAYOUT effects, run in the commit that
  // puts the new screen in, before it can paint. As passive effects they ran
  // a frame later, so a lazy screen opened from a scrolled Settings (Test kit)
  // painted once under Settings' name and scroll -- its sticky bar at top 0,
  // under the status bar -- which is what the loaded suite measured.
  useLayoutEffect(() => {
    if (typeof document !== 'undefined') document.body.dataset.screen = screen;
  }, [screen]);

  // A new screen opens at its top. The document is the scroller for every
  // screen, so switching tabs kept the old offset: Stats opened halfway down
  // after scrolling Charts to its indexes.
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);

  /**
   * Unlock the audio on the first tap, and only there.
   *
   * `AudioContext.resume()` and the first `play()` on an element are both
   * honoured only inside a user activation, and NOTHING in the drill runs
   * inside one -- clips play off timers and recogniser callbacks. So the
   * amplifying path found a suspended graph and refused to route (no boost
   * above 100%), and every amplified line met the activation gate on a fresh
   * element (`NotAllowedError`, then live TTS, which caps at 1.0). Jack asked
   * for more volume off Bluetooth on 2026-10-02; turning it up would have made
   * the car quieter until this existed.
   *
   * At the App level because the first tap is whatever the operator happens to
   * touch -- a tab, a profile, Start -- and it has to be caught wherever it
   * lands, before any drill has begun.
   */
  useEffect(() => installAudioUnlock(), []);
  // Chimes that pass no options (turn, heard, the field test) read these, so
  // mute and Chime volume reach every chime path, not just useAudio's.
  useEffect(() => {
    setChimeLevels(effectiveVolume(settings.audio), settings.audio.chimeVolume);
    setRoutePreferences(settings.audio.audioRoute, settings.audio.routeStrategy);
  }, [settings.audio]);
  useEffect(() => installAudioContextKeepAlive(), []);

  // Give the car's media slot back when there is nothing here to control.
  //
  // The drills hold it for as long as they might speak, so a wheel press in
  // the SILENCE between prompts still reaches the app (audio/audioFocus.ts --
  // that gap is where the 2026-09-19 drive found the buttons dead). But a
  // silent loop that ran forever would keep the wheel pointed at a trainer
  // the operator left twenty minutes ago, so the moment there is no screen
  // here that speaks, the hold goes back.
  useEffect(() => {
    // 'fieldtest' BELONGS HERE, and leaving it out silently broke the wheel
    // steps it was written to measure. React flushes child passive effects
    // before parent ones, so FieldTest's holdAudioFocus ran first and this
    // release ran second -- net, the silent element was paused. Four of the
    // five wheel steps declare no spoken line, so nothing re-took the hold,
    // and a press in those steps reached the radio instead of the app. The
    // protocol then recorded the exact 2026-09-19 fault it exists to detect,
    // manufactured by the tool doing the detecting.
    const speaks = screen === 'drills' || screen === 'table' || screen === 'fieldtest';
    // THE SCREEN ALONE, not the audio toggle. The `enabled` half had the same
    // shape as the `screen` half fixed above, and one more step of delay:
    // opening the field test with audio switched off commits the parent with
    // `enabled: false`, the child's step effect flushes FIRST -- writing
    // `enabled: true` as a QUEUED parent setState and taking the hold -- and
    // then this effect runs in the same pass still reading `false`, and
    // releases it. The re-render that follows does not re-take it, and the
    // step effect's deps have not changed. Steps that speak a clip repair
    // themselves via `announceToMediaSession` (a live line only re-asserts a
    // hold that exists); the three wheel steps that declare no line
    // do not, so the app is not the active media app and presses go to the
    // radio -- reproducing the 2026-09-19 fault inside the tool built to
    // detect it. The field test owns its own hold for the length of a run and
    // releases it on the way out, so it is not this effect's business.
    if (!speaks) releaseAudioFocus('speech');
    else if (screen !== 'fieldtest' && !settings.audio.enabled) releaseAudioFocus('speech');
  }, [screen, settings.audio.enabled]);

  // Cross-tab safety. Every store here writes a WHOLE blob, and each tab keeps
  // its own copy in React state -- so a second tab drilling against a snapshot
  // taken before this tab's write would later save that stale snapshot back
  // over it, silently discarding everything done in between. Re-reading when
  // another tab writes is what stops a tab from holding stale state long
  // enough to do that.
  //
  // The `storage` event never fires in the tab that performed the write, so
  // this cannot react to itself and needs no echo suppression.
  useEffect(() => {
    return subscribeToExternalWrites(OWNED_KEYS, () => {
      setSettings(loadSettings());
      setActiveProfileState(getActiveProfile());
    });
  }, []);

  const navigate = (next: Screen, focus: readonly string[] | null = null) => {
    // A screen with unsaved work (the Profile editor) may ask first (F13).
    if (next !== screen && !mayLeave()) return;
    setAchFocus(focus);
    if (screen === 'profiles' && next !== 'profiles') {
      setActiveProfileState(getActiveProfile());
    }
    // Remember the origin of a Charts visit, but never Charts itself -- a
    // second tap on the Charts tab must not make "back" a no-op loop.
    if (next === 'charts' && screen !== 'charts') setChartsReturn(screen);
    // Owner 2026-12-11: the profile list and the Side bets page open FROM
    // Settings, so coming back from them is not a new origin for its Back.
    if (next === 'profiles' && screen !== 'profiles') setProfilesReturn(screen);
    if (next === 'settings' && screen !== 'settings' && screen !== 'sidebets') {
      if (screen !== 'profiles') setSettingsReturn(screen);
      else if (profilesReturn !== 'settings') setSettingsReturn(profilesReturn);
    }
    // D3: Play left for Settings keeps its shoe for the way back.
    noteNavigation(screen, next);
    // Which screen was open bounds every other question about a session: the
    // voice vocabulary, the wake lock and the suppression behaviour all differ
    // between the table and a drill.
    diag('nav', 'screen', { from: screen, to: next });
    // Wave O (review S2): to a lazy screen, a transition, so while its chunk
    // is still loading the CURRENT screen stays painted and live until the
    // new one is ready -- never a blank frame. Input meanwhile goes to the
    // screen still showing (a wheel press on Home is ignored as Home always
    // ignores it, and logged). Every other screen switches in the tap, as before.
    if (LAZY_SCREENS.has(next)) startTransition(() => setScreen(next));
    else setScreen(next);
  };

  /**
   * What a tab's gear sheet edits (#33): these same two objects.
   *
   * `applyProfile` refreshes the shell's copy of the profile, and on Play
   * that copy keys the Table -- a new table and a new shoe. That is the
   * point: the cut card, count-check prompt and deviation grading are built
   * into the game at mount, so the Play sheet holds its profile edits and
   * applies them once, when it closes, and says so. (The carried bankroll is
   * the opposite case: the table writes it every round, so it goes to
   * storage only and never through here -- see playBankroll.ts.)
   */
  const tabSettings: TabSettingsContextValue = {
    settings,
    commitSettings: (next) => {
      saveSettings(next);
      setSettings(next);
    },
    activeProfile,
    applyProfile: (patch) => {
      // Track 3: a new table is asked for, so the saved one is not resumed
      // (cleared before the new table's first render reads the disk).
      clearSavedTable();
      if (patch) patchActiveProfile(patch);
      setActiveProfileState(getActiveProfile());
      setTableEpoch((e) => e + 1);
    },
    navigate: (next) => navigate(next),
  };

  // See CrashOnDemand above: an opt-in seam so the boundary can be proven.
  const crashRequested =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('crash');
  const [crashNow, setCrashNow] = useState(false);
  useEffect(() => {
    // Review R5: the speech harness's own check, so the two can never disagree.
    if (!isE2eAudioMode()) return;
    window.__bjCrashScreen = () => setCrashNow(true);
    return () => {
      delete window.__bjCrashScreen;
    };
  }, []);

  const tableKey = `${tableEpoch}:${activeProfile.id}:${JSON.stringify(activeProfile)}`;
  const body = (() => {
    switch (screen) {
      case 'home':
        return <Home onNavigate={navigate} activeProfile={activeProfile} settings={settings} onSettingsChange={setSettings} />;
      case 'table':
        // The key forces a remount whenever the active profile's CONTENT changes,
        // not merely when a different profile is selected. useGame builds its Game
        // instance once per mount, so keying on id alone left a stale Game running
        // after an in-place edit of the profile you were already playing.
        //
        // That was money-relevant for seats: Table reads playerHands live from the
        // profile while `selectedBets` and the engine's seat config both stayed at
        // their mount-time values. Editing 3 hands down to 1 and returning would
        // send a single scalar bet into an engine still holding 3 hands, which fans
        // it across all three — staking 3x what the bet UI showed. It never threw,
        // because the array length always matched what the engine expected.
        // Rules edits (decks, s17) were stale the same way, silently mis-grading.
        //
        // Remounting resets the shoe and bankroll, which is the correct reading of
        // "you changed the game definition": a new table, not a spliced-in change.
        return (
          <Table
            key={tableKey}
            keepKey={tableKey}
            settings={settings}
            onNavigate={navigate}
            onSettingsChange={setSettings}
            activeProfile={activeProfile}
          />
        );
      case 'drills':
        return (
          <Drills
            settings={settings}
            onNavigate={navigate}
            onSettingsChange={setSettings}
            activeProfile={activeProfile}
          />
        );
      case 'stats':
        return (
          <Stats
            settings={settings}
            onNavigate={navigate}
            onSettingsChange={setSettings}
            activeProfile={activeProfile}
          />
        );
      case 'settings':
        return (
          <SettingsHub
            settings={settings}
            onNavigate={navigate}
            onSettingsChange={setSettings}
            backTo={settingsReturn === 'home' ? undefined : { screen: settingsReturn, label: SCREEN_LABEL[settingsReturn] }}
          />
        );
      case 'profiles':
        return (
          <ProfileEditor
            onNavigate={navigate}
            backTo={profilesReturn === 'home' ? undefined : { screen: profilesReturn, label: SCREEN_LABEL[profilesReturn] }}
          />
        );
      // Its own screen rather than a panel floating over a drill. The
      // protocol speaks its own lines now, so there is nothing for it to
      // float over -- see screens/FieldTest.tsx.
      case 'fieldtest':
        return (
          <FieldTest settings={settings} onSettingsChange={setSettings} onNavigate={navigate} />
        );
      case 'testkit':
        return <TestKit onNavigate={navigate} />;
      case 'casino':
        return <Casino onPreTrip={() => navigate('pretrip')} />;
      // Wave L: the side-bet reference, reached from Settings > Betting & bankroll.
      case 'sidebets':
        return <SideBets activeProfile={activeProfile} onNavigate={navigate} />;
      case 'progress':
        return <Progress settings={settings} onNavigate={navigate} focus={achFocus} />;
      case 'pretrip':
        return <PreTripCheck activeProfile={activeProfile} onBack={() => navigate('casino')} />;
      case 'charts':
        // Charts reads getChart(activeProfile.rules) at render time, so unlike
        // Table it needs no remount key -- there is no long-lived Game instance
        // here to go stale, and `activeProfile` is already refreshed by
        // navigate() on the way out of the profiles screen.
        return (
          <Charts
            onNavigate={navigate}
            activeProfile={activeProfile}
            onBack={chartsReturn === 'home' ? undefined : () => navigate(chartsReturn)}
            backLabel={SCREEN_LABEL[chartsReturn]}
          />
        );
    }
  })();

  return (
    <>
      {/* Wraps the SCREEN rather than the whole app, and is keyed by screen
          so navigating away clears a previous crash. This placement is the
          lesson from the incident where the stats screen threw: the app
          blanked, and "Reset Stats" was stranded on the crashing screen with
          no way to reach it. Keeping the boundary inside the shell means a
          broken screen leaves the tab bar below it alive, so the user can
          simply navigate somewhere else. */}
      {/* Wave O (review S2): the Suspense is OUTSIDE the keyed boundary, so it
          is already revealed when a lazy screen first opens, and `navigate`'s
          transition keeps the old screen up until the new one's chunk is in.
          (A boundary mounted with the new screen would show its fallback
          even inside a transition.) The fallback only shows at launch onto a
          lazy screen. */}
      <Suspense fallback={null}>
        <ErrorBoundary
          key={screen}
          onReset={() => {
            setCrashNow(false);
            navigate('home');
          }}
        >
          <TabSettingsContext.Provider value={tabSettings}>
            {crashRequested ? <CrashOnDemand /> : body}
            {crashNow && <CrashOnDemand />}
          </TabSettingsContext.Provider>
        </ErrorBoundary>
      </Suspense>
      {/* Owner 2026-12-11: the eyes-free still card covers every screen. */}
      <EyesFreeStill />
      {/* Rendered for every screen; app.css stands it down in the
          immersive modes, which own the bottom edge with their own
          ActionBar/ZonePad. */}
      {/* Outside the ErrorBoundary and outside every screen: silencing the
          app has to work on the immersive screens that stand the tab bar
          down, and on a screen that has just crashed. */}
      <MuteButton settings={settings} onSettingsChange={setSettings} />
      {/* A save that did not land (F24): one toast for every caller. */}
      <StorageToast />
      <HabitToasts onOpenAchievements={(ids) => navigate('progress', ids)} />
      <TabBar current={screen} onNavigate={navigate} />
    </>
  );
}

export default App;
