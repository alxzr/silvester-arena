// Stimmungen der Avatare in den Rundenspielen (web/games/kit/rounds.js): wann welches Gesicht – und vor allem, wann noch keins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, players } from './stub-game.mjs';
import { simplify, traceOutline } from '../web/tv/podium/outline.js';

const load = async (id) => (await import(`../web/games/${id}/tv.js`)).default;
const moods = (g) => players(4).filter((p) => g.game.byId[p.id]).map((p) => g.game.moodOf(p.id));
const answer = (g, id, value) => g.msg(id, { action: 'answer', round: g.game.index, value });

test('Rampe: „dran“ nur, wer noch überlegt; bis die Punkte verbucht sind bleibt jedes Gesicht normal', async () => {
  const g = run(await load('estimate'), players(4));
  assert.deepEqual(moods(g), ['normal', 'normal', 'normal', 'normal'], 'Einleitung');
  g.advance(3000);
  assert.deepEqual(moods(g), ['dran', 'dran', 'dran', 'dran']);
  const { a } = g.game.round;
  answer(g, 'p1', Math.max(0, a));
  assert.deepEqual(moods(g), ['normal', 'dran', 'dran', 'dran']);
  answer(g, 'p2', 9e12);
  answer(g, 'p3', 8.9e12);
  g.game.reveal();
  assert.equal(g.game.phase, 'reveal');
  assert.equal(g.game.revealed, false);
  assert.deepEqual(moods(g), ['normal', 'normal', 'normal', 'normal'], 'die Auflösung läuft noch');
  g.advance(g.game.result.revealDelayMs + 50);
  assert.equal(g.game.revealed, true);
  assert.deepEqual(moods(g), ['jubel', 'autsch', 'autsch', 'normal'], 'wer nicht geschätzt hat, lag auch nicht daneben');
  g.game.next();
  assert.deepEqual(moods(g), ['normal', 'normal', 'normal', 'normal']);
  assert.equal(g.error, null);
});

test('getrennt oder ausgesetzt: niemand schaut fragend, obwohl das Handy weg ist', async () => {
  const g = run(await load('fib'), players(3), {}, { connected: (id) => id !== 'p2' });
  g.advance(3000);
  assert.deepEqual(moods(g), ['dran', 'normal', 'dran']);
});

test('Hand aufs Herz: nie eine Stimmung, die Antworten bleiben anonym', async () => {
  const g = run(await load('confess'), players(3));
  g.advance(3000);
  assert.deepEqual(moods(g), ['normal', 'normal', 'normal']);
  for (const [id, guess] of [['p1', 1], ['p2', 3], ['p3', 1]]) answer(g, id, { self: id === 'p1', guess });
  g.advance(2000);
  assert.equal(g.game.phase, 'reveal');
  assert.doesNotMatch(g.game.result.html, /data-mood-for|jubel|autsch/);
  g.advance(g.game.result.revealDelayMs ?? 0);
  assert.equal(g.game.revealed, true);
  assert.deepEqual(moods(g), ['normal', 'normal', 'normal']);
  assert.equal(g.game.faceMood('p1', 3), 'normal');
});

test('Wer von uns: ohne Mehrheit lag niemand daneben', async () => {
  const g = run(await load('whowould'), players(3));
  g.advance(3000);
  for (const [id, to] of [['p1', 'p2'], ['p2', 'p3'], ['p3', 'p1']]) answer(g, id, to);
  g.advance(12_000, 50, () => { if (g.game.phase === 'reveal' && g.game.revealed && !g.seen) g.seen = moods(g); });
  assert.deepEqual(g.seen, ['normal', 'normal', 'normal']);
});

test('Schere: folgt dem Rand auf den Punkt genau, lässt Löcher und Krümel weg, bleibt sparsam', () => {
  const W = 120;
  const disc = (cx, cy, r, x, y) => Math.max(0, Math.min(1, r - Math.hypot(x - cx, y - cy) + 0.5));
  const alpha = (x, y) => 255 * Math.min(1, Math.max(disc(60, 60, 40, x, y) - disc(60, 55, 12, x, y), disc(8, 8, 4, x, y)));
  const raw = traceOutline(alpha, W, 80); // unten vom Bildrand abgeschnitten wie die Pappfiguren
  const poly = simplify(raw, 0.45);
  assert.ok(poly.length < raw.length / 4 && poly.length > 10, `${raw.length} → ${poly.length}`);
  for (const [x, y] of poly) {
    if (y > 79) assert.ok(Math.abs(y - 79.5) < 0.6, 'gerade Unterkante');
    else assert.ok(Math.abs(Math.hypot(x - 60.5, y - 60.5) - 40) < 0.8, `${x},${y}`);
  }
  const area = poly.reduce((s, [x, y], i) => { const [u, v] = poly[(i + 1) % poly.length]; return s + x * v - u * y; }, 0) / 2;
  assert.ok(area > 0, 'im Uhrzeigersinn (y nach unten)');
  assert.equal(traceOutline(() => 0, 20, 20), null);
});
