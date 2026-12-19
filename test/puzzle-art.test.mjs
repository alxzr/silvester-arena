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
