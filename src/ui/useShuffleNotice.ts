import { useEffect, useState } from 'react';

/** How long the felt says "Shuffling…" once the shuffled shoe is dealt. */
export const SHUFFLE_NOTICE_MS = 1500;

/**
 * Whether the felt says "Shuffling…" now. The engine's `shuffledLastRound`
 * describes the whole round (it is true until the next deal), so drawing the
 * message straight from it left "Shuffling…" up through the first hand of the
 * new shoe. It is a passing event: shown as that round is dealt, then gone.
 *
 * Decided in render, so the message arrives with the deal; the round standing
 * at mount (a table taken back from Settings or disk) was announced before.
 */
export function useShuffleNotice(roundNo: number, shuffled: boolean): boolean {
  const [doneRound, setDoneRound] = useState(roundNo);
  const showing = shuffled && roundNo !== doneRound;
  useEffect(() => {
    if (!showing) return;
    const timer = setTimeout(() => setDoneRound(roundNo), SHUFFLE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [showing, roundNo]);
  return showing;
}
