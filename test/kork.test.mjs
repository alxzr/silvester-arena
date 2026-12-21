import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KorkGame, GRAVITY, BASE_Y, BOTTLE_H, RELOAD, JAM, BOMB_PENALTY, PYRAMID_BONUS, TARGETS,
  clampAngle, muzzle, speedOf, trajectory, pickKind, bottleX, W,
} from '../web/games/kork/logic.js';

const rngOf = (seed = 1) => {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
};
const players = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: '#FF7A3D' }));
const run = (game, secs, fn) => {
  const events = [];
  for (let f = 0, n = Math.round(secs * 60); f < n; f++) {
    fn?.(f / 60);
    events.push(...game.update(1 / 60));
  }
  return events;
};
/** Spiel ohne zufälligen Nachschub. */
const quiet = (n = 1, seed = 1) => {
  const g = new KorkGame({ players: players(n), rng: rngOf(seed) });
  g.spawnAcc = -1e9;
  g.nextTray = 1e9;
  return g;
};
/** Ziel genau auf die Flugbahn setzen (bleibt stehen). */
const place = (g, kind, x, y) => {
  const t = g.spawn(kind);
  Object.assign(t, { x, y, vx: 0, vy: 0, base: y, amp: 0, rise: false });
  return t;
};
const UP = -Math.PI / 2;

test('Ballistik: Korken fliegt eine Parabel wie berechnet', () => {
  const g = quiet();
  const b = g.bottles[0];
  const angle = -Math.PI / 3;
  const c = g.shoot('p0', angle, 0.7);
  assert.ok(c);
  const m = muzzle(b.x, angle);
  assert.ok(Math.abs(c.x - m.x) < 1e-9 && Math.abs(c.y - m.y) < 1e-9);
  const v = speedOf(0.7);
  run(g, 0.5);
  const t = 30 / 60;
  const ex = m.x + Math.cos(angle) * v * t;
  const ey = m.y + Math.sin(angle) * v * t + 0.5 * GRAVITY * t * t;
  assert.ok(Math.abs(c.x - ex) < 2, `x ${c.x} ≈ ${ex}`);
  assert.ok(Math.abs(c.y - ey) < 12, `y ${c.y} ≈ ${ey}`);
  // Vorschau stimmt mit der Simulation überein
  const pts = trajectory(b.x, angle, 0.7, 0.5, 0.5);
  assert.ok(Math.abs(pts[0].x - ex) < 2);
});

test('Ballistik: Gipfelhöhe ≈ v²/2g, stärker = höher, Korken verschwindet unten', () => {
  const g = quiet();
  const c = g.shoot('p0', UP, 1);
  let top = Infinity;
  run(g, 3, () => { if (g.corks.includes(c)) top = Math.min(top, c.y); });
  const expect = BASE_Y - BOTTLE_H - speedOf(1) ** 2 / (2 * GRAVITY);
  assert.ok(Math.abs(top - expect) < 15, `Gipfel ${top} ≈ ${expect}`);
  assert.ok(top < 120, 'voller Schuss reicht bis ganz oben');
  assert.equal(g.corks.length, 0, 'Korken ist gelandet');
  assert.ok(speedOf(0.2) < speedOf(0.9));
});

test('Winkel werden nach oben begrenzt, schwache Schüsse verworfen', () => {
  assert.ok(clampAngle(0.4) < 0, 'nach unten → flach nach rechts');
  assert.ok(clampAngle(Math.PI - 0.2) < -Math.PI / 2, 'nach links unten → flach nach links');
  assert.equal(clampAngle(UP), UP);
  assert.equal(clampAngle(NaN), UP);
  const g = quiet();
  assert.equal(g.shoot('p0', UP, 0.01), null);
  assert.equal(g.shoot('nobody', UP, 1), null);
});

test('Nachladen: zweiter Schuss erst nach der Nachladezeit', () => {
  const g = quiet();
  assert.ok(g.shoot('p0', UP, 0.5));
  assert.equal(g.shoot('p0', UP, 0.5), null);
  run(g, RELOAD - 0.1);
  assert.equal(g.shoot('p0', UP, 0.5), null);
  run(g, 0.15);
  assert.ok(g.shoot('p0', UP, 0.5));
  assert.equal(g.bottles[0].stats.shots, 2);
});

test('Treffer: Ballon 1, Stern 3, Korken fliegt weiter (Doppeltreffer)', () => {
  const g = quiet();
  const b = g.bottles[0];
  const m = muzzle(b.x, UP);
  place(g, 'balloon', m.x, m.y - 150);
  place(g, 'star', m.x, m.y - 300);
  g.shoot('p0', UP, 1);
  const ev = run(g, 1).filter((e) => e.type === 'hit');
  assert.deepEqual(ev.map((e) => e.kind), ['balloon', 'star']);
  assert.equal(ev[0].points, TARGETS.balloon.points);
  assert.equal(ev[1].points, TARGETS.star.points);
  assert.equal(ev[1].multi, 2);
  assert.equal(b.score, 4);
  assert.equal(b.stats.hitShots, 1);
  assert.equal(b.stats.multi, 1);
  assert.equal(g.targets.length, 0);
});

test('Kombo: schnelle Treffer hintereinander geben Bonus, Fehlschuss setzt zurück', () => {
  const g = quiet();
  const b = g.bottles[0];
  const m = muzzle(b.x, UP);
  const pts = [];
  for (let i = 0; i < 4; i++) {
    place(g, 'balloon', m.x, m.y - 200);
    g.shoot('p0', UP, 0.8);
    pts.push(...run(g, RELOAD + 0.05).filter((e) => e.type === 'hit').map((e) => e.points));
  }
  assert.deepEqual(pts, [1, 1, 2, 3]);
  assert.equal(b.stats.bestCombo, 4);
  g.shoot('p0', UP, 0.8);
  const miss = run(g, 3).filter((e) => e.type === 'miss');
  assert.equal(miss.length, 1);
  assert.equal(b.combo, 0);
});

test('Böller: Minuspunkte (nicht unter 0), Ladehemmung, Druckwelle zerplatzt Nachbarn', () => {
  const g = quiet();
  const b = g.bottles[0];
  b.score = 2;
  const m = muzzle(b.x, UP);
  place(g, 'bomb', m.x, m.y - 200);
  place(g, 'balloon', m.x + 90, m.y - 220);
  const far = place(g, 'balloon', m.x + 600, m.y - 200);
  g.shoot('p0', UP, 0.8);
  const ev = run(g, 0.5);
  const boom = ev.find((e) => e.type === 'boom');
  assert.ok(boom);
  assert.equal(boom.lost, 2);
  assert.equal(b.score, 0);
  assert.equal(boom.popped.length, 1, 'Nachbarballon platzt mit');
  assert.deepEqual(g.targets, [far]);
  assert.equal(b.stats.bombs, 1);
  assert.ok(b.jam > 0 && b.jam <= JAM);
  assert.equal(g.corks.length, 0, 'Korken ist weg');
  run(g, RELOAD + 0.1);
  assert.equal(g.shoot('p0', UP, 0.5), null, 'Ladehemmung');
  run(g, JAM);
  assert.ok(g.shoot('p0', UP, 0.5));
  // Voller Abzug bei genug Punkten
  const g2 = quiet();
  g2.bottles[0].score = 10;
  place(g2, 'bomb', m.x, m.y - 200);
  g2.shoot('p0', UP, 0.8);
  run(g2, 0.5);
  assert.equal(g2.bottles[0].score, 10 - BOMB_PENALTY);
});

test('Kleeblatt verdoppelt die nächsten Treffer, Schwein zählt als Glück', () => {
  const g = quiet();
  const b = g.bottles[0];
  const m = muzzle(b.x, UP);
  place(g, 'clover', m.x, m.y - 150);
  g.shoot('p0', UP, 0.8);
  run(g, 3);
  assert.equal(b.score, 2);
  assert.ok(b.lucky > 0);
  place(g, 'pig', m.x, m.y - 150);
  g.shoot('p0', UP, 0.8);
  const hit = run(g, 0.4).find((e) => e.type === 'hit');
  assert.ok(hit.double);
  assert.equal(hit.points, 10);
  assert.equal(b.stats.lucky, 2);
});

test('Gläserpyramide: sechs Gläser, wer das letzte trifft, kriegt den Bonus', () => {
  const g = quiet(2);
  const tray = g.spawnTray();
  assert.equal(g.targets.filter((t) => t.kind === 'glass').length, 6);
  run(g, 1 / 60);
  const glasses = g.targets.filter((t) => t.kind === 'glass');
  for (const t of glasses.slice(0, 5)) g.hit({ owner: 'p0', hits: 0 }, t, []);
  g.targets = g.targets.filter((t) => !t.dead);
  const ev = [];
  g.hit({ owner: 'p1', hits: 0 }, glasses[5], ev);
  assert.ok(ev.some((e) => e.type === 'pyramid' && e.id === 'p1'));
  assert.equal(g.byId.p1.score, TARGETS.glass.points + PYRAMID_BONUS);
  assert.equal(tray.glasses, 0);
  run(g, 1 / 60);
  assert.equal(g.trays.length, 0);
});

test('Ziele fliegen durch und verschwinden am anderen Rand; Schluss-Sprint wirft Wertvolles', () => {
  const g = new KorkGame({ players: players(4), rng: rngOf(9), duration: 60 });
  run(g, 20);
  assert.ok(g.targets.length > 3, 'es fliegt etwas');
  assert.ok(g.targets.every((t) => t.x > -170 && t.x < W + 170));
  const r = rngOf(2);
  const kinds = Array.from({ length: 300 }, () => pickKind(1, true, r));
  assert.ok(!kinds.includes('balloon'));
  assert.ok(kinds.filter((k) => k === 'star' || k === 'pig' || k === 'goldBalloon').length > 200);
  g.t = 51;
  assert.ok(g.rush);
  run(g, 10);
  assert.ok(g.over);
  assert.equal(g.left, 0);
  assert.equal(g.shoot('p0', UP, 1), null, 'nach Spielende kein Schuss');
});

test('Flaschen stehen gleichmäßig verteilt', () => {
  assert.equal(bottleX(0, 1), W / 2);
  assert.deepEqual([0, 1, 2, 3].map((i) => bottleX(i, 4)), [240, 720, 1200, 1680]);
});

test('Rangfolge: Gleichstand teilt sich den Platz', () => {
  const g = quiet(4);
  const s = { p0: 5, p1: 9, p2: 5, p3: 1 };
  for (const b of g.bottles) b.score = s[b.id];
  assert.deepEqual(g.ranking().map((r) => [r.id, r.place]), [['p1', 1], ['p0', 2], ['p2', 2], ['p3', 4]]);
});

test('Trefferquote zählt Schüsse mit mindestens einem Treffer', () => {
  const g = quiet();
  const m = muzzle(g.bottles[0].x, UP);
  place(g, 'balloon', m.x, m.y - 150);
  g.shoot('p0', UP, 0.8);
  run(g, 3);
  g.shoot('p0', UP, 0.8);
  run(g, 3);
  assert.equal(g.accuracy('p0'), 0.5);
});

test('Determinismus: gleicher Zufall + gleiche Schüsse = gleiches Ergebnis', () => {
  const play = () => {
    const g = new KorkGame({ players: players(3), rng: rngOf(77), duration: 60 });
    const log = [];
    for (let f = 0; f < 60 * 60 + 30; f++) {
      if (f % 50 === 0) for (const [i, b] of g.bottles.entries()) g.shoot(b.id, -Math.PI / 2 + (i - 1) * 0.3 + Math.sin(f) * 0.2, 0.55 + 0.4 * ((f / 50 + i) % 3) / 2);
      for (const e of g.update(1 / 60)) log.push(`${e.type}:${e.id}:${e.points ?? e.lost ?? ''}`);
    }
    return { log, scores: g.bottles.map((b) => b.score), stats: g.bottles.map((b) => b.stats) };
  };
  const a = play();
  const b = play();
  assert.deepEqual(a, b);
  assert.ok(a.log.some((l) => l.startsWith('hit')), 'es wurde getroffen');
});

test('Abbruch nach „Zeit um“ mit angesagtem Solo-Rekord: Spiel wird regulär beendet (Rekord bleibt), sonst nicht', async () => {
  const def = (await import('../web/games/kork/tv.js')).default;
  const finished = [];
  const ctx = { players: players(1), options: { time: 60 }, season: null, finish: (r) => finished.push(r) };
  const had = 'document' in globalThis;
  const prev = globalThis.document;
  globalThis.document = {}; // TagCache fragt nur document.fonts
  let game;
  try { game = def.create(ctx); } finally { if (had) globalThis.document = prev; else delete globalThis.document; }
  assert.equal(game.finishNow(), false, 'läuft noch: normal abbrechen');
  game.stage = 'over';
  assert.equal(game.finishNow(), false, 'kein Rekord angesagt: normal abbrechen');
  game.newBest = 12;
  assert.equal(game.finishNow(), true);
  assert.equal(game.stage, 'done');
  assert.equal(finished.length, 1, 'Ergebnis geht in die Ruhmeshalle');
  assert.equal(game.finishNow(), false, 'nur einmal');
});
