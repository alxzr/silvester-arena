// Oberflächen fürs Bleigießen in 3D – alles selbst gerechnet oder gemalt, keine Bilddateien.
import * as T from '../../../vendor/three.module.min.js';
import { makeRng } from '../../../shared/util.js';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------- Metall ----------
/**
 * Farbe eines blanken Metalls je Blickrichtung der Fläche: Es spiegelt eine gedachte Küche bei Kerzenlicht – rechts die
 * Kerze, links oben das kühle Fenster, unten der Tisch. Dreht sich die Figur, wandern diese Lichter über das Metall.
 * @param {{body:string, dark:string, shine:string, warm:string}} metal  @param {number} x @param {number} y Normale (−1…1, y nach oben)
 */
export function metalColor(metal, x, y, out = [0, 0, 0]) {
  const r2 = Math.min(1, x * x + y * y);
  const z = Math.sqrt(1 - r2);
  const [rx, ry, rz] = [2 * z * x, 2 * z * y, 2 * z * z - 1]; // Spiegelrichtung bei Blick geradeaus
  const near = (ax, ay, az, sharp) => Math.exp((rx * ax + ry * ay + rz * az - 1) * sharp);
  // Grundton: ruhiges Halbdunkel, nach oben heller, mit dunklem Band am Horizont – der Kontrast macht es metallisch
  let light = 0.36 + 0.26 * smooth(-0.5, 0.9, ry - rx * 0.15);
  light += 0.2 * smooth(0.35, 0.95, near(-0.3, 0.75, 0.6, 1.6)); // Zimmerdecke
  light -= 0.3 * Math.exp(-(((ry + 0.2 + rx * 0.22) / 0.2) ** 2)) * smooth(0.25, 0.8, Math.hypot(rx, ry));
  const table = near(0.15, -0.86, 0.5, 4); // Widerschein vom Tisch
  const pane = smooth(0.25, 0.6, near(-0.66, 0.6, 0.45, 9)); // Fenster: helle Fläche mit recht klarer Kante
  const flame = smooth(0.3, 0.75, near(0.5, 0.52, 0.69, 26)) + near(0.5, 0.52, 0.69, 5) * 0.3; // Kerze
  const rim = smooth(0.5, 0.05, z) * smooth(-0.1, 0.8, x); // Kantenlicht von der Kerze
  for (let i = 0; i < 3; i++) {
    const body = metal.rgb.body[i];
    const dark = metal.rgb.dark[i];
    const base = light < 0.5 ? mix(dark * 0.22, mix(dark, body, 0.55), smooth(0, 0.5, light)) : mix(mix(dark, body, 0.55), body, smooth(0.5, 0.85, light));
    const shine = mix(body, metal.rgb.shine[i], 0.75);
    out[i] = Math.min(1, base + table * [0.3, 0.15, 0.06][i] * mix(body, 1, 0.5) + rim * [0.42, 0.24, 0.1][i]);
    out[i] = mix(out[i], shine * [0.93, 0.97, 1][i], pane * 0.82);
    out[i] = mix(out[i], mix(shine, [1, 0.97, 0.88][i], 0.6), Math.min(1, flame));
  }
  return out;
}

export const withRgb = (metal) => ({ ...metal, rgb: { body: rgb(metal.body), dark: rgb(metal.dark), shine: rgb(metal.shine) } });

/** Matcap: ein Bild der Halbkugel aus diesem Metall. */
export function matcap(metal, size = 128) {
  const m = withRgb(metal);
  const data = new Uint8Array(size * size * 4);
  const c = [0, 0, 0];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let x = ((i + 0.5) / size) * 2 - 1;
      let y = ((j + 0.5) / size) * 2 - 1;
      const l = Math.hypot(x, y);
      if (l > 0.995) [x, y] = [(x / l) * 0.995, (y / l) * 0.995];
      metalColor(m, x, y, c);
      const k = (j * size + i) * 4;
      for (let q = 0; q < 3; q++) data[k + q] = Math.round(c[q] * 255);
      data[k + 3] = 255;
    }
  }
  const t = new T.DataTexture(data, size, size, T.RGBAFormat);
  t.colorSpace = T.SRGBColorSpace;
  t.minFilter = t.magFilter = T.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Lackiertes und Gedrechseltes (Kelle, Ständer, Kerzenteller): neutraler Glanz, die Farbe steckt in den Ecken. */
export const LACQUER = { body: '#c9c0b4', dark: '#5a4a44', shine: '#ffffff', warm: '#ffffff' };

// ---------- Gemalte Texturen ----------
function painted(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

const glow = (g, x, y, r, stops) => {
  const grad = g.createRadialGradient(x, y, 0, x, y, r);
  stops.forEach(([at, color]) => grad.addColorStop(at, color));
  g.fillStyle = grad;
  g.fillRect(x - r, y - r, r * 2, r * 2);
};

/** Tischplatte: breite, dunkle Dielen mit Maserung; in der Saison liegen Papierschnipsel darauf. */
export function tableTexture(season) {
  const t = painted(1024, 512, (g, w, h) => {
    const rnd = makeRng(7);
    const rows = 4;
    const ph = h / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * ph;
      g.fillStyle = ['#8a5835', '#7b4c2c', '#91603b', '#80502f'][r];
      g.fillRect(0, y, w, ph);
      for (let k = 0; k < 46; k++) {
        const yy = y + rnd() * ph;
        g.strokeStyle = rnd() < 0.6 ? `rgba(46,22,10,${0.1 + rnd() * 0.2})` : `rgba(225,165,110,${0.05 + rnd() * 0.1})`;
        g.lineWidth = 0.8 + rnd() * 2.2;
        const p = rnd() * 6;
        const a = 2 + rnd() * 5;
        g.beginPath();
        // ganze Wellen über die Breite: die Textur wiederholt sich ohne Naht
        for (let x = 0; x <= w; x += 32) g.lineTo(x, Math.max(y + 2, Math.min(y + ph - 2, yy + Math.sin((x / w) * Math.PI * 4 + p) * a)));
        g.stroke();
      }
      for (let k = 0; k < 2; k++) {
        const [x, yy, s] = [80 + rnd() * (w - 160), y + ph * (0.3 + rnd() * 0.4), 9 + rnd() * 9];
        for (let q = 4; q > 0; q--) {
          g.fillStyle = q % 2 ? 'rgba(48,22,10,.5)' : 'rgba(120,70,40,.5)';
          g.beginPath();
          g.ellipse(x, yy, s * 0.45 * q, s * 0.24 * q, 0, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.fillStyle = 'rgba(16,6,4,.8)';
      g.fillRect(0, y, w, 3.5);
      g.fillStyle = 'rgba(240,190,140,.16)';
      g.fillRect(0, y + 3.5, w, 2);
      const joint = ((r * 0.37 + 0.18) % 1) * w;
      g.fillStyle = 'rgba(16,6,4,.75)';
      g.fillRect(joint, y, 3.5, ph);
    }
    if (!season) return;
    const colors = ['#f2b83c', '#e8483f', '#2ec4c4', '#fff3dc', '#e0518f'];
    for (let k = 0; k < 34; k++) {
      g.save();
      g.translate(20 + rnd() * (w - 40), 20 + rnd() * (h - 40));
      g.rotate(rnd() * 6);
      g.fillStyle = colors[k % colors.length];
      g.fillRect(-5, -3, 9 + rnd() * 5, 6);
      g.restore();
    }
  });
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Wand hinter dem Tisch. glows: wo der Kerzenschein sie trifft (0…1 über die Breite), window: Mitte des Fensters. */
export function wallTexture({ season, glows, window: at }) {
  return painted(2048, 512, (g, w, h) => {
    const rnd = makeRng(season ? 31 : 32);
    g.fillStyle = '#130b0e';
    g.fillRect(0, 0, w, h);
    // Holztäfelung, nur angedeutet
    for (let x = 0; x < w; x += 64) {
      g.fillStyle = `rgba(90,52,32,${0.05 + rnd() * 0.07})`;
      g.fillRect(x + 2, 0, 60, h);
    }
    for (const c of glows) glow(g, c * w, h * 0.62, 330, [[0, 'rgba(214,122,52,.62)'], [0.3, 'rgba(150,76,34,.36)'], [1, 'rgba(60,26,14,0)']]);
    // Fenster in die Nacht, leicht unscharf (weit hinten)
    const [cx, top, ww, wh] = [at * w, h * 0.02, 300, h * 0.66];
    const sky = g.createLinearGradient(0, top, 0, top + wh);
    sky.addColorStop(0, '#0d1836');
    sky.addColorStop(1, season ? '#33457c' : '#24477a');
    g.fillStyle = '#2a1a14';
    g.fillRect(cx - ww / 2 - 16, top - 20, ww + 32, wh + 40);
    g.save();
    g.beginPath();
    g.rect(cx - ww / 2, top, ww, wh);
    g.clip();
    g.fillStyle = sky;
    g.fillRect(cx - ww / 2, top, ww, wh);
    for (let k = 0; k < 40; k++) glow(g, cx + (rnd() - 0.5) * ww, top + rnd() * wh * 0.8, 1.5 + rnd() * 2.5, [[0, 'rgba(230,238,255,.9)'], [1, 'rgba(230,238,255,0)']]);
    if (season) {
      for (const [dx, dy, r, c] of [[-84, 170, 58, '255,190,90'], [72, 150, 46, '255,120,150'], [92, 226, 30, '120,225,235']]) {
        glow(g, cx + dx, top + dy, r * 1.5, [[0, `rgba(${c},.35)`], [1, `rgba(${c},0)`]]);
        for (let k = 0; k < 22; k++) {
          const a = (k / 22) * Math.PI * 2;
          for (const q of [0.45, 0.75, 1]) glow(g, cx + dx + Math.cos(a) * r * q, top + dy + Math.sin(a) * r * q, 4.5, [[0, `rgba(${c},.8)`], [1, `rgba(${c},0)`]]);
        }
      }
    } else {
      glow(g, cx + 76, top + 176, 92, [[0, 'rgba(255,244,214,.5)'], [1, 'rgba(255,244,214,0)']]);
      glow(g, cx + 76, top + 176, 34, [[0, '#fff6dc'], [0.82, '#fbeecb'], [1, 'rgba(251,238,203,0)']]);
    }
    // Hügel oder verschneite Dächer
    g.fillStyle = season ? '#c9d6f2' : '#0e2036';
    g.beginPath();
    g.moveTo(cx - ww / 2, top + wh);
    for (let k = 0; k <= 40; k++) g.lineTo(cx - ww / 2 + (k / 40) * ww, top + wh * (0.88 - 0.045 * Math.sin(k * 0.22 + 0.6) - 0.02 * Math.sin(k * 0.61)));
    g.lineTo(cx + ww / 2, top + wh);
    g.fill();
    g.restore();
    g.fillStyle = '#3a241a';
    g.fillRect(cx - 5, top, 10, wh);
    g.fillRect(cx - ww / 2, top + wh * 0.42, ww, 10);
    g.fillStyle = '#4a2f20';
    g.fillRect(cx - ww / 2 - 30, top + wh, ww + 60, 16);
    if (season) {
      g.fillStyle = '#dfe8fb';
      g.fillRect(cx - ww / 2, top + wh - 9, ww, 10);
    }
  });
}

/** Weicher Fleck: Lichthof und Dampf. lumpy: wolkig statt rund. */
export function puffTexture(lumpy) {
  return painted(128, 128, (g) => {
    const rnd = makeRng(5);
    if (!lumpy) return glow(g, 64, 64, 64, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,.42)'], [0.6, 'rgba(255,255,255,.1)'], [1, 'rgba(255,255,255,0)']]);
    for (let k = 0; k < 26; k++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * 34;
      glow(g, 64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 14 + rnd() * 14, [[0, 'rgba(255,255,255,.3)'], [1, 'rgba(255,255,255,0)']]);
    }
  });
}

/** Flamme: heller Kern, orange Spitze, blauer Fuß. */
export function flameTexture() {
  return painted(64, 128, (g) => {
    const drop = (s, fill) => {
      g.save();
      g.translate(32, 118);
      g.scale(s, s);
      g.beginPath();
      g.moveTo(0, -112);
      g.bezierCurveTo(8, -78, 27, -52, 24, -24);
      g.bezierCurveTo(21, 2, -21, 2, -24, -24);
      g.bezierCurveTo(-27, -52, -8, -78, 0, -112);
      g.fillStyle = fill;
      g.fill();
      g.restore();
    };
    g.filter = 'blur(2px)';
    const grad = g.createLinearGradient(0, -112, 0, 0);
    grad.addColorStop(0, '#ff7a1e');
    grad.addColorStop(0.45, '#ffb02e');
    grad.addColorStop(0.85, '#ffd873');
    grad.addColorStop(1, '#5f86d8');
    drop(1, grad);
    drop(0.66, '#ffe9a0');
    drop(0.4, '#fffdf0');
  });
}
