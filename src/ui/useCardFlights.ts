import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { Card } from '../engine/cards';

/**
 * Where Play's cards fly in from. A card new to the felt comes from the shoe
 * (top right, the dealer's left); one that only changed hands -- a split --
 * slides over from where it lay; and cards already down glide along when
 * their row re-centres to take another. The flight itself is app.css's
 * `card-fly`; this only measures, before paint, and hands it `--from-x/y`.
 */
const ids = new WeakMap<Card, number>();
let nextId = 0;

/** A stable id per dealt card: its React key, so a new card is a new element
 * (a reused one keeps its finished animation and just appears). */
export function cardId(card: Card): number {
  let id = ids.get(card);
  if (id === undefined) {
    id = nextId++;
    ids.set(card, id);
  }
  return id;
}

interface Place {
  x: number;
  y: number;
  el: HTMLElement;
}

/** Layout position, blind to transforms: a card mid-flight is where it will land. */
export function restingAt(el: HTMLElement): Place {
  let x = 0;
  let y = 0;
  for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) {
    x += e.offsetLeft;
    y += e.offsetTop;
  }
  return { x, y, el };
}

const GLIDE_MS = 180;

export function useCardFlights(screenRef: RefObject<HTMLElement | null>, roundNo: number): void {
  const placed = useRef({ roundNo, at: new Map<string, Place>() });
  useLayoutEffect(() => {
    const screen = screenRef.current;
    if (!screen) return;
    const was = placed.current.roundNo === roundNo ? placed.current.at : new Map<string, Place>();
    const at = new Map<string, Place>();
    const dealer = screen.querySelector<HTMLElement>('.dealer-area');
    const corner = restingAt(screen);
    // Inside the screen's right edge by a card and its tilt, so a flight never widens the page.
    const shoeRight = corner.x + screen.offsetWidth - 16;
    const shoeY = (dealer ? restingAt(dealer).y : corner.y) - 8;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    for (const el of screen.querySelectorAll<HTMLElement>('[data-cid]')) {
      const id = el.dataset.cid!;
      const now = restingAt(el);
      at.set(id, now);
      const prev = was.get(id);
      if (prev?.el === el) {
        const dx = prev.x - now.x;
        if (!still && Math.abs(dx) > 1 && Math.abs(prev.y - now.y) <= 1 && typeof el.animate === 'function') {
          el.animate([{ translate: `${dx}px 0` }, { translate: '0 0' }], { duration: GLIDE_MS, easing: 'ease-out' });
        }
        continue;
      }
      const from = prev ?? { x: shoeRight - el.offsetWidth, y: shoeY };
      el.style.setProperty('--from-x', `${from.x - now.x}px`);
      el.style.setProperty('--from-y', `${from.y - now.y}px`);
      if (prev) el.dataset.slid = '';
    }
    placed.current = { roundNo, at };
  });
}
