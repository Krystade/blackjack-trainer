/**
 * Spec 2026-12-12 §5, for the index cards (the Deviation quiz, the Index test,
 * and an index met on a With-count flashcard or in Speed): an index card's SR
 * key is `<DeviationId>#<index>`, its published index under the rules -- or,
 * for an entry the rules carry but never deviate on (11 v A under H17), its
 * play. Profiles with the same index share a card; where it differs (S17 vs
 * H17: 11 v A, 16 v 9, 10 v A, 12 v 6, 15 v A surrender; single-deck
 * insurance) each index has its own schedule.
 *
 * Mirrors flashSrKey.ts: the stored quiz deck holds these keys, and every
 * reader looks an index up by its id through `quizSrView`.
 */
import { indexSetFor, type DeviationId } from '../engine/deviations';
import type { RuleSet } from '../engine/ruleset';
import { publishedIndex } from './indexDisplay';
import { migratePlainSrKeys, srKeyView } from './flashSrKey';
import type { SrDeck } from './spacedRepetition';

const keysByRules = new Map<string, Map<string, string>>();

// Only the deck count (insurance) and soft 17 change an index; the surrender
// and extras switches decide which indexes are asked, so both count as on.
function keysFor(rules: Pick<RuleSet, 'decks' | 's17'>): Map<string, string> {
  const cacheKey = `${rules.decks}|${rules.s17}`;
  let keys = keysByRules.get(cacheKey);
  if (!keys) {
    const set = indexSetFor({ decks: rules.decks, s17: rules.s17, surrenderIndices: true, bjaExtras: true });
    keys = new Map(set.map((d) => [d.id, `${d.id}#${d.active ? publishedIndex(d) : d.action}`]));
    keysByRules.set(cacheKey, keys);
  }
  return keys;
}

/** The SR key of index `id` under `rules`. */
export function quizSrKey(id: DeviationId, rules: Pick<RuleSet, 'decks' | 's17'>): string {
  const key = keysFor(rules).get(id);
  if (key === undefined) throw new Error(`quizSrKey: ${id} is not an index under these rules`);
  return key;
}

/** The stored quiz deck as `rules` index it, keyed by DeviationId (what every reader uses). */
export function quizSrView(stored: SrDeck, rules: Pick<RuleSet, 'decks' | 's17'>): SrDeck {
  return srKeyView(stored, keysFor(rules));
}

/**
 * Spec §5 migration: each plain `<DeviationId>` key moves to its key under
 * `rules` (the active profile's); the card seen more recently wins. Idempotent;
 * an id these rules have no index for stays as it is.
 */
export function migrateQuizSrKeys(stored: SrDeck, rules: Pick<RuleSet, 'decks' | 's17'>): SrDeck {
  return migratePlainSrKeys(stored, keysFor(rules));
}
