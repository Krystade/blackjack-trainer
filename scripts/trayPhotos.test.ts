import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { makeDeckEstimationQuestion } from '../src/drills/deckEstimation';
import { TRAY_PHOTO_MAX, trayPhotoUrl, trayPhotoUrls } from '../src/drills/trayPhoto';

describe('tray photos', () => {
  it('ships one photo per card count, and the license beside them', () => {
    const files = readdirSync('public/tray').filter((f) => f.endsWith('.webp')).sort();
    expect(files).toEqual(trayPhotoUrls('').map((u) => u.replace('tray/', '')));
    expect(files).toHaveLength(TRAY_PHOTO_MAX + 1);
    expect(new Set(files.map((f) => readFileSync(`public/tray/${f}`).toString('base64'))).size, 'two counts share a photo').toBe(files.length);
    const license = readFileSync('public/tray/LICENSE.txt', 'utf8');
    expect(license).toContain('Copyright (c) 2022 Maros Hluska');
    expect(license).toContain('The above copyright notice and this permission notice shall be included');
  });

  it('has a photo for every question any shoe size can ask', () => {
    for (let totalDecks = 1; totalDecks <= 8; totalDecks++) {
      for (let s = 0; s < 400; s++) {
        const { cardsDealt } = makeDeckEstimationQuestion(s * 7919, { totalDecks });
        expect(existsSync(`public/${trayPhotoUrl(cardsDealt, '')}`), `${cardsDealt} cards`).toBe(true);
      }
    }
  });
});
