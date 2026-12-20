// Haubenalarm – die vier Pfeif-Töne: Farben und gezeichnete Notenzeichen (statt Unicode-Glyphen,
// die je nach Schrift fehlen oder anders aussehen). Gemeinsam für TV und Handy.

/** Satte Bastel-Farben der vier Töne (tief → hoch) */
export const NOTE_COLORS = ['#E8473F', '#FFD23F', '#3FBF7F', '#4FA8F0'];

const HEAD = (x, y) => `<ellipse cx="${x}" cy="${y}" rx="10.5" ry="7.5" transform="rotate(-22 ${x} ${y})"/>`;
const SHAPES = [
  // Achtelnote mit Fähnchen
  `${HEAD(24, 48)}<rect x="30" y="10" width="5" height="38" rx="2"/><path d="M35 10c2 9 14 11 13 24c-1-7-7-10-13-11z"/>`,
  // zwei Achtel mit Balken
  `${HEAD(16, 50)}${HEAD(44, 44)}<rect x="22" y="16" width="5" height="34" rx="2"/><rect x="50" y="10" width="5" height="34" rx="2"/><path d="M22 16L55 9v9L22 25z"/>`,
  // Viertelnote
  `${HEAD(28, 48)}<rect x="34" y="8" width="5" height="40" rx="2"/>`,
  // zwei Sechzehntel mit Doppelbalken
  `${HEAD(16, 50)}${HEAD(44, 44)}<rect x="22" y="16" width="5" height="34" rx="2"/><rect x="50" y="10" width="5" height="34" rx="2"/><path d="M22 14L55 7v8L22 22zM22 27L55 20v8L22 35z"/>`,
];

/** Notenzeichen i (0–3) als SVG, Farbe über currentColor */
export function noteSvg(i, cls = 'note-ic') {
  return `<svg class="${cls}" viewBox="0 0 64 64" aria-hidden="true"><g fill="currentColor">${SHAPES[i] ?? SHAPES[0]}</g></svg>`;
}

/** Dasselbe Zeichen auf ein Canvas (z. B. über dem pfeifenden Sittich) */
const PATHS = new Map();
export function drawNote(g, i, x, y, size, color, ink = '#1B1630') {
  let p = PATHS.get(i);
  if (!p && typeof Path2D !== 'undefined') {
    // Notenköpfe als Ellipsen-Pfade, Hälse/Balken als Rechtecke – grob genug für ein kleines Symbol
    p = new Path2D();
    const heads = i === 1 || i === 3 ? [[16, 50], [44, 44]] : [[i === 2 ? 28 : 24, 48]];
    for (const [hx, hy] of heads) p.ellipse(hx, hy, 10.5, 7.5, -0.38, 0, Math.PI * 2);
    if (heads.length === 2) {
      p.rect(22, 16, 5, 34);
      p.rect(50, 10, 5, 34);
      const beam = (y0) => { p.moveTo(22, y0); p.lineTo(55, y0 - 7); p.lineTo(55, y0 + 1); p.lineTo(22, y0 + 8); p.closePath(); };
      if (i === 1) beam(16); else { beam(14); beam(27); }
    } else {
      const sx = i === 2 ? 34 : 30;
      p.rect(sx, 8, 5, 40);
      if (i === 0) { p.moveTo(35, 10); p.bezierCurveTo(37, 19, 49, 21, 48, 34); p.bezierCurveTo(47, 27, 41, 24, 35, 23); p.closePath(); }
    }
    PATHS.set(i, p);
  }
  if (!p) return;
  g.save();
  g.translate(x - size / 2, y - size / 2);
  g.scale(size / 64, size / 64);
  g.lineJoin = 'round';
  g.lineWidth = 7;
  g.strokeStyle = ink;
  g.stroke(p);
  g.fillStyle = color;
  g.fill(p);
  g.restore();
}
