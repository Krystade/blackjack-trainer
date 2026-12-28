import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { CollapsibleSection } from '../components/CollapsibleSection';
import { HabitGoalSettings } from '../components/HabitGoalSettings';
import { OfflineSection } from './OfflineSection';
import type { Screen } from '../App';
import type { AudioSettings, Settings as SettingsData } from '../../store/types';
import { THEMES, normalizeTheme } from '../theme';
import { aliasProblem, aliasTargets, normaliseAlias } from '../../audio/voiceAliases';
import { HubCard } from '../components/HubCard';
import { Term, type TermId } from '../glossary';
import { SHOT_CLOCK_OPTIONS, shotClockLabel } from '../../drills/shotClock';
import {
  chime,
  isSpeechSupported,
  listVoices,
  speak,
} from '../../audio';
import {
  setClipVoice,
  setClipsEnabled,
  loadClipIndex,
  prewarmClips,
  type ClipVoiceInfo,
} from '../../audio/clips';
import { micSessionCostPaid } from '../../audio/micSessionCost';
import { AudioRouteSettings } from './AudioRouteSettings';
import { TEST_AUDIO_LINE } from '../../audio/narrate';
import { DEFAULT_CHIME_LEVEL, MAX_VOLUME, effectiveVolume } from '../../audio/volume';
import './diagClearArmed.css';
import './settingsInput.css';
import {
  readVoiceHistory,
  clearVoiceHistory,
  summariseHistory,
  type HeardEntry,
} from '../../audio/voiceHistory';
import {
  readDiagnosticLog,
  clearDiagnosticLog,
  formatDiagnosticLog,
  summariseDiagnostics,
  subscribeDiagnostics,
  flushDiagnostics,
  diag,
  type DiagEntry,
} from '../../diag/diagnosticLog';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="segmented">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className={`segmented-btn${opt.value === value ? ' segmented-btn-active' : ''}`}
          aria-pressed={opt.value === value}
          onClick={() => onChange(opt.value)}
          disabled={disabled}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Owner 2026-12-12: a setting's name with its circled "i" when `term` is set;
 * `note` is the setting's own help, shown in the sheet under the definition.
 */
export function SettingName({ label, term, note }: { label: string; term?: TermId; note?: ReactNode }) {
  return term ? (
    <Term id={term} note={note}>
      {label}
    </Term>
  ) : (
    <>{label}</>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
  disabled,
  term,
  note,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  term?: TermId;
  note?: ReactNode;
}) {
  // Tied by id: a wrapping label labels its FIRST labelable descendant, which
  // with a circled "i" would be the word's button, not the switch.
  const id = useId();
  return (
    <label className="settings-toggle-row" htmlFor={id}>
      <span className="settings-label">
        <SettingName label={label} term={term} note={note} />
      </span>
      <input
        id={id}
        type="checkbox"
        className="settings-toggle"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
      />
    </label>
  );
}

export function Stepper({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
  disabled,
  term,
  note,
  aside,
  wideValue,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
  disabled?: boolean;
  term?: TermId;
  note?: ReactNode;
  /** What the value works out to, small and dim under it. */
  aside?: string;
  /** Room for the longest value, so the buttons stay put as it changes. */
  wideValue?: boolean;
}) {
  const dec = () => onChange(clamp(round2(value - step), min, max));
  const inc = () => onChange(clamp(round2(value + step), min, max));
  return (
    <div className="settings-row">
      <span className="settings-label">
        <SettingName label={label} term={term} note={note} />
      </span>
      <div className="stepper">
        <button type="button" className="stepper-btn" onClick={dec} disabled={disabled || value <= min}>
          &minus;
        </button>
        <span className="stepper-readout">
          <span className={`stepper-value${wideValue ? ' stepper-value-wide' : ''}`}>{format ? format(value) : value}</span>
          {aside && <span className="stepper-aside">{aside}</span>}
        </span>
        <button type="button" className="stepper-btn" onClick={inc} disabled={disabled || value >= max}>
          +
        </button>
      </div>
    </div>
  );
}

/**
 * Owner 2026-12-11 (settings hub): the app's own settings, one hub group
 * each. The controls are the ones the Settings screen drew before, unchanged;
 * only their grouping moved (SettingsHub.tsx).
 */
export interface AppGroupProps {
  settings: SettingsData;
  /** Persist and publish a whole new Settings object. */
  commit: (next: SettingsData) => void;
  onNavigate: (screen: Screen) => void;
}

function useUpdates(settings: SettingsData, commit: (next: SettingsData) => void) {
  const update = (patch: Partial<SettingsData>) => commit({ ...settings, ...patch });
  return {
    update,
    updateDrill: (patch: Partial<SettingsData['drill']>) => update({ drill: { ...settings.drill, ...patch } }),
    updateAudio: (patch: Partial<AudioSettings>) => update({ audio: { ...settings.audio, ...patch } }),
  };
}

/** R1: the hand drills' answer time limit. Drawn by the hub and by the Drills gear. */
export function ShotClockControl({ settings, commit }: { settings: SettingsData; commit: (next: SettingsData) => void }) {
  return (
    <>
      <div className="settings-row">
        <span className="settings-label">
          <Term id="shot-clock">Shot clock</Term>
        </span>
        <Segmented
          options={SHOT_CLOCK_OPTIONS.map((ms) => ({
            value: String(ms),
            label: shotClockLabel(ms),
          }))}
          value={String(settings.drill.shotClockMs)}
          onChange={(v) => commit({ ...settings, drill: { ...settings.drill, shotClockMs: Number(v) } })}
        />
      </div>
    </>
  );
}

/**
 * The ZonePad is labelled by default so its layout can be learned; this
 * blanks it (still tappable) for real driving. Drawn by a drill's Options and
 * by the hub's Car & wheel.
 */
export function DimZonesToggle({ settings, commit }: { settings: SettingsData; commit: (next: SettingsData) => void }) {
  return (
    <label className="count-toggle">
      <input
        type="checkbox"
        checked={settings.audio.dimZones}
        onChange={(e) => commit({ ...settings, audio: { ...settings.audio, dimZones: e.target.checked } })}
      />
      <span>
        <Term id="dim-screen">Dim screen (tap zones stay live)</Term>
      </span>
    </label>
  );
}

export function SoundGroup({ settings, commit }: AppGroupProps) {
  const { updateAudio } = useUpdates(settings, commit);

  // Settings renders without calling useAudio() (unlike Table/Drills/Stats),
  // so it drives clips.ts's module-level clip voice directly on change --
  // see clips.ts's header comment for the full wiring picture.
  const updateClipVoice = (v: string) => {
    setClipVoice(v);
    void prewarmClips();
    updateAudio({ clipVoice: v });
  };

  // H5: the useAudio half of the clip wiring, done here because Settings
  // does not mount useAudio. A cold launch straight to Settings had clips
  // off and no manifest warmed, so "Test audio" -- the one button that
  // exists to check the car's voice -- spoke the live iOS voice instead.
  // Warmed on mount: speech.ts's clip gate is synchronous, so the manifest
  // has to be in hand before the tap.
  const { useClips, clipVoice } = settings.audio;
  useEffect(() => {
    setClipsEnabled(useClips);
    setClipVoice(clipVoice);
    if (useClips) void prewarmClips();
  }, [useClips, clipVoice]);

  const speechSupported = isSpeechSupported();
  const [voices, setVoices] = useState(() => listVoices());

  // Chrome loads voices asynchronously — the list is often empty on first
  // read and fires `voiceschanged` once the real list is ready.
  useEffect(() => {
    if (!speechSupported) return;
    const synth = window.speechSynthesis;
    const handleVoicesChanged = () => setVoices(listVoices());
    synth.onvoiceschanged = handleVoicesChanged;
    return () => {
      synth.onvoiceschanged = null;
    };
  }, [speechSupported]);

  // public/clips/index.json's voice list, for the clip-voice picker below.
  // Absent/failed assets resolve `null` (see clips.ts) and the picker simply
  // doesn't render -- no error state to show.
  const [clipVoices, setClipVoices] = useState<ClipVoiceInfo[]>([]);
  useEffect(() => {
    let cancelled = false;
    void loadClipIndex().then((idx) => {
      if (!cancelled && idx) setClipVoices(idx.voices);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const audioDisabled = !settings.audio.enabled;

  return (
    <>
      <HubCard title="Sound">
        <Toggle
          label="Audio enabled"
          checked={settings.audio.enabled}
          onChange={(v) => updateAudio({ enabled: v })}
        />
        {/* A Stepper rather than a range input, matching Speech rate: the
            eyes-free use case is a phone in a car mount, where a discrete +/-
            target is hittable without looking and a thin slider thumb is not.
            0% is reachable on purpose -- see AudioSettings.volume. */}
        <Stepper
          label="Volume"
          value={settings.audio.volume}
          min={0}
          max={MAX_VOLUME}
          step={0.05}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => updateAudio({ volume: v })}
          disabled={audioDisabled}
        />
        {/* Wave M: "Chimes way too loud" from the freeway drive. 100% is the
            old level; the 35% default is measured (audio/volume.ts). */}
        <Stepper
          label="Chime volume"
          value={settings.audio.chimeVolume ?? DEFAULT_CHIME_LEVEL}
          min={0}
          max={1}
          step={0.05}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => {
            updateAudio({ chimeVolume: v });
            chime('good', { volume: effectiveVolume(settings.audio), level: v });
          }}
          disabled={audioDisabled}
        />
        {settings.audio.volume > 1 && (
          <div className="settings-note-row u-note">
            Above 100% raises the alert tones only. Neither voice can go past 100% on
            iOS &mdash; use the car or phone volume buttons for that.
          </div>
        )}
        {micSessionCostPaid() && (
          /**
           * Only after a microphone has opened, and then for the rest of the
           * page -- which is exactly how long the earpiece lasts. See
           * audio/micSessionCost.ts for what iOS does here and why no part of
           * it is callable from a page.
           */
          <div className="settings-note-row u-note settings-earpiece">
            Voice was used. Recorded lines and alert tones stay on the loud speaker.
            Lines spoken by the phone&rsquo;s own voice may still come from the earpiece.
          </div>
        )}
        <Stepper
          label="Speech rate"
          value={settings.audio.rate}
          min={0.5}
          max={3.0}
          step={0.1}
          format={(v) => `${v.toFixed(1)}×`}
          onChange={(v) => updateAudio({ rate: v })}
          disabled={audioDisabled}
        />
      </HubCard>

      <HubCard title="Voice">
        {clipVoices.length > 0 && (
          <div className="settings-row">
            <span className="settings-label">
              <Term id="clip-voice">Clip voice</Term>
            </span>
            <select
              className="settings-select"
              value={settings.audio.clipVoice}
              onChange={(e) => updateClipVoice(e.target.value)}
              disabled={audioDisabled}
            >
              <option value="">Automatic (default)</option>
              {clipVoices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="settings-row">
          <span className="settings-label">
            <Term id="verbosity">Verbosity</Term>
          </span>
          <Segmented
            options={[
              { value: 'off', label: 'Off' },
              { value: 'results', label: 'Results' },
              { value: 'full', label: 'Full' },
            ]}
            value={settings.audio.verbosity}
            onChange={(v) => updateAudio({ verbosity: v })}
            disabled={audioDisabled}
          />
        </div>
        {/* For the lines no recording covers. The automatic pick is a
            heuristic over voice names that once landed on Apple's bleating
            novelty voice (2026-09-29); this is the way out of a bad pick. */}
        <div className="settings-row">
          <span className="settings-label">Voice</span>
          {speechSupported ? (
            <select
              className="settings-select"
              value={settings.audio.voiceURI}
              onChange={(e) => {
                const voiceURI = e.target.value;
                updateAudio({ voiceURI });
                speak('Queen. True count plus three.', {
                  interrupt: true,
                  rate: settings.audio.rate,
                  voiceURI,
                  volume: effectiveVolume(settings.audio),
                });
              }}
              disabled={audioDisabled}
            >
              <option value="default">Automatic (best available)</option>
              {voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name}
                </option>
              ))}
            </select>
          ) : (
            <select className="settings-select" disabled>
              <option>Speech not supported on this device</option>
            </select>
          )}
        </div>
        <Stepper
          label="Answer pause"
          term="answer-pause"
          value={settings.audio.answerPauseMs}
          min={0}
          max={5000}
          step={500}
          format={(v) => `${(v / 1000).toFixed(1)} s`}
          onChange={(v) => updateAudio({ answerPauseMs: v })}
          disabled={audioDisabled}
        />
        <div className="settings-row">
          <button
            type="button"
            className="settings-test-audio-btn"
            disabled={audioDisabled}
            onClick={() => {
              speak(TEST_AUDIO_LINE, {
                interrupt: true,
                rate: settings.audio.rate,
                voiceURI: settings.audio.voiceURI,
                volume: effectiveVolume(settings.audio),
              });
              chime('good', { volume: effectiveVolume(settings.audio), level: settings.audio.chimeVolume });
            }}
          >
            Test audio
          </button>
        </div>
      </HubCard>
    </>
  );
}

export function CarGroup({ settings, commit }: AppGroupProps) {
  const { updateDrill, updateAudio } = useUpdates(settings, commit);
  return (
    <>
      <HubCard title="Steering wheel">
        <div className="settings-row">
          <span className="settings-label">The two wheel buttons</span>
          <Segmented
            options={[
              { value: 'answer', label: 'Answer' },
              { value: 'talk', label: 'Talk' },
            ]}
            value={settings.drill.wheelMode}
            onChange={(wheelMode) => updateDrill({ wheelMode })}
          />
        </div>
        {settings.drill.wheelMode === 'answer' ? (
          <div className="settings-note-row u-note">
            No microphone at all. Where one button cannot pick one of five plays, forward
            says the correct play and asks &ldquo;had it?&rdquo; &mdash; forward yes, back no.
          </div>
        ) : (
          <div className="settings-note-row u-note">
            Forward opens the microphone and closes it on the first word it hears; back
            repeats. The only mode where the five plays can be <em>spoken</em> and the wheel
            still comes back between windows.
          </div>
        )}
        <div className="settings-note-row u-note">
          Two tones: the press, then the microphone going live. The second one is when to
          speak &mdash; if it never sounds, the microphone never opened.
        </div>
      </HubCard>
      {/* Wave U: where sound and the microphone go while voice is on. */}
      <HubCard title="Sound path">
        <AudioRouteSettings audio={settings.audio} onChange={updateAudio} disabled={!settings.audio.enabled} />
      </HubCard>
      <HubCard title="Screen">
        <DimZonesToggle settings={settings} commit={commit} />
      </HubCard>
    </>
  );
}

export function LookGroup({ settings, commit }: AppGroupProps) {
  const { update } = useUpdates(settings, commit);
  return (
    <>
      {/* Picked by PURPOSE, not by swatch: which one you want depends on
          where you are using the app -- a dark car, bright daylight, or a
          chart-study session -- so each option states its deciding factor. */}
      <HubCard title="Theme" item>
        <div className="theme-picker">
          {THEMES.map((t) => {
            const selected = normalizeTheme(settings.theme) === t.id;
            return (
              <button
                key={t.id}
                type="button"
                className={`theme-option${selected ? ' theme-option-selected' : ''}`}
                aria-pressed={selected}
                data-theme-id={t.id}
                onClick={() => update({ theme: t.id })}
              >
                <span className="theme-option-head">
                  <span className="theme-swatch" data-swatch={t.id} aria-hidden="true" />
                  <span className="theme-option-name">{t.name}</span>
                </span>
                <span className="theme-option-note">{t.note}</span>
              </button>
            );
          })}
        </div>
      </HubCard>
      <HubCard>
        {/* Wave X: which thumb holds Peek at the table. */}
        <div className="settings-row">
          <span className="settings-label">Handedness</span>
          <Segmented
            options={[
              { value: 'right', label: 'Right' },
              { value: 'left', label: 'Left' },
            ]}
            value={settings.handedness ?? 'right'}
            onChange={(handedness) => update({ handedness })}
          />
        </div>
      </HubCard>
      {/* Wave N: the daily goal behind the streak. */}
      <HabitGoalSettings settings={settings} onChange={commit} />
    </>
  );
}

export function AdvancedGroup({ settings, commit, onNavigate }: AppGroupProps) {
  const { updateAudio } = useUpdates(settings, commit);
  return (
    <>
      <CollapsibleSection title={<>Tests</>} defaultOpen={false}>
        <div className="settings-note-row u-note">
          Every test that still has an open question is in the Test kit, grouped by where you
          are: at your desk, in the car with Bluetooth, or in the car without.
        </div>
        <button
          type="button"
          className="u-btn u-btn-primary"
          data-testid="settings-testkit-open"
          onClick={() => onNavigate('testkit')}
        >
          Open the Test kit
        </button>
      </CollapsibleSection>

      <VoiceAliasPanel
        aliases={settings.audio.voiceAliases ?? {}}
        onChange={(voiceAliases) => updateAudio({ voiceAliases })}
      />

      <DiagnosticLogPanel />

      <OfflineSection clipVoice={settings.audio.clipVoice} />

      <HubCard title="Backup" item>
        <div className="settings-note-row u-note">
          Export backup is at the end of Stats: one file with your profiles, settings and history.
        </div>
        <div className="settings-row">
          <button type="button" className="settings-mini-btn" data-testid="settings-backup-open" onClick={() => onNavigate('stats')}>
            Open Stats
          </button>
        </div>
      </HubCard>
    </>
  );
}


/**
 * Words the operator teaches the app, taken from what it actually misheard.
 *
 * WHY IT IS SEEDED RATHER THAN A BLANK BOX. Jack asked for "a setting where I
 * can put in a bunch of different aliases for the different words just to help
 * so I can say something that's easier for it to pick out." A free-text field
 * would make him guess what the engine returns, and the engine's guesses are
 * not guessable -- his 2026-10-04 log has `heard=Strength`, `heard=Touch`,
 * `heard=Definitely`, `heard="That's for sure"`, none of which anyone would
 * think to type. The app already keeps every rejection, so the list offers
 * them and he says what each one meant. One tap per word, no typing.
 *
 * It is also the only honest way to find out whether any of this helps. The
 * log records what the ENGINE returned and never what was said, so nothing in
 * it can score recognition -- I claimed from those lines that multi-word
 * commands "graded correctly every time" and Jack's reply was "This is
 * straight up wrong", with `heard="That's for sure" verdict=rejected` sitting
 * in the log twice. Binding a rejection to an action is the first record of
 * intent this app has ever had.
 */
function VoiceAliasPanel({
  aliases,
  onChange,
}: {
  aliases: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}) {
  const [entries, setEntries] = useState<HeardEntry[]>(() => readVoiceHistory());
  const [typed, setTyped] = useState('');
  const [target, setTarget] = useState<string>('stand');

  const summary = summariseHistory(entries);
  const bound = (phrase: string) => normaliseAlias(phrase) in aliases;

  // The rejections worth offering: ranked by how often they happened, and
  // only the ones not already taught, so the list shrinks as he works.
  const offers = summary.candidates.filter((c) => !bound(c.heard)).slice(0, 8);

  const add = (phrase: string, action: string) => {
    const key = normaliseAlias(phrase);
    if (!key || aliasProblem(phrase)) return;
    onChange({ ...aliases, [key]: action });
  };

  const remove = (phrase: string) => {
    const next = { ...aliases };
    delete next[phrase];
    onChange(next);
  };

  const typedProblem = typed.trim() ? aliasProblem(typed) : null;
  const taught = Object.entries(aliases);

  return (
    <CollapsibleSection title={<>Teach it your words</>} defaultOpen={false}>
      <div className="settings-note-row u-note">
        When the app mishears a command, tell it what you meant. It listens for
        these on top of the words it already knows.{' '}
        <strong>Two words at most</strong> — longer and it can no longer tell
        your voice from its own.
      </div>

      {offers.length > 0 && (
        <>
          <div className="settings-note-row u-note">
            Heard but not understood, commonest first:
          </div>
          {offers.map((c) => (
            <div className="settings-row" key={c.heard}>
              <span className="settings-label">
                &ldquo;{c.heard}&rdquo; &times;{c.count}
              </span>
              <span className="settings-value">
                <select
                  className="settings-select"
                  aria-label={`What "${c.heard}" meant`}
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) add(c.heard, e.target.value);
                  }}
                >
                  <option value="">meant…</option>
                  {aliasTargets().map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </span>
            </div>
          ))}
        </>
      )}

      {/* The typed route stays, for a word he has decided to use BEFORE the
          engine has ever mangled it -- picking a command that survives a car
          is the other half of what he asked for. */}
      <div className="settings-row">
        <span className="settings-label">
          <input
            className="settings-input"
            type="text"
            inputMode="text"
            autoCapitalize="none"
            autoCorrect="off"
            placeholder="a word to listen for"
            aria-label="A word to listen for"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </span>
        <span className="settings-value">
          <select
            className="settings-select"
            aria-label="What it should mean"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            {aliasTargets().map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="settings-mini-btn"
            disabled={!typed.trim() || typedProblem !== null}
            onClick={() => {
              add(typed, target);
              setTyped('');
            }}
          >
            Add
          </button>
        </span>
      </div>

      {typedProblem && (
        <div className="settings-note-row u-note" role="status">
          {typedProblem}
        </div>
      )}

      {taught.length === 0 ? (
        <div className="settings-note-row u-note">
          Nothing taught yet. Drive with voice on, then come back — whatever it
          failed to understand will be listed above.
        </div>
      ) : (
        taught.map(([phrase, action]) => (
          <div className="settings-row" key={phrase}>
            <span className="settings-label">
              &ldquo;{phrase}&rdquo; means {action}
            </span>
            <span className="settings-value">
              <button
                type="button"
                className="settings-mini-btn"
                onClick={() => remove(phrase)}
              >
                Remove
              </button>
            </span>
          </div>
        ))
      )}

      {/* The only control left over the stored list of what the microphone
          heard (the panel that read it back is gone -- every phrase is in the
          diagnostic log too). Forgetting it empties the offers above, and is
          the privacy half: it is a record of what an open microphone heard. */}
      <div className="settings-row">
        <button
          type="button"
          className="settings-mini-btn"
          onClick={() => setEntries(readVoiceHistory())}
        >
          Refresh what it heard
        </button>
        <button
          type="button"
          className="settings-mini-btn"
          onClick={() => {
            clearVoiceHistory();
            setEntries([]);
          }}
          disabled={entries.length === 0}
        >
          Forget what it heard
        </button>
      </div>
    </CollapsibleSection>
  );
}

/**
 * The whole session, written down and ready to hand over.
 *
 * The workflow this is built for, in the operator's own words: "let's have a
 * global log accessible in the settings where I can attempt a session and then
 * I can copy and paste it to you to check everything."
 *
 * So the panel is not a dashboard. It is a clipboard button with enough
 * context around it to be used at the side of the road: what is in the log,
 * how to bracket the part that matters, and how to get rid of it afterwards.
 *
 * MARK is the only non-obvious control and it is the important one. A log of a
 * fifteen-minute drive is long, and "the bit where it stopped hearing me"
 * cannot be found by timestamp after the fact. Pressing Mark before and after
 * an attempt brackets it, and the marker lines survive the copy, so the part
 * worth reading can be pointed at rather than described.
 */
function DiagnosticLogPanel() {
  const [entries, setEntries] = useState<DiagEntry[]>(() => readDiagnosticLog());
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');
  // A18: Clear takes two taps. One slip from Copy onto Clear deleted a drive's
  // only record before it was exported. Disarms by itself after 5s.
  const [armClear, setArmClear] = useState(false);
  useEffect(() => {
    if (!armClear) return;
    const t = window.setTimeout(() => setArmClear(false), 5000);
    return () => window.clearTimeout(t);
  }, [armClear]);

  // Live, because the operator will be watching this while toggling voice on
  // the screen behind it, and a panel that needed a manual refresh to show
  // anything would read as "the logging is broken too".
  // NOT ALSO ON `visibilitychange`, which was tried and removed: the app logs
  // its own line on every visibility change, so the subscription below already
  // re-reads there, and the extra listener could not be told from nothing.
  useEffect(() => subscribeDiagnostics(() => setEntries(readDiagnosticLog())), []);

  const summary = summariseDiagnostics(entries);
  // MEMOISED, AND ONLY WHEN IT IS NEEDED.
  //
  // This ran on every render, including with the panel collapsed, and the
  // effect above re-renders on EVERY diag event -- so with voice on and
  // Settings open the app rebuilt an ~800KB string per logged line. The log is
  // supposed to cost less than what it measures; formatting it for nobody is
  // the clearest way it did not.
  // ON `shown` ALONE. `copied` was in this condition, and it latches: one
  // Copy and the guard is true for the life of the panel, so the ~800KB
  // rebuild the memo exists to prevent ran on every logged line again, with
  // the panel collapsed and nobody reading it. The failed-clipboard path,
  // which is why `copied` was here, sets `shown` itself.
  const text = useMemo(() => (shown ? formatDiagnosticLog(entries) : ''), [entries, shown]);

  return (
    <CollapsibleSection title={<>Diagnostic log</>} defaultOpen={false}>
      <div className="settings-note-row u-note">
        Everything the app saw during a voice session. Press <strong>Mark</strong>, try a
        session, press <strong>Mark</strong> again, then <strong>Copy</strong>.
        <br />
        <strong>On this device, never uploaded</strong> &mdash; it does contain what the
        microphone heard.
      </div>

      <div className="settings-row">
        <span className="settings-label">Recorded</span>
        <span className="settings-value">
          {summary.total === 0 ? 'nothing yet' : `${summary.total} entries`}
        </span>
      </div>

      {summary.total > 0 && (
        <div className="settings-row">
          <span className="settings-label">Microphone</span>
          <span className="settings-value">
            {summary.micStarts} started, {summary.micEnds} ended, {summary.micErrors} failed
          </span>
        </div>
      )}

      {summary.total > 0 && (
        <div className="settings-row">
          <span className="settings-label">Phrases heard</span>
          <span className="settings-value">{summary.heard}</span>
        </div>
      )}

      <div className="settings-row">
        <button
          type="button"
          className="settings-mini-btn"
          onClick={() => {
            diag('nav', 'operator-mark');
            setEntries(readDiagnosticLog());
          }}
        >
          Mark
        </button>
        <button
          type="button"
          className="settings-mini-btn"
          onClick={() => {
            // RE-READ ON OPENING. Nothing notifies this tab when ANOTHER
            // one logs — the app is deliberately usable as both an installed
            // PWA and a Safari tab, and each flushes to the same storage —
            // so the panel's copy can be arbitrarily old while Copy, which
            // reads storage fresh, produces something longer. One screen
            // giving two different answers is the log arguing with itself.
            if (!shown) setEntries(readDiagnosticLog());
            setShown((v) => !v);
          }}
          disabled={summary.total === 0}
        >
          {shown ? 'Hide' : 'Show'}
        </button>
        <button
          type="button"
          className="settings-mini-btn"
          onClick={() => {
            // Flush first: up to a second of the most recent events is still
            // sitting in the write buffer, and the most recent second is the
            // one the operator just went to the trouble of producing.
            flushDiagnostics();
            const full = formatDiagnosticLog(readDiagnosticLog());
            const clipboard = navigator.clipboard;
            if (!clipboard?.writeText) {
              // No clipboard (an insecure context, or an older iOS): open the
              // text instead so it can be selected by hand, rather than
              // reporting a success that did not happen.
              setShown(true);
              setCopied('failed');
              return;
            }
            void clipboard
              .writeText(full)
              .then(() => setCopied('ok'))
              .catch(() => {
                setShown(true);
                setCopied('failed');
              });
          }}
          disabled={summary.total === 0}
        >
          {copied === 'ok' ? 'Copied' : 'Copy'}
        </button>
        <button
          type="button"
          className="settings-mini-btn"
          data-armed={armClear || undefined}
          onClick={() => {
            if (!armClear) {
              setArmClear(true);
              return;
            }
            setArmClear(false);
            clearDiagnosticLog();
            setEntries([]);
            setShown(false);
            setCopied('idle');
          }}
          disabled={summary.total === 0}
        >
          {armClear ? 'Delete?' : 'Clear'}
        </button>
      </div>

      {armClear && (
        <div className="settings-note-row u-note" role="status" data-testid="diag-clear-armed">
          Tap <strong>Delete?</strong> again to delete all {summary.total} entries.
          {copied === 'ok' ? '' : ' Not copied yet.'}
        </div>
      )}

      {copied === 'failed' && (
        <div className="settings-note-row u-note">
          This browser would not take the clipboard. The log is shown below &mdash; select
          it and copy by hand.
        </div>
      )}

      {shown && <pre className="car-log">{text}</pre>}
    </CollapsibleSection>
  );
}
