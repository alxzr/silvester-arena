// Kann und soll dieses Gerät Minigolf in 3D zeigen? Bewusst ohne three.js: Wer nur 2D kann, lädt es gar nicht erst.
//
// Grafikstufen (gemessen auf einem Philips-TV mit Mali-G57): „mittel“ hält 60 Bilder pro Sekunde, „leicht“ ist die
// Rückfallstufe für den Sparmodus und die Absenkung durch web/tv/perf.js.
export const QUALITY = {
  mittel: { name: 'mittel', width: 1280, aa: true, shadow: 1024, live: true, lights: 1, flakes: 200 },
  leicht: { name: 'leicht', width: 960, aa: false, shadow: 1024, live: false, lights: 0, flakes: 0 },
};

/** Grafikstufe zur aktuellen Lage der Automatik (perf: PerfGovernor); eco: Sparmodus der Spielleitung. */
export function qualityFor(perf, eco = false) {
  return perf.eco || perf.level > 0 || eco ? QUALITY.leicht : QUALITY.mittel;
}

/** Breite des 3D-Bildes: nie mehr als die Stufe erlaubt und nie mehr, als der Bildschirm zeigt. */
export function renderWidth(quality, perf, stageWidth) {
  const shown = stageWidth * perf.resolution({ scaled: false });
  return Math.max(320, Math.round(Math.min(quality.width * Math.max(0.6, perf.scale), shown)));
}

/** ?golf=2d schaltet auf die flache Darstellung, ?golf=3d erzwingt 3D auch mit Software-Grafik (Tests, Fehlersuche). */
export function wish(search = globalThis.location?.search ?? '') {
  const v = new URLSearchParams(search).get('golf');
  return v === '2d' || v === '3d' ? v : null;
}

let losses = 0;
/** Kontext verloren: nach dem zweiten Mal bleibt es bis zum Neustart der Seite bei 2D. */
export function noteLoss() {
  losses++;
}
export const allowed = () => wish() !== '2d' && losses < 2;

/**
 * WebGL-2-Fläche öffnen. null, wenn es kein WebGL gibt oder nur eine Software-Notlösung (die wäre langsamer als 2D).
 * @returns {{canvas:HTMLCanvasElement, context:WebGL2RenderingContext}|null}
 */
export function openSurface({ aa }) {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2', {
      alpha: false, antialias: aa, depth: true, stencil: false, powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: wish() !== '3d',
    });
    return context ? { canvas, context } : null;
  } catch {
    return null;
  }
}
