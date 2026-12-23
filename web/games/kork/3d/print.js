// Was auf Pappe, Papier und Holz gedruckt ist: ein gemeinsames Bild (1024 × 1024), in Häppchen gemalt.
import { FONT } from '../render.js';

export const SHEET = 1024;
const INK = '#1B1630';
const CREAM = '#FFF4DC';
export const EDGE = [0, 976, 1024, 36]; // Wellpappe, läuft waagerecht nahtlos um
export const WOOD = [0, 700, 1024, 256]; // Maserung, ebenso
export const PAPER = [770, 10, 240, 240]; // Fasern auf Weiß, die Eckfarbe färbt es ein
export const LABEL = (i) => [i * 256, 280, 256, 196];
export const BANG = [0, 500, 256, 90];
export const SIGN = [0, 0, 720, 210];
export const WHITE = [800 / SHEET, 1 - 540 / SHEET];

export function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function inCell(g, [x, y, w, h], fn) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.translate(x, y);
  fn(w, h);
  g.restore();
}

function fibres(g, w, h, r, n, a) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = r() < 0.55 ? `rgba(60, 50, 90, ${a})` : `rgba(255, 255, 255, ${a * 2})`;
    g.fillRect(r() * w, r() * h, 2 + r() * 12, 1.4);
  }
}

/**
 * Relief gleich mit aufdrucken: Fasern und Maserung werfen Licht und Schatten, als stünde die Sonne oben links (wie in
 * scene.js, dort steht sie fest). Dasselbe im Shader kostete je Pixel zwei weitere Texturzugriffe und damit fast die halbe
 * Zeit des ganzen Bildes.
 */
function emboss(g, [x0, y0, w, h]) {
  const img = g.getImageData(x0, y0, w, h);
  const { data } = img;
  const high = new Float32Array(w * h);
  for (let i = 0; i < high.length; i++) high[i] = (data[i * 4 + 1] / 255) ** 2.2;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const dx = high[i] - high[x ? i - 1 : i + w - 1];
      const dy = (y ? high[i - w] : high[i]) - high[i];
      const k = Math.max(0.6, 1 + (dy * 0.5 - dx * 0.34) * 0.75) ** 0.4545;
      for (let c = 0; c < 3; c++) data[i * 4 + c] *= k;
    }
  }
  g.putImageData(img, x0, y0);
}

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/** Druckbogen malen. @param {{name:string,color:string}[]} players @param {number|null} year Jahr fürs Schild (null: keins) */
export function* paintSheet(players, year) {
  const c = canvas(SHEET, SHEET);
  const g = c.getContext('2d', { willReadFrequently: true });
  const r = random(9);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, SHEET, SHEET);
  inCell(g, PAPER, (w, h) => {
    g.fillStyle = '#f4f2f4';
    g.fillRect(-9, -9, w + 18, h + 18);
    fibres(g, w, h, r, 900, 0.1);
  });
  yield;
  inCell(g, EDGE, (w, h) => {
    g.fillStyle = '#6b4824';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#e3b877';
    g.lineWidth = 6;
    g.beginPath();
    for (let x = -4; x <= w + 4; x += 2) g.lineTo(x, h / 2 + Math.sin((x / 32) * Math.PI * 2) * (h / 2 - 7));
    g.stroke();
    g.fillStyle = '#dcae6c';
    g.fillRect(0, 0, w, 6);
    g.fillRect(0, h - 6, w, 6);
  });
  yield;
  // Holz: vier Bretter mit Maserung
  for (let i = 0; i < 4; i++) {
    inCell(g, [WOOD[0], WOOD[1] + i * 64, WOOD[2], 64], (w, h) => {
      g.fillStyle = ['#D49A5C', '#C98B4E', '#DBA367', '#CE9255'][i];
      g.fillRect(0, 0, w, h);
      for (let k = 0; k < 16; k++) {
        const y = r() * h;
        const waves = 1 + Math.floor(r() * 3);
        const a = r() * 6.28;
        const lift = 1.5 + r() * 4;
        g.strokeStyle = r() < 0.7 ? `rgba(122, 70, 30, ${0.14 + r() * 0.22})` : 'rgba(255, 222, 170, 0.3)';
        g.lineWidth = 1 + r() * 1.8;
        g.beginPath();
        for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin((x / w) * Math.PI * 2 * waves + a) * lift);
        g.stroke();
      }
      g.fillStyle = 'rgba(70, 38, 20, 0.75)';
      g.fillRect(0, 0, w, 3);
      g.fillStyle = 'rgba(255, 232, 190, 0.4)';
      g.fillRect(0, 3, w, 2);
    });
    yield;
  }
  for (const cell of [PAPER, EDGE, WOOD]) {
    emboss(g, cell);
    yield;
  }
  // Flaschenetiketten: Papier mit Bändern in Spielerfarbe, Name groß (Mitte liegt vorn, der Rand läuft um den Bauch)
  for (const [i, p] of players.entries()) {
    inCell(g, LABEL(i), (w, h) => paintLabel(g, w, h, p, r));
    yield;
  }
  inCell(g, BANG, (w, h) => {
    g.fillStyle = CREAM;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = INK;
    g.lineWidth = 14;
    g.strokeRect(0, 0, w, h);
    g.fillStyle = INK;
    g.font = `800 66px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('BUMM', w / 2, h / 2 + 4);
  });
  if (year) {
    yield;
    inCell(g, SIGN, (w, h) => paintSign(g, w, h, `PROSIT ${year}!`, r));
    emboss(g, SIGN);
  }
  return c;
}

function paintLabel(g, w, h, p, r) {
  g.fillStyle = CREAM;
  g.fillRect(0, 0, w, h);
  fibres(g, w, h, r, 160, 0.05);
  g.fillStyle = p.color;
  g.fillRect(0, 0, w, 42);
  g.fillRect(0, h - 34, w, 34);
  g.fillStyle = INK;
  for (const [x, y, a, b] of [[0, 42, w, 7], [0, h - 41, w, 7], [0, 0, w, 6], [0, h - 6, w, 6], [0, 0, 6, h], [w - 6, 0, 6, h]]) g.fillRect(x, y, a, b);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // Passt der Name nicht mehr lesbar, steht dort das Monogramm – der volle Name steht auf dem Schild über der Flasche
  let label = String(p.name ?? '').trim();
  let size = 76;
  g.font = `800 ${size}px ${FONT}`;
  size = Math.max(40, Math.min(size, Math.floor((size * 164) / Math.max(1, g.measureText(label).width))));
  g.font = `800 ${size}px ${FONT}`;
  if (g.measureText(label).width > 190) {
    label = ([...label][0] ?? '').toUpperCase();
    g.font = `800 90px ${FONT}`;
  }
  g.fillText(label, w / 2, h / 2 + 7);
}

function paintSign(g, w, h, text, r) {
  g.fillStyle = '#FF5FA2';
  g.fillRect(0, 0, w, h);
  fibres(g, w, h, r, 500, 0.05);
  g.strokeStyle = 'rgba(255, 244, 220, 0.9)';
  g.lineWidth = 5;
  g.setLineDash([16, 12]);
  g.strokeRect(17, 17, w - 34, h - 34);
  g.setLineDash([]);
  g.font = `800 101px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 22;
  g.strokeStyle = INK;
  g.strokeText(text, w / 2, h / 2 + 8);
  g.fillStyle = CREAM;
  g.fillText(text, w / 2, h / 2 + 8);
}

/** Weicher runder Schein. */
export function paintGlow() {
  const c = canvas(64, 64);
  const g = c.getContext('2d');
  const v = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [k, a] of [[0, 1], [0.25, 0.45], [0.6, 0.1], [1, 0]]) v.addColorStop(k, `rgba(255, 255, 255, ${a})`);
  g.fillStyle = v;
  g.fillRect(0, 0, 64, 64);
  return c;
}
