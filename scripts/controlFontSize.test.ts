import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * NO FORM CONTROL UNDER 16PX.
 *
 * iOS zooms the whole page when a text field, textarea or select whose
 * computed font-size is under 16px takes focus, and it does not zoom back out
 * on its own. The Settings dropdowns were 13.6px (--fs-sm) and did exactly
 * that on Jack's phone.
 *
 * Every class that src puts on an <input> (bar checkbox / radio / range /
 * file / hidden), <select> or <textarea>, plus those bare tags, is looked up
 * in every stylesheet under src; any rule naming one of them that sets a
 * font-size (or a `font` shorthand size) under 16px fails here. Rules that
 * set no size, or `inherit`, are left to e2e/control-font-size.spec.ts, which
 * measures computed sizes on the running screens.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'src');

function walk(dir: string, ext: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, ext, out);
    else if (e.name.endsWith(ext) && !e.name.includes('.test.')) out.push(p);
  }
  return out;
}

const SKIP_TYPES = new Set(['checkbox', 'radio', 'range', 'file', 'hidden', 'color']);

/** Classes src renders on text-entry controls and selects. */
export function controlClasses(): Set<string> {
  const out = new Set<string>();
  for (const f of walk(SRC, '.tsx')) {
    const s = readFileSync(f, 'utf8');
    for (const m of s.matchAll(/<(input|select|textarea)\b([\s\S]*?)\/?>/g)) {
      const attrs = m[2]!;
      const type = /\btype="(\w+)"/.exec(attrs)?.[1];
      if (type && SKIP_TYPES.has(type)) continue;
      const cls = /className="([^"]+)"/.exec(attrs)?.[1];
      if (cls) for (const c of cls.split(/\s+/)) if (c) out.add(c);
    }
  }
  return out;
}

const TOKENS: Record<string, number> = {};
for (const m of readFileSync(join(SRC, 'ui/primitives.css'), 'utf8').matchAll(/(--fs-[\w-]+):\s*([\d.]+)rem/g)) {
  TOKENS[m[1]!] = Number(m[2]) * 16;
}

/** px for a font-size value, or null when it can't be known statically (inherit, %, em). */
export function px(value: string): number | null {
  const v = value.replace(/!important/, '').trim();
  const tok = /^var\((--fs-[\w-]+)/.exec(v);
  if (tok) return TOKENS[tok[1]!] ?? null;
  const n = /^([\d.]+)(px|rem)$/.exec(v);
  if (n) return n[2] === 'px' ? Number(n[1]) : Number(n[1]) * 16;
  return null;
}

/** Every rule (selector, size) in a stylesheet that sets a font size. */
export function sizedRules(css: string): { selector: string; size: string }[] {
  const out: { selector: string; size: string }[] = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1]!.trim();
    const body = m[2]!;
    const fs = /(?:^|;|\s)font-size:\s*([^;]+)/.exec(body)?.[1];
    if (fs) out.push({ selector, size: fs.trim() });
    const font = /(?:^|;|\s)font:\s*([^;]+)/.exec(body)?.[1];
    const fsz = font && /(var\(--fs-[\w-]+\)|[\d.]+(?:px|rem))/.exec(font)?.[1];
    if (fsz) out.push({ selector, size: fsz });
  }
  return out;
}

function namesControl(selector: string, classes: Set<string>): boolean {
  return selector.split(',').some((part) => {
    // The subject of each selector: the last compound, minus pseudo-elements.
    const last = part.trim().split(/\s+|>|\+|~/).filter(Boolean).pop() ?? '';
    if (/::/.test(last)) return false;
    if (/^(input|select|textarea)\b/.test(last) && !/type=['"]?(checkbox|radio|range|file)/.test(last)) return true;
    return [...last.matchAll(/\.([\w-]+)/g)].some((c) => classes.has(c[1]!));
  });
}

describe('form controls are at least 16px (iOS focus zoom)', () => {
  const classes = controlClasses();

  it('finds the controls it is guarding', () => {
    // A broken extractor would find nothing and pass everything.
    expect(classes.has('settings-select')).toBe(true);
    expect(classes.has('cas-input')).toBe(true);
  });

  it('flags a small size on a control class (the check can fail)', () => {
    const bad = sizedRules('.settings-select { font-size: var(--fs-sm); }');
    expect(bad.filter((r) => namesControl(r.selector, classes) && (px(r.size) ?? 16) < 16)).toHaveLength(1);
  });

  it('no stylesheet gives a control a font-size under 16px', () => {
    const offenders: string[] = [];
    for (const f of walk(SRC, '.css')) {
      for (const r of sizedRules(readFileSync(f, 'utf8'))) {
        if (!namesControl(r.selector, classes)) continue;
        const v = px(r.size);
        if (v !== null && v < 16) offenders.push(`${relative(ROOT, f)}: ${r.selector} { font-size: ${r.size} } = ${v}px`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
