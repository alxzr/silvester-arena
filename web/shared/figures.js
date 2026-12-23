// Figuren als Avatare: Auswahl, Standardfigur, Prüfung und das Zusammensetzen zu Ebenen. Die Zeichnungen selbst
// stehen in figure-art.js. Reine Logik ohne DOM; nur paintFigure() braucht einen Canvas-2D-Kontext (und Path2D).
//
// Eine gewählte Figur (player.avatar.fig, player.figure) sieht so aus:
//   { kind: 'figur',  id: 'fuchs', color: 0, look: 'wach', hat: 'ohne', glasses: 'ohne' }
//   { kind: 'mensch', human: { skin, hair, hc, beard },   look, hat, glasses }
import { hash, hexToRgb } from './colors.js';
import { hasOwn } from './util.js';
import {
  BEARDS, CREAM, FIGURE_ART, FIT, GLASSES, HAIR, HAIR_COLORS, HAIR_TOP, HATS, HAT_ART, INK, LOOKS, OPAQUE_GLASSES, SKINS,
  eyes, glasses, headphones, human, mouth, shade, tint,
} from './figure-art.js';

export { BEARDS, GLASSES, HAIR, HAIR_COLORS, HATS, LOOKS, SKINS };
/** Alle Figuren zum Aussuchen: { id, name, colors }. */
export const FIGURES = Object.values(FIGURE_ART).map(({ id, name, colors }) => ({ id, name, colors }));
/** normal = der gewählte Blick, dran = schaut hoch und überlegt, jubel, autsch. */
export const MOODS = ['normal', 'dran', 'jubel', 'autsch'];

// ---- Auswahl ----------------------------------------------------------------------------

/** Abstand zweier Farben (Summe über Rot, Grün, Blau). */
const distance = (a, b) => hexToRgb(a).reduce((sum, v, i) => sum + Math.abs(v - hexToRgb(b)[i]), 0);

/**
 * Standardfigur für alle, die nichts ausgesucht haben: gleicher Name → gleiche Figur, sofern sie noch frei ist.
 * Die Farbe weicht aus, wenn Kopf und Pulli (Spielerfarbe) sonst ineinander verschwimmen.
 * @param {string} name @param {string} color Spielerfarbe @param {Iterable<string>} [taken] IDs, die schon jemand am Tisch hat
 */
export function defaultFigure(name, color, taken = []) {
  const used = new Set(taken);
  const start = hash(String(name ?? '').trim().toLowerCase()) % FIGURES.length;
  const free = FIGURES.map((_, i) => FIGURES[(start + i) % FIGURES.length]).find((f) => !used.has(f.id));
  const { id, colors } = free ?? FIGURES[start];
  const distinct = colors.findIndex((c) => distance(c, color) > 70);
  return { kind: 'figur', id, color: Math.max(0, distinct), look: 'wach', hat: 'ohne', glasses: 'ohne' };
}

const oneOf = (list, value, fallback) => (typeof value === 'string' && hasOwn(list, value) ? value : fallback);
const indexIn = (list, value) => (Number.isInteger(value) && value >= 0 && value < list.length ? value : 0);

/** Figur vom Handy oder aus dem Speicher prüfen: nur bekannte Schlüssel und Werte; null, wenn es keine Figur ist. */
export function sanitizeFigure(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const parts = { look: oneOf(LOOKS, raw.look, 'wach'), hat: oneOf(HATS, raw.hat, 'ohne'), glasses: oneOf(GLASSES, raw.glasses, 'ohne') };
  if (raw.kind === 'mensch') {
    const h = raw.human;
    if (!h || typeof h !== 'object') return null;
    const look = { skin: indexIn(SKINS, h.skin), hair: oneOf(HAIR, h.hair, 'kurz'), hc: indexIn(HAIR_COLORS, h.hc), beard: oneOf(BEARDS, h.beard, 'ohne') };
    return { kind: 'mensch', human: look, ...parts };
  }
  const id = raw.kind === 'figur' ? oneOf(FIGURE_ART, raw.id, null) : null;
  return id && { kind: 'figur', id, color: indexIn(FIGURE_ART[id].colors, raw.color), ...parts };
}

// ---- Zusammensetzen -----------------------------------------------------------------------

const GLOW = '#7CF5E0';

/** Farbe der Augenlider: passend zu dem, was rund ums Auge liegt. */
function lidColor(fig, art, color) {
  if (fig.kind === 'mensch') return shade(SKINS[fig.human.skin], 0.12);
  if (art.face.skull || art.face.li === CREAM) return '#5A5278';
  if (art.face.robo) return '#2C3D6B';
  if (fig.id === 'pinguin') return '#CFD3E6';
  if (fig.id === 'avocado' || fig.id === 'toast') return '#D9C27A';
  return shade(color, 0.14);
}

/** Striche (Koordinaten und Breite 0…1 wie auf der Zeichenfläche) als Ebenen auf dem 200er-Feld. */
function strokeLayers(strokes = []) {
  return (strokes ?? []).filter((s) => s.p?.length >= 2).map((s) => {
    const points = [];
    for (let i = 0; i + 1 < s.p.length; i += 2) points.push(`${+(s.p[i] * 200).toFixed(1)} ${+(s.p[i + 1] * 200).toFixed(1)}`);
    return { d: `M${points.join('L')}${points.length === 1 ? 'l.1 0' : ''}`, f: null, s: s.c, w: +(s.w * 200).toFixed(2) };
  });
}

/** Schultern im Pulli (Spielerfarbe) mit Kragen; unten offen, der Rahmen schneidet ab. */
export const shoulders = (playerColor) => [
  { d: 'M22 214C24 172 60 160 100 160C140 160 176 172 178 214Z', f: playerColor, s: INK, w: 6 },
  { d: 'M74 163Q100 184 126 163', f: null, s: shade(playerColor, 0.35), w: 6 },
];

/** Kopfbedeckung als Ebene; der Haaransatz liegt bei (100, y). */
export const hatLayer = (hat, playerColor, { y, s }) => ({ g: HAT_ART[hat](playerColor), x: 100, y: y + 2, s });

/** Wo ein Hut auf dieser Figur sitzt: { y, s: Maßstab, behind: hinter den Augen (Frosch) }. */
export function hatSeat(fig) {
  const def = FIGURE_ART[fig.id] ?? FIGURE_ART.fuchs;
  const art = fig.kind === 'mensch' ? human(fig.human) : def.make(def.colors[0]);
  return { ...art.hat, behind: !!art.hatBehind };
}

/**
 * Figur als Liste von Ebenen (von hinten nach vorn) auf einem Feld von 200 × 200; Hüte ragen oben heraus.
 * @param {object} fig geprüfte Figur (sanitizeFigure) @param {string} playerColor @param {string} [mood] siehe MOODS
 * @param {{hat?:string, bare?:boolean, strokes?:any[]}} [o] hat ersetzt die Kopfbedeckung (Krone, Partyhut), strokes liegen auf der
 *   Figur; bare: alles ist für den Hut hergerichtet, er selbst fehlt aber (auf dem Podest fällt die Krone als eigenes Teil herunter)
 */
export function buildFigure(fig, playerColor, mood = 'normal', { hat = fig.hat, bare = false, strokes } = {}) {
  const person = fig.kind === 'mensch';
  const def = FIGURE_ART[fig.id] ?? FIGURE_ART.fuchs;
  const color = def.colors[fig.color] ?? def.colors[0];
  const art = person ? human(fig.human) : def.make(color);
  const headset = hat === 'kopfhoerer';
  const onHead = hat !== 'ohne' && !headset; // Hut auf dem Scheitel

  const body = art.noBody ? [] : shoulders(playerColor);
  // Kopfhörer brauchen mehr Platz, wenn Haare oder Tuch über den Ohren liegen
  const ear = { tuch: 58, afro: 60 }[art.hairHat] ?? 53;
  const fit = person ? [ear, 106, HAIR_TOP[art.hairHat], 49] : FIT[def.id];

  const phones = headset ? headphones(fit, playerColor) : null;
  const seat = (hat === 'bluete' && art.kranz) || art.hat;
  let headwear = phones?.band ?? [];
  if (onHead) headwear = bare ? [] : [hatLayer(hat, playerColor, seat)];
  const behind = art.hatBehind && seat === art.hat; // Frosch: Die Augen sitzen vor dem Hut

  const face = { ...art.face, third: art.face.third && !onHead }; // das dritte Auge verschwindet unter dem Hut
  let specs = fig.glasses === 'ohne' ? [] : glasses(fig.glasses, face, playerColor, fit[3]);
  // Dunkle Brille auf dunklem Bildschirm: leuchtender Rand
  if (face.robo) specs = [...specs.map((o) => ({ ...o, f: o.f && GLOW, s: GLOW, w: o.w + 6 })), ...specs];
  const falseNose = fig.glasses === 'nase'; // verdeckt Nase und Mund

  return [
    ...(onHead && art.hairHat === 'dutt' ? [] : art.back), // der Dutt passt unter keinen Hut
    ...(behind ? headwear : []),
    ...body,
    ...art.head,
    ...(hat === 'ohne' ? art.deko ?? [] : []),
    ...eyes(face, mood, fig.look, lidColor(fig, art, color), OPAQUE_GLASSES.includes(fig.glasses)),
    ...(falseNose && !art.keepFront ? [] : art.front),
    ...(falseNose && mood !== 'jubel' ? [] : mouth(face, mood, fig.look)),
    ...(behind ? [] : headwear),
    ...(phones?.cups ?? []),
    ...specs,
    ...strokeLayers(strokes),
  ];
}

// ---- Malen (Canvas) -------------------------------------------------------------------------

/**
 * Sichtbarer Ausschnitt je Rahmen in Figurenmaß; w wird auf die Bildbreite gestreckt.
 * ring: Ring um (100, 108) in Spielerfarbe, der Kopf schaut oben heraus · cutout: ausgeschnittene Pappfigur mit Tinten- und
 * Cremerand · none: nur die Figur · disc: Quadrat ohne Ring, darf rund beschnitten werden (discHat: mit Platz für den Hut)
 */
export const FRAMES = {
  ring: { x: 0, y: -50, w: 200, h: 250 },
  cutout: { x: -14, y: -64, w: 228, h: 261 },
  none: { x: 0, y: -50, w: 200, h: 250 },
  disc: { x: 8, y: 14, w: 184, h: 184 },
  discHat: { x: -6, y: -16, w: 212, h: 212 },
};
const RING = { x: 100, y: 108 };

/** Alle Ebenen malen; pen(g, Ebene, Path2D, Maßstab) bestimmt, wie. */
function eachPath(g, layers, pen, scale = 1) {
  for (const o of layers) {
    if (o.g) {
      g.save();
      g.translate(o.x, o.y);
      g.scale(o.s, o.s);
      eachPath(g, o.g, pen, scale * o.s);
      g.restore();
    } else pen(g, o, new Path2D(o.d), scale);
  }
}

function paintLayer(g, o, path) {
  if (o.f) {
    g.fillStyle = o.f;
    g.fill(path, o.d.includes('ZM') ? 'evenodd' : 'nonzero'); // Pfad mit Loch (Kopftuch): innen frei lassen
  }
  o.art?.(g); // eigenes Bild auf dieser Fläche (selbst Gemaltes)
  if (o.s) {
    g.strokeStyle = o.s;
    g.lineWidth = o.w;
    g.stroke(path);
  }
}

/** Umriss: jede Ebene einfarbig und ringsum um `extra` Einheiten dicker. */
const outline = (color, extra) => (g, o, path, scale) => {
  if (o.f) {
    g.fillStyle = color;
    g.fill(path);
  }
  g.strokeStyle = color;
  g.lineWidth = o.w + extra / scale;
  g.stroke(path);
};

function ringArc(g, r, color, width, from = 0, to = Math.PI * 2) {
  g.beginPath();
  g.arc(RING.x, RING.y, r, from, to);
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
}

function paintRing(g, layers, color) {
  g.lineCap = 'butt';
  g.beginPath();
  g.arc(RING.x, RING.y, 88, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
  ringArc(g, 88, INK, 7);
  g.beginPath();
  g.arc(RING.x, RING.y, 76, 0, Math.PI * 2);
  g.fillStyle = tint(color, 0.62);
  g.fill();
  // Oberhalb der Ringmitte ist alles sichtbar, darunter schneidet der Ring die Figur ab
  g.save();
  g.clip(new Path2D('M-60 -80H260V108H184A84 84 0 0 1 16 108H-60Z'));
  g.lineCap = 'round';
  eachPath(g, layers, paintLayer);
  g.restore();
  ringArc(g, 84, color, 9, 0, Math.PI); // unterer Ring liegt vor der Figur
  ringArc(g, 88, INK, 6, 0, Math.PI);
}

/**
 * Ebenen als ausgeschnittene Pappfigur malen, S breit, Ausschnitt FRAMES.cutout. Unten gerade abgeschnitten, da steht sie auf.
 * @param {CanvasRenderingContext2D} g @param {object[]} layers @param {number} S
 */
export function paintCutout(g, layers, S) {
  const view = FRAMES.cutout;
  g.save();
  g.scale(S / view.w, S / view.w);
  g.translate(-view.x, -view.y);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.beginPath();
  g.rect(view.x, view.y, view.w, 198 - view.y);
  g.clip();
  eachPath(g, layers, outline(INK, 26));
  eachPath(g, layers, outline(CREAM, 17));
  eachPath(g, layers, paintLayer);
  g.restore();
}

/** Ein einzelnes Pappteil (Krone) ohne Papierrand, in den Maßen des Kontexts. */
export function paintPiece(g, layer) {
  g.lineJoin = 'round';
  g.lineCap = 'round';
  eachPath(g, [layer], paintLayer);
}

/**
 * Figur malen. Das Bild ist S breit und S · FRAMES[frame].h / FRAMES[frame].w hoch.
 * @param {CanvasRenderingContext2D} g @param {object} fig @param {string} color Spielerfarbe @param {number} S Bildbreite
 * @param {{mood?:string, frame?:'ring'|'cutout'|'none'|'disc', hat?:string, bare?:boolean, strokes?:any[]}} [o]
 */
export function paintFigure(g, fig, color, S, { mood = 'normal', frame = 'ring', hat = fig.hat, bare, strokes } = {}) {
  const layers = buildFigure(fig, color, mood, { hat, bare, strokes });
  if (frame === 'cutout') return void paintCutout(g, layers, S);
  const view = FRAMES[frame === 'disc' && hat !== 'ohne' && hat !== 'kopfhoerer' ? 'discHat' : frame] ?? FRAMES.ring;
  g.save();
  g.scale(S / view.w, S / view.w);
  g.translate(-view.x, -view.y);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  if (frame === 'ring') paintRing(g, layers, color);
  else {
    if (frame === 'disc') {
      g.fillStyle = tint(color, 0.62);
      g.fillRect(view.x, view.y, view.w, view.h);
    }
    eachPath(g, layers, paintLayer);
  }
  g.restore();
}
