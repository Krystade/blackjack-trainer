import type { Onboarding } from '../../store/onboarding';

/**
 * Track 1 (1C): Home's blocks, in order. Pure, so the no-data Home cannot
 * leak a streak card or a backup nudge without a test failing.
 *
 * - No practice yet: the welcome (until answered), a line on what the app
 *   does, the steps, Drive, the All stats link (the way into Stats does not
 *   move when data arrives). Streak, backup nudge, readiness and the switch
 *   nudge wait for the first answer.
 * - Owner 2026-12-28: Play a shoe is the Play tab's, and the build line sits
 *   at the foot of Settings.
 * - Owner 2026-12-29: no guided session.
 */
export type HomeBlock = 'welcome' | 'intro' | 'streak' | 'due' | 'drive' | 'ladder' | 'suggest' | 'backup' | 'readiness' | 'statsLink';

export function homeLayout(hasData: boolean, onboarding: Pick<Onboarding, 'welcome'>): HomeBlock[] {
  if (!hasData) return [...(onboarding.welcome ? [] : (['welcome'] as const)), 'intro', 'ladder', 'drive', 'statsLink'];
  return ['streak', 'due', 'drive', 'ladder', 'suggest', 'backup', 'readiness'];
}
