import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mix, lighten, resolveBg, DEFAULT_BG, avatarKey, zigzagFill, stickerStrokes, STICKERS } from '../web/shared/avatar-art.js';
import {
  BEARDS, FIGURES, FRAMES, GLASSES, HAIR, HAIR_COLORS, HATS, LOOKS, MOODS, SKINS, buildFigure, defaultFigure, paintFigure, sanitizeFigure,
} from '../web/shared/figures.js';

const PLAIN = { look: 'wach', hat: 'ohne', glasses: 'ohne' };
const fox = (o = {}) => ({ kind: 'figur', id: 'fuchs', color: 0, ...PLAIN, ...o });
const person = (human = {}, o = {}) => ({ kind: 'mensch', human: { skin: 1, hair: 'kurz', hc: 1, beard: 'ohne', ...human }, ...PLAIN, ...o });

/** Jede Ebene muss sich malen lassen: gültiger Pfad, echte Farben, endliche Maße. */
function checkLayers(layers, what) {
  assert.ok(layers.length > 5, what);
  for (const o of layers) {
    if (o.g) {
      if (![o.x, o.y, o.s].every(Number.isFinite)) assert.fail(`${what}: Gruppe ${JSON.stringify(o)}`);
      checkLayers([...o.g, ...Array(6).fill({ d: 'M0 0', f: '#000000', s: null, w: 0 })], what);
      continue;
    }
    const colors = [o.f, o.s].every((c) => c === null || /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c));
    if (!/^M[-\d.\sA-Za-z]+$/.test(o.d) || /NaN|undefined|null|Infinity/.test(o.d) || !colors || !(o.f || o.s) || !Number.isFinite(o.w) || o.w < 0) assert.fail(`${what}: ${JSON.stringify(o)}`);
  }
}

test('Figuren: jede Figur und jeder Mensch mit jedem Teil in jeder Stimmung ergibt gültige Ebenen', () => {
  assert.equal(FIGURES.length, 24);
  const parts = [];
  for (const look of Object.keys(LOOKS)) for (const hat of Object.keys(HATS)) for (const glasses of Object.keys(GLASSES)) parts.push({ look, hat, glasses });
  for (const mood of MOODS) {
    for (const o of parts) for (const f of FIGURES) checkLayers(buildFigure({ kind: 'figur', id: f.id, color: 0, ...o }, '#2ed3e6', mood), `${f.id} ${mood} ${JSON.stringify(o)}`);
    for (const f of FIGURES) f.colors.forEach((_, color) => checkLayers(buildFigure({ kind: 'figur', id: f.id, color, ...PLAIN }, '#2ed3e6', mood), `${f.id} Farbe ${color}`));
    for (const hair of Object.keys(HAIR)) for (const beard of Object.keys(BEARDS)) {
      for (const hat of Object.keys(HATS)) checkLayers(buildFigure(person({ hair, beard }, { hat }), '#ff7a3d', mood), `${hair} ${beard} ${hat}`);
      for (const glasses of Object.keys(GLASSES)) checkLayers(buildFigure(person({ hair, beard }, { glasses }), '#ff7a3d', mood), `${hair} ${beard} ${glasses}`);
    }
    SKINS.forEach((_, skin) => HAIR_COLORS.forEach((_c, hc) => checkLayers(buildFigure(person({ skin, hc }), '#ff7a3d', mood), `Haut ${skin} Haar ${hc}`)));
  }
});

test('Figuren: Stimmung und Krone ändern das Bild, Striche liegen obenauf', () => {
  for (const f of FIGURES) {
    const looks = MOODS.map((m) => JSON.stringify(buildFigure({ kind: 'figur', id: f.id, color: 0, ...PLAIN }, '#2ed3e6', m)));
    assert.equal(new Set(looks).size, MOODS.length, f.id);
  }
  const crowned = buildFigure(fox({ hat: 'cowboy' }), '#2ed3e6', 'jubel', { hat: 'krone' });
  assert.deepEqual(crowned, buildFigure(fox({ hat: 'krone' }), '#2ed3e6', 'jubel'), 'Krone statt Cowboyhut');
  const strokes = [{ c: '#ff0000', w: 0.05, p: [0.1, 0.2, 0.3, 0.4] }, { c: '#00ff00', w: 0.02, p: [0.5, 0.5] }];
  assert.deepEqual(buildFigure(fox(), '#2ed3e6', 'normal', { strokes }).slice(-2), [
    { d: 'M20 40L60 80', f: null, s: '#ff0000', w: 10 }, { d: 'M100 100l.1 0', f: null, s: '#00ff00', w: 4 },
  ]);
});

test('Figuren malen: Löcher bleiben frei, jeder Rahmen hinterlässt den Canvas, wie er war', () => {
  const had = globalThis.Path2D;
  globalThis.Path2D = class { constructor(d) { this.d = d; } };
  try {
    for (const frame of ['ring', 'cutout', 'none', 'disc']) {
      let depth = 0;
      const fills = [];
      const g = new Proxy({}, {
        get: (t, k) => t[k] ?? ((...a) => { if (k === 'save') depth++; if (k === 'restore') depth--; if (k === 'fill' && a[0]) fills.push([a[0].d, a[1]]); }),
        set: (t, k, v) => { t[k] = v; return true; },
      });
      paintFigure(g, person({ hair: 'tuch' }, { hat: 'krone' }), '#ff7a3d', 256, { frame });
      assert.equal(depth, 0, frame);
      assert.ok(fills.some(([d, rule]) => d.includes('ZM') && rule === 'evenodd'), `${frame}: Kopftuch lässt das Gesicht frei`);
      assert.ok(FRAMES[frame].w > 0 && FRAMES[frame].h > 0);
    }
  } finally {
    globalThis.Path2D = had;
  }
});

test('Standardfigur: fest aus dem Namen, weicht belegten Figuren aus', () => {
  assert.deepEqual(defaultFigure('Anna', '#ff7a3d'), defaultFigure(' anna ', '#ff7a3d'));
  const first = defaultFigure('Anna', '#ff7a3d');
  assert.deepEqual(sanitizeFigure(first), first);
  const second = defaultFigure('Anna', '#ff7a3d', [first.id]);
  assert.notEqual(second.id, first.id);
  assert.equal(defaultFigure('Anna', '#ff7a3d', ['gibtsnicht', undefined]).id, first.id);
  assert.equal(defaultFigure('Anna', '#ff7a3d', FIGURES.map((f) => f.id)).id, first.id, 'alles belegt: dann doch dieselbe');
  for (const f of FIGURES) for (const pc of ['#ff7a3d', '#2ed3e6', '#ff5fa2', '#b38cff']) {
    const fig = defaultFigure('Anna', pc, FIGURES.filter((x) => x !== f).map((x) => x.id));
    assert.equal(fig.id, f.id);
    assert.ok(f.colors[fig.color]);
  }
  assert.ok(FIGURES.some((f) => f.id === defaultFigure(undefined, undefined).id));
});

test('Figur prüfen: nur bekannte Schlüssel und Werte', () => {
  for (const good of [fox(), fox({ color: 3, look: 'cool', hat: 'krone', glasses: 'nase' }), person({ hair: 'tuch', beard: 'voll', skin: 5, hc: 7 })]) assert.deepEqual(sanitizeFigure(good), good);
  for (const bad of [null, undefined, 7, 'fuchs', [], {}, { kind: 'figur' }, { kind: 'figur', id: 'constructor' }, { kind: 'figur', id: '__proto__' }, { kind: 'figur', id: ['fuchs'] },
    { kind: 'mensch' }, { kind: 'mensch', human: 'x' }, { kind: 'toString', id: 'fuchs' }]) assert.equal(sanitizeFigure(bad), null, JSON.stringify(bad));
  assert.deepEqual(sanitizeFigure({ kind: 'figur', id: 'fuchs', color: 99, look: '"><script>', hat: 'toString', glasses: { a: 1 }, human: {}, extra: 'x'.repeat(9999) }), fox());
  for (const color of [-1, 1.5, NaN, '1', Infinity]) assert.equal(sanitizeFigure(fox({ color })).color, 0);
  assert.deepEqual(sanitizeFigure({ kind: 'mensch', id: 'fuchs', human: { skin: 'url(x)', hair: 'valueOf', hc: -3, beard: null, more: 1 } }), person({ skin: 0, hc: 0 }));
});

test('Farben mischen', () => {
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(lighten('#ff0000', 1), '#ffffff');
  assert.equal(resolveBg(undefined, '#FF7A3D'), DEFAULT_BG);
  assert.equal(resolveBg('kaputt', '#FF7A3D'), DEFAULT_BG);
  assert.equal(resolveBg('#26305e', '#FF7A3D'), '#26305e');
  assert.equal(resolveBg(null, '#000000'), mix('#000000', '#ffffff', 0.55));
});

test('Cache-Schlüssel ändert sich mit Strichen, Hintergrund und Farbe', () => {
  const strokes = [{ c: '#000000', w: 0.02, p: [0.1, 0.1, 0.5, 0.5] }];
  const base = avatarKey({ name: 'A', color: '#FF7A3D', avatar: { strokes } });
  assert.notEqual(base, avatarKey({ name: 'A', color: '#FF7A3D', avatar: { strokes, bg: '#26305e' } }));
  assert.notEqual(base, avatarKey({ name: 'A', color: '#2ED3E6', avatar: { strokes } }));
  assert.notEqual(base, avatarKey({ name: 'A', color: '#FF7A3D', avatar: { strokes: [{ ...strokes[0], c: '#ffffff' }] } }));
  assert.equal(avatarKey({ name: 'Anna', color: '#FF7A3D', avatar: null }), avatarKey({ name: 'anna', color: '#FF7A3D' }));
  const keys = [{ figure: fox() }, { figure: fox({ hat: 'cap' }) }, { avatar: { fig: fox({ look: 'froh' }) } }, { avatar: { fig: fox(), strokes } }, { avatar: { strokes } }]
    .map((o) => avatarKey({ name: 'A', color: '#FF7A3D', ...o }));
  assert.equal(new Set(keys).size, keys.length, 'Figur, Teile, Blick und Bemalung zählen mit');
});

test('Zickzack füllt ein Dreieck innerhalb seiner Grenzen', () => {
  const pts = zigzagFill([[0.5, 0.1], [0.9, 0.9], [0.1, 0.9]], 0.05);
  assert.ok(pts.length >= 8 && pts.length % 2 === 0);
  for (let i = 0; i < pts.length; i += 2) {
    assert.ok(pts[i] >= 0.1 && pts[i] <= 0.9);
    assert.ok(pts[i + 1] >= 0.1 && pts[i + 1] <= 0.9);
  }
});

test('Sticker werden zu gültigen, kleinen Strichen (altes Datenformat)', () => {
  assert.ok(STICKERS.length >= 6);
  for (const { id } of STICKERS) {
    const list = stickerStrokes(id, 0.5, 0.5, { color: '#ff5fa2' });
    assert.ok(list.length >= 1 && list.length <= 12, id); // der TV nimmt höchstens 80 Striche an
    for (const s of list) {
      assert.match(s.c, /^#[0-9a-f]{6}$/i);
      assert.ok(s.w >= 0.004 && s.w <= 0.08, `${id} Breite ${s.w}`);
      assert.ok(s.p.length >= 2 && s.p.length % 2 === 0 && s.p.length <= 1200);
      assert.ok(s.p.every((v) => v >= 0 && v <= 1 && Math.round(v * 1000) === v * 1000));
    }
    assert.ok(JSON.stringify(list).length < 6000, `${id} zu groß`);
  }
  // am Rand: Koordinaten werden auf 0…1 begrenzt
  assert.ok(stickerStrokes('hat', 0.99, 0.01).every((s) => s.p.every((v) => v >= 0 && v <= 1)));
  assert.deepEqual(stickerStrokes('gibtsnicht', 0.5, 0.5), []);
});

test('Silvester-Partyhut: kein zweiter Hut, wenn der Avatar schon einen Hut-Sticker trägt', async () => {
  const { avatarHtml } = await import('../web/tv/avatar.js');
  const strokes = [{ c: '#ff0000', w: 0.02, p: [0.1, 0.1, 0.5, 0.5] }];
  const plain = { name: 'Anna', color: '#FF7A3D', avatar: { strokes } };
  const hatted = { name: 'Anna', color: '#FF7A3D', avatar: { strokes, hat: true } };
  assert.match(avatarHtml(plain, 84, { festive: true }), /av-hat/);
  assert.doesNotMatch(avatarHtml(hatted, 84, { festive: true }), /av-hat/);
});

/** Genug Browser für avatarHtml: merkt sich, wie viele Bilder gemalt wurden. */
async function withCanvas(fn) {
  const had = { document: globalThis.document, Path2D: globalThis.Path2D };
  const painted = [];
  const g = new Proxy({}, { get: (t, k) => t[k] ?? (() => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.Path2D = class {};
  globalThis.document = {
    head: { append() {} },
    createElement: (tag) => (tag === 'canvas' ? { getContext: () => g, toDataURL() { painted.push([this.width, this.height]); return `data:image/png;${painted.length}`; } } : {}),
  };
  try {
    return await fn(await import('../web/tv/avatar.js'), painted);
  } finally {
    Object.assign(globalThis, had);
  }
}

test('avatarHtml: Partyhut und Krone sitzen auf der Figur, eigene Kopfbedeckung bleibt', () => withCanvas(({ avatarHtml }) => {
  const p = (o) => ({ name: 'Ben', color: '#2d8cf0', avatar: null, figure: fox(o) });
  const hat = (html) => /data-hat="(\w+)"/.exec(html)[1];
  assert.equal(hat(avatarHtml(p(), 84, { festive: true })), 'party');
  assert.equal(hat(avatarHtml(p(), 40, { festive: true })), 'ohne', 'zu klein');
  assert.equal(hat(avatarHtml(p(), 84, { festive: false })), 'ohne');
  assert.equal(hat(avatarHtml(p({ hat: 'cowboy' }), 84, { festive: true })), 'cowboy');
  assert.equal(hat(avatarHtml(p({ hat: 'cowboy' }), 84, { festive: true, hat: 'krone' })), 'krone');
  assert.doesNotMatch(avatarHtml(p(), 84, { festive: true }), /av-hat/, 'kein zweiter Hut obendrauf');
}));

test('avatarHtml und avatarThumb: Bilder werden je Stimmung und Rahmen einmal gemalt', () => withCanvas(({ avatarHtml, avatarThumb }, painted) => {
  const p = { name: 'Cache', color: '#2d8cf0', figure: fox({ look: 'grimmig' }) };
  const all = () => [avatarHtml(p, 84), avatarHtml(p, 84, { mood: 'jubel' }), avatarHtml(p, 84, { frame: 'cutout' }), avatarThumb(p, 96)];
  const first = all();
  assert.equal(painted.length, 4);
  assert.deepEqual(all(), first);
  assert.equal(painted.length, 4, 'zweites Mal aus dem Cache');
  assert.deepEqual(painted[3], [96, 96], 'Fähnchen im Minigolf ist quadratisch');
  assert.match(first[2], /av-cutout.*width:84px;height:96px/);
  const drawn = { ...p, avatar: { strokes: [{ c: '#ff0000', w: 0.02, p: [0.1, 0.1] }] } };
  assert.equal(avatarHtml(drawn, 84, { mood: 'jubel', frame: 'cutout' }), avatarHtml(drawn, 84), 'gemaltes Bild bleibt rund und unverändert');
}));
