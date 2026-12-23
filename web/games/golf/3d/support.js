// Kann und soll dieses Gerät Minigolf in 3D zeigen? Bewusst ohne three.js: Wer nur 2D kann, lädt es gar nicht erst.
//
// Grafikstufen, von leicht nach schön (gemessen auf einem Philips-TV mit Mali-G57: Bis „fasthoch“ hält er 60 Bilder pro
// Sekunde, „hoch“ schafft rund 40; siehe docs/tv-performance.md).
//   width, aa, shadow, live   Bildbreite, Kantenglättung, Größe der Schattenkarte, Schatten jedes Bild neu
//   lights, flakes            Laternen, die wirklich leuchten, und Schneeflocken
//   gloss                     Glanz und Spiegelung auf Ball, Eis, Wasser, Metall, Lack und Flaschen
//   relief                    vom Shader gezeichnetes Relief: 0 keins (dann in die Farbe gemalt), 1 nur Glänzendes, 2 auch Gelände und Wehen
//   physical                  volle Materialrechnung mit Rauheit und Umgebungslicht auf allen Flächen
export const QUALITY = {
  leicht: { name: 'leicht', width: 960, aa: false, shadow: 1024, live: false, lights: 0, flakes: 0, gloss: false, relief: 0, physical: false },
  mittel: { name: 'mittel', width: 1280, aa: true, shadow: 1024, live: true, lights: 1, flakes: 200, gloss: false, relief: 0, physical: false },
  glanz: { name: 'glanz', width: 1280, aa: true, shadow: 1024, live: true, lights: 1, flakes: 200, gloss: true, relief: 1, physical: false },
  fasthoch: { name: 'fasthoch', width: 1280, aa: true, shadow: 1024, live: true, lights: 2, flakes: 250, gloss: true, relief: 2, physical: false },
  hoch: { name: 'hoch', width: 1280, aa: true, shadow: 1024, live: true, lights: 2, flakes: 250, gloss: true, relief: 2, physical: true },
};

/** DER Schalter für den Standard im Spiel: mittel, glanz, fasthoch oder hoch. Schafft der Fernseher ihn nicht,
 *  geht es über „mittel“ nach „leicht“ (siehe perf.extras in web/tv/perf.js). */
export const STANDARD = 'fasthoch';

/** Grafikstufe zur aktuellen Lage der Automatik (perf: PerfGovernor); eco: Sparmodus der Spielleitung. */
export function qualityFor(perf, eco = false, standard = STANDARD) {
  if (perf.eco || perf.level > 0 || eco) return QUALITY.leicht;
  return perf.extras === false ? QUALITY.mittel : QUALITY[standard];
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
  if (!globalThis.WebGL2RenderingContext) return null;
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
