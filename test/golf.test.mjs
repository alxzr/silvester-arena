import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeBall, shoot, step, simulateShot, pointInPoly, segmentsOf, zoneAt, moverState, inSweep, windAccel, BALL_R, STEP, MAX_ROLL,
} from '../web/games/golf/physics.js';
import { COURSES, WORLDS, HOLE_COUNTS, pickHoles } from '../web/games/golf/courses.js';
import { GolfGame, EXTRA_STROKES } from '../web/games/golf/logic.js';
import { distToSeg, speedsOf } from './golf-solver.mjs';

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

test('Wasser nach Ruhe im Kamin-Ausgang: Ball liegt wieder dort, beamt aber nicht sofort zurück', () => {
  const c = {
    walls: [{ points: [[0, 0], [1600, 0], [1600, 900], [0, 900]], closed: true }],
    portals: [{ a: [400, 450], b: [1000, 200] }],
    zones: [{ type: 'water', poly: [[1100, 100], [1300, 100], [1300, 300], [1100, 300]] }],
    hole: [1500, 800], tee: [200, 450],
  };
  // Ball rollt durch den Kamin und bleibt im Ausgang b liegen (Sperre aktiv)
  const ball = makeBall([330, 450]);
  shoot(ball, 0, 0.1);
  for (let t = 0; t < 30 && ball.moving; t += STEP) step(c, ball, t);
  assert.ok(Math.hypot(ball.x - 1000, ball.y - 200) < 26, `liegt im Ausgang: ${ball.x},${ball.y}`);
  assert.ok(ball.portalLock, 'Sperre aktiv');
  // Schlag ins Wasser → zurück in den Ausgang
  shoot(ball, 0, 0.3);
  let e;
  for (let t = 0; t < 30 && ball.moving; t += STEP) e = step(c, ball, t) ?? e;
  assert.equal(e, 'water');
  assert.deepEqual([ball.x, ball.y], ball.lastRest);
  assert.ok(Math.hypot(ball.x - 1000, ball.y - 200) < 26);
  // Nächster sanfter Schlag nach unten: darf nicht zum Eingang a zurückbeamen
  shoot(ball, Math.PI / 2, 0.1);
  for (let t = 0; t < 30 && ball.moving; t += STEP) step(c, ball, t);
  assert.ok(ball.x > 900, `kein Rückbeamen: Ball bei ${ball.x},${ball.y}`);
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
      // gut erkennbar: kein Bumper, Kamin oder Band direkt daneben
      for (const b of c.bumpers ?? []) assert.ok(Math.hypot(p[0] - b.x, p[1] - b.y) > b.r + 50, `${p} zu nah am Bumper`);
      for (const q of c.portals ?? []) for (const e of [q.a, q.b]) assert.ok(Math.hypot(p[0] - e[0], p[1] - e[1]) > 70, `${p} zu nah am Kamin`);
      assert.ok(!['belt', 'boost', 'wind'].includes(zoneAt(c, ...p)?.type), `${p} liegt auf Band/Gefälle/Wind`);
    }
    // Fahne (96 px hoch) bleibt im Spielfeld unter der Kopfzeile, Abschlagmatte ebenso
    assert.ok(c.hole[1] >= 110 && c.hole[0] + 70 <= 1600, 'Fahne ragt aus dem Bild');
    assert.ok(c.tee[1] >= 50 && c.tee[1] <= 850, 'Abschlag am Rand');
    assert.ok(Math.hypot(c.tee[0] - c.hole[0], c.tee[1] - c.hole[1]) > 300, 'Abschlag direkt am Loch');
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

test('Getrennter Spieler wird übersprungen und bekommt das Maximum, wenn die anderen fertig sind', () => {
  const g = new GolfGame({ players: two, courses: [shortHole] });
  g.nextHole();
  assert.equal(g.isLastOpen('a'), false);
  g.dropPlayer('a');
  assert.equal(g.isLastOpen('b'), true, 'a ist weg → b spielt als Letzte:r');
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

test('Zug verfällt: +1 Schlag, nächster ist dran; nur der Aktive', () => {
  const g = new GolfGame({ players: two, courses: [shortHole] });
  g.nextHole();
  assert.equal(g.skipTurn('b'), false);
  assert.equal(g.skipTurn('a'), true);
  assert.equal(g.total('a'), 1);
  assert.equal(g.current, 'b');
});

// ---- Regression: die alten 12 Bahnen verhalten sich genau wie vor dem Ausbau ----------------------
// Aufgenommen mit der Physik vor den neuen Elementen: [Winkel, Kraft, x, y, Ereignis, Sekunden] je Bahn.
const LEGACY = [
  [[0,0.3,525.6415,450,"stopped",1.6667],[0,0.65,939.8597,450,"stopped",2.4],[0.35,1,1385.9542,373.4958,"stopped",2.7417],[-0.8,0.5,610.3032,460.3702,"stopped",2.025],[2.2,0.8,465.4903,426.8179,"stopped",2.2083],[1.3,0.2,351.6549,564.0243,"stopped",1.3542]],
  [[0,0.3,465.6415,450,"stopped",1.6667],[0,0.65,879.8597,450,"stopped",2.4],[0.35,1,1334.9341,510.3896,"stopped",2.8333],[-0.8,0.5,551.8818,324.0601,"stopped",2.0333],[2.2,0.8,429.5942,326.3194,"stopped",2.35],[1.3,0.2,291.6549,564.0243,"stopped",1.3542]],
  [[0.3523,0.3,463.0114,355.9581,"stopped",1.6667],[0.3523,0.65,850.1207,344.9095,"stopped",2.375],[0.7023,1,1132.0488,294.5889,"stopped",2.7083],[-0.4477,0.5,651.6137,203.4435,"stopped",2.1],[2.5523,0.8,560.7819,177.8957,"stopped",2.35],[1.6523,0.2,260.3658,402.9439,"stopped",1.3542]],
  [[0,0.3,465.6415,450,"stopped",1.6667],[0,0.65,1340,450,"sunk",2.0917],[0.35,1,260,450,"water",0.4208],[-0.8,0.5,626.8971,310.8659,"stopped",5.3208],[2.2,0.8,429.9626,394.5318,"stopped",2.35],[1.3,0.2,291.6549,564.0243,"stopped",1.3542]],
  [[0,0.3,525.6415,450,"stopped",1.6667],[0,0.65,681.6763,523.669,"stopped",2.3167],[0.35,1,374.4433,500.0814,"stopped",2.5875],[-0.8,0.5,611.6394,340.9527,"stopped",2.0292],[2.2,0.8,471.5368,308.3647,"stopped",2.35],[1.3,0.2,351.6549,564.0243,"stopped",1.3542]],
  [[1.54,0.3,286.0113,363.2322,"stopped",1.4583],[1.54,0.65,297.76,212.8902,"stopped",1.925],[1.89,1,316.6265,397.3481,"stopped",2.2292],[0.74,0.5,588.7835,300.6005,"stopped",2.0417],[3.74,0.8,551.3707,392.4714,"stopped",2.35],[2.84,0.2,167.0044,325.1509,"stopped",1.3542]],
  [[0.3006,0.3,496.4204,360.8891,"stopped",1.6667],[0.3006,0.65,317.1661,477.2119,"stopped",2.1708],[0.6506,1,208.7127,572.3357,"stopped",2.4708],[-0.4994,0.5,468.9011,202.5324,"stopped",1.9042],[2.5006,0.8,527.4468,705.5876,"stopped",2.375],[1.6006,0.2,296.4737,418.2842,"stopped",1.3542]],
  [[0,0.3,675.6415,450,"stopped",1.6667],[0,0.65,800,450,"sunk",0.4958],[0.35,1,800,450,"sunk",1.1375],[-0.8,0.5,766.3532,144.8633,"stopped",2.1333],[2.2,0.8,916.9455,768.7111,"stopped",2.4],[1.3,0.2,501.6549,564.0243,"stopped",1.3542]],
  [[-0.348,0.3,473.3147,549.8725,"stopped",1.6667],[-0.348,0.65,1074.6376,331.7343,"stopped",2.8667],[0.002,1,322.0119,346.8966,"stopped",3.2125],[-1.148,0.5,454.5316,232.0923,"stopped",2.1333],[1.852,0.8,235.4987,271.477,"stopped",2.35],[0.952,0.2,348.6418,716.3944,"stopped",1.3542]],
  [[0.1127,0.3,484.337,473.1268,"stopped",1.6667],[0.1127,0.65,570.0407,517.7324,"stopped",2.1625],[0.4627,1,285.1226,417.1458,"stopped",2.5875],[-0.6873,0.5,605.3598,317.0102,"stopped",2.0583],[2.3127,0.8,465.7088,350.1542,"stopped",2.35],[1.4127,0.2,298.6308,566.8609,"stopped",1.3542]],
  [[0,0.3,260,450,"water",1.8292],[0,0.65,260,450,"water",0.9042],[0.35,1,260,450,"water",3.3292],[-0.8,0.5,552.9644,256.0566,"stopped",2.0375],[2.2,0.8,1042.2936,353.8304,"stopped",12.0083],[1.3,0.2,291.6549,564.0243,"stopped",1.3542]],
  [[-0.3161,0.3,465.453,556.0738,"stopped",1.6667],[-0.3161,0.65,859.1488,427.3091,"stopped",2.4],[0.0339,1,701.7413,657.9709,"stopped",2.5958],[-1.1161,0.5,456.815,237.8563,"stopped",2.1333],[1.8839,0.8,260.1119,276.1035,"stopped",2.35],[0.9839,0.2,335.5325,718.5347,"stopped",1.3542]],
];

for (const [i, rows] of LEGACY.entries()) {
  test(`Regression Bahn ${i + 1} „${COURSES[i].name}“: feste Schläge enden wie früher`, () => {
    const c = COURSES[i];
    for (const [a, p, x, y, event, seconds] of rows) {
      const r = simulateShot(c, c.tee, a, p);
      assert.equal(r.event, event, `Schlag ${a}/${p}`);
      assert.ok(Math.abs(r.ball.x - x) < 1e-3 && Math.abs(r.ball.y - y) < 1e-3, `Schlag ${a}/${p}: ${r.ball.x},${r.ball.y} statt ${x},${y}`);
      assert.ok(Math.abs(r.seconds - seconds) < 1e-3, `Schlag ${a}/${p}: ${r.seconds} s statt ${seconds} s`);
    }
  });
}

// ---- Neue Elemente -----------------------------------------------------------------------------

const arena = (extra) => ({ walls: [{ points: [[0, 0], [1600, 0], [1600, 900], [0, 900]], closed: true }], tee: [200, 450], hole: [1550, 50], par: 3, ...extra });

/** Ball mit fester Geschwindigkeit starten und bis zur Ruhe rollen lassen. */
function roll(c, start, vx, vy, t0 = 0, maxT = 40) {
  const ball = makeBall(start);
  ball.vx = vx;
  ball.vy = vy;
  ball.moving = true;
  ball.rollTime = 0;
  const events = [];
  let t = t0;
  while (ball.moving && t < t0 + maxT) {
    const e = step(c, ball, t);
    if (e) events.push(e);
    t += STEP;
  }
  return { ball, events, seconds: t - t0 };
}

test('Förderband: zieht einen ruhenden Ball auf Bandgeschwindigkeit und trägt ihn hinaus', () => {
  const c = arena({ zones: [{ type: 'belt', dir: [1, 0], speed: 400, poly: [[300, 400], [900, 400], [900, 500], [300, 500]] }] });
  const ball = makeBall([320, 450]);
  ball.vx = 1; // minimaler Anstoß, sonst rollt nichts
  ball.moving = true;
  let maxV = 0;
  for (let t = 0; ball.moving && t < 10; t += STEP) {
    step(c, ball, t);
    if (ball.x < 900) maxV = Math.max(maxV, ball.vx);
  }
  assert.ok(maxV > 250 && maxV <= 400, `Bandgeschwindigkeit ${maxV}`);
  assert.ok(ball.x > 900, 'Ball verlässt das Band in Laufrichtung');
  assert.equal(ball.moving, false);
});

test('Förderband gegen die Laufrichtung bremst stärker als Rasen', () => {
  const belt = arena({ zones: [{ type: 'belt', dir: [1, 0], speed: 400, poly: [[0, 300], [1600, 300], [1600, 600], [0, 600]] }] });
  const plain = arena({});
  const a = roll(belt, [1400, 450], -900, 0).ball.x;
  const b = roll(plain, [1400, 450], -900, 0).ball.x;
  assert.ok(a > b + 200, `Band ${a} vs. Rasen ${b}`);
});

test('Wind: schiebt seitlich, Böen schwanken periodisch zwischen 15 % und 100 %', () => {
  const z = { type: 'wind', dir: [0, 1], accel: 300, gust: 2, poly: [[0, 0], [1600, 0], [1600, 900], [0, 900]] };
  const c = arena({ zones: [z] });
  const { ball } = roll(c, [200, 300], 800, 0);
  assert.ok(ball.y > 340, `Wind hat den Ball nicht versetzt (y=${ball.y})`);
  const values = Array.from({ length: 200 }, (_, i) => windAccel(z, i * 0.05));
  assert.ok(Math.min(...values) >= 0.15 * 300 - 1e-9 && Math.max(...values) <= 300 + 1e-9);
  assert.ok(Math.abs(windAccel(z, 1.234) - windAccel(z, 1.234 + Math.PI)) < 1e-9, 'Periode 2π/gust');
  // ohne Böe konstant; ein Ball darf in einer Windzone (anders als auf einem Gefälle) liegen bleiben
  assert.equal(windAccel({ ...z, gust: 0 }, 3), 300);
  const calm = arena({ zones: [{ ...z, accel: 40, gust: 0 }] });
  assert.equal(roll(calm, [200, 300], 100, 0).ball.moving, false);
});

test('Gefälle mit eigener Beschleunigung: flacher Hang beschleunigt weniger als die Raketenrampe', () => {
  const zone = (accel) => arena({ zones: [{ type: 'boost', dir: [1, 0], accel, poly: [[100, 300], [700, 300], [700, 600], [100, 600]] }] });
  const soft = roll(zone(300), [120, 450], 50, 0).ball.x;
  const hard = roll(zone(undefined), [120, 450], 50, 0).ball.x;
  assert.ok(soft > 700 && hard > soft, `${soft} / ${hard}`);
});

test('Gummi-Bumper: stößt auch einen langsamen Ball kräftig zurück (Ereignis kick)', () => {
  const soft = arena({ bumpers: [{ x: 600, y: 450, r: 30 }] });
  const kick = arena({ bumpers: [{ x: 600, y: 450, r: 30, kick: true }] });
  const a = roll(soft, [450, 450], 400, 0);
  const b = roll(kick, [450, 450], 400, 0);
  assert.ok(b.events.includes('kick'));
  assert.ok(!a.events.includes('kick'));
  assert.ok(b.ball.x < a.ball.x - 100, `kick ${b.ball.x} vs. normal ${a.ball.x}`);
});

test('Pendel und Schieber bewegen sich deterministisch und periodisch', () => {
  const pend = { kind: 'pendulum', x: 800, y: 200, len: 200, amp: 0.6, speed: 1.5, r: 30 };
  const slide = { kind: 'slider', a: [500, 300], b: [500, 600], len: 120, angle: 0, w: 40, speed: 2 };
  for (const m of [pend, slide]) {
    const P = (Math.PI * 2) / m.speed;
    for (const t of [0, 0.4, 1.7, 3.3]) {
      const a = moverState(m, t);
      const b = moverState(m, t + P);
      assert.ok(Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6);
      // Geschwindigkeit passt zur Ableitung der Lage
      const c = moverState(m, t + 1e-5);
      assert.ok(Math.abs((c.x - a.x) / 1e-5 - a.vx) < 0.5 && Math.abs((c.y - a.y) / 1e-5 - a.vy) < 0.5);
    }
  }
  const s0 = moverState(slide, 0);
  assert.deepEqual([s0.x, s0.y], [500, 300]);
  const sh = moverState(slide, Math.PI / 2);
  assert.ok(Math.abs(sh.y - 600) < 1e-9);
  const p0 = moverState(pend, 0);
  assert.ok(Math.abs(p0.x - 800) < 1e-9 && Math.abs(p0.y - 400) < 1e-9);
});

test('Bewegliches Hindernis: Ball prallt ab, ein entgegenkommender Schieber stößt ihn zurück', () => {
  // Schieber steht bei t=0 an a (Geschwindigkeit 0) – Ball rollt hinein und prallt zurück
  const still = arena({ movers: [{ kind: 'slider', a: [700, 450], b: [700, 451], len: 200, angle: Math.PI / 2, w: 40, speed: 1 }] });
  const r = roll(still, [400, 450], 600, 0);
  assert.ok(r.events.includes('mover'));
  assert.ok(r.ball.x < 680, `Ball bei ${r.ball.x}`);
  // Schieber fährt dem Ball entgegen: kommt mit mehr Schwung zurück als von einer stehenden Wand
  const moving = arena({ movers: [{ kind: 'slider', a: [900, 450], b: [500, 450], len: 200, angle: Math.PI / 2, w: 40, speed: 1.2 }] });
  const m = roll(moving, [300, 450], 600, 0, 0);
  assert.ok(m.events.includes('mover'));
  assert.ok(m.ball.x < r.ball.x, `entgegen ${m.ball.x} vs. still ${r.ball.x}`);
});

test('Ball, der im Fahrweg liegen bleibt, wird an die nächste freie Stelle gelegt', () => {
  const c = arena({ movers: [{ kind: 'slider', a: [800, 200], b: [800, 700], len: 120, angle: 0, w: 40, speed: 1 }] });
  // sehr langsamer Ball mitten in der Schiene, zu einem Zeitpunkt, an dem der Schieber weit weg ist
  const { ball } = roll(c, [800, 450], 3, 0, Math.PI); // bei t=π steht der Schieber bei b
  assert.equal(ball.moving, false);
  assert.equal(inSweep(c.movers[0], ball.x, ball.y, 0), false);
  assert.ok(ball.moved);
  assert.ok(Math.abs(ball.x - 800) <= 120, `zu weit verlegt: ${ball.x}`);
});

test('Sicherheitsnetz: kein Ball rollt länger als MAX_ROLL', () => {
  // Band, das gegen eine Bande läuft und eine Steigung, die immer wieder zurückwirft – trotzdem Ruhe
  const c = arena({ zones: [{ type: 'boost', dir: [1, 0], accel: 2000, poly: [[0, 0], [1600, 0], [1600, 900], [0, 900]] }] });
  const r = roll(c, [800, 450], 0, 300, 0, 60);
  assert.equal(r.ball.moving, false);
  assert.ok(r.seconds <= MAX_ROLL + 0.01);
});

// ---- Bahndaten ---------------------------------------------------------------------------------

test('24 Bahnen in sechs Themenwelten, je Welt vier, alle Level vertreten, eindeutige Namen', () => {
  assert.equal(COURSES.length, 24);
  assert.equal(WORLDS.length, 6);
  for (let w = 0; w < WORLDS.length; w++) assert.equal(COURSES.filter((c) => c.world === w).length, 4, WORLDS[w]);
  for (const lv of [1, 2, 3]) assert.equal(COURSES.filter((c) => c.level === lv).length, 8, `Level ${lv}`);
  assert.equal(new Set(COURSES.map((c) => c.name)).size, 24);
  for (const c of COURSES) assert.ok(c.par >= 2 && c.par <= 5, `${c.name}: Par ${c.par}`);
});

for (const [i, c] of COURSES.entries()) {
  if (!c.movers?.length && !speedsOf(c).length) continue;
  test(`Bahn ${i + 1} „${c.name}“: bewegliche Teile halten Abstand zu Banden und laufen im gemeinsamen Takt`, () => {
    // Zeitabhängiges läuft mit ganzzahligen Vielfachen einer Grundfrequenz → der Zustand wiederholt sich
    const sp = speedsOf(c);
    const base = Math.min(...sp);
    for (const v of sp) assert.ok(Math.abs(v / base - Math.round(v / base)) < 1e-9, `${v} kein Vielfaches von ${base}`);
    // Zwischen Hindernis und Bande passt immer ein Ball (nichts wird eingeklemmt oder durch die Bande gedrückt)
    for (const m of c.movers ?? []) {
      const P = (Math.PI * 2) / Math.abs(m.speed);
      for (let k = 0; k < 400; k++) {
        const st = moverState(m, (k / 400) * P);
        const pts = st.kind === 'pendulum' ? [[st.x, st.y]] : Array.from({ length: 9 }, (_, j) => [st.seg[0][0] + (st.seg[1][0] - st.seg[0][0]) * j / 8, st.seg[0][1] + (st.seg[1][1] - st.seg[0][1]) * j / 8]);
        for (const p of pts) {
          for (const [a, b] of segmentsOf(c)) {
            const gap = distToSeg(p, a, b) - st.r;
            assert.ok(gap >= 2 * BALL_R + 4 || gap < -BALL_R, `${m.look ?? m.kind} kommt der Bande zu nah (${gap.toFixed(1)})`);
          }
          for (const b of c.bumpers ?? []) assert.ok(Math.hypot(p[0] - b.x, p[1] - b.y) - st.r - b.r >= 2 * BALL_R + 4, 'zu nah am Bumper');
        }
      }
      assert.equal(inSweep(m, ...c.tee), false, 'Abschlag im Fahrweg');
      assert.equal(inSweep(m, ...c.hole), false, 'Loch im Fahrweg');
    }
  });
}

// ---- Bahnauswahl -------------------------------------------------------------------------------

function seededRng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

test('Bahnauswahl: richtige Anzahl, keine Doppelten, Schwierigkeit steigt an', () => {
  for (let seed = 1; seed <= 60; seed++) {
    for (const n of HOLE_COUNTS) {
      for (const d of ['mixed', 'easy', 'hard']) {
        const holes = pickHoles(n, seededRng(seed), undefined, d);
        assert.equal(holes.length, n);
        assert.equal(new Set(holes).size, n);
        const levels = holes.map((h) => COURSES[h].level);
        for (let k = 1; k < n; k++) assert.ok(levels[k] >= levels[k - 1], `${d}/${n}: ${levels}`);
        if (d === 'easy' && n <= 12) assert.ok(!levels.includes(3), `leicht ohne knifflige Bahnen: ${levels}`);
        if (d === 'hard' && n <= 12) assert.ok(!levels.includes(1), `knifflig ohne leichte Bahnen: ${levels}`);
        if (d === 'mixed' && n >= 3) assert.ok(levels[0] === 1 && levels[n - 1] === 3, `gemischt: leicht → knifflig ${levels}`);
      }
    }
  }
});

test('Bahnauswahl: thematisch abwechslungsreich – nie zweimal dieselbe Welt hintereinander', () => {
  for (let seed = 1; seed <= 80; seed++) {
    for (const n of [3, 6, 9, 12]) {
      const holes = pickHoles(n, seededRng(seed), undefined, 'mixed');
      const worlds = holes.map((h) => COURSES[h].world);
      for (let k = 1; k < n; k++) assert.notEqual(worlds[k], worlds[k - 1], `${n}: ${worlds}`);
      // bei bis zu sechs Bahnen jede Welt höchstens einmal, darüber höchstens zweimal
      const counts = new Map();
      for (const w of worlds) counts.set(w, (counts.get(w) ?? 0) + 1);
      assert.ok(Math.max(...counts.values()) <= Math.ceil(n / WORLDS.length), `${n}: ${worlds}`);
    }
  }
});

test('Bahnauswahl: mehrere Partien eines Abends wiederholen keine Bahn, solange Ungespieltes da ist', async () => {
  const { markUsed, freshPool } = await import('../web/core/used-store.js');
  const key = `golf-test-${Date.now()}`;
  const name = (i) => COURSES[i].name;
  const prefer = (group, need) => {
    const fresh = freshPool(key, group.map(name), (x) => x, need);
    return group.filter((i) => fresh.includes(name(i)));
  };
  const seen = new Set();
  const rng = seededRng(7);
  for (let game = 0; game < 4; game++) {
    const holes = pickHoles(6, rng, prefer);
    for (const h of holes) assert.ok(!seen.has(h), `Partie ${game + 1}: ${name(h)} schon gespielt`);
    holes.forEach((h) => seen.add(h));
    markUsed(key, holes.map(name));
  }
  assert.equal(seen.size, 24);
  // danach geht es von vorn los – ohne Fehler
  assert.equal(pickHoles(6, rng, prefer).length, 6);
});

// ---- TV-Ablauf (ohne Browser) ----
async function golfTv(n, { connected } = {}) {
  globalThis.localStorage ??= undefined;
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/golf/tv.js')).default;
  const g = run(def, players(n), { holes: 3, level: 'easy' }, {
    connected,
    patch: (game) => { for (const k of ['renderStatic', 'banner', 'showWait', 'renderHead', 'renderCard', 'ripple']) game[k] = () => {}; },
  });
  g.tick = (ms) => g.advance(ms, 10, () => g.game.update(0.01));
  g.views = (id) => g.sent.filter(([to, d]) => to === id && d.type === 'view').map(([, d]) => d.view);
  return g;
}

test('Golf-TV: Intro übersprungen → dessen Timer startet den Zug nicht noch einmal', async () => {
  const g = await golfTv(1);
  g.tick(500);
  g.game.onSkip(); // Spielleitung überspringt die Bahn-Einblendung
  g.tick(300);
  const seq = g.game.turnSeq;
  g.msg('p1', { action: 'shoot', angle: Math.PI / 2, power: 0.5 }); // quer zur Bahn
  g.tick(3000); // Intro-Timer (2,2 s) ist längst abgelaufen
  assert.equal(g.error, null);
  g.tick(10000); // Ball rollt aus
  const after = g.views('p1');
  assert.equal(after.at(-1), 'golf.aim', 'nach dem Ausrollen wieder zielen');
  assert.equal(g.game.turnSeq, seq + 1, 'genau ein Zugwechsel');
  assert.equal(g.game.logic.strokes.p1[0], 1);
});

test('Golf-TV: Letzte:r Offene mit gesperrtem Handy – weiter warten statt sofort Maximum, aber begrenzt', async () => {
  for (const back of [true, false]) {
    const online = { p1: true, p2: true };
    const g = await golfTv(2, { connected: (id) => online[id] });
    g.tick(3000);
    const l = g.game.logic;
    const [first, last] = l.order;
    // first hat schon eingelocht, last ist dran
    l.finished.add(first);
    l.advanceTurn();
    g.game.onTurnChange();
    assert.equal(l.current, last);
    online[last] = false;
    g.game.onPlayerLeft(last);
    g.tick(40_000); // weit über die 15-s-Wartefrist hinaus
    assert.equal(l.phase, 'aim', 'Bahn läuft noch');
    assert.equal(g.game.waitingFor, last);
    assert.equal(g.toasts.length, 0);
    if (back) {
      online[last] = true;
      g.game.onPlayerReturned(last);
      assert.equal(l.current, last);
      assert.equal(g.game.waitingFor, null);
      assert.equal(l.strokes[last][0], 0, 'kein Maximum gebucht');
    } else {
      g.tick(21_000); // harte Obergrenze 60 s
      assert.equal(l.phase, 'holeDone');
      assert.equal(l.strokes[last][0], l.maxStrokes);
      assert.match(g.toasts.join(' '), /nicht zurückgekommen/);
    }
    assert.equal(g.error, null);
  }
});

test('Minigolf-Texte: Abstand zu Par, Einloch-Stempel ohne Emoji, neutrale Namen außerhalb der Saison', async () => {
  const { relLabel, sunkLabel } = await import('../web/games/golf/tv.js');
  const { worldName, courseName } = await import('../web/games/golf/courses.js');
  assert.equal(relLabel(0), '±0');
  assert.equal(relLabel(2), '+2');
  assert.equal(relLabel(-3), '−3');
  assert.equal(sunkLabel(1, 3), 'Hole-in-one!');
  for (let s = 1; s <= 8; s++) assert.doesNotMatch(sunkLabel(s, 3), /\p{Extended_Pictographic}/u);
  const wintry = /Winter|Schnee|Silvester|Sekt|Feuerwerk|Rakete|Kamin|Rodel|Zugefroren|Mitternacht|Degorgier|Rüttel/;
  for (const c of COURSES) {
    assert.doesNotMatch(courseName(c, false), wintry, c.name);
    assert.doesNotMatch(worldName(c, false), wintry, c.name);
    assert.equal(courseName(c, true), c.name);
  }
});

// Namensschild am aktiven Ball läuft nie aus dem Bild: links zu wenig Platz → rechts neben dem Fähnchen
import { drawTag } from '../web/games/golf/render.js';

test('drawTag: Namensschild bleibt zwischen minX und maxX', () => {
  const calls = [];
  const g = new Proxy({}, { get: (t, k) => (k === 'drawImage' ? (...a) => calls.push(a) : k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  const name = { width: 260, height: 50 };
  const tag = { width: 56, height: 56 };
  const nameX = (x, o = {}) => {
    calls.length = 0;
    drawTag(g, x, 400, tag, { name, minX: 0, maxX: 1600, ...o });
    return calls.find((c) => c[0] === name)[1];
  };
  assert.equal(nameX(600), 600 - 260 + 6); // Normalfall: links vom Ball, wie bisher
  const left = nameX(60); // Ball an der linken Bande
  assert.ok(left >= 0 && left > 60, `rechts vom Ball: ${left}`);
  assert.ok(nameX(1590, { maxX: 1600 }) + 260 <= 1600);
});

test('Bedenkzeit: allein 60 s, ab zwei Spielern 40 s; Wartende dürfen vorzielen', async () => {
  const { run, players, stub } = await import('./stub-game.mjs');
  const def = (await import('../web/games/golf/tv.js')).default;
  const patch = (game) => { game.head = stub; game.renderCard = () => {}; game.note = () => {}; };
  const solo = run(def, players(1), { holes: 3 }, { patch });
  assert.equal(solo.game.turnMs, 60_000);
  // Ohne DOM: Bahn gilt als gestartet, dann die Ansichten der Handys abfragen
  const g = run(def, players(3), { holes: 3 }, { patch });
  assert.equal(g.game.turnMs, 40_000);
  const game = g.game;
  game.stage = 'play';
  game.turnDeadline = g.ctx.now() + game.turnMs;
  g.sent.length = 0;
  game.syncEveryone();
  const cur = game.logic.current;
  const last = (id) => g.sent.filter(([to]) => to === id).pop()?.[1];
  const aim = last(cur);
  assert.equal(aim.view, 'golf.aim');
  assert.equal(aim.turnMs, 40_000);
  const other = game.logic.players.map((p) => p.id).find((id) => id !== cur);
  const wait = last(other);
  assert.equal(wait.view, 'golf.wait');
  assert.equal(wait.preaim, true);
  assert.match(wait.prep, /^[0-9a-z]+:0:0$/);
  assert.equal(aim.prep, wait.prep);
  // Zwischenstand: kein Vorzielen
  game.stage = 'card';
  game.syncPlayer(other);
  assert.equal(last(other).preaim, false);
});

test('Vorzielen: Schlüssel trennt Partien – ein alter vorbereiteter Schlag taucht in der nächsten Partie nicht auf', async () => {
  const { run, players, stub } = await import('./stub-game.mjs');
  const def = (await import('../web/games/golf/tv.js')).default;
  const patch = (game) => { game.head = stub; game.renderCard = () => {}; game.note = () => {}; };
  const keys = [];
  for (let i = 0; i < 2; i++) {
    const g = run(def, players(2), { holes: 3 }, { patch });
    g.game.stage = 'play';
    g.sent.length = 0;
    g.game.syncEveryone();
    keys.push(g.sent.find(([id]) => id === 'p1')[1].prep);
  }
  assert.notEqual(keys[0], keys[1], 'gleiche Bahn, gleiche Schläge – aber andere Partie');
  assert.match(keys[0], /:0:0$/);
});

test('Vorzielen am Handy: anderer Schlüssel verwirft, Verlassen des Spiels verwirft', async () => {
  const { _prep } = await import('../web/games/golf/phone.js');
  _prep.set({ key: 'a:0:1', angle: 1, power: 0.7, sx: 0.5, sy: 0.5 });
  assert.equal(_prep.preparedFor('a:0:1').power, 0.7);
  assert.equal(_prep.preparedFor('b:0:1'), null, 'andere Partie');
  assert.equal(_prep.get(), null, 'und weg ist er');
  // Wechsel zwischen Minigolf-Ansichten (wait → aim) behält ihn
  _prep.set({ key: 'a:0:1', angle: 1, power: 0.7 });
  _prep.leave();
  _prep.enter();
  await new Promise((r) => setTimeout(r, 5));
  assert.ok(_prep.get());
  // Danach keine Minigolf-Ansicht mehr (Spielende, Lobby, Aussetzen) → verworfen
  _prep.leave();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(_prep.get(), null);
});

test('Golf-TV: Aussetzen am Zug kostet einen Schlag wie ein Zeitablauf, auch bei sofortiger Rückkehr', async () => {
  const online = { p1: true, p2: true };
  const away = {};
  globalThis.localStorage ??= undefined;
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/golf/tv.js')).default;
  const g = run(def, players(2), { holes: 3, level: 'easy' }, {
    connected: (id) => online[id],
    ctx: { isAway: (id) => !!away[id] },
    patch: (game) => { for (const k of ['renderStatic', 'banner', 'showWait', 'renderHead', 'renderCard', 'ripple']) game[k] = () => {}; },
  });
  g.tick = (ms) => g.advance(ms, 10, () => g.game.update(0.01));
  g.tick(3000);
  const l = g.game.logic;
  const cur = l.current;
  const other = l.order.find((id) => id !== cur);
  online[cur] = false;
  away[cur] = true;
  g.game.onPlayerLeft(cur);
  assert.equal(l.strokes[cur][0], 1, '+1 Schlag');
  assert.equal(l.current, other);
  online[cur] = true;
  away[cur] = false;
  g.game.onPlayerReturned(cur);
  assert.equal(l.strokes[cur][0], 1);
  assert.match(g.toasts.join(' '), /\+1 Schlag/);
  assert.equal(g.error, null);
});
