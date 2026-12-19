// Bleigießen – zufällige „gegossene“ Figur als SVG (TV und Handy, deterministisch aus einem Seed).
//
// Die Figur besteht aus vielen Kreisen (Kern, verzweigte Arme, Tropfen). Ein SVG-Filter lässt sie
// zu einer Fläche zusammenfließen („Goo“) und beleuchtet sie metallisch.
import { makeRng } from '../../shared/util.js';

/** Metallsorten: Grundfarbe fürs diffuse Licht, Glanzfarbe. */
export const METALS = [
  { key: 'zinn', label: 'Zinn', body: '#c9cfda', shine: '#ffffff' },
  { key: 'gold', label: 'Gold', body: '#e8b84a', shine: '#fff3c4' },
  { key: 'kupfer', label: 'Kupfer', body: '#d98a5f', shine: '#ffe0cc' },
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

/** Fertiges SVG (eigene Filter-ID je Aufruf, damit mehrere Figuren auf einer Seite gehen). */
export function shapeSvg(seed, { size = 400, cls = '' } = {}) {
  const { circles, metal } = makeShape(seed);
  const id = `blei-${++uid}`;
  return `<svg class="blei-svg ${cls}" viewBox="0 0 400 400" width="${size}" height="${size}" role="img" aria-label="gegossene Figur">
  <defs><filter id="${id}" x="-12%" y="-12%" width="124%" height="134%" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceAlpha" stdDeviation="7" result="b"/>
    <feColorMatrix in="b" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 26 -11" result="goo"/>
    <feGaussianBlur in="goo" stdDeviation="4.5" result="smooth"/>
    <feTurbulence baseFrequency=".054" numOctaves="2" seed="3" result="grain"/>
    <feDisplacementMap in="smooth" in2="grain" scale="6" xChannelSelector="R" yChannelSelector="G" result="soft"/>
    <feDiffuseLighting in="soft" surfaceScale="6" diffuseConstant="1" lighting-color="${metal.body}" result="diff"><feDistantLight azimuth="235" elevation="48"/></feDiffuseLighting>
    <feSpecularLighting in="soft" surfaceScale="9" specularConstant="1.35" specularExponent="24" lighting-color="${metal.shine}" result="spec"><feDistantLight azimuth="235" elevation="38"/></feSpecularLighting>
    <feComposite in="diff" in2="goo" operator="in" result="body"/>
    <feComposite in="spec" in2="goo" operator="in" result="shine"/>
    <feComposite in="body" in2="shine" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="metal"/>
    <feDropShadow in="metal" dx="0" dy="14" stdDeviation="12" flood-color="#000" flood-opacity="0.45"/>
  </filter></defs>
  <g filter="url(#${id})">${circles.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>
</svg>`;
}
