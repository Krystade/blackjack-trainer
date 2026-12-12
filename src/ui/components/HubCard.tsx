import type { ReactNode } from 'react';
import { Term, type TermId } from '../glossary';

/**
 * Owner 2026-12-11 (settings hub): one grouped card of settings rows, iOS
 * style, with an optional small heading above it. `item`: the card is one
 * setting as a whole (a picker, the bet ramp), so a search for its title
 * shows all of it. Owner 2026-12-12: `titleTerm` puts a circled "i" on the
 * heading that explains the whole card.
 */
export function HubCard({
  title,
  titleTerm,
  item = false,
  children,
}: {
  title?: string;
  titleTerm?: TermId;
  item?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="hub-card" data-hub-item={item ? title : undefined}>
      {title && (
        <h3 className="hub-card-title" data-hub-label>
          {titleTerm ? <Term id={titleTerm}>{title}</Term> : title}
        </h3>
      )}
      <div className="hub-card-body">{children}</div>
    </section>
  );
}
