import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  faceSpec, mix, lighten, resolveBg, DEFAULT_BG, avatarKey, zigzagFill, stickerStrokes, STICKERS,
  HAIR_STYLES, EYES, MOUTHS, EXTRAS,
} from '../web/shared/avatar-art.js';

test('Standard-Figur: gleicher Name + Farbe → gleiche Figur, Groß-/Kleinschreibung egal', () => {
  assert.deepEqual(faceSpec('Anna', '#ffcc33'), faceSpec(' anna ', '#FFCC33'));
  const a = faceSpec('Anna', '#ffcc33');
  assert.ok(HAIR_STYLES.includes(a.hair) && EYES.includes(a.eyes) && MOUTHS.includes(a.mouth) && EXTRAS.includes(a.extra));
  assert.match(a.skin, /^#[0-9a-f]{6}$/);
});

test('Standard-Figuren unterscheiden sich zwischen Spielern', () => {
  const names = ['Anna', 'Ben', 'Cleo', 'Dave', 'Emil', 'Frida', 'Gustav', 'Hanna'];
  const looks = new Set(names.map((n) => { const f = faceSpec(n, '#33d6e0'); return `${f.hair}|${f.eyes}|${f.mouth}|${f.extra}|${f.skin}`; }));
  assert.equal(looks.size, names.length);
  assert.notDeepEqual(faceSpec('Anna', '#ffcc33'), faceSpec('Anna', '#33d6e0'));
});

test('Farben mischen', () => {
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(lighten('#ff0000', 1), '#ffffff');
  assert.equal(resolveBg(undefined, '#ffcc33'), DEFAULT_BG);
  assert.equal(resolveBg('kaputt', '#ffcc33'), DEFAULT_BG);
  assert.equal(resolveBg('#26305e', '#ffcc33'), '#26305e');
  assert.equal(resolveBg(null, '#000000'), mix('#000000', '#ffffff', 0.55));
});

test('Cache-Schlüssel ändert sich mit Strichen, Hintergrund und Farbe', () => {
  const strokes = [{ c: '#000000', w: 0.02, p: [0.1, 0.1, 0.5, 0.5] }];
  const base = avatarKey({ name: 'A', color: '#ffcc33', avatar: { strokes } });
  assert.notEqual(base, avatarKey({ name: 'A', color: '#ffcc33', avatar: { strokes, bg: '#26305e' } }));
  assert.notEqual(base, avatarKey({ name: 'A', color: '#33d6e0', avatar: { strokes } }));
  assert.notEqual(base, avatarKey({ name: 'A', color: '#ffcc33', avatar: { strokes: [{ ...strokes[0], c: '#ffffff' }] } }));
  assert.equal(avatarKey({ name: 'Anna', color: '#ffcc33', avatar: null }), avatarKey({ name: 'anna', color: '#ffcc33' }));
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
  const plain = { name: 'Anna', color: '#ffcc33', avatar: { strokes } };
  const hatted = { name: 'Anna', color: '#ffcc33', avatar: { strokes, hat: true } };
  assert.match(avatarHtml(plain, 84, { festive: true }), /av-hat/);
  assert.doesNotMatch(avatarHtml(hatted, 84, { festive: true }), /av-hat/);
  // Standard-Figur ohne gemaltes Bild bekommt den Hut immer
  assert.match(avatarHtml({ name: 'Ben', color: '#2d8cf0', avatar: null }, 84, { festive: true }), /av-hat/);
});
