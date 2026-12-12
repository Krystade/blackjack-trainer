import { Suspense, useId, useState, type ReactNode } from 'react';
import { plainNumber } from '../../drills/signed';
import { isFloorRow, spreadTcText, stepMinTc } from '../spreadRows';
import { Term, type TermId } from '../glossary';
import type { Profile, Settings } from '../../store/types';
import type { SpreadRow } from '../../engine/game';
import type { RuleSet } from '../../engine/ruleset';
import { parseCvcxRamp } from '../../store/cvcxParse';
import { Segmented, Stepper } from './Settings';
import { DEFAULT_TC_ROUNDING, type TcRounding } from '../../engine/count';
import { FAB_4_MIN_DECKS } from '../../engine/deviations';
import {
  BackCountControl,
  CountCheckControls,
  CutCardControl,
  DeviationsControl,
  WhatToCheckControls,
  WongExitControl,
} from '../components/ProfilePlayControls';
import {
  DealSpeedControl,
  DealerControls,
  FeedbackControl,
  LosingShoeControl,
  PlayDepthControl,
} from '../components/TableControls';
import { HubCard } from '../components/HubCard';
import { showChipsNote } from '../chips';
import { lazyScreen } from '../lazyScreen';
import type { HubGroupId } from '../hubGroups';

// Its pay tables are the generated side-bet data, which stays out of the
// first-paint chunk (scripts/entryGraph.test.ts).
const SideBetControl = lazyScreen('sidebet', () => import('../components/SideBetControl').then((m) => m.SideBetControl));

/**
 * Owner 2026-12-11 (settings hub): the profile's settings, one group at a
 * time, as the profile editor drew them -- the same controls and labels, now
 * writing the ACTIVE profile as each one changes (no draft, no Save).
 */
export interface ProfileGroupProps {
  profile: Profile;
  onChange: (patch: Partial<Profile>) => void;
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  /** Wave L: the Side bets reference page. */
  onReference: () => void;
}

/**
 * T2-2B: a settings label with one glossary word in it. `termText` is the
 * part of the label that opens the sheet (the whole label when absent); the
 * rest stays plain, so in a toggle row a tap on it still flips the switch.
 * The label string itself is unchanged, so the row's text is too.
 */
function TermLabel({
  label,
  term,
  termText,
  note,
}: {
  label: string;
  term?: TermId;
  termText?: string;
  /** Owner 2026-12-12: the setting's own help, in the sheet under the definition. */
  note?: ReactNode;
}) {
  if (!term) return <>{label}</>;
  const word = termText ?? label;
  const at = label.indexOf(word);
  if (at < 0) return <>{label}</>;
  return (
    <>
      {label.slice(0, at)}
      <Term id={term} note={note}>
        {word}
      </Term>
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
  note,
}: {
  label: string;
  /** T2-2B: the glossary word in the label (see TermLabel). */
  term?: TermId;
  termText?: string;
  note?: ReactNode;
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
        <TermLabel label={label} term={term} termText={termText} note={note} />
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
  term,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  term?: TermId;
}) {
  // What was typed, kept here: the stored value can differ while it is being
  // edited (an emptied name is stored as "Unnamed profile").
  const [text, setText] = useState(value);
  return (
    <div className="settings-row">
      <span className="settings-label">
        <TermLabel label={label} term={term} />
      </span>
      <input
        type="text"
        className="profile-text-input"
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value);
        }}
      />
    </div>
  );
}

export function ProfileGroup({ group, ...props }: ProfileGroupProps & { group: HubGroupId }) {
  switch (group) {
    case 'counting':
      return <CountingGroup {...props} />;
    case 'betting':
      return <BettingGroup {...props} />;
    case 'rules':
      return <RulesGroup {...props} />;
    case 'seats':
      return <SeatsGroup {...props} />;
    case 'checks':
      return <ChecksGroup {...props} />;
    default:
      return null;
  }
}

function CountingGroup({ profile: draft, onChange: update }: ProfileGroupProps) {
  return (
    <HubCard>
      {/* V5-4 (docs/BACKLOG.md): a property of the COUNTER'S system, not the
          casino's table, so it lives here and not under Rules. Deliberately
          OUTSIDE the `betSpreadOn &&` ramp section: the convention governs
          index plays and insurance as well as the ramp, so a flat-betting
          player drilling deviations still has to be able to set it. */}
      <div className="settings-row">
        <span className="settings-label">
          <Term
            id="tc-rounding"
            note={
              <>
                Floor and truncate agree on positive counts but not on negative ones, which matters for index plays
                like 12 against a 4 and 13 against a 2. Match your book, or the trainer will mark those deviations
                wrong.
              </>
            }
          >
            True count rounding
          </Term>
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
      {/* R2 (review of C11): Play reads the zero-count cells by the running
          count's sign; under floor that is the same rule, so it is said only here. */}
      {(draft.tcRounding ?? DEFAULT_TC_ROUNDING) !== 'floor' && (
        <p className="stats-detail" data-testid="rc-sign-note">
          At the table, the zero-count indices go by the running count, not the rounded true count: stand on 16 v 10 and
          12 v 4 when the running count is 0 or more, hit at any negative running count (the BJA chart&rsquo;s
          &ldquo;0&minus;&rdquo;; 15 v 10 surrender and A,8 v 6 too, where on).
        </p>
      )}

      {/* RV3 (docs/BACKLOG.md). Gated on late surrender — with `ls` off the
          dealer never offers the play, so every index in the set is
          unreachable and a live control would be a lie. */}
      <Toggle
        label="Surrender indices (Fab 4)"
        term="fab-4"
        termText="Fab 4"
        note={
          <>
            Here, surrender by the true count instead of always following basic strategy. It works both ways: you
            surrender 16 against an 8 at +4 where basic strategy hits, and stop surrendering 15 against a 10 below 0
            where basic strategy surrenders. Four hands change when the dealer stands on soft 17, six when the dealer
            hits it; 16 against a 10 and 16 against an ace (and 17 against an ace when the dealer hits soft 17) are
            surrendered at every count. These are six-deck indices: single and double deck surrender by their own
            basic strategy chart instead.
          </>
        }
        checked={draft.surrenderIndices === true && draft.rules.ls && draft.rules.decks >= FAB_4_MIN_DECKS}
        disabled={!draft.rules.ls || draft.rules.decks < FAB_4_MIN_DECKS}
        onChange={(v) => update({ surrenderIndices: v })}
      />
      {/* Owner 2026-12-12: what the plays are is in the sheet; why the switch is off stays here. */}
      {!draft.rules.ls ? (
        <p className="stats-detail">Needs late surrender, which is off in this profile&rsquo;s rules.</p>
      ) : (
        draft.rules.decks < FAB_4_MIN_DECKS && (
          <p className="stats-detail">
            These are six-deck indices. Single and double deck surrender by their own basic strategy chart instead.
          </p>
        )
      )}
      {/* B9: the BJA H17 extras exist only for an H17 game, so the toggle is
          gated on the dealer hitting soft 17 the way the Fab 4 is gated on
          late surrender. */}
      <Toggle
        label="BJA H17 extra indices"
        term="bja-extras"
        termText="BJA H17"
        note={
          <>
            Eight more count plays: doubling ace-8 against a 4 and a 5, ace-6 against a 2 and 8 against a 6,
            splitting tens against a 4 at +6, standing on ace-8 against a 6 below zero, and standing on 15 and 16
            against an ace when surrender isn&rsquo;t on offer. Off by default.
          </>
        }
        checked={draft.bjaExtras === true && !draft.rules.s17}
        disabled={draft.rules.s17}
        onChange={(v) => update({ bjaExtras: v })}
      />
      {draft.rules.s17 && (
        <p className="stats-detail">
          Only for games where the dealer hits soft 17, which is off in this profile&rsquo;s rules.
        </p>
      )}
      <PlayDepthControl profile={draft} onChange={update} />
      <DeviationsControl profile={draft} onChange={update} />
    </HubCard>
  );
}

type CvcxImportState =
  | { kind: 'closed' }
  | { kind: 'input'; text: string; unitDollars?: number; error?: string; preview?: SpreadRow[] }
  | { kind: 'preview'; rows: SpreadRow[]; unitDollars?: number };

function BettingGroup({ profile: draft, onChange: update, settings, updateSettings, onReference }: ProfileGroupProps) {
  const updateCvcx = (patch: Partial<NonNullable<Profile['cvcx']>>) => update({ cvcx: { ...draft.cvcx, ...patch } });
  return (
    <>
      <HubCard title="Bankroll">
        <div data-testid="profile-ramp-toggle">
          <Toggle label="Vary bets with the count" term="vary-bets" checked={draft.betSpreadOn} onChange={(v) => update({ betSpreadOn: v })} />
        </div>
        <Stepper
          label="Starting bankroll"
          value={draft.bankrollStart}
          min={25}
          max={1000}
          step={25}
          onChange={(v) => update({ bankrollStart: v })}
        />
        <OptionalNumberField label="$ per unit" value={draft.unitDollars} onChange={(v) => update({ unitDollars: v })} />
        {/* Track 3: a display setting (every profile), saved at once like deal speed -- never a new shoe. */}
        <Toggle
          label="Show chips"
          checked={settings.showChips === true}
          onChange={(v) => updateSettings({ showChips: v })}
        />
        <p className="stats-detail" data-testid="show-chips-note">
          {showChipsNote(draft.unitDollars)}
        </p>
      </HubCard>

      {draft.betSpreadOn && <BetRamp profile={draft} onChange={update} />}

      {/* Wave L: a side bet, played by its own count. */}
      <HubCard title="Side bet" titleTerm="side-bet" item>
        <Suspense fallback={null}>
          <SideBetControl profile={draft} onChange={update} onReference={onReference} />
        </Suspense>
      </HubCard>

      <HubCard title="CVCX" titleTerm="cvcx" item>
        <OptionalNumberField label="Score" term="score" value={draft.cvcx?.score} onChange={(v) => updateCvcx({ score: v })} />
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
          term="sim-note"
          value={draft.cvcx?.simNote ?? ''}
          onChange={(v) => updateCvcx({ simNote: v === '' ? undefined : v })}
          placeholder="Optional"
        />
      </HubCard>
    </>
  );
}

/**
 * The ramp rows in the order they are being edited: each change is saved in
 * true-count order straight away, but a row does not jump out from under the
 * thumb stepping it. The list is shown sorted the next time it opens.
 */
function BetRamp({ profile: draft, onChange: update }: { profile: Profile; onChange: (patch: Partial<Profile>) => void }) {
  const [rows, setRows] = useState<SpreadRow[]>(draft.spread);
  const [cvcxImport, setCvcxImport] = useState<CvcxImportState>({ kind: 'closed' });
  const saveRows = (next: SpreadRow[], extra: Partial<Profile> = {}) => {
    setRows(next);
    update({ ...extra, spread: next });
  };

  const updateSpreadRow = (index: number, patch: Partial<SpreadRow>) =>
    saveRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  const addSpreadRow = () => saveRows([...rows, { minTc: 0, units: 1 }]);
  const removeSpreadRow = (index: number) => saveRows(rows.filter((_, i) => i !== index));

  const handleCvcxPaste = () => setCvcxImport({ kind: 'input', text: '', unitDollars: draft.unitDollars });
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
    saveRows(cvcxImport.rows, { unitDollars: cvcxImport.unitDollars });
    setCvcxImport({ kind: 'closed' });
  };
  const handleCvcxCancel = () => setCvcxImport({ kind: 'closed' });

  return (
    <div data-testid="profile-ramp">
      <HubCard title="Bet ramp" item>
        <div className="spread-table">
          {rows.map((row, i) => (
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
                    <button type="button" className="stepper-btn" onClick={() => updateSpreadRow(i, { minTc: stepMinTc(row, -1) })}>
                      &minus;
                    </button>
                    <span className="stepper-value">{spreadTcText(row)}</span>
                    <button type="button" className="stepper-btn" onClick={() => updateSpreadRow(i, { minTc: stepMinTc(row, 1) })}>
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
                  <button type="button" className="stepper-btn" onClick={() => updateSpreadRow(i, { units: row.units + 1 })}>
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
                disabled={rows.length <= 1}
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
        <p className="stats-detail">Saved as you change it. Rows are sorted by true count the next time this opens.</p>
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
          term="cover-bets"
          termText="Cover bets"
          note="The session report shows how closely you followed the ramp either way."
          checked={draft.coverBets ?? false}
          onChange={(v) => update({ coverBets: v })}
        />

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
                {cvcxImport.error && <div className="cvcx-error">{cvcxImport.error}</div>}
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
      </HubCard>
    </div>
  );
}

function RulesGroup({ profile: draft, onChange: update }: ProfileGroupProps) {
  const updateRules = (patch: Partial<RuleSet>) => update({ rules: { ...draft.rules, ...patch } });
  return (
    <>
      <HubCard title="Name">
        <TextField label="Profile name" value={draft.name} onChange={(v) => update({ name: v })} />
      </HubCard>
      <HubCard title="Rules">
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
        {/* Wave B, B8: biased shoes for count practice; such sessions are
            labelled and never carry their bankroll. */}
        <Toggle
          label="Hot shoe (practice)"
          term="hot-shoe"
          termText="Hot shoe"
          note={
            <>
              Here, true counts of +2 to +5 come up almost twice as often, so index plays and big bets get practice.
              These sessions are labelled Hot shoe and don&rsquo;t change your bankroll.
            </>
          }
          checked={draft.hotShoe === true}
          onChange={(v) => update({ hotShoe: v })}
        />
      </HubCard>
    </>
  );
}

function SeatsGroup({ profile: draft, onChange: update, settings, updateSettings }: ProfileGroupProps) {
  const updateSeats = (patch: Partial<Profile['seats']>) => {
    const newSeats = { ...draft.seats, ...patch };
    // Clamp playerPosition to [0, bots]
    if (newSeats.playerPosition > newSeats.bots) newSeats.playerPosition = newSeats.bots;
    update({ seats: newSeats });
  };
  return (
    <>
      <HubCard title="Seats">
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
          term="bot-mistakes"
          value={draft.seats.botMistakePct}
          min={0}
          max={20}
          step={1}
          format={(v) => (v === 0 ? 'Perfect' : `${v}%`)}
          onChange={(v) => updateSeats({ botMistakePct: v })}
        />
        <Stepper
          label="Your seat"
          term="your-seat"
          value={draft.seats.playerPosition}
          min={0}
          max={draft.seats.bots}
          step={1}
          format={(v) => `Seat ${v + 1} of ${draft.seats.bots + 1}`}
          onChange={(v) => updateSeats({ playerPosition: v })}
        />
      </HubCard>
      {/* Owner 2026-11-06: the shoe and the dealer. Dealer pace, mistakes and
          the losing shoe are app-wide (every profile), the cut this profile's. */}
      <HubCard title="Shoe and dealer">
        {/* #39: the cut card in decks, the same control as Play's gear sheet. */}
        <CutCardControl profile={draft} onChange={update} />
        <DealSpeedControl settings={settings} update={updateSettings} />
        <FeedbackControl settings={settings} update={updateSettings} />
        <DealerControls settings={settings} update={updateSettings} />
        <LosingShoeControl settings={settings} update={updateSettings} />
        <p className="stats-detail">
          Deal speed, feedback, dealer pace, dealer mistakes and the losing shoe apply to every profile.
        </p>
      </HubCard>
    </>
  );
}

function ChecksGroup({ profile, onChange, settings, updateSettings }: ProfileGroupProps) {
  return (
    <>
      <HubCard>
        <WhatToCheckControls profile={profile} onChange={onChange} settings={settings} update={updateSettings} />
      </HubCard>
      {/* #3 and #34: how often a count check comes, and what it asks. */}
      <HubCard title="Count checks">
        <CountCheckControls profile={profile} onChange={onChange} />
      </HubCard>
    </>
  );
}
