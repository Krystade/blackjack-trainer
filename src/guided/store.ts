import { getStorage } from '../store/persist';
import { quarantineRaw } from '../store/quarantine';

/**
 * Guided sessions are gone (owner 2026-12-29). What is left is the count of
 * finished ones: an achievement already earned with them stays earned, and
 * the stored record still goes into backups (store/persist.ts). Read only.
 */
export const GUIDED_KEY = 'bjtrainer.guided.v1';

/** Completed guided sessions, for the achievements. */
export function guidedCompletedCount(): number {
  const store = getStorage();
  const raw = store.getItem(GUIDED_KEY);
  if (!raw) return 0;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    quarantineRaw(store, GUIDED_KEY, raw, 'unparseable');
    return 0;
  }
  const saved = (parsed && typeof parsed === 'object' ? parsed : {}) as { version?: unknown; completed?: unknown };
  if (saved.version !== 1) {
    quarantineRaw(store, GUIDED_KEY, raw, 'unknown-version');
    return 0;
  }
  const n = saved.completed;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}
