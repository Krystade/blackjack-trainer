import type { Deviation, DeviationId } from '../engine/deviations';
import { publishedIndex } from './indexDisplay';

/** The indices grouped by their published number, for the Charts screen's By count list. */

export interface IndexGroup {
  /** The published index: the count the play changes at. */
  value: number;
  ids: DeviationId[];
}

/** Every group, highest count first (+5 ... 0 ... -3). Within a group, set order. */
export function groupByIndex(devs: readonly Deviation[]): IndexGroup[] {
  const byValue = new Map<number, DeviationId[]>();
  for (const d of devs) {
    const v = publishedIndex(d);
    byValue.set(v, [...(byValue.get(v) ?? []), d.id]);
  }
  return [...byValue.entries()].sort((a, b) => b[0] - a[0]).map(([value, ids]) => ({ value, ids }));
}
