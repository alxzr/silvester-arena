// Ehrung: reine Rechnung ohne three.js und ohne DOM – wer wann dran ist, wie hoch die Kartons sind, wie alles fällt, hüpft
// und nachgibt. Die Zeiten gelten für beide Fassungen: 3D rechnet je Bild damit, 2D bekommt sie als CSS-Variablen (screens.js).
// Einheit der Szene: ein Bühnenpixel in der vordersten Kartonreihe (frame.unit vergrößert sie für die Siegerehrung).

export const LAND = 250; // ms nach „jetzt ist dieser Platz dran“ schlägt der Karton auf
export const FALL = 380; // so lange fällt er
export const JUMP = 80; // nach dem Aufprall springt die Figur hinter dem Karton hervor …
export const JUMP_MS = 430; // … und landet so viel später oben drauf
export const HOP = LAND + JUMP + JUMP_MS; // Landung der Figur, ms nach „dran“
export const CROWN = 620; // nach dem Aufprall des Kartons fällt die Krone
export const CROWN_FALL = 260;
export const CONFETTI = 850; // nach dem Aufprall des Siegers: mit der Krone
export const FLIGHT = 2600; // dann liegt der letzte Schnipsel
export const MOVE = 1300; // Kamerafahrt zum Sieger, beginnt kurz vor seinem Aufprall
// Reaktionen: jubel beginnt nach der eigenen Landung, autsch (letzter Platz kippt um) mit dem Aufprall des Siegers
export const CHEER = 1200; // ms nach „dran“
export const CHEER_MS = 1080;
export const FLOP = LAND + 40; // ms nach „der Sieger ist dran“
export const FLOP_MS = 1750;
// Zettel „Gesamt heute“, ms nach „der Sieger ist dran“
export const SHEET = 900; // die neuen Punkte fliegen los …
export const FLY = 450;
export const TALLY = 600; // … werden dazugezählt …
export const SWAP = SHEET + FLY + TALLY + 50; // … und die Zeilen rutschen auf ihren neuen Platz
export const SWAP_MS = 600;
export const DONE = SWAP + SWAP_MS + 50; // jetzt steht alles Wichtige
export const DRUM = 700; // Trommelwirbel vor dem Sieger
export const GAP = 550; // Abstand zwischen zwei Plätzen

export const BOX_W = 250;
export const BOX_D = 180;
const BOX_H = { 1: 232, 2: 168, 3: 122, 4: 92 };
/** Pappfiguren: Vergrößerung gegenüber dem Figurenmaß (200 breit) … */
export const SCALE = { win: 1.26, other: 1.04 };
/** … und damit die Höhe vom Fuß bis zur Kronen- bzw. Hutspitze. */
export const FIGURE = { win: 322, other: 264 };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * Zeitplan einer Ehrung: vom letzten Platz nach vorn, gleiche Plätze zusammen, vor dem Sieger ein Trommelwirbel.
 * @param {number[]} places @param {{start:number, gap?:number, drum?:number}} o ms
 * @returns {{at:(place:number)=>number, winnerAt:number, drumAt:number, drum:number, doneAt:number}} drum: 0 = kein Wirbel (allein)
 */
export function timeline(places, { start, gap = GAP, drum = DRUM }) {
  const ranks = [...new Set(places)].sort((a, b) => b - a);
  const roll = places.length > 1 ? drum : 0;
  const winnerAt = start + (ranks.length - 1) * gap + roll;
  return {
    at: (place) => (place === ranks[ranks.length - 1] ? winnerAt : start + ranks.indexOf(place) * gap),
    winnerAt, drumAt: winnerAt - roll, drum: roll && roll + LAND - 50, doneAt: winnerAt + DONE,
  };
}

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
  return { visible: true, y: 0, squash: 1 - 0.2 * spring(t - LAND, 7.5, 26) - 0.08 * spring(t - HOP, 9, 28), tilt: 0 };
}

/** Ausklingendes Nachfedern: 1 im Moment des Stoßes, danach gegen 0. @param {number} ms seit dem Stoß */
const spring = (ms, damp, speed) => (ms < 0 ? 0 : Math.exp((-damp * ms) / 1000) * Math.cos((speed * ms) / 1000));

/**
 * Sprung auf den Karton: aus der Versenkung dahinter im Bogen nach oben, Landung mit Schwung.
 * @param {number} t ms seit „dran“ @param {number} depth so weit unter der Kartonoberseite geht es los
 * @returns {{visible:boolean, y:number, back:number, turn:number, squash:number}} y über dem Karton · back: 1 = hinter dem
 *   Karton, 0 = obendrauf · turn: 1…0 Umdrehung im Flug
 */
export function jumpPose(t, depth) {
  const f = (t - LAND - JUMP) / JUMP_MS;
  if (f <= 0) return { visible: false, y: -depth, back: 1, turn: 1, squash: 1 };
  if (f >= 1) return { visible: true, y: 0, back: 0, turn: 0, squash: 1 - 0.24 * spring(t - HOP, 8, 25) };
  const k = clamp((f - 0.35) / 0.65, 0, 1);
  return { visible: true, y: -depth * (1 - f) + 3.1 * depth * f * (1 - f), back: 1 - k * k * (3 - 2 * k), turn: 1 - f, squash: 1.08 };
}

const REST = { y: 0, roll: 0, tip: 0, squash: 1 };
/**
 * Reaktion auf den eigenen Platz; davor und danach steht die Figur still.
 * @param {string} mood jubel: drei Hüpfer · autsch: wackelt, kippt nach hinten, rappelt sich auf · sonst: kurzes Wippen
 * @param {number} own ms seit „dran“ @param {number} win ms seit „der Sieger ist dran“
 * @returns {{y:number, roll:number, tip:number, squash:number}} y: Höhe in Figurenhöhen · roll: Neigung seitwärts (rad) ·
 *   tip: 0 steht, 1 liegt auf dem Rücken
 */
export function reactPose(mood, own, win) {
  if (mood === 'jubel') {
    const f = (own - CHEER) / CHEER_MS;
    if (f <= 0 || f >= 1) return REST;
    const hop = Math.floor(f * 3);
    const up = Math.sin((f * 3 - hop) * Math.PI);
    return { y: up * [0.2, 0.15, 0.09][hop], roll: up * [0.13, -0.13, 0.07][hop], tip: 0, squash: 1 + clamp(Math.min(f, 1 - f) * 14, 0, 1) * (0.12 * up - 0.08) };
  }
  if (mood === 'autsch') {
    const t = win - FLOP;
    if (t <= 0 || t >= FLOP_MS) return REST;
    const sway = Math.sin(t / 46) * 0.16 * clamp(t / 90, 0, 1) * clamp((380 - t) / 120, 0, 1);
    const fall = clamp((t - 300) / 260, 0, 1);
    const lie = t < 560 ? fall * fall : t < 1000 ? 1 - 0.07 * Math.abs(Math.sin((t - 560) / 70)) * clamp((800 - t) / 240, 0, 1) : spring(t - 1000, 7, 9.5) * clamp((FLOP_MS - t) / 200, 0, 1);
    return { y: 0, roll: sway, tip: lie, squash: 1 };
  }
  const f = (own - HOP - 200) / 500;
  return f <= 0 || f >= 1 ? REST : { ...REST, roll: Math.sin(f * Math.PI * 2) * 0.09 * (1 - f) };
}

/** Der Aufprall des Siegers lässt die anderen kurz hochhüpfen. @returns {number} 0…1 */
export function joltPose(win) {
  const f = (win - LAND) / 200;
  return f <= 0 || f >= 1 ? 0 : Math.sin(f * Math.PI);
}

/** Trommelwirbel: Verlauf 0…1, davor null. @param {{drumAt:number, drum:number}} line */
export function drumPose(t, { drumAt, drum }) {
  const f = (t - drumAt) / (drum || 1);
  return drum && f > 0 && f < 1 ? f : null;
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

/** Wann steht dieser Platz so weit, dass sein Schild kommt? (mit dem Sprung der Figur) */
export const labelAt = (at) => at + LAND + 200;
