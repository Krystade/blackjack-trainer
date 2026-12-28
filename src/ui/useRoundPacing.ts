import { useCallback, useEffect, useRef, useState } from 'react';
import type { Card } from '../engine/cards';
import type { Game } from '../engine/game';
import { DEALER_SEAT, playSteps, type PlayStep } from './dealSequence';

/**
 * Play's felt, dealt one card at a time (owner 2026-12-28: "I want each card
 * dealt out ... not skipping straight to the final cards").
 *
 * The engine resolves whole turns at once: `startRound()` deals the opening
 * and plays every bot ahead of the player, and the player's last action plays
 * the rest of the bots, the hole card and every dealer draw, and settles.
 * This walks the felt through those one deal beat apart, in the order they
 * were played (dealSequence.playSteps), for rounds In and Out alike. The
 * player's own card lands on the tap that asked for it; a split's second
 * waits one beat.
 *
 * DISPLAY ONLY: grading, the count and the shoe never wait for it. `on` is
 * false at a deal speed of 0 and eyes-free (nobody is watching, and a voice
 * answer must not wait for a picture); then everything shows at once.
 */
export interface RoundPacing {
  /** Something the engine has done is not on the felt yet. */
  pending: boolean;
  /** ...and the player's turn has not come yet: the opening, and the bots ahead. */
  opening: boolean;
  /** Bot turns (botActionLog entries) on the felt so far. */
  botTurnsShown: number;
  /** The hole card has been turned, if the round turned it. */
  holeShown: boolean;
  /** Dealer draws (cards past the first two) on the felt so far. */
  dealerDrawsShown: number;
  /** The player's cards still to land. */
  unseenPlayer: ReadonlySet<Card>;
  /** Put everything dealt so far on the felt now (Skip). */
  finish: () => void;
}

const NONE: ReadonlySet<Card> = new Set();

/** The player's cards in the order a split deals them: right-hand hand first. */
function playerCards(game: Game): Card[] {
  return [...game.hands].reverse().flatMap((h) => h.cards);
}

interface Round {
  order: Game['dealOrder'];
  /** The player's cards already accounted for: the opening's, then `drawn`. */
  known: ReadonlySet<Card>;
  drawn: readonly Card[];
  shown: number;
}

export function useRoundPacing(game: Game, dealSpeedMs: number, on: boolean, hold: boolean): RoundPacing {
  // Seeded with what is already on the felt, so a mount never replays it.
  const [stored, setRound] = useState<Round>(() => ({
    order: game.dealOrder,
    known: new Set(playerCards(game)),
    drawn: [],
    shown: playSteps(game, 0).length,
  }));

  let round = stored;
  const mine = playerCards(game);
  if (round.order !== game.dealOrder) {
    // A new round is a new dealOrder array. Its first card lands now; the
    // opening's CSS stagger runs from this same instant, a card a beat.
    round = { order: game.dealOrder, known: new Set(mine), drawn: [], shown: game.dealOrder.length > 0 ? 1 : 0 };
  } else {
    const known = round.known;
    const fresh = mine.filter((c) => !known.has(c));
    if (fresh.length > 0) {
      const caughtUp = round.shown >= playSteps(game, round.drawn.length, false).length;
      round = {
        ...round,
        known: new Set([...known, ...fresh]),
        drawn: [...round.drawn, ...fresh],
        // The card just asked for lands on the tap.
        shown: round.shown + (caughtUp ? 1 : 0),
      };
    }
  }
  const steps: PlayStep[] = playSteps(game, round.drawn.length);
  const total = steps.length;
  if (!on && round.shown < total) round = { ...round, shown: total };
  if (round !== stored) setRound(round);

  const { shown, order } = round;
  const pending = shown < total;
  const totalRef = useRef(total);
  useEffect(() => {
    totalRef.current = total;
  });

  useEffect(() => {
    if (!pending || hold) return undefined;
    const t = setTimeout(() => setRound((r) => ({ ...r, shown: r.shown + 1 })), dealSpeedMs);
    return () => clearTimeout(t);
  }, [pending, hold, shown, dealSpeedMs, order]);

  const finish = useCallback(() => setRound((r) => ({ ...r, shown: Math.max(r.shown, totalRef.current) })), []);

  if (!pending) {
    return { pending, opening: false, botTurnsShown: Infinity, holeShown: true, dealerDrawsShown: Infinity, unseenPlayer: NONE, finish };
  }
  const seen = steps.slice(0, shown);
  const later = seen.slice(game.dealOrder.length);
  return {
    pending,
    opening: game.phase !== 'settled' && round.drawn.length === 0,
    botTurnsShown: later.filter((s) => s.kind === 'act' || (s.kind === 'card' && s.seat !== DEALER_SEAT)).length,
    holeShown: later.some((s) => s.kind === 'reveal'),
    dealerDrawsShown: later.filter((s) => s.kind === 'card' && s.seat === DEALER_SEAT).length,
    unseenPlayer: new Set(round.drawn.slice(later.filter((s) => s.kind === 'mine').length)),
    finish,
  };
}
