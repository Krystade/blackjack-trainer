/**
 * Every drill's questions and grading, checked against soak/oracle.ts.
 * SOAK_ROUNDS = questions per drill per rule set (1,000 when soaking).
 */
import { writeFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import type { Card, Rank } from '../../src/engine/cards';
import { mulberry32 } from '../../src/engine/cards';
import type { Action } from '../../src/engine/deviations';
import { DEFAULT_SPREAD } from '../../src/engine/game';
import type { StrategyRules } from '../../src/engine/ruleset';
import { drawFlashcard, flashCtx } from '../../src/drills/flashcards';
import { drawQuizItem, quizCtxFor, quizLegalActions } from '../../src/drills/deviationQuiz';
import { drawIndexTestItem, gradeIndexTest } from '../../src/drills/indexTest';
import { drawMixedFlashcard } from '../../src/drills/mixedSession';
import { SPEED_MODES, buildSpeedEvent, drawSpeedQuestion } from '../../src/drills/speedDrill';
import { makeTrueCountQuestion } from '../../src/drills/trueCountDrill';
import { makeCountDrill, makeCountdown, runningCountThrough } from '../../src/drills/countDrill';
import type { CountDrillBias } from '../../src/drills/countDrill';
import { gradeProducedTc, makeProduceTcRound } from '../../src/drills/produceTcDrill';
import { gradeDeckEstimate, makeDeckEstimationQuestion } from '../../src/drills/deckEstimation';
import { gradeBetSizing, makeBetSizingScenario, scenarioTc } from '../../src/drills/betSizing';
import { makePairCancel, isCancellingPair, pairCancelBias } from '../../src/drills/pairCancellation';
import { advanceMasteryRun, cellsForScope, currentCellId, isMasteryRunComplete, presentedCards, startMasteryRun } from '../../src/drills/masteryChallenge';
import { drawVariantItem, gradeVariantItem, variantItemLegal } from '../../src/drills/variantDrill';
import { PRESET_IDS } from '../../src/engine/variants/rules';
import { drawRulesQuestion, expectedRulesAnswer, gradeRulesAnswer, planRulesDrill, rulesAnswerOptions, sideRules } from '../../src/drills/rulesDiffDrill';
import { generateAllCells } from '../../src/drills/flashcards';
import { outcomeOf } from '../../src/engine/sideBets/settle';
import { buildFlashcardEvent, buildQuizEvent } from '../../src/drills/gradeAnswer';
import { oracleTc, playEvs, slot, tag, total } from './oracle';
import type { Play } from './oracle';

const N = Number(process.env.SOAK_ROUNDS ?? 60);
const R = (decks: 1 | 2 | 6 | 8, s17: boolean, das: boolean, ls: boolean, extra: Partial<StrategyRules> = {}): StrategyRules =>
  ({ decks, s17, das, ls, rsa: false, bj65: false, ...extra });
const RULES: Record<string, StrategyRules> = {
  '6D H17': R(6, false, true, true),
  '6D H17 all indices': R(6, false, true, true, { surrenderIndices: true, bjaExtras: true }),
  '6D S17 surrender indices': R(6, true, true, true, { surrenderIndices: true }),
  '8D H17 noDAS noLS': R(8, false, false, false),
  '2D S17 noDAS': R(2, true, false, true),
  '1D H17 noLS': R(1, false, false, false),
};
const ALL = generateAllCells().map((c) => c.id);
const DECK = { ids: ALL, weights: null };
const notes = new Map<string, number>();

class Log {
  readonly kinds = new Map<string, { n: number; first: string }>();
  bad(kind: string, at: string): void {
    const k = this.kinds.get(kind);
    if (k) k.n++;
    else this.kinds.set(kind, { n: 1, first: at });
  }
  done(): void { expect(Object.fromEntries(this.kinds)).toEqual({}); }
}
const txt = (cards: readonly Card[] | null, up: Rank) => `${cards?.map((c) => c.rank).join(',') ?? 'insurance'} v ${up}`;

/** The play must exist at this table, and be close to the best one by expected value. */
function judge(log: Log, where: string, cards: readonly Card[], up: Rank, tc: number, play: string, r: StrategyRules, ctx = { canDouble: true, canSplit: true, canSurrender: true }): void {
  const pair = cards.length === 2 && slot(cards[0]!.rank) === slot(cards[1]!.rank);
  const can = { canDouble: ctx.canDouble && cards.length === 2, canSplit: ctx.canSplit && pair, canSurrender: ctx.canSurrender && r.ls && cards.length === 2 };
  const evs = playEvs(cards.map((c) => slot(c.rank)), slot(up), r, tc, can);
  const got = evs[play as Play];
  if (got === undefined) return log.bad(`${where}: answer cannot be played at this table`, `${txt(cards, up)} tc ${tc}: ${play}`);
  const cost = Math.max(...Object.values(evs)) - got;
  if (Math.abs(tc) <= 1 && cost > 0.06) log.bad(`${where}: costly answer`, `${txt(cards, up)} tc ${tc}: ${play} costs ${cost.toFixed(3)}`);
  if (cost > 0.03) notes.set(`${where} ${txt(cards, up)} tc ${tc}: ${play}`, cost);
}
const dup = (cards: readonly Card[]) => new Set(cards.map((c) => c.rank + c.suit)).size !== cards.length;

describe.each(Object.entries(RULES))('hand drills · %s', (name, r) => {
  const base = name.length * 100_003;
  const t = { timeout: 600_000 };

  it('flashcards', t, () => {
    const log = new Log();
    for (let i = 0; i < N; i++) for (const withCount of [false, true]) {
      const c = drawFlashcard('all', {}, 0, base + i, r, i % 2 === 0, null, null, { fallbacks: i % 3 === 0, withCount });
      if (withCount !== (c.tc !== undefined)) log.bad('count shown when it should not be, or missing', txt(c.cards, c.up));
      judge(log, 'flashcards', c.cards, c.up, c.tc ?? 0, c.correct, r, flashCtx(c));
      const t0 = total(c.cards);
      const [kind, key] = c.cellId.split('-');
      if (kind !== 'pair' && (t0.t !== Number(key) || t0.soft !== (kind === 'soft'))) log.bad('hand is not its cell', `${c.cellId} ${txt(c.cards, c.up)}`);
      if (dup(c.cards) && r.decks === 1) log.bad('same card twice in one deck', `${txt(c.cards, c.up)} ${c.cards.map((x) => x.suit)}`);
      for (const a of ['hit', 'stand', 'double', 'split', 'surrender'] as Action[]) {
        const e = buildFlashcardEvent(c, a, r, 1000);
        if (e.correct !== (a === c.correct)) log.bad('flashcard grade', `${txt(c.cards, c.up)} ${a} vs ${c.correct}`);
      }
    }
    log.done();
  });

  it('deviation quiz', t, () => {
    const log = new Log();
    for (let i = 0; i < N; i++) {
      const q = drawQuizItem(base + i, undefined, r, 30);
      if (q.cards) {
        judge(log, 'quiz', q.cards, q.up, q.tc, q.correct, r, quizCtxFor(q, r));
        const legal = quizLegalActions(q, r);
        if (!legal.includes(q.correct as Action)) log.bad('quiz answer has no button', `${txt(q.cards, q.up)} ${q.correct} of ${legal}`);
        for (const a of legal) if (buildQuizEvent(q, a, r).correct !== (a === q.correct)) log.bad('quiz grade', `${txt(q.cards, q.up)} ${a}`);
      } else {
        const want = q.tc >= (r.decks === 1 ? 2 : 3) ? 'take-insurance' : 'decline-insurance';
        if (q.correct !== want) log.bad('quiz insurance', `tc ${q.tc}: ${q.correct}`);
      }
    }
    log.done();
  });

  it('index test', t, () => {
    const log = new Log();
    for (let i = 0; i < N; i++) {
      const q = drawIndexTestItem(base + i, r);
      if (!gradeIndexTest(q, q.index) || gradeIndexTest(q, q.index + 1) || gradeIndexTest(q, q.index - 1)) log.bad('index grade', q.label);
      if (q.playAt === q.playBelow) log.bad('index changes nothing', q.label);
      // Far enough either side of the index, each play must be the better of the two.
      // Two-card hands only, 1% slack: with few decks the hand's own cards move the index.
      if (q.cards?.length === 2) {
        const sur = q.playAt === 'surrender' || q.playBelow === 'surrender';
        const ctx = { canDouble: true, canSplit: slot(q.cards[0]!.rank) === slot(q.cards[1]!.rank) && q.cards.length === 2, canSurrender: sur };
        const reach = r.decks <= 2 ? 8 : 4;
        const at = (tc: number) => playEvs(q.cards!.map((c) => slot(c.rank)), slot(q.up), r, tc, { ...ctx, canDouble: q.cards!.length === 2 });
        const hi = at(q.index + reach);
        const lo = at(q.index - reach);
        if (hi[q.playAt as Play]! + 0.01 < hi[q.playBelow as Play]!) log.bad('index points the wrong way above', q.label);
        if (lo[q.playBelow as Play]! + 0.01 < lo[q.playAt as Play]!) log.bad('index points the wrong way below', q.label);
      }
    }
    log.done();
  });

  it('mixed', t, () => {
    const log = new Log();
    for (let i = 0; i < N; i++) {
      const c = drawMixedFlashcard({ scopes: 'all', srDeck: {}, now: 0, seed: base + i, rules: r, countRules: r, byConfusability: false, previousCellId: null, deckWeights: null, options: { fallbacks: i % 2 === 0 } });
      if (c.tc === undefined) log.bad('mixed card without a count', txt(c.cards, c.up));
      judge(log, 'mixed', c.cards, c.up, c.tc ?? 0, c.correct, r, flashCtx(c));
    }
    log.done();
  });

  it.each(SPEED_MODES)('speed: %s', t, (mode) => {
    const log = new Log();
    let prev: string | null = null;
    // Each draw rebuilds the whole deck of candidates, so a tenth as many.
    for (let i = 0; i < Math.max(20, N / 10); i++) {
      const q = drawSpeedQuestion(mode, DECK, r, base + i, prev);
      if (!q) { if (mode !== 'surrender' || r.ls) log.bad('no question', mode); break; }
      prev = q.cellId;
      judge(log, `speed ${mode}`, q.cards, q.up, q.tc ?? 0, q.play, r);
      judge(log, `speed ${mode} basic`, q.cards, q.up, 0, q.basic, r);
      const want = mode === 'deviation' ? q.play !== q.basic : q.play === mode;
      if (q.answer !== want) log.bad('speed answer', `${txt(q.cards, q.up)} ${q.play}`);
      for (const yes of [true, false]) if (buildSpeedEvent(q, yes, 500, 0).correct !== (yes === want)) log.bad('speed grade', txt(q.cards, q.up));
    }
    log.done();
  });

  it('mastery', t, () => {
    const log = new Log();
    const cells = cellsForScope('all');
    let run = startMasteryRun(cells.map((c) => c.id), base);
    const rng = mulberry32(base);
    const right = new Set<string>();
    let steps = 0;
    while (!isMasteryRunComplete(run) && steps < 20_000) {
      const id = currentCellId(run)!;
      const cell = cells.find((c) => c.id === id)!;
      const cards = presentedCards(cell, run);
      const [kind, key] = id.split('-');
      if (kind !== 'pair' && total(cards).t !== Number(key)) log.bad('mastery hand is not its cell', `${id} ${txt(cards, cell.up)}`);
      const ok = rng() < 0.995;
      if (ok) right.add(id); else right.clear();
      run = advanceMasteryRun(run, ok, base + steps);
      steps++;
    }
    if (steps >= 20_000) log.bad('mastery never completes', '');
    if (right.size !== cells.length) log.bad('mastery completed without every cell', `${right.size} of ${cells.length}`);
    log.done();
  });
});

describe('count drills', () => {
  const t = { timeout: 600_000 };
  it('running count', t, () => {
    const log = new Log();
    for (let i = 0; i < N; i++) for (const bias of ['none', 'negative', 'positive', 'big'] as CountDrillBias[]) {
      const cards = [20, 52, 104][i % 3]!;
      const size = ([1, 2, 3] as const)[i % 3]!;
      const d = makeCountDrill(cards, size, i, bias);
      const flat = d.groups.flat();
      const rc = flat.reduce((s, c) => s + tag(c.rank), 0);
      if (flat.length !== cards) log.bad('wrong number of cards', `${flat.length} of ${cards}`);
      if (d.finalRc !== rc) log.bad('final count', `seed ${i} ${bias}: ${d.finalRc} vs ${rc}`);
      let part = 0;
      d.groups.forEach((g, k) => { part += g.reduce((s, c) => s + tag(c.rank), 0); if (runningCountThrough(d.groups, k) !== part) log.bad('checkpoint count', `seed ${i} at ${k}`); });
      const copies = new Map<string, number>();
      for (const c of flat) copies.set(c.rank + c.suit, (copies.get(c.rank + c.suit) ?? 0) + 1);
      if (Math.max(...copies.values()) > Math.ceil(cards / 52) + 1) log.bad('more copies of a card than decks', `seed ${i}`);
      if (size === 1 && flat.some((c, k) => k > 0 && c.rank === flat[k - 1]!.rank)) log.bad('same rank twice running', `seed ${i} ${bias}`);
      const cd = makeCountdown(i);
      if (cd.shown.length !== 51 || dup([...cd.shown, cd.hidden])) log.bad('countdown deck', `seed ${i}`);
      if (cd.shown.reduce((s, c) => s + tag(c.rank), 0) !== -tag(cd.hidden.rank)) log.bad('countdown count', `seed ${i}`);
    }
    log.done();
  });
  it('true count, produce the true count, deck estimation', t, () => {
    const log = new Log();
    for (let i = 0; i < N; i++) for (const how of ['floor', 'truncate', 'round'] as const) for (const decks of [1, 2, 6, 8]) {
      const q = makeTrueCountQuestion(i, { maxDecks: decks, shoeDecks: decks, rounding: how, bias: (['none', 'negative', 'positive', 'big'] as const)[i % 4] });
      if (q.correctTc !== oracleTc(q.runningCount, q.decksRemaining, how)) log.bad('true count', `${JSON.stringify(q)} ${how}`);
      if (q.decksRemaining > decks || q.decksRemaining < 0.5) log.bad('impossible depth', JSON.stringify(q));
      const p = makeProduceTcRound(20 + (i % 30), 2, i, decks, how);
      const rc = p.round.groups.flat().reduce((s, c) => s + tag(c.rank), 0);
      const want = oracleTc(rc, p.decksRemaining, how);
      if (p.correctTc !== want) log.bad('produced true count', `${rc} / ${p.decksRemaining} ${how}: ${p.correctTc}`);
      if (!gradeProducedTc(want, p, 0, how) || gradeProducedTc(want + 1, p, 0, how) || gradeProducedTc(want - 1, p, 0, how)) log.bad('produced true count grade', `seed ${i}`);
      // Not checked: cards shown + decks left can exceed the shoe. Deliberate (produceTcDrill.test.ts, "reaches its own top end").
      const d = makeDeckEstimationQuestion(i, { totalDecks: decks });
      if (Math.abs(d.decksRemaining - (decks * 52 - d.cardsDealt) / 52) > 1e-9) log.bad('deck estimate truth', JSON.stringify(d));
      if (!gradeDeckEstimate(d.decksRemaining, d.decksRemaining).correct || gradeDeckEstimate(d.decksRemaining + 0.6, d.decksRemaining).correct) log.bad('deck estimate grade', JSON.stringify(d));
    }
    log.done();
  });
  it('bet sizing', t, () => {
    const log = new Log();
    for (let i = 0; i < N; i++) for (const decks of [1, 2, 6, 8]) for (const how of ['floor', 'truncate', 'round'] as const) {
      const s = makeBetSizingScenario(i, decks, DEFAULT_SPREAD, 0.5, -2);
      const left = decks - s.cardsDealt / 52;
      const tc = oracleTc(s.rc, left, how);
      if (scenarioTc(s, how) !== tc) log.bad('bet sizing true count', `${JSON.stringify(s)} ${how}: ${scenarioTc(s, how)} vs ${tc}`);
      const want = tc <= -2 ? 'sit' : [...DEFAULT_SPREAD].reverse().find((x) => x.minTc <= tc)!.units;
      for (const a of ['sit', 1, 2, 4, 8, 10, 12] as const) if (gradeBetSizing(a, tc, { spread: DEFAULT_SPREAD, wongExitTc: -2 }) !== (a === want)) log.bad('bet sizing grade', `tc ${tc} ${a} want ${want}`);
      // A shoe holds only so many cards of each kind: is this count possible at this depth?
      if (Math.abs(s.rc) > Math.min(s.cardsDealt, 20 * decks)) log.bad('impossible running count', JSON.stringify(s));
    }
    log.done();
  });
  it('pair cancelling', t, () => {
    const log = new Log();
    for (let i = 0; i < N * 5; i++) {
      const p = makePairCancel(i, pairCancelBias(i % 20));
      const [a, b] = p.cards;
      if (p.net !== tag(a.rank) + tag(b.rank)) log.bad('pair net', txt(p.cards, a.rank));
      if (dup(p.cards)) log.bad('same card twice', `seed ${i}`);
      if (isCancellingPair(p) !== (tag(a.rank) * tag(b.rank) === -1)) log.bad('cancelling', `seed ${i}`);
    }
    log.done();
  });
});

describe('other games and rules', () => {
  const t = { timeout: 600_000 };
  it.each(PRESET_IDS)('other games: %s', t, (preset) => {
    const log = new Log();
    for (let i = 0; i < N; i++) {
      const q = drawVariantItem(preset, i);
      const legal = variantItemLegal(q);
      if (!legal.includes(q.advice.action)) log.bad('answer has no button', `${q.id}: ${q.advice.action} of ${legal}`);
      if (preset.startsWith('s21') && [...q.cards.map((c) => c.rank), q.up].includes('10')) log.bad('a ten in a Spanish deck', q.id);
      for (const a of legal) if (gradeVariantItem(q, a).correct !== (a === q.advice.action || a === q.advice.alsoRight)) log.bad('grade', q.id);
      const hard = total(q.cards);
      if (q.kind !== 'afterDouble' && hard.t >= 17 && !hard.soft && q.advice.action === 'hit' && !(q.up === 'A' || slot(q.up) >= 6)) log.bad('hits a stiff-proof hand', q.id);
    }
    log.done();
  });
  it('rules differences', t, () => {
    const log = new Log();
    const all = Object.values(RULES);
    for (const a of all) for (const b of all) {
      if (a === b) continue;
      const plan = planRulesDrill(a, b);
      for (let i = 0; i < Math.max(10, N / 20); i++) {
        const q = drawRulesQuestion(plan, i, i);
        if (!q) break;
        const want = expectedRulesAnswer(q, plan);
        const at = `${JSON.stringify(q).slice(0, 160)} want ${want}`;
        if (!gradeRulesAnswer(q, plan, want)) log.bad('right answer marked wrong', at);
        const opts = rulesAnswerOptions(q, plan);
        if (opts.length && !opts.includes(want)) log.bad('answer has no button', at);
        if (q.kind === 'play') judge(log, 'rules', q.cards, q.up, q.tc ?? 0, want as string, sideRules(plan, q.side), q.afterHit ? { canDouble: false, canSplit: false, canSurrender: false } : undefined);
        for (const o of opts) if (q.kind === 'play' && gradeRulesAnswer(q, plan, o) !== (o === want)) log.bad('rules grade', at);
      }
    }
    log.done();
  });
  it('side bets settle by their printed rules', t, () => {
    const log = new Log();
    const RK = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as Rank[];
    const rng = mulberry32(5);
    const draw = (): Card => ({ rank: RK[Math.floor(rng() * 13)]!, suit: (['s', 'h', 'd', 'c'] as const)[Math.floor(rng() * 4)]! });
    for (let i = 0; i < N * 20; i++) {
      const player: [Card, Card] = [draw(), draw()];
      const dealer = [draw(), draw()];
      while (total(dealer).t < 17) dealer.push(draw());
      const [a, b] = player;
      const s = { player, up: dealer[0]!, dealer };
      const three = [a, b, dealer[0]!];
      const n = three.map((c) => RK.indexOf(c.rank)).sort((x, y) => x - y);
      const flush = three.every((c) => c.suit === a.suit);
      const run = (n[0]! + 1 === n[1] && n[1]! + 1 === n[2]) || n.join() === '0,11,12';
      const kinds = new Set(n).size;
      const p213 = kinds === 1 ? (flush ? 'suitedTrips' : 'trips') : run ? (flush ? 'straightFlush' : 'straight') : flush ? 'flush' : kinds === 2 ? 'pair' : null;
      const red = (c: Card) => 'hd'.includes(c.suit);
      const pp = a.rank !== b.rank ? null : a.suit === b.suit ? 'perfect' : red(a) === red(b) ? 'colored' : 'mixed';
      const rm = a.suit !== b.suit ? null : [a.rank, b.rank].sort().join() === 'K,Q' ? 'royal' : total(player).t === 21 ? 'suitedBj' : 'suited';
      const low = slot(a.rank) + slot(b.rank) + 2;
      const bust = total(dealer).t > 21 ? `b${Math.min(8, dealer.length)}${dealer.length >= 7 && total(player).t === 21 ? 'Bj' : ''}` : null;
      const want = { twentyOnePlus3: p213, perfectPairs: pp, royalMatch: rm, over13: low > 13 ? 'win' : null, under13: low < 13 ? 'win' : null, buster: bust } as const;
      for (const [bet, w] of Object.entries(want)) {
        const got = outcomeOf(bet as keyof typeof want, s);
        if (got !== w) log.bad(bet, `${three.map((c) => c.rank + c.suit)} / ${dealer.map((c) => c.rank)}: ${got} vs ${w}`);
      }
      const twenty = total(player).t === 20;
      if ((outcomeOf('luckyLadies', s) !== null) !== twenty) log.bad('luckyLadies', `${a.rank},${b.rank}`);
    }
    log.done();
  });
});

afterAll(() => {
  if (process.env.SOAK_NOTES) writeFileSync(process.env.SOAK_NOTES, [...notes].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v.toFixed(3)} ${k}`).join('\n'));
});
