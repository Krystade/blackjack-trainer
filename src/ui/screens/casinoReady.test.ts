import { describe, it, expect } from 'vitest';
import { casinoVerdict } from './casinoReady';

const r = (label: string, passed: boolean, rust?: 'rusty' | 'needsWork') => ({ label, passed, ...(rust ? { rust } : {}) });

describe('casinoVerdict', () => {
  it('ready only when every step is passed and fresh', () => {
    expect(casinoVerdict([r('A', true), r('B', true)])).toEqual({ ready: true, title: 'Casino-ready', detail: 'All 2 steps passed and fresh.' });
  });
  it('a rusty step blocks the verdict', () => {
    const v = casinoVerdict([r('Basic strategy', true, 'rusty'), r('Count', true)]);
    expect(v.ready).toBe(false);
    expect(v.title).toBe('Not casino-ready: 1 of 2');
    expect(v.detail).toBe('Basic strategy rusty.');
  });
  it('names open and missed steps', () => {
    const v = casinoVerdict([r('A', true), r('B', false, 'needsWork'), r('C', false), r('D', false)]);
    expect(v.title).toBe('Not casino-ready: 1 of 4');
    expect(v.detail).toBe('2 steps to pass, B rusty.');
  });
});
