// Alle Texturen entstehen zur Laufzeit auf kleinen Leinwänden – keine Bilddateien, läuft offline.
import * as T from '../../../vendor/three.module.min.js';
import { seeded } from '../render.js';
import { TAU } from './shapes.js';

/**
 * @param {[number, number]|null} repeat Wiederholungen je Feldeinheit (UV = Feldkoordinaten) bzw. je UV-Einheit
 * @param {{data?:boolean}} [o] data: Zahlen statt Farben (Relief)
 */
function paint(pool, key, w, h, draw, repeat = null, { data = false } = {}) {
  return pool.get(`textur ${key}`, () => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h, seeded(key.length * 7 + 3));
    const t = new T.CanvasTexture(c);
    if (!data) t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 4;
    if (repeat) {
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.repeat.set(repeat[0], repeat[1]);
    }
    return t;
  });
}

/** Kopie mit eigenem Versatz (laufende Bänder); das Bild selbst liegt nur einmal im Grafikspeicher. */
export function scrolling(pool, texture) {
  const t = pool.add(texture.clone());
  t.needsUpdate = true;
  return t;
}

// ---------- Relief ----------
// Höhenbilder für Bodenflächen. Je nach Grafikstufe kippt der Shader damit die Normalen (reliefTexture) oder das Relief
// wird fest in die Farbe gemalt (emboss) – das geht, weil die Sonne auf allen Bahnen gleich steht, und kostet nichts.
/** Weiches, nahtlos wiederholbares Rauschen 0…1. */
function clouds(n, cells, r) {
  const out = new Float32Array(n * n);
  let total = 0;
  for (let c = cells, a = 1; c <= n / 4 && a > 0.1; c *= 2, a *= 0.45) {
    const grid = Float32Array.from({ length: c * c }, () => r());
    total += a;
    const at = Array.from({ length: n }, (_, i) => {
      const f = (i / n) * c;
      const k = Math.floor(f);
      const t = f - k;
      return [k, (k + 1) % c, t * t * (3 - 2 * t)];
    });
    for (let y = 0; y < n; y++) {
      const [y0, y1, v] = at[y];
      for (let x = 0; x < n; x++) {
        const [x0, x1, u] = at[x];
        const top = grid[y0 * c + x0] * (1 - u) + grid[y0 * c + x1] * u;
        const low = grid[y1 * c + x0] * (1 - u) + grid[y1 * c + x1] * u;
        out[y * n + x] += a * (top * (1 - v) + low * v);
      }
    }
  }
  return out.map((q) => q / total);
}

const COBBLE = 32; // Pixel je Pflasterstein bei 512er-Kachel
/** Höhe an jedem Pixel, Zeile 0 oben; die Werte sind Pixelhöhen (Neigung 1 = 45°). */
const RELIEFS = {
  schnee: { size: 256, heights: (n, r) => clouds(n, 6, r).map((q) => q * 26) },
  wellen: { size: 128, heights: (n, r) => clouds(n, 9, r).map((q) => q * 12) },
  pflaster: {
    size: 512,
    heights: (n) => {
      const out = new Float32Array(n * n);
      for (let y = 0; y < n; y++) {
        const row = Math.floor(y / COBBLE);
        for (let x = 0; x < n; x++) {
          const dx = ((x - (row % 2) * 16 + n) % COBBLE) - 16;
          const dy = (y % COBBLE) - 16;
          out[y * n + x] = 9 * Math.sqrt(Math.max(0, 1 - (dx * dx) / 225 - (dy * dy) / 196));
        }
      }
      return out;
    },
  },
  platten: {
    size: 512,
    heights: (n, r) => {
      const out = clouds(n, 24, r).map((q) => q * 5);
      for (const [x0, y0, w, h] of slabs('keller')) {
        const [a, b, c, d] = [x0, y0, x0 + w, y0 + h].map((q) => Math.round(q / 2));
        for (let y = b; y < d; y++) for (let x = a; x < c; x++) out[y * n + x] += 2.4 * Math.min(1, Math.min(x - a, c - 1 - x, y - b, d - 1 - y) / 4);
      }
      return out;
    },
  },
};
export const RELIEF_NAMES = Object.keys(RELIEFS);

/** Neigungen [nach rechts, nach unten] je Pixel. */
function slopes(name) {
  const { size: n, heights } = RELIEFS[name];
  const h = heights(n, seeded(name.length * 13 + 1));
  const out = new Float32Array(n * n * 2);
  for (let y = 0; y < n; y++) {
    const [up, down] = [((y + n - 1) % n) * n, ((y + 1) % n) * n];
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 2;
      out[i] = (h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)]) / 2;
      out[i + 1] = (h[down + x] - h[up + x]) / 2;
    }
  }
  return { n, out };
}

/** Karte für den Shader: Rot/Grün = Neigung der Normale nach x/y im Feld. */
export function reliefTexture(pool, { name, tile, scroll }) {
  const t = paint(pool, `relief ${name} ${tile}`, RELIEFS[name].size, RELIEFS[name].size, (g, w, h) => {
    const { out } = slopes(name);
    const img = g.getImageData(0, 0, w, h);
    for (let i = 0; i < w * h; i++) {
      img.data[i * 4] = 127.5 - 127.5 * out[i * 2];
      img.data[i * 4 + 1] = 127.5 + 127.5 * out[i * 2 + 1]; // Bildzeilen laufen gegen y im Feld
      img.data[i * 4 + 2] = img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, [1 / tile, 1 / tile], { data: true });
  return scroll ? scrolling(pool, t) : t;
}

const SUN = [-1, 0.29]; // woher das Licht über den Boden streicht (siehe Sun.aim), gemessen an seiner Höhe
/** Relief als Licht und Schatten in die fertige Farbe malen. */
function emboss(g, w, h, name, depth) {
  const { n, out } = slopes(name);
  const img = g.getImageData(0, 0, w, h);
  const step = n / w;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (Math.floor(y * step) * n + Math.floor(x * step)) * 2;
      const k = Math.max(0.35, Math.min(1.7, 1 + depth * (-out[i] * SUN[0] + out[i + 1] * SUN[1])));
      const p = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) img.data[p + c] *= k;
    }
  }
  g.putImageData(img, 0, 0);
}

function blades(g, w, h, r, n, dark, light) {
  for (let i = 0; i < n; i++) {
    const a = r() * TAU;
    const x = r() * w;
    const y = r() * h;
    const l = 2 + r() * 5;
    g.strokeStyle = r() < 0.5 ? `rgba(${dark},${0.12 + r() * 0.22})` : `rgba(${light},${0.06 + r() * 0.16})`;
    g.lineWidth = 0.8 + r();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
}

/** Weicher Fleck; am Rand der Kachel wird umgebrochen, damit keine Naht entsteht. */
function blot(g, w, h, x, y, s, rgb, alpha) {
  for (const dx of [-w, 0, w]) {
    for (const dy of [-h, 0, h]) {
      const px = x + dx;
      const py = y + dy;
      if (px < -s || px > w + s || py < -s || py > h + s) continue;
      const gr = g.createRadialGradient(px, py, 0, px, py, s);
      gr.addColorStop(0, `rgba(${rgb},${alpha})`);
      gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr;
      g.fillRect(px - s, py - s, s * 2, s * 2);
    }
  }
}

export const feltTexture = (pool) => paint(pool, 'filz', 512, 512, (g, w, h, r) => {
  g.fillStyle = '#2f9a5b';
  g.fillRect(0, 0, w, h);
  blades(g, w, h, r, 20000, '6,58,28', '150,240,160');
}, [1 / 230, 1 / 230]);

export const woodTexture = (pool) => paint(pool, 'holz', 1024, 128, (g, w, h, r) => {
  g.fillStyle = '#b9793f';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const y = r() * h;
    const l = 120 + r() * 700;
    const x = r() * w - 100;
    g.strokeStyle = r() < 0.55 ? `rgba(78,38,12,${0.08 + r() * 0.26})` : `rgba(255,212,146,${0.05 + r() * 0.17})`;
    g.lineWidth = 0.6 + r() * 2.4;
    g.beginPath();
    g.moveTo(x, y);
    g.bezierCurveTo(x + l / 3, y + (r() - 0.5) * 9, x + l * 0.66, y + (r() - 0.5) * 9, x + l, y);
    g.stroke();
  }
  for (let i = 0; i < 5; i++) {
    const x = r() * w;
    const y = 20 + r() * 88;
    for (let k = 5; k; k--) {
      g.strokeStyle = `rgba(62,28,8,${0.5 - k * 0.07})`;
      g.lineWidth = 1.4;
      g.beginPath();
      g.ellipse(x, y, k * 7, k * 3, 0, 0, TAU);
      g.stroke();
    }
  }
}, [1, 1]);

export const COBBLE_TILE = 360;
/** Kopfsteinpflaster; snowy: mit Schneeflecken. */
export const cobbleTexture = (pool, snowy, relief) => paint(pool, `pflaster ${snowy} ${relief}`, 512, 512, (g, w, h, r) => {
  g.fillStyle = snowy ? '#7d86a8' : '#4b4658';
  g.fillRect(0, 0, w, h);
  for (let y = 0, row = 0; y < h; y += 32, row++) {
    for (let x = 0; x < w; x += 32) {
      const ox = (row % 2) * 16;
      const l = (snowy ? 36 : 40) + r() * 16;
      const [hue, sat] = snowy ? [232, 15] : [28 + r() * 20, 12];
      for (const dx of [0, -w]) {
        const cx = x + ox + 16 + dx;
        const gr = g.createRadialGradient(cx - 3, y + 12, 1, cx, y + 16, 17);
        gr.addColorStop(0, `hsl(${hue},${sat}%,${l + 6}%)`);
        gr.addColorStop(1, `hsl(${hue + 2},${sat + 1}%,${l * 0.92}%)`);
        g.fillStyle = gr;
        g.beginPath();
        g.ellipse(cx, y + 16, 14.5, 13.5, 0, 0, TAU);
        g.fill();
      }
    }
  }
  if (relief) emboss(g, w, h, relief, 0.2);
  if (snowy) for (let i = 0; i < 26; i++) blot(g, w, h, r() * w, r() * h, 40 + r() * 50, '228,236,255', 0.7);
}, [1 / COBBLE_TILE, 1 / COBBLE_TILE]);

export const SLAB_TILE = 700;
/** Platten einer Kachel als [x, y, Breite, Höhe]: im Keller unregelmäßig, in der Stadt ein Raster. */
function slabs(kind) {
  const r = seeded(29);
  const out = [];
  let y = 0;
  for (const h of kind === 'keller' ? [170, 128, 214, 150, 190, 172] : Array(8).fill(128)) {
    for (let x = 0; x < 1024;) {
      let w = kind === 'keller' ? 120 + r() * 170 : 128;
      if (1024 - x - w < 110) w = 1024 - x;
      out.push([x, y, w, h]);
      x += w;
    }
    y += h;
  }
  return out;
}

/** Unregelmäßige Steinplatten (Keller) bzw. kühle Gehwegplatten (Stadt, auch verschneit). */
export const slabTexture = (pool, kind, relief) => paint(pool, `platten ${kind} ${relief}`, 1024, 1024, (g, w, h, r) => {
  const city = kind !== 'keller';
  g.fillStyle = city ? '#1f2136' : '#20150f';
  g.fillRect(0, 0, w, h);
  for (const [x, y, q, rh] of slabs(kind)) {
    g.fillStyle = city ? `hsl(${228 + r() * 12},${15 + r() * 6}%,${32 + r() * 7}%)` : `hsl(${22 + r() * 12},${17 + r() * 8}%,${24 + r() * 8}%)`;
    const [x0, y0, x1, y1] = [x + 3, y + 3, x + q - 3, y + rh - 3];
    g.beginPath();
    g.moveTo(x0 + 6, y0);
    g.arcTo(x1, y0, x1, y1, 9);
    g.arcTo(x1, y1, x0, y1, 9);
    g.arcTo(x0, y1, x0, y0, 9);
    g.arcTo(x0, y0, x1, y0, 9);
    g.fill();
    for (let k = 0; k < (city ? 8 : 30); k++) {
      g.fillStyle = r() < 0.5 ? 'rgba(255,226,190,0.05)' : 'rgba(0,0,0,0.12)';
      g.beginPath();
      g.ellipse(x + 10 + r() * (q - 20), y + 8 + r() * (rh - 16), 4 + r() * 16, 3 + r() * 7, r() * 3, 0, TAU);
      g.fill();
    }
  }
  if (kind === 'stadtschnee') for (let i = 0; i < 34; i++) blot(g, w, h, r() * w, r() * h, 50 + r() * 90, '222,230,255', 0.6);
  if (relief) emboss(g, w, h, relief, 0.2);
}, [1 / SLAB_TILE, 1 / SLAB_TILE]);

export const FIELD_TILE = 460;
/** Verschneites Gelände: einfarbig mit sanften Mulden. */
export const snowfieldTexture = (pool, color, relief) => paint(pool, `schneefeld ${color} ${relief}`, 256, 256, (g, w, h) => {
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  emboss(g, w, h, relief, 0.17);
}, [1 / FIELD_TILE, 1 / FIELD_TILE]);

/** Wiese bei Nacht (bläulich dunkel, damit sich der Rasen der Bahn abhebt). */
export const meadowTexture = (pool, base, dark, light) => paint(pool, `wiese ${base}`, 512, 512, (g, w, h, r) => {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) blot(g, w, h, r() * w, r() * h, 40 + r() * 80, r() < 0.5 ? dark : light, 0.16);
  blades(g, w, h, r, 7000, dark, light);
}, [1 / 420, 1 / 420]);

/** Hallenboden: Beton mit Fugen und gelber Markierung. */
export const concreteTexture = (pool) => paint(pool, 'beton', 512, 512, (g, w, h, r) => {
  g.fillStyle = '#4b5068';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 60; i++) blot(g, w, h, r() * w, r() * h, 20 + r() * 70, r() < 0.5 ? '20,22,40' : '150,156,190', 0.12);
  g.fillStyle = '#343850';
  for (const k of [0, 256]) {
    g.fillRect(k, 0, 4, h);
    g.fillRect(0, k, w, 4);
  }
}, [1 / 520, 1 / 520]);

export const WAVE_TILE = 190;
/** Wasser mit gemalten Wellen (wo der Shader keine zeichnet). */
export const waterTexture = (pool, color, relief) => paint(pool, `wasser ${color}`, 128, 128, (g, w, h) => {
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  emboss(g, w, h, relief, 0.32);
}, [1 / WAVE_TILE, 1 / WAVE_TILE]);

export const iceTexture = (pool) => paint(pool, 'eis', 1024, 1024, (g, w, h, r) => {
  g.fillStyle = '#b2d9ec';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 26; i++) blot(g, w, h, r() * w, r() * h, 120 + r() * 160, i % 2 ? '120,184,216' : '226,246,255', 0.5);
  g.lineCap = 'round';
  // Risse laufen über den Kachelrand hinweg weiter: jede Linie wird an allen Nachbarstellen mitgezeichnet
  const wrapped = (draw) => {
    for (const dx of [-w, 0, w]) {
      for (const dy of [-h, 0, h]) {
        g.setTransform(1, 0, 0, 1, dx, dy);
        draw();
      }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  };
  for (let i = 0; i < 26; i++) {
    let x = r() * w;
    let y = r() * h;
    let a = r() * TAU;
    const line = [[x, y]];
    for (let k = 0; k < 7; k++) {
      a += (r() - 0.5) * 0.9;
      const l = 24 + r() * 74;
      x += Math.cos(a) * l;
      y += Math.sin(a) * l;
      line.push([x, y]);
    }
    for (const [o, color, lw] of [[2.5, 'rgba(26,82,130,0.4)', 4], [0, 'rgba(250,254,255,0.92)', 2.3]]) {
      g.strokeStyle = color;
      g.lineWidth = lw;
      wrapped(() => {
        g.beginPath();
        line.forEach(([px, py], k) => (k ? g.lineTo(px + o, py + o) : g.moveTo(px + o, py + o)));
        g.stroke();
      });
    }
  }
  g.strokeStyle = 'rgba(255,255,255,0.4)';
  g.lineWidth = 1.2;
  for (let i = 0; i < 90; i++) {
    const a = r() * 6;
    g.beginPath();
    g.arc(r() * w, r() * h, 60 + r() * 150, a, a + 0.5);
    g.stroke();
  }
}, [1 / 660, 1 / 660]);

/** Ganzjahres-Gegenstück zum Eis: polierte Fliesen mit Lichtreflexen. */
export const tileTexture = (pool) => paint(pool, 'fliesen', 256, 256, (g, w, h, r) => {
  g.fillStyle = '#8fa3c4';
  g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 64) {
    for (let x = 0; x < w; x += 64) {
      const l = 78 + r() * 7;
      const gr = g.createLinearGradient(x, y, x + 64, y + 64);
      gr.addColorStop(0, `hsl(205,45%,${l + 9}%)`);
      gr.addColorStop(0.45, `hsl(212,34%,${l}%)`);
      gr.addColorStop(1, `hsl(216,30%,${l - 8}%)`);
      g.fillStyle = gr;
      g.fillRect(x + 2, y + 2, 60, 60);
      g.strokeStyle = 'rgba(255,255,255,0.75)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x + 12, y + 30);
      g.lineTo(x + 30, y + 12);
      g.stroke();
    }
  }
}, [1 / 192, 1 / 192]);

/** Schneewehe: weiche Mulden und glitzernde Körner, damit sie nicht wie ein Blatt Papier wirkt. */
export const snowTexture = (pool) => paint(pool, 'schnee', 256, 256, (g, w, h, r) => {
  g.fillStyle = '#f6faff';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 16; i++) {
    const [x, y, s] = [r() * w, r() * h, 22 + r() * 26];
    blot(g, w, h, x, y, s, '120,150,215', 0.5);
    blot(g, w, h, x - s * 0.3, y - s * 0.4, s * 0.8, '255,255,255', 0.75);
  }
  for (let i = 0; i < 160; i++) {
    g.fillStyle = r() < 0.6 ? '#ffffff' : 'rgba(110,140,210,0.55)';
    g.fillRect(r() * w, r() * h, 2, 2);
  }
}, [1 / 190, 1 / 190]);

/** Geharkter Sand. */
export const sandTexture = (pool) => paint(pool, 'sand', 256, 256, (g, w, h, r) => {
  g.fillStyle = '#e8c87a';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(120,80,30,0.16)' : 'rgba(255,240,200,0.3)';
    g.fillRect(r() * w, r() * h, 1.5, 1.5);
  }
  for (const [o, color] of [[0, 'rgba(140,98,40,0.55)'], [3, 'rgba(255,240,200,0.5)']]) {
    g.strokeStyle = color;
    g.lineWidth = 3;
    for (let y = 8; y < h; y += 32) {
      g.beginPath();
      for (let x = 0; x <= w; x += 8) g[x ? 'lineTo' : 'moveTo'](x, y + o + Math.sin((x / w) * TAU * 2) * 5);
      g.stroke();
    }
  }
}, [1 / 130, 1 / 130]);

/** Bretter quer zur Laufrichtung (Stege). */
export const plankTexture = (pool) => paint(pool, 'planken', 256, 256, (g, w, h, r) => {
  for (let x = 0; x < w; x += 32) {
    g.fillStyle = `hsl(28,${40 + r() * 8}%,${42 + r() * 12}%)`;
    g.fillRect(x, 0, 32, h);
    g.strokeStyle = 'rgba(70,36,14,0.35)';
    g.lineWidth = 1.4;
    for (let k = 0; k < 5; k++) {
      const px = x + 4 + r() * 24;
      g.beginPath();
      g.moveTo(px, 0);
      g.bezierCurveTo(px + 3, h / 3, px - 3, h * 0.66, px, h);
      g.stroke();
    }
    g.fillStyle = '#3a2010';
    g.fillRect(x, 0, 3, h);
  }
}, [1 / 190, 1 / 190]);

const CHEVRON = (g, x, y, s, color, lw) => {
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(x - s * 0.55, y - s);
  g.lineTo(x + s * 0.45, y);
  g.lineTo(x - s * 0.55, y + s);
  g.stroke();
};

/** Förderband: Gummi mit Rippen und gelben Pfeilen; eine Kachel = BELT_TILE Feldeinheiten. */
export const BELT_TILE = 120;
export const beltTexture = (pool) => paint(pool, 'band', 256, 192, (g, w, h) => {
  g.fillStyle = '#353846';
  g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 64) {
    g.fillStyle = '#5b6075';
    g.fillRect(x, 0, 14, h);
    g.fillStyle = '#23252f';
    g.fillRect(x + 14, 0, 6, h);
  }
  CHEVRON(g, 128, h / 2, 40, '#1b1630', 26);
  CHEVRON(g, 128, h / 2, 40, '#ffd23f', 15);
}, [1, 1]);

/** Beschleunigungsfeld (Raketenrampe): gelb mit dunklen Pfeilen. */
export const boostTexture = (pool) => paint(pool, 'schub', 256, 192, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, w, 0);
  gr.addColorStop(0, '#ff9a2e');
  gr.addColorStop(0.5, '#ffd23f');
  gr.addColorStop(1, '#ff9a2e');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  for (const x of [64, 192]) CHEVRON(g, x, h / 2, 46, '#2a1c4a', 24);
}, [1, 1]);

/** Wirbel in Kamin bzw. Röhre (weiß, wird je Paar eingefärbt). */
export const swirlTexture = (pool) => paint(pool, 'wirbel', 256, 256, (g, w) => {
  const c = w / 2;
  const gr = g.createRadialGradient(c, c, 4, c, c, c);
  gr.addColorStop(0, '#000');
  gr.addColorStop(0.55, '#3c3c3c');
  gr.addColorStop(1, '#8a8a8a');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, w);
  g.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < 26; i++) {
      const f = i / 26;
      const a = (k / 3) * TAU + f * 4.2;
      const q = c * (0.97 - f * 0.8);
      g.strokeStyle = `rgba(255,255,255,${1 - f * 0.75})`;
      g.lineWidth = 20 * (1 - f) + 3;
      g.beginPath();
      g.arc(c, c, q, a, a + 0.2);
      g.stroke();
    }
  }
});

/** Himmel für Spiegelungen, rundum: Mondlicht, helle Wolkenbänder über der Rückseite der Bahn, warme Laternen am Rand. */
export const skyTexture = (pool) => {
  const t = paint(pool, 'himmel', 256, 128, (g, w, h) => {
    // oben hell, am Horizont dunkel, unten Widerschein vom Boden: dieser Wechsel macht aus Farbe Metall
    const sky = g.createLinearGradient(0, 0, 0, h);
    for (const [k, c] of [[0, '#8fa2dc'], [0.28, '#5667a6'], [0.46, '#1a2248'], [0.54, '#0c1024'], [0.62, '#39456f'], [1, '#262e52']]) sky.addColorStop(k, c);
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    const spot = (u, v, s, rgb, alpha) => blot(g, w, h * 4, u * w, v * h, s, rgb, alpha);
    // Wolken hinter der Bahn (u = 0,25): die spiegelt alles, was flach liegt
    for (const [u, v, s, a] of [[0.17, 0.2, 20, 0.5], [0.25, 0.27, 16, 0.55], [0.33, 0.17, 18, 0.5], [0.22, 0.36, 9, 0.35], [0.3, 0.38, 10, 0.3]]) spot(u, v, s, '206,220,255', a);
    // Mond bzw. Sonne (dort steht das Licht der Szene) und warme Laternen, auch vorn bei der Kamera (u = 0,75)
    spot(0.955, 0.25, 16, '255,250,238', 1);
    spot(0.955, 0.25, 9, '255,255,255', 1);
    for (const [u, v, s] of [[0.08, 0.42, 8], [0.42, 0.43, 8], [0.6, 0.33, 11], [0.7, 0.4, 7], [0.82, 0.3, 10]]) spot(u, v, s, '255,204,140', 1);
  });
  t.mapping = T.EquirectangularReflectionMapping;
  return t;
};

/** Weicher runder Fleck: Ballschatten, Lichtschein, Flocken, Windfahnen. */
export const blobTexture = (pool) => paint(pool, 'fleck', 128, 128, (g) => {
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
});

/** Lichtsäule: unten hell, nach oben aus. */
export const beamTexture = (pool) => paint(pool, 'saeule', 4, 64, (g) => {
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 4, 64);
});

/** Ball in Spielerfarbe mit hellem Streifen und Dellen – an beiden sieht man ihn rollen. */
export const ballTexture = (pool, color) => paint(pool, `ball ${color}`, 512, 256, (g, w, h) => {
  g.fillStyle = `#${new T.Color(color).offsetHSL(0, 0.12, -0.06).getHexString()}`;
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#fffdf4';
  g.fillRect(0, h * 0.42, w, h * 0.16);
  g.fillStyle = 'rgba(8,10,40,0.2)';
  for (let i = 0; i < 120; i++) {
    const z = 1 - (2 * i + 1) / 120;
    const lat = Math.acos(z) / Math.PI;
    const lon = ((i * 0.381966) % 1) * w;
    g.beginPath();
    g.ellipse(lon, lat * h, 6 / Math.max(0.25, Math.sqrt(1 - z * z)), 6, 0, 0, TAU);
    g.fill();
  }
});

export const flagTexture = (pool, no) => paint(pool, `fahne ${no}`, 256, 160, (g) => {
  g.fillStyle = '#e8473f';
  g.fillRect(0, 0, 256, 160);
  g.fillStyle = '#fff4dc';
  g.font = "800 118px 'Bricolage Grotesque', sans-serif";
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(no), 128, 88);
});
