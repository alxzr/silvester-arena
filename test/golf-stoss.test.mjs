// Minigolf: Bälle stoßen sich gegenseitig weg – Regeln (logic.js), Stoß (physics.js) und was TV und Handy daraus machen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeBall, shoot, step, collideBalls, pointInPoly, zoneAt, inSweep, BALL_R, STEP, MAX_ROLL,
} from '../web/games/golf/physics.js';
import { COURSES } from '../web/games/golf/courses.js';
import { GolfGame, EXTRA_STROKES } from '../web/games/golf/logic.js';

const PLAYERS = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id.toUpperCase() }));
const field = (extra) => ({ walls: [{ points: [[0, 0], [1600, 0], [1600, 900], [0, 900]], closed: true }], tee: [100, 800], hole: [1500, 100], par: 3, ...extra });
const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const water = (x0, y0, x1, y1) => ({ type: 'water', poly: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });

/** Partie mit Bällen, die schon einmal geschlagen wurden: at = {id: [x, y]} */
function game(at, course = field(), n = 4, holes = 1) {
  const g = new GolfGame({ players: PLAYERS.slice(0, n), courses: Array(holes).fill(course) });
  g.nextHole();
  for (const [id, [x, y]] of Object.entries(at)) {
    Object.assign(g.balls[id], { x, y });
    g.inPlay.add(id);
    g.strokes[id][0] = 1;
  }
  return g;
}

function rollOut(g, dt = 1 / 60) {
  const events = [];
  for (let i = 0; i < 20000 && g.phase === 'rolling'; i++) events.push(...g.update(dt));
  assert.notEqual(g.phase, 'rolling', 'der Zug endet');
  return events;
}

const types = (events, id) => events.filter((e) => e.id === id).map((e) => e.type);

function seeded(s) {
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

test('Stoß: Schwung geht auf den Getroffenen über, der Schlag endet erst, wenn beide liegen', () => {
  const g = game({ a: [300, 450], b: [500, 450] });
  g.shoot('a', 0, 0.6);
  const events = rollOut(g);
  assert.equal(events.filter((e) => e.type === 'ball').length, 1);
  const hit = events.find((e) => e.type === 'ball');
  assert.deepEqual([hit.id, hit.other], ['a', 'b']);
  assert.ok(hit.hit > 300 && Math.abs(hit.x - 489) < 6, JSON.stringify(hit));
  assert.ok(g.balls.b.x > 600, `b rollt weg: ${g.balls.b.x}`);
  assert.ok(g.balls.a.x < 540, `a bleibt fast stehen: ${g.balls.a.x}`);
  assert.ok(types(events, 'a').includes('stopped') && types(events, 'b').includes('stopped'));
  assert.equal(g.current, 'b');
  assert.ok(!g.balls.a.moving && !g.balls.b.moving);
});

test('Stoß über Eck: Impuls bleibt erhalten, Energie nimmt nie zu – auch nicht bei Kettenstößen und mit Drall', () => {
  const rnd = seeded(3);
  const c = field();
  const energy = (balls) => balls.reduce((s, b) => s + (b.vx ** 2 + b.vy ** 2) / 2 + (b.rx ** 2 + b.ry ** 2) / 5, 0);
  let hits = 0;
  for (let k = 0; k < 400; k++) {
    const balls = Array.from({ length: 4 }, () => Object.assign(makeBall([780 + rnd() * 40, 430 + rnd() * 40]), {
      moving: rnd() < 0.6, vx: 0, vy: 0,
    }));
    for (const b of balls) if (b.moving) Object.assign(b, { vx: (rnd() - 0.5) * 2000, vy: (rnd() - 0.5) * 2000, rx: (rnd() - 0.5) * 1500, ry: (rnd() - 0.5) * 1500 });
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const before = energy(balls);
        const px = balls[i].vx + balls[j].vx;
        const py = balls[i].vy + balls[j].vy;
        const hit = collideBalls(c, balls[i], balls[j]);
        assert.ok(energy(balls) <= before + 1e-6, `Energie ${before} → ${energy(balls)}`);
        if (!hit) continue;
        hits++;
        assert.ok(Math.abs(balls[i].vx + balls[j].vx - px) < 1e-6 && Math.abs(balls[i].vy + balls[j].vy - py) < 1e-6);
      }
    }
  }
  assert.ok(hits > 300, `${hits} Stöße`);
});

test('Kettenreaktion: a trifft b, b trifft c; der Gestoßene prallt mit voller Physik von der Bande ab', () => {
  const g = game({ a: [900, 450], b: [1100, 450], c: [1300, 450] }, field({ hole: [1500, 800] }));
  g.shoot('a', 0, 0.9);
  const events = rollOut(g);
  assert.deepEqual(events.filter((e) => e.type === 'ball').slice(0, 2).map((e) => e.id + e.other), ['ab', 'bc']);
  assert.ok(types(events, 'c').includes('wall'));
  assert.deepEqual(['b', 'c'].map((id) => g.strokes[id][0]), [1, 1], 'gestoßen werden kostet nichts');
  assert.equal(g.strokes.a[0], 2);
});

test('Gestoßener Ball nutzt Kamin, Eis und Bumper wie jeder andere', () => {
  const g = game({ a: [300, 450], b: [400, 450] }, field({ portals: [{ a: [600, 450], b: [1200, 700] }] }));
  g.shoot('a', 0, 0.7);
  assert.ok(types(rollOut(g), 'b').includes('portal'));
  assert.ok(g.balls.b.x > 1200);
  const k = game({ a: [300, 450], b: [400, 450] }, field({ bumpers: [{ x: 700, y: 450, r: 30, kick: true }] }));
  k.shoot('a', 0, 0.7);
  assert.ok(types(rollOut(k), 'b').includes('kick'));
  const iced = (zones) => {
    const i = game({ a: [300, 450], b: [400, 450] }, field({ zones }));
    i.shoot('a', 0, 0.4);
    rollOut(i);
    return i.balls.b.x;
  };
  assert.ok(iced([{ type: 'ice', poly: [[420, 0], [1600, 0], [1600, 900], [420, 900]] }]) > iced([]) + 100);
});

test('Am Abschlag, eingelocht oder aufgehoben: niemand wird gestoßen', () => {
  const c = field({ tee: [500, 450] });
  // b und c warten am Abschlag, a rollt darüber
  const g = game({ a: [300, 450] }, c, 3);
  g.shoot('a', 0, 0.6);
  assert.ok(!rollOut(g).some((e) => e.type === 'ball'));
  assert.deepEqual([g.balls.b.x, g.balls.c.x], [500, 500]);
  // Zug am Abschlag verfallen: Der Ball liegt weiter am Abschlag, auch wenn schon ein Schlag zählt
  const s = game({ b: [300, 450] }, c, 2);
  s.skipTurn('a');
  assert.equal(s.strokes.a[0], 1);
  s.shoot('b', 0, 0.6);
  assert.ok(!rollOut(s).some((e) => e.type === 'ball'));
  // aufgehoben
  const p = game({ a: [500, 450], b: [300, 450] }, field(), 2);
  p.strokes.a[0] = p.maxStrokes - 1;
  p.skipTurn('a');
  assert.ok(p.pickedUp.has('a') && p.balls.a.off);
  p.shoot('b', 0, 0.6);
  assert.ok(!rollOut(p).some((e) => e.type === 'ball'));
  // eingelocht
  const h = game({ a: [1440, 100], b: [1300, 100] }, field(), 2);
  h.shoot('a', 0, 0.2);
  rollOut(h);
  assert.ok(h.balls.a.sunk && !h.inPlay.has('a'));
  h.shoot('b', 0, 0.35);
  assert.ok(!rollOut(h).some((e) => e.type === 'ball'));
});

test('Geschenk: Ein fremder Ball fällt durch den Stoß – fertig mit seiner bisherigen Schlagzahl, der Zug geht an den Übernächsten', () => {
  const g = game({ a: [1200, 100], b: [1400, 100], c: [700, 700] }, field(), 3);
  g.strokes.b[0] = 2;
  g.shoot('a', 0, 0.45);
  const events = rollOut(g);
  assert.ok(types(events, 'b').includes('sunk'), JSON.stringify(events));
  assert.ok(g.finished.has('b') && !g.pickedUp.has('b'));
  assert.equal(g.strokes.b[0], 2);
  assert.ok(!g.finished.has('a'));
  assert.equal(g.current, 'c', 'b ist fertig und wird übersprungen');
});

test('Mehrere Bälle im selben Zug drin: Bahn endet, jeder behält seine Schläge', () => {
  const done = game({ a: [1420, 100], b: [1500, 300] }, field(), 2);
  done.shoot('a', 0, 0.25);
  Object.assign(done.balls.b, { vy: -480, ry: -480, moving: true }); // wie nach einem Stoß über die Bande
  const events = rollOut(done);
  assert.deepEqual(events.filter((e) => e.type === 'sunk').map((e) => e.id), ['a', 'b']);
  assert.equal(done.phase, 'holeDone');
  assert.deepEqual([done.total('a'), done.total('b')], [2, 1]);
  assert.equal(done.nextHole(), false);
  assert.deepEqual(done.ranking().map((r) => r.id), ['b', 'a']);
});

test('Fremder Ball im Wasser: ohne Strafschlag zurück, wo er vor diesem Schlag lag; der eigene kostet weiter +1', () => {
  const c = field({ zones: [water(650, 480, 1000, 900)] });
  const g = game({ a: [400, 450], b: [600, 462] }, c, 2); // Streifschuss: a läuft oben am Wasser vorbei weiter
  g.shoot('a', 0, 0.8);
  const events = rollOut(g);
  assert.ok(types(events, 'b').includes('water') && !types(events, 'a').includes('water'));
  assert.deepEqual([g.balls.b.x, g.balls.b.y], [600, 462]);
  assert.deepEqual([g.strokes.a[0], g.strokes.b[0]], [2, 1]);
  assert.ok(!g.balls.b.off && g.inPlay.has('b'));
  // b schlägt danach selbst hinein: Strafschlag
  g.shoot('b', 0.3, 0.5);
  assert.ok(types(rollOut(g), 'b').includes('water'));
  assert.equal(g.strokes.b[0], 3);
  assert.deepEqual([g.balls.b.x, g.balls.b.y], [600, 462]);
});

test('Wasser gleich nach dem Abschlag: Der Ball ist wieder am Abschlag und aus dem Spiel', () => {
  const g = game({}, field({ zones: [water(300, 700, 600, 900)] }), 2);
  g.shoot('a', 0, 0.6);
  rollOut(g);
  assert.deepEqual([g.balls.a.x, g.balls.a.y, g.strokes.a[0]], [100, 800, 2]);
  assert.ok(!g.inPlay.has('a'));
  g.shoot('b', -1, 0.5); // vom selben Fleck, ohne Stoß
  assert.ok(!rollOut(g).some((e) => e.type === 'ball'));
});

test('Alter Platz nach Wasser besetzt: nächste freie Stelle, immer dieselbe', () => {
  const run = () => {
    const g = game({ a: [600, 450], b: [900, 450] }, field({ zones: [water(700, 500, 1000, 700)] }), 2);
    g.shoot('a', 0.35, 0.5);
    g.update(0.09);
    // b kommt währenddessen auf dem alten Platz von a zur Ruhe
    Object.assign(g.balls.b, { x: 604, y: 455 });
    assert.ok(types(rollOut(g), 'a').includes('water'));
    return g;
  };
  const g = run();
  assert.deepEqual([g.balls.b.x, g.balls.b.y], [604, 455], 'wer liegt, bleibt liegen');
  assert.ok(dist(g.balls.a, g.balls.b) >= 2 * BALL_R);
  assert.ok(Math.hypot(g.balls.a.x - 600, g.balls.a.y - 450) < 40);
  const h = run();
  assert.deepEqual([g.balls.a.x, g.balls.a.y], [h.balls.a.x, h.balls.a.y]);
});

test('Kamin-Ausgang belegt: Der Ankommende stößt den Liegenden weiter, keiner liegt auf dem anderen', () => {
  for (const [dx, dy] of [[0, 0], [6, 3], [-9, 2], [0, 15]]) {
    const g = game({ a: [400, 450], b: [1000 + dx, 250 + dy] }, field({ portals: [{ a: [600, 450], b: [1000, 250] }] }), 2);
    g.balls.b.portalLock = [1000, 250, 26];
    g.shoot('a', 0, 0.42);
    assert.ok(types(rollOut(g), 'a').includes('portal'));
    assert.ok(dist(g.balls.a, g.balls.b) >= 2 * BALL_R - 0.02, `${dx}/${dy}: ${dist(g.balls.a, g.balls.b)}`);
  }
});

test('Aufräumen aus dem Fahrweg gilt auch für Gestoßene und legt keinen auf einen anderen Ball', () => {
  const mover = { kind: 'slider', a: [800, 200], b: [800, 700], len: 120, angle: 0, w: 40, speed: 1 };
  const c = field({ movers: [mover] });
  // Platz, an den ein einzelner Ball käme
  const lone = makeBall([800, 450]);
  Object.assign(lone, { vx: 3, moving: true });
  while (lone.moving) step(c, lone, Math.PI);
  const g = game({ a: [500, 450], b: [lone.x, lone.y], c: [650, 450] }, c, 3);
  g.time = Math.PI - 0.6;
  let moved = 0;
  for (let p = 0.2; p < 0.45; p += 0.01) {
    const h = game({ a: [500, 450], b: [lone.x, lone.y], c: [650, 450] }, c, 3);
    h.time = Math.PI - 0.6;
    h.shoot('a', 0, p);
    rollOut(h);
    if (h.balls.c.moved) moved++;
    for (const [i, j] of ['ab', 'bc', 'ac']) assert.ok(dist(h.balls[i], h.balls[j]) >= 2 * BALL_R - 0.02);
    for (const id of 'abc') assert.equal(inSweep(mover, h.balls[id].x, h.balls[id].y, 0), false);
  }
  assert.ok(moved > 0, 'c blieb nie im Fahrweg');
});

test('Wer auf dem Abschlag ausrollt, macht Platz, solange dort noch jemand wartet', () => {
  const c = field({ tee: [500, 450] });
  const at = (n) => {
    const g = game({ a: [500, 450] }, c, n);
    g.shoot('a', 0, 0.02); // rollt keine Ballbreite weit
    rollOut(g);
    return g;
  };
  const g = at(2);
  assert.ok(Math.hypot(g.balls.a.x - 500, g.balls.a.y - 450) >= 2 * BALL_R);
  assert.ok(Math.hypot(at(1).balls.a.x - 500, at(1).balls.a.y - 450) < 2 * BALL_R, 'allein stört er niemanden');
});

test('MAX_ROLL und Hängen gelten je Ball: Auch auf einem Band, das Bälle gegeneinanderdrückt, kommt Ruhe', () => {
  const belt = { type: 'belt', dir: [1, 0], speed: 480, poly: [[300, 300], [1600, 300], [1600, 600], [300, 600]] };
  const g = game({ a: [320, 450], b: [900, 452], c: [1200, 448], d: [1500, 450] }, field({ zones: [belt] }));
  const t0 = g.time;
  g.shoot('a', 0, 0.8);
  rollOut(g);
  assert.ok(g.time - t0 < MAX_ROLL, `${g.time - t0} s`);
  for (const id of 'abcd') for (const o of 'abcd') if (id < o) assert.ok(dist(g.balls[id], g.balls[o]) >= 2 * BALL_R - 0.02);
  // die Uhr zählt je Ball: Wer sich nie beruhigt, wird nach MAX_ROLL angehalten, der andere liegt längst
  const spin = game({ a: [300, 450], b: [700, 450] }, field(), 2);
  spin.shoot('a', 0, 0.6);
  spin.balls.a.rollTime = MAX_ROLL - 0.2;
  const events = rollOut(spin);
  assert.ok(events.findIndex((e) => e.id === 'a' && e.type === 'stopped') >= 0);
  assert.ok(spin.balls.a.x < 700);
});

test('Trennen und Wiederkommen mitten im Rollen: Der Schlag läuft zu Ende, danach stimmt die Reihenfolge', () => {
  const g = game({ a: [300, 450], b: [500, 450] }, field(), 3);
  g.shoot('a', 0, 0.6);
  g.update(0.05);
  g.dropPlayer('a');
  assert.equal(g.phase, 'rolling');
  g.dropPlayer('b');
  assert.ok(rollOut(g).some((e) => e.type === 'ball'), 'der Ball eines Abwesenden bleibt liegen und wird gestoßen');
  assert.ok(g.balls.b.x > 600);
  assert.equal(g.current, 'c');
  g.restorePlayer('b');
  g.shoot('c', -1, 0.3);
  g.restorePlayer('a');
  rollOut(g);
  assert.equal(g.current, 'a');
  // alle anderen weg: Die Bahn endet mit dem Maximum für die, die nicht fertig sind
  const h = game({ a: [1200, 100], b: [1400, 100] }, field(), 2);
  h.dropPlayer('b');
  h.strokes.a[0] = h.maxStrokes - 1;
  h.shoot('a', 0, 0.45);
  rollOut(h);
  assert.equal(h.phase, 'holeDone');
  assert.deepEqual([h.total('a'), h.total('b')], [3 + EXTRA_STROKES, 1], 'b ist als Geschenk drin');
});

test('Maximum: Nur wer schlägt, hebt auf; sein Ball verschwindet von der Bahn', () => {
  const g = game({ a: [300, 450], b: [500, 450] }, field(), 2);
  g.strokes.a[0] = g.maxStrokes - 1;
  g.strokes.b[0] = g.maxStrokes - 1;
  g.shoot('a', 0, 0.6);
  rollOut(g);
  assert.deepEqual([...g.pickedUp], ['a']);
  assert.ok(g.balls.a.off && !g.balls.b.off);
  assert.equal(g.strokes.b[0], g.maxStrokes - 1);
  assert.equal(g.current, 'b');
});

test('Differenztest: Ohne Berührung endet jeder Schlag bitgleich wie mit einem einzelnen Ball', () => {
  const rnd = seeded(77);
  let clean = 0;
  let touched = 0;
  for (const c of COURSES) {
    for (let k = 0; k < 40; k++) {
      const g = new GolfGame({ players: PLAYERS, courses: [c] });
      g.nextHole();
      g.time = rnd() * 20;
      for (let turn = 0; turn < 12 && g.phase === 'aim'; turn++) {
        const id = g.current;
        const angle = rnd() * Math.PI * 2;
        const power = 0.1 + rnd() * 0.9;
        // bisheriges Verhalten: ein Ball allein, dieselbe Zeit
        const solo = structuredClone(g.balls[id]);
        shoot(solo, angle, power);
        const others = [...g.inPlay].filter((x) => x !== id).map((x) => structuredClone(g.balls[x]));
        let t = g.time;
        let near = Infinity;
        const expected = [];
        while (solo.moving) {
          t += STEP;
          const e = step(c, solo, t);
          if (e) expected.push(e);
          for (const o of others) near = Math.min(near, dist(solo, o));
        }
        // zurück auf den besetzten Abschlag gerollt zählt wie eine Berührung
        if (g.order.some((x) => x !== id && !g.inPlay.has(x) && !g.finished.has(x))) near = Math.min(near, Math.hypot(solo.x - c.tee[0], solo.y - c.tee[1]) || Infinity);
        const rest = JSON.stringify(others.map((o) => [o.x, o.y]));
        const ids = [...g.inPlay].filter((x) => x !== id);
        g.shoot(id, angle, power);
        const events = rollOut(g);
        if (near < 2 * BALL_R) {
          touched++;
          continue;
        }
        clean++;
        assert.deepEqual(events.map((e) => e.type), expected, c.name);
        assert.deepEqual([g.balls[id].x, g.balls[id].y, g.time], [solo.x, solo.y, t], c.name);
        assert.equal(JSON.stringify(ids.map((x) => [g.balls[x].x, g.balls[x].y])), rest, 'die anderen liegen unverändert');
      }
    }
  }
  assert.ok(clean > 5000 && touched > 50, `${clean} ohne, ${touched} mit Berührung`);
});

test('Deterministisch: gleiche Schläge, gleiches Ergebnis – auch bei anderer Bildrate', () => {
  const run = (dt) => {
    const g = game({ a: [400, 450], b: [600, 455], c: [800, 440], d: [1000, 470] }, { ...COURSES[0], walls: field().walls, hole: [1500, 100] });
    g.shoot('a', 0.02, 1);
    rollOut(g, dt);
    return Object.values(g.balls).map((b) => [b.x, b.y]);
  };
  assert.deepEqual(run(1 / 60), run(1 / 60));
  assert.deepEqual(run(1 / 60), run(1 / 23));
});

test('Viele Partien auf allen Bahnen: jeder Zug endet, niemand liegt auf einem anderen, im Wasser oder außerhalb, niemand zahlt für fremde Schläge', () => {
  const rnd = seeded(11);
  let hits = 0;
  for (const c of COURSES) {
    const rooms = c.walls.filter((w) => w.closed).map((w) => w.points);
    for (let k = 0; k < 8; k++) {
      const g = new GolfGame({ players: PLAYERS, courses: [c] });
      g.nextHole();
      g.time = rnd() * 30;
      while (g.phase === 'aim') {
        const id = g.current;
        const b = g.balls[id];
        const goals = [...g.inPlay].filter((x) => x !== id).map((x) => [g.balls[x].x, g.balls[x].y]);
        const [x, y] = [...goals, c.hole][Math.floor(rnd() * (goals.length + 1))];
        const before = structuredClone(g.strokes);
        g.shoot(id, Math.atan2(y - b.y, x - b.x) + (rnd() - 0.5) * 0.2, 0.2 + rnd() * 0.8);
        hits += rollOut(g).filter((e) => e.type === 'ball').length;
        if (g.phase !== 'aim') break;
        for (const p of PLAYERS) if (p.id !== id) assert.deepEqual(g.strokes[p.id], before[p.id]);
        const lying = [...g.inPlay].map((q) => g.balls[q]);
        const teeTaken = PLAYERS.some((p) => !g.inPlay.has(p.id) && !g.finished.has(p.id));
        for (const [i, o] of lying.entries()) {
          assert.ok(rooms.some((r) => pointInPoly([o.x, o.y], r)), `${c.name}: draußen`);
          assert.notEqual(zoneAt(c, o.x, o.y)?.type, 'water');
          for (const q of lying.slice(i + 1)) assert.ok(dist(o, q) >= 2 * BALL_R - 0.02, `${c.name}: ${dist(o, q)}`);
          if (teeTaken) assert.ok(Math.hypot(o.x - c.tee[0], o.y - c.tee[1]) >= 2 * BALL_R - 0.02, `${c.name}: Abschlag belegt`);
        }
      }
    }
  }
  assert.ok(hits > 1000, `${hits} Stöße`);
});

// ---- Fernseher und Handy ------------------------------------------------------------------------

async function tv(at, course = field(), n = 3) {
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/golf/tv.js')).default;
  const stamps = [];
  const heard = [];
  const moods = [];
  const g = run(def, players(n), { holes: 3, level: 'easy' }, {
    sound: { klack: (s) => heard.push(s) },
    patch: (game) => {
      for (const k of ['renderStatic', 'note', 'showWait', 'renderHead', 'renderCard', 'ripple']) game[k] = () => {};
      game.stamp = (text, sub, kind) => stamps.push([kind, text, sub]);
      game.logic.courses = [course, course, course];
    },
  });
  g.game.head = { cheer: (id, mood = 'jubel') => moods.push([id, mood]), setTime() {} };
  const tick = (ms) => g.advance(ms, 10, () => g.game.update(0.01));
  tick(3000);
  const l = g.game.logic;
  for (const [id, [x, y]] of Object.entries(at)) {
    Object.assign(l.balls[id], { x, y });
    l.inPlay.add(id);
    l.strokes[id][0] = 1;
  }
  assert.equal(l.current, 'p1');
  return { g, l, stamps, heard, moods, tick, last: (id, type = 'view') => g.sent.filter(([to, d]) => to === id && d.type === type).at(-1)?.[1] };
}

test('TV: Schubs klackt, sagt genau einen Satz, zeigt „autsch“ und meldet sich am Handy des Gestoßenen', async () => {
  const t = await tv({ p1: [300, 450], p2: [500, 450] });
  t.g.msg('p1', { action: 'shoot', angle: 0, power: 0.7 });
  t.tick(150);
  assert.deepEqual(t.stamps, []);
  t.tick(8000);
  assert.equal(t.g.error, null);
  assert.equal(t.heard.length, 1);
  assert.ok(t.heard[0] > 0.3 && t.heard[0] <= 1);
  assert.equal(t.stamps.length, 1);
  assert.equal(t.stamps[0][0], 'shove');
  assert.match(t.stamps[0][1], /Ben/);
  assert.deepEqual(t.moods, [['p2', 'autsch']]);
  assert.deepEqual(t.last('p2', 'event'), { type: 'event', event: 'golf.push', by: 'Anna' });
  assert.equal(t.last('p1', 'event'), undefined);
  assert.equal(t.last('p3', 'event'), undefined);
  // Ben ist dran: Handy weiß, dass sein Ball woanders liegt; nach dem eigenen Schlag ist das erledigt
  assert.equal(t.last('p2').view, 'golf.aim');
  assert.equal(t.last('p2').pushed, 'Anna');
  t.g.msg('p2', { action: 'shoot', angle: 1, power: 0.2 });
  assert.equal(t.last('p2').pushed, null);
});

test('TV: sanftes Antippen bleibt unkommentiert', async () => {
  const t = await tv({ p1: [300, 450], p2: [345, 450] });
  t.g.msg('p1', { action: 'shoot', angle: 0, power: 0.05 });
  t.tick(4000);
  assert.equal(t.g.error, null);
  assert.deepEqual(t.stamps, []);
});

test('TV: Geschenk geht vor Schubs – „Danke, Anna!“, Jubel, Handy zeigt „Eingelocht“ mit Dank', async () => {
  const t = await tv({ p1: [1200, 100], p2: [1400, 100], p3: [700, 700] });
  t.g.msg('p1', { action: 'shoot', angle: 0, power: 0.45 });
  t.tick(8000);
  assert.equal(t.g.error, null);
  assert.deepEqual(t.stamps, [['good', 'Danke, Anna!', 'Ben · Hole-in-one!']]);
  assert.deepEqual(t.moods, [['p2', 'autsch'], ['p2', 'jubel']]);
  const view = t.last('p2');
  assert.deepEqual([view.state, view.gift, view.preaim], ['done', 'Anna', false]);
  assert.equal(t.l.current, 'p3');
});

test('TV: fremder Ball im Wasser – „ohne Strafschlag“ statt Schubs-Spruch, der Ball gilt nicht als verschoben', async () => {
  const t = await tv({ p1: [400, 450], p2: [600, 450] }, field({ zones: [water(700, 300, 1000, 600)] }));
  t.g.msg('p1', { action: 'shoot', angle: 0, power: 0.6 });
  t.tick(8000);
  assert.equal(t.g.error, null);
  assert.deepEqual(t.stamps, [['water', 'Platsch!', 'Ben · ohne Strafschlag']]);
  assert.equal(t.last('p2').pushed, null);
});
