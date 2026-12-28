/**
 * The soak's own blackjack: written from the rules of the game, importing
 * nothing from the engine, so it cannot agree with one of the app's mistakes.
 */
export interface C { rank: string; suit: string }
export interface OracleRules { decks: number; s17: boolean; das: boolean; ls: boolean; rsa: boolean; bj65: boolean }
export type Play = 'hit' | 'stand' | 'double' | 'split' | 'surrender';

/** 0 = ace, 1..8 = 2..9, 9 = any ten. */
export function slot(rank: string): number {
  if (rank === 'A') return 0;
  if ('JQK'.includes(rank) || rank === '10') return 9;
  return Number(rank) - 1;
}
export function tag(rank: string): number {
  const s = slot(rank);
  return s === 0 || s === 9 ? -1 : s <= 5 ? 1 : 0;
}
export function total(cards: readonly C[]): { t: number; soft: boolean } {
  let t = 0;
  let aces = 0;
  for (const c of cards) {
    t += slot(c.rank) + 1;
    if (c.rank === 'A') aces++;
  }
  return aces > 0 && t + 10 <= 21 ? { t: t + 10, soft: true } : { t, soft: false };
}
export const natural = (cards: readonly C[]): boolean => cards.length === 2 && total(cards).t === 21;

/** Exact quotient, then the convention, by hand. */
export function oracleTc(rc: number, decks: number, how: string): number {
  const q = rc / Math.max(0.5, decks);
  const down = Math.floor(q);
  const out = how === 'floor' ? down : how === 'round' ? Math.floor(q + 0.5) : q < 0 ? -Math.floor(-q) : down;
  return out === 0 ? 0 : out;
}

/** What a hand is owed, per unit bet. */
export function payout(h: { cards: C[]; doubled: boolean; surrendered: boolean; fromSplit: boolean }, dealer: readonly C[], r: OracleRules): number {
  const stake = h.doubled ? 2 : 1;
  const d = total(dealer).t;
  const p = total(h.cards).t;
  const nat = natural(h.cards) && !h.fromSplit;
  if (natural(dealer)) return nat ? 0 : -stake;
  if (h.surrendered) return -0.5;
  if (nat) return r.bj65 ? 1.2 : 1.5;
  if (p > 21) return -stake;
  if (d > 21 || p > d) return stake;
  return p === d ? 0 : -stake;
}

/* ---- expected values, for judging a play ---- */

/** Card chances after removing the seen cards, leaned to a Hi-Lo true count. */
function chances(r: OracleRules, seen: readonly number[], tc: number): number[] {
  const n = Array.from({ length: 10 }, (_, i) => (i === 9 ? 16 : 4) * r.decks);
  for (const s of seen) n[s]! -= 1;
  let sum = n.reduce((a, b) => a + b, 0);
  // TC t: per 52 cards left, t more high cards than low ones.
  const lean = (tc * sum) / 52 / 2;
  const lows = n.slice(1, 6).reduce((a, b) => a + b, 0);
  const highs = n[0]! + n[9]!;
  for (let i = 1; i <= 5; i++) n[i]! *= (lows - lean) / lows;
  n[0]! *= (highs + lean) / highs;
  n[9]! *= (highs + lean) / highs;
  sum = n.reduce((a, b) => a + b, 0);
  return n.map((x) => x / sum);
}

/** Dealer finals 17..21 and bust, knowing there is no dealer natural. */
function dealerFinals(p: number[], up: number, s17: boolean): number[] {
  const out = [0, 0, 0, 0, 0, 0];
  const go = (hard: number, ace: boolean, w: number, first: boolean): void => {
    const soft = ace && hard + 10 <= 21;
    const t = soft ? hard + 10 : hard;
    if (!first) {
      if (t > 21) { out[5]! += w; return; }
      if (t > 17 || (t === 17 && (!soft || s17))) { out[t - 17]! += w; return; }
    }
    let norm = 1;
    if (first && up === 0) norm = 1 - p[9]!;
    if (first && up === 9) norm = 1 - p[0]!;
    for (let c = 0; c < 10; c++) {
      if (first && ((up === 0 && c === 9) || (up === 9 && c === 0))) continue;
      go(hard + c + 1, ace || c === 0, (w * p[c]!) / norm, false);
    }
  };
  go(up + 1, up === 0, 1, true);
  return out;
}

export function playEvs(
  hand: readonly number[], up: number, r: OracleRules, tc: number,
  ctx: { canDouble: boolean; canSplit: boolean; canSurrender: boolean },
): Partial<Record<Play, number>> {
  const p = chances(r, [...hand, up], tc);
  const d = dealerFinals(p, up, r.s17);
  const standT = (t: number): number => {
    if (t > 21) return -1;
    let ev = d[5]!;
    for (let k = 17; k <= 21; k++) ev += d[k - 17]! * Math.sign(t - k);
    return ev;
  };
  const val = (h: number, a: boolean): number => (a && h + 10 <= 21 ? h + 10 : h);
  const memo = new Map<string, number>();
  const best = (h: number, a: boolean): number => {
    if (h > 21) return -1;
    const k = `${h}${a}`;
    const m = memo.get(k);
    if (m !== undefined) return m;
    const v = Math.max(standT(val(h, a)), hit(h, a));
    memo.set(k, v);
    return v;
  };
  const hit = (h: number, a: boolean): number => p.reduce((ev, w, c) => ev + w * best(h + c + 1, a || c === 0), 0);
  const dbl = (h: number, a: boolean): number => 2 * p.reduce((ev, w, c) => ev + w * standT(val(h + c + 1, a || c === 0)), 0);
  const h = hand.reduce((s, c) => s + c + 1, 0);
  const a = hand.includes(0);
  const out: Partial<Record<Play, number>> = { stand: standT(val(h, a)), hit: hit(h, a) };
  if (ctx.canDouble) out.double = dbl(h, a);
  if (ctx.canSurrender) out.surrender = -0.5;
  if (ctx.canSplit) {
    const x = hand[0]!;
    // ev: one split hand; pairing: what drawing another x is worth when it is just played.
    let ev = 0;
    let pairing = 0;
    for (let c = 0; c < 10; c++) {
      const hh = x + c + 2;
      const aa = x === 0 || c === 0;
      let v = x === 0 ? standT(val(hh, aa)) : best(hh, aa);
      if (x !== 0 && r.das) v = Math.max(v, dbl(hh, aa));
      if (c === x) pairing = v;
      ev += p[c]! * v;
    }
    // Another x is split again only when two fresh hands beat playing the pair.
    if (x !== 0 || r.rsa) ev += p[x]! * Math.max(0, 2 * ev - pairing);
    out.split = 2 * ev;
  }
  return out;
}
