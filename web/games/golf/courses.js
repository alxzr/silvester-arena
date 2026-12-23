// Die 24 Bahnen des Minigolfs (Spielfeld 1600 × 900) in sechs Themenwelten – je eine Winter-/Silvester-
// und eine Ganzjahres-Fassung (WORLDS / WORLDS_NEUTRAL, Bahnnamen ggf. über neutral).
// world: Kulisse (siehe WORLDS), level: 1 leicht · 2 mittel · 3 knifflig (für Auswahl und Reihenfolge).
// Die ersten zwölf Bahnen sind die Originale – ihr Verhalten sichert ein Test mit festen Schlägen.
// Jede Welt hat Bahnen aus mehreren Leveln, damit auch kurze Partien die Kulisse wechseln.

export const WORLDS = ['Schneegarten', 'Winterdorf', 'Bergsee', 'Stadt bei Nacht', 'Sektkeller', 'Feuerwerksfabrik'];
/** Ganzjahres-Fassung der Welten (gleiche Bahnen, andere Kulisse – ohne Schnee, Sekt und Feuerwerk). */
export const WORLDS_NEUTRAL = ['Garten bei Nacht', 'Dorfplatz', 'Bergsee', 'Stadt bei Nacht', 'Weinkeller', 'Werkstatt'];

/** Name der Themenwelt – in der Silvesterzeit die Winter-/Silvesterfassung. */
export function worldName(c, season) {
  return (season ? WORLDS : WORLDS_NEUTRAL)[c?.world] ?? '';
}

/** Bahnname – außerhalb der Silvesterzeit der neutrale Name (course.neutral), sonst der Originalname. */
export function courseName(c, season) {
  return (!season && c?.neutral) || c?.name || '';
}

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
    world: 0,
    level: 1,
    par: 2,
    walls: [box(200, 320, 1200, 260)],
    tee: [320, 450],
    hole: [1280, 450],
    decor: [{ type: 'tree', x: 150, y: 250 }, { type: 'tree', x: 1460, y: 650 }],
  },
  {
    name: 'Sektflaschen-Slalom',
    neutral: 'Flaschen-Slalom',
    world: 3,
    level: 1,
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
    world: 2,
    level: 1,
    par: 3,
    walls: [{ points: [[150, 150], [1450, 150], [1450, 760], [1130, 760], [1130, 420], [150, 420]], closed: true }],
    zones: [{ type: 'snow', poly: rect(1250, 150, 200, 140) }],
    tee: [270, 285],
    hole: [1290, 660],
  },
  {
    name: 'Zugefrorener See',
    neutral: 'Spiegelglatter Teich',
    world: 2,
    level: 2,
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
    world: 1,
    level: 2,
    par: 3,
    walls: [
      box(200, 250, 1200, 400),
      // Tor 150 statt früher 130: gleicht die Dicke von Zwischenwand und Propeller-Balken aus
      [[800, 250], [800, 375]],
      [[800, 525], [800, 650]],
    ],
    spinners: [{ x: 800, y: 450, len: 120, speed: 1.4 }],
    tee: [320, 450],
    hole: [1280, 450],
  },
  {
    name: 'Schneeschanze',
    neutral: 'Sandschanze',
    world: 0,
    level: 2,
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
    world: 0,
    level: 3,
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
    world: 2,
    level: 2,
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
    neutral: 'Finale bei Nacht', // Name außerhalb der Silvesterzeit
    world: 3,
    level: 3,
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
    neutral: 'Durch die Röhre',
    world: 1,
    level: 1,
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
    neutral: 'Startrampe',
    world: 3,
    level: 2,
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
    neutral: 'Dorffest-Finale',
    world: 1,
    level: 3,
    par: 3,
    walls: [box(150, 150, 1300, 600), [[1000, 150], [1000, 750]]],
    spinners: [{ x: 600, y: 450, len: 115, speed: -1.2 }],
    portals: [{ a: [880, 260], b: [1110, 640] }],
    zones: [{ type: 'snow', poly: rect(1000, 150, 180, 180) }],
    bumpers: [{ x: 1250, y: 470, r: 34, look: 'clock' }],
    tee: [270, 620],
    hole: [1340, 270],
  },
  // ---------- Neue Bahnen 13–24 ----------
  {
    name: 'Rodelbahn',
    neutral: 'Talfahrt',
    world: 0,
    level: 1,
    par: 2,
    // Gefälle: schräg bergab zum Loch, eine Schneewehe fängt zu schnelle Bälle
    walls: [{ points: [[150, 180], [720, 180], [1450, 500], [1450, 760], [880, 760], [150, 440]], closed: true }],
    zones: [
      { type: 'boost', look: 'slope', accel: 320, dir: [0.8, 0.6], poly: [[600, 150], [900, 150], [1100, 800], [800, 800]] },
      { type: 'snow', poly: rect(1380, 470, 90, 310) },
    ],
    tee: [270, 310],
    hole: [1280, 640],
  },
  {
    name: 'Glockenturm',
    world: 1,
    level: 2,
    par: 3,
    // Die Neujahrsglocke pendelt durch das Tor – im richtigen Moment durch
    walls: [
      box(150, 250, 1300, 400),
      [[800, 250], [800, 380]],
      [[800, 520], [800, 650]],
      [[1110, 650], [1110, 470]],
    ],
    movers: [{ kind: 'pendulum', x: 800, y: 250, len: 200, amp: 0.62, speed: 1.6, r: 34, look: 'bell' }],
    bumpers: [{ x: 1110, y: 400, r: 30, look: 'star' }],
    tee: [300, 450],
    hole: [1300, 570],
  },
  {
    name: 'Hängebrücke',
    world: 2,
    level: 3,
    par: 4,
    // zwei schmale Stege über die Schlucht – auf dem unteren bläst der Bergwind in Böen
    walls: [box(150, 150, 1300, 600)],
    zones: [
      { type: 'water', poly: rect(560, 150, 480, 135) },
      { type: 'water', poly: rect(560, 345, 480, 250) },
      { type: 'water', poly: rect(560, 675, 480, 75) },
      { type: 'wind', dir: [0, -1], accel: 300, gust: 1.5, poly: rect(560, 595, 480, 80) },
    ],
    decks: [rect(548, 285, 504, 60), rect(548, 595, 504, 80)], // nur Optik: Holzplanken
    tee: [300, 450],
    hole: [1320, 450],
  },
  {
    name: 'Straßenbahn',
    world: 3,
    level: 1,
    par: 2,
    // die Tram kreuzt die Bahn – einfach den richtigen Moment abpassen
    walls: [box(150, 250, 1300, 400)],
    movers: [{ kind: 'slider', a: [800, 300], b: [800, 600], len: 200, angle: 0, w: 40, speed: 1.2, look: 'tram' }],
    tee: [290, 450],
    hole: [1310, 450],
  },
  {
    name: 'Fasslager',
    world: 4,
    level: 1,
    par: 3,
    // Gummi-Fässer federn den Ball kräftig zurück
    walls: [box(150, 220, 1300, 460)],
    bumpers: [
      { x: 560, y: 330, r: 38, kick: true, look: 'barrel' },
      { x: 560, y: 570, r: 38, kick: true, look: 'barrel' },
      { x: 860, y: 450, r: 38, kick: true, look: 'barrel' },
      { x: 1140, y: 330, r: 38, kick: true, look: 'barrel' },
      { x: 1140, y: 570, r: 38, kick: true, look: 'barrel' },
    ],
    tee: [280, 450],
    hole: [1330, 450],
  },
  {
    name: 'Rüttelpult',
    neutral: 'Flaschenband',
    world: 4,
    level: 2,
    par: 3,
    // Flaschenbänder: unten hilft das Band, oben gibt es eine Spur mit und eine gegen dich
    walls: [box(150, 150, 1300, 600), box(400, 350, 800, 200), [[150, 450], [400, 450]]],
    zones: [
      { type: 'belt', dir: [1, 0], speed: 420, poly: rect(400, 570, 800, 160) },
      { type: 'belt', dir: [1, 0], speed: 380, poly: rect(400, 160, 800, 90) },
      { type: 'belt', dir: [-1, 0], speed: 380, poly: rect(400, 250, 800, 90) },
    ],
    tee: [280, 640],
    hole: [270, 260],
  },
  {
    name: 'Fassrollbahn',
    world: 4,
    level: 3,
    par: 5,
    // drei Gänge im Zickzack: rollende Fässer queren den mittleren, im letzten läuft ein Band dagegen
    walls: [box(150, 150, 1300, 600), [[150, 350], [1200, 350]], [[400, 550], [1450, 550]]],
    movers: [
      { kind: 'slider', a: [950, 400], b: [950, 500], len: 40, angle: 0, w: 44, speed: 1.5, look: 'barrel' },
      { kind: 'slider', a: [650, 400], b: [650, 500], len: 40, angle: 0, w: 44, speed: 1.5, phase: Math.PI, look: 'barrel' },
    ],
    zones: [{ type: 'belt', dir: [-1, 0], speed: 300, poly: rect(560, 560, 700, 85) }],
    tee: [280, 250],
    hole: [1330, 660],
  },
  {
    name: 'Degorgier-Labyrinth',
    neutral: 'Gewölbe-Labyrinth',
    world: 4,
    level: 3,
    par: 3,
    rooms: true,
    // drei Gewölbe, verbunden durch Kamine; Korken-Bumper bewachen Durchgang und Loch
    walls: [box(150, 170, 520, 300), box(930, 170, 520, 300), box(150, 560, 1300, 200)],
    portals: [
      { a: [580, 320], b: [250, 660] },
      { a: [1350, 660], b: [1030, 320] },
    ],
    bumpers: [
      { x: 700, y: 610, r: 30, kick: true, look: 'cork' },
      { x: 1000, y: 700, r: 30, kick: true, look: 'cork' },
      { x: 1250, y: 610, r: 30, kick: true, look: 'cork' },
      { x: 1250, y: 320, r: 34, kick: true, look: 'cork' },
    ],
    tee: [280, 320],
    hole: [1350, 250],
  },
  {
    name: 'Ventilatorhalle',
    world: 5,
    level: 1,
    par: 2,
    // stetiger Wind von oben – etwas gegenhalten
    walls: [box(150, 220, 1300, 460)],
    zones: [{ type: 'wind', dir: [0, 1], accel: 200, poly: rect(500, 220, 600, 460) }],
    tee: [280, 450],
    hole: [1320, 450],
  },
  {
    name: 'Fließband',
    world: 5,
    level: 2,
    par: 3,
    // das Band in der Mitte fährt nach oben – als Aufzug nutzen oder quer drüber
    walls: [box(150, 150, 1300, 600), [[1100, 750], [1100, 420]], [[1100, 420], [1250, 420]]],
    zones: [{ type: 'belt', dir: [0, -1], speed: 480, poly: rect(700, 260, 200, 490) }],
    bumpers: [{ x: 450, y: 300, r: 32, kick: true, look: 'cracker' }],
    tee: [290, 640],
    hole: [1290, 620],
  },
  {
    name: 'Raketenprüfstand',
    neutral: 'Pendelprüfstand',
    world: 5,
    level: 3,
    par: 4,
    // eine Rakete schwingt am Prüfstand, dahinter bläst der Abgasstrahl Richtung Kühlbecken
    walls: [box(150, 150, 1300, 600), [[1320, 750], [1320, 480]]],
    movers: [{ kind: 'pendulum', x: 720, y: 150, len: 300, amp: 0.7, speed: 1.3, r: 38, look: 'rocket' }],
    zones: [
      { type: 'water', poly: rect(980, 150, 340, 110) },
      { type: 'wind', dir: [0, -1], accel: 320, gust: 1.3, poly: rect(980, 260, 340, 490) },
    ],
    tee: [280, 600],
    hole: [1372, 660],
  },
  {
    name: 'Großes Finale',
    world: 5,
    level: 3,
    par: 4,
    // Schieber am Durchgang, Böller, Band und Kamin – alles auf einmal
    walls: [box(150, 150, 1300, 600), [[800, 150], [800, 560]]],
    movers: [{ kind: 'slider', a: [700, 655], b: [900, 655], len: 110, angle: 0, w: 36, speed: 1.3, look: 'crate' }],
    zones: [{ type: 'belt', dir: [0, -1], speed: 360, poly: rect(1270, 330, 180, 420) }],
    bumpers: [
      { x: 500, y: 450, r: 32, kick: true, look: 'cracker' },
      { x: 1040, y: 420, r: 32, kick: true, look: 'cracker' },
    ],
    portals: [{ a: [1000, 650], b: [1150, 230] }],
    tee: [290, 270],
    hole: [1340, 250],
  },
];

// ---- Bahnauswahl ----
// Eine Partie zieht n Bahnen: Schwierigkeit ansteigend (Level 1 → 3), Themenwelten möglichst
// abwechselnd (nie zweimal dieselbe Welt hintereinander, wenn es sich vermeiden lässt), und über
// mehrere Partien eines Abends bevorzugt Ungespieltes (prefer → used-store).

export const HOLE_COUNTS = [3, 6, 9, 12, 18];
export const DIFFICULTIES = ['mixed', 'easy', 'hard'];

/** Anteil je Level für n Bahnen. */
function quotas(n, difficulty) {
  if (difficulty === 'easy') {
    const a = Math.ceil(n * 0.6);
    return [a, n - a, 0];
  }
  if (difficulty === 'hard') {
    const c = Math.ceil(n * 0.6);
    return [0, n - c, c];
  }
  const a = Math.round(n / 3);
  const c = Math.round(n / 3);
  return [a, n - a - c, c];
}

/**
 * @param {number} n  Anzahl Bahnen (höchstens COURSES.length)
 * @param {() => number} rng
 * @param {(group: number[], need: number) => number[]} [prefer]  liefert bevorzugte (heute ungespielte) Bahnen der Gruppe
 * @param {'mixed'|'easy'|'hard'} [difficulty]
 * @returns {number[]} Indizes in COURSES
 */
export function pickHoles(n, rng = Math.random, prefer = (g) => g, difficulty = 'mixed') {
  n = Math.max(1, Math.min(COURSES.length, Math.round(n) || 6));
  const byLevel = [1, 2, 3].map((lv) => COURSES.map((c, i) => (c.level === lv ? i : -1)).filter((i) => i >= 0));
  const want = quotas(n, DIFFICULTIES.includes(difficulty) ? difficulty : 'mixed');
  // Reicht ein Level nicht, rutscht der Rest ins Nachbar-Level (leicht → mittel → schwer, schwer → mittel → leicht)
  for (const [from, to] of [[0, 1], [2, 1], [1, difficulty === 'easy' ? 0 : 2], [1, difficulty === 'easy' ? 2 : 0], [0, 2], [2, 0]]) {
    const over = want[from] - byLevel[from].length;
    if (over > 0) { want[from] -= over; want[to] += over; }
  }
  // mehrere Versuche, der abwechslungsreichste gewinnt (seltene Welten, keine Welt doppelt hintereinander)
  const cap = Math.ceil(n / WORLDS.length);
  let best = null;
  for (let attempt = 0; attempt < 40; attempt++) {
    const picked = draw(want, byLevel, prefer, rng);
    const counts = new Map();
    for (const i of picked) counts.set(COURSES[i].world, (counts.get(COURSES[i].world) ?? 0) + 1);
    const repeats = picked.filter((i, k) => k > 0 && COURSES[i].world === COURSES[picked[k - 1]].world).length;
    const score = Math.max(0, Math.max(...counts.values()) - cap) * 100 + repeats;
    if (!best || score < best.score) best = { picked, score };
    if (score === 0) break;
  }
  return best.picked;
}

function draw(want, byLevel, prefer, rng) {
  const picked = [];
  const worldCount = new Map();
  for (const [lv, need] of want.entries()) {
    if (!need) continue;
    const group = byLevel[lv];
    const fresh = prefer(group, need);
    const pool = [...(fresh.length >= need ? fresh : group)];
    const mine = [];
    while (mine.length < need && pool.length) {
      // seltenste Welt zuerst, unter Gleichen zufällig
      const min = Math.min(...pool.map((i) => worldCount.get(COURSES[i].world) ?? 0));
      const best = pool.filter((i) => (worldCount.get(COURSES[i].world) ?? 0) === min);
      const pick = best[Math.floor(rng() * best.length)];
      pool.splice(pool.indexOf(pick), 1);
      mine.push(pick);
      worldCount.set(COURSES[pick].world, min + 1);
    }
    // innerhalb des Levels so ordnen, dass keine Welt doppelt hintereinander kommt
    picked.push(...arrange(mine, picked[picked.length - 1], rng));
  }
  return picked;
}

/** Reihenfolge innerhalb eines Levels: gierig die nächste Bahn aus einer anderen Welt als die vorige. */
function arrange(list, prev, rng) {
  const rest = [...list];
  const out = [];
  let last = prev === undefined ? null : COURSES[prev].world;
  while (rest.length) {
    // wer noch am häufigsten übrig ist, kommt eher dran (sonst bleiben am Ende Doppel übrig)
    const left = (w) => rest.filter((i) => COURSES[i].world === w).length;
    const ok = rest.filter((i) => COURSES[i].world !== last);
    const cand = ok.length ? ok : rest;
    const most = Math.max(...cand.map((i) => left(COURSES[i].world)));
    const top = cand.filter((i) => left(COURSES[i].world) === most);
    const pick = top[Math.floor(rng() * top.length)];
    rest.splice(rest.indexOf(pick), 1);
    out.push(pick);
    last = COURSES[pick].world;
  }
  return out;
}
