import type { RungResult } from './nextStep';

/**
 * Owner 2026-11-30 (note 5): "Ready for the casino". One verdict from the
 * seven-rung ladder: ready only when every rung is passed by its own rule (a
 * rung skipped at the welcome is not passed) and none is rusty (a re-test is
 * due, or one was missed). No composite score -- each skill stays separate.
 */
export interface CasinoVerdict {
  ready: boolean;
  title: string;
  detail: string;
}

export function casinoVerdict(rungs: readonly Pick<RungResult, 'label' | 'passed' | 'rust'>[]): CasinoVerdict {
  const total = rungs.length;
  const passed = rungs.filter((r) => r.passed && r.rust !== 'needsWork');
  const rusty = rungs.filter((r) => r.rust === 'rusty' || r.rust === 'needsWork');
  const open = rungs.filter((r) => !r.passed && r.rust !== 'needsWork');
  if (open.length === 0 && rusty.length === 0) {
    return { ready: true, title: 'Casino-ready', detail: `All ${total} steps passed and fresh.` };
  }
  const parts: string[] = [];
  if (open.length > 0) parts.push(`${open.length === 1 ? open[0]!.label : `${open.length} steps`} to pass`);
  if (rusty.length > 0) parts.push(`${rusty.length === 1 ? rusty[0]!.label : `${rusty.length} steps`} rusty`);
  return { ready: false, title: `Not casino-ready: ${passed.length - rusty.filter((r) => r.rust === 'rusty').length} of ${total}`, detail: `${parts.join(', ')}.` };
}
