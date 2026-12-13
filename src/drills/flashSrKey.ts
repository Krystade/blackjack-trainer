/**
 * Spec 2026-12-12 §5: a flashcard's spaced-repetition key is
 * `<cellId>#<actionCode>`, the cell's correct play under the rules. Profiles
 * that play a cell the same way share its card; where the play differs (H17 vs
 * S17, DAS, surrender) each play has its own schedule.
 *
 * The stored flashcard deck holds these keys. Every reader that looks a cell
 * up by its id reads `flashSrView`, which goes through `flashSrKey`, so draw,
 * due counts, badges, Stats and the srWeight drills all see the same card.
 */
import { basicPlay } from '../engine/strategy';
import { getChart } from '../engine/charts';
import type { RuleSet } from '../engine/ruleset';
import type { Action } from '../engine/deviations';
import { FULL_CTX } from './fallbackHand';
import { generateAllCells, type Cell } from './flashcards';
import type { SrDeck } from './spacedRepetition';

const ACTION_CODE: Record<Action, string> = { hit: 'H', stand: 'S', double: 'D', split: 'P', surrender: 'R' };

let cells: ReadonlyMap<string, Cell> | null = null;
// getChart returns one frozen object per chart, so the chart is the cache key.
const keysByChart = new WeakMap<object, Map<string, string>>();

function keysFor(rules: RuleSet): Map<string, string> {
  const chart = getChart(rules);
  let keys = keysByChart.get(chart);
  if (!keys) {
    cells ??= new Map(generateAllCells().map((c) => [c.id, c]));
    keys = new Map();
    for (const cell of cells.values()) {
      keys.set(cell.id, `${cell.id}#${ACTION_CODE[basicPlay(cell.cards, cell.up, FULL_CTX, rules).action]}`);
    }
    keysByChart.set(chart, keys);
  }
  return keys;
}

/** The SR key of a flashcard cell under `rules`: its id plus its two-card chart play. */
export function flashSrKey(cellId: string, rules: RuleSet): string {
  const key = keysFor(rules).get(cellId);
  if (key === undefined) throw new Error(`flashSrKey: unknown cell ${cellId}`);
  return key;
}

/** The cell id a stored key belongs to (the key itself for an unsuffixed one). */
export function flashSrCellId(key: string): string {
  const hash = key.indexOf('#');
  return hash < 0 ? key : key.slice(0, hash);
}

/** The stored deck as the cards `rules` play, keyed by cell id (what every reader uses). */
export function flashSrView(stored: SrDeck, rules: RuleSet): SrDeck {
  return srKeyView(stored, keysFor(rules));
}

/**
 * Spec §5 migration: each plain `<cellId>` key moves to `<cellId>#<play under
 * rules>` (the active profile's). When both exist the card seen more recently
 * wins. Idempotent; a key that is not a known cell is left as it is.
 */
export function migrateFlashSrKeys(stored: SrDeck, rules: RuleSet): SrDeck {
  return migratePlainSrKeys(stored, keysFor(rules));
}

/* Shared with the index cards' keys (quizSrKey.ts): `keys` maps a plain id to its stored key. */

/** The stored deck through `keys`, keyed by plain id. */
export function srKeyView(stored: SrDeck, keys: ReadonlyMap<string, string>): SrDeck {
  const view: SrDeck = {};
  for (const [id, key] of keys) {
    const card = stored[key];
    if (card !== undefined) view[id] = card;
  }
  return view;
}

/** True when a stored deck still holds a pre-§5 plain key (no `#`). */
export function hasPlainSrKeys(stored: SrDeck): boolean {
  return Object.keys(stored).some((k) => !k.includes('#'));
}

/** Each plain key `keys` knows moves to its stored key; the card seen more recently wins. Idempotent. */
export function migratePlainSrKeys(stored: SrDeck, keys: ReadonlyMap<string, string>): SrDeck {
  if (!hasPlainSrKeys(stored)) return stored;
  const out: SrDeck = { ...stored };
  for (const [plain, card] of Object.entries(stored)) {
    const key = keys.get(plain);
    if (key === undefined || typeof card !== 'object' || card === null) continue;
    delete out[plain];
    const existing = out[key];
    if (existing === undefined || !(existing.lastSeenAt >= card.lastSeenAt)) out[key] = card;
  }
  return out;
}
