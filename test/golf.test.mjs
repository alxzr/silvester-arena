import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeBall, shoot, step, simulateShot, pointInPoly, segmentsOf, zoneAt, BALL_R, STEP,
} from '../web/games/golf/physics.js';
import { COURSES } from '../web/games/golf/courses.js';
import { GolfGame, EXTRA_STROKES } from '../web/games/golf/logic.js';

const straight = COURSES[0];

test('Ball kommt durch Reibung zum Stehen', () => {
  const { ball, event } = simulateShot(straight, straight.tee, 0, 0.3);
  assert.equal(ball.moving, false);
  assert.ok(ball.x > straight.tee[0] + 50);
  assert.equal(event, 'stopped');
});

test('Mehr Kraft = weiter', () => {
  const a = simulateShot(straight, straight.tee, 0, 0.2).ball.x;
  const b = simulateShot(straight, straight.tee, 0, 0.35).ball.x;
  assert.ok(b > a);
});

test('Bande wirft den Ball zurück, er verlässt das Feld nie', () => {
  const { ball } = simulateShot(straight, straight.tee, -Math.PI / 2, 1);
  assert.ok(ball.y > 320 + BALL_R - 1 && ball.y < 580 - BALL_R + 1, `y=${ball.y}`);
});

test('Langsamer Ball fällt ins Loch, sehr schneller rollt drüber', () => {
  const course = { ...straight, walls: straight.walls };
  const slow = makeBall([straight.hole[0] - 60, straight.hole[1]]);
  shoot(slow, 0, 0.25);
  let e;
  for (let t = 0; t < 5 && slow.moving; t += STEP) e = step(course, slow, t) ?? e;
  assert.equal(e, 'sunk');

  const fast = makeBall([straight.hole[0] - 200, straight.hole[1] + 120]);
  // läuft unten an der Wand entlang am Loch vorbei – nur zur Kontrolle, dass nicht alles „sinkt“
  shoot(fast, 0, 1);
  let sunk = false;
  for (let t = 0; t < 0.15; t += STEP) if (step(course, fast, t) === 'sunk') sunk = true;
  assert.equal(sunk, false);
});

test('Portal: Ball kommt am Gegenstück mit gleichem Schwung heraus', () => {
  const c = { walls: [{ points: [[0, 0], [1600, 0], [1600, 900], [0, 900]], closed: true }], portals: [{ a: [400, 450], b: [1000, 200] }], hole: [1500, 800], tee: [200, 450] };
  const { ball } = simulateShot(c, [200, 450], 0, 0.5);
  assert.ok(ball.x > 1000 && Math.abs(ball.y - 200) < 2, `Ball bei ${ball.x},${ball.y}`);
});

test('Wasser: Ball kehrt zum letzten Ruhepunkt zurück', () => {
  const lake = COURSES[3];
  const start = [600, 300];
  const angle = 0; // direkt ins Eisloch bei (800,300)
  const { ball, event } = simulateShot(lake, start, angle, 0.45);
  assert.equal(event, 'water');
  assert.deepEqual([ball.x, ball.y], start);
});

for (const [i, c] of COURSES.entries()) {
  test(`Bahn ${i + 1} „${c.name}“: Abschlag und Loch liegen frei im Spielfeld`, () => {
    // mehrere getrennte Räume (z. B. mit Portalen) sind erlaubt – der Punkt muss in einem davon liegen
    const rooms = c.walls.filter((w) => w.closed).map((w) => w.points);
    for (const p of [c.tee, c.hole]) {
      assert.ok(rooms.some((r) => pointInPoly(p, r)), `${p} außerhalb`);
      assert.notEqual(zoneAt(c, ...p)?.type, 'water');
      for (const [a, b] of segmentsOf(c)) assert.ok(distToSeg(p, a, b) > BALL_R + 5, `${p} klebt an Wand`);
    }
  });

  test(`Bahn ${i + 1} „${c.name}“: lösbar in höchstens Par + 1 Schlägen`, () => {
    const strokes = solve(c, c.par + 1);
    assert.ok(strokes !== null, 'Bot findet keinen Weg ins Loch');
  });
}

// ---- Spielablauf -------------------------------------------------------------

const two = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
const shortHole = { ...straight };

function rollOut(g) {
  for (let i = 0; i < 2000 && g.phase === 'rolling'; i++) g.update(1 / 60);
}

test('Abwechselnd schlagen, nur wer dran ist', () => {
  const g = new GolfGame({ players: two, courses: [shortHole, shortHole] });
  g.nextHole();
  assert.equal(g.current, 'a');
  assert.equal(g.shoot('b', 0, 0.2), false);
  assert.equal(g.shoot('a', 0, 0.2), true);
  rollOut(g);
  assert.equal(g.current, 'b');
});

test('Wer eingelocht hat, wird übersprungen; Bahn endet, wenn alle fertig sind', () => {
  const g = new GolfGame({ players: two, courses: [shortHole] });
  g.nextHole();
  // A puttet direkt aus Lochnähe
  g.balls.a.x = shortHole.hole[0] - 50;
  g.shoot('a', 0, 0.22);
  rollOut(g);
  assert.ok(g.finished.has('a'));
  assert.equal(g.current, 'b');
  g.balls.b.x = shortHole.hole[0] - 50;
  g.shoot('b', 0, 0.22);
  rollOut(g);
  assert.equal(g.phase, 'holeDone');
  assert.deepEqual([g.total('a'), g.total('b')], [1, 1]);
});

test('Nach Par + 4 Schlägen wird aufgehoben', () => {
  const g = new GolfGame({ players: [two[0]], courses: [shortHole] });
  g.nextHole();
  for (let i = 0; i < 20 && g.phase !== 'holeDone'; i++) {
    g.shoot('a', Math.PI, 0.05); // winzige Schläge weg vom Loch
    rollOut(g);
  }
  assert.equal(g.phase, 'holeDone');
  assert.equal(g.total('a'), shortHole.par + EXTRA_STROKES);
});

test('Startspieler rotiert pro Bahn', () => {
  const g = new GolfGame({ players: two, courses: [shortHole, shortHole] });
  g.nextHole();
  assert.equal(g.current, 'a');
  g.finishHole();
  g.nextHole();
  assert.equal(g.current, 'b');
});

test('Getrennter Spieler wird übersprungen und bekommt das Maximum', () => {
  const g = new GolfGame({ players: two, courses: [shortHole] });
  g.nextHole();
  g.dropPlayer('a');
  assert.equal(g.current, 'b');
  g.balls.b.x = shortHole.hole[0] - 50;
  g.shoot('b', 0, 0.22);
  rollOut(g);
  assert.equal(g.phase, 'holeDone');
  assert.equal(g.total('a'), shortHole.par + EXTRA_STROKES);
});

test('Rangliste: weniger Schläge gewinnt', () => {
  const g = new GolfGame({ players: two, courses: [shortHole] });
  g.strokes = { a: [5], b: [3] };
  assert.deepEqual(g.ranking().map((r) => r.id), ['b', 'a']);
});

// ---- Hilfen ------------------------------------------------------------------

function distToSeg([px, py], [ax, ay], [bx, by]) {
  const ex = bx - ax;
  const ey = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey || 1)));
  return Math.hypot(px - (ax + ex * t), py - (ay + ey * t));
}

/** Wegdistanz zum Loch auf einem Raster (berücksichtigt Wände). */
function distanceField(c, cell = 10) {
  const W = 1600 / cell;
  const H = 900 / cell;
  const segs = segmentsOf(c);
  const blocked = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = [x * cell + cell / 2, y * cell + cell / 2];
      if (segs.some(([a, b]) => distToSeg(p, a, b) < BALL_R + 2)) blocked[y * W + x] = 1;
      else if ((c.bumpers ?? []).some((b) => Math.hypot(p[0] - b.x, p[1] - b.y) < b.r + BALL_R)) blocked[y * W + x] = 1;
      else if (zoneAt(c, ...p)?.type === 'water') blocked[y * W + x] = 1;
    }
  }
  const dist = new Float64Array(W * H).fill(Infinity);
  const start = Math.floor(c.hole[1] / cell) * W + Math.floor(c.hole[0] / cell);
  dist[start] = 0;
  const queue = [start];
  for (let qi = 0; qi < queue.length; qi++) {
    const i = queue[qi];
    const x = i % W;
    const y = (i - x) / W;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (blocked[j] || dist[j] !== Infinity) continue;
      dist[j] = dist[i] + cell;
      queue.push(j);
    }
  }
  return ([px, py]) => {
    const i = Math.floor(py / cell) * W + Math.floor(px / cell);
    return dist[i] ?? Infinity;
  };
}

/** Gieriger Bot: wählt je Schlag die Ruheposition mit kleinster Wegdistanz. */
function solve(c, maxStrokes) {
  const field = distanceField(c);
  let pos = c.tee;
  for (let s = 1; s <= maxStrokes; s++) {
    let best = null;
    for (let ai = 0; ai < 120; ai++) {
      const angle = (ai / 120) * Math.PI * 2;
      for (const power of [0.12, 0.2, 0.28, 0.36, 0.45, 0.55, 0.7, 0.85, 1]) {
        const { ball, event } = simulateShot(c, pos, angle, power, 12);
        if (event === 'sunk') return s;
        if (event === 'water') continue;
        const d = field([ball.x, ball.y]);
        if (!best || d < best.d) best = { d, pos: [ball.x, ball.y] };
      }
    }
    if (!best) return null;
    pos = best.pos;
  }
  return null;
}

test('Zug verfällt: +1 Schlag, nächster ist dran; nur der Aktive', () => {
  const g = new GolfGame({ players: two, courses: [shortHole] });
  g.nextHole();
  assert.equal(g.skipTurn('b'), false);
  assert.equal(g.skipTurn('a'), true);
  assert.equal(g.total('a'), 1);
  assert.equal(g.current, 'b');
});

test('Kurze Partien ziehen Bahnen leicht → schwer und bevorzugen Ungespieltes', async () => {
  const { pickHoles, COURSES } = await import('../web/games/golf/courses.js');
  for (let i = 0; i < 50; i++) {
    for (const n of [3, 6]) {
      const holes = pickHoles(n);
      assert.equal(holes.length, n);
      assert.equal(new Set(holes).size, n);
      assert.ok(holes.every((h) => COURSES[h]));
    }
  }
  assert.equal(pickHoles(12).length, 12);
  const avoid = new Set([6, 8]);
  for (let i = 0; i < 20; i++) assert.equal(pickHoles(3, Math.random, (g) => g.filter((x) => !avoid.has(x)))[2], 11);
});
