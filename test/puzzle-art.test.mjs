import test from 'node:test';
import assert from 'node:assert/strict';
import { PUZZLES } from '../web/games/emoji/puzzles.js';
import { puzzleArt } from '../web/games/emoji/art.js';

test('Alle Emoji-Rätsel haben vollständige lokale Illustrationen', () => {
  for (const {e} of PUZZLES) {
    const labels = [...puzzleArt(e).matchAll(/aria-label="([^"]+)"/g)];
    assert.equal(labels.map(m => m[1]).join(''), e);
  }
  assert.equal(puzzleArt('<img>'),'');
});

test('Emoji-Orakel zeigt pro Schriftzeichen eine Grafik in Leserichtung, ohne Lösungslabel', () => {
  const seg = new Intl.Segmenter('de', { granularity: 'grapheme' });
  const sizes = new Set();
  for (const { e } of PUZZLES) {
    const symbols = [...seg.segment(e)].map((s) => s.segment);
    const labels = [...puzzleArt(e).matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(labels, symbols);
    sizes.add(labels.length);
  }
  assert.equal(Math.min(...sizes), 2);
  assert.equal(Math.max(...sizes), 6);
});
