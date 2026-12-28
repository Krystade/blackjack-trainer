import { describe, expect, it } from 'vitest';
import { Game } from '../engine/game';
import { basicPlay } from '../engine/strategy';
import { DEALER_SEAT, botHandsAt, playSteps } from './dealSequence';

const newGame = (seed: number, playerPosition: number, bots: 3 | 5 = 3) =>
  new Game({
    penetration: 0.75,
    betSpreadOn: false,
    spread: [{ minTc: -99, units: 1 }],
    bankrollStart: 100,
    countCheckEvery: 0,
    seats: { playerHands: 1, bots, botMistakePct: 0, playerPosition },
    seed,
  });

/** Play the round out by the book; `each` sees the game after every engine call. */
function playOut(game: Game, each: (draws: number) => void): number {
  let draws = 0;
  game.startRound();
  each(draws);
  if (game.phase === 'insurance') {
    game.insuranceDecision(false);
    each(draws);
  }
  while (game.phase === 'player') {
    const legal = game.legalActions();
    const ctx = { canDouble: legal.includes('double'), canSplit: legal.includes('split'), canSurrender: legal.includes('surrender') };
    const before = game.hands.flatMap((h) => h.cards).length;
    game.act(basicPlay(game.hands[game.active]!.cards, game.dealerCards[0]!.rank, ctx, game.rules).action);
    draws += game.hands.flatMap((h) => h.cards).length - before;
    each(draws);
  }
  return draws;
}

describe('playSteps', () => {
  it('only ever grows at its end as the round is played, whatever seat the player has', () => {
    for (let seed = 1; seed <= 80; seed++) {
      const game = newGame(seed, seed % 4);
      let prev: string[] = [];
      playOut(game, (draws) => {
        const now = playSteps(game, draws).map((s) => JSON.stringify(s));
        expect(now.slice(0, prev.length), `seed ${seed}`).toEqual(prev);
        prev = now;
      });
    }
  });

  it('every card of the round is one step (a bot split brings its two together), and the result comes last', () => {
    for (let seed = 1; seed <= 80; seed++) {
      const game = newGame(seed, seed % 4);
      const draws = playOut(game, () => {});
      const steps = playSteps(game, draws);
      const cards = game.seats.flatMap((s) => s.hands.flatMap((h) => h.cards)).length + game.dealerCards.length;
      const splits = game.botActionLog.filter((e) => e.action === 'split').length;
      expect(steps.filter((s) => s.kind === 'card' || s.kind === 'mine').length, `seed ${seed}`).toBe(cards - 2 * splits);
      expect(steps.at(-1)).toEqual({ kind: 'payout' });
      // The dealer draws only after the hole card is turned.
      const turn = steps.findIndex((s) => s.kind === 'reveal');
      const firstDraw = steps.findIndex((s) => s.kind === 'card' && s.seat === DEALER_SEAT && s.card === 2);
      if (firstDraw !== -1) expect(turn).toBeLessThan(firstDraw);
    }
  });
});

describe('botHandsAt', () => {
  it('shows each bot hand exactly as it was dealt, turn by turn, splits included', () => {
    let splits = 0;
    let resplits = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const game = newGame(seed, 0, 5);
      const seen: { seat: number; cards: string }[] = [];
      game.onBotDecision = (d) => seen.push({ seat: d.seat, cards: JSON.stringify(d.cardsBefore) });
      playOut(game, () => {});
      const log = game.botActionLog;
      expect(seen.length).toBe(log.length);
      // Before turn i, the hand about to act is on the felt as the bot saw it.
      log.forEach((e, i) => {
        const at = botHandsAt(game.seats[e.seat]!.hands, e.seat, log, i).map((h) => JSON.stringify(h));
        expect(at, `seed ${seed} turn ${i}`).toContain(seen[i]!.cards);
      });
      game.seats.forEach((s, seat) => {
        if (s.kind !== 'bot') return;
        const mine = log.filter((e) => e.seat === seat && e.action === 'split').length;
        splits += mine;
        if (mine > 1) resplits += 1;
        expect(botHandsAt(s.hands, seat, log, 0)).toHaveLength(1);
        expect(botHandsAt(s.hands, seat, log, log.length)).toEqual(s.hands.map((h) => h.cards));
      });
    }
    expect(splits).toBeGreaterThan(5);
    expect(resplits).toBeGreaterThan(0);
  });
});
