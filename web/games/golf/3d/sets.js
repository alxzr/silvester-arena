// Die Baupläne der Kulissen: Was steht auf welcher Bahn wo? Je Welt eine Anordnung mit gemeinsamem Gerüst (Straße, Zaun,
// Ufer, Wand) und je Bahn eigenen Blickfängen. Alles in Feldkoordinaten; L, T, R, B = linker, oberer, rechter, unterer
// Rand der Bahn, w = Saisonfassung. Platzierungen, die der Bahn zu nahe kämen oder sie verdeckten, lehnt stage.js ab.
// Neue Bahn: ohne Eintrag in NUMBER bekommt sie Anordnung 0 ihrer Welt.

/** Bahnname → Nummer der Anordnung innerhalb ihrer Welt. */
export const NUMBER = {
  Aufwärmrunde: 0, Schneeschanze: 1, 'Zick-Zack': 2, Rodelbahn: 3,
  'Korken-Propeller': 0, 'Durch den Kamin': 1, 'Feuerwerks-Finale': 2, Glockenturm: 3,
  'Um die Ecke': 0, 'Zugefrorener See': 1, Glücksspirale: 2, Hängebrücke: 3,
  'Sektflaschen-Slalom': 0, 'Mitternachts-Finale': 1, Raketenrampe: 2, Straßenbahn: 3,
  Fasslager: 0, Rüttelpult: 1, Fassrollbahn: 2, 'Degorgier-Labyrinth': 3,
  Ventilatorhalle: 0, Fließband: 1, Raketenprüfstand: 2, 'Großes Finale': 3,
};

const lamps = (st, spots, kind = 'lamp') => spots.forEach(([x, y]) => st.piece(kind, x, y, { on: true }));
/** Pfosten mit Lichterketten dazwischen. */
function lightline(st, spots, up = 124, o = {}) {
  spots.forEach(([x, y]) => st.piece('post', x, y, { on: true }));
  for (let i = 0; i + 1 < spots.length; i++) st.garland(spots[i], spots[i + 1], up, o);
}

// ---------- Schneegarten / Garten bei Nacht ----------
function garden(st, n, w) {
  const { L, T, R, B, cx, cy } = st;
  const back = cy - 960;
  const F = T - 285; // Gartenzaun
  const flip = n % 2 ? -1 : 1;
  const m = (x) => cx + (x - cx) * flip;
  const gate = m([L + 330, L + 250, L + 250, L + 470][n]);
  const side = m(L - 105);
  const path = w ? { color: '#8794b8', edge: '#c9d5ee', rim: 11, grain: 0.12 } : { color: '#8b7f6c', edge: '#6a6670', rim: 6, grain: 0.16 };
  // Weg: durchs Tor, links oder rechts um die Bahn und vorn vorbei
  if (n === 3) st.way([[gate, back], [gate, F], [m(L + 640), T - 110], [m(R + 40), T + 90], [m(R + 230), T + 60], [m(R + 700), T + 20]], 58, path);
  else st.way([[gate, back], [gate, F], [gate - flip * 60, T - 150], [side + flip * 40, T - 62], [side, T + 70], [side, B - 60], [side + flip * 60, B + 70], [m(L + 330), B + 90], [m(cx), B + 82], [m(R - 180), B + 92], [m(R + 300), B + 70], [m(R + 800), B + 90]], 58, path);

  if (n === 0) {
    st.piece('pavilion', 640, T - 165);
    st.piece(w ? 'snowfort' : 'pond', 1130, T - 185);
    st.piece(w ? 'snowman' : 'parkbench', 900, T - 90);
    if (w) st.piece('snowman', 965, T - 120, { size: 0.72, v: 1 });
    for (const x of [360, 560, 1010, 1190]) st.piece('bed', x, B + 215, { v: x % 3 });
    st.piece('parkbench', 780, B + 190);
  } else if (n === 1) {
    st.piece('greenhouse', 560, T - 152);
    st.piece(w ? 'igloo' : 'veggies', 850, T - 135);
    st.piece('barrow', 1010, T - 105, { turn: 0.5 });
    st.piece('birdhouse', 330, T - 95);
    for (const x of [330, 1270]) st.piece('bed', x, B + 176, { v: x % 3, size: 0.85 });
    if (w) st.piece('sled', 1040, B + 178, { turn: 0.5 });
  } else if (n === 2) {
    st.piece('pond', 1120, T - 175);
    st.piece('swing', 620, T - 170);
    st.piece('hives', 890, T - 210, { size: 0.9 });
    st.piece('parkbench', 1330, T - 115, { turn: -0.4 });
    st.piece('bed', 330, B + 172, { size: 0.85 });
    st.piece(w ? 'snowman' : 'barrow', 1290, B + 172, { turn: -0.3 });
  } else {
    st.piece('shed', 1010, T - 20, { v: 1 });
    st.piece('woodpile', 1160, T + 20);
    st.piece(w ? 'snowfort' : 'veggies', w ? 270 : 310, w ? B - 20 : B - 85);
    st.piece(w ? 'sled' : 'barrow', 520, B - 30, { turn: -0.5 });
    st.piece(w ? 'snowman' : 'hives', 690, w ? B + 118 : B + 75, { size: 0.9 });
    st.piece('birdhouse', 180, B - 130);
    st.piece('bed', 1250, B + 130);
  }
  lamps(st, n === 3 ? [[430, T - 75], [1240, T + 95], [860, B + 150], [1330, B + 128]] : [[m(L + 250), T - 70], [m(R - 160), T - 66], [m(L - 40), B + 160], [m(R - 90), B + 172]]);

  st.row('fence', [[L - 760, F], [gate - 62, F]]);
  st.row('fence', [[gate + 62, F], [R + 760, F]]);
  st.scatter('fir', w ? 30 : 13, [L - 700, back, R + 700, F - 45], { gap: 0.72 });
  if (!w) st.scatter('tree', 14, [L - 700, back + 60, R + 700, F - 45], { gap: 0.8 });
  for (const x of [L - 330, R + 330]) st.scatter(w ? 'fir' : 'tree', 3, [x - 160, F + 60, x + 160, B + 60], { gap: 0.95 });
  st.scatter('bush', 9, [L - 420, F + 40, R + 420, B + 330], { gap: 1 });
  if (!w) st.scatter('flowers', 9, [L - 420, F + 40, R + 420, B + 330]);
  st.scatter('rock', 4, [L - 400, F + 40, R + 400, B + 330], { size: [0.4, 0.75] });
  if (!w) st.flies(14, [L - 200, F, R + 200, B + 260]);
}

// ---------- Winterdorf / Dorfplatz ----------
function village(st, n, w) {
  const { L, T, R, B, cx, cy } = st;
  const back = cy - 960;
  const H = T - 172; // Häuserzeile
  const road = w ? { color: '#6f779a', edge: '#aab6d6', rim: 12, grain: 0.1 } : { color: '#75696a', edge: '#5b5260', rim: 8, grain: 0.1 };
  const alley = [470, 1010, 560, 1010][n]; // Gasse zwischen den Häusern
  const end = alley < cx ? [L - 110, L - 700] : [R + 110, R + 700];
  st.way([[alley, back], [alley, H - 40], [alley + (end[0] - alley) * 0.45, T - 66], [end[0], T + 60], [end[0], B - 40], [(end[0] + cx) / 2, B + 86], [cx, B + 92], [2 * cx - end[0], B + 90], [2 * cx - end[1], B + 60]], 84, road);

  // Blickfang in der Häuserzeile
  const centre = [820, 640, 960, 700][n];
  if (n === 1 || n === 3) st.piece('church', centre, T - 185, { size: n === 3 ? 1 : 0.94 });
  else if (n === 2) {
    st.piece('carousel', centre, T - 158, { size: 0.95 });
    st.moving('carouselRide', 1, (t, set) => set(0, centre, T - 158, t * 0.35));
  }
  else st.piece('festtree', centre, T - 112);
  let v = n;
  for (let x = L - 520; x < R + 560; x += 218) {
    if (Math.abs(x - alley) < 150) continue;
    st.put('house', x + ((v * 37) % 26) - 13, H - ((v * 23) % 30), { turn: (cx - x) * 0.00022, v: v++, gap: 0.93, size: 0.98 });
  }
  for (let x = L - 640; x < R + 700; x += 232) st.put('house', x + 60, H - 235, { turn: (cx - x) * 0.0002, v: v++, gap: 0.8 });

  if (n === 0) {
    for (const [x, k] of [[360, 0], [540, 1], [1060, 2], [1240, 0]]) st.piece('stall', x, B + 222, { v: k, turn: (cx - x) * 0.0003 });
    lightline(st, [[250, B + 172], [630, B + 180], [970, B + 180], [1350, B + 172]]);
  } else if (n === 1) {
    st.piece('fountain', 420, B + 240);
    st.piece('stall', 1190, B + 225, { v: 1 });
    st.piece('stall', 1010, B + 235, { v: 2 });
    st.piece('cart', 650, B + 232, { turn: 0.3 });
    lightline(st, [[930, B + 172], [1310, B + 172]]);
  } else if (n === 2) {
    st.piece('stall', 330, B + 196, { v: 2 });
    st.piece('stall', 500, B + 194, { v: 0 });
    st.piece('cart', 1100, B + 188, { turn: -0.25 });
    st.piece('barrels', 1270, B + 180);
    lightline(st, [[740, T - 66], [1190, T - 66]], 124, { sag: 34 });
  } else {
    st.piece('well', 390, B + 222);
    st.piece(w ? 'festtree' : 'fountain', 1210, B + (w ? 292 : 232), { size: 0.86 });
    st.piece('parkbench', 1040, B + 215, { turn: 0.2 });
    st.piece('barrels', 560, B + 215);
  }
  lamps(st, [[[L + 90, T - 62], [R - 110, T - 62], [800, B + 176], [R + 66, B - 60]], [[800, T - 66], [L + 60, T - 62], [800, B + 172], [R + 58, B + 40]], [[430, T - 64], [R - 90, T - 64], [L - 66, B - 90], [900, B + 160]], [[430, T - 62], [R - 140, T - 62], [740, B + 172], [L - 66, B - 30]]][n]);
  for (const [x, y] of [[L - 90, T - 110], [R + 90, T - 100], [L + 40, B + 190], [R - 20, B + 190], [cx - 210, T - 80], [cx + 330, T - 80]]) st.put('planter', x, y, { v: w ? 1 : (x | 0) % 2 });
  for (const x of [L - 260, R + 260]) st.scatter(w ? 'fir' : 'tree', 3, [x - 130, T - 60, x + 130, B + 120], { gap: 1 });
  st.scatter(w ? 'fir' : 'tree', 8, [L - 600, back, R + 600, H - 130], { gap: 0.7 });
  if (w && n !== 1) st.scatter('snowman', 1, [L - 160, B, R + 160, B + 300]);
  if (w) st.fireworks([[L + 90, H - 40, 78], [R - 110, H - 40, 62]]);
}

// ---------- Bergsee ----------
function lakeside(st, n, w) {
  const { L, T, R, B, cy } = st;
  const back = cy - 960 * st.zoom;
  const water = w ? { tones: ['#b3c7e2', '#8fa9ce', '#6f8cb8'], shore: '#c3d0ea' } : { tones: ['#6d9a9a', '#447886', '#2f6177'], shore: '#8a8069' };
  const trail = w ? { color: '#8393ba', edge: '#bccae8', rim: 10, grain: 0.12 } : { color: '#7d7462', edge: '#5e6560', rim: 7, grain: 0.18 };
  const boatAt = (x, y, turn, v) => st.piece('boat', x, y, { on: true, turn, v });
  const shoreline = (spots, kind = 'reeds') => spots.forEach(([x, y], i) => st.put(kind, x, y, { on: true, v: i, size: kind === 'rock' ? 0.4 + (i % 3) * 0.14 : 1, turn: i }));
  if (n === 0) { // der See liegt in der Ecke der Bahn
    st.lake([[-620, 560], [-160, 530], [180, 556], [520, 536], [820, 566], [985, 640], [1005, 790], [950, 920], [1010, 1100], [900, 1260], [-620, 1260]], water);
    st.way([[1700, 1000], [1560, 560], [1545, 200], [1480, -30], [1290, -150], [820, -120], [480, -190], [380, -340], [300, -560]], 54, trail);
    st.piece('jetty', 330, 620, { on: 60 });
    st.piece('boathouse', 800, 640, { on: true });
    boatAt(250, 690, 1.35, 0);
    boatAt(560, 760, 0.4, 1);
    if (w) st.piece('icehole', 640, 900, { on: true });
    else shoreline([[150, 780]], 'log');
    st.piece('hut', 1180, T - 150);
    st.piece('woodpile', 960, T - 185);
    st.piece('signpost', 690, T - 65);
    shoreline([[60, 545], [130, 575], [640, 548], [930, 610], [1010, 880]]);
    shoreline([[-60, 540], [470, 532], [985, 720], [955, 960], [700, 546]], 'rock');
    lamps(st, [[450, 538], [760, T - 66], [1050, 590], [1520, 420]]);
    st.piece('mountain', -150, -250, { v: 1, size: 0.7 });
    st.piece('mountain', 900, -330, { size: 0.62 });
  } else if (n === 1) { // der See zieht sich hinter der Bahn entlang
    st.lake([[-800, 70], [-160, 88], [260, 62], [700, 104], [1120, 58], [1520, 92], [2400, 40], [2400, -130], [1560, -160], [1040, -110], [560, -170], [-60, -110], [-800, -150]], water);
    st.way([[-300, 860], [120, 800], [500, 836], [900, 806], [1300, 840], [1900, 780]], 58, trail);
    st.piece('jetty', 520, 20, { on: 60 });
    st.piece('boathouse', 1130, 10, { on: 60 });
    boatAt(620, -30, 0.5, 2);
    boatAt(270, -60, -0.3, 0);
    boatAt(880, -60, 0.15, 1);
    if (w) st.piece('icehole', 760, -20, { on: true });
    st.piece('mountain', 330, -320, { size: 0.66 });
    st.piece('mountain', 1290, -310, { v: 1, size: 0.66 });
    st.piece('hut', 820, -262, { size: 0.8 });
    shoreline([[180, 75], [380, 78], [960, 82], [1330, 78], [-60, 86]]);
    shoreline([[60, 80], [820, 96], [1400, 88], [30, -128], [640, -180], [1180, -130]], 'rock');
    st.row('railing', [[L + 40, B + 236], [600, B + 236]]);
    st.row('railing', [[1000, B + 236], [R - 20, B + 236]]);
    st.piece('parkbench', 330, B + 196);
    st.piece('signpost', 1180, B + 186);
    lamps(st, [[330, T - 62], [820, T - 64], [560, B + 128], [1330, B + 130]]);
  } else if (n === 2) { // Zeltplatz in der Bucht
    st.lake([[-900, -60], [-300, -40], [60, 10], [230, 130], [318, 290], [322, 520], [362, 690], [480, 830], [650, 925], [760, 1060], [700, 1300], [-900, 1300]], water);
    st.way([[960, -760], [1010, -300], [1180, -20], [1320, 200], [1400, 470], [1480, 760], [1420, 1100]], 56, trail);
    st.piece('jetty', 250, 170, { on: 40, turn: -1.1 });
    boatAt(130, 330, 0.9, 1);
    boatAt(270, 830, -0.5, 0);
    if (w) st.piece('icehole', 480, 940, { on: true });
    st.piece('tent', 1310, 730, { turn: -0.5 });
    st.piece('tent', 1130, 905, { v: 1, turn: 0.4 });
    st.piece('campfire', 1290, 880);
    st.fire(1290, 880, 26);
    st.piece('log', 1330, 955, { turn: 0.5 });
    st.piece('hut', 1420, 60);
    st.piece('woodpile', 1560, 130);
    st.piece('boathouse', 60, -10, { on: true });
    st.piece('mountain', 470, -330, { size: 0.7 });
    shoreline([[140, 60], [312, 250], [318, 600], [420, 780], [590, 900]]);
    shoreline([[280, 190], [326, 420], [350, 660], [530, 870]], 'rock');
    lamps(st, [[430, 110], [1150, 110], [950, 965], [400, 705]]);
  } else { // Fluss durch die Schlucht
    st.lake([[-800, -30], [-100, -50], [330, -30], [540, 20], [590, 90], [610, 165], [800, 175], [990, 165], [1010, 90], [1060, 20], [1270, -30], [1700, -50], [2400, -30], [2400, -160], [1500, -190], [800, -160], [100, -190], [-800, -160]], { ...water, width: 22, slope: 0.6 });
    st.lake([[600, 730], [800, 715], [1000, 730], [996, 860], [1040, 1000], [1120, 1260], [470, 1260], [560, 1000], [604, 860]], { ...water, width: 22, slope: 0.45 });
    st.rect(690, 778, 220, 58, w ? '#8d7f86' : '#7d5c44', { lift: 6 }); // Steg der Windmaschine
    for (let x = 712; x < 905; x += 22) st.stripe([x, 779], [x, 835], 2.4, '#3d2c2a', { lift: 6.6 });
    st.way([[-300, 900], [140, 850], [440, 870], [520, 868]], 54, trail);
    st.way([[1090, 868], [1260, 850], [1500, 880], [1900, 860]], 54, trail);
    st.piece('jetty', 300, 0, { on: 40 });
    st.piece('boathouse', 1290, 0, { on: 40 });
    boatAt(400, -70, 0.9, 0);
    boatAt(930, -70, -0.3, 2);
    st.piece('mountain', 420, -330, { v: 1, size: 0.62 });
    st.piece('mountain', 1130, -330, { size: 0.62 });
    shoreline([[470, 10], [1130, 5], [170, -45], [1420, -45], [545, 960], [1075, 960]]);
    shoreline([[560, 86], [1046, 86], [586, 850], [1016, 850], [50, -48], [1540, -48], [560, 980], [1050, 990]], 'rock');
    st.piece('signpost', 440, 935);
    st.piece('parkbench', 1240, 938);
    lamps(st, [[430, T - 64], [1130, T - 64], [330, B + 140], [1130, B + 140]]);
  }
  st.scatter('fir', 24, [L - 760 * st.zoom, back, R + 760 * st.zoom, T - 60], { gap: 0.8, size: [0.7, 1.15] });
  for (const x of [L - 300, R + 300]) st.scatter('fir', 4, [x - 170, T - 40, x + 170, B + 180], { gap: 0.95 });
  if (n !== 2) st.scatter('fir', 3, [L - 200, B + 90, R + 200, B + 360], { size: [0.55, 0.75] });
  st.scatter('rock', 9, [L - 500, T - 380, R + 500, B + 330], { size: [0.35, 0.95] });
  st.scatter('bush', 6, [L - 400, T - 260, R + 400, B + 330]);
  if (!w) st.flies(12, [L - 250, T - 260, R + 250, B + 280], '#c4f0b0');
}

// ---------- Stadt bei Nacht ----------
function city(st, n, w) {
  const { L, T, R, B, cx, cy } = st;
  const S = T - 168; // Straße hinter der Bahn
  const asphalt = { color: w ? '#4d5470' : '#3a3f5c', edge: w ? '#bcc7e2' : '#8f93ad', rim: 9, straight: true, grain: 0.06 };
  const line = w ? '#aeb9d6' : '#b9b6a8';
  const far = [L - 900, R + 900];
  st.way([[far[0], S], [far[1], S]], 124, asphalt);
  st.stripe([far[0], S], [far[1], S], 4.5, line, { dash: 44, gap: 40, lift: 5.4 });
  const cross = [L - 215, R + 215, L - 215, R + 230][n]; // Querstraße
  st.way([[cross, S + 62], [cross, cy + 900]], 116, asphalt);
  st.stripe([cross, S + 130], [cross, cy + 900], 4.5, line, { dash: 40, gap: 36, lift: 5.8 });
  for (let k = 0; k < 6; k++) st.stripe([cross - 45 + k * 18, S + 74], [cross - 45 + k * 18, S + 112], 9, line, { lift: 6 });
  const zebra = [1190, 420, 1130, 480][n];
  for (let k = 0; k < 6; k++) st.stripe([zebra, S - 48 + k * 19], [zebra + 46, S - 48 + k * 19], 9, line, { lift: 6 });

  // Häuserzeile mit einer Lücke für den Blickfang
  const H = S - 146;
  const spot = [560, 760, 1010, 1080][n];
  if (n === 1) st.piece('kiosk', spot, H + 40);
  else if (n === 3) st.piece('clocktower', spot, H + 20, { size: 0.86 });
  else st.piece('billboard', spot, H + 36, { v: n / 2, size: 1.1, on: true });
  let v = n * 3;
  for (const dir of [-1, 1]) for (let x = spot + dir * 172; x > L - 640 && x < R + 640; x += dir * 168) st.put('tower', x, H - ((v * 17) % 14), { v: v++, gap: 0.86, size: 0.96 });
  for (let x = L - 640; x < R + 700; x += 178) st.put('tower', x + 40, H - 168, { v: v += 3, gap: 0.62, size: 1.12 });

  if (n === 0) { // Vorplatz mit Cafés, dahinter die Uferstraße
    st.way([[far[0], B + 262], [far[1], B + 262]], 112, asphalt);
    st.stripe([far[0], B + 262], [far[1], B + 262], 4.5, line, { dash: 44, gap: 40, lift: 6 });
    for (const [x, k] of [[330, 0], [480, 1], [1130, 0], [1280, 1]]) st.piece('cafe', x, B + 138, { v: k, turn: x });
    st.piece('car', 620, B + 236, { on: true, v: 1 });
    st.piece('car', 1010, B + 288, { on: true, v: 2, turn: Math.PI });
  } else if (n === 1) {
    st.disc(480, B + 150, 118, w ? '#8d98bd' : '#6b6a88', { lift: 2.4 });
    st.piece('fountain', 480, B + 150, { size: 0.95 });
    st.piece('cafe', 1060, B + 142, { v: 0 });
    st.piece('cafe', 1220, B + 150, { v: 1, turn: 2 });
    st.piece('parkbench', 330, B + 190, { turn: 0.5 });
    st.piece('hydrant', 1370, B + 90);
    st.piece('streetclock', 800, T - 66, { on: true });
  } else if (n === 2) {
    st.rect(L + 40, B + 100, 520, 150, w ? '#a3b1d4' : '#40594f', { lift: 2.4 }); // Parkstück
    st.row('hedge', [[L + 40, B + 252], [L + 560, B + 252]]);
    for (const x of [L + 100, L + 300, L + 500]) st.piece('planter', x, B + 150, { v: 1 });
    st.piece('parkbench', L + 200, B + 190);
    st.piece('parkbench', L + 400, B + 190);
    st.piece('tramstop', 1180, B + 190, { size: 0.95 });
  } else { // die Gleise der Tram laufen vor und hinter der Bahn weiter
    for (const dx of [-64, 64]) {
      st.stripe([800 + dx, S + 62], [800 + dx, T - 26], 6, '#8d93ac', { lift: 5 });
      st.stripe([800 + dx, B + 26], [800 + dx, cy + 900], 6, '#8d93ac', { lift: 5 });
    }
    st.piece('tramstop', 580, B + 150);
    st.piece('tramstop', 1050, B + 150);
    st.piece('cafe', 330, B + 160);
    st.row('hedge', [[1200, B + 190], [1470, B + 190]]);
    st.piece('planter', 1330, B + 128, { v: 1 });
  }
  st.piece('trafficlight', cross + (cross < cx ? 78 : -78), S + 88, { on: true });
  // geparkte und fahrende Autos
  for (const [x, k] of [[[840, 0], [1290, 3]], [[1160, 1], [560, 2]], [[520, 2], [820, 0]], [[330, 1], [1270, 3]]][n]) st.piece('car', x, S + 42, { on: true, v: k });
  const lane = [[S - 26, -1, 95, 0.1], [S + 8, 1, 120, 0.62]];
  const span = far[1] - far[0];
  st.moving('car', 2, (t, set) => lane.forEach(([y, dir, speed, start], i) => {
    const x = (((start * span + dir * speed * t) % span) + span) % span;
    set(i, far[0] + x, y, dir > 0 ? 0 : Math.PI, 3);
  }), { v: 1 });
  lane.forEach(([y, dir, speed, start]) => st.sparks.push({ x: 0, y, up: 0, n: 4, put: (t, i, o) => {
    const x = far[0] + ((((start * span + dir * speed * t) % span) + span) % span);
    const front = i < 2;
    o.move(x + dir * (front ? 58 + i * 46 : -46), front ? 16 - i * 6 : 16, 0);
    if (front) o.color(1, 0.86, 0.6, i ? 0.32 : 0.6);
    else o.color(1, 0.2, 0.15, i === 2 ? 0.6 : 0);
    o.size = front ? 66 + i * 60 : 44;
  } }));

  lamps(st, [[L + 130, T - 62], [R - 140, T - 62], [[800, 760, 830, 830][n], B + [130, 150, 140, 130][n]], [R - [60, 330, 60, 60][n], B + [120, 130, 120, 170][n]]]);
  for (let x = L - 520; x < R + 560; x += 310) if (Math.abs(x - spot) > 120 && x !== cross) st.put('lamp', x, S - 76, { on: 6 });
  for (const x of [L + 30, cx - 60, R - 20]) st.put('planter', x, T - 62, { v: w ? 1 : 0, size: 0.8 });
  for (const x of [L - 80, R + 80]) for (const y of [T + 40, cy + 40, B - 40]) st.put('planter', x, y, { v: y > cy ? 1 : 0, size: 0.9 });
  st.scatter(w ? 'fir' : 'tree', 5, [L - 480, S + 90, L - 300, B + 200], { gap: 1, size: [0.7, 0.95] });
  st.scatter(w ? 'fir' : 'tree', 5, [R + 300, S + 90, R + 480, B + 200], { gap: 1, size: [0.7, 0.95] });
  if (w) st.fireworks([[L + 190, S - 72, 104], [R - 230, S - 72, 92]]);
}

// ---------- Sektkeller / Weinkeller ----------
function cellar(st, n, w) {
  const { L, T, R, B, cx } = st;
  const W = T - 208; // Wand mit Nischen
  const rug = { color: w ? '#4d2f36' : '#43363a', edge: w ? '#7f6c48' : '#6a5a48', rim: 7, grain: 0.08 };
  const order = [[0, 2, 0, 1, 0, 2, 1], [1, 0, 1, 2, 1, 0, 1], [0, 1, 0, 0, 2, 1, 0], [2, 1, 0, 1, 1, 0, 2]][n];
  for (let i = -4; i <= 4; i++) st.put('vault', cx + i * 280 + [0, 140, 0, 140][n], W, { on: 40, v: order[(i + 7) % 7] });
  const [side, far] = n % 2 ? [R + 95, R + 700] : [L - 95, L - 700];
  st.way([[far, T - 60], [(side + far) / 2, T - 40], [side, T + 60], [side, B - 40], [(side + cx) / 2, B + 92], [cx, B + 104], [2 * cx - side, B + 96], [2 * cx - far, B + 90]], 76, rug);

  if (n === 0) {
    st.piece('kegs', 420, T - 145);
    st.piece('kegs', 1190, T - 145, { v: 1 });
    st.piece('tasting', 800, T - 142);
    st.piece('kegs', 420, B + 252, { v: 1 });
    st.piece('crate', 1120, B + 205, { turn: 0.3 });
    st.piece('crate', 1250, B + 225, { v: 1, turn: -0.2 });
    st.piece('candelabra', 1010, B + 200, { on: true });
  } else if (n === 1) {
    for (const x of [360, 520, 1010, 1170]) st.piece('riddling', x, T - 112);
    st.piece('treat', 765, T - 95);
    st.piece('riddling', 330, B + 205);
    st.piece('riddling', 490, B + 208);
    st.piece('crate', 1180, B + 202, { turn: 0.2 });
    st.piece('sack', 1300, B + 190);
  } else if (n === 2) {
    st.piece('press', 640, T - 124);
    st.piece('wineshelf', 1090, T - 124);
    st.piece('wineshelf', 1280, T - 126, { v: 1 });
    st.piece('sack', 480, T - 84);
    st.piece('sack', 800, T - 80, { turn: 1 });
    st.piece('crate', 340, B + 205, { turn: -0.3 });
    st.piece('crate', 470, B + 222, { v: 1 });
    st.piece('tasting', 1180, B + 168, { on: 60 });
  } else {
    st.piece('pillar', 390, T - 98);
    st.piece('pillar', 1210, T - 98);
    st.piece('tasting', 610, T - 142, { size: 0.92 });
    st.piece('treat', 990, T - 96);
    st.piece('treat', 400, B + 186, { size: 0.9 });
    st.piece('riddling', 1230, B + 196);
    st.piece('crate', 1080, B + 198, { turn: 0.3 });
  }
  const spots = [[[610, T - 66], [1015, T - 70], [L - 180, 520], [560, B + 170]], [[655, T - 68], [875, T - 66], [L - 60, B + 40], [1050, B + 172]], [[930, T - 66], [380, T - 66], [610, B + 172], [R + 70, 360]], [[800, T - 62], [250, T - 62], [560, B + 172], [L - 62, B + 20]]][n];
  spots.forEach(([x, y], i) => st.piece(i % 2 ? 'candle' : 'candelabra', x, y, { on: true }));
  st.scatter('barrel', 13, [L - 460, T - 130, L - 150, B + 160], { gap: 1, size: [0.75, 1.05] });
  st.scatter('barrel', 13, [R + 150, T - 130, R + 460, B + 160], { gap: 1, size: [0.75, 1.05] });
  st.scatter('barrel', 5, [L - 60, B + 130, R + 60, B + 340], { size: [0.75, 0.95] });
  st.scatter('crate', 3, [L - 320, T, R + 320, B + 300], { gap: 1.05 });
  if (w) st.garland([cx - 420, W + 30], [cx + 420, W + 30], 214, { sag: 0, step: 42, colors: ['#ffd98a', '#ffb765'], size: 22 });
}

// ---------- Feuerwerksfabrik / Werkstatt ----------
function hall(st, n, w) {
  const { L, T, R, B, cx, cy } = st;
  const W = T - 232;
  const yellow = '#93804a';
  const floor = { color: '#5a607c', edge: yellow, rim: 5, straight: true, grain: 0.05 };
  for (let i = -4; i <= 4; i++) st.put('hallwall', cx + i * 300, W, { on: 40, v: i === [3, -2, 2, -1][n] ? 2 : Math.abs(i + n) % 2 });
  // Gehwege und Sperrflächen
  const lane = [L - 118, R + 118][n % 2];
  st.way([[lane, W + 60], [lane, cy + 900]], 84, floor);
  st.way([[L - 900, B + 74], [R + 900, B + 74]], 66, { ...floor, lift: 0.4 });
  const hatch = (x, y, q, h) => {
    for (const [a, b] of [[[x, y], [x + q, y]], [[x + q, y], [x + q, y + h]], [[x + q, y + h], [x, y + h]], [[x, y + h], [x, y]]]) st.stripe(a, b, 6, yellow, { dash: 18, gap: 9, lift: 3.6 });
  };
  const belt = (x0, x1, y) => { // Rollenbahn mit wandernden Kisten
    st.row('conveyor', [[x0, y], [x1, y]], { on: 32 });
    const span = x1 - x0;
    st.moving('parcel', 4, (t, set) => { for (let i = 0; i < 4; i++) set(i, x0 + 24 + ((t * 32 + (i * span) / 4) % (span - 48)), y, 0, 46); });
  };
  const track = (x0, x1, y) => {
    for (let x = x0; x < x1; x += 46) st.stripe([x, y - 34], [x, y + 34], 11, '#4a4152', { lift: 3.2 });
    for (const d of [-20, 20]) st.stripe([x0, y + d], [x1, y + d], 5, '#8d93ac', { lift: 5.4 });
  };
  if (n === 0) {
    for (const x of [418, 1182]) {
      st.piece('vent', x, T - 124);
      st.moving('blades', 1, (t, set) => set(0, x, T - 124 + 17, 0, 106, t * 1.5 + x));
    }
    st.piece('bench', 212, T - 134, { v: 1 });
    st.piece('gears', 1330, T - 104);
    track(L - 500, R + 500, B + 222);
    st.piece('trolley', 420, B + 222, { on: true });
    st.piece('trolley', 530, B + 222, { on: true, size: 0.94 });
    st.piece('pallet', 1190, B + 222 - 14, { v: 1, on: 40 });
  } else if (n === 1) {
    belt(500, 1300, T - 78);
    st.piece('rack', 330, T - 142);
    st.piece('bench', 620, B + 178, { on: 60 });
    st.piece('chest', 350, B + 200, { turn: 0.2 });
    st.piece('chest', 480, B + 206, { v: 1 });
    st.piece('pallet', 1180, B + 204, { v: 0 });
    st.piece('reel', 1310, B + 206, { turn: 0.5 });
    st.piece('lathing', 760, T - 158, { on: 30 });
    st.piece('rack', 1060, T - 160, { on: 30, v: 1 });
  } else if (n === 2) {
    st.piece('testrig', 1130, T - 150);
    hatch(1010, T - 206, 240, 140);
    st.piece('rack', 330, T - 142);
    st.piece('bench', 880, T - 136);
    st.piece('gears', 560, T - 106);
    st.piece('lathing', 410, B + 176, { on: 60 });
    st.piece('pallet', 640, B + 200, { v: 2 });
    st.piece('chest', 1010, B + 202);
    st.piece('reel', 1130, B + 206, { v: 1 });
  } else {
    st.piece('forklift', 360, T - 120, { turn: -0.25 });
    st.piece('pallet', 510, T - 100, { v: 1 });
    st.piece('testrig', 800, T - 150, { size: 0.95 });
    hatch(690, T - 206, 230, 140);
    st.piece('rack', 1060, T - 142, { v: 1 });
    st.piece('bench', 1280, T - 134, { v: 1 });
    track(L - 500, R + 500, B + 198);
    st.piece('trolley', 1130, B + 198, { on: true });
    st.piece('trolley', 1240, B + 198, { on: true });
    st.piece('chest', 330, B + 198, { on: true });
  }
  for (const [x, y] of [[L - 60, B + 48], [R + 60, B + 48], [R + 60, T - 60], [L - 60, T - 60]]) st.put('cone', x, y, { on: true });
  lamps(st, [[[330, T - 62], [L - 66, 420], [R + 66, 420], [800, B + 160]], [[R - 90, T - 122], [L - 66, 300], [800, B + 160], [R + 66, 560]], [[720, T - 62], [R + 66, 330], [800, B + 162], [L - 66, B - 90]], [[640, T - 62], [L - 66, 520], [R - 160, T - 62], [560, B + 126]]][n], 'worklight');
  for (const x of [L - 310, R + 310]) {
    st.put('rack', x, T - 60, { v: x > cx ? 1 : 0 });
    st.put('pallet', x + 10, T + 130, { v: x > cx ? 0 : 2 });
    st.put(w ? 'chest' : 'reel', x - 30, T + 280);
    st.put('pallet', x + 40, T + 420, { v: 1 });
  }
  st.scatter('chest', 6, [L - 520, T - 60, R + 520, B + 330], { size: [0.8, 1] });
  st.scatter('reel', 4, [L - 520, T - 60, R + 520, B + 330], { size: [0.7, 0.95] });
  st.scatter('pallet', 4, [L - 460, T, R + 460, B + 330]);
}

/** Index = course.world. */
export const SETS = [garden, village, lakeside, city, cellar, hall];
