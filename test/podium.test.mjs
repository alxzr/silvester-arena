// Podest in 3D (web/tv/podium/): Reihenfolge, Größen und Gleichstände, Szene für 1–4 Spieler, Speicherfreigabe –
// und dass weder Handy noch TV-Start three.js mitladen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web');
const COLORS = ['#FF7A3D', '#2ED3E6', '#FF5FA2', '#B38CFF'];
let D;
let realDocument;
let realPath2D;
before(async () => {
  realDocument = globalThis.document;
  realPath2D = globalThis.Path2D;
  globalThis.Path2D = class {};
  const g = new Proxy({}, { get: (_, k) => (/Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => g }) };
  D = {};
  for (const m of ['plan', 'paint', 'mesh', 'scene', 'support', 'host']) Object.assign(D, await import(`../web/tv/podium/${m}.js`));
  D.T = await import('../web/vendor/three.module.min.js');
});
after(() => {
  globalThis.document = realDocument;
  globalThis.Path2D = realPath2D;
});

/** Wie podium() in screens.js: zweiter, erster, dritter, vierter; schlechtester Platz zuerst dran. */
function lineup(places, start = 800, gap = 450) {
  const sorted = places.map((place, i) => ({ id: `p${i}`, name: `P${i}`, color: COLORS[i], place })).sort((a, b) => a.place - b.place);
  const order = sorted.length > 1 ? [sorted[1], sorted[0], ...sorted.slice(2)] : sorted;
  const ranks = [...new Set(places)].sort((a, b) => b - a);
  for (const e of order) Object.assign(e, { win: e.place === 1, at: start + ranks.indexOf(e.place) * gap });
  return { order, winnerAt: start + (ranks.length - 1) * gap };
}
const FIELDS = [[1], [1, 2], [1, 1], [2, 1, 3], [1, 1, 3], [1, 2, 2], [3, 1, 2, 4], [1, 1, 3, 4], [1, 2, 2, 4], [1, 1, 1, 4], [1, 1, 1, 1]];
const frameOf = (n, unit = 1, top = 168, base = 690) => {
  const step = (unit > 1 ? 400 : 308);
  const mid = unit > 1 ? 960 : 680;
  return { cols: Array.from({ length: n }, (_, i) => mid + (i - (n - 1) / 2) * step), base, top, unit };
};

test('gleicher Platz, gleich hoher Karton; besserer Platz immer höher', () => {
  for (const places of FIELDS) {
    for (const base of [560, 690, 760]) {
      const { order } = lineup(places);
      const { heights, figure } = D.sizes(order, { base, top: 168, unit: 1 });
      assert.ok(figure >= 0.5 && figure < 1.3);
      order.forEach((a, i) => order.forEach((b, k) => {
        if (a.place === b.place) assert.equal(heights[i], heights[k]);
        if (a.place < b.place) assert.ok(heights[i] > heights[k], `${places}: Platz ${a.place} über ${b.place}`);
      }));
    }
  }
});

test('Reihenfolge: letzter Platz landet zuerst, Schild nach dem Aufprall, Krone nach dem Aufsteller, dann Konfetti und Schluss', () => {
  const { order, winnerAt } = lineup([1, 2, 3, 4]);
  const falling = [...order].sort((a, b) => a.at - b.at).map((e) => e.place);
  assert.deepEqual(falling, [4, 3, 2, 1]);
  for (const e of order) assert.ok(D.labelAt(e.at) > e.at + D.LAND);
  assert.equal(D.boxPose(D.LAND - D.FALL, 1000).visible, false);
  assert.ok(D.boxPose(D.LAND - 1, 1000).y > 0);
  assert.equal(D.boxPose(D.LAND, 1000).y, 0);
  assert.ok(D.boxPose(D.LAND + 20, 1000).squash < 0.95, 'staucht beim Aufprall');
  assert.ok(Math.abs(D.boxPose(D.LAND + 2000, 1000).squash - 1) < 1e-3, 'und steht danach wieder gerade');
  assert.equal(D.standPose(D.LAND), 0);
  assert.equal(D.standPose(D.LAND + 3000), 1);
  assert.ok(D.CROWN > D.STAND_UP);
  assert.equal(D.crownPose(D.LAND).visible, false);
  assert.equal(D.cameraMove(winnerAt, winnerAt), 0, 'die Kamera wartet auf den Sieger');
  const end = D.endAt(winnerAt);
  assert.equal(D.cameraMove(end, winnerAt), 1);
  assert.ok(end >= winnerAt + D.LAND + D.CONFETTI + D.FLIGHT);
  assert.ok(D.LATE < order.find((e) => e.place === 4).at + D.LAND + 400, 'die Frist läuft ab, bevor viel verpasst ist');
});

function build(places, { unit = 1, season = true, solo = false, quality = D.QUALITY.voll } = {}) {
  const { order, winnerAt } = lineup(places);
  const s = new D.PodiumScene({ order, winnerAt, season, solo, quality, frame: frameOf(places.length, unit, unit > 1 ? 140 : 168, unit > 1 ? 820 : 690) });
  for (const step of s.steps()) step();
  return { s, order, winnerAt };
}

test('Szene für 1–4 Spieler und alle Gleichstände: Kronen nur für Platz 1, alles im Bild, wenige Zeichenaufrufe', () => {
  for (const places of FIELDS) {
    for (const [unit, season] of [[1, true], [1, false], [1.3, true]]) {
      const { s, order, winnerAt } = build(places, { unit, season });
      assert.equal(s.actors.length, places.length);
      s.actors.forEach((a) => assert.equal(!!a.crown, a.e.place === 1));
      for (const t of [0, winnerAt, winnerAt + 400, winnerAt + 1500]) s.update(t);
      s.update(D.endAt(winnerAt));
      s.root.updateMatrixWorld(true);
      const all = new D.T.Box3();
      order.forEach((e, i) => {
        const [x, y, scale] = s.foot(i);
        assert.ok(Math.abs(x - s.frame.cols[i]) < 14 * unit && Math.abs(y - s.frame.base) < 24 * unit && Math.abs(scale - 1) < 0.05, `${places}: Karton ${i} steht über seinem Schild (${x}, ${y}, ${scale})`);
        all.setFromObject(s.actors[i].figure);
        const [, top] = s.project((all.min.x + all.max.x) / 2, all.max.y, 0);
        assert.ok(top > s.frame.top - 30, `${places}: Figur ${i} ragt bis ${top} in die Überschrift`);
      });
      let calls = 0;
      let triangles = 0;
      s.root.traverse((o) => {
        if (!o.isMesh) return;
        const n = (o.geometry.index ?? o.geometry.attributes.position).count / 3;
        calls += o.castShadow ? 2 : 1;
        triangles += n * (o.count ?? 1) * (o.castShadow ? 2 : 1);
      });
      assert.ok(calls <= 45, `${calls} Zeichenaufrufe`);
      assert.ok(triangles <= 20_000, `${triangles} Dreiecke`);
      s.dispose();
    }
  }
});

test('jeder Zeitpunkt lässt sich einzeln zeichnen: keine ungültigen Lagen, am Ende liegt jeder Schnipsel', () => {
  const { s, winnerAt } = build([2, 1, 3, 4]);
  const m = new D.T.Matrix4();
  for (let t = 0; t <= D.endAt(winnerAt) + 500; t += 90) {
    s.update(t);
    for (const a of s.actors) for (const v of [...a.box.position.toArray(), ...a.box.scale.toArray(), a.figure.rotation.x, a.crown?.position.y ?? 0]) assert.ok(Number.isFinite(v));
  }
  s.pieces.forEach((p, i) => {
    s.bits.getMatrixAt(i, m);
    assert.ok(Math.abs(m.elements[13] - p.y) < 0.01, 'liegt');
    assert.ok(p.y > 1 && p.y < 400);
  });
  s.dispose();
});

test('dispose() gibt alles frei, was die Szene angelegt hat', () => {
  const { s } = build([1, 2, 3]);
  const open = new Set(s.trash);
  for (const x of s.trash) x.addEventListener('dispose', () => open.delete(x));
  s.root.traverse((o) => { if (o.isMesh) assert.ok(s.trash.includes(o.geometry) && s.trash.includes(o.material)); });
  s.dispose();
  assert.equal(open.size, 0);
  assert.equal(s.root.children.length, 0);
});

test('ohne WebGL gibt es keine Bühne, und es wird nicht jedes Mal neu versucht', () => {
  let asked = 0;
  const old = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => { asked++; return null; } }), body: { classList: { contains: () => false } } };
  try {
    assert.equal(D.openPodium('a'), null);
    assert.equal(D.openPodium('b'), null);
    assert.equal(asked, 1);
    assert.equal(D.keptPodium('b'), null);
  } finally {
    globalThis.document = old;
  }
});

test('three.js hängt weder am Handy noch am TV-Start: nur view.js holt es, und zwar per import()', () => {
  const graph = (entry, seen = new Set()) => {
    if (seen.has(entry)) return seen;
    seen.add(entry);
    const src = fs.readFileSync(entry, 'utf8');
    for (const [, spec] of src.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+'(\.[^']+)'|^import\s+'(\.[^']+)'/gm)) if (spec) graph(path.resolve(path.dirname(entry), spec), seen);
    return seen;
  };
  const tv = [...graph(path.join(WEB, 'tv/main.js'))];
  const phone = [...graph(path.join(WEB, 'phone/main.js'))];
  assert.ok(tv.some((f) => f.endsWith('podium/host.js')));
  assert.ok(!tv.some((f) => /three\.module|podium\/(view|scene|mesh)/.test(f)));
  assert.ok(!phone.some((f) => /three\.module|podium\//.test(f)));
});
