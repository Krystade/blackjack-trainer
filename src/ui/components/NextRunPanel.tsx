import type { ReactNode } from 'react';
import './nextRunPanel.css';

/**
 * 2026-12-21 (Jack, option C): a drill's result screen carries the few
 * settings changed between runs, so New run starts with them without a trip
 * to the setup screen. "All settings" opens the setup screen as left. Each
 * drill passes its own quick controls, the same ones its setup screen draws.
 */
export function NextRunPanel({ children, onAllSettings }: { children: ReactNode; onAllSettings: () => void }) {
  return (
    <section className="next-run" data-testid="next-run" aria-label="Next run">
      <div className="next-run-cap">Next run</div>
      {children}
      <button type="button" className="next-run-all" onClick={onAllSettings}>
        All settings ›
      </button>
    </section>
  );
}
