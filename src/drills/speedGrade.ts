import type { GradedEvent } from '../engine/grade';
import { persistGrade, writeSrCards, type SrAnswerUndo } from './gradeAnswer';
import { flashSrKey } from './flashSrKey';
import { quizSrKey } from './quizSrKey';
import type { RuleSet } from '../engine/ruleset';
import type { CellTally } from '../store/cellStats';
import { reviewCard, SCREEN_CHANNEL, type AnswerChannel } from './spacedRepetition';
import { buildSpeedEvent, type SpeedQuestion } from './speedDrill';

/**
 * D-R9 (Jack, 2026-10-17): a Speed answer reaches Stats and the review
 * schedule ONLY when it is wrong. A miss is a real miss and must feed Review;
 * a right "Double? No" says nothing about the full chart answer, so correct
 * answers stay out (the Wave A F20 reasoning still holds for them). Wheel and
 * tapped alike.
 *
 * The miss is written without its time: a yes/no tap is not a chart decision's
 * latency, and letting it in would drag the medians F20 protected.
 *
 * Returns the event written, or null when nothing was.
 */
export function gradeSpeedAnswer(
  q: SpeedQuestion,
  saidYes: boolean,
  elapsedMs: number,
  now: number,
  rules: RuleSet,
  channel: AnswerChannel = SCREEN_CHANNEL,
): { event: GradedEvent; srUndo: SrAnswerUndo; cellBefore: CellTally | null } | null {
  const built = buildSpeedEvent(q, saidYes, elapsedMs, now);
  if (built.correct) return null;
  const { elapsedMs: _untimed, ...event } = built;
  void _untimed;
  // Spec §5: a miss lands on the card for these rules' play (or index).
  const which = event.deviationId ? 'quiz' : 'flash';
  const key = event.deviationId ? quizSrKey(event.deviationId, rules) : flashSrKey(q.cellId, rules);
  const { prev } = writeSrCards(which, [key], (_k, p) => reviewCard(p, false, now, { channel }));
  const srUndo: SrAnswerUndo = { deck: which, key, prev: prev[key] };
  const cellBefore = persistGrade(event, null);
  return { event, srUndo, cellBefore };
}
