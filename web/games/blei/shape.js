// Bleigießen – zufällige „gegossene“ Figur als SVG (TV und Handy, deterministisch aus einem Seed).
//
// Die Figur besteht aus vielen Kreisen (Kern, verzweigte Arme, Tropfen). Ein SVG-Filter lässt sie
// zu einer Fläche zusammenfließen („Goo“) und malt sie im Bastel-Stil: flache Metallfarbe, dunkle
// Schattenseite unten rechts, helle Glanzkante oben links, dicker Tintenrand und harter Schatten
// (versetzte Silhouette, nicht weichgezeichnet). Dazu ein paar Glanzpunkte auf den dicksten Stellen.
import { makeRng } from '../../shared/util.js';

/** Metallsorten: Grundfarbe fürs diffuse Licht, Glanzfarbe. */
export const METALS = [
  { key: 'zinn', label: 'Zinn', body: '#C9CDE4', dark: '#8A8FB4', shine: '#FFFFFF', warm: '#FFE2B0' },
  { key: 'gold', label: 'Gold', body: '#E8B84A', dark: '#A8741E', shine: '#FFF3C4', warm: '#FFF3C4' },
  { key: 'kupfer', label: 'Kupfer', body: '#D98A5F', dark: '#9C5236', shine: '#FFE0CC', warm: '#FFE0CC' },
];

/**
 * @returns {{ circles: [number, number, number][], metal: object }} Kreise (x, y, r) in 0…400
 */
export function makeShape(seed) {
  const rng = makeRng(seed);
  const rand = (a, b) => a + rng() * (b - a);
  const circles = [];
  // Kern: ein bis drei überlappende Klumpen
  const cores = 1 + Math.floor(rng() * 3);
  for (let i = 0; i < cores; i++) circles.push([rand(-30, 30), rand(-30, 30), rand(34, 62)]);
  // Arme: Zufallswege mit abnehmender Dicke, manchmal mit Verzweigung und Knubbel am Ende
  const arms = 3 + Math.floor(rng() * 4);
  const base = rng() * Math.PI * 2;
  const walk = (x, y, ang, steps, thick, depth) => {
    for (let s = 0; s < steps; s++) {
      ang += rand(-0.55, 0.55);
      const len = rand(14, 24);
      const nx = x + Math.cos(ang) * len;
      const ny = y + Math.sin(ang) * len;
      // dicht mit Kreisen füllen, damit der Arm durchgehend ist
      for (let k = 1; k <= 3; k++) circles.push([x + ((nx - x) * k) / 3, y + ((ny - y) * k) / 3, thick]);
      x = nx;
      y = ny;
      thick = Math.max(6, thick * rand(0.82, 0.97));
      if (depth < 1 && s > 1 && rng() < 0.18) walk(x, y, ang + (rng() < 0.5 ? 1 : -1) * rand(0.6, 1.2), Math.floor(steps * 0.6), thick * 0.8, depth + 1);
    }
    if (rng() < 0.45) circles.push([x, y, thick + rand(5, 14)]);
  };
  for (let i = 0; i < arms; i++) {
    const ang = base + (i / arms) * Math.PI * 2 + rand(-0.4, 0.4);
    walk(Math.cos(ang) * 30, Math.sin(ang) * 30, ang, 3 + Math.floor(rng() * 6), rand(14, 26), 0);
  }
  // abgesprungene Tropfen
  const drops = Math.floor(rng() * 4);
  for (let i = 0; i < drops; i++) {
    const a = rng() * Math.PI * 2;
    const d = rand(110, 170);
    circles.push([Math.cos(a) * d, Math.sin(a) * d, rand(6, 13)]);
  }
  // in den Rahmen 0…400 einpassen (mit Rand)
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y, r] of circles) {
    x0 = Math.min(x0, x - r);
    y0 = Math.min(y0, y - r);
    x1 = Math.max(x1, x + r);
    y1 = Math.max(y1, y + r);
  }
  const scale = 340 / Math.max(x1 - x0, y1 - y0);
  const ox = 200 - ((x0 + x1) / 2) * scale;
  const oy = 200 - ((y0 + y1) / 2) * scale;
  const fitted = circles.map(([x, y, r]) => [ox + x * scale, oy + y * scale, r * scale].map((v) => Math.round(v * 10) / 10));
  return { circles: fitted, metal: METALS[Math.floor(rng() * METALS.length)] };
}

let uid = 0;

/** Glanzpunkte: auf den drei dicksten Kreisen, oben links versetzt (Licht kommt von der Kerze links oben). */
function glints(circles) {
  return [...circles]
    .sort((a, b) => b[2] - a[2])
    .filter((c, i, all) => all.findIndex((o) => Math.hypot(o[0] - c[0], o[1] - c[1]) < o[2] * 0.9) === i)
    .slice(0, 3)
    .map(([x, y, r], i) => {
      const gx = (x - r * 0.38).toFixed(1);
      const gy = (y - r * 0.42).toFixed(1);
      const rx = Math.max(4, r * (i ? 0.16 : 0.22)).toFixed(1);
      const ry = Math.max(3, r * (i ? 0.1 : 0.13)).toFixed(1);
      return `<ellipse cx="${gx}" cy="${gy}" rx="${rx}" ry="${ry}" transform="rotate(-35 ${gx} ${gy})"/>`;
    })
    .join('');
}

/** Fertiges SVG (eigene Filter-ID je Aufruf, damit mehrere Figuren auf einer Seite gehen). */
export function shapeSvg(seed, { size = 400, cls = '' } = {}) {
  const { circles, metal } = makeShape(seed);
  const id = `blei-${++uid}`;
  const blobs = circles.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('');
  return `<svg class="blei-svg ${cls}" viewBox="0 0 400 400" width="${size}" height="${size}" role="img" aria-label="gegossene Figur">
  <defs><filter id="${id}" x="-8%" y="-8%" width="120%" height="124%" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceAlpha" stdDeviation="7" result="b"/>
    <feColorMatrix in="b" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 30 -13" result="goo"/>
    <feMorphology in="goo" operator="dilate" radius="5" result="rim"/>
    <feOffset in="rim" dx="9" dy="13" result="drop"/>
    <feFlood flood-color="#0E0C22"/><feComposite in2="drop" operator="in" result="shadow"/>
    <feFlood flood-color="#1B1630"/><feComposite in2="rim" operator="in" result="ink"/>
    <feFlood flood-color="${metal.body}"/><feComposite in2="goo" operator="in" result="body"/>
    <feOffset in="goo" dx="-10" dy="-13" result="up"/>
    <feComposite in="goo" in2="up" operator="out" result="lowside"/>
    <feFlood flood-color="${metal.dark}"/><feComposite in2="lowside" operator="in" result="shade"/>
    <feMorphology in="goo" operator="erode" radius="4" result="inner"/>
    <feOffset in="inner" dx="7" dy="9" result="down"/>
    <feComposite in="inner" in2="down" operator="out" result="edge"/>
    <feFlood flood-color="${metal.shine}"/><feComposite in2="edge" operator="in" result="shine"/>
    <feMerge><feMergeNode in="shadow"/><feMergeNode in="ink"/><feMergeNode in="body"/><feMergeNode in="shade"/><feMergeNode in="shine"/></feMerge>
  </filter></defs>
  <g filter="url(#${id})">${blobs}</g>
  <g fill="${metal.shine}" stroke="#1B1630" stroke-width="2.5">${glints(circles)}</g>
</svg>`;
}
