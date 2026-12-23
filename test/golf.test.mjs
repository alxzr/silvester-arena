import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeBall, shoot, step, simulateShot, pointInPoly, segmentsOf, zoneAt, moverState, inSweep, windAccel, wallsOf, reach, launchSpeed,
  BALL_R, HOLE_R, PORTAL_R, BEAM, STEP, MAX_ROLL,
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

// ---- Regression: feste Schläge auf den ersten 12 Bahnen -------------------------------------------
// Aufgenommen mit dem Roll-Modell (Gleiten → Rollen, Lochkante): [Winkel, Kraft, x, y, Ereignis, Sekunden] je Bahn.
const RECORDED = [
  [[0,0.3,525.7995,450,"stopped",0.9583],[0,0.65,941.6855,450,"stopped",1.6708],[0.35,1,1295.0003,392.2636,"stopped",2.1125],[-0.8,0.5,552.3141,434.3824,"stopped",1.1333],[2.2,0.8,333.258,363.7701,"stopped",1.2125],[1.3,0.2,351.9166,564.967,"stopped",0.725]],
  [[0,0.3,465.7995,450,"stopped",0.9583],[0,0.65,881.6855,450,"stopped",1.6708],[0.35,1,1265.8171,522.8297,"stopped",2.1375],[-0.8,0.5,520.2795,311.1009,"stopped",1.1958],[2.2,0.8,312.6437,484.3959,"stopped",1.2667],[1.3,0.2,291.9166,564.967,"stopped",0.725]],
  [[0.3523,0.3,463.1596,356.0126,"stopped",0.9583],[0.3523,0.65,818.618,349.9616,"stopped",1.575],[0.7023,1,844.3088,211.1173,"stopped",1.6458],[-0.4477,0.5,631.5483,199.8156,"stopped",1.2917],[2.5523,0.8,394.1735,307.3774,"stopped",1.2375],[1.6523,0.2,260.2861,403.919,"stopped",0.725]],
  [[0,0.3,465.7995,450,"stopped",0.9583],[0,0.65,1336.5019,450,"sunk",2.0417],[0.35,1,260,450,"water",0.5542],[-0.8,0.5,534.5325,248.9892,"stopped",1.2375],[2.2,0.8,321.3579,544.3561,"stopped",1.2875],[1.3,0.2,291.9166,564.967,"stopped",0.725]],
  [[0,0.3,525.7995,450,"stopped",0.9583],[0,0.65,739.3708,511.4331,"stopped",1.3875],[0.35,1,530.3203,568.1097,"stopped",1.6333],[-0.8,0.5,576.5881,326.3008,"stopped",1.1875],[2.2,0.8,355.0741,463.7796,"stopped",1.2708],[1.3,0.2,351.9166,564.967,"stopped",0.725]],
  [[1.54,0.3,285.3415,370.9398,"stopped",0.7875],[1.54,0.65,292.5787,172.5893,"stopped",1.2042],[1.89,1,202.1978,252.0616,"stopped",1.2667],[0.74,0.5,533.9126,321.9952,"stopped",1.1542],[3.74,0.8,382.7573,265.2319,"stopped",1.2333],[2.84,0.2,166.0703,325.4415,"stopped",0.725]],
  [[0.3006,0.3,496.5712,360.9359,"stopped",0.9583],[0.3006,0.65,368.7323,440.0864,"stopped",1.2958],[0.6506,1,225.3198,704.8146,"stopped",1.6292],[-0.4994,0.5,488.0323,185.0541,"stopped",1.0875],[2.5006,0.8,433.6182,644.2972,"stopped",1.4833],[1.6006,0.2,296.4445,419.2621,"stopped",0.725]],
  [[0,0.3,675.7995,450,"stopped",0.9583],[0,0.65,798.8723,450,"sunk",0.5458],[0.35,1,579.3931,485.7636,"stopped",1.3583],[-0.8,0.5,767.4819,143.7011,"stopped",1.3833],[2.2,0.8,788.0094,711.2957,"stopped",1.4458],[1.3,0.2,501.9166,564.967,"stopped",0.725]],
  [[-0.348,0.3,473.4632,549.8186,"stopped",0.9583],[-0.348,0.65,1069.9168,333.4469,"stopped",2.0917],[0.002,1,732.113,626.1116,"stopped",1.75],[-1.148,0.5,455.1963,230.6149,"stopped",1.3833],[1.852,0.8,178.3148,410.602,"stopped",1.3583],[0.952,0.2,349.2093,717.1913,"stopped",0.725]],
  [[0.1127,0.3,484.4939,473.1445,"stopped",0.9583],[0.1127,0.65,597.5036,510.896,"stopped",1.3958],[0.4627,1,462.3441,514.6088,"stopped",1.6],[-0.6873,0.5,579.2935,308.1968,"stopped",1.2333],[2.3127,0.8,329.7369,502.0807,"stopped",1.2458],[1.4127,0.2,298.7848,567.8271,"stopped",0.725]],
  [[0,0.3,260,450,"water",1.4333],[0,0.65,260,450,"water",0.8625],[0.35,1,260,450,"water",3.1292],[-0.8,0.5,534.5325,248.9892,"stopped",1.2375],[2.2,0.8,321.3579,544.3561,"stopped",1.2875],[1.3,0.2,291.9166,564.967,"stopped",0.725]],
  [[-0.3161,0.3,465.6031,556.0247,"stopped",0.9583],[-0.3161,0.65,860.8841,426.7415,"stopped",1.6708],[0.0339,1,773.4087,652.7914,"stopped",1.8417],[-1.1161,0.5,457.5265,236.4009,"stopped",1.3833],[1.8839,0.8,194.9907,424.5575,"stopped",1.3333],[0.9839,0.2,336.0742,719.3493,"stopped",0.725]],
];

for (const [i, rows] of RECORDED.entries()) {
  test(`Regression Bahn ${i + 1} „${COURSES[i].name}“: feste Schläge enden wie aufgenommen`, () => {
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
  const r = roll(still, [400, 450], 900, 0);
  assert.ok(r.events.includes('mover'));
  assert.ok(r.ball.x < 680, `Ball bei ${r.ball.x}`);
  // Schieber fährt dem Ball entgegen: kommt mit mehr Schwung zurück als von einer stehenden Wand
  const moving = arena({ movers: [{ kind: 'slider', a: [900, 450], b: [500, 450], len: 200, angle: Math.PI / 2, w: 40, speed: 1.2 }] });
  const m = roll(moving, [300, 450], 900, 0, 0);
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

// ---- Ball-Modell -------------------------------------------------------------------------------

const speedOf = (b) => Math.hypot(b.vx, b.vy);

test('Gleiten geht in Rollen über: erst bremst die Reibung stark, ab 5/7 des Tempos rollt der Ball gleichmäßig aus', () => {
  const c = arena({});
  const ball = makeBall([200, 450]);
  shoot(ball, 0, 0.8);
  const v0 = speedOf(ball);
  assert.equal(ball.rx, 0, 'nach dem Schlag dreht sich der Ball noch nicht');
  const v = [v0];
  let rollAt = null;
  for (let t = 0; ball.moving; t += STEP) {
    step(c, ball, t);
    v.push(speedOf(ball));
    if (rollAt === null && Math.abs(ball.vx - ball.rx) < 0.01) rollAt = v.length - 1;
  }
  assert.ok(rollAt * STEP > 0.05 && rollAt * STEP < 0.5, `rollt nach ${rollAt * STEP} s`);
  assert.ok(Math.abs(v[rollAt] / v0 - 5 / 7) < 0.01, `Tempo beim Rollbeginn: ${v[rollAt] / v0}`);
  const dv = (i) => (v[i] - v[i + 1]) / STEP;
  assert.ok(dv(2) > 2 * dv(rollAt + 5), 'Gleiten bremst deutlich stärker');
  // gleichmäßig: Verzögerung am Anfang und am Ende des Rollens gleich
  assert.ok(Math.abs(dv(rollAt + 5) - dv(v.length - 10)) < 1);
});

test('Reichweite: jede Stärke rollt auf freiem Rasen genau reach(power) weit, wie im früheren Modell', () => {
  const lane = { walls: [{ points: [[0, 0], [3000, 0], [3000, 900], [0, 900]], closed: true }], tee: [100, 450], hole: [2900, 50] };
  // Strecken der früheren Physik (3.3.0), gemessen auf derselben freien Bahn
  for (const [power, old] of [[0.1, 52], [0.3, 205], [0.5, 425], [0.7, 689], [0.9, 987], [1, 1146]]) {
    const d = simulateShot(lane, lane.tee, 0, power).ball.x - 100;
    assert.ok(Math.abs(d - reach(power)) < 4, `${power}: ${d} statt ${reach(power)}`);
    assert.ok(Math.abs(d - old) < 6, `${power}: ${d}, früher ${old}`);
  }
});

test('Bande: harter Aufprall verliert anteilig mehr Schwung als sanfter, nie kommt Schwung dazu', () => {
  const c = arena({});
  const keep = (v) => {
    const ball = makeBall([1600 - BALL_R - 1, 450]);
    Object.assign(ball, { vx: v, rx: v, moving: true });
    for (let t = 0; t < 1 && ball.vx > 0; t += STEP) step(c, ball, t);
    return -ball.vx / v;
  };
  const [soft, mid, hard] = [200, 600, 1200].map(keep);
  assert.ok(soft > mid + 0.03 && mid > hard + 0.03, `${soft} / ${mid} / ${hard}`);
  assert.ok(soft < 0.9 && hard > 0.5);
});

test('Lochkante: langsam fällt der Ball, schnell streift er sie, verliert Schwung und läuft aus', () => {
  const c = arena({ hole: [600, 450] });
  const at = (v, dy = 0) => {
    const ball = makeBall([560, 450 + dy]);
    Object.assign(ball, { vx: v, rx: v, moving: true });
    const events = [];
    let after = null; // Tempo kurz hinter dem Loch
    for (let t = 0; ball.moving && t < 20; t += STEP) {
      const e = step(c, ball, t);
      if (e) events.push(e);
      if (ball.x > 700) after ??= speedOf(ball);
    }
    return { ball, events, after };
  };
  for (const v of [200, 350, 500]) {
    const r = at(v);
    assert.equal(r.events[r.events.length - 1], 'sunk', `mittig mit ${v}`);
    assert.ok(r.ball.sunk && !r.ball.moving);
  }
  // außermittig fällt nur, wer langsam ist
  assert.ok(at(200, 14).ball.sunk);
  const lip = at(600, 14);
  assert.equal(lip.ball.sunk, false);
  assert.ok(lip.events.includes('rim'));
  const over = at(1200);
  assert.equal(over.ball.sunk, false, 'mit vollem Tempo springt er über das Loch');
  assert.ok(over.events.includes('rim'));
  assert.equal(over.events[over.events.length - 1], 'stopped');
  assert.equal(over.ball.z, 0);
  assert.ok(over.after < at(1200, 60).after - 20, `die Kante kostet Schwung: ${over.after}`);
});

test('Lochkante: an keiner Stelle bleibt ein Ball hängen oder halb im Loch liegen', () => {
  const c = arena({ hole: [600, 450] });
  for (let k = 0; k < 600; k++) {
    const off = -30 + (k % 61);
    const v = 60 + ((k * 37) % 900);
    const { ball, seconds } = roll(c, [540, 450 + off], v, 0);
    assert.equal(ball.moving, false);
    assert.ok(seconds < 6, `Versatz ${off}, Tempo ${v}: ${seconds} s`);
    if (!ball.sunk) {
      assert.equal(ball.z, 0);
      assert.ok(Math.hypot(ball.x - 600, ball.y - 450) >= HOLE_R, `Versatz ${off}, Tempo ${v}: liegt auf dem Loch`);
    }
  }
});

test('Kein Tunneln: bei Höchsttempo überquert kein Ball eine Bande, auch nicht an Ecken und Zwischenwänden', () => {
  const cross = ([ax, ay], [bx, by], [cx, cy]) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
  for (const c of COURSES) {
    const rooms = c.walls.filter((w) => w.closed).map((w) => w.points);
    for (let k = 0; k < 72; k++) {
      const ball = makeBall(c.tee);
      const a = (k / 72) * Math.PI * 2;
      Object.assign(ball, { vx: Math.cos(a) * 1800, vy: Math.sin(a) * 1800, moving: true });
      for (let t = k * 0.13; ball.moving && t < 40; t += STEP) {
        const p = [ball.x, ball.y];
        const e = step(c, ball, t);
        if (!ball.moving) break;
        const q = [ball.x, ball.y];
        assert.ok(rooms.some((r) => pointInPoly(q, r)), `${c.name}, ${k * 5}°: draußen bei ${q}`);
        if (e === 'portal') continue;
        for (const [u, w] of segmentsOf(c)) {
          assert.ok(cross(p, q, u) * cross(p, q, w) >= 0 || cross(u, w, p) * cross(u, w, q) >= 0, `${c.name}, ${k * 5}°: durch die Bande bei ${q}`);
        }
      }
    }
  }
});

test('Ball klemmt am Bandende an der Bande: er gilt nach kurzer Zeit als liegend und rollt nicht bis MAX_ROLL', () => {
  const c = arena({ zones: [{ type: 'belt', dir: [1, 0], speed: 400, poly: [[1000, 300], [1600, 300], [1600, 600], [1000, 600]] }] });
  const { ball, seconds } = roll(c, [1100, 450], 100, 0);
  assert.equal(ball.moving, false);
  assert.ok(ball.x > 1580 && seconds < 10, `${ball.x} nach ${seconds} s`);
  // Drall an der Bandkante: auf dem Rasen zieht er den Ball aufs Band, das Band schiebt ihn wieder hinunter
  const edge = makeBall([999, 450]);
  Object.assign(edge, { rx: 250, moving: true });
  let t = 0;
  while (edge.moving && t < MAX_ROLL) t += step(arena({ zones: [{ type: 'belt', dir: [-1, 0], speed: 480, poly: c.zones[0].poly }] }), edge, t) === 'stopped' ? 0 : STEP;
  assert.ok(t < 10, `tänzelt ${t} s an der Bandkante`);
});

test('Determinismus: gleicher Schlag, gleicher Zeitpunkt → bitgleiches Ergebnis auf jeder Bahn', () => {
  for (const c of COURSES) {
    const a = simulateShot(c, c.tee, 0.7, 0.9, 20, 1.3);
    const b = simulateShot({ ...c }, c.tee, 0.7, 0.9, 20, 1.3);
    assert.deepEqual([b.ball.x, b.ball.y, b.event, b.seconds], [a.ball.x, a.ball.y, a.event, a.seconds], c.name);
  }
});

test('Abschlagtempo wächst mit der Stärke und bleibt unter dem Tempolimit', () => {
  for (let p = 0; p < 1; p += 0.05) assert.ok(launchSpeed(p + 0.05) > launchSpeed(p));
  assert.ok(launchSpeed(1) < 1800);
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

for (const [i, c] of COURSES.entries()) {
  if (!wallsOf(c).some((w) => w.half) && !c.spinners?.length) continue;
  test(`Bahn ${i + 1} „${c.name}“: neben Zwischenwänden (mit Dicke) bleiben Abschlag, Loch, Kamine und Durchgänge frei`, () => {
    const inner = wallsOf(c).filter((w) => w.half);
    for (const w of inner) assert.equal(w.half, BEAM);
    const clear = (p, need, what) => {
      for (const { seg, half } of inner) assert.ok(distToSeg(p, ...seg) - half >= need, `${what} ${p} zu nah an der Zwischenwand`);
    };
    clear(c.tee, BALL_R + 5, 'Abschlag');
    clear(c.hole, HOLE_R + BALL_R, 'Loch');
    for (const p of c.portals ?? []) for (const e of [p.a, p.b]) clear(e, (p.r ?? PORTAL_R) + BALL_R, 'Kamin');
    // freie Enden: bis zur nächsten anderen Bande, zum Bumper und zum Wasser passt der Ball bequem durch
    for (const w of c.walls.filter((x) => !x.closed)) {
      for (const end of [w[0], w[w.length - 1]]) {
        const others = wallsOf(c).filter(({ seg }) => !w.some((q) => seg.includes(q)));
        for (const { seg, half } of others) {
          const gap = distToSeg(end, ...seg) - half - BEAM;
          assert.ok(gap < 0 || gap >= 4 * BALL_R, `Durchgang bei ${end} nur ${gap.toFixed(0)}`);
        }
        for (const b of c.bumpers ?? []) {
          const gap = Math.hypot(end[0] - b.x, end[1] - b.y) - b.r - BEAM;
          assert.ok(gap < 0 || gap >= 2 * BALL_R + 4, `Bumper bei ${end}: ${gap.toFixed(0)}`);
        }
      }
    }
    // zwischen beweglichem Hindernis und Zwischenwand passt der Ball auch mit deren Dicke
    for (const m of c.movers ?? []) {
      for (let k = 0; k < 200; k++) {
        const st = moverState(m, (k / 200) * ((Math.PI * 2) / Math.abs(m.speed)));
        for (const p of st.kind === 'pendulum' ? [[st.x, st.y]] : st.seg) {
          for (const { seg, half } of inner) {
            const gap = distToSeg(p, ...seg) - st.r - half;
            assert.ok(gap >= 2 * BALL_R || gap < -BALL_R, `${m.look} an der Zwischenwand: ${gap.toFixed(1)}`);
          }
        }
      }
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

test('Golf-TV: Ton folgt der Physik – Härte, Untergrund, keine Kaskaden, Ruhe bei Pause, Aussetzen und Spielende', async () => {
  globalThis.localStorage ??= undefined;
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/golf/tv.js')).default;
  const heard = [];
  const sound = Object.fromEntries(['wall', 'bump', 'boing', 'rim', 'roll'].map((k) => [k, (...a) => heard.push([k, ...a])]));
  const online = { p1: true, p2: true };
  const g = run(def, players(2), { holes: 3, level: 'easy' }, {
    sound, connected: (id) => online[id],
    patch: (game) => { for (const k of ['renderStatic', 'banner', 'showWait', 'renderHead', 'renderCard', 'ripple', 'draw']) game[k] = () => {}; },
  });
  const { game } = g;
  const doc = globalThis.document;
  globalThis.document = { ...doc, body: { classList: { contains: () => false } } };
  const rolls = () => heard.filter(([k]) => k === 'roll').at(-1).slice(1);
  try {
    g.advance(3000, 10, () => game.update(0.01));
    game.rollSound();
    assert.deepEqual(rolls(), [], 'Ball liegt: still');
    const l = game.logic;
    const b = l.currentBall;
    l.course.zones = undefined;
    g.msg(l.current, { action: 'shoot', angle: 0, power: 0.6 });
    game.rollSound();
    assert.equal(rolls()[0], 'rasen');
    assert.ok(rolls()[1] > 0);
    const area = [[-1e4, -1e4], [1e4, -1e4], [1e4, 1e4], [-1e4, 1e4]];
    for (const [type, name] of [['ice', 'eis'], ['snow', 'schnee'], ['belt', 'holz'], ['boost', 'rasen']]) {
      l.course.zones = [{ type, poly: area, dir: [1, 0], speed: 200 }];
      game.rollSound();
      assert.equal(rolls()[0], name);
    }
    // auf dem Band mitfahrend oder davor hängend: kein Dauerton
    l.course.zones = [{ type: 'belt', poly: area, dir: [1, 0], speed: 200 }];
    for (const vx of [200, 0]) {
      Object.assign(b, { vx, vy: 0 });
      game.rollSound();
      assert.ok(rolls()[1] <= 0, `Band, Balltempo ${vx}`);
    }
    Object.assign(b, { vx: 500, vy: 0 });
    g.ctx.paused = true;
    game.rollSound();
    assert.deepEqual(rolls(), [], 'Pause');
    g.ctx.paused = false;
    game.rollSound();
    assert.ok(rolls()[1] > 0);
    globalThis.document.body.classList.contains = () => true;
    game.rollSound();
    assert.deepEqual(rolls(), [], 'Sparmodus');
    globalThis.document.body.classList.contains = () => false;
    game.stage = 'card';
    game.rollSound();
    assert.deepEqual(rolls(), [], 'Bahn vorbei');
    game.stage = 'play';

    // Stöße: hart lauter als sanft, dichtes Rattern wird ausgesiebt
    heard.length = 0;
    l.time = 100;
    game.knock('wall', 1500);
    l.time += 0.02;
    game.knock('wall', 1200);
    l.time += 1;
    game.knock('wall', 200);
    l.time += 0.05;
    game.knock('rim', 900);
    assert.deepEqual(heard.map(([k]) => k), ['wall', 'wall', 'rim'], 'nur, was deutlich härter ist, klingt sofort danach');
    assert.equal(heard[0][1], 1);
    assert.ok(heard[1][1] < 0.25);
    heard.length = 0;
    for (let i = 0; i < 100; i++) { l.time += 0.01; game.knock('wall', 30); }
    assert.ok(heard.length <= 3, `anliegender Ball rattert (${heard.length})`);

    heard.length = 0;
    game.refs.scene = {};
    game.destroy();
    assert.deepEqual(rolls(), [], 'Spielende und Seitenwechsel');
    assert.equal(g.error, null);
  } finally {
    globalThis.document = doc;
  }
});

test('Golf-TV mit 3D: Ansage wartet auf die Bahn, erst danach laufen Ansage- und Zuguhr; Überspringen wird gemerkt', async () => {
  for (const skip of [false, true]) {
    const g = await golfTv(1);
    const { game } = g;
    // zweite Bahn: Die 3D-Bühne braucht noch
    const shown = [];
    game.view3d = { prepare: () => shown.length > 0, show() {}, draw() {}, dispose() {} };
    game.enter3d = () => { game.shown = '3d'; };
    game.stage = 'card';
    game.nextHole();
    const tick = (ms) => g.advance(ms, 20, () => game.draw(g.ctx.now() / 1000));
    tick(4000);
    assert.equal(game.stage, 'intro');
    if (skip) game.onSkip();
    assert.equal(game.stage, 'intro', 'nie losspielen, bevor die Bahn zu sehen ist');
    shown.push(1);
    tick(60);
    assert.equal(game.stage, skip ? 'play' : 'intro');
    tick(2300);
    assert.equal(game.stage, 'play');
    assert.ok(game.turnDeadline - g.ctx.now() > 57_000, 'Bedenkzeit beginnt erst jetzt');
    // Kommt die 3D-Bühne gar nicht, geht es nach kurzer Zeit in 2D weiter
    shown.length = 0;
    game.draw2d = () => {};
    game.stage = 'card';
    game.nextHole();
    tick(6200);
    assert.equal(game.shown, '2d');
    shown.push(1);
    tick(2400);
    assert.deepEqual([game.stage, game.shown], ['play', '2d'], 'mitten in der Bahn wird nicht gewechselt');
    assert.equal(g.error, null);
  }
});
