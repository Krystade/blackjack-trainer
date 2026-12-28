import type { CSSProperties } from 'react';
import type { Card, Rank, Suit } from '../../engine/cards';
import './cardSize.css';

interface PlayingCardProps {
  card?: Card;
  faceDown?: boolean;
  /** Cycle-2 Task 6: bot seat rows render smaller cards than the player's own
   * hands. Defaults to 'normal' so every existing (v1 + cycle-2 player-hand)
   * call site is unaffected. */
  size?: 'normal' | 'compact';
  /** Position of THIS card within the round's `game.dealOrder` (Table
   * Realism, Request B) -- undefined for any card dealt outside the opening
   * two-pass deal (a hit, a double, a split, a dealer settlement draw), which
   * always plays its entrance the instant it mounts, with no extra delay.
   * Feeds the `--deal-i` custom property, consumed by app.css's
   * `card-deal-in` keyframe via
   * `animation-delay: calc(var(--deal-i, 0) * var(--deal-speed, 0ms))`. */
  dealIndex?: number;
  /** Play's felt: this card's id (ui/useCardFlights.ts), which flies it in from the shoe. */
  cid?: number;
  /** The hole card: turned, it flips where it lies instead of flying in again. */
  flipped?: boolean;
}

export const SUIT_GLYPH: Record<Suit, string> = {
  s: '♠',
  h: '♥',
  d: '♦',
  c: '♣',
};

const SUIT_NAME: Record<Suit, string> = {
  s: 'spades',
  h: 'hearts',
  d: 'diamonds',
  c: 'clubs',
};

/** Spoken-style rank names for the accessible label: "A of spades" reads as
 * a letter, "Ace of spades" reads as a card. */
const RANK_NAME: Partial<Record<Rank, string>> = {
  A: 'Ace',
  J: 'Jack',
  Q: 'Queen',
  K: 'King',
};

function isRed(suit: Suit): boolean {
  return suit === 'h' || suit === 'd';
}

/** Short text label for a card, e.g. "10♣" — used by bot action narration
 * (Cycle-2 Task 6), which needs the same rank+suit glyph text the card face
 * renders, outside of any DOM node. */
export function formatCard(card: Card): string {
  return `${card.rank}${SUIT_GLYPH[card.suit]}`;
}

export function PlayingCard({ card, faceDown, size = 'normal', dealIndex, cid, flipped }: PlayingCardProps) {
  const sizeClass = size === 'compact' ? ' card-compact' : '';
  // `undefined` (no --deal-i set at all) falls back to app.css's own
  // `var(--deal-i, 0)` default -- identical to explicitly passing 0 -- so
  // this cast is only ever reached with a real index to set.
  const style = dealIndex === undefined ? undefined : ({ ['--deal-i']: dealIndex } as CSSProperties);

  if (!card || faceDown) {
    return <div className={`card card-back${sizeClass}`} aria-label="Face-down card" style={style} data-cid={cid} />;
  }

  const red = isRed(card.suit);
  return (
    <div
      className={`card ${red ? 'card-red' : 'card-black'}${sizeClass}${flipped ? ' card-flipped' : ''}`}
      data-cid={cid}
      data-card={`${card.rank}${card.suit}`}
      aria-label={`${RANK_NAME[card.rank] ?? card.rank} of ${SUIT_NAME[card.suit]}`}
      style={style}
    >
      <span className="card-rank">{card.rank}</span>
      <span className="card-suit">{SUIT_GLYPH[card.suit]}</span>
    </div>
  );
}
