// Kann und soll dieses Gerät das Bleigießen in 3D zeigen? Bewusst ohne three.js: Wer nur 2D kann, lädt es gar nicht erst.
// (Gleiches Muster wie beim Minigolf, siehe games/golf/3d/support.js.)

/** ?blei=2d schaltet auf die flache Darstellung, ?blei=3d erzwingt 3D auch mit Software-Grafik (Tests, Fehlersuche). */
export function wish(search = globalThis.location?.search ?? '') {
  const v = new URLSearchParams(search).get('blei');
  return v === '2d' || v === '3d' ? v : null;
}

let losses = 0;
/** Kontext verloren oder Fehler: nach dem zweiten Mal bleibt es bis zum Neustart der Seite bei 2D. */
export function noteLoss() {
  losses++;
}

/** Im Sparmodus und auf jeder Sparstufe bleibt es bei 2D – das steht still und kostet nichts. */
export const allowed = (perf) => wish() !== '2d' && losses < 2 && !perf?.eco && !(perf?.level > 0) && !globalThis.document?.body?.classList?.contains('eco');

/** Nur das Endbild zeigen? (Einstellung „Bewegung reduzieren“ des Geräts) */
export const calm = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * WebGL-2-Fläche öffnen. null, wenn es kein WebGL gibt oder nur eine Software-Notlösung (die wäre langsamer als 2D).
 * @returns {{canvas:HTMLCanvasElement, context:WebGL2RenderingContext}|null}
 */
export function openSurface() {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2', {
      alpha: false, antialias: true, depth: true, stencil: false, powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: wish() !== '3d',
    });
    return context ? { canvas, context } : null;
  } catch {
    return null;
  }
}

/** Bildbreite: 1280 hält der Fernseher flüssig, und mehr als der Bildschirm zeigt, wäre verschenkt. */
export const renderWidth = (perf, stageWidth) => Math.max(320, Math.round(Math.min(1280, stageWidth * (perf?.resolution?.({ scaled: false }) ?? 1))));
