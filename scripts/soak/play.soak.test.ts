/**
 * Play, played by a bot and checked against soak/oracle.ts after every step.
 * SOAK_ROUNDS sets the rounds per table (1,000 when soaking; a short run in CI).
 */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Game, DEFAULT_SPREAD } from '../../src/engine/game';
import type { GameConfig, PlayDepth, SpreadRow } from '../../src/engine/game';
import { mulberry32 } from '../../src/engine/cards';
import type { RuleSet } from '../../src/engine/ruleset';
import { natural, oracleTc, payout, playEvs, slot, tag, total } from './oracle';
import type { C, Play } from './oracle';

const ROUNDS = Number(process.env.SOAK_ROUNDS ?? 60);
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const SPREAD2: SpreadRow[] = [{ minTc: -99, units: 1 }, { minTc: 1, units: 3 }, { minTc: 3, units: 6, hands: 2 }];

function depthOf(left: number, decks: number, d: PlayDepth | undefined): number {
  const x = left / 52;
  const to = (step: number) => Math.floor(x / step + 0.5) * step;
  if (d === 'whole') return Math.max(1, to(1));
  if (d === 'quarter' || (decks <= 2 && left <= 52)) return Math.max(0.5, to(0.25));
  return Math.max(0.5, to(0.5));
}

interface Found { kind: string; at: string }

function soak(cfg: GameConfig, rounds: number, botSeed: number): { found: Found[]; shuffles: number; plays: number; soft: Map<string, number> } {
  const g = new Game(cfg);
  const r = cfg.rules as RuleSet;
  const rng = mulberry32(botSeed);
  const found: Found[] = [];
  const soft = new Map<string, number>();
  let rc = 0;
  let bank = cfg.bankrollStart;
  let shuffles = 0;
  let plays = 0;
  let wasIn = !cfg.startShoeOut;
  const spreads = cfg.betSpreadOn && (cfg.seats?.playerHands ?? 1) === 1 && cfg.spread.some((x) => x.hands === 2);
  const exit = cfg.wongExitTc ?? -2;
  const entry = Math.max(cfg.wongInTc ?? 0, exit + 1);
  const row = (tc: number) => [...cfg.spread].reverse().find((x) => x.minTc <= tc) ?? cfg.spread[0]!;
  const tcNow = () => oracleTc(rc, depthOf(g.shoe.cardsRemaining, r.decks, cfg.playDepth), cfg.tcRounding ?? 'truncate');

  for (let n = 1; n <= rounds; n++) {
    const bad = (kind: string, detail = '') => found.push({ kind, at: `seed ${cfg.seed} round ${n}: ${detail}` });
    const due = g.shuffleDue;
    const before = g.shoe.upcoming as C[];
    const bank0 = g.bankroll;
    if (!near(bank0, bank)) bad('bankroll moved between rounds', `${bank} -> ${bank0}`);
    const ev0 = g.events.length;
    if (due) rc = 0;
    if (due) shuffles++;
    const preTc = due ? 0 : tcNow();
    const sit = rng() < 0.12;
    const right = row(preTc);
    const seatHands = cfg.seats?.playerHands ?? 1;
    const handCount = spreads ? (rng() < 0.85 ? (right.hands ?? 1) : 3 - (right.hands ?? 1)) : seatHands;
    const bets = Array.from({ length: handCount }, () => (rng() < 0.8 ? right.units : 1 + Math.floor(rng() * 12)));
    if (sit) g.sitOut();
    else g.startRound(bets);
    if (g.shuffledLastRound !== due) bad('shuffle flag', `${g.shuffledLastRound} vs ${due}`);
    if (g.roundNo !== n) bad('round number');

    // The bet / play-or-sit grade.
    const bet = g.events.slice(ev0);
    if (!cfg.betSpreadOn) {
      if (bet.length) bad('bet graded with the spread off');
    } else {
      const steps = [...new Set(cfg.spread.map((x) => x.units))].sort((a, b) => a - b);
      const okBet = (b: number) => b === right.units || (!!cfg.coverBets && Math.abs(steps.indexOf(b) - steps.indexOf(right.units)) === 1 && steps.includes(b));
      let want: boolean[];
      if (sit) want = [wasIn ? preTc <= exit : preTc < entry];
      else if (!wasIn && preTc < entry) want = [false];
      else if (wasIn && preTc <= exit) want = [false];
      else {
        const sizes = spreads ? [bets.length === (right.hands ?? 1) && bets.every(okBet)] : bets.map(okBet);
        want = wasIn ? sizes : [true, ...sizes];
      }
      if (JSON.stringify(bet.map((e) => e.correct)) !== JSON.stringify(want)) bad('bet grade', `tc ${preTc} bets ${bets} sit ${sit} in ${wasIn}: got ${bet.map((e) => `${e.kind}:${e.correct}`)} want ${want}`);
      for (const e of bet) if (e.tc !== preTc) bad('bet true count', `${e.tc} vs ${preTc}`);
    }
    wasIn = !sit;

    // Visible cards, counted by hand.
    const visible = () => [...g.seats.flatMap((s) => s.hands.flatMap((h) => h.cards)), ...g.dealerCards.filter((_, i) => i !== 1 || g.holeRevealed)] as C[];
    const rc0 = rc;
    const recount = (where: string) => {
      rc = rc0 + visible().reduce((s, c) => s + tag(c.rank), 0);
      if (g.runningCount !== rc) bad(`running count ${where}`, `${g.runningCount} vs ${rc}`);
      if (g.trueCountNow !== tcNow()) bad(`true count ${where}`, `${g.trueCountNow} vs ${tcNow()} rc ${rc} left ${g.shoe.cardsRemaining}`);
    };
    recount('after the deal');

    let insurance = 0;
    if (g.phase === 'insurance') {
      const take = rng() < 0.4;
      const tc = tcNow();
      const at = g.events.length;
      g.insuranceDecision(take);
      const wantTake = cfg.gradeDeviations === false ? false : tc >= (r.decks === 1 ? 2 : 3);
      if (g.events[at]!.correct !== (take === wantTake)) bad('insurance grade', `tc ${tc} take ${take}`);
      if (take) insurance = (natural(g.dealerCards as C[]) ? 1 : -0.5) * bets.reduce((a, b) => a + b, 0);
      if (g.phase === 'insurance') bad('insurance stuck');
    }

    let guard = 0;
    while (g.phase === 'player') {
      if (++guard > 200) { bad('round never ends'); break; }
      recount('mid-hand');
      const hand = g.hands[g.active]!;
      const legal = g.legalActions();
      const two = hand.cards.length === 2;
      const group = g.hands.filter((h) => h.originIndex === hand.originIndex).length;
      const same = two && slot(hand.cards[0]!.rank) === slot(hand.cards[1]!.rank);
      const acesDone = hand.splitAces;
      const want: Play[] = ['stand'];
      if (!acesDone) want.push('hit');
      if (two && !acesDone && (!hand.fromSplit || r.das)) want.push('double');
      if (same && group < 4 && (!acesDone || r.rsa)) want.push('split');
      if (two && !hand.fromSplit && r.ls) want.push('surrender');
      if ([...legal].sort().join() !== [...want].sort().join()) bad('legal plays', `${hand.cards.map((c) => c.rank)}: ${legal} vs ${want}`);
      const tc = tcNow();
      const choice = legal[Math.floor(rng() * legal.length)]!;
      const at = g.events.length;
      const cards = hand.cards.map((c) => slot(c.rank));
      const up = slot(g.dealerCards[0]!.rank);
      const probe = () => {
        const e = g.events[at]!;
        const expected = e.expected as Play;
        if (!legal.includes(expected)) bad('advice is not a legal play', `${cards} v ${up}: ${expected} of ${legal}`);
        if (e.correct !== (e.taken === expected)) bad('play grade', `${e.taken} vs ${expected} marked ${e.correct}`);
        if (e.tc !== tc) bad('play true count', `${e.tc} vs ${tc}`);
        const lean = cfg.gradeDeviations === false ? 0 : Math.max(-8, Math.min(8, tc));
        const evs = playEvs(cards, up, r, lean, { canDouble: legal.includes('double'), canSplit: legal.includes('split'), canSurrender: legal.includes('surrender') });
        const top = Math.max(...Object.values(evs));
        const cost = top - (evs[expected] ?? -9);
        // Near a neutral count the advice is basic strategy: nothing in it can cost 6% of a bet.
        if (Math.abs(tc) <= 1 && cost > 0.06) bad('costly advice', `${cards} v ${up} tc ${tc}: ${expected} costs ${cost.toFixed(3)}`);
        if (cost > 0.02) {
          const b = Object.entries(evs).find(([, v]) => v === top)![0];
          const name = (s: number) => (s === 0 ? 'A' : s === 9 ? 'T' : String(s + 1));
          const k = `${total(hand.cards as C[]).t && cards.map(name).sort().join('')} v ${name(up)} tc ${tc}: app ${expected}, ev ${b}`;
          soft.set(k, Math.max(soft.get(k) ?? 0, cost));
        }
      };
      // Mostly the app's own advice, so hands run their natural course; the rest at random.
      const follow = rng() < 0.75;
      let action = choice;
      if (follow) {
        const evs = playEvs(cards, up, r, 0, { canDouble: legal.includes('double'), canSplit: legal.includes('split'), canSurrender: legal.includes('surrender') });
        action = (Object.entries(evs) as [Play, number][]).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
      }
      // Pairs are split more than anyone should, so the four-hand cap is reached.
      if (legal.includes('split') && rng() < 0.6) action = 'split';
      g.act(action);
      plays++;
      // probe() reads the hand as it stood: `cards` was copied before the play.
      probe();
    }

    if (g.phase !== 'settled') { bad('not settled', g.phase); break; }
    recount('after the round');
    // Every card on the felt came off the top of the shoe, once.
    const felt = [...g.seats.flatMap((s) => s.hands.flatMap((h) => h.cards)), ...g.dealerCards] as C[];
    if (!due) {
      const key = (c: C) => c.rank + c.suit;
      if (felt.map(key).sort().join() !== before.slice(0, felt.length).map(key).sort().join()) bad('cards off the shoe');
      if (g.shoe.cardsRemaining !== before.length - felt.length) bad('shoe size');
    }
    // The dealer's hand.
    const live = g.seats.flatMap((s) => s.hands).some((h) => !h.surrendered && total(h.cards as C[]).t <= 21 && !(natural(h.cards as C[]) && !h.fromSplit));
    const dt = total(g.dealerCards as C[]);
    if (live && !natural(g.dealerCards as C[])) {
      if (dt.t < 17 || (dt.t === 17 && dt.soft && !r.s17)) bad('dealer stopped short', g.dealerCards.map((c) => c.rank).join());
      const prev = total(g.dealerCards.slice(0, -1) as C[]);
      if (g.dealerCards.length > 2 && (prev.t > 17 || (prev.t === 17 && (!prev.soft || r.s17)))) bad('dealer drew too many', g.dealerCards.map((c) => c.rank).join());
    } else if (g.dealerCards.length !== 2) bad('dealer drew for nobody');
    // The money.
    let net = 0;
    for (const s of g.seats) for (const h of s.hands) {
      let want = payout(h as never, g.dealerCards as C[], r) * h.bet;
      if (s.kind === 'player') {
        const i = g.hands.indexOf(h);
        if (g.dealerError?.handIndex === i) {
          if (!near(g.dealerError.correctNet, want)) bad('dealer error: right payout', `${g.dealerError.correctNet} vs ${want}`);
          if (near(g.dealerError.paidNet, want)) bad('dealer error that is not one');
          want = g.dealerError.paidNet;
        }
        net += want;
      }
      if (!near(h.net ?? NaN, want)) bad(`${s.kind} payout`, `${h.cards.map((c) => c.rank)} v ${g.dealerCards.map((c) => c.rank)} net ${h.net} want ${want}`);
    }
    bank = bank0 + net + insurance;
    if (!near(g.bankroll, bank)) bad('bankroll', `${g.bankroll} vs ${bank}`);
    if (g.foulOpen && rng() < 0.3) {
      const e = g.dealerError;
      const v = g.callFoul()!;
      if (v.correct !== !!e) bad('foul verdict');
      if (e) bank += e.correctNet - e.paidNet;
      if (!near(g.bankroll, bank)) bad('bankroll after foul', `${g.bankroll} vs ${bank}`);
    }
    if (g.startShoeOut && g.shuffleDue) wasIn = false;
    // Count checks.
    if (g.countCheckDue !== (cfg.countCheckEvery > 0 && n % cfg.countCheckEvery === 0)) bad('count check due');
    if (g.poseCountCheck()) {
      const wrong = rng() < 0.3 ? 1 : 0;
      const askTc = g.askTcToo;
      const res = g.submitCountCheck(rc + wrong, tcNow());
      if (g.askRc && res.rcCorrect !== !wrong) bad('count check grade');
      if (askTc && res.tcCorrect !== true) bad('true-count check grade');
    }
    // Close the table and come back to it, now and then.
    if (rng() < 0.02) {
      const s = JSON.stringify(g.toResume());
      if (JSON.stringify(JSON.parse(s)) !== s) bad('resume state');
    }
  }
  return { found, shuffles, plays, soft };
}

const base: Omit<GameConfig, 'rules'> = { penetration: 0.75, betSpreadOn: true, spread: DEFAULT_SPREAD, bankrollStart: 1000, countCheckEvery: 3 };
const RULES: Record<string, RuleSet> = {
  '6D H17': { decks: 6, s17: false, das: true, ls: true, rsa: false, bj65: false },
  '6D S17 RSA': { decks: 6, s17: true, das: true, ls: true, rsa: true, bj65: false },
  '8D H17 noDAS noLS': { decks: 8, s17: false, das: false, ls: false, rsa: false, bj65: false },
  '2D H17 RSA': { decks: 2, s17: false, das: true, ls: false, rsa: true, bj65: false },
  '2D S17 noDAS': { decks: 2, s17: true, das: false, ls: true, rsa: false, bj65: false },
  '1D H17 6:5': { decks: 1, s17: false, das: false, ls: false, rsa: false, bj65: true },
};
const seat = (playerHands: 1 | 2 | 3, bots: 0 | 1 | 2 | 3 | 4 | 5, playerPosition = 0, botMistakePct = 0) => ({ playerHands, bots, playerPosition, botMistakePct });
const TABLES: Record<string, Partial<GameConfig>> = {
  solo: {},
  'three hands, five players, deep': { seats: seat(3, 5, 2, 20), penetration: 0.9, tcRounding: 'floor', countCheckAsk: 'both' },
  'two hands, cover, whole decks': { seats: seat(2, 2, 2), coverBets: true, playDepth: 'whole', tcRounding: 'round' },
  'spreads to two, start out, quarters': { seats: seat(1, 3, 1), spread: SPREAD2, startShoeOut: true, playDepth: 'quarter', wongExitTc: -1, wongInTc: 1 },
  'dealer errors, basic only, varied cut': { dealerMistakes: 'training', gradeDeviations: false, cutDecks: 1, cutVary: true, dealerAlwaysPlaysOut: false },
  'no spread, hot shoe': { betSpreadOn: false, hotShoe: true, countCheckEvery: 1, countCheckAsk: 'true' },
};

describe('Play, checked by an independent table', () => {
  const softAll = new Map<string, number>();
  for (const [rn, rules] of Object.entries(RULES)) for (const [tn, t] of Object.entries(TABLES)) {
    it(`${rn} · ${tn}`, { timeout: 600_000 }, () => {
      const seed = 1000 + Object.keys(RULES).indexOf(rn) * 10 + Object.keys(TABLES).indexOf(tn);
      const out = soak({ ...base, ...t, rules, seed }, ROUNDS, seed * 7);
      for (const [k, v] of out.soft) softAll.set(`${rn} | ${k}`, v);
      const kinds = new Map<string, { n: number; first: string }>();
      for (const f of out.found) kinds.set(f.kind, { n: (kinds.get(f.kind)?.n ?? 0) + 1, first: kinds.get(f.kind)?.first ?? f.at });
      expect(Object.fromEntries(kinds)).toEqual({});
    });
  }
  it.runIf(process.env.SOAK_EV)('lists advice the EV check disagrees with', () => {
    writeFileSync(process.env.SOAK_EV!, [...softAll].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v.toFixed(3)} ${k}`).join('\n'));
  });
});
