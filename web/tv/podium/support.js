// Darf das Podest in 3D erscheinen? Ohne three.js – wer nur 2D kann, lädt es gar nicht erst.
import { perf } from '../perf.js';
import { allowed, noteLoss } from '../../games/golf/3d/support.js'; // Kontextverluste zählen über die ganze App

//   still   nur das fertige Bild, keine Bewegung (Sparmodus, reduzierte Bewegung)
export const QUALITY = {
  voll: { name: 'voll', width: 1280, aa: true, shadow: 1024, still: false, confetti: 170 },
  leicht: { name: 'leicht', width: 1280, aa: true, shadow: 1024, still: true, confetti: 90 },
};

const params = () => new URLSearchParams(globalThis.location?.search ?? '');
/** ?podest=2d: immer flach. ?podest=3d (oder ?golf=3d) erzwingt 3D auch mit Software-Grafik (Tests, Fehlersuche). */
const flat = () => params().get('podest') === '2d';
const forced = () => params().get('podest') === '3d' || params().get('golf') === '3d';

let none = false; // dieses Gerät hat kein (brauchbares) WebGL: nicht bei jedem Ergebnis neu versuchen
let slow = 0; // Durchläufe, die geruckelt haben oder nicht rechtzeitig fertig waren

export const reduced = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
export const eco = () => perf.eco || perf.level > 0 || !!globalThis.document?.body?.classList.contains('eco');

/** Grafikstufe oder null (= 2D). Ab der halben Auflösung und nach drei zähen Durchläufen bleibt es flach. */
export function podiumQuality() {
  if (typeof document === 'undefined' || none || flat() || !allowed() || perf.level > 2 || slow > 3) return null;
  return eco() || reduced() || slow > 1 ? QUALITY.leicht : QUALITY.voll;
}

export function noteSlow() {
  if (!forced()) slow++;
}
export { noteLoss };

/** Erzwungenes 3D (Software-Grafik ist langsam) darf sich Zeit lassen. */
export const deadline = (ms) => (forced() ? 8000 : ms);

/** WebGL-2-Fläche oder null. */
export function openSurface({ aa }) {
  let context = null;
  let canvas = null;
  try {
    canvas = document.createElement('canvas');
    context = canvas.getContext('webgl2', {
      alpha: false, antialias: aa, depth: true, stencil: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: !forced(),
    });
  } catch { /* gesperrt */ }
  if (!context) none = true;
  return context ? { canvas, context } : null;
}

export function closeSurface(surface) {
  if (!surface.context.isContextLost()) surface.context.getExtension('WEBGL_lose_context')?.loseContext(); // Grafikspeicher sofort zurück
  surface.canvas.width = surface.canvas.height = 1;
}

/** Bildbreite: nie mehr, als der Bildschirm zeigt. */
export const renderWidth = (quality) => Math.max(320, Math.round(Math.min(quality.width, 1920 * perf.resolution({ scaled: false }))));
