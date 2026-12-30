import { useEffect, useMemo, useRef, useState } from 'react';
import type { Profile } from '../../store/types';
import { strategyRulesFor } from '../../store/profiles';
import {
  COUNT_MS_PER_CARD,
  SECTION_LABEL,
  SECTION_ORDER,
  buildCheck,
  isRight,
  missDetail,
  loadPreTrip,
  overallPassed,
  savePreTrip,
  sectionPassed,
  signedNum,
  verdictLine,
  type CheckProfile,
  type CheckResult,
  type Question,
  type SectionId,
  type SectionResult,
  type MissDetail,
} from '../../drills/preTrip';
import { betAnswerLabel } from '../../drills/betSizing';
import { ActionBar } from '../components/ActionBar';
import { NumPad } from '../components/NumPad';
import { PlayingCard } from '../components/PlayingCard';
import { rulesShort } from './drills/summaryLine';
import { money, tripIndexes, tripRamp, tripRulesLine } from '../../drills/tripCard';
import './preTripCheck.css';

type Phase =
  | { kind: 'intro' }
  | { kind: 'run'; section: number; q: number }
  | { kind: 'done'; result: CheckResult }
  | { kind: 'drill'; result: CheckResult }
  | { kind: 'card'; back: Phase };

/**
 * Owner 2026-11-30 (note 5B): the pre-trip check. Five sections on the active
 * profile, answered with no feedback until the end -- no peeking, no hints --
 * then each section's pass or miss, what to drill, and the trend.
 */
export function PreTripCheck({ activeProfile, onBack }: { activeProfile: Profile; onBack: () => void }) {
  const rules = useMemo(() => strategyRulesFor(activeProfile), [activeProfile]);
  const cp: CheckProfile = useMemo(() => ({ ...activeProfile, decks: activeProfile.rules.decks }), [activeProfile]);
  const [seed, setSeed] = useState(() => Date.now() >>> 0);
  const check = useMemo(() => buildCheck(rules, cp, seed), [rules, cp, seed]);
  const [phase, setPhase] = useState<Phase>({ kind: 'intro' });
  const tallies = useRef<Record<SectionId, SectionResult>>(blank());
  const started = useRef(0);
  /** The questions missed this run, for "Drill these" (the count is redealt in the Count drill, not here). */
  const missed = useRef<Question[]>([]);
  const [history, setHistory] = useState<CheckResult[]>(loadPreTrip);
  const short = rulesShort(activeProfile.rules);
  const label = activeProfile.name.includes(short) ? activeProfile.name : `${activeProfile.name} (${short})`;

  const start = () => {
    tallies.current = blank();
    missed.current = [];
    started.current = Date.now();
    setPhase({ kind: 'run', section: 0, q: 0 });
  };

  const answer = (q: Question, a: string | number | boolean) => {
    if (phase.kind !== 'run') return;
    const id = SECTION_ORDER[phase.section]!;
    const t = tallies.current[id];
    t.n += 1;
    if (isRight(q, a, cp)) t.right += 1;
    else {
      t.misses.push(q.label);
      (t.details ??= []).push(missDetail(q, a));
      if (q.kind !== 'count') missed.current.push(q);
    }
    const qs = check[id];
    if (phase.q + 1 < qs.length) return setPhase({ ...phase, q: phase.q + 1 });
    t.passed = sectionPassed(id, t.n, t.right);
    if (phase.section + 1 < SECTION_ORDER.length) return setPhase({ kind: 'run', section: phase.section + 1, q: 0 });
    const sections = { ...tallies.current };
    const result: CheckResult = { at: Date.now(), profile: label, sections, passed: overallPassed(sections), ms: Date.now() - started.current };
    setHistory(savePreTrip(result));
    setPhase({ kind: 'done', result });
  };

  return (
    <div className="drill-screen pretrip-screen big-answers" data-testid="pretrip">
      <div className="drill-topbar">
        <button type="button" className="drill-back-btn" onClick={onBack}>
          Back
        </button>
        <div className="drill-heading">Pre-trip check</div>
      </div>

      {phase.kind === 'intro' && (
        <div className="pretrip-intro">
          <p className="pretrip-sub">
            {label} &middot; about 10 min &middot; no peeking, no hints
          </p>
          <ol className="pretrip-sections">
            {SECTION_ORDER.map((id) => (
              <li key={id}>{id === 'index' ? `${SECTION_LABEL[id]} (${check.index.length})` : SECTION_LABEL[id]}</li>
            ))}
          </ol>
          <p className="pretrip-note">Every section has to pass, by the same marks as the ladder. A section you pass also counts as that step&rsquo;s re-test. You see the results at the end.</p>
          <button type="button" className="u-btn u-btn-primary pretrip-start" onClick={start}>
            Start
          </button>
          <button type="button" className="u-btn pretrip-card-btn" onClick={() => setPhase({ kind: 'card', back: phase })}>
            Trip card
          </button>
          <Trend history={history} />
        </div>
      )}

      {phase.kind === 'run' && (
        <RunStep
          key={`${phase.section}:${phase.q}`}
          section={SECTION_ORDER[phase.section]!}
          progress={SECTION_ORDER[phase.section] === 'count' ? '' : `${phase.q + 1} / ${check[SECTION_ORDER[phase.section]!].length}`}
          question={check[SECTION_ORDER[phase.section]!][phase.q]!}
          onAnswer={answer}
        />
      )}

      {phase.kind === 'done' && (
        <Results
          result={phase.result}
          history={history}
          onRetake={() => {
            setSeed((s) => (s + 0x51ed27) >>> 0);
            setPhase({ kind: 'intro' });
          }}
          onDone={onBack}
          onDrill={missed.current.length > 0 ? () => setPhase({ kind: 'drill', result: phase.result }) : undefined}
          onCard={() => setPhase({ kind: 'card', back: phase })}
        />
      )}

      {phase.kind === 'drill' && <MissDrill questions={missed.current} profile={cp} onDone={() => setPhase({ kind: 'done', result: phase.result })} />}

      {phase.kind === 'card' && <TripCard profile={activeProfile} label={label} onBack={() => setPhase(phase.back)} />}
    </div>
  );
}

function blank(): Record<SectionId, SectionResult> {
  return Object.fromEntries(SECTION_ORDER.map((id) => [id, { n: 0, right: 0, passed: false, misses: [] }])) as unknown as Record<SectionId, SectionResult>;
}

function RunStep({ section, title, progress, question: q, onAnswer }: { section: SectionId | 'drill'; title?: string; progress: string; question: Question; onAnswer: (q: Question, a: string | number | boolean) => void }) {
  const head = (
    <p className="pretrip-progress" data-testid="pretrip-progress" data-section={section}>
      <span>{title ?? (section === 'drill' ? '' : SECTION_LABEL[section])}</span>
      <span>{progress}</span>
    </p>
  );
  if (q.kind === 'count') return <>{head}<CountStep q={q} onAnswer={(v) => onAnswer(q, v)} /></>;
  if (q.kind === 'tc')
    return (
      <>
        {head}
        <div className="pretrip-prompt">
          <div className="pretrip-figure">
            Running count <strong>{signedNum(q.rc)}</strong>
          </div>
          <div className="pretrip-figure">
            Decks left <strong>{q.decks}</strong>
          </div>
        </div>
        <NumPad label="True count" onSubmit={(v) => onAnswer(q, v)} />
      </>
    );
  if (q.kind === 'bet')
    return (
      <>
        {head}
        <div className="pretrip-prompt">
          <div className="pretrip-figure">
            Running count <strong>{signedNum(q.rc)}</strong>
          </div>
          <div className="pretrip-figure">
            Decks left <strong>{q.decks}</strong>
          </div>
          <p className="pretrip-ask">Your bet?</p>
        </div>
        <div className="pretrip-choices">
          {q.options.map((o) => (
            <button key={String(o)} type="button" className="u-btn pretrip-choice" onClick={() => onAnswer(q, o)}>
              {betAnswerLabel(o)}
            </button>
          ))}
        </div>
      </>
    );
  if (q.kind === 'insurance')
    return (
      <>
        {head}
        <div className="pretrip-prompt">
          <div className="dealer-area">
            <PlayingCard card={{ rank: q.up, suit: 's' }} />
          </div>
          <p className="pretrip-ask">
            True count {signedNum(q.tc)}. Insurance?
          </p>
        </div>
        <div className="pretrip-choices">
          <button type="button" className="u-btn pretrip-choice" onClick={() => onAnswer(q, true)}>
            Take
          </button>
          <button type="button" className="u-btn pretrip-choice" onClick={() => onAnswer(q, false)}>
            Decline
          </button>
        </div>
      </>
    );
  return (
    <>
      {head}
      {q.tc !== undefined && <p className="pretrip-tc">True count {signedNum(q.tc)}</p>}
      <div className="dealer-area">
        <PlayingCard card={{ rank: q.up, suit: 's' }} />
      </div>
      <div className="hands-row">
        <div className="hand-cards">
          {q.cards.map((c, i) => (
            <PlayingCard key={i} card={c} />
          ))}
        </div>
      </div>
      <div className="message-strip" />
      <ActionBar mode={{ kind: 'actions', legal: q.legal, onAction: (a) => onAnswer(q, a) }} />
    </>
  );
}

function CountStep({ q, onAnswer }: { q: Extract<Question, { kind: 'count' }>; onAnswer: (v: number) => void }) {
  const [shown, setShown] = useState(-1);
  const done = shown >= q.cards.length;
  useEffect(() => {
    if (shown < 0 || done) return;
    const t = window.setTimeout(() => setShown((n) => n + 1), COUNT_MS_PER_CARD);
    return () => window.clearTimeout(t);
  }, [shown, done]);
  if (shown < 0)
    return (
      <div className="pretrip-prompt">
        <p className="pretrip-ask">{q.cards.length} cards, one at a time, a deck in 30 s. Keep the running count.</p>
        <button type="button" className="u-btn u-btn-primary pretrip-start" onClick={() => setShown(0)}>
          Deal
        </button>
      </div>
    );
  if (!done)
    return (
      <div className="pretrip-prompt pretrip-count" data-testid="pretrip-count-card">
        <PlayingCard key={shown} card={q.cards[shown]!} />
        <p className="pretrip-count-left">{q.cards.length - shown - 1} left</p>
      </div>
    );
  return <NumPad label="Running count" onSubmit={onAnswer} />;
}

function Results({ result, history, onRetake, onDone, onDrill, onCard }: { result: CheckResult; history: CheckResult[]; onRetake: () => void; onDone: () => void; onDrill?: () => void; onCard: () => void }) {
  // Jack 2026-12-20: every miss, passed sections too, with what he answered (was: the right answers, cut at 8).
  const groups = SECTION_ORDER.map((id) => ({ id, s: result.sections[id] })).filter((g) => (g.s?.misses.length ?? 0) > 0);
  return (
    <div className="pretrip-results" data-testid="pretrip-results" data-passed={result.passed ? 'true' : 'false'}>
      <p className="pretrip-sub">
        {result.profile} &middot; {Math.max(1, Math.round(result.ms / 60_000))} min
      </p>
      <ul className="pretrip-table">
        {SECTION_ORDER.map((id) => {
          const s = result.sections[id]!;
          return (
            <li key={id} data-section={id} data-passed={s.passed ? 'true' : 'false'}>
              <span>{SECTION_LABEL[id]}</span>
              <span className="pretrip-score">
                {s.passed ? 'Pass' : 'Miss'} &middot; {id === 'count' ? (s.passed ? 'count held' : 'count off') : `${s.right}/${s.n}`}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="pretrip-verdict" data-testid="pretrip-verdict">
        {verdictLine(result)}
      </p>
      {groups.map(({ id, s }) => (
        <section key={id} className="pretrip-missgroup" data-section={id} aria-label={MISS_GROUP[id] + ' missed'}>
          <h3>
            {MISS_GROUP[id]} <span>{s!.misses.length} missed</span>
          </h3>
          {s!.details && s!.details.length === s!.misses.length ? (
            <div className="pretrip-misscards">
              {s!.details.map((d, i) => (
                <MissCard key={i} d={d} />
              ))}
            </div>
          ) : (
            <ul className="pretrip-misses">
              {s!.misses.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          )}
        </section>
      ))}
      <div className="pretrip-actions">
        {onDrill && (
          <button type="button" className="u-btn u-btn-primary" onClick={onDrill}>
            Drill these
          </button>
        )}
        <button type="button" className={onDrill ? 'u-btn' : 'u-btn u-btn-primary'} onClick={onRetake}>
          Retake
        </button>
        <button type="button" className="u-btn" onClick={onDone}>
          Done
        </button>
      </div>
      <button type="button" className="u-btn pretrip-card-btn" onClick={onCard}>
        Trip card
      </button>
      <Trend history={history} />
    </div>
  );
}

const MISS_GROUP: Record<SectionId, string> = { basic: 'Basic strategy', count: 'Count', tc: 'True count', index: 'Deviations', bet: 'Bet ramp' };
const RED = new Set(['h', 'd']);

/** One miss: the hand drawn small (or the question), then his answer struck over the right one. */
function MissCard({ d }: { d: MissDetail }) {
  return (
    <div className="pretrip-misscard" data-testid="pretrip-misscard">
      <div className="pretrip-misshand">
        {d.cards && d.up ? (
          <>
            {d.cards.map((c, i) => (
              <span key={i} className={RED.has(c.suit) ? 'pretrip-minicard red' : 'pretrip-minicard'}>
                {c.rank}
              </span>
            ))}
            <em>v</em>
            <span className="pretrip-minicard">{d.up}</span>
          </>
        ) : (
          <b>{d.prompt}</b>
        )}
      </div>
      {d.tag && <div className="pretrip-misstag">{d.tag}</div>}
      <div className="pretrip-missans">
        <s aria-label={'you: ' + d.you}>{d.you}</s>
        <strong aria-label={'right: ' + d.right}>{d.right}</strong>
      </div>
    </div>
  );
}

/** The last checks, newest first: pass or miss and sections passed. */
function Trend({ history }: { history: CheckResult[] }) {
  if (history.length === 0) return null;
  const last = [...history].reverse().slice(0, 6);
  return (
    <section className="pretrip-trend" aria-label="Past checks">
      <h3 className="pretrip-trend-title">Past checks</h3>
      <ul>
        {last.map((r) => {
          const passed = SECTION_ORDER.filter((id) => r.sections[id]?.passed).length;
          return (
            <li key={r.at} data-passed={r.passed ? 'true' : 'false'}>
              <span>{new Date(r.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
              <span className="pretrip-trend-bar" aria-hidden="true">
                {SECTION_ORDER.map((id) => (
                  <span key={id} className={r.sections[id]?.passed ? 'is-pass' : 'is-miss'} />
                ))}
              </span>
              <span>{r.passed ? 'Ready' : `${passed}/${SECTION_ORDER.length}`}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}


/**
 * Owner 2026-12-03: "Drill these". The run's misses again, now with the answer
 * after each one; a miss goes back to the end of the queue until every one is
 * answered right once.
 */
function MissDrill({ questions, profile, onDone }: { questions: Question[]; profile: CheckProfile; onDone: () => void }) {
  const [queue, setQueue] = useState<Question[]>(questions);
  const [shown, setShown] = useState<{ q: Question; right: boolean } | null>(null);
  const [n, setN] = useState(0);
  const q = queue[0];
  if (!q) {
    return (
      <div className="pretrip-results" data-testid="pretrip-drill-done">
        <p className="pretrip-verdict">All {questions.length} right</p>
        <div className="pretrip-actions">
          <button type="button" className="u-btn u-btn-primary" onClick={onDone}>
            Back to results
          </button>
        </div>
      </div>
    );
  }
  if (shown) {
    const next = () => {
      setQueue(([head, ...rest]) => (shown.right ? rest : [...rest, head!]));
      setShown(null);
      setN((x) => x + 1);
    };
    return (
      <div className="pretrip-prompt pretrip-feedback" data-testid="pretrip-drill-feedback" data-right={shown.right ? 'true' : 'false'}>
        <p className="pretrip-verdict">{shown.right ? 'Right' : 'Not quite'}</p>
        <p className="pretrip-answer">{shown.q.label}</p>
        <button type="button" className="u-btn u-btn-primary pretrip-start" onClick={next}>
          {queue.length === 1 && shown.right ? 'Finish' : 'Next'}
        </button>
      </div>
    );
  }
  return (
    <RunStep
      key={n}
      section="drill"
      title="Drill these"
      progress={`${queue.length} left`}
      question={q}
      onAnswer={(qq, a) => setShown({ q: qq, right: isRight(qq, a, profile) })}
    />
  );
}

/** Owner 2026-12-03 (note 5C): the trip card, from the active profile. Works offline like the rest of the app. */
function TripCard({ profile, label, onBack }: { profile: Profile; label: string; onBack: () => void }) {
  const rules = strategyRulesFor(profile);
  const unit = money(profile.unitDollars);
  const bankroll = money(profile.bankrollStart);
  const exit = profile.wongExitTc ?? -2;
  return (
    <div className="trip-card" data-testid="trip-card">
      <p className="pretrip-sub">{label}</p>
      <section>
        <h3 className="trip-card-title">Rules</h3>
        <p>{tripRulesLine(profile.rules)}</p>
      </section>
      <section>
        <h3 className="trip-card-title">Your ramp</h3>
        <ul className="trip-ramp">
          {tripRamp(profile.spread).map((r) => (
            <li key={r.tc}>
              <span>{r.tc}</span>
              <strong>{r.units}u</strong>
            </li>
          ))}
        </ul>
        <p className="trip-card-dim">
          {unit ? `Unit ${unit} · ` : ''}walk at TC {signedNum(exit)}
        </p>
      </section>
      <section>
        <h3 className="trip-card-title">Top deviations</h3>
        <ul className="trip-indexes">
          {tripIndexes(rules).map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </section>
      {bankroll && (
        <section>
          <h3 className="trip-card-title">Bankroll</h3>
          <p>{bankroll}</p>
        </section>
      )}
      <div className="pretrip-actions">
        <button type="button" className="u-btn" onClick={onBack}>
          Back
        </button>
      </div>
    </div>
  );
}
