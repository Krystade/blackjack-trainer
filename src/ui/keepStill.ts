import { useLayoutEffect, useRef } from 'react';

/**
 * 2026-12-28 (owner): opening a chart note closes the last one, and when that
 * was above, the cell just tapped jumped up by its height. Call `hold(el)` as
 * the tap changes `state`; the page is scrolled so `el` stays under the finger.
 */
export function useKeepStill(state: unknown): (el: HTMLElement) => void {
  const held = useRef<{ el: HTMLElement; top: number } | null>(null);
  useLayoutEffect(() => {
    const h = held.current;
    held.current = null;
    if (!h || !h.el.isConnected) return;
    const by = h.el.getBoundingClientRect().top - h.top;
    if (Math.abs(by) >= 1) window.scrollBy({ top: by, behavior: 'instant' as ScrollBehavior });
  }, [state]);
  return (el) => {
    held.current = { el, top: el.getBoundingClientRect().top };
  };
}
