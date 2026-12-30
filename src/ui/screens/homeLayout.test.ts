import { describe, expect, it } from 'vitest';
import { homeLayout } from './homeLayout';

describe('homeLayout (1C)', () => {
  it('no practice, unanswered: the welcome first, no streak, backup, readiness or switch nudge', () => {
    expect(homeLayout(false, {})).toEqual(['welcome', 'intro', 'ladder', 'drive', 'statsLink']);
  });

  it('no practice, answered: the same without the welcome', () => {
    expect(homeLayout(false, { welcome: 'basic' })).toEqual(['intro', 'ladder', 'drive', 'statsLink']);
  });

  it('with practice: the steps under Drive, and no welcome even if unanswered', () => {
    expect(homeLayout(true, {})).toEqual(['streak', 'due', 'drive', 'ladder', 'suggest', 'backup', 'readiness']);
  });
});
