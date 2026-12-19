import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TielGame, GROUND, PERCHES, surfaceBelow, pickKind, makeMelody, growMelody, matchMelody, MELODY_LENGTHS } from '../web/games/tiel/logic.js';

const rngOf = (seed = 1) => {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
};
const players = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: '#ffcc33' }));
const run = (game, secs, fn) => {
  for (let t = 0; t < secs; t += 1 / 60) {
    fn?.(t);
    game.update(1 / 60);
  }
};

test('Vögel stehen auf dem Boden, laufen und springen auf Stangen', () => {
  const g = new TielGame({ players: players(1), rng: rngOf(3) });
  g.items = [];
  g.spawn = () => null; // kein Futter
  const b = g.birds[0];
  assert.equal(b.y, GROUND);
  // unter die linke Stange laufen
  b.x = 400;
  g.setInput('p0', { j: true });
  run(g, 0.05);
  g.setInput('p0', {});
  run(g, 1.2);
  assert.equal(b.y, PERCHES[0].y, 'auf der Stange gelandet');
  assert.ok(b.ground);
  g.setInput('p0', { r: true });
  run(g, 0.4);
  assert.ok(b.x > 500);
});

test('Flattern in der Luft geht nur einmal, Segeln bremst den Fall', () => {
  const g = new TielGame({ players: players(1), rng: rngOf(4) });
  g.spawn = () => null;
  const b = g.birds[0];
  b.x = 1850; // nicht unter einer Stange
  g.setInput('p0', { j: true });
  run(g, 0.05);
  g.setInput('p0', {});
  run(g, 0.1);
  g.setInput('p0', { j: true });
  run(g, 0.02);
  assert.ok(b.flapped);
  const vy = b.vy;
  g.setInput('p0', {});
  run(g, 0.02);
  g.setInput('p0', { j: true });
  run(g, 0.02);
  assert.ok(b.vy >= vy, 'zweites Flattern wirkt nicht');
  run(g, 0.6);
  assert.ok(b.vy <= 260, 'segelt langsam');
});

test('Futter fangen gibt Punkte, Gold 5', () => {
  const g = new TielGame({ players: players(1), rng: rngOf(5) });
  const b = g.birds[0];
  g.spawnAcc = -1e9;
  g.items = [];
  const gold = g.spawn('gold', b.x);
  gold.y = GROUND - 200;
  run(g, 1.5);
  assert.equal(b.score, 5);
  assert.equal(b.stats.gold, 1);
  assert.ok(!g.items.includes(gold));
});

test('Kopfsprung betäubt und klaut ein Korn, das andere fangen können', () => {
  const g = new TielGame({ players: players(2), rng: rngOf(6) });
  g.spawnAcc = -1e9;
  const [a, v] = g.birds;
  v.score = 4;
  v.x = 800;
  a.x = 800;
  a.y = GROUND - 300;
  a.vy = 400;
  a.ground = false;
  run(g, 0.4);
  assert.equal(a.stats.stomps, 1);
  assert.ok(v.stun > 0 || v.stats.stomped === 1);
  assert.equal(v.score, 3);
  assert.ok(g.items.some((it) => it.lostBy === v.id) || a.score === 1);
});

test('Böller knallt am Boden nach der Lunte und betäubt Vögel in der Nähe', () => {
  const g = new TielGame({ players: players(2), rng: rngOf(7) });
  g.spawnAcc = -1e9;
  const [a, far] = g.birds;
  a.x = 1000;
  a.score = 5;
  far.x = 1700;
  const bomb = g.spawn('bomb', 1080);
  bomb.y = GROUND - 10;
  const events = [];
  for (let i = 0; i < 120; i++) events.push(...g.update(1 / 60));
  const boom = events.find((e) => e.type === 'boom');
  assert.ok(boom, 'Knall');
  assert.deepEqual(boom.hit.map((h) => h.id), [a.id]);
  assert.equal(a.score, 3);
  assert.ok(a.stun > 0);
  assert.equal(far.stun, 0);
});

test('Spielende, Platzierung mit Gleichstand und Bonus', () => {
  const g = new TielGame({ players: players(3), duration: 60, rng: rngOf(8) });
  run(g, 61);
  assert.ok(g.over);
  for (const b of g.birds) b.score = 0;
  g.birds[0].score = 7;
  g.birds[1].score = 4;
  g.birds[2].score = 7;
  const r = g.ranking({ p1: 2 });
  assert.deepEqual(r.map((x) => [x.id, x.place]), [['p0', 1], ['p2', 1], ['p1', 3]]);
  assert.equal(r.find((x) => x.id === 'p1').score, 6); // 4 + 2 Bonus
});

test('Spiel läuft stabil: kein Vogel fällt durch den Boden, Punkte nie negativ', () => {
  const g = new TielGame({ players: players(4), duration: 90, rng: rngOf(9) });
  const rnd = rngOf(10);
  run(g, 90, () => {
    for (const b of g.birds) if (rnd() < 0.05) g.setInput(b.id, { l: rnd() < 0.4, r: rnd() < 0.4, j: rnd() < 0.3 });
  });
  for (const b of g.birds) {
    assert.ok(b.y <= GROUND + 0.01, `y=${b.y}`);
    assert.ok(b.score >= 0);
  }
  assert.ok(g.birds.some((b) => b.stats.eaten > 0));
});

test('Futtermix: später mehr Böller und Gold', () => {
  const count = (p) => {
    const r = rngOf(11);
    const c = { seed: 0, millet: 0, gold: 0, bomb: 0 };
    for (let i = 0; i < 4000; i++) c[pickKind(p, r)]++;
    return c;
  };
  const early = count(0);
  const late = count(1);
  assert.ok(late.bomb > early.bomb && late.gold > early.gold);
  assert.ok(early.seed > early.bomb * 3);
});

test('surfaceBelow: Stange nur, wenn darüber', () => {
  assert.equal(surfaceBelow(400, 100), PERCHES[0].y);
  assert.equal(surfaceBelow(400, 700), GROUND);
  assert.equal(surfaceBelow(50, 100), GROUND);
});

test('Pfeif-Finale: Melodien wachsen, prüfen von vorne', () => {
  const r = rngOf(12);
  let m = makeMelody(3, r);
  assert.equal(m.length, 3);
  for (const len of MELODY_LENGTHS.slice(1)) {
    const next = growMelody(m, len, r);
    assert.equal(next.length, len);
    assert.deepEqual(next.slice(0, m.length), m);
    m = next;
  }
  for (let i = 2; i < m.length; i++) assert.ok(!(m[i] === m[i - 1] && m[i] === m[i - 2]), 'nie dreimal gleich');
  assert.equal(matchMelody([0, 1, 2], [0, 1, 2]), 3);
  assert.equal(matchMelody([0, 1, 2], [0, 2]), 1);
  assert.equal(matchMelody([0, 1, 2], 'x'), 0);
});
