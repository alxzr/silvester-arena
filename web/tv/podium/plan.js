// Podest in 3D: reine Rechnung ohne three.js und ohne DOM – wer wann fällt, wie hoch die Kartons sind, wie sie nachgeben.
// Einheit der Szene: ein Bühnenpixel in der vordersten Kartonreihe (frame.unit vergrößert sie für die Siegerehrung).

export const LAND = 250; // ms nach „jetzt ist dieser Platz dran“ schlägt der Karton auf
export const FALL = 380; // so lange fällt er
export const STAND_UP = 120; // nach dem Aufprall klappt der Aufsteller hoch …
export const CROWN = 620; // … und später fällt die Krone
export const CROWN_FALL = 260;
export const CONFETTI = 500; // nach dem Aufprall des Siegers
export const FLIGHT = 2600; // dann liegt der letzte Schnipsel
export const MOVE = 1300; // Kamerafahrt zum Sieger, beginnt kurz vor seinem Aufprall

export const BOX_W = 250;
export const BOX_D = 180;
const BOX_H = { 1: 232, 2: 168, 3: 122, 4: 92 };
/** Pappfiguren: Vergrößerung gegenüber dem Figurenmaß (200 breit) … */
export const SCALE = { win: 1.26, other: 1.04 };
/** … und damit die Höhe vom Fuß bis zur Kronen- bzw. Hutspitze. */
export const FIGURE = { win: 322, other: 264 };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Ende der ganzen Inszenierung: danach wird nichts mehr gezeichnet. */
export const endAt = (winnerAt) => winnerAt + LAND + CONFETTI + FLIGHT + 100;

/**
 * Größen für den Platz, den die Schrift lässt: gleiche Plätze gleich hoch, bessere immer höher.
 * @param {{place:number, win:boolean}[]} order
 * @param {{base:number, top:number, unit:number}} frame base: Unterkante der Kartons, top: so hoch darf die Krone (Bühnen-px)
 * @returns {{figure:number, heights:number[]}} figure: Maßstab der Aufsteller, heights: Kartonhöhe je Eintrag
 */
export function sizes(order, { base, top, unit }) {
  const room = (base - top) / unit;
  const figure = clamp(room / (BOX_H[1] + FIGURE.win), 0.5, 1.18);
  const k = clamp((room - FIGURE.win * figure) / BOX_H[1], 0.5, 1.35);
  return { figure, heights: order.map((e) => Math.round((BOX_H[e.place] ?? BOX_H[4]) * k)) };
}

/** Höhe des Kartons über seinem Platz und wie er gestaucht ist. @param {number} t ms seit „dran“ */
export function boxPose(t, height) {
  const f = (t - LAND + FALL) / FALL;
  if (f <= 0) return { visible: false, y: height, squash: 1, tilt: 1 };
  if (f < 1) return { visible: true, y: height * (1 - f * f), squash: 1.04, tilt: 1 - f };
  const s = (t - LAND) / 1000;
  return { visible: true, y: 0, squash: 1 - 0.2 * Math.exp(-7.5 * s) * Math.cos(26 * s), tilt: 0 };
}

/** Aufsteller klappt an seiner Unterkante hoch: 0 = liegt flach auf dem Karton, 1 = steht (federt kurz drüber). */
export function standPose(t) {
  const s = (t - LAND - STAND_UP) / 1000;
  if (s <= 0) return 0;
  const k = 1 - Math.exp(-7 * s) * Math.cos(11 * s);
  return s > 1.2 ? 1 : k;
}

/** Krone: Abstand über dem Kopf in 0…1, danach kurzer Hopser. */
export function crownPose(t) {
  const f = (t - LAND - CROWN) / CROWN_FALL;
  if (f <= 0) return { visible: false, y: 1 };
  if (f < 1) return { visible: true, y: 1 - f * f };
  const s = (f - 1) * CROWN_FALL / 1000;
  return { visible: true, y: 0.1 * Math.exp(-9 * s) * Math.abs(Math.sin(14 * s)) };
}

/** Kamerafahrt: 0 = weiter Blick, 1 = beim Sieger. */
export function cameraMove(t, winnerAt) {
  const f = clamp((t - winnerAt - LAND + 200) / MOVE, 0, 1);
  return f * f * (3 - 2 * f);
}

/** Wann steht dieser Platz so weit, dass sein Schild kommt? */
export const labelAt = (at) => at + LAND + 60;
