// Zeichnungen der Figuren: Tiere und Dinge, Menschen, Augen, Münder, Hüte, Brillen – alles auf einem Feld von 200 × 200.
// Eine Ebene ist ein Pfad { d, f: Füllung, s: Kontur, w: Strichstärke } oder eine Gruppe { g: Ebenen, x, y, s: Maßstab }.
// Augen, Münder, Hüte und Brillen sind gemeinsam: Jede Figur nennt nur ihre Ankerpunkte (face, hat), deshalb passt jede
// Stimmung und jedes Teil auf jede Figur. Reine Daten ohne DOM; zusammengesetzt und gemalt wird in figures.js.
import { mix } from './colors.js';

export const INK = '#1B1630';
export const CREAM = '#FFF4DC';
export const WHITE = '#FFFDF7';
/** Schatten Richtung Tinte (nicht Schwarz), Licht Richtung Weiß. */
export const shade = (c, t = 0.2) => mix(c, INK, t);
export const tint = (c, t = 0.3) => mix(c, '#ffffff', t);

// ---- Bausteine ----
const shape = (d, f, s = INK, w = 6) => ({ d, f, s, w }); // Fläche mit Kontur
const flat = (d, f) => ({ d, f, s: null, w: 0 }); // Fläche ohne Kontur
const line = (d, s = INK, w = 6) => ({ d, f: null, s, w });
const tube = (d, c, w) => [line(d, INK, w + 11), line(d, c, w)]; // dicker Strich mit Kontur (Arme, Hälse)

/** Ellipse um (x, y), a = Drehung in Grad. */
function oval(x, y, rx, ry = rx, a = 0) {
  const r = (a * Math.PI) / 180;
  const dx = Math.cos(r) * rx;
  const dy = Math.sin(r) * rx;
  const from = `${(x - dx).toFixed(1)} ${(y - dy).toFixed(1)}`;
  const to = `${(x + dx).toFixed(1)} ${(y + dy).toFixed(1)}`;
  return `M${from}A${rx} ${ry} ${a} 1 1 ${to}A${rx} ${ry} ${a} 1 1 ${from}Z`;
}

/** Rechteck mit runden Ecken. */
const box = (x, y, w, h, r) =>
  `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`;

/** Beide Seiten: fn bekommt eine Funktion X, die einen Abstand von der Mitte in einen x-Wert übersetzt (links, dann rechts). */
const mirror = (fn) => [-1, 1].flatMap((side) => fn((dx) => +(100 + side * dx).toFixed(1), side));

// ---- Tiere und Dinge ----
// back: hinter dem Pulli · keepFront: front bleibt auch mit Nasenbrille · head: Kopf · front: vor den Augen (Nase, Schnabel) · deko: nur ohne Kopfbedeckung · noBody: ohne Pulli
// face: y/gap/r = Augenhöhe, halber Augenabstand, Augengröße; my/mw = Mund; li = Farbe geschlossener Augen; one = ein Auge;
//   third = drittes Auge; halo = dunkler Rand ums Auge; strap = Höhe des Augenklappen-Bands; noMouth = Schnabel statt Mund
// hat: Haaransatz und Maßstab der Kopfbedeckung · hatBehind: Hut sitzt hinter den Augen (Frosch) · kranz: eigener Platz für Blumen
export const FIGURE_ART = {};
function figure(id, name, colors, make) {
  FIGURE_ART[id] = { id, name, colors, make };
}

figure('fuchs', 'Fuchs', ['#F28A3A', '#8FA3C7', '#C9563C', '#EFE6DA'], (c) => ({
  back: mirror((X) => [shape(`M${X(56)} 84L${X(60)} 18L${X(12)} 54Z`, c), flat(`M${X(50)} 66L${X(52)} 36L${X(28)} 56Z`, shade(c, 0.55))]),
  head: [
    shape('M100 44C142 44 164 72 168 102C152 138 124 166 100 170C76 166 48 138 32 102C36 72 58 44 100 44Z', c),
    flat('M36 103C62 98 86 112 100 134C114 112 138 98 164 103C150 136 122 162 100 166C78 162 50 136 36 103Z', WHITE),
  ],
  front: [shape(oval(100, 134, 12, 9), INK, null, 0), flat(oval(96, 131, 3.5, 2.2), '#fff')],
  face: { y: 98, gap: 29, r: 14, my: 148, mw: 14 },
  hat: { y: 54, s: 1 },
}));
figure('katze', 'Katze', ['#5B5573', '#F0A24B', '#F4EBDD', '#8C6A52'], (c) => ({
  back: mirror((X) => [shape(`M${X(62)} 88L${X(62)} 22L${X(12)} 56Z`, c), flat(`M${X(52)} 68L${X(53)} 40L${X(30)} 56Z`, '#FF9DB8')]),
  head: [
    shape(oval(100, 108, 68, 58), c),
    ...[-18, 0, 18].map((x) => line(`M${100 + x} 56V${x ? 68 : 74}`, shade(c, 0.4), 7)),
    flat(oval(100, 142, 28, 19), tint(c, 0.55)),
  ],
  front: [
    shape('M90 126H110L100 137Z', '#FF7FA3', INK, 4),
    ...mirror((X) => [line(`M${X(42)} 132L${X(80)} 124`, INK, 3.5), line(`M${X(42)} 142L${X(78)} 146`, INK, 3.5)]),
  ],
  face: { y: 102, gap: 30, r: 16, my: 146, mw: 13 },
  hat: { y: 58, s: 1 },
}));
figure('waschbaer', 'Waschbär', ['#9AA3B5', '#B99577', '#6F7FA8'], (c) => ({
  back: mirror((X) => [shape(oval(X(50), 54, 21), c), flat(oval(X(50), 56, 11), shade(c, 0.6))]),
  head: [
    shape('M100 44C146 44 172 82 168 116C160 150 128 168 100 168C72 168 40 150 32 116C28 82 54 44 100 44Z', c),
    flat('M36 112C48 82 82 80 100 98C118 80 152 82 164 112C152 138 124 134 100 124C76 134 48 138 36 112Z', '#2B2740'),
    ...mirror((X) => [line(`M${X(58)} 86Q${X(36)} 68 ${X(12)} 84`, WHITE, 9)]),
    flat(oval(100, 142, 27, 20), WHITE),
    flat('M94 46H106L103 92H97Z', shade(c, 0.45)),
  ],
  front: [flat(oval(100, 132, 11, 8), INK), flat(oval(96, 129, 3, 2), '#fff')],
  face: { y: 107, gap: 31, r: 14, my: 146, mw: 13, li: CREAM },
  hat: { y: 54, s: 1 },
}));
figure('frosch', 'Frosch', ['#6CC551', '#3FB8A5', '#F2C14E', '#E86A8E'], (c) => ({
  back: [],
  head: [
    ...mirror((X) => [shape(oval(X(36), 66, 28), c)]),
    shape('M100 62C152 62 174 92 172 122C168 154 134 168 100 168C66 168 32 154 28 122C26 92 48 62 100 62Z', c),
    ...mirror((X) => [flat(oval(X(36), 72, 23), c), flat(oval(X(56), 128, 11, 7), '#FF8FA8')]),
    flat('M60 150Q100 168 140 150Q122 165 100 165Q78 165 60 150Z', tint(c, 0.55)),
  ],
  front: mirror((X) => [flat(oval(X(7), 104, 2.6), INK)]),
  face: { y: 65, gap: 36, r: 18, my: 126, mw: 30, strap: 88 },
  hat: { y: 50, s: 1 },
  hatBehind: 1,
  kranz: { y: 89, s: 0.68 },
}));
figure('panda', 'Panda', ['#FFFDF7', '#F6D9C4'], (c) => ({
  back: mirror((X) => [shape(oval(X(50), 54, 23), '#2B2740')]),
  head: [shape(oval(100, 108, 69, 60), c), ...mirror((X, s) => [flat(oval(X(31), 106, 20, 25, s * -28), '#2B2740')])],
  front: [flat(oval(100, 128, 11, 8), INK), flat(oval(96, 125, 3, 2), '#fff')],
  face: { y: 102, gap: 30, r: 13, my: 142, mw: 14, li: CREAM },
  hat: { y: 56, s: 1 },
}));
figure('hai', 'Hai', ['#6E9CC4', '#7C86A8', '#4FB3B0'], (c) => ({
  back: mirror((X) => [shape(`M${X(48)} 128C${X(74)} 128 ${X(92)} 146 ${X(94)} 172C${X(74)} 164 ${X(58)} 164 ${X(44)} 160Z`, shade(c, 0.15))]),
  head: [
    shape('M100 14C116 38 160 60 162 112C162 150 134 170 100 170C66 170 38 150 38 112C40 60 84 38 100 14Z', c),
    flat('M43 118C64 108 80 112 100 112C120 112 136 108 157 118C154 150 130 166 100 166C70 166 46 150 43 118Z', WHITE),
    ...mirror((X) => [line(`M${X(52)} 70L${X(47)} 80`, shade(c, 0.45), 5), line(`M${X(44)} 62L${X(39)} 72`, shade(c, 0.45), 5)]),
  ],
  front: mirror((X) => [flat(oval(X(8), 74, 3), shade(c, 0.6))]),
  face: { y: 96, gap: 33, r: 13, my: 134, mw: 30, teeth: 1 },
  hat: { y: 40, s: 0.8 },
}));
figure('flamingo', 'Flamingo', ['#FF8FB4', '#FF7A6B', '#C9A0FF'], (c) => ({
  back: [...tube('M100 178V120', c, 36)],
  noBody: 0,
  head: [
    shape('M88 46C76 30 82 16 94 14C92 24 98 26 102 12C114 14 118 32 112 46Z', shade(c, 0.12)),
    shape(oval(100, 88, 54, 48), c),
    ...mirror((X) => [flat(oval(X(40), 104, 9, 6), tint(c, 0.45))]),
  ],
  front: [
    shape('M72 100Q100 86 128 100Q130 116 116 126Q122 148 100 156Q80 150 84 126Q70 116 72 100Z', '#FFF0D0'),
    shape('M84 127Q100 120 116 126Q122 148 100 156Q80 150 84 127Z', INK, INK, 3),
    line('M76 108Q100 119 124 108', INK, 4),
    flat(oval(92, 100, 2.5), INK),
    flat(oval(108, 100, 2.5), INK),
  ],
  face: { y: 80, gap: 27, r: 14, my: 0, mw: 0, noMouth: 1 },
  hat: { y: 48, s: 0.86 },
}));
figure('oktopus', 'Oktopus', ['#9B6BE0', '#F2617A', '#3FA7D6', '#F2A13A'], (c) => ({
  back: [],
  noBody: 1,
  head: [
    ...tube('M58 140C40 150 40 178 20 172', c, 17),
    ...tube('M142 140C160 150 160 178 180 172', c, 17),
    ...tube('M78 150C74 176 60 180 54 194', c, 17),
    ...tube('M122 150C126 176 140 180 146 194', c, 17),
    ...tube('M100 150V196', c, 17),
    shape('M100 24C146 24 164 62 160 98C158 116 150 122 150 138C150 156 122 160 100 160C78 160 50 156 50 138C50 122 42 116 40 98C36 62 54 24 100 24Z', c),
    flat(oval(70, 50, 13, 8, -35), tint(c, 0.45)),
    flat(oval(54, 72, 5), tint(c, 0.45)),
    ...mirror((X) => [flat(oval(X(44), 124, 9, 6), shade(c, 0.18))]),
  ],
  front: [],
  face: { y: 98, gap: 25, r: 17, my: 130, mw: 20 },
  hat: { y: 36, s: 0.95 },
}));
figure('pinguin', 'Pinguin', ['#2F3A66', '#3D3A45', '#2C7A8C'], (c) => ({
  back: [],
  head: [
    shape('M100 34C146 34 166 70 166 108C166 146 134 170 100 170C66 170 34 146 34 108C34 70 54 34 100 34Z', c),
    flat('M100 80C112 60 152 62 152 104C152 140 126 163 100 163C74 163 48 140 48 104C48 62 88 60 100 80Z', WHITE),
    ...mirror((X) => [flat(oval(X(42), 124, 10, 7), '#FFB0C0')]),
  ],
  front: [shape('M80 116Q100 104 120 116Q112 136 100 142Q88 136 80 116Z', '#FFA62B'), line('M84 119Q100 127 116 119', INK, 4)],
  face: { y: 97, gap: 27, r: 14, my: 152, mw: 0, noMouth: 1 },
  hat: { y: 46, s: 1 },
}));
figure('dackel', 'Dackel', ['#A9643B', '#4A3F46', '#D9A066'], (c) => ({
  back: [],
  head: [
    shape('M100 40C138 40 154 68 152 100C150 140 128 170 100 170C72 170 50 140 48 100C46 68 62 40 100 40Z', c),
    flat('M100 104C128 104 138 126 132 144C126 160 114 166 100 166C86 166 74 160 68 144C62 126 72 104 100 104Z', tint(c, 0.5)),
    ...mirror((X) => [
      shape(`M${X(38)} 52C${X(66)} 44 ${X(82)} 74 ${X(80)} 112C${X(78)} 146 ${X(48)} 148 ${X(46)} 116C${X(46)} 92 ${X(50)} 76 ${X(38)} 52Z`, shade(c, 0.32)),
      flat(oval(X(23), 72, 7, 5), tint(c, 0.5)),
    ]),
  ],
  front: [flat(oval(100, 118, 17, 12), INK), flat(oval(94, 113, 5, 3), '#fff'), line('M100 128V138', INK, 5)],
  face: { y: 92, gap: 23, r: 13, my: 142, mw: 17 },
  hat: { y: 50, s: 0.92 },
}));
figure('huhn', 'Huhn', ['#FFFDF7', '#D98948', '#4B4A63'], (c) => ({
  back: [shape('M74 56C58 40 66 20 82 26C86 8 108 6 112 22C130 14 140 34 126 56Z', '#E8473F')],
  head: [
    shape('M100 42C140 42 158 72 158 106C158 146 132 170 100 170C68 170 42 146 42 106C42 72 60 42 100 42Z', c),
    ...mirror((X) => [line(`M${X(44)} 138Q${X(36)} 148 ${X(28)} 142`, shade(c, 0.22), 5)]),
  ],
  front: [
    shape('M84 132C80 156 98 162 100 144C102 162 120 156 116 132Z', '#E8473F', INK, 5),
    shape('M76 114L100 100L124 114L100 138Z', '#FFC22E'),
    line('M78 115H122', INK, 4),
  ],
  face: { y: 92, gap: 27, r: 15, my: 0, mw: 0, noMouth: 1, li: c === '#4B4A63' ? CREAM : INK },
  hat: { y: 46, s: 0.95 },
}));
figure('faultier', 'Faultier', ['#A98B6D', '#8D93A6', '#7E9B67'], (c) => ({
  back: [],
  head: [
    shape('M100 36C148 34 172 74 168 112C164 150 132 170 100 170C68 170 36 150 32 112C28 74 52 34 100 36Z', c),
    flat('M100 72C132 66 154 88 152 116C150 146 126 162 100 162C74 162 50 146 48 116C46 88 68 66 100 72Z', '#F6E3C2'),
    ...mirror((X) => [flat(`M${X(14)} 100C${X(22)} 84 ${X(44)} 88 ${X(62)} 122C${X(48)} 128 ${X(22)} 122 ${X(14)} 100Z`, shade(c, 0.5))]),
    shape('M58 64C70 44 90 40 100 40C110 40 130 44 142 64C132 66 126 62 120 72C112 64 106 66 100 76C94 66 88 64 80 72C74 62 68 66 58 64Z', shade(c, 0.18), INK, 5),
  ],
  front: [flat(oval(100, 124, 13, 9), INK), flat(oval(96, 121, 3.5, 2), '#fff')],
  face: { y: 104, gap: 29, r: 12, my: 143, mw: 20, li: CREAM },
  hat: { y: 50, s: 1 },
}));
figure('einhorn', 'Einhorn', ['#FFFDF7', '#E6D8FF', '#4A4468'], (c) => ({
  back: [
    shape('M60 70C28 62 22 96 34 108C16 118 22 146 40 148C36 166 60 176 74 160L84 70Z', '#7ED6E8'),
    shape('M64 60C40 58 40 86 48 94C36 106 42 124 54 126L78 70Z', '#FF8FC0'),
    ...mirror((X) => [shape(`M${X(40)} 72L${X(48)} 30L${X(14)} 56Z`, c)]),
  ],
  head: [
    shape('M88 52L100 -2L112 52Z', '#FFD23F'),
    line('M95 30L108 24M92 44L111 37', INK, 4),
    shape('M100 46C136 46 152 70 148 100C146 118 144 128 144 140C144 160 124 170 100 170C76 170 56 160 56 140C56 128 54 118 52 100C48 70 64 46 100 46Z', c),
    flat('M100 124C124 124 140 130 140 144C138 158 122 166 100 166C78 166 62 158 60 144C60 130 76 124 100 124Z', '#FFC2D6'),
    shape('M100 44C84 38 70 50 74 62C84 58 90 66 100 74C104 62 116 60 124 62C126 48 114 40 100 44Z', '#C9A0FF', INK, 5),
  ],
  front: mirror((X) => [flat(oval(X(17), 138, 4.5, 6), shade('#FFC2D6', 0.5))]),
  face: { y: 98, gap: 27, r: 14, my: 152, mw: 13 },
  hat: { y: 48, s: 0.9 },
}));
figure('robo', 'Robo', ['#7FB7C9', '#E8A33D', '#C9CDE4', '#E86A6A'], (c) => ({
  back: [line('M100 46V22', INK, 8), shape(oval(100, 18, 10), '#E8473F'), ...mirror((X) => [shape(box(Math.min(X(62), X(80)), 88, 18, 38, 6), shade(c, 0.3))])],
  head: [
    shape(box(34, 44, 132, 122, 24), c),
    shape(box(48, 62, 104, 76, 16), '#1E2A4A', INK, 5),
    flat('M58 72H92L74 92H58Z', '#2C3D6B'),
    ...[78, 92, 106, 120].map((x) => line(`M${x} 149V156`, shade(c, 0.5), 5)),
    ...mirror((X) => [flat(oval(X(54), 152, 4), shade(c, 0.45))]),
  ],
  front: [],
  face: { y: 92, gap: 25, r: 13, my: 118, mw: 18, li: '#7CF5E0', scl: '#7CF5E0', robo: 1 },
  hat: { y: 52, s: 1 },
}));
figure('alien', 'Alien', ['#9BE05A', '#5FD6C4', '#E58CFF'], (c) => ({
  back: mirror((X) => [line(`M${X(28)} 60Q${X(34)} 34 ${X(52)} 26`, INK, 8), shape(oval(X(54), 24, 10), '#FFD23F')]),
  head: [
    shape('M100 40C150 40 172 76 164 108C156 142 122 170 100 170C78 170 44 142 36 108C28 76 50 40 100 40Z', c),
    ...[[60, 126, 6], [70, 140, 4], [138, 130, 7], [128, 62, 5], [142, 74, 4]].map(([x, y, r]) => flat(oval(x, y, r), shade(c, 0.22))),
  ],
  front: [],
  face: { y: 104, gap: 34, r: 15, my: 142, mw: 16, third: 1 },
  hat: { y: 48, s: 0.98 },
}));
figure('geist', 'Geist', ['#FFFDF7', '#CFE8FF', '#E6D4FF'], (c) => ({
  noBody: 1,
  back: [],
  head: [
    shape(
      'M100 26C146 26 164 64 164 106V176C164 190 150 190 144 178C138 168 128 168 122 180C116 192 106 192 100 180C94 192 84 192 78 180C72 168 62 168 56 178C50 190 36 190 36 176V106C36 64 54 26 100 26Z',
      c,
    ),
    flat('M150 66C158 84 158 130 157 170C150 160 144 164 143 150C148 124 152 96 150 66Z', shade(c, 0.13)),
    ...mirror((X) => [flat(oval(X(42), 118, 11, 7), '#FFB0C8')]),
  ],
  front: [],
  face: { y: 92, gap: 25, r: 15, my: 124, mw: 20 },
  hat: { y: 38, s: 0.95 },
}));
figure('kaktus', 'Kaktus', ['#4DAA63', '#8CB84A', '#3E8E8A'], (c) => ({
  noBody: 1,
  back: [...tube('M60 128H36Q26 128 26 116V92', c, 21), ...tube('M140 116H164Q174 116 174 104V78', c, 21)],
  head: [
    shape('M100 30C134 30 148 52 148 84V170H52V84C52 52 66 30 100 30Z', c),
    ...[[76, 58], [100, 44], [124, 58], [66, 138], [134, 138], [66, 76], [134, 76]].map(([x, y]) => line(`M${x - 4} ${y}L${x} ${y + 6}L${x + 4} ${y}`, tint(c, 0.65), 3.5)),
    shape('M36 160H164L156 200H44Z', '#D2714A'),
  ],
  front: [],
  face: { y: 94, gap: 23, r: 14, my: 126, mw: 18 },
  hat: { y: 42, s: 0.88 },
  deko: [
    ...[0, 72, 144, 216, 288].map((a) =>
      shape(oval(100 + Math.cos(((a - 90) * Math.PI) / 180) * 10, 25 + Math.sin(((a - 90) * Math.PI) / 180) * 10, 8), '#FF6FA5', INK, 4),
    ),
    flat(oval(100, 25, 6), '#FFD23F'),
  ],
}));
figure('avocado', 'Avocado', ['#4E8A3E', '#5C4A7A'], (c) => ({
  noBody: 1,
  back: [],
  head: [
    shape('M100 16C128 16 136 44 144 76C152 104 172 118 172 150C172 184 140 200 100 200C60 200 28 184 28 150C28 118 48 104 56 76C64 44 72 16 100 16Z', c),
    flat('M100 29C120 29 125 52 132 80C139 108 158 124 158 150C158 176 132 187 100 187C68 187 42 176 42 150C42 124 61 108 68 80C75 52 80 29 100 29Z', '#E6EE9C'),
    shape(oval(100, 160, 23, 22), '#A8693B', INK, 5),
    flat(oval(92, 152, 6, 4, -30), '#D19A66'),
  ],
  front: [],
  face: { y: 82, gap: 19, r: 13, my: 112, mw: 17 },
  hat: { y: 32, s: 0.78 },
}));
figure('toast', 'Toast', ['#C98645', '#8A5A3A'], (c) => ({
  noBody: 1,
  back: [],
  head: [
    shape('M50 34C74 26 126 26 150 34C178 44 178 78 158 88V178Q158 188 148 188H52Q42 188 42 178V88C22 78 22 44 50 34Z', c),
    flat('M56 46C78 39 122 39 144 46C162 54 162 72 146 80V168Q146 176 138 176H62Q54 176 54 168V80C38 72 38 54 56 46Z', '#FFE2A8'),
    ...[[68, 156], [130, 160], [134, 70], [64, 66], [104, 166]].map(([x, y]) => flat(oval(x, y, 3.5, 2.5), '#E8BC72')),
  ],
  front: [],
  face: { y: 100, gap: 27, r: 15, my: 134, mw: 20 },
  hat: { y: 40, s: 1 },
  deko: [shape('M76 30L112 22L128 44L90 54Z', '#FFE45C'), flat('M84 32L108 27L112 32L88 38Z', '#FFF6B8')],
}));
figure('pizza', 'Pizza', ['#F7BE45', '#F5E3B0'], (c) => ({
  noBody: 1,
  back: [],
  head: [
    shape('M30 62L100 198L170 62Z', c),
    shape(oval(100, 160, 11), '#D8402F', INK, 4),
    shape(oval(54, 82, 0.1), c, null, 0),
    flat(oval(72, 126, 5), '#D8402F'),
    shape('M26 66C14 48 26 32 42 34C70 20 130 20 158 34C174 32 186 48 174 66C160 74 152 66 140 68C112 60 88 60 60 68C48 66 40 74 26 66Z', '#D28A43'),
    flat('M44 44C74 32 126 32 156 44C130 38 70 38 44 44Z', '#EDB878'),
    ...[[60, 84, '#5FA34A'], [140, 88, '#5FA34A']].map(([x, y, f]) => flat(oval(x, y, 6, 3.5, 30), f)),
  ],
  front: [],
  face: { y: 94, gap: 24, r: 14, my: 126, mw: 18 },
  hat: { y: 36, s: 1 },
}));
figure('ananas', 'Ananas', ['#F6C038', '#FF9BB5'], (c) => ({
  noBody: 1,
  back: [
    ...mirror((X) => [
      shape(`M100 58C${X(20)} 46 ${X(44)} 40 ${X(56)} 18C${X(34)} 16 ${X(14)} 28 100 58Z`, '#3E9B55'),
      shape(`M100 58C${X(20)} 40 ${X(26)} 18 ${X(24)} 0C${X(8)} 8 ${X(-4)} 30 100 58Z`, '#57B865'),
    ]),
  ],
  head: [
    shape('M100 48C146 48 162 84 162 124C162 172 134 196 100 196C66 196 38 172 38 124C38 84 54 48 100 48Z', c),
    ...[[46, 90, 120, 188], [40, 128, 88, 188], [70, 58, 156, 150], [106, 54, 160, 108]].flatMap(([a, b, x, y]) => [line(`M${a} ${b}L${x} ${y}`, shade(c, 0.2), 4), line(`M${200 - a} ${b}L${200 - x} ${y}`, shade(c, 0.2), 4)]),
  ],
  front: [],
  face: { y: 108, gap: 26, r: 16, my: 142, mw: 20 },
  hat: { y: 58, s: 0.95 },
}));
figure('disco', 'Discokugel', ['#B9C4E6', '#FFC94D', '#FF8FC0'], (c) => {
  const R = 64;
  const cy = 104;
  const rows = 7;
  const cols = 9;
  const colors = [c, tint(c, 0.55), shade(c, 0.22), tint(c, 0.25), shade(c, 0.1), '#FFFFFF', mix(c, '#2ED3E6', 0.45), mix(c, '#FF5FA2', 0.35)];
  // Punkt auf der Kugel nach Breite und Länge
  const at = (lat, lon) => `${(100 + Math.cos(lat) * Math.sin(lon) * R).toFixed(1)} ${(cy + Math.sin(lat) * R).toFixed(1)}`;
  const mirrors = [];
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const a0 = -Math.PI / 2 + (r * Math.PI) / rows;
      const a1 = a0 + Math.PI / rows;
      const b0 = -Math.PI / 2 + (k * Math.PI) / cols;
      const b1 = b0 + Math.PI / cols;
      const color = colors[(r * 5 + k * 3 + ((r * k) % 4)) % colors.length];
      mirrors.push(shape(`M${at(a0, b0)}L${at(a0, b1)}L${at(a1, b1)}L${at(a1, b0)}Z`, color, shade(c, 0.45), 1.6));
    }
  }
  return {
    back: [line('M100 46V8', INK, 6), shape(box(88, 30, 24, 14, 4), '#8C84B8', INK, 5)],
    head: [shape(oval(100, cy, R), c), ...mirrors, line(oval(100, cy, R), INK, 6)],
    front: [shape('M150 34L155 48L169 53L155 58L150 72L145 58L131 53L145 48Z', '#FFFFFF', INK, 4)],
    face: { y: 98, gap: 26, r: 16, my: 134, mw: 20, halo: 1 },
    hat: { y: 48, s: 0.95 },
    keepFront: 1,
  };
});
figure('zyklop', 'Zottel', ['#4FA8E0', '#E85D9A', '#F2A13A', '#6CC551'], (c) => {
  const fur = Array.from({ length: 44 }, (_, i) => {
    const a = (i / 44) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 ? 60 : 72;
    return `${(100 + Math.cos(a) * r).toFixed(1)} ${(106 + Math.sin(a) * r * 0.95).toFixed(1)}`;
  });
  return {
    back: mirror((X) => [shape(`M${X(30)} 58C${X(36)} 40 ${X(54)} 40 ${X(56)} 16C${X(74)} 36 ${X(70)} 62 ${X(54)} 76Z`, '#FFF0D0')]),
    head: [shape(`M${fur.join('L')}Z`, c), ...mirror((X) => [line(`M${X(46)} 120L${X(42)} 130M${X(36)} 134L${X(33)} 143`, shade(c, 0.3), 4)])],
    front: [],
    face: { y: 92, gap: 0, r: 25, my: 138, mw: 26, one: 1, teeth: 2 },
    hat: { y: 46, s: 0.95 },
  };
});
figure('schaedel', 'Knochenkopf', ['#FFF7E4', '#C8F0D8', '#FFC2D6'], (c) => ({
  back: [],
  head: [
    shape('M100 30C148 30 170 62 168 98C167 118 156 126 150 132V152Q150 168 134 168H66Q50 168 50 152V132C44 126 33 118 32 98C30 62 52 30 100 30Z', c),
    ...mirror((X) => [flat(oval(X(30), 100, 23, 24), '#2B2740')]),
    line('M126 40L120 54L130 60L124 72', shade(c, 0.35), 4),
    ...mirror((X) => [flat(`M${X(2)} 130L${X(9)} 130L${X(3)} 118Z`, '#2B2740')]),
  ],
  front: [],
  face: { y: 101, gap: 30, r: 12, my: 149, mw: 28, li: CREAM, skull: 1 },
  hat: { y: 44, s: 1 },
}));

// ---- Menschen ----
export const SKINS = ['#FFE0C7', '#F6C79C', '#DDA06E', '#B87848', '#8A5535', '#5E3A26'];
export const HAIR_COLORS = ['#2B2230', '#5B3826', '#A5642F', '#E8B84E', '#D9562F', '#B9B6C4', '#FF6FA5', '#4FC3D9'];
export const HAIR = {
  kurz: 'Kurz',
  seite: 'Scheitel',
  locken: 'Locken',
  lang: 'Lang',
  dutt: 'Dutt',
  bob: 'Bob',
  zoepfe: 'Zöpfe',
  afro: 'Afro',
  stachel: 'Stacheln',
  iro: 'Iro',
  glatze: 'Glatze',
  tuch: 'Tuch',
};
export const BEARDS = { ohne: 'Ohne', stoppel: 'Stoppeln', schnauz: 'Schnauzer', voll: 'Vollbart', ziege: 'Spitzbart' };
/** hairHat: Frisur, die bei Hüten und Kopfhörern zählt. @param {{skin:number, hair:string, hc:number, beard:string}} h */
export function human(h) {
  const skin = SKINS[h.skin];
  const hair = HAIR_COLORS[h.hc];
  const shine = tint(hair, 0.22);
  const back = []; // hinter dem Kopf
  const top = []; // Haare vor dem Kopf
  const beard = [];
  const cap = 'M50 100C44 56 68 38 100 38C132 38 156 56 150 100C144 92 144 82 138 74C120 80 84 78 66 70C58 80 56 90 50 100Z';
  switch (h.hair) {
    case 'kurz':
      top.push(shape(cap, hair), line('M78 52Q92 46 106 48', shine, 6));
      break;
    case 'seite':
      top.push(
        shape('M50 102C40 52 72 30 108 34C146 36 158 66 150 102C146 90 142 82 136 76C110 80 84 72 72 58C70 76 58 84 50 102Z', hair),
        line('M90 46Q112 40 130 54', shine, 6),
      );
      break;
    case 'locken':
      top.push(
        ...[[54, 86, 15], [146, 86, 15], [58, 62, 17], [142, 62, 17], [78, 46, 18], [122, 46, 18], [100, 40, 18]].map(([x, y, r]) => shape(oval(x, y, r), hair)),
        flat('M58 76C70 50 130 50 142 76C126 66 74 66 58 76Z', hair),
        ...[[78, 44], [102, 37], [124, 45]].map(([x, y]) => line(`M${x - 6} ${y}Q${x} ${y - 7} ${x + 6} ${y}`, shine, 4)),
      );
      break;
    case 'lang':
      back.push(shape('M46 90C40 40 70 30 100 30C130 30 160 40 154 90C156 130 166 150 158 178H42C34 150 44 130 46 90Z', hair));
      top.push(shape('M52 104C46 58 70 38 100 38C130 38 154 58 148 104C146 84 128 66 100 58C72 66 54 84 52 104Z', hair), line('M70 58Q82 48 94 46', shine, 6));
      break;
    case 'dutt':
      back.push(shape(oval(100, 24, 21), hair), line('M90 18Q98 10 108 16', shine, 5));
      top.push(shape('M52 100C46 56 70 38 100 38C130 38 154 56 148 100C144 76 128 62 100 62C72 62 56 76 52 100Z', hair));
      break;
    case 'bob':
      back.push(shape('M44 92C38 46 68 32 100 32C132 32 162 46 156 92C158 118 158 128 152 142H48C42 128 42 118 44 92Z', hair));
      top.push(shape('M52 90C48 54 70 38 100 38C130 38 152 54 148 90C146 84 146 82 144 80H56C54 82 54 84 52 90Z', hair), line('M72 54Q86 46 100 46', shine, 6));
      break;
    case 'zoepfe':
      back.push(
        ...mirror((X) => [
          shape(`M${X(48)} 84C${X(78)} 80 ${X(84)} 112 ${X(72)} 134C${X(60)} 128 ${X(52)} 112 ${X(46)} 100Z`, hair),
          shape(oval(X(52), 92, 7), '#FFD23F', INK, 4),
        ]),
      );
      top.push(shape('M52 98C46 56 70 38 100 38C130 38 154 56 148 98C142 80 126 70 100 48C74 70 58 80 52 98Z', hair));
      break;
    case 'afro':
      back.push(shape(oval(100, 74, 68, 60), hair), flat(oval(64, 40, 15, 8, -35), shine));
      top.push(flat('M56 90C58 62 78 56 100 56C122 56 142 62 144 90C132 72 68 72 56 90Z', hair));
      break;
    case 'stachel':
      top.push(
        shape('M50 100L38 74L56 72L46 44L70 52L74 22L94 42L108 16L118 42L142 26L138 52L160 50L146 74L160 80L150 100C142 78 124 70 100 70C76 70 58 78 50 100Z', hair),
      );
      break;
    case 'iro':
      top.push(shape('M84 66C74 40 80 14 100 2C120 14 126 40 116 66C108 58 92 58 84 66Z', hair), line('M100 18V46', shine, 6));
      break;
    case 'glatze':
      top.push(flat(oval(76, 62, 12, 6, -35), tint(skin, 0.55)));
      break;
    case 'tuch':
      back.push(shape('M42 96C36 46 66 28 100 28C134 28 164 46 158 96C160 130 170 150 162 182H38C30 150 40 130 42 96Z', hair));
      break;
  }
  const mask = h.hair === 'tuch';
  if (h.beard === 'stoppel')
    beard.push(flat('M54 118C64 126 76 124 82 128H118C124 124 136 126 146 118C142 146 124 162 100 162C76 162 58 146 54 118Z', mix(skin, hair, 0.28)));
  if (h.beard === 'voll') beard.push(shape('M50 104C58 124 72 122 84 124H116C128 122 142 124 150 104C154 150 130 174 100 174C70 174 46 150 50 104Z', hair));
  if (h.beard === 'ziege') beard.push(shape('M84 150C92 146 108 146 116 150C114 168 106 176 100 180C94 176 86 168 84 150Z', hair, INK, 5));
  if (h.beard === 'voll' || h.beard === 'schnauz')
    beard.push(
      shape('M100 126C90 120 76 124 68 136C82 140 94 138 100 133C106 138 118 140 132 136C124 124 110 120 100 126Z', h.beard === 'voll' ? shade(hair, 0.2) : hair, INK, 4),
    );
  return {
    back: [...back, shape('M84 140H116V178H84Z', shade(skin, 0.14))],
    head: [
      ...(mask ? [] : mirror((X) => [shape(oval(X(50), 106, 11, 14), skin)])),
      shape('M100 46C136 46 152 72 150 104C148 142 126 164 100 164C74 164 52 142 50 104C48 72 64 46 100 46Z', skin),
      ...mirror((X) => [flat(oval(X(33), 126, 9, 6), mix(skin, '#FF5F7A', 0.35))]),
      ...beard.slice(0, h.beard === 'voll' ? 1 : 9),
      ...(mask
        ? [
            shape(
              'M46 104C42 58 70 36 100 36C130 36 158 58 154 104C150 150 128 170 100 176C72 170 50 150 46 104ZM60 104C62 142 80 158 100 158C120 158 138 142 140 104C138 74 124 66 100 66C76 66 62 74 60 104Z',
              hair,
            ),
          ]
        : top),
    ],
    front: [line('M96 118Q100 123 105 118', shade(skin, 0.42), 5), ...(h.beard === 'voll' ? beard.slice(1) : [])],
    face: { y: 98, gap: 23, r: 13, my: h.beard === 'voll' ? 148 : 140, mw: 18, brow: h.hair === 'glatze' || mask ? shade(skin, 0.6) : shade(hair, 0.25), li: INK },
    hat: { y: 56, s: 0.96 },
    hairHat: h.hair,
  };
}

// ---- Passform ----
// [halbe Breite am Ohr, Ohrhöhe, Scheitel, halbe Breite auf Augenhöhe] – für Kopfhörer, Bügel und Bänder.
export const FIT = {
  fuchs: [65, 104, 44, 63], katze: [66, 110, 51, 65],
  waschbaer: [66, 114, 45, 65], frosch: [68, 114, 36, 62],
  panda: [66, 108, 49, 66], hai: [61, 110, 25, 58],
  flamingo: [54, 90, 41, 52], oktopus: [60, 98, 25, 59],
  pinguin: [66, 106, 35, 64], dackel: [66, 100, 41, 52],
  huhn: [58, 106, 43, 56], faultier: [66, 110, 37, 67],
  einhorn: [49, 102, 46, 48], robo: [68, 107, 40, 64],
  alien: [65, 104, 41, 65], geist: [64, 102, 27, 62],
  kaktus: [48, 94, 31, 47], avocado: [48, 88, 17, 44],
  toast: [59, 106, 30, 57], pizza: [74, 58, 24, 53],
  ananas: [62, 118, 49, 59], disco: [65, 106, 41, 62],
  zyklop: [66, 106, 40, 62], schaedel: [66, 98, 31, 67],
};
/** Scheitel je Frisur (für den Kopfhörerbügel). */
export const HAIR_TOP = { kurz: 38, seite: 34, locken: 24, lang: 31, dutt: 39, bob: 33, zoepfe: 39, afro: 16, stachel: 36, iro: 47, glatze: 47, tuch: 29 };

// ---- Gesicht: Augen und Mund nach Stimmung ----
export const LOOKS = { wach: 'Wach', cool: 'Lässig', frech: 'Frech', grimmig: 'Grimmig', froh: 'Froh', verliebt: 'Verknallt' };

const heartPath = (x, y, k) =>
  `M${x} ${y + 12 * k}C${x - 22 * k} ${y - 2 * k} ${x - 12 * k} ${y - 17 * k} ${x} ${y - 6 * k}C${x + 12 * k} ${y - 17 * k} ${x + 22 * k} ${y - 2 * k} ${x} ${y + 12 * k}Z`;

/**
 * Augen. Der gewählte Blick (look) gilt nur in normaler Stimmung.
 * @param {object} f Ankerpunkte (face) @param {string} lid Farbe der Augenlider
 * @param {boolean} onlyThird eine blickdichte Brille verdeckt die normalen Augen
 */
export function eyes(f, mood, look, lid, onlyThird) {
  const out = [];
  const calm = mood === 'normal' ? look : ''; // Blick, solange nichts passiert
  const lash = f.halo ? CREAM : f.li || INK; // Strichfarbe geschlossener Augen
  const w = Math.max(5, f.r * 0.4);
  const xs = f.one ? [100] : [100 - f.gap, 100 + f.gap];
  const all = [...(onlyThird ? [] : xs.map((x, i) => [x, f.y, f.r, i])), ...(f.third ? [[100, f.y - f.r * 2, f.r * 0.86, 2]] : [])];
  for (const [x, y, q, i] of all) {
    const s = i === 0 && !f.one ? -1 : 1; // außen: links −1, rechts +1
    if (f.halo) out.push(flat(oval(x, y, q * 1.35), INK));
    if (mood === 'jubel' || calm === 'froh' || (calm === 'frech' && i === 1)) { // zugekniffen: ∩
      out.push(line(`M${x - q * 0.85} ${y + q * 0.35}Q${x} ${y - q * 1.1} ${x + q * 0.85} ${y + q * 0.35}`, lash, w));
      continue;
    }
    if (mood === 'autsch') { // > < (ein einzelnes Auge: ×)
      const d = -s * q * 0.7;
      const k = q * 0.6;
      const cross = `M${x - k} ${y - k}L${x + k} ${y + k}M${x + k} ${y - k}L${x - k} ${y + k}`;
      out.push(line(f.one ? cross : `M${x - d} ${y - q * 0.65}L${x + d} ${y}L${x - d} ${y + q * 0.65}`, lash, w));
      continue;
    }
    if (calm === 'verliebt') {
      out.push(shape(heartPath(x, y, q / 12), '#FF4F7B', INK, 4));
      continue;
    }
    out.push(shape(oval(x, y, q, q * 1.08), f.scl || WHITE, INK, 5));
    let [dx, dy] = [f.one ? 0 : -s * q * 0.14, q * 0.06];
    if (mood === 'dran') [dx, dy] = [q * 0.28, -q * 0.32]; // schaut nach oben
    else if (calm === 'cool') [dx, dy] = [q * 0.25, q * 0.2];
    out.push(flat(oval(x + dx, y + dy, q * 0.52, q * 0.58), INK), flat(oval(x + dx - q * 0.16, y + dy - q * 0.2, q * 0.17), '#fff'));
    if (calm === 'cool') out.push(shape(`M${x - q} ${y - 1}A${q} ${q * 1.08} 0 0 1 ${x + q} ${y - 1}Z`, lid, INK, 5));
    if (calm === 'grimmig') {
      const brow = f.li && f.li !== INK && !f.robo ? CREAM : INK;
      out.push(f.one
        ? line(`M${x - q * 1.1} ${y - q * 0.75}H${x + q * 1.1}`, INK, w * 1.5)
        : line(`M${x + s * q * 1.1} ${y - q * 1.25}L${x - s * q * 0.95} ${y - q * 0.55}`, brow, w * 1.35));
    } else if (f.brow) {
      const lift = mood === 'dran' ? 2.3 : 2;
      out.push(line(`M${x - q * 0.8} ${y - q * 1.55}Q${x} ${y - q * lift} ${x + q * 0.8} ${y - q * 1.55}`, f.brow, 5.5));
    }
  }
  return out;
}

/** Offener Mund mit Zunge oder Zähnen, h = Höhe. */
function openMouth(f, h) {
  const { my: y, mw: m } = f;
  const x = 100;
  const d = `M${x - m} ${y - 3}Q${x} ${y + 1} ${x + m} ${y - 3}Q${x + m * 0.8} ${y + h} ${x} ${y + h}Q${x - m * 0.8} ${y + h} ${x - m} ${y - 3}Z`;
  if (f.robo) return [shape(d, f.li, f.li, 4.5)];
  const out = [shape(d, '#7A1F3D', INK, 4.5)];
  if (f.teeth || f.skull) {
    const n = f.teeth === 2 ? 3 : 5;
    const s = (2 * m * 0.86) / n;
    for (let i = 0; i < n; i++) {
      const a = x - m * 0.86 + i * s;
      out.push(flat(`M${a} ${y - 1}L${a + s / 2} ${y + h * 0.5}L${a + s} ${y - 1}Z`, '#fff'));
    }
  } else {
    const [l, r, t] = [x - m * 0.55, x + m * 0.55, y + h * 0.75];
    out.push(flat(`M${l} ${t}Q${x} ${y + h * 0.35} ${r} ${t}Q${x} ${y + h * 1.05} ${l} ${t}Z`, '#FF7F98'));
  }
  return out;
}

export function mouth(f, mood, look) {
  if (f.noMouth) return [];
  const { my: y, mw: w } = f;
  const x = 100;
  const lip = f.robo ? f.li : INK;
  const curve = (h) => line(`M${x - w} ${y}Q${x} ${y + h} ${x + w} ${y}`, lip, 5.5);
  if (f.skull && mood !== 'jubel') { // zusammengebissene Zähne
    return [line(`M${x - w} ${y}H${x + w}`, INK, 5), ...[-0.6, -0.2, 0.2, 0.6].map((k) => line(`M${x + k * w} ${y - 7}V${y + 7}`, INK, 4))];
  }
  if (mood === 'jubel') return openMouth(f, Math.max(15, w * 0.95));
  if (mood === 'autsch') { // Schlangenlinie
    return [line(`M${x - w} ${y + 4}Q${x - w * 0.66} ${y - 6} ${x - w * 0.33} ${y + 3}T${x + w * 0.33} ${y + 3}T${x + w} ${y + 2}`, lip, 5.5)];
  }
  if (mood === 'dran') return [shape(oval(x + 2, y + 3, Math.min(8, w * 0.4), Math.min(9, w * 0.48)), f.robo ? lip : '#7A1F3D', lip, 4.5)]; // „oh“
  if (look === 'frech') {
    const t = y + w * 0.36;
    const tongue = `M${x + w * 0.05} ${t}Q${x + w * 0.1} ${t + 15} ${x + w * 0.42} ${t + 12}Q${x + w * 0.72} ${y + w * 0.3 + 6} ${x + w * 0.62} ${y + w * 0.24}Z`;
    return [curve(w * 0.75), ...(f.robo ? [] : [shape(tongue, '#FF7F98', INK, 4)])];
  }
  if (look === 'grimmig') return [curve(-w * 0.55)];
  if (look === 'cool') return [line(`M${x - w * 0.8} ${y + 2}Q${x + w * 0.3} ${y + w * 0.45} ${x + w} ${y - 4}`, lip, 5.5)];
  if (f.teeth || look === 'froh' || look === 'verliebt') return openMouth(f, Math.max(11, w * 0.62));
  return [curve(w * 0.75)];
}

// ---- Kopfbedeckungen (Ursprung: Haaransatz, y nach unten) ----
export const HATS = {
  ohne: 'Ohne',
  party: 'Partyhut',
  krone: 'Krone',
  cap: 'Cap',
  muetze: 'Mütze',
  zylinder: 'Zylinder',
  cowboy: 'Cowboy',
  kopfhoerer: 'Kopfhörer',
  koch: 'Kochmütze',
  zauber: 'Zauberhut',
  wikinger: 'Wikinger',
  bluete: 'Blumen',
};
/** Je Hut die Ebenen; c = Spielerfarbe. Kopfhörer: siehe headphones(). */
export const HAT_ART = {
  party: (c) => [
    shape('M-30 4L6 -66L38 -2Q4 16 -30 4Z', c),
    flat('M-15 -25L-6 -42Q8 -34 18 -40L25 -25Q6 -14 -15 -25Z', '#fff'),
    shape(oval(6, -66, 10), '#FFD23F', INK, 5),
  ],
  krone: () => [
    shape('M-42 6L-50 -44L-24 -22L0 -56L24 -22L50 -44L42 6Q0 16 -42 6Z', '#FFD23F'),
    ...[[-24, -4, '#E8473F'], [0, -2, '#2ED3E6'], [24, -4, '#E8473F']].map(([x, y, f]) => shape(oval(x, y, 5), f, INK, 3)),
  ],
  cap: (c) => [
    shape('M-50 6C-52 -34 -28 -48 0 -48C28 -48 52 -34 50 6Z', c),
    line('M0 -46V0', shade(c, 0.3), 4),
    flat(oval(0, -48, 6, 4), shade(c, 0.3)),
    shape('M-58 4C-30 -10 30 -10 58 4C62 22 40 14 0 14C-40 14 -62 22 -58 4Z', shade(c, 0.28)),
    shape(oval(0, -20, 13), WHITE, INK, 4),
    flat('M0 -29L3 -23L10 -22L5 -17L6 -11L0 -14L-6 -11L-5 -17L-10 -22L-3 -23Z', c),
  ],
  muetze: (c) => [
    shape('M-52 0C-52 -44 -26 -54 0 -54C26 -54 52 -44 52 0Z', c),
    ...[-26, 0, 26].map((x) => line(`M${x} -44V-10`, shade(c, 0.2), 5)),
    shape(box(-58, -12, 116, 24, 10), tint(c, 0.5)),
    shape(oval(0, -60, 14), WHITE),
  ],
  zylinder: () => [
    shape('M-34 0L-40 -68Q0 -78 40 -68L34 0Z', '#2B2740'),
    shape('M-35 -8L-37 -24Q0 -18 37 -24L35 -8Z', '#E8473F', INK, 4),
    shape('M-66 4C-40 -8 40 -8 66 4C60 20 -60 20 -66 4Z', '#2B2740'),
    line('M-24 -58L-22 -34', '#6A6390', 6),
  ],
  cowboy: () => [
    shape('M-38 0C-44 -40 -28 -58 -12 -50Q0 -42 12 -50C28 -58 44 -40 38 0Z', '#B5713D'),
    shape('M-37 -4L-38 -18Q0 -10 38 -18L37 -4Z', '#5B3826', INK, 4),
    shape('M-82 -14C-70 6 -40 -4 0 -4C40 -4 70 6 82 -14C84 18 40 18 0 18C-40 18 -84 18 -82 -14Z', '#C98349'),
  ],
  koch: () => [
    shape('M-40 0V-24C-68 -30 -58 -66 -30 -58C-20 -78 20 -78 30 -58C58 -66 68 -30 40 -24V0Z', WHITE),
    line('M-18 -28V-14M18 -28V-14', '#C9C3DA', 5),
    shape('M-42 -10Q0 0 42 -10V6Q0 16 -42 6Z', WHITE),
  ],
  zauber: () => [
    shape('M-36 0L2 -84L22 -62L14 -56L36 0Z', '#5A4BC2'),
    ...[[-8, -22], [10, -36], [12, -12]].map(([x, y]) =>
      flat(`M${x} ${y - 7}L${x + 2} ${y - 2}L${x + 7} ${y}L${x + 2} ${y + 2}L${x} ${y + 7}L${x - 2} ${y + 2}L${x - 7} ${y}L${x - 2} ${y - 2}Z`, '#FFD23F'),
    ),
    shape('M-66 4C-40 -10 40 -10 66 4C56 20 -56 20 -66 4Z', '#6E5EDB'),
  ],
  wikinger: () => [
    ...[-1, 1].map((s) => shape(`M${s * 42} -14C${s * 66} -10 ${s * 70} -38 ${s * 62} -58C${s * 90} -40 ${s * 88} 8 ${s * 44} 8Z`, '#FFF0D0')),
    shape('M-52 8C-52 -34 -28 -50 0 -50C28 -50 52 -34 52 8Z', '#A9B4CC'),
    shape('M-8 -49H8V8H-8Z', '#D9A441', INK, 4),
    shape('M-56 -4Q0 6 56 -4V12Q0 22 -56 12Z', '#D9A441'),
  ],
  bluete: () => [
    line('M-54 14Q0 -22 54 14', INK, 13),
    line('M-54 14Q0 -22 54 14', '#57B865', 5),
    ...[[-46, 8, '#FFD23F'], [-24, -4, '#FF6FA5'], [0, -9, '#FFFDF7'], [24, -4, '#7ED6E8'], [46, 8, '#FF8A4A']].flatMap(([x, y, f]) => [
      ...[0, 72, 144, 216, 288].map((a) => shape(oval(x + Math.cos(a / 57.3) * 7, y + Math.sin(a / 57.3) * 7, 6), f, INK, 3)),
      flat(oval(x, y, 5), f === '#FFD23F' ? '#D2714A' : '#FFC22E'),
    ]),
  ],
};

/**
 * Kopfhörer folgen dem Kopf: Bügel von Ohr zu Ohr über den Scheitel, Muscheln genau auf Ohrhöhe.
 * @param {number[]} fit Passform der Figur (FIT) @returns {{band:object[], cups:object[]}} der Bügel liegt unter, die Muscheln über dem Gesicht
 */
export function headphones([ex, ey, top], c) {
  const cy = +(ey - 8 + (top + 1 - ey + 8) / 0.75).toFixed(1);
  const d = `M${100 - ex} ${ey - 8}C${100 - ex} ${cy} ${100 + ex} ${cy} ${100 + ex} ${ey - 8}`;
  return {
    band: [line(d, INK, 19), line(d, CREAM, 9)],
    cups: [-1, 1].flatMap((s) => [shape(box(100 + s * (ex + 3) - 12, ey - 20, 24, 40, 11), '#3A3560'), flat(box(100 + s * (ex + 5) - 4, ey - 12, 8, 24, 4), c)]),
  };
}

// ---- Brillen ----
export const GLASSES = {
  ohne: 'Ohne', sonne: 'Sonnenbrille', rund: 'Nickelbrille', herz: 'Herzbrille', pixel: 'Pixelbrille', stern: 'Sternbrille', klappe: 'Augenklappe', nase: 'Nasenbrille',
};
/** Durch diese Brillen sieht man die Augen nicht. */
export const OPAQUE_GLASSES = ['sonne', 'herz', 'pixel', 'stern'];

function starPath(x, y, q) {
  const points = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const k = i % 2 ? q * 0.55 : q;
    return `${(x + Math.cos(a) * k).toFixed(1)} ${(y + Math.sin(a) * k).toFixed(1)}`;
  });
  return `M${points.join('L')}Z`;
}

/** Pixelbrille für ein großes Auge: ein Block mit Treppenkante. */
function monoPixels(y, r) {
  const u = r / 3;
  const steps = `M${100 - 4 * u} ${y - 3 * u}H${100 + 4 * u}V${y + u}H${100 + 3 * u}V${y + 2 * u}H${100 + 2 * u}V${y + 3 * u}H${100 - 2 * u}V${y + 2 * u}H${100 - 3 * u}V${y + u}H${100 - 4 * u}Z`;
  return [shape(steps, INK, INK, 4), flat(`M${100 - 2 * u} ${y - 2 * u}h${u}v${u}h${-u}ZM${100 - u} ${y - u}h${u}v${u}h${-u}Z`, '#fff')];
}

function pixels(L, R, y, r) {
  const u = r / 3;
  const a = L - r - u;
  const b = R + r + u;
  const right = `M${a} ${y - 2 * u}H${b}V${y - u}H${b - u}V${y + u}H${b - 2 * u}V${y + 2 * u}H${R - r * 0.55}V${y + u}H${R - r * 0.55 - u}V${y - u}`;
  const left = `H${L + r * 0.55 + u}V${y + u}H${L + r * 0.55}V${y + 2 * u}H${a + 2 * u}V${y + u}H${a + u}V${y - u}H${a}Z`;
  return [shape(right + left, INK, INK, 4), ...[L, R].map((x) => flat(`M${x - u} ${y - u}h${u}v${u}h${-u}ZM${x} ${y}h${u}v${u}h${-u}Z`, '#fff'))];
}

/** @param {object} f Ankerpunkte (face) @param {string} c Spielerfarbe @param {number} hw halbe Kopfbreite auf Augenhöhe (Bügel, Band) */
export function glasses(id, f, c, hw) {
  const { one, y } = f;
  const gap = one ? 0 : f.gap;
  const r = one ? f.r + 3 : Math.max(15, gap * 0.76);
  const L = 100 - gap;
  const R = 100 + gap;
  const xs = one ? [100] : [L, R];
  const temples = line(`M${L - r} ${y - 4}L${Math.min(L - r - 2, 100 - hw)} ${y - 7}M${R + r} ${y - 4}L${Math.max(R + r + 2, 100 + hw)} ${y - 7}`, INK, 6);
  switch (id) {
    case 'sonne':
      return [temples, line(`M${L} ${y - r * 0.6}H${R}`, INK, 8), ...xs.flatMap((x) => [
        shape(`M${x - r} ${y - r * 0.7}H${x + r}Q${x + r} ${y + r * 0.85} ${x} ${y + r * 0.85}Q${x - r} ${y + r * 0.85} ${x - r} ${y - r * 0.7}Z`, '#26223C'),
        line(`M${x - r * 0.5} ${y - r * 0.2}L${x - r * 0.1} ${y - r * 0.4}`, '#fff', 4.5),
      ])];
    case 'rund':
      return [temples, ...(one ? [] : [line(`M${L + r} ${y}Q100 ${y - 7} ${R - r} ${y}`, '#C98A1E', 5)]),
        ...xs.flatMap((x) => [line(oval(x, y, r + 3), INK, 9), line(oval(x, y, r + 3), '#FFD23F', 4)])];
    case 'herz':
      return [temples, line(`M${L} ${y - 6}H${R}`, INK, 7), ...xs.flatMap((x) => {
        const k = r / 11;
        const heart = `M${x} ${y + 14 * k}C${x - 26 * k} ${y - 2 * k} ${x - 13 * k} ${y - 19 * k} ${x} ${y - 7 * k}C${x + 13 * k} ${y - 19 * k} ${x + 26 * k} ${y - 2 * k} ${x} ${y + 14 * k}Z`;
        return [shape(heart, '#FF4F7B'), line(`M${x - r * 0.75} ${y - r * 0.3}L${x - r * 0.45} ${y - r * 0.65}`, '#fff', 4.5)];
      })];
    case 'pixel':
      return one ? [temples, ...monoPixels(y, r)] : pixels(L, R, y, r);
    case 'stern':
      return [temples, line(`M${L} ${y}H${R}`, INK, 7), ...xs.flatMap((x) => [shape(starPath(x, y, r * 1.45), c), flat(starPath(x, y, r * 0.75), '#26223C')])];
    case 'klappe': {
      const k = one ? r * 1.12 : r;
      const from = f.strap ?? y - k * 0.8;
      const to = f.strap ? y - k * 0.2 : y - k * 0.35;
      const patch = `M${R - k * 1.05} ${y - k * 0.8}L${R + k * 1.05} ${y - k * 0.6}Q${R + k * 0.85} ${y + k * 1.15} ${R} ${y + k * 1.1}Q${R - k * 0.9} ${y + k * 0.9} ${R - k * 1.05} ${y - k * 0.8}Z`;
      return [line(`M${100 - hw} ${from}L${100 + hw} ${to}`, INK, 6), shape(patch, '#26223C')];
    }
    case 'nase': {
      const n = one ? y + r - 4 : y;
      const nose = `M92 ${n + 2}C90 ${n + 16} 82 ${n + 24} 88 ${n + 34}Q100 ${n + 42} 112 ${n + 34}C118 ${n + 24} 110 ${n + 16} 108 ${n + 2}Z`;
      const moustache = `M100 ${n + 38}C88 ${n + 32} 74 ${n + 38} 66 ${n + 50}C82 ${n + 54} 94 ${n + 50} 100 ${n + 46}C106 ${n + 50} 118 ${n + 54} 134 ${n + 50}C126 ${n + 38} 112 ${n + 32} 100 ${n + 38}Z`;
      return [temples, ...(one ? [] : [line(`M${L + r} ${y}H${R - r}`, INK, 7)]), ...xs.map((x) => line(oval(x, y, r + 2), INK, 8)),
        shape(nose, '#FFC29A', INK, 5), shape(moustache, '#2B2230', INK, 4)];
    }
    default:
      return [];
  }
}
