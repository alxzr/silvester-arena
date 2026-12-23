// Schere für die Pappfiguren: Umriss eines gemalten Bildes aus seiner Deckkraft (Marching Squares), danach vereinfacht.
// So bekommt jede Figur samt Ohren, Hut und Kopfhörern echte Dicke, Schnittkante und Schatten. Reine Rechnung ohne DOM.

const KEY = 1e5;
const top = (x, y) => (y * KEY + x) * 2; // Kante zwischen (x, y) und (x + 1, y)
const left = (x, y) => (y * KEY + x) * 2 + 1; // Kante zwischen (x, y) und (x, y + 1)
// Je Feld (Ecken im Bild: 1 oben links, 2 oben rechts, 4 unten rechts, 8 unten links) die Strecken; das Bild liegt rechts davon
const PATHS = {
  1: ['TL'], 2: ['RT'], 3: ['RL'], 4: ['BR'], 5: ['TL', 'BR'], 6: ['BT'], 7: ['BL'],
  8: ['LB'], 9: ['TB'], 10: ['RT', 'LB'], 11: ['RB'], 12: ['LR'], 13: ['TR'], 14: ['LT'],
};

const area = (poly) => poly.reduce((sum, [x, y], i) => {
  const [u, v] = poly[(i + 1) % poly.length];
  return sum + x * v - u * y;
}, 0) / 2;

/**
 * Größter geschlossener Umriss in Bildpunkten, im Uhrzeigersinn (y nach unten); Löcher und Krümel fallen weg.
 * @param {(x:number, y:number)=>number} alpha Deckkraft 0…255 @param {number} w @param {number} h
 * @returns {number[][]|null} null: nichts zu sehen
 */
export function traceOutline(alpha, w, h) {
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : alpha(x, y));
  const cut = (a, b) => (127.5 - a) / (b - a);
  const next = new Map();
  for (let y = -1; y < h; y++) {
    // Ecken von Feld zu Feld weiterreichen; gleichförmige Felder (fast alle) kosten so nur zwei Blicke ins Bild
    let tl = 0;
    let bl = 0;
    for (let x = -1; x < w; x++) {
      const tr = at(x + 1, y) > 127 ? 1 : 0;
      const br = at(x + 1, y + 1) > 127 ? 1 : 0;
      const kind = tl + tr * 2 + br * 4 + bl * 8;
      tl = tr;
      bl = br;
      if (kind === 0 || kind === 15) continue;
      const edge = { T: top(x + 1, y + 1), B: top(x + 1, y + 2), L: left(x + 1, y + 1), R: left(x + 2, y + 1) }; // um 1 verschoben: nie negativ
      for (const [from, to] of PATHS[kind]) next.set(edge[from], edge[to]);
    }
  }
  const point = (key) => {
    const n = Math.floor(key / 2);
    const [x, y] = [(n % KEY) - 1, Math.floor(n / KEY) - 1];
    return key % 2 ? [x + 0.5, y + 0.5 + cut(at(x, y), at(x, y + 1))] : [x + 0.5 + cut(at(x, y), at(x + 1, y)), y + 0.5];
  };
  let best = null;
  let most = 0;
  while (next.size) {
    const loop = [];
    let key = next.keys().next().value;
    while (next.has(key)) {
      loop.push(point(key));
      const to = next.get(key);
      next.delete(key);
      key = to;
    }
    const size = area(loop); // Löcher laufen andersherum und sind negativ
    if (size > most) [best, most] = [loop, size];
  }
  return best;
}

/** Punkte weglassen, die höchstens eps neben der geraden Verbindung liegen (Douglas-Peucker, geschlossen). */
export function simplify(poly, eps) {
  const keep = new Set([0]);
  let far = 0;
  poly.forEach(([x, y], i) => { if (Math.hypot(x - poly[0][0], y - poly[0][1]) > Math.hypot(poly[far][0] - poly[0][0], poly[far][1] - poly[0][1])) far = i; });
  keep.add(far);
  const n = poly.length;
  const todo = [[0, far], [far, n]];
  while (todo.length) {
    const [a, b] = todo.pop();
    const [ax, ay] = poly[a];
    const [bx, by] = poly[b % n];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let [worst, off] = [-1, eps];
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((poly[i][0] - ax) * (by - ay) - (poly[i][1] - ay) * (bx - ax)) / len;
      if (d > off) [worst, off] = [i, d];
    }
    if (worst < 0) continue;
    keep.add(worst);
    todo.push([a, worst], [worst, b]);
  }
  return [...keep].sort((a, b) => a - b).map((i) => poly[i]);
}
