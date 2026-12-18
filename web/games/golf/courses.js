// Die 12 Bahnen des Neujahrs-Minigolfs (Spielfeld 1600 × 900).

const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const box = (x, y, w, h) => ({ points: rect(x, y, w, h), closed: true });
const circlePoly = (cx, cy, r, n = 28) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r)];
  });

export const COURSES = [
  {
    name: 'Aufwärmrunde',
    par: 2,
    walls: [box(200, 320, 1200, 260)],
    tee: [320, 450],
    hole: [1280, 450],
    decor: [{ type: 'tree', x: 150, y: 250 }, { type: 'tree', x: 1460, y: 650 }],
  },
  {
    name: 'Sektflaschen-Slalom',
    par: 3,
    walls: [box(150, 240, 1300, 420)],
    bumpers: [
      { x: 520, y: 360, r: 34, look: 'bottle' },
      { x: 800, y: 540, r: 34, look: 'bottle' },
      { x: 1080, y: 360, r: 34, look: 'bottle' },
    ],
    tee: [260, 450],
    hole: [1340, 450],
  },
  {
    name: 'Um die Ecke',
    par: 3,
    walls: [{ points: [[150, 150], [1450, 150], [1450, 760], [1130, 760], [1130, 420], [150, 420]], closed: true }],
    zones: [{ type: 'snow', poly: rect(1250, 150, 200, 140) }],
    tee: [270, 285],
    hole: [1290, 660],
  },
  {
    name: 'Zugefrorener See',
    par: 3,
    walls: [box(150, 200, 1300, 500)],
    zones: [
      { type: 'ice', poly: circlePoly(800, 450, 330, 36) },
      { type: 'water', poly: circlePoly(800, 300, 55) },
      { type: 'water', poly: circlePoly(800, 600, 55) },
    ],
    tee: [260, 450],
    hole: [1340, 450],
  },
  {
    name: 'Korken-Propeller',
    par: 3,
    walls: [
      box(200, 250, 1200, 400),
      [[800, 250], [800, 385]],
      [[800, 515], [800, 650]],
    ],
    spinners: [{ x: 800, y: 450, len: 120, speed: 1.4 }],
    tee: [320, 450],
    hole: [1280, 450],
  },
  {
    name: 'Schneeschanze',
    par: 3,
    walls: [box(150, 150, 1300, 600), box(150, 425, 1000, 50)],
    zones: [
      { type: 'boost', poly: rect(1180, 330, 270, 240), dir: [0, 1] },
      { type: 'snow', poly: rect(500, 475, 180, 275) },
    ],
    tee: [280, 290],
    hole: [290, 615],
  },
  {
    name: 'Zick-Zack',
    par: 4,
    walls: [
      box(150, 150, 1300, 600),
      [[560, 150], [560, 560]],
      [[1040, 340], [1040, 750]],
    ],
    zones: [{ type: 'ice', poly: rect(560, 560, 480, 190) }],
    tee: [300, 300],
    hole: [1300, 610],
  },
  {
    name: 'Glücksspirale',
    par: 3,
    walls: [{ points: circlePoly(800, 450, 390, 40), closed: true }],
    bumpers: Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      return { x: Math.round(800 + Math.cos(a) * 135), y: Math.round(450 + Math.sin(a) * 135), r: 30, look: 'star' };
    }),
    zones: [{ type: 'snow', poly: circlePoly(800, 450, 70, 20) }],
    tee: [470, 450],
    hole: [800, 450],
  },
  {
    name: 'Mitternachts-Finale',
    par: 4,
    walls: [
      box(150, 150, 1300, 600),
      [[1150, 150], [1150, 360]],
      [[1150, 360], [1330, 360]],
    ],
    bumpers: [
      { x: 700, y: 330, r: 40, look: 'clock' },
      { x: 950, y: 600, r: 40, look: 'clock' },
    ],
    zones: [
      { type: 'ice', poly: [[420, 750], [760, 150], [960, 150], [620, 750]] },
      { type: 'water', poly: rect(1150, 470, 120, 120) },
      { type: 'boost', poly: rect(1330, 400, 120, 150), dir: [0, -1] },
    ],
    tee: [280, 620],
    hole: [1300, 250],
  },
  {
    name: 'Durch den Kamin',
    par: 2,
    rooms: true, // zwei getrennte Räume, verbunden nur durchs Portal
    walls: [box(150, 250, 560, 400), box(890, 250, 560, 400)],
    portals: [{ a: [600, 450], b: [990, 340] }],
    zones: [{ type: 'snow', poly: rect(1150, 250, 110, 150) }],
    bumpers: [{ x: 1200, y: 470, r: 30, look: 'star' }],
    tee: [280, 450],
    hole: [1340, 570],
    decor: [{ type: 'tree', x: 800, y: 200 }, { type: 'tree', x: 800, y: 720 }],
  },
  {
    name: 'Raketenrampe',
    par: 3,
    walls: [box(150, 200, 1300, 500)],
    zones: [
      { type: 'boost', poly: rect(420, 380, 300, 140), dir: [1, 0] },
      { type: 'water', poly: rect(930, 400, 110, 100) },
      { type: 'ice', poly: rect(1040, 200, 410, 500) },
    ],
    bumpers: [{ x: 985, y: 300, r: 30, look: 'star' }, { x: 985, y: 600, r: 30, look: 'star' }],
    tee: [260, 450],
    hole: [1330, 450],
  },
  {
    name: 'Feuerwerks-Finale',
    par: 3,
    walls: [box(150, 150, 1300, 600), [[1000, 150], [1000, 750]]],
    spinners: [{ x: 600, y: 450, len: 115, speed: -1.2 }],
    portals: [{ a: [880, 260], b: [1110, 640] }],
    zones: [{ type: 'snow', poly: rect(1000, 150, 180, 180) }],
    bumpers: [{ x: 1250, y: 470, r: 34, look: 'clock' }],
    tee: [270, 620],
    hole: [1340, 270],
  },
];

// ---- Bahnauswahl für kurze Partien ----
// Gruppen nach Schwierigkeit (Index in COURSES). Kurze Partien ziehen zufällig – leicht → schwer –,
// damit der Party-Mix nicht jedes Mal dieselben drei Bahnen spielt.
const EASY = [0, 1, 2, 9];
const MID = [3, 4, 5, 7, 10];
const HARD = [6, 8, 11];
const FIXED = {
  9: [0, 1, 2, 3, 4, 9, 6, 10, 11],
  12: [0, 1, 2, 3, 4, 5, 9, 6, 7, 10, 8, 11],
};

/**
 * @param {number} n  3, 6, 9 oder 12
 * @param {() => number} rng
 * @param {(group: number[], need: number) => number[]} [prefer]  liefert bevorzugte (heute ungespielte) Bahnen der Gruppe
 * @returns {number[]} Indizes in COURSES
 */
export function pickHoles(n, rng = Math.random, prefer = (g) => g) {
  if (FIXED[n]) return FIXED[n];
  const take = (group, k) => {
    const pref = prefer(group, k);
    const pool = pref.length >= k ? pref : group;
    const copy = [...pool];
    const out = [];
    while (out.length < k && copy.length) out.push(copy.splice(Math.floor(rng() * copy.length), 1)[0]);
    return out;
  };
  if (n === 3) return [...take(EASY, 1), ...take(MID, 1), ...take(HARD, 1)];
  // 6: Aufwärmrunde, eine leichte, drei mittlere, ein Finale
  return [0, ...take(EASY.filter((i) => i !== 0), 1), ...take(MID, 3), ...take(HARD, 1)];
}
