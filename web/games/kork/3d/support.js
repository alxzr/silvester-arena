// Kann und soll dieses Gerät Korkenknall in 3D zeigen? Bewusst ohne three.js: Wer nur 2D kann, lädt es gar nicht erst.
// (Gleiches Muster wie beim Minigolf, siehe games/golf/3d/support.js.)
//
// Grafikstufen, von leicht nach schön (Messung auf einem Philips-TV mit Mali-G57 in docs/tv-performance.md):
//   width     Bildbreite          shadow   Größe der Schattenkarte (0: keine Schatten)
//   rim       heller Saum an Zielen und Flaschen, dazu Lichtschein um Lampen und Kerzen
//   gloss     Glanz und Spiegelung auf Ballons, Flaschen, Gläsern; Lichtblitz bei Böller und Feuerwerk
//   bits      Papierschnipsel zugleich in der Luft
export const QUALITY = {
  leicht: { name: 'leicht', width: 960, shadow: 0, rim: false, gloss: false, bits: 60 },
  mittel: { name: 'mittel', width: 1280, shadow: 1024, rim: true, gloss: false, bits: 110 },
  fasthoch: { name: 'fasthoch', width: 1280, shadow: 1024, rim: true, gloss: true, bits: 160 },
};

/** Reihenfolge der Rückstufung. DER Schalter für den Standard im Spiel ist der erste Eintrag. */
export const LADDER = ['fasthoch', 'mittel', 'leicht'];

/**
 * So meldet sich das Spiel bei der Automatik (perf.wantExtras, web/tv/perf.js): Erst wenn die Bildrate rund 13 s lang unter
 * 80 % bleibt (60 Hz: 48 FPS), geht es eine Stufe hinunter. Kurze Einbrüche und Werte um 55 FPS ändern nichts.
 */
export const EXTRAS = { name: 'kork', steps: LADDER.length - 1, ratio: 0.8, ms: 10000 };

/** Grafikstufe zur aktuellen Lage der Automatik – oder null: Sparmodus und jede Sparstufe bleiben bei 2D. */
export function qualityFor(perf, eco = !!globalThis.document?.body?.classList?.contains('eco')) {
  if (eco || perf.eco || perf.level > 0) return null;
  return QUALITY[LADDER[Math.min(LADDER.length - 1, perf.stepsDown?.(EXTRAS.name) ?? 0)]];
}

/** Breite des 3D-Bildes: nie mehr als die Stufe erlaubt und nie mehr, als der Bildschirm zeigt. */
export const renderWidth = (quality, perf, stageWidth) => Math.max(320, Math.round(Math.min(quality.width, stageWidth * (perf.resolution?.({ scaled: false }) ?? 1))));

/** ?kork=2d schaltet auf die flache Darstellung, ?kork=3d erzwingt 3D auch mit Software-Grafik (Tests, Fehlersuche). */
export function wish(search = globalThis.location?.search ?? '') {
  const v = new URLSearchParams(search).get('kork');
  return v === '2d' || v === '3d' ? v : null;
}

let losses = 0;
/** Kontext verloren oder Fehler: nach dem zweiten Mal bleibt es bis zum Neustart der Seite bei 2D. */
export function noteLoss() {
  losses++;
}
export const allowed = (perf) => wish() !== '2d' && losses < 2 && !!qualityFor(perf);

/**
 * WebGL-2-Fläche öffnen. null, wenn es kein WebGL gibt oder nur eine Software-Notlösung (die wäre langsamer als 2D).
 * @returns {{canvas:HTMLCanvasElement, context:WebGL2RenderingContext}|null}
 */
export function openSurface() {
  if (!globalThis.WebGL2RenderingContext) return null;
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

export function closeSurface({ canvas, context }) {
  if (!context.isContextLost()) context.getExtension('WEBGL_lose_context')?.loseContext(); // Grafikspeicher sofort zurück
  canvas.remove?.();
  canvas.width = canvas.height = 1;
}
