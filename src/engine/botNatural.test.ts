import { describe, expect, it } from 'vitest';
import { DEFAULT_SPREAD, Game } from './game';
import type { Card, Rank } from './cards';

const cards = (...r: Rank[]): Card[] => r.map((rank) => ({ rank, suit: 's' }));

/** Soak 2026-12-28: a natural needs no dealer total, whoever holds it. */
describe('the dealer does not draw for another player’s blackjack', () => {
  it('player busts, the only other hand is a natural: the hole is turned and nothing is drawn', () => {
    // Deal order: bot, player, up, bot, player, hole; then the player's hit.
    const g = Game.withRiggedShoe(
      { penetration: 0.9, betSpreadOn: false, spread: DEFAULT_SPREAD, bankrollStart: 100, countCheckEvery: 0,
        seats: { playerHands: 1, bots: 1, botMistakePct: 0, playerPosition: 1 } },
      cards('A', '10', '6', 'K', '6', '5', 'Q', '9', '9', '9', '9'),
    );
    g.startRound(1);
    g.act('hit');
    expect(g.phase).toBe('settled');
    expect(g.dealerCards.map((c) => c.rank)).toEqual(['6', '5']);
    expect(g.seats[0]!.hands[0]!).toMatchObject({ result: 'blackjack', net: 1.5 });
    expect(g.shoe.cardsDealt).toBe(7);
  });
});
