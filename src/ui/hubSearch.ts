/**
 * Owner 2026-12-11 (settings hub): search over the REAL controls. The hub
 * renders every group's controls, then this hides whatever does not match.
 *
 * A setting is a control row (`.settings-row`, `.settings-toggle-row`, a
 * drill-style `.count-toggle`), a whole block that is one setting
 * (`[data-hub-item]`: a picker, the bet ramp), or a fold (`<details>`, by its
 * summary). Its label is the row's `.settings-label`, the block's
 * `[data-hub-label]` / `data-hub-item`, or the summary. A match shows that
 * setting whole; everything else is hidden by attribute (`data-hub-hide`),
 * never removed, so React's tree is untouched and the controls stay live.
 */

const SETTING = [
  '.settings-row:not(.settings-note-row)',
  '.settings-toggle-row',
  '.count-toggle',
  '[data-hub-item]',
  'details',
].join(', ');

/** The query as compared: lower case, runs of space as one. */
export function normaliseQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Where `query` (normalised) occurs in `text`, case-insensitively. */
export function matchOffsets(text: string, query: string): number[] {
  const q = normaliseQuery(query);
  if (q === '') return [];
  const hay = text.toLowerCase();
  const out: number[] = [];
  for (let at = hay.indexOf(q); at >= 0; at = hay.indexOf(q, at + q.length)) out.push(at);
  return out;
}

function labelElement(el: Element): Element {
  if (el instanceof HTMLDetailsElement) return el.querySelector(':scope > summary') ?? el;
  if (el.hasAttribute('data-hub-item')) return el.querySelector('[data-hub-label]') ?? el;
  return el.querySelector('.settings-label') ?? el;
}

function labelText(el: Element): string {
  const item = el.getAttribute('data-hub-item');
  if (item) return item;
  return (labelElement(el).textContent ?? '').replace(/\s+/g, ' ').trim();
}

function clear(root: Element): void {
  for (const attr of ['data-hub-hide', 'data-hub-where', 'data-hub-hit', 'data-hub-word-hit']) {
    for (const el of root.querySelectorAll(`[${attr}]`)) el.removeAttribute(attr);
  }
}

export interface HubSearchResult {
  count: number;
  /** The text ranges to mark, for the CSS Custom Highlight API. */
  ranges: Range[];
}

/**
 * Filter `root` (the search view: one `[data-hub-where]`-labelled wrapper per
 * group) to the settings whose label contains `query`. Re-runnable: each run
 * starts from a clean tree.
 */
export function filterHub(root: Element, query: string): HubSearchResult {
  clear(root);
  const q = normaliseQuery(query);
  if (q === '') return { count: 0, ranges: [] };

  const matched = [...root.querySelectorAll(SETTING)].filter((el) => labelText(el).toLowerCase().includes(q));
  // A setting inside a matched block shows as part of it, and counts once.
  const hits = matched.filter((el) => !matched.some((other) => other !== el && other.contains(el)));
  const hitSet = new Set<Element>(hits);

  const walk = (parent: Element) => {
    for (const child of parent.children) {
      if (hitSet.has(child)) continue;
      if (hits.some((h) => child.contains(h))) {
        // A closed fold holding a match opens, or the match stays hidden in it.
        if (child instanceof HTMLDetailsElement) child.open = true;
        walk(child);
      } else {
        child.setAttribute('data-hub-hide', '');
      }
    }
  };
  walk(root);

  const ranges: Range[] = [];
  for (const hit of hits) {
    hit.setAttribute('data-hub-hit', '');
    if (hit instanceof HTMLDetailsElement) hit.open = true;
    const label = labelElement(hit);
    const where = hit.closest('[data-hub-where-group]')?.getAttribute('data-hub-where-group');
    if (where) label.setAttribute('data-hub-where', where);
    const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? '';
      for (const at of matchOffsets(text, q)) {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + q.length);
        ranges.push(range);
        // WebKit paints no highlight inside a <button> (a glossary word): colour the whole word instead.
        node.parentElement?.closest('button')?.setAttribute('data-hub-word-hit', '');
      }
    }
  }
  return { count: hits.length, ranges };
}
