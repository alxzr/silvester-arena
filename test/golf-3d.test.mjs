// 3D-Darstellung des Minigolfs: Jeder Bauteil-Typ hat eine Darstellung, alle Bahnen lassen sich in beiden Fassungen
// bauen, Rasen und Wasser liegen wie in der Physik, nichts bleibt im Speicher liegen – und wo 3D nicht geht, bleibt 2D.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COURSES, WORLDS } from '../web/games/golf/courses.js';
import { HOLE_R, PORTAL_R, makeBall, pointInPoly } from '../web/games/golf/physics.js';
import { startServer } from '../e2e/harness.mjs';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web');
const read = (p) => fs.readFileSync(path.join(WEB, p), 'utf8');
const PLAYERS = ['#ff5f8a', '#2ED3E6', '#B38CFF', '#ffd34d'].map((color, i) => ({ id: `p${i}`, name: `P${i}`, color }));

let D; // Module unter web/games/golf/3d
let realDocument;
before(async () => {
  // Texturen malen auf Leinwände; für den Szenenbau genügt eine, die alles annimmt
  realDocument = globalThis.document;
  const g = new Proxy({}, {
    get: (_, k) => (/Gradient$/.test(k) ? () => ({ addColorStop() {} }) : k === 'measureText' ? () => ({ width: 10 }) : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => {}),
    set: () => true,
  });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => g }) };
  D = {};
  for (const m of ['materials', 'textures', 'field', 'obstacles', 'scene', 'pool', 'shapes', 'support', 'worlds', 'labels', 'shadows', 'sets', 'props', 'view']) Object.assign(D, await import(`../web/games/golf/3d/${m}.js`));
  D.T = await import('../web/vendor/three.module.min.js');
});
after(() => {
  globalThis.document = realDocument;
});

test('jeder Zonen- und Hindernistyp aus COURSES hat eine 3D-Darstellung', () => {
  const zones = new Set(COURSES.flatMap((c) => (c.zones ?? []).map((z) => z.type)));
  for (const z of zones) assert.ok(D.ZONE_TYPES.includes(z), `Zone „${z}“ fehlt in 3d/field.js`);
  for (const c of COURSES) {
    for (const b of c.bumpers ?? []) assert.ok(b.look === undefined || D.BUMPER_LOOKS.includes(b.look), `${c.name}: Bumper „${b.look}“`);
    for (const m of c.movers ?? []) {
      assert.ok(D.MOVER_KINDS.includes(m.kind), `${c.name}: Hindernis „${m.kind}“`);
      assert.ok(D.MOVER_LOOKS[m.kind].includes(m.look), `${c.name}: ${m.kind} „${m.look}“`);
    }
  }
  assert.equal(D.WORLDS_3D.length, WORLDS.length);
  for (const w of D.WORLDS_3D) for (const look of [w.season, w.neutral]) assert.ok(look.ground && look.bed && look.sun);
  assert.equal(D.SETS.length, WORLDS.length);
  for (const c of COURSES) assert.ok(c.name in D.NUMBER, `${c.name}: keine eigene Kulisse`);
});

/** Szene bauen und ein paar Bilder lang bewegen. */
function build(course, no, season, quality, pool, sun) {
  const s = new D.GolfScene(course, { no, season, players: PLAYERS, pool, sun, quality });
  s.fit(1920, 992, { top: 26, bottom: 92, side: 44 });
  const balls = PLAYERS.map((p, i) => ({ id: p.id, ball: makeBall(course.tee), active: i === 0, waiting: i > 0 }));
  for (const t of [1, 1.05, 1.4]) s.update({ balls, time: t, aim: { angle: 0.4, power: 0.7 }, playing: true, calm: false, trails: {}, sinking: null, target: null }, t, 0.05);
  return s;
}

test('alle 24 Bahnen × beide Fassungen × alle Stufen lassen sich bauen; Loch, Fahne und Abschlag sind im Bild', () => {
  for (const quality of Object.values(D.QUALITY)) {
    for (const season of [true, false]) {
      const pool = new D.Pool(quality);
      const sun = new D.Sun(quality.shadow);
      COURSES.forEach((c, i) => {
        const tag = `${c.name} (${season ? 'Winter' : 'ganzjährig'}, ${quality.name})`;
        const s = build(c, i + 1, season, quality, pool, sun);
        let calls = 0;
        let lights = 0;
        s.root.traverse((o) => {
          if (o.isPointLight) lights++;
          if (!o.geometry) return;
          calls++;
          const { array } = o.geometry.attributes.position;
          for (let k = 0; k < array.length; k++) if (!Number.isFinite(array[k])) assert.fail(`${tag}: kaputte Ecke in ${o.type}`);
        });
        assert.equal(lights, quality.lights, tag);
        assert.ok(calls <= 70, `${tag}: ${calls} Netze`);
        for (const [x, y, up] of [[...c.hole, 0], [c.hole[0] + 82, c.hole[1], 110], [...c.tee, 0]]) {
          const [px, py] = s.project(x, y, up);
          assert.ok(px > 20 && px < 1900 && py > 10 && py < 992 - 80, `${tag}: ${px.toFixed()}/${py.toFixed()} außerhalb`);
        }
        s.dispose();
      });
      pool.dispose();
      assert.equal(pool.items.size, 0);
    }
  }
});

/** Alle Ecken und Kantenmitten der Requisiten in Weltkoordinaten. */
function* corners(o) {
  const { position, normal } = o.geometry.attributes;
  assert.equal(position.count, normal.count);
  const { index } = o.geometry;
  const n = index ? index.count : position.count;
  const [m, a, b] = [new D.T.Matrix4(), new D.T.Vector3(), new D.T.Vector3()];
  for (let i = 0; i < (o.isInstancedMesh ? o.count : 1); i++) {
    if (o.isInstancedMesh) o.getMatrixAt(i, m);
    else m.identity();
    for (let k = 0; k < n; k++) {
      const next = k % 3 === 2 ? k - 2 : k + 1;
      a.fromBufferAttribute(position, index ? index.getX(k) : k).applyMatrix4(m);
      yield a;
      b.fromBufferAttribute(position, index ? index.getX(next) : next).applyMatrix4(m);
      yield b.add(a).multiplyScalar(0.5);
    }
  }
}

test('Kulisse: jedes geplante Stück hat Platz, nichts steht auf der Bahn oder verdeckt sie – auch nicht, wenn die Kamera folgt', () => {
  for (const season of [true, false]) {
    const pool = new D.Pool(D.QUALITY.mittel);
    const sun = new D.Sun(D.QUALITY.mittel.shadow);
    const looks = new Map();
    COURSES.forEach((c, i) => {
      const tag = `${c.name} (${season ? 'Winter' : 'ganzjährig'})`;
      const s = build(c, i + 1, season, D.QUALITY.mittel, pool, sun);
      assert.deepEqual(s.stage.missed, [], `${tag}: ohne Platz`);
      const kinds = JSON.stringify(s.stage.items.map((it) => [it.kind, Math.round(it.x), Math.round(it.y)]));
      assert.ok(!looks.has(kinds), `${tag} sieht aus wie ${looks.get(kinds)}`);
      looks.set(kinds, tag);
      const { x0, y0, x1, y1 } = s.box;
      const eyes = [null, [x0, y0], [x1, y0], [x0, y1], [x1, y1]].map((target) => {
        for (let k = 0; k < 90; k++) s.update({ balls: [], time: 2 + k / 20, aim: null, playing: true, calm: false, trails: {}, sinking: null, target }, 2 + k / 20, 0.05);
        assert.ok(target ? s.follow > 0.9 : Math.abs(s.follow) < 0.01);
        assert.ok(Number.isFinite(s.camera.position.x + s.camera.position.y + s.camera.position.z));
        return s.camera.position.clone();
      });
      const lawn = s.areas.map((a) => D.boundsOf(a));
      for (const o of s.stage.solid) {
        for (const p of corners(o)) {
          if (p.y <= 2) continue; // unter dem Rasen
          for (const eye of eyes) {
            const f = eye.y / (eye.y - p.y);
            const [x, y] = [eye.x + (p.x - eye.x) * f + 800, eye.z + (p.z - eye.z) * f + 450];
            if (!lawn.some((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1)) continue;
            if (s.areas.some((a) => D.inside(x, y, a))) assert.fail(`${tag}: ${o.material.name || o.type} bei ${(p.x + 800).toFixed()}/${(p.z + 450).toFixed()} (Höhe ${p.y.toFixed()}) verdeckt den Rasen bei ${x.toFixed()}/${y.toFixed()}`);
          }
        }
      }
      s.dispose();
    });
    pool.dispose();
  }
});

test('Mehrere rollende Bälle: Kamera wandert ohne Sprung, jeder hat Spur, Schatten und volle Farbe; aufgehobene sind weg', () => {
  const at = (x, y, vx = 0) => Object.assign(makeBall([x, y]), { vx, moving: vx > 0 });
  const list = (...balls) => balls.map((ball) => ({ ball }));
  assert.equal(D.focusOf(list(at(1, 1))), null);
  assert.deepEqual(D.focusOf(list(at(1, 1), at(500, 300, 400))), [500, 300, 1]);
  // Stoß: Schwung wechselt den Ball, der Blick bleibt an der Stelle
  const [x] = D.focusOf(list(at(500, 300, 30), at(522, 300, 570)));
  assert.ok(x > 500 && x < 522);
  assert.ok(D.focusOf(list(at(100, 300, 300), at(1500, 300, 300)))[2] < 0.5, 'weit auseinander: Kamera bleibt weiter weg');

  const pool = new D.Pool(D.QUALITY.mittel);
  const s = new D.GolfScene(COURSES[0], { no: 1, season: false, players: PLAYERS, pool, sun: new D.Sun(512), quality: D.QUALITY.mittel });
  s.fit(1920, 992, { top: 26, bottom: 92, side: 44 });
  const balls = PLAYERS.map((p, i) => ({ id: p.id, ball: at(500 + 60 * i, 450, i < 2 ? 200 : 0), active: i === 0, waiting: false }));
  balls[3].ball.off = true;
  const line = [[400, 450], [420, 450], [440, 450]];
  s.update({ balls, time: 1, aim: null, playing: false, calm: false, trails: { p0: line, p1: line, p2: [] }, sinking: {}, target: [530, 450, 0.8] }, 1, 0.05);
  const views = PLAYERS.map((p) => s.actors.balls[p.id]);
  assert.deepEqual(views.map((v) => v.mesh.visible), [true, true, true, false]);
  assert.deepEqual(views.slice(0, 3).map((v) => v.material.opacity === 1), [true, true, false]);
  assert.deepEqual(views.slice(0, 3).map((v) => v.mesh.castShadow), [true, true, false]);
  assert.equal(s.actors.shades.count, 3);
  assert.equal(s.actors.trail.quads, 4);
  assert.equal(s.actors.pulse.visible, false);
  s.dispose();
});

test('Glanz und Relief: nur wo die Stufe es hergibt, sonst ist das Relief in die Farbe gemalt', () => {
  const kinds = { mittel: 'MeshLambertMaterial', glanz: 'MeshPhongMaterial', fasthoch: 'MeshPhongMaterial', hoch: 'MeshStandardMaterial' };
  for (const [name, type] of Object.entries(kinds)) {
    const pool = new D.Pool(D.QUALITY[name]);
    const ball = D.coat(pool, { color: '#ff0000', gloss: 0.6 });
    assert.equal(ball.type, type, name);
    const matt = D.coat(pool, { color: '#ff0000' });
    assert.equal(matt.type, name === 'hoch' ? type : 'MeshLambertMaterial');
    for (const step of [1, 2]) {
      let baked = '';
      const m = D.coat(pool, { map: (relief) => { baked = relief; return null; }, plain: '#00ff00', relief: { name: 'schnee', tile: 100, depth: 1, step } });
      const real = D.QUALITY[name].relief >= step;
      assert.equal(!!m.normalMap, real, `${name}, Relief ${step}`);
      assert.equal(baked, real ? null : 'schnee');
    }
  }
  assert.equal(D.PATCHED, true, 'Schattenfilter greift in dieser three.js-Fassung');
});

test('Rasen liegt genau dort, wo in der Physik weder Wasser noch Loch noch Kamin ist', () => {
  for (const c of COURSES) {
    const areas = D.wallParts(c).rings;
    const cut = D.cutoutsOf(c);
    const lawn = areas.flatMap((a) => D.pieces(a, cut));
    const water = (c.zones ?? []).filter((z) => z.type === 'water').map((z) => z.poly);
    const round = [[c.hole, HOLE_R], ...(c.portals ?? []).flatMap((p) => [[p.a, p.r ?? PORTAL_R], [p.b, p.r ?? PORTAL_R]])];
    for (let x = 153; x < 1450; x += 11) {
      for (let y = 103; y < 850; y += 11) {
        if (!areas.some((a) => D.inside(x, y, a) && D.edgeDist(x, y, a) > 2)) continue;
        if (cut.some((h) => D.edgeDist(x, y, h) < 2)) continue; // Rand: Vieleck statt Kreis
        const hole = water.some((w) => pointInPoly([x, y], w)) || round.some(([p, r]) => Math.hypot(x - p[0], y - p[1]) < r);
        const green = lawn.filter((p) => D.inside(x, y, p.poly) && !p.holes.some((h) => D.inside(x, y, h))).length;
        assert.equal(green > 0, !hole, `${c.name} bei ${x}/${y}`);
      }
    }
  }
});

test('Freigabe: Der Vorrat wächst über viele Bahnwechsel nicht, und jede Geometrie gehört ihm', () => {
  for (const quality of [D.QUALITY.mittel, D.QUALITY.fasthoch, D.QUALITY.hoch]) staysClean(quality);
});

function staysClean(quality) {
  const pool = new D.Pool(quality);
  const sun = new D.Sun(quality.shadow);
  const sizes = [];
  let live = 0;
  const { BufferGeometry, Material, Texture } = D.T;
  const seen = new Set();
  let old = null;
  for (let lap = 0; lap < 3; lap++) {
    COURSES.forEach((c, i) => {
      pool.begin();
      const s = build(c, i + 1, lap !== 1, quality, pool, sun);
      old?.dispose();
      pool.sweep();
      old = s;
      s.root.traverse((o) => {
        for (const v of [o.geometry, o.material, o.material?.map, o.material?.normalMap, o.material?.envMap]) {
          if (!v) continue;
          assert.ok(v instanceof BufferGeometry || v instanceof Material || v instanceof Texture);
          assert.ok([...pool.items.values()].some((e) => e.value === v), `${c.name}: ${v.type ?? 'Textur'} (${o.type}) ist nicht im Vorrat und bliebe liegen`);
          if (seen.has(v)) continue;
          seen.add(v);
          live++;
          v.addEventListener('dispose', () => live--);
        }
      });
      if (lap !== 1) sizes.push([lap, i, pool.items.size]);
    });
  }
  for (const [lap, i, n] of sizes) if (lap === 2) assert.equal(n, sizes.find((q) => q[0] === 0 && q[1] === i)[2], `Bahn ${i + 1}: Vorrat nach zwei Runden größer`);
  old.dispose();
  pool.dispose();
  assert.equal(live, 0, 'nach dem Ende ist alles freigegeben');
}

test('Rückfall auf 2D: ohne WebGL, bei ?golf=2d und nach zwei verlorenen Kontexten; Stufe folgt dem Sparmodus', () => {
  const doc = globalThis.document;
  globalThis.WebGL2RenderingContext = class {}; // der Browser kennt WebGL 2, liefert aber keine Fläche
  globalThis.document = { createElement: () => ({ getContext: () => null }) };
  assert.equal(D.openSurface({ aa: true }), null);
  globalThis.document = { createElement: () => ({ getContext: () => { throw new Error('kaputter Treiber'); } }) };
  assert.equal(D.openSurface({ aa: true }), null);
  globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
  assert.ok(D.openSurface({ aa: true }));
  delete globalThis.WebGL2RenderingContext;
  assert.equal(D.openSurface({ aa: true }), null, 'alter Browser ganz ohne WebGL 2');
  globalThis.document = doc;
  assert.equal(D.wish('?golf=2d'), '2d');
  assert.equal(D.wish('?season=on&golf=3d'), '3d');
  assert.equal(D.wish('?golf=quatsch'), null);

  const perf = (o) => ({ eco: false, level: 0, scale: 1, resolution: () => 1, ...o });
  assert.equal(D.qualityFor(perf()), D.QUALITY[D.STANDARD]);
  assert.equal(D.qualityFor(perf({ level: 1, eco: true })).name, 'leicht');
  assert.equal(D.qualityFor(perf(), true).name, 'leicht');
  // Absenkung: vom Standard über „mittel“ nach „leicht“, wie auch immer der Schalter steht
  assert.ok(D.QUALITY[D.STANDARD] && D.STANDARD !== 'leicht');
  assert.equal(D.qualityFor(perf({ extras: true })), D.QUALITY[D.STANDARD]);
  for (const name of ['mittel', 'glanz', 'fasthoch', 'hoch']) {
    assert.equal(D.qualityFor(perf({ extras: true }), false, name).name, name);
    assert.equal(D.qualityFor(perf({ extras: false }), false, name).name, 'mittel');
    assert.equal(D.qualityFor(perf({ extras: true, level: 1, eco: true }), false, name).name, 'leicht');
  }
  for (const [name, q] of Object.entries(D.QUALITY)) assert.equal(q.name, name);
  assert.equal(D.renderWidth(D.QUALITY.mittel, perf(), 1920), 1280);
  assert.equal(D.renderWidth(D.QUALITY.leicht, perf(), 1920), 960);
  assert.ok(D.renderWidth(D.QUALITY.leicht, perf({ scale: 0.5 }), 1920) < 960);
  assert.equal(D.renderWidth(D.QUALITY.mittel, perf({ resolution: () => 0.5 }), 1920), 960, 'nie mehr, als der Bildschirm zeigt');

  assert.equal(D.allowed(), true);
  D.noteLoss();
  assert.equal(D.allowed(), true, 'einmal darf es wieder versucht werden');
  D.noteLoss();
  assert.equal(D.allowed(), false);
});

test('Schilder: Loch, andere Bälle und Zielpfeil bleiben frei; ohne Not kein Platzwechsel', () => {
  const o = { tw: 44, nw: 120, nh: 40, bounds: { x0: 8, y0: 8, x1: 1912, y1: 900 } };
  const hits = (r, a) => r.x0 < a.x1 && a.x0 < r.x1 && r.y0 < a.y1 && a.y0 < r.y1;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const hole = { x: 900 + Math.cos(a) * 70, y: 450 + Math.sin(a) * 60 };
    const box = { x0: hole.x - 34, x1: hole.x + 34, y0: hole.y - 26, y1: hole.y + 26, weight: 6 };
    const lay = D.placeTag({ x: 900, y: 450, ...o, avoid: [box] });
    assert.ok(!hits(lay.tag, box) && !hits(lay.name, box), `Loch bei ${((a * 180) / Math.PI).toFixed()}° verdeckt`);
  }
  for (const spot of [0, 1, 2, 3]) assert.equal(D.placeTag({ x: 900, y: 450, ...o, avoid: [], prev: spot }).spot, spot);
  for (const [x, y] of [[20, 20], [1900, 20], [20, 880], [1900, 880]]) {
    const { tag, name } = D.placeTag({ x, y, ...o, avoid: [] });
    for (const r of [tag, name]) assert.ok(r.x0 >= 8 && r.x1 <= 1912 && r.y0 >= 8 && r.y1 <= 900, 'Schild ragt aus dem Bild');
  }
});

/** Statischer Modulgraph (dynamische import() zählen nicht mit). */
function graph(entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  const code = read(entry).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const m of code.matchAll(/^\s*(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm)) {
    graph(path.posix.normalize(path.posix.join(path.posix.dirname(entry), m[1] ?? m[2])), seen);
  }
  return seen;
}

test('three.js kommt erst mit dem Golfspiel am Fernseher, nie aufs Handy', () => {
  const heavy = (g) => [...g].filter((f) => /three|golf\/3d\/(?!support)/.test(f));
  assert.deepEqual(heavy(graph('phone/main.js')), []);
  assert.deepEqual(heavy(graph('games/golf/phone.js')), []);
  assert.doesNotMatch(read('games/golf/phone.js'), /3d\/|three/);
  assert.deepEqual(heavy(graph('tv/main.js')), []); // … und auch am TV nicht schon in der Lobby
  assert.ok(graph('tv/main.js').has('games/golf/tv.js'));
  assert.match(read('games/golf/tv.js'), /import\('\.\/3d\/view\.js'\)/);
  assert.ok(graph('games/golf/3d/view.js').has('vendor/three.module.min.js'));
});

test('der Server liefert three.js als Modul aus (offline, komprimiert)', async () => {
  const server = await startServer();
  try {
    const r = await fetch(`${server.base}/vendor/three.module.min.js`, { headers: { 'accept-encoding': 'gzip' } });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /javascript/);
    assert.equal(r.headers.get('content-encoding'), 'gzip');
    assert.equal((await r.text()).length, read('vendor/three.module.min.js').length);
  } finally {
    server.stop();
  }
});
