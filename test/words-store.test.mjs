// Eigene Begriffe (web/tv/words-store.js): beschädigter Speicher darf die Lobby nicht lahmlegen.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const data = new Map();
globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
const { WordStore } = await import('../web/tv/words-store.js');

test('Autor, der kein Text ist, bringt byAuthor nicht zum Absturz', () => {
  data.set('silvester-arena.customWords', JSON.stringify([
    { word: 'Rakete', author: 'Anna' },
    { word: 'Sekt', author: 5 },
    { word: 'Blei', author: { name: 'x' } },
    { word: 'Konfetti' },
    { word: 7, author: 'Anna' },
    null,
  ]));
  const w = new WordStore();
  assert.deepEqual(w.byAuthor('anna'), ['Rakete']);
  assert.deepEqual(w.all().map((x) => x.word), ['Rakete', 'Sekt', 'Blei', 'Konfetti']);
  w.renameAuthor('Anna', 'Annika');
  w.remove('Sekt', 'Annika');
  assert.deepEqual(w.byAuthor('Annika'), ['Rakete']);
});
