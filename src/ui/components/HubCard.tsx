import type { ReactNode } from 'react';

/**
 * Owner 2026-12-11 (settings hub): one grouped card of settings rows, iOS
 * style, with an optional small heading above it. `item`: the card is one
 * setting as a whole (a picker, the bet ramp), so a search for its title
 * shows all of it.
 */
export function HubCard({ title, item = false, children }: { title?: string; item?: boolean; children: ReactNode }) {
  return (
    <section className="hub-card" data-hub-item={item ? title : undefined}>
      {title && (
        <h3 className="hub-card-title" data-hub-label>
          {title}
        </h3>
      )}
      <div className="hub-card-body">{children}</div>
    </section>
  );
}
