// Haubenalarm – Bastelparty-Regel „keine Verläufe, kein Leuchten“ für die Canvas-Szenen.
// flat(…Farbstopps) ersetzt g.createLinearGradient/createRadialGradient: Aus den Farbstopps wird EINE flache
// Farbe (Mittelwert der deckenden Stopps) – als echter String, damit fillStyle/strokeStyle ihn auch in alten
// Android-TV-WebViews ohne implizite Umwandlung annehmen. Halb durchsichtige Schleier (Lampenlicht, Mondhof)
// ergeben gar nichts – flache Papierflächen statt Licht.

const TRANSPARENT = 'rgba(0, 0, 0, 0)';

function parse(c) {
  const s = String(c).trim();
  let m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) return { rgb: [...m[1]].map((x) => parseInt(x + x, 16)), a: 1 };
  m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) return { rgb: [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)), a: 1 };
  m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (m) {
    const p = m[1].split(',').map((x) => Number(x.trim()));
    return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 };
  }
  return null;
}

const hex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** Flache Farbe aus Farbstopps: deckende Stopps gemittelt; nur Schleier → durchsichtig. */
export function flatColor(stops) {
  const solid = stops.map(parse).filter((c) => c && c.a >= 0.99);
  if (!solid.length) return TRANSPARENT;
  const sum = [0, 0, 0];
  for (const c of solid) c.rgb.forEach((v, i) => { sum[i] += v; });
  return hex(sum.map((v) => v / solid.length));
}

// Ergebnisse merken: flat() läuft auch beim Zeichnen der Vögel in jedem Bild
const memo = new Map();

/** Flache Farbe (String) für die Farbstopps eines früheren Verlaufs: g.fillStyle = flat('#2c2348', '#1b1632'). */
export function flat(...stops) {
  const key = stops.join('|');
  let c = memo.get(key);
  if (c === undefined) {
    c = flatColor(stops);
    if (memo.size > 200) memo.clear();
    memo.set(key, c);
  }
  return c;
}
