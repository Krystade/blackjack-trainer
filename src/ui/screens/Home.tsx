import '../components/tabSettingsSheet.css';
import { GearIcon } from '../components/icons';
import { BackupNudge } from '../components/BackupNudge';
import type { Screen } from '../App';
import type { Profile, Settings } from '../../store/types';
import { loadStats, saveSettings } from '../../store/persist';
import { readiness, weakestCategories } from './readiness';
import { CATEGORY_LABELS } from './categoryLabels';
import { pctOfPercent } from './statsFormat';
import type { NextStep, StartTarget } from './nextStep';
import { buildHomeLadder, dueNow } from './ladderContext';
import { launchSettings, reviewIndexesLaunch, reviewLaunch, setDrillLaunch, weakCellsLaunch } from '../drillLaunch';
import { LadderCard } from './LadderCard';
import { SwitchSuggestion } from './SwitchSuggestion';
import { strategyRulesFor } from '../../store/profiles';
import './nextStep.css';
import { driveTarget, setDriveAutoStart } from '../driveLaunch';
import { setEyesFreeOn } from '../eyesFreeSession';
import { diag } from '../../diag/diagnosticLog';
import { setVoiceOn } from '../voiceSession';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { homeLayout, type HomeBlock } from './homeLayout';
import { hasPracticeData } from './practiceData';
import { WelcomeCard } from './WelcomeCard';
import { loadOnboarding } from '../../store/onboarding';
import { loadProgress } from '../../habits/progressStore';
import { speak } from '../../audio/speech';
import { prewarmClips, setClipVoice } from '../../audio/clips';
import { speechOptsFrom } from '../../audio/speechOpts';
import { withAudioEnabled } from '../audioGate';
import { useDayTick } from '../useDayTick';
import { StreakCard } from '../components/StreakCard';
import { DueRow } from '../components/DueRow';
import { DriveRow, type DriveChoice } from '../components/DriveRow';
import { GuidedCard } from './guided/GuidedCard';
import { launchGuided } from './guided/launchGuided';
import { startGuided } from './guided/guidedStart';
import { loadGuided } from '../../guided/store';
import { isResumable, resume } from '../../guided/session';
import { GUIDED_INTRO, driveIntroLine } from '../../guided/lines';
import type { GuidedPreset } from '../../guided/plan';
import { habitClock } from '../../habits/clock';
import { localDayKey } from '../../store/practiceDays';
import { saveRust } from '../../drills/rust';

interface HomeProps {
  onNavigate: (screen: Screen) => void;
  activeProfile: Profile;
  /** F21: the live settings, so Start can open the drill on what Next step names. */
  settings: Settings;
  onSettingsChange: (settings: Settings) => void;
}

/** F23: never rounds 99.6% up to 100% (statsFormat). */
const pct = pctOfPercent;

function secs(ms: number | null): string {
  return ms === null ? '—' : `${(ms / 1000).toFixed(1)}s`;
}

/**
 * Home as a dashboard (C4).
 *
 * It used to be five big buttons — a menu the bottom tab bar now renders
 * redundant. Freed of navigation, the launch screen can do the job only it
 * can: answer "am I ready?" before you decide what to practise, and name the
 * hands you are actually worst at rather than a single blended percentage.
 *
 * Stats has its own tab since #32, and the summary still links to it. Home
 * is also where the global Settings screen is reached from now that it has
 * left the tab bar (#32): the per-tab settings sit behind each tab's gear.
 */
export function Home({ onNavigate, activeProfile, settings, onSettingsChange }: HomeProps) {
  // H8: re-render at local midnight and on return, so the 7-day line and the
  // ladder's due dates follow the clock while the app stays open.
  useDayTick();
  const stats = loadStats();
  // F11: the index set the active profile is graded on (S17, Fab 4).
  const gradedRules = strategyRulesFor(activeProfile);
  const r = readiness(stats, gradedRules);
  const weak = weakestCategories(stats);
  // #28 / B2: the seven-rung ladder, and the one step it recommends.
  // D3: the one context builder, shared with the guided card and Drills.
  const ladder = buildHomeLadder(stats, activeProfile, Date.now());
  // 3B: Home is the one writer of the re-test store, saving what it shows.
  const rustJson = ladder.rust ? JSON.stringify(ladder.rust) : '';
  useEffect(() => {
    if (rustJson) saveRust(JSON.parse(rustJson));
  }, [rustJson]);
  // 1C: re-read on every render, so the first answer (or a welcome choice) reshapes Home.
  const [, setOnboardingTick] = useState(0);
  const onboarding = loadOnboarding();
  const blocks = homeLayout(hasPracticeData(stats, loadProgress()), ladder, onboarding);
  const openStep = (t: StartTarget & Pick<NextStep, 'reviewCells' | 'reviewIndexes'>) => {
    if (t.kind === 'play') {
      onNavigate('table');
      return;
    }
    // F21 / s07: the drill opens on the hand type the step names, and on the
    // chart rather than a leftover Custom deck. Persisted and lifted before
    // Drills mounts, so its first render already has them. B2 Review (Task 4
    // ruling): the due cells go over in memory and the settings come back
    // unchanged, so the saved Custom deck survives the review. Wave B2 #38:
    // an index review hands its due indexes to the quiz the same way.
    // Wave B2 #43: "Fix weak cells" starts Flashcards on the Auto-filled
    // Custom deck rather than opening the editor.
    const next = t.reviewCells
      ? reviewLaunch(settings, t.reviewCells)
      : t.reviewIndexes
        ? reviewIndexesLaunch(settings, t.reviewIndexes)
        : t.kind === 'custom'
          ? weakCellsLaunch(settings, stats.cellStats)
          : launchSettings(t.kind, t.scope, settings);
    if (next !== settings) {
      saveSettings(next);
      onSettingsChange(next);
    }
    setDrillLaunch(t.kind === 'custom' ? 'flash' : t.kind);
    onNavigate('drills');
  };

  /**
   * C-R3 (W10): Drive. The tap IS the audio-unlock gesture, so the first line
   * is spoken here, synchronously, inside it -- protected, so the drill that
   * mounts a moment later queues its own opening line behind it instead of
   * cutting it off. Eyes-free on, voice as it was, and the drill starts itself.
   */
  const drive = driveTarget(settings);
  // The tap speaks the drill's name at once, and the clip gate is synchronous:
  // a manifest still loading sends that line to live speech, which the car
  // never hears (drive `siw`, 2026-10-30: "Flashcards." fell to Samantha and
  // timed out). Nothing else on Home has warmed it by then.
  const warm = !!drive && settings.audio.useClips;
  // Home mounts no useAudio, so it sets the chosen clip voice itself first:
  // otherwise a cold launch warmed (and the tap spoke) the index default.
  const clipVoice = settings.audio.clipVoice;
  useEffect(() => {
    if (!warm) return;
    setClipVoice(clipVoice);
    void prewarmClips();
  }, [warm, clipVoice]);
  const startDrive = () => {
    if (!drive) return;
    const next = settings.audio.enabled ? settings : withAudioEnabled(settings);
    if (next !== settings) {
      saveSettings(next);
      onSettingsChange(next);
    }
    // A21: logged on every tap; eyes-free-on is skipped when already on.
    diag('nav', 'drive-tap', { mode: drive.mode });
    setEyesFreeOn(true, 'home-drive');
    setVoiceOn(drive.voice, 'home-drive');
    speak(`${drive.label}.`, { ...speechOptsFrom(next.audio, { interrupt: true }), protect: true });
    setDriveAutoStart();
    setDrillLaunch(drive.mode);
    onNavigate('drills');
  };

  // Owner 2026-12-28: one Drive control, for the last drill or a guided session.
  const [guidedStore] = useState(() => loadGuided());
  const [preset, setPreset] = useState<GuidedPreset>(() => guidedStore.history[0]?.preset ?? 15);
  const nowMs = habitClock();
  // Only an unfinished DRIVE session resumes from here; a tapped one resumes from its card.
  const guidedActive =
    guidedStore.active?.drive && isResumable(guidedStore.active, localDayKey(new Date(nowMs)), nowMs) ? guidedStore.active : null;
  const driveChoice: DriveChoice = drive && settings.driveChoice !== 'guided' ? 'drill' : 'guided';
  const chooseDrive = (c: DriveChoice) => {
    const next = { ...settings, driveChoice: c };
    saveSettings(next);
    onSettingsChange(next);
  };
  const startGuidedDrive = () => {
    const session = guidedActive ? resume(guidedActive) : startGuided(preset, true, loadStats(), activeProfile, Date.now());
    launchGuided(session, guidedActive ? GUIDED_INTRO : driveIntroLine(preset), { settings, onSettingsChange, onNavigate });
  };

  /** 1C: one Home block. Order and presence: homeLayout. */
  const renderBlock = (block: HomeBlock): ReactNode => {
    switch (block) {
      case 'welcome':
        return <WelcomeCard activeProfile={activeProfile} onChosen={() => setOnboardingTick((n) => n + 1)} />;
      case 'intro':
        return (
          <p className="home-intro" data-testid="home-intro">
            Blackjack Trainer takes you from basic strategy to counting a shoe, one step at a time.
          </p>
        );
      case 'streak':
        return (
          <StreakCard settings={settings} onOpen={() => onNavigate('progress')} />
        );
      case 'due': {
        const due = dueNow(activeProfile);
        return (
          <DueRow
            due={due}
            onCells={() => openStep({ kind: 'flash', reviewCells: due.cells })}
            onIndexes={() => openStep({ kind: 'quiz', reviewIndexes: due.indexes })}
          />
        );
      }
      case 'drive':
        return (
          <DriveRow
            drill={drive?.label ?? null}
            guided={guidedActive ? 'Resume guided' : `Guided ${preset} min`}
            choice={driveChoice}
            onChoose={chooseDrive}
            onDrive={driveChoice === 'drill' ? startDrive : startGuidedDrive}
          />
        );
      case 'guided':
        return (
          <GuidedCard settings={settings} activeProfile={activeProfile} onSettingsChange={onSettingsChange} onNavigate={onNavigate} ladder={ladder} preset={preset} onPreset={setPreset} />
        );
      case 'ladder':
        return (
          <LadderCard
            ladder={ladder}
            due={dueNow(activeProfile)}
            onStart={openStep}
            onPreTrip={() => onNavigate('pretrip')}
          />
        );
      case 'suggest':
        return (
          <SwitchSuggestion ladder={ladder} activeProfile={activeProfile} settings={settings} onSettingsChange={onSettingsChange} />
        );
      case 'backup':
        return (
          <BackupNudge />
        );
      case 'readiness':
        return (
          <section className="readiness" aria-label="Readiness">
            <div className="readiness-figures">
              <div className="readiness-stat">
                <span className="readiness-value">{pct(r.accuracyPct)}</span>
                <span className="readiness-label">accuracy</span>
              </div>
              <div className="readiness-stat">
                <span className="readiness-value">{secs(r.medianMs)}</span>
                <span className="readiness-label">median decision time</span>
              </div>
              <div className="readiness-stat">
                <span className="readiness-value">
                  {r.indicesPractised}/{r.indicesTotal}
                </span>
                {/* Wave B2 #10: the ladder's own figure and word. */}
                <span className="readiness-label">deviations practised</span>
              </div>
            </div>

            {r.decisions === 0 && r.indexAnswers === 0 ? (
              <p className="u-note">
                Nothing answered yet. Start with the next step above.
              </p>
            ) : r.decisions === 0 ? (
              // H1 fix round: index answers are not graded decisions, but they
              // are answers -- "Nothing answered yet" beside "1/17 indices
              // practised" was false.
              <p className="u-note" data-testid="readiness-index-only">
                No basic-strategy decisions graded yet · {r.indexAnswers} index{' '}
                {r.indexAnswers === 1 ? 'answer' : 'answers'}
              </p>
            ) : (
              <p className="u-note">
                {r.decisions} decisions graded
                {weak.length > 0 && (
                  <> · weakest: {weak
                      .map((w) => (CATEGORY_LABELS[w as keyof typeof CATEGORY_LABELS] ?? w).toLowerCase())
                      .join(', ')}</>
                )}
              </p>
            )}

            {/* Wave N: F10's "Practised N of the last 7 days" line is gone; the
                streak card's week dots above say it. */}

            <button type="button" className="home-stats-link" onClick={() => onNavigate('stats')}>
              All stats
            </button>
          </section>
        );
      case 'statsLink':
        // 1C: readiness waits for data; its way into Stats does not.
        return (
          <button type="button" className="home-stats-link" onClick={() => onNavigate('stats')}>
            All stats
          </button>
        );
    }
  };

  return (
    <div className="home-screen">
      <header className="home-head">
        {/* Wave I: one row at 320 and 375. The tail drops first on a narrow
            phone (layoutFit.css); the text stays whole for screen readers. */}
        <h1 className="home-title">
          Blackjack<span className="home-title-tail"> Trainer</span>
        </h1>
        {/* One line, ellipsised when it must be. The clip is visual only:
            the text (the accessible name) and the tooltip keep the whole name. */}
        <button
          type="button"
          className="home-profile-chip"
          title={`${activeProfile.name}: switch or edit profiles`}
          onClick={() => onNavigate('profiles')}
        >
          <span className="home-profile-chip-name">{activeProfile.name}</span>
        </button>
        {/* Owner 2026-11-06: the main Settings (colours and the rest of the
            global settings) at the top of Home, not under the fold. */}
        <button type="button" className="tab-gear home-settings-btn" aria-label="Settings" title="Settings" onClick={() => onNavigate('settings')}>
          <GearIcon />
        </button>
      </header>

      {/* 1C: the blocks and their order come from homeLayout (pure, tested). */}
      {blocks.map((block) => (
        <Fragment key={block}>{renderBlock(block)}</Fragment>
      ))}
    </div>
  );
}
