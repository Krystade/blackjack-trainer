import { casinoById, isHouseGame, type Casino, type CasinoGame, type CasinoLog } from '../../../store/casinoLog';
import { useEffect } from 'react';
import { PRESETS, PRESET_LABEL } from '../../../engine/variants/rules';
import { variantCostFor, variantRuleNotes, variantRulesSummary } from '../../casinoVariant';
import { requestVariantEdge, retryVariantEdge, useVariantEdges, variantEdgeState } from './variantEdgeRunner';
import { simRules, type GameResult } from '../../../store/casinoGameStats';
import { describeMethod, methodBadge } from '../../../engine/betMethods';
import { bankrollNow, gameSummary, kindBadge, labelledSummary, money, shortDate, warnBadges } from '../../casinoFigures';
import { buildRanking, evTargetMet, exitMinutesOf, gameFigures, roundsPerHourOf, type GameFigures, type RankRow } from '../../casinoRanking';
import { ASSUMED_TEXT, assumedDirectionText, assumedLabel, assumedLead, assumedRules, ciText, edgeText, evHourText, n0Text, roundsText, rorText, sdHourText } from '../../casinoStatsText';
import { canRunLonger, runAnotherMinute } from './simRunner';
import { workFor } from '../../casinoAutoSim';
import { statusNote, type Hold } from '../../casinoRunNote';
import { useActiveProfile, useGameCache, useRunner } from './useGameStats';
import type { CasinoView } from './Casino';
import { MAX_COUNT_ROUNDS, type RunProgress } from '../../../engine/casinoRun';
import { SideBetsCard } from './SideBetsCard';

/**
 * Wave K: ONE GAME'S STATS CARD. Every betting method side by side, the house
 * edge, what was assumed, the profile the numbers used, and the run's state.
 *
 * Wave Q: the card never asks for a run. Its game is worked out first while
 * the card is open (simRunner.ts), live; the states are running, an estimate
 * still firming up, updating (the game or the profile changed: the old
 * figures shown, marked, until the new ones land), or finished. Only a run
 * that stopped at its time cap offers "Run another minute".
 */

export function GameStats({
  log,
  casinoId,
  gameId,
  self,
  go,
}: {
  log: CasinoLog;
  casinoId: string;
  gameId: string;
  /** This card's own view: where the form opened from it returns. */
  self: CasinoView;
  go: (v: CasinoView) => void;
}) {
  const profile = useActiveProfile();
  const { results, archive } = useGameCache(log);
  const runner = useRunner();
  const casino = casinoById(log, casinoId);
  const game = casino?.games.find((g) => g.id === gameId);
  if (!casino || !game) {
    return (
      <div className="cas-pad">
        <p className="cas-note">That game is no longer in the log.</p>
        <button type="button" className="u-btn cas-wide" onClick={() => go({ kind: 'home' })}>
          Back to Casino
        </button>
      </div>
    );
  }
  // The row this game would have in the ranking (built for one casino, any standing).
  const row: RankRow | undefined = buildRanking(
    { ...log, casinos: [{ ...casino, status: 'ok' }] },
    profile,
    results,
    Date.now(),
    null,
    'ev',
    archive,
  ).find((r) => r.game.id === gameId);
  if (!row) return null;
  // Review S2: every place that shows a game's rules can open them for editing.
  const editRules = () => go({ kind: 'casino', id: casino.id, focusGame: game.id, from: self });
  if (game.variant) return <VariantGameStats casino={casino} game={game} editRules={editRules} />;
  if (isHouseGame(game)) return <HouseGameStats casino={casino} game={game} editRules={editRules} />;
  const rph = roundsPerHourOf(game);
  // C24 (audit 2026-10-29): risk of ruin at the bankroll now -- starting plus logged sessions -- not the starting one.
  const bankroll = bankrollNow(log);
  // The run for this game's inputs, whichever game of those inputs it was started for.
  const running = runner.running?.key === row.input.key ? runner.running : null;
  const live: GameResult | null = running?.progress ? progressResult(running.progress, row.input.spec.unit) : null;
  const shown = live ?? (row.state.kind === 'none' ? null : row.state.result);
  const exitMinutes = exitMinutesOf(log, game);
  const exitWhat = game.midShoeEntry === 'no' ? 'waiting for a fresh shoe, as mid-shoe entry is barred here' : 'finding another table';
  const figures: GameFigures | null = shown ? gameFigures(shown, rph, bankroll, exitMinutes) : null;
  const staleShown = row.state.kind === 'stale' && !live;
  const { rules } = simRules(game);
  const current = row.state.kind === 'current' ? row.state.result : null;
  const hold: Hold =
    runner.failed[row.input.key] !== undefined ? 'failed' : runner.unsaved.includes(row.input.key) ? 'unsaved' : 'none';
  // Review S1: only when another minute would deal rounds.
  const canLonger = current !== null && canRunLonger(current, row.input.spec, row.exitRounds);

  return (
    <div className="cas-gs" data-testid="game-stats" data-state={running ? 'running' : row.state.kind} data-status={current?.status}>
      <header className="cas-pad cas-gs-head">
        <p className="cas-gs-casino">
          {casino.name}
          {kindBadge(casino) && (
            <>
              {' '}
              <span className="cas-badge" data-testid="kind-badge">
                {kindBadge(casino)}
              </span>
            </>
          )}
        </p>
        <h2 className="cas-gs-title">{labelledSummary(game)}</h2>
        <EditRules onClick={editRules} />
        {warnBadges(game).length > 0 && (
          <span className="cas-row-badges">
            {warnBadges(game).map((w) => (
              <span key={w} className="cas-badge" data-tone="warn">
                {w}
              </span>
            ))}
          </span>
        )}
        {assumedRules(row.input.assumed).length > 0 && (
          <p className="cas-gs-assumed-rules" data-testid="gs-assumed-rules">
            <span className="cas-badge" data-tone="warn">
              Assumed
            </span>{' '}
            {assumedRules(row.input.assumed).map(assumedLabel).join('; ')}. {assumedDirectionText(assumedRules(row.input.assumed))}
          </p>
        )}
      </header>

      <section className="cas-gs-status cas-pad-x" aria-live="polite">
        {running ? (
          <>
            <p className="cas-gs-state" data-testid="sim-running">
              {running.work === 'first' ? 'Estimating' : 'Firming up'}&hellip;{' '}
              {running.progress ? `${roundsText(running.progress.basicRounds + running.progress.countRounds)} rounds` : 'starting'}
            </p>
            <div className="cas-gs-bar" role="progressbar" aria-label="Simulation progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((running.progress?.fraction ?? 0) * 100)}>
              <span style={{ width: `${Math.round((running.progress?.fraction ?? 0) * 100)}%` }} />
            </div>
            <p className="cas-gs-auto-note">Worked out on this phone, on its own, while Casino is open; it picks up where it left off.</p>
          </>
        ) : row.state.kind === 'none' ? (
          // Review S2: a game whose run failed is not about to start (its failure is said below).
          hold === 'failed' ? null : (
            <p className="cas-gs-state" data-testid="gs-waiting">
              Not worked out yet: it starts on its own, one game at a time.
            </p>
          )
        ) : row.state.kind === 'stale' ? (
          <p className="cas-gs-state cas-gs-stale" data-testid="stale-note">
            <span className="cas-badge" data-tone="warn">
              Updating
            </span>{' '}
            The game or your Play profile changed since these were worked out. The new figures are on their way; these are shown as they were.
          </p>
        ) : (
          <>
            <p className="cas-gs-state" data-testid="gs-status">
              {current!.status !== 'done' && (
                <>
                  {workFor(current!) !== 'refine' ? (
                    <span className="cas-badge" data-tone="warn" data-testid="partial-badge">
                      Partial
                    </span>
                  ) : (
                    <span className="cas-badge" data-tone="info" data-testid="estimate-badge">
                      Estimate
                    </span>
                  )}{' '}
                </>
              )}
              Worked out {shortDate(current!.computedAt, Date.now())}.{' '}
              {current!.status === 'done' && figures && !evTargetMet(figures) ? (
                <span data-testid="ev-target-missed">
                  House edge target met; at {exitMinutes} min per exit the best EV/hour is {ciText(figures.best!.hours.evHourCi)}, wider than the
                  ±10% target.{' '}
                  {canLonger
                    ? 'Run another minute to tighten it.'
                    : current!.countRounds >= MAX_COUNT_ROUNDS
                      ? `±10% is out of reach at an EV this close to zero (${roundsText(current!.countRounds)} rounds simulated).`
                      : 'It has had the five minutes a game can take.'}
                </span>
              ) : (
                statusNote(current!, hold)
              )}
            </p>
            {canLonger && (
              <button type="button" className="u-btn cas-wide" onClick={() => runAnotherMinute(gameId, current!)} data-testid="refine-game">
                Run another minute
              </button>
            )}
          </>
        )}
        {/* Review S2: this game's own failure, not whichever game failed last. */}
        {runner.failed[row.input.key] !== undefined && !running && (
          <p className="cas-field-error" data-testid="gs-failed">
            The simulator failed on this game: {runner.failed[row.input.key]}. It is not tried again until the app is reopened.
          </p>
        )}
      </section>

      {figures && shown && (
        <>
          <section className="cas-gs-hero cas-pad" data-testid="gs-hero" data-stale={staleShown ? 'true' : undefined}>
            <div className="cas-stat">
              <span className="cas-stat-label">{figures.best ? 'Best EV' : 'EV, flat min bet'}</span>
              <span className="cas-stat-value cas-stat-big" data-sign={Math.sign(Math.round(figures.evHour))} data-testid="gs-best-ev">
                {evHourText(figures.evHour)}
              </span>
              <span className="cas-gs-sub">
                {figures.best ? `${ciText(figures.best.hours.evHourCi)} · ${describeMethod(figures.best.method)}` : 'Continuous shuffler: not countable'}
              </span>
            </div>
            <div className="cas-stat cas-stat-right">
              <span className="cas-stat-label">House edge</span>
              <span className="cas-stat-value" data-testid="gs-edge">
                {edgeText(figures.edge, figures.edgeCi)}
              </span>
              <span className="cas-gs-sub">flat bet, basic strategy</span>
            </div>
          </section>

          {figures.methods && (
            <section className="cas-section cas-gs-methods-section" aria-labelledby="gs-methods-title" data-stale={staleShown ? 'true' : undefined}>
              <div className="cas-section-head">
                <h2 className="u-section-title" id="gs-methods-title">
                  Betting methods
                </h2>
                {staleShown && (
                  <span className="cas-badge" data-tone="warn" data-testid="methods-stale">
                    Stale
                  </span>
                )}
              </div>
              <ul className="cas-list cas-gs-methods">
                {figures.methods.map((m) => {
                  const isBest = figures.best?.method.id === m.method.id;
                  return (
                    <li key={m.method.id} className="cas-gs-method" data-best={isBest ? 'true' : undefined} data-testid="gs-method">
                      <div className="cas-gs-method-top">
                        <span className="cas-gs-method-name">{describeMethod(m.method)}</span>
                        {isBest && (
                          <span className="cas-badge" data-tone="good">
                            Best
                          </span>
                        )}
                      </div>
                      <dl className="cas-gs-grid">
                        <Fig label="EV" value={evHourText(m.hours.evHour)} sub={ciText(m.hours.evHourCi)} sign={Math.sign(Math.round(m.hours.evHour))} />
                        <Fig label="SD" value={sdHourText(m.hours.sdHour)} />
                        <Fig label="N0" value={n0Text(m.hours.n0Hours)} />
                        <Fig label="DI" value={m.hours.di.toFixed(1)} />
                        <Fig label="Avg bet" value={money(Math.round(m.stats.avgBet))} />
                        <Fig label="RoR*" value={rorText(m.hours.ror)} />
                        <Fig label="Rounds played" value={`${Math.round(m.stats.playedShare * 100)}%`} />
                        <Fig label="Exits/h" value={m.method.exitTc === null ? '—' : m.hours.exitsPerHour.toFixed(1)} sub={m.method.exitTc === null ? undefined : `${exitMinutes} min each`} testId="gs-exits" />
                        <Fig label="Per 100" value={`${(m.hours.evPer100 / shown.unit).toFixed(1)} u`} sub={`${money(Math.round(m.hours.evPer100))} · SD ${money(Math.round(m.hours.sdPer100))}`} />
                        <Fig label="Style" value={methodBadge(m.method)} />
                      </dl>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}

      {/* Wave L: a row per side bet the game offers. */}
      <SideBetsCard game={game} roundsPerHour={rph} figures={figures} cardRoom={casino.kind === 'cardroom'} />

      <section className="cas-section" aria-labelledby="gs-assume-title">
        <div className="cas-section-head">
          <h2 className="u-section-title" id="gs-assume-title">
            {row.state.kind === 'stale' && !live ? 'What the new figures use' : 'What these numbers used'}
          </h2>
        </div>
        <div className="cas-pad-x cas-gs-notes">
          <p>
            <strong>Game:</strong>{' '}
            {gameSummary({
              decks: (row.input.spec.shoeDecks ?? rules.decks) as CasinoGame['decks'],
              s17: rules.s17,
              das: rules.das,
              surrender: rules.ls,
              payout: rules.bj65 ? '6:5' : '3:2',
              cutDecksLeft: row.input.cutUsed,
              rsa: rules.rsa,
              doubleSplitAces: row.input.spec.doubleSplitAces === true,
              doubleOn: row.input.spec.doubleOn ?? 'any2',
              maxSplitHands: row.input.spec.maxSplitHands ?? 4,
            })}
            {rules.rsa ? '' : ', no resplit of aces'}
            {row.input.spec.doubleSplitAces ? ', split aces may double (never hit)' : ''}
            {row.input.spec.doubleOn ? '' : ', double any two'}, min bet {money(row.input.spec.unit)}
            {row.input.spec.maxBet !== null ? `, max ${money(row.input.spec.maxBet)}` : ', no table max'}, {rph} rounds/h.
          </p>
          {/* C4: a logged cut the simulator cannot deal is moved to the nearest one it can. */}
          {row.input.cutClamped && game.cutDecksLeft != null && (
            <p data-testid="gs-cut-clamped">
              <strong>Cut:</strong> logged at {game.cutDecksLeft} decks left, simulated at {row.input.cutUsed}: the simulator keeps at least a
              quarter deck on each side of the cut.
            </p>
          )}
          {row.input.commissionPer100 > 0 && (
            <p data-testid="gs-commission">
              <strong>Commission:</strong> {money(row.input.commissionPer100)} per $100 wagered, taken from every hand dealt to you, win or lose
              ({casino.kind === 'cardroom' ? 'the collection a California card room charges' : 'a collection fee'}). It is inside the house edge and every EV here: {(row.input.commissionPer100).toFixed(2)}% of each bet.
            </p>
          )}
          {(row.input.spec.shoeDecks === 4 || row.input.spec.shoeDecks === 5) && (
            <p>
              A {row.input.spec.shoeDecks}-deck shoe is played with the multi-deck chart and deviations, the ones the app uses for every shoe of 4 decks or more.
            </p>
          )}
          {!game.csm && (
            <p data-testid="gs-exit-cost">
              <strong>Leaving:</strong> each exit (a wong-out, or a back-counter leaving at its exit count) costs {exitMinutes} min of table time,{' '}
              {exitWhat} (Casino settings). Leaving on the last round before the cut costs nothing: the shuffle was coming anyway.
            </p>
          )}
          {/* C23 (audit 2026-10-29): two unknowns that are not table rules, said where the figures rest on them. */}
          {(row.input.spec.maxBet === null || !(game.roundsPerHour && game.roundsPerHour > 0)) && (
            <p data-testid="gs-unlogged">
              <strong>Not logged:</strong>{' '}
              {[
                row.input.spec.maxBet === null ? 'the table max, so no cap is simulated and the ramp’s top bets are never limited (the best case)' : null,
                !(game.roundsPerHour && game.roundsPerHour > 0) ? `the pace, so ${rph} rounds/h is assumed (the default; EV/h scales with it)` : null,
              ]
                .filter(Boolean)
                .join('; ')}
              .
            </p>
          )}
          {row.input.assumed.length > 0 && (
            <p data-testid="gs-assumed">
              <strong>Assumed</strong> ({assumedLead(row.input.assumed)}):{' '}
              {row.input.assumed.map(assumedLabel).join('; ')}.
            </p>
          )}
          {game.midShoeEntry === 'unknown' && !game.csm && <p>Mid-shoe entry unknown: back-count methods are shown, marked by their style, but may not be allowed.</p>}
          <p data-testid="gs-profile">
            <strong>Profile:</strong> {shown?.profileName || profile.name} &mdash; Hi-Lo, {row.input.spec.tcRounding} true count,{' '}
            {row.input.spec.indices ? 'its deviations, insurance included' : 'basic strategy only (deviations off)'}, its ramp with 1 unit = the min bet, capped at the max.
          </p>
          {shown && (
            <p>
              <strong>Simulated:</strong> {roundsText(shown.basicRounds)} rounds for the house edge
              {shown.methods ? `, ${roundsText(shown.countRounds)} counted rounds for the methods` : ''}, in {(shown.ms / 1000).toFixed(1)} s. Intervals are 95%.
            </p>
          )}
          <p className="cas-note">
            Every method is scored on the same simulated rounds, played every round at one seat; a method that sits out would in reality change the
            cards slightly for the rounds after, which this ignores (the standard approximation in counting simulators). After an exit the method
            sits down at a fresh shoe once the {exitMinutes} min are up; "Rounds played" is the share of the rounds dealt that it played. *Risk of ruin is the diffusion approximation exp(&minus;2&middot;EV&middot;B/SD&sup2;) at your current
            bankroll, starting plus logged sessions
            {bankroll === null ? ' (not set, so not shown)' : bankroll > 0 ? ` (${money(bankroll)})` : ` (${money(bankroll)}: nothing left to risk, so not shown)`}. N0 is (SD/EV)&sup2;; DI is 1000&middot;EV/SD per round played.
          </p>
        </div>
      </section>
    </div>
  );
}

/**
 * Wave L: a variant game's card. The simulator plays standard blackjack, so
 * it would report wrong numbers here; the flat house edge comes from the
 * variant chart instead (engine/variants, infinite deck), and the count is
 * said to be not modelled rather than shown.
 *
 * Merge with Wave M: the standard game's "Assumed" rules (resplitting and
 * doubling aces, the split cap, double-on, ...) are not shown here -- the
 * preset fixes those, and a logged one that differs is under "Rules differ".
 * A commission is added to the edge (variantCostFor), and a card room's
 * unlogged one is the only rule this card says it assumed.
 */
function EditRules({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="cas-link" onClick={onClick} data-testid="edit-rules">
      Edit rules
    </button>
  );
}

/**
 * C9: a card-room house game (jokers, Natural 22, no-bust). Its rules are not
 * blackjack's, so the simulator, which deals standard blackjack, is not run
 * for it and no figure is shown.
 */
function HouseGameStats({ casino, game, editRules }: { casino: Casino; game: CasinoGame; editRules: () => void }) {
  return (
    <div className="cas-gs" data-testid="game-stats" data-state="house-game">
      <header className="cas-pad cas-gs-head">
        <p className="cas-gs-casino">{casino.name}</p>
        <h2 className="cas-gs-title">{labelledSummary(game)}</h2>
        <EditRules onClick={editRules} />
      </header>
      <section className="cas-pad-x cas-gs-notes">
        <p data-testid="gs-house-game">
          <strong>Not modelled:</strong> a card-room house game (jokers in the deck, Natural 22, or a player bust that is not an instant loss)
          plays by its own rules, not blackjack&rsquo;s. The simulator deals standard blackjack only, so it would score this game wrongly; no
          EV/hour or betting methods are shown for it.
        </p>
      </section>
    </div>
  );
}

function VariantGameStats({ casino, game, editRules }: { casino: Casino; game: CasinoGame; editRules: () => void }) {
  const preset = game.variant!;
  useVariantEdges();
  // C22 follow-up: the edge for the logged rules -- a committed figure, else the worker's.
  const lookup = (r: Parameters<typeof variantEdgeState>[0]) => {
    const st = variantEdgeState(r);
    return st.state === 'done' ? st.edge : null;
  };
  const { edge, payout, commissionPer100, commissionAssumed, total, rules, fromLogged } = variantCostFor(game, preset, casino.kind, lookup);
  const edgeState = edge !== null ? { state: 'done' as const } : variantEdgeState(rules);
  // `rules` is rebuilt each render; asking again for the same rules is a no-op (variantEdgeRunner.ts).
  useEffect(() => {
    if (edge === null) requestVariantEdge(rules);
  }, [edge, rules]);
  const { appliedLine, unapplied: mismatches } = variantRuleNotes(game, preset);
  return (
    <div className="cas-gs" data-testid="game-stats" data-state="variant" data-variant={preset}>
      <header className="cas-pad cas-gs-head">
        <p className="cas-gs-casino">
          {casino.name}
          {kindBadge(casino) && (
            <>
              {' '}
              <span className="cas-badge" data-testid="kind-badge">
                {kindBadge(casino)}
              </span>
            </>
          )}
        </p>
        <h2 className="cas-gs-title">{labelledSummary(game)}</h2>
        <EditRules onClick={editRules} />
        {mismatches.length > 0 && (
          <span className="cas-row-badges">
            <span className="cas-badge" data-tone="warn" data-testid="gs-variant-mismatch-badge">
              Rules differ
            </span>
          </span>
        )}
        {commissionAssumed && (
          <p className="cas-gs-assumed-rules" data-testid="gs-assumed-rules">
            <span className="cas-badge" data-tone="warn">
              Assumed
            </span>{' '}
            {ASSUMED_TEXT.commission}. Not logged, so the house edge here includes it.
          </p>
        )}
      </header>
      {appliedLine && (
        <p className="cas-note cas-pad-x" data-testid="gs-variant-applied">
          {appliedLine}
        </p>
      )}
      {mismatches.length > 0 && (
        <section className="cas-pad-x" data-testid="gs-variant-mismatch">
          {mismatches.map((m) => (
            <p className="cas-field-error" key={m}>
              {m}
            </p>
          ))}
        </section>
      )}
      <section className="cas-gs-hero cas-pad" data-testid="gs-hero">
        <div className="cas-stat">
          <span className="cas-stat-label">Counting</span>
          <span className="cas-stat-value" data-testid="gs-not-modelled">
            Not modelled
          </span>
          <span className="cas-gs-sub">for {PRESET_LABEL[preset]}: no EV/hour or betting methods</span>
        </div>
        <div className="cas-stat cas-stat-right">
          <span className="cas-stat-label">House edge</span>
          <span className="cas-stat-value" data-testid="gs-edge" data-edge-state={edgeState.state}>
            {total !== null ? `${total.toFixed(2)}%` : edgeState.state === 'failed' ? 'Not worked out' : 'Working out…'}
          </span>
          <span className="cas-gs-sub">
            {edgeState.state === 'failed'
              ? edgeState.message
              : `flat bet, ${fromLogged ? 'the logged rules' : 'its own chart'}, blackjack ${payout}${commissionPer100 > 0 ? ', with commission' : ''}`}
          </span>
          {edgeState.state === 'failed' && (
            <button type="button" className="cas-link" onClick={() => retryVariantEdge(rules)} data-testid="gs-edge-retry">
              Try again
            </button>
          )}
        </div>
      </section>
      <section className="cas-section">
        <div className="cas-pad-x cas-gs-notes">
          <p data-testid="gs-variant-rules">
            <strong>Rules used:</strong> {variantRulesSummary(rules)}.{' '}
            {fromLogged ? (
              <>
                These are the logged rules, with the {PRESET_LABEL[preset]} preset&rsquo;s for any not logged. The edge is computed in the app for
                an infinite deck, playing perfectly for these rules; the Charts tab shows the preset&rsquo;s chart, which can differ in a cell or two.
              </>
            ) : (
              <>
                Computed in the app for an infinite deck, playing the {PRESET_LABEL[preset]} chart on the Charts tab perfectly
                {payout === '6:5' && PRESETS[preset].bjPays !== 1.2 ? ', with blackjack paying 6:5 as logged' : ''}.
              </>
            )}
          </p>
          {commissionPer100 > 0 && edge !== null && total !== null && (
            <p data-testid="gs-commission">
              <strong>Commission:</strong> {money(commissionPer100)} per $100 wagered, taken from every hand dealt to you, win or lose
              {commissionAssumed ? ' (assumed: a card room that logged none)' : ''}. The game&rsquo;s {edge.toFixed(2)}% plus{' '}
              {commissionPer100.toFixed(2)}% of each bet makes the {total.toFixed(2)}% above.
            </p>
          )}
          <p className="cas-note">
            The count simulator models standard blackjack only. Counting {PRESET_LABEL[preset]} needs its own deviations and its own
            simulation, which this app does not have, so no EV, risk or method figures are shown rather than wrong ones.
          </p>
        </div>
      </section>
      {/* Wave L merge (review S7): side bets here are listed, not priced. */}
      <SideBetsCard game={game} roundsPerHour={0} figures={null} />
    </div>
  );
}

function Fig({ label, value, sub, sign, testId }: { label: string; value: string; sub?: string; sign?: number; testId?: string }) {
  return (
    <div className="cas-gs-fig" data-testid={testId}>
      <dt>{label}</dt>
      <dd data-sign={sign}>
        {value}
        {sub && <span className="cas-gs-fig-sub">{sub}</span>}
      </dd>
    </div>
  );
}

/** A live run's figures, shaped like a stored result so the card can show them as they firm up. */
function progressResult(p: RunProgress, unit: number): GameResult {
  return {
    key: '',
    computedAt: new Date().toISOString(),
    profileName: '',
    status: 'running',
    ms: p.ms,
    basicRounds: p.basicRounds,
    countRounds: p.countRounds,
    unit,
    basic: p.basic,
    methods: p.methods,
  };
}
