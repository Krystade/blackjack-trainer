import { useEffect, useId, useRef, useState } from 'react';
import { setLeaveGuard } from '../leaveGuard';
import './profileEditorSave.css';
import './profileRamp.css';
import { plainNumber } from '../../drills/signed';
import { takeProfileLaunch } from '../profileLaunch';
import { isFloorRow, spreadTcText, stepMinTc } from '../spreadRows';
import { CollapsibleSection } from '../components/CollapsibleSection';
import { Term, type TermId } from '../glossary';
import { SideBetControl } from '../components/SideBetControl';
import type { Screen } from '../App';
import type { Profile, Settings } from '../../store/types';
import type { SpreadRow } from '../../engine/game';
import type { RuleSet } from '../../engine/ruleset';
import {
  loadProfiles,
  saveProfiles,
  getActiveProfile,
  setActiveProfile,
  makeDefaultProfile,
  makeId,
} from '../../store/profiles';
import { parseCvcxRamp } from '../../store/cvcxParse';
import { Segmented, Stepper } from './Settings';
import { DEFAULT_TC_ROUNDING, type TcRounding } from '../../engine/count';
import { FAB_4_MIN_DECKS } from '../../engine/deviations';
import {
  BackCountControl,
  CountCheckControls,
  CutCardControl,
  DeviationsControl,
  WongExitControl,
} from '../components/ProfilePlayControls';
import { syncPenetration } from '../profileOptions';
import { DealSpeedControl, DealerControls, LosingShoeControl, PlayDepthControl } from '../components/TableControls';
import { useTabSettings } from '../tabSettingsContext';
import { showChipsNote } from '../chips';

interface ProfileEditorProps {
  onNavigate: (screen: Screen) => void;
}

type Mode = { kind: 'list' } | { kind: 'edit'; draft: Profile; isNew: boolean };

function sortSpread(rows: SpreadRow[]): SpreadRow[] {
  return [...rows].sort((a, b) => a.minTc - b.minTc);
}

/**
 * T2-2B: a settings label with one glossary word in it. `termText` is the
 * part of the label that opens the sheet (the whole label when absent); the
 * rest stays plain, so in a toggle row a tap on it still flips the switch.
 * The label string itself is unchanged, so the row's text is too.
 */
function TermLabel({ label, term, termText }: { label: string; term?: TermId; termText?: string }) {
  if (!term) return <>{label}</>;
  const word = termText ?? label;
  const at = label.indexOf(word);
  if (at < 0) return <>{label}</>;
  return (
    <>
      {label.slice(0, at)}
      <Term id={term}>{word}</Term>
      {label.slice(at + word.length)}
    </>
  );
}

function Toggle({
  label,
  checked,
  onChange,
  disabled = false,
  term,
  termText,
}: {
  label: string;
  /** T2-2B: the glossary word in the label (see TermLabel). */
  term?: TermId;
  termText?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  /** Greys the row out AND stops the input firing — used where the setting is
   *  meaningless under the profile's current rules (see surrender indices). */
  disabled?: boolean;
}) {
  // T2-2B: tied by id, not by nesting alone. A wrapping label labels its
  // FIRST labelable descendant, and a glossary word is a button -- so
  // without `htmlFor` a tap on the row's text would go to the word, not the
  // switch.
  const id = useId();
  return (
    <label className={disabled ? 'settings-toggle-row is-disabled' : 'settings-toggle-row'} htmlFor={id}>
      <span className="settings-label">
        <TermLabel label={label} term={term} termText={termText} />
      </span>
      <input
        id={id}
        type="checkbox"
        className="settings-toggle"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

function OptionalNumberField({
  label,
  value,
  onChange,
  term,
  termText,
}: {
  label: string;
  term?: TermId;
  termText?: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
}) {
  return (
    <div className="settings-row">
      <span className="settings-label">
        <TermLabel label={label} term={term} termText={termText} />
      </span>
      <input
        type="number"
        className="profile-number-input"
        value={value === undefined ? '' : value}
        onChange={(e) => {
          const raw = e.target.value;
          onChange(raw === '' ? undefined : Number(raw));
        }}
      />
    </div>
  );
}

function TextField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="settings-row">
      <span className="settings-label">{label}</span>
      <input
        type="text"
        className="profile-text-input"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function ProfileEditor({ onNavigate }: ProfileEditorProps) {
  const [profiles, setProfiles] = useState<Profile[]>(() => loadProfiles());
  const [activeId, setActiveId] = useState<string>(() => getActiveProfile().id);
  // Play's "Edit profile and bet ramp" (Task 6): open the active profile at
  // its ramp, and go back where it came from on Save or Cancel.
  const [launch] = useState(takeProfileLaunch);
  const [mode, setMode] = useState<Mode>(() =>
    launch
      ? { kind: 'edit', draft: structuredClone(getActiveProfile()), isNew: false }
      : { kind: 'list' },
  );
  const [exitTo, setExitTo] = useState<Screen | null>(null);
  // Navigates after the form has unmounted, so its leave guard is already
  // cleared and no discard prompt appears.
  // Once: onNavigate is a new function on every App render, and while a lazy
  // screen opens in a transition App re-renders with this screen still up --
  // re-navigating each time restarted the transition forever (Wave O).
  const exited = useRef(false);
  useEffect(() => {
    if (exitTo && !exited.current) {
      exited.current = true;
      onNavigate(exitTo);
    }
  }, [exitTo, onNavigate]);
  const leaveEdit = () => {
    setMode({ kind: 'list' });
    if (launch) setExitTo(launch.returnTo);
  };

  const selectActive = (id: string) => {
    setActiveProfile(id);
    setActiveId(id);
  };

  const startEdit = (profile: Profile) => {
    setMode({ kind: 'edit', draft: structuredClone(profile), isNew: false });
  };

  const startNew = () => {
    const draft = makeDefaultProfile();
    draft.name = 'New profile';
    setMode({ kind: 'edit', draft, isNew: true });
  };

  const duplicateProfile = (profile: Profile) => {
    const copy = structuredClone(profile);
    copy.id = makeId();
    copy.name = `${profile.name} (copy)`;
    const next = [...profiles, copy];
    saveProfiles(next);
    setProfiles(next);
  };

  const deleteProfile = (id: string) => {
    if (profiles.length <= 1) return;
    if (!window.confirm('Delete this profile? This cannot be undone.')) return;
    const next = profiles.filter((p) => p.id !== id);
    saveProfiles(next);
    setProfiles(next);
    if (id === activeId) {
      const fallback = next[0]!;
      setActiveProfile(fallback.id);
      setActiveId(fallback.id);
    }
    setMode({ kind: 'list' });
  };

  const cancelEdit = () => {
    leaveEdit();
  };

  const saveDraft = (draft: Profile) => {
    // syncPenetration: the cut is kept in decks (#39), so a deck-count change
    // keeps the same decks behind the cut, and penetration follows it.
    const cleaned: Profile = syncPenetration({
      ...draft,
      name: draft.name.trim() === '' ? 'Unnamed profile' : draft.name,
      spread: sortSpread(draft.spread),
    });
    const wasNew = mode.kind === 'edit' && mode.isNew;
    const next = wasNew
      ? [...profiles, cleaned]
      : profiles.map((p) => (p.id === cleaned.id ? cleaned : p));
    saveProfiles(next);
    setProfiles(next);
    // A NEW PROFILE IS THE ONE YOU MEANT TO USE (s08). Saving it used to land
    // back on the list with the old profile still Active, and the way to
    // switch was tapping a name that looks like a label.
    if (cleaned.id === activeId || wasNew) {
      selectActive(cleaned.id);
    }
    leaveEdit();
  };

  if (mode.kind === 'list') {
    return (
      <div className="profile-editor-screen">
        <div className="settings-topbar">
          <button type="button" className="settings-back-btn" onClick={() => onNavigate('home')}>
            Back to Home
          </button>
          <div className="settings-heading">Profiles</div>
        </div>

        <section className="settings-section">
          <div className="profile-list">
            {profiles.map((p) => (
              <div
                key={p.id}
                className={`profile-row${p.id === activeId ? ' profile-row-active' : ''}`}
              >
                <button
                  type="button"
                  className="profile-row-select"
                  onClick={() => selectActive(p.id)}
                >
                  <span className="profile-row-name">{p.name}</span>
                  {p.id === activeId && <span className="profile-row-badge">Active</span>}
                </button>
                <div className="profile-row-actions">
                  <button
                    type="button"
                    className="profile-action-btn"
                    onClick={() => startEdit(p)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="profile-action-btn"
                    onClick={() => duplicateProfile(p)}
                  >
                    Duplicate
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button type="button" className="profile-new-btn" onClick={startNew}>
            New profile
          </button>
        </section>
      </div>
    );
  }

  return (
    <ProfileEditForm
      draft={mode.draft}
      isNew={mode.isNew}
      canDelete={profiles.length > 1}
      openRamp={launch !== null}
      onSave={saveDraft}
      onCancel={cancelEdit}
      onDelete={() => deleteProfile(mode.draft.id)}
      onReference={() => onNavigate('sidebets')}
    />
  );
}

const DISCARD_PROMPT = 'Discard unsaved changes to this profile?';

type CvcxImportState =
  | { kind: 'closed' }
  | { kind: 'input'; text: string; unitDollars?: number; error?: string; preview?: SpreadRow[] }
  | { kind: 'preview'; rows: SpreadRow[]; unitDollars?: number };

function ProfileEditForm({
  draft: initialDraft,
  isNew,
  canDelete,
  openRamp,
  onSave,
  onCancel,
  onDelete,
  onReference,
}: {
  draft: Profile;
  isNew: boolean;
  canDelete: boolean;
  openRamp: boolean;
  onSave: (draft: Profile) => void;
  onCancel: () => void;
  onDelete: () => void;
  /** Wave L: the Side bets reference page (the leave guard asks about unsaved edits). */
  onReference: () => void;
}) {
  const [draft, setDraft] = useState<Profile>(initialDraft);
  const [cvcxImport, setCvcxImport] = useState<CvcxImportState>({ kind: 'closed' });
  const rampAnchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (openRamp) rampAnchor.current?.scrollIntoView({ block: 'start' });
    // Mount only: the launch lands on the ramp once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // UNSAVED WORK IS VISIBLE AND ASKED ABOUT (F13). A new profile is unsaved by
  // definition; an existing one is dirty once the draft differs from it.
  const dirty = isNew || JSON.stringify(draft) !== JSON.stringify(initialDraft);
  useEffect(() => {
    if (!dirty) return undefined;
    return setLeaveGuard(() => window.confirm(DISCARD_PROMPT));
  }, [dirty]);
  // Cancel itself is the decision to discard, so it does not ask again.

  const update = (patch: Partial<Profile>) => setDraft((d) => ({ ...d, ...patch }));
  // Owner 2026-11-06: the app-wide table settings, saved as they change (like the Play gear).
  const tab = useTabSettings();
  const updateSettings = (patch: Partial<Settings>) => tab?.commitSettings({ ...tab.settings, ...patch });
  const updateRules = (patch: Partial<RuleSet>) =>
    setDraft((d) => ({ ...d, rules: { ...d.rules, ...patch } }));
  const updateCvcx = (patch: Partial<NonNullable<Profile['cvcx']>>) =>
    setDraft((d) => ({ ...d, cvcx: { ...d.cvcx, ...patch } }));

  const updateSpreadRow = (index: number, patch: Partial<SpreadRow>) => {
    setDraft((d) => ({
      ...d,
      spread: d.spread.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    }));
  };

  const updateSeats = (patch: Partial<Profile['seats']>) => {
    setDraft((d) => {
      const newSeats = { ...d.seats, ...patch };
      // Clamp playerPosition to [0, bots]
      if (newSeats.playerPosition > newSeats.bots) {
        newSeats.playerPosition = newSeats.bots;
      }
      return { ...d, seats: newSeats };
    });
  };

  const addSpreadRow = () => {
    setDraft((d) => ({ ...d, spread: [...d.spread, { minTc: 0, units: 1 }] }));
  };

  const removeSpreadRow = (index: number) => {
    setDraft((d) => ({ ...d, spread: d.spread.filter((_, i) => i !== index) }));
  };

  const handleCvcxPaste = () => {
    setCvcxImport({ kind: 'input', text: '', unitDollars: draft.unitDollars });
  };

  const handleCvcxParse = () => {
    if (cvcxImport.kind !== 'input') return;
    const result = parseCvcxRamp(cvcxImport.text, cvcxImport.unitDollars);
    if (result.ok) {
      setCvcxImport({ kind: 'preview', rows: result.rows, unitDollars: cvcxImport.unitDollars });
    } else {
      setCvcxImport({ kind: 'input', text: cvcxImport.text, unitDollars: cvcxImport.unitDollars, error: result.error });
    }
  };

  const handleCvcxConfirm = () => {
    if (cvcxImport.kind !== 'preview') return;
    setDraft((d) => ({
      ...d,
      spread: cvcxImport.rows,
      unitDollars: cvcxImport.unitDollars,
    }));
    setCvcxImport({ kind: 'closed' });
  };

  const handleCvcxCancel = () => {
    setCvcxImport({ kind: 'closed' });
  };

  return (
    <div className="profile-editor-screen">
      <div className="settings-topbar">
        <button type="button" className="settings-back-btn" onClick={onCancel}>
          Cancel
        </button>
        <div className="settings-heading">{isNew ? 'New profile' : 'Edit profile'}</div>
      </div>

      {/* Owner 2026-11-06: two halves -- the game you practise at, then your own system. */}
      <h2 className="profile-half">The table</h2>

      <CollapsibleSection
        title={<>Name</>}
        defaultOpen={true}
      >
          <TextField label="Profile name" value={draft.name} onChange={(v) => update({ name: v })} />
      </CollapsibleSection>

      <CollapsibleSection
        title={<>Rules</>}
        defaultOpen={true}
      >
          <div className="settings-row">
            <span className="settings-label">Decks</span>
            <Segmented
              options={[
                { value: '1', label: '1' },
                { value: '2', label: '2' },
                { value: '6', label: '6' },
                { value: '8', label: '8' },
              ]}
              value={String(draft.rules.decks)}
              onChange={(v) => updateRules({ decks: Number(v) as 1 | 2 | 6 | 8 })}
            />
          </div>
          <div className="settings-row">
            <span className="settings-label">
              Dealer <Term id={draft.rules.s17 ? 's17' : 'h17'}>soft 17</Term>
            </span>
            <Segmented
              options={[
                { value: 'true', label: 'S17' },
                { value: 'false', label: 'H17' },
              ]}
              value={String(draft.rules.s17)}
              onChange={(v) => updateRules({ s17: v === 'true' })}
            />
          </div>
          <Toggle
            label="Double after split (DAS)"
            term="das"
            termText="DAS"
            checked={draft.rules.das}
            onChange={(v) => updateRules({ das: v })}
          />
          <Toggle
            label="Late surrender (LS)"
            term="ls"
            termText="LS"
            checked={draft.rules.ls}
            onChange={(v) => updateRules({ ls: v })}
          />
          <Toggle
            label="Resplit aces (RSA)"
            term="rsa"
            termText="RSA"
            checked={draft.rules.rsa}
            onChange={(v) => updateRules({ rsa: v })}
          />
          <Toggle
            label="6:5 blackjack payout"
            term="six-five"
            termText="6:5 blackjack"
            checked={draft.rules.bj65}
            onChange={(v) => updateRules({ bj65: v })}
          />
          {/*
            Heads-up, a dealer pays your natural and sweeps without exposing the
            hole, so you never see that card and correctly never count it --
            which is the default. At a table with other players the dealer plays
            on and the hole IS seen. Seating bots produces the same effect on its
            own, since a live bot hand keeps the round unresolved.
          */}
          <Toggle
            label="Dealer always shows the hole card"
            term="hole-card"
            termText="hole card"
            checked={draft.dealerAlwaysPlaysOut ?? false}
            onChange={(v) => update({ dealerAlwaysPlaysOut: v })}
          />
          {/* #39: the cut card in decks, the same control as Play's gear sheet. */}
          <CutCardControl profile={draft} onChange={update} />
      </CollapsibleSection>

      <CollapsibleSection
        title={<>Seats</>}
        defaultOpen={false}
      >
          <div className="settings-row">
            <span className="settings-label">Your hands per round</span>
            <Segmented
              options={[
                { value: '1', label: '1' },
                { value: '2', label: '2' },
                { value: '3', label: '3' },
              ]}
              value={String(draft.seats.playerHands)}
              onChange={(v) => updateSeats({ playerHands: Number(v) as 1 | 2 | 3 })}
            />
          </div>
          <Stepper
            label="Players with you"
            value={draft.seats.bots}
            min={0}
            max={5}
            step={1}
            onChange={(v) => updateSeats({ bots: v as 0 | 1 | 2 | 3 | 4 | 5 })}
          />
          <Stepper
            label="Bot mistakes"
            value={draft.seats.botMistakePct}
            min={0}
            max={20}
            step={1}
            format={(v) => (v === 0 ? 'Perfect' : `${v}%`)}
            onChange={(v) => updateSeats({ botMistakePct: v })}
          />
          <Stepper
            label="Your seat"
            value={draft.seats.playerPosition}
            min={0}
            max={draft.seats.bots}
            step={1}
            format={(v) => `Seat ${v + 1} of ${draft.seats.bots + 1}`}
            onChange={(v) => updateSeats({ playerPosition: v })}
          />
      </CollapsibleSection>

      {/* Owner 2026-11-06: the shoe and the dealer. Dealer pace, mistakes and
          the losing shoe are app-wide (every profile), the rest this profile's. */}
      <CollapsibleSection
        title={<>Shoe and dealer</>}
        defaultOpen={false}
      >
          {/* Wave B, B8: biased shoes for count practice; such sessions are
              labelled and never carry their bankroll. */}
          <Toggle
            label="Hot shoe (practice)"
            term="hot-shoe"
            termText="Hot shoe"
            checked={draft.hotShoe === true}
            onChange={(v) => update({ hotShoe: v })}
          />
          <p className="stats-detail">
            Deals shoes that run to high counts on purpose: true counts of +2 to +5 come up almost
            twice as often, so index plays and big bets get practice. These sessions are labelled
            Hot shoe and don&rsquo;t change your bankroll.
          </p>
          {tab && <DealSpeedControl settings={tab.settings} update={updateSettings} />}
          {tab && <DealerControls settings={tab.settings} update={updateSettings} />}
          {tab && <LosingShoeControl settings={tab.settings} update={updateSettings} />}
          {tab && <p className="stats-detail">Deal speed, dealer pace, dealer mistakes and the losing shoe apply to every profile.</p>}
      </CollapsibleSection>

      <h2 className="profile-half">My system</h2>

      <CollapsibleSection
        title={<>Counting</>}
        defaultOpen={false}
      >
          {/* V5-4 (docs/BACKLOG.md): a property of the COUNTER'S system, not the
              casino's table, so it lives here and not under Rules. Deliberately
              OUTSIDE the `betSpreadOn &&` ramp section: the convention governs
              index plays and insurance as well as the ramp, so a flat-betting
              player drilling deviations still has to be able to set it. It was
              in the ramp section first, where exactly those players could not
              reach it. */}
          <div className="settings-row">
            <span className="settings-label">
              <Term id="tc-rounding">True count rounding</Term>
            </span>
            <Segmented
              options={[
                { value: 'floor', label: 'Floor' },
                { value: 'truncate', label: 'Truncate' },
                { value: 'round', label: 'Round' },
              ]}
              value={draft.tcRounding ?? DEFAULT_TC_ROUNDING}
              onChange={(v) => update({ tcRounding: v as TcRounding })}
            />
          </div>
          <p className="stats-detail">
            How your system rounds the true count after dividing. Floor and truncate agree on
            positive counts but not negative ones: &minus;1.5 floors to &minus;2 and truncates to
            &minus;1, which matters for indices like 12 v 4 and 13 v 2. Match your book, or the
            trainer will mark those deviations wrong.
          </p>
          {/* R2 (review of C11): Play reads the zero-count cells by the running
              count's sign; under floor that is the same rule, so it is said only here. */}
          {(draft.tcRounding ?? DEFAULT_TC_ROUNDING) !== 'floor' && (
            <p className="stats-detail" data-testid="rc-sign-note">
              At the table, the zero-count indices go by the running count, not the rounded true count: stand on 16 v 10 and
              12 v 4 when the running count is 0 or more, hit at any negative running count (the BJA chart&rsquo;s
              &ldquo;0&minus;&rdquo;; 15 v 10 surrender and A,8 v 6 too, where on).
            </p>
          )}

          {/* RV3 (docs/BACKLOG.md). Sits beside true-count rounding because it is
              the same kind of setting: a property of the system you play, not of
              the table. Gated on late surrender — with `ls` off the dealer never
              offers the play, so every index in the set is unreachable and a live
              control would be a lie. */}
          <Toggle
            label="Surrender indices (Fab 4)"
            term="fab-4"
            termText="Fab 4"
            checked={draft.surrenderIndices === true && draft.rules.ls && draft.rules.decks >= FAB_4_MIN_DECKS}
            disabled={!draft.rules.ls || draft.rules.decks < FAB_4_MIN_DECKS}
            onChange={(v) => update({ surrenderIndices: v })}
          />
          <p className="stats-detail">
            {draft.rules.ls && draft.rules.decks < FAB_4_MIN_DECKS ? (
              <>
                These are six-deck indices. Single and double deck surrender by their own basic
                strategy chart instead.
              </>
            ) : draft.rules.ls ? (
              <>
                Surrender by the true count instead of always following basic strategy. It works
                both ways: you surrender 16 v 8 at +4 where basic strategy hits, and stop
                surrendering 15 v 10 below 0 where basic strategy surrenders.{' '}
                {draft.rules.s17 ? 'Four' : 'Six'} hands change under {draft.rules.s17 ? 'S17' : 'H17'};
                16 v 10, 16 v A{draft.rules.s17 ? '' : ' and 17 v A'} are surrendered at every count.
              </>
            ) : (
              <>Needs late surrender, which is off in this profile&rsquo;s rules.</>
            )}
          </p>
          {/* B9: the BJA H17 extras exist only for an H17 game, so the toggle is
              gated on the dealer hitting soft 17 the way the Fab 4 is gated on
              late surrender. */}
          <Toggle
            label="BJA H17 extra indices"
            term="bja-extras"
            termText="BJA H17"
            checked={draft.bjaExtras === true && !draft.rules.s17}
            disabled={draft.rules.s17}
            onChange={(v) => update({ bjaExtras: v })}
          />
          <p className="stats-detail">
            {draft.rules.s17 ? (
              <>Only for games where the dealer hits soft 17, which is off in this profile&rsquo;s rules.</>
            ) : (
              <>
                Eight more count plays from the Blackjack Apprenticeship H17 chart: doubling A,8 v 4 and 5,
                A,6 v 2 and 8 v 6, splitting 10,10 v 4 at +6, standing A,8 v 6 below zero, and standing 15 and
                16 v A when surrender isn&rsquo;t on offer. Off by default.
              </>
            )}
          </p>
          <PlayDepthControl profile={draft} onChange={update} />
          {/* #3 and #34, beside the count-check frequency: the same controls
              as Play's gear sheet, on the same profile fields. */}
          <CountCheckControls profile={draft} onChange={update} />
          <DeviationsControl profile={draft} onChange={update} />
      </CollapsibleSection>

      <CollapsibleSection
        title={<>Bankroll</>}
        defaultOpen={false}
      >
          <div
            className={draft.betSpreadOn ? undefined : 'profile-ramp-anchor'}
            ref={draft.betSpreadOn ? undefined : rampAnchor}
            data-testid="profile-ramp-toggle"
          >
            <Toggle
              label="Vary bets with the count"
              checked={draft.betSpreadOn}
              onChange={(v) => update({ betSpreadOn: v })}
            />
          </div>

          <Stepper
            label="Starting bankroll"
            value={draft.bankrollStart}
            min={25}
            max={1000}
            step={25}
            onChange={(v) => update({ bankrollStart: v })}
          />
          <OptionalNumberField
            label="$ per unit"
            value={draft.unitDollars}
            onChange={(v) => update({ unitDollars: v })}
          />
          {/* Track 3: a display setting (every profile), saved at once like deal speed -- never a new shoe. */}
          {tab && (
            <Toggle
              label="Show chips"
              checked={tab.settings.showChips === true}
              onChange={(v) => updateSettings({ showChips: v })}
            />
          )}
          {tab && <p className="stats-detail" data-testid="show-chips-note">{showChipsNote(draft.unitDollars)}</p>}
      </CollapsibleSection>

      {draft.betSpreadOn && (
        <div className="profile-ramp-anchor" ref={rampAnchor} data-testid="profile-ramp">
        <CollapsibleSection
          title={<>Bet ramp</>}
          defaultOpen={openRamp}
        >
            <div className="spread-table">
              {draft.spread.map((row, i) => (
                <div className="spread-row" key={i}>
                  {/* The −99 sentinel is "any count", never a number. */}
                  {isFloorRow(row) ? (
                    <div className="spread-field">
                      <span className="spread-field-label">Any count</span>
                    </div>
                  ) : (
                  <div className="spread-field">
                    <span className="spread-field-label">TC ≥</span>
                    <div className="stepper">
                      <button
                        type="button"
                        className="stepper-btn"
                        onClick={() => updateSpreadRow(i, { minTc: stepMinTc(row, -1) })}
                      >
                        &minus;
                      </button>
                      <span className="stepper-value">{spreadTcText(row)}</span>
                      <button
                        type="button"
                        className="stepper-btn"
                        onClick={() => updateSpreadRow(i, { minTc: stepMinTc(row, 1) })}
                      >
                        +
                      </button>
                    </div>
                  </div>
                  )}
                  <div className="spread-field">
                    <span className="spread-field-label">Units</span>
                    <div className="stepper">
                      <button
                        type="button"
                        className="stepper-btn"
                        onClick={() => updateSpreadRow(i, { units: Math.max(1, row.units - 1) })}
                      >
                        &minus;
                      </button>
                      <span className="stepper-value">{row.units}</span>
                      <button
                        type="button"
                        className="stepper-btn"
                        onClick={() => updateSpreadRow(i, { units: row.units + 1 })}
                      >
                        +
                      </button>
                    </div>
                  </div>
                  {/* Wave J: spread to two hands at this count. A one-hand seat
                      only: a fixed 2- or 3-hand seat ignores the column. */}
                  {draft.seats.playerHands === 1 && (
                    <div className="spread-field spread-hands" data-testid="spread-hands">
                      <span className="spread-field-label">Hands</span>
                      <Segmented<'1' | '2'>
                        options={[
                          { value: '1', label: '×1' },
                          { value: '2', label: '×2' },
                        ]}
                        value={row.hands === 2 ? '2' : '1'}
                        onChange={(v) => updateSpreadRow(i, { hands: v === '2' ? 2 : undefined })}
                      />
                    </div>
                  )}
                  <button
                    type="button"
                    className="spread-remove-btn"
                    onClick={() => removeSpreadRow(i)}
                    disabled={draft.spread.length <= 1}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <div className="spread-button-row">
              <button type="button" className="spread-add-btn" onClick={addSpreadRow}>
                Add row
              </button>
              <button
                type="button"
                className="spread-paste-btn"
                onClick={handleCvcxPaste}
                disabled={cvcxImport.kind !== 'closed'}
              >
                Paste from CVCX
              </button>
            </div>
            <p className="stats-detail">Rows are sorted by true count when you save.</p>
            {draft.seats.playerHands === 1 && (
              <p className="stats-detail" data-testid="spread-hands-note">
                {/* Wave J */}
                ×2 plays two hands of that many units. Play then asks for one hand or two each
                round, and grades the hand count with the bet.
              </p>
            )}

            {/* D-R1: where sitting out is right. */}
            <WongExitControl profile={draft} onChange={update} />
            {/* Wave J: where sitting in is right, for a back-counter. */}
            <BackCountControl profile={draft} onChange={update} />

            {/* RT#11 (docs/BACKLOG.md): exact-conformity grading rewards the one
                thing surveillance looks for. Off by default -- how you want to
                be graded is a judgment, not a rule of the game. */}
            <Toggle
              label="Cover bets: allow one step off the ramp"
              term="cover"
              termText="Cover bets"
              checked={draft.coverBets ?? false}
              onChange={(v) => update({ coverBets: v })}
            />
            <p className="stats-detail">
              Counts a bet as correct if it is on the ramp or one step either side, so a deliberate
              over- or under-bet isn&apos;t marked wrong. Betting exactly to the count every round
              is what gets counters noticed. The session report shows how closely you followed the
              ramp either way.
            </p>

            {cvcxImport.kind !== 'closed' && (
              <div className="cvcx-import-panel">
                {cvcxImport.kind === 'input' && (
                  <>
                    <textarea
                      className="cvcx-textarea"
                      placeholder="TC Bet&#10;1 2"
                      value={cvcxImport.text}
                      onChange={(e) =>
                        setCvcxImport({ kind: 'input', text: e.target.value, unitDollars: cvcxImport.unitDollars })
                      }
                    />
                    {cvcxImport.error?.includes('Dollar amounts found') && (
                      <div className="cvcx-unit-row">
                        <label className="cvcx-unit-label">$ per unit</label>
                        <input
                          type="number"
                          className="cvcx-unit-input"
                          placeholder="e.g., 25"
                          value={cvcxImport.unitDollars || ''}
                          onChange={(e) =>
                            setCvcxImport({
                              kind: 'input',
                              text: cvcxImport.text,
                              unitDollars: e.target.value === '' ? undefined : Number(e.target.value),
                            })
                          }
                        />
                      </div>
                    )}
                    {cvcxImport.error && (
                      <div className="cvcx-error">{cvcxImport.error}</div>
                    )}
                    <div className="cvcx-button-row">
                      <button type="button" className="cvcx-parse-btn" onClick={handleCvcxParse}>
                        Preview
                      </button>
                      <button type="button" className="cvcx-cancel-btn" onClick={handleCvcxCancel}>
                        Cancel
                      </button>
                    </div>
                  </>
                )}
                {cvcxImport.kind === 'preview' && (
                  <>
                    <div className="cvcx-preview-table">
                      <div className="cvcx-preview-header">
                        <div className="cvcx-preview-col">TC</div>
                        <div className="cvcx-preview-col">Units</div>
                      </div>
                      {cvcxImport.rows.map((row, i) => (
                        <div className="cvcx-preview-row" key={i}>
                          <div className="cvcx-preview-col">{isFloorRow(row) ? 'Any' : plainNumber(row.minTc)}</div>
                          <div className="cvcx-preview-col">{row.units}</div>
                        </div>
                      ))}
                    </div>
                    <div className="cvcx-button-row">
                      <button type="button" className="cvcx-confirm-btn" onClick={handleCvcxConfirm}>
                        Use this ramp
                      </button>
                      <button type="button" className="cvcx-cancel-btn" onClick={handleCvcxCancel}>
                        Cancel
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
        </CollapsibleSection>
        </div>
      )}

      {/* Wave L: a side bet, played by its own count. */}
      <CollapsibleSection
        title={<>Side bet</>}
        defaultOpen={draft.sideBet?.enabled ?? false}
      >
          <SideBetControl profile={draft} onChange={update} onReference={onReference} />
      </CollapsibleSection>

      <CollapsibleSection
        title={<>CVCX</>}
        defaultOpen={false}
      >
          <OptionalNumberField
            label="Score"
            term="score"
            value={draft.cvcx?.score}
            onChange={(v) => updateCvcx({ score: v })}
          />
          <OptionalNumberField
            label="EV per hour"
            term="ev"
            termText="EV"
            value={draft.cvcx?.evPerHour}
            onChange={(v) => updateCvcx({ evPerHour: v })}
          />
          <OptionalNumberField
            label="Risk of ruin"
            term="risk-of-ruin"
            value={draft.cvcx?.riskOfRuin}
            onChange={(v) => updateCvcx({ riskOfRuin: v })}
          />
          <TextField
            label="Sim note"
            value={draft.cvcx?.simNote ?? ''}
            onChange={(v) => updateCvcx({ simNote: v === '' ? undefined : v })}
            placeholder="Optional"
          />
      </CollapsibleSection>

      {/* Pinned above the tab bar while there is something to save (F13):
          Save used to sit about 2,450px down an untouched-looking page. */}
      <section
        className={`settings-section profile-edit-actions${dirty ? ' profile-edit-actions-dirty' : ''}`}
      >
        {dirty && (
          <div className="profile-unsaved-note" role="status">
            {isNew ? 'New profile, not saved yet' : 'Unsaved changes'}
          </div>
        )}
        <div className="profile-save-cancel-row">
          <button type="button" className="profile-save-btn" onClick={() => onSave(draft)}>
            Save
          </button>
          <button type="button" className="profile-cancel-btn" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </section>
      {!isNew && (
        <section className="settings-section profile-delete-section">
          <button
            type="button"
            className="profile-delete-btn"
            onClick={onDelete}
            disabled={!canDelete}
          >
            Delete profile
          </button>
        </section>
      )}
    </div>
  );
}
