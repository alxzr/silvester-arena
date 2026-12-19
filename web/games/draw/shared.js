// Gemeinsame Konstanten für TV- und Handy-Seite von Malen & Raten.

/** Seitenverhältnis der Zeichenfläche (TV-Tafel 1200 × 844). */
export const BOARD_W = 1200;
export const BOARD_H = 844;
export const ASPECT = BOARD_W / BOARD_H;

export const COLORS = ['#1d1d24', '#e8423f', '#f39c12', '#f7d51d', '#2ecc71', '#2d8cf0', '#9b59b6', '#8b5a2b', '#ff8fc7', '#ffffff'];
/** Die letzte „Farbe“ (Weiß) ist beim Malen & Raten der Radierer. */
export const ERASER = '#ffffff';
/** Strichstärken relativ zur Tafelbreite. */
export const SIZES = [0.006, 0.014, 0.032];

/**
 * Zeichnet einen Strich {c, w, p:[x,y,x,y,…]} (normierte Koordinaten) als geglättete Kurve
 * (Quadratik durch die Mittelpunkte). `from` = Index des ersten neuen Werts in `p`: dann wird nur
 * das Ende nachgezogen – passend zum bereits gezeichneten Anfang.
 * Mit `erase` radiert der Radierer (ERASER) auf einer transparenten Fläche, statt weiß zu malen.
 */
export function drawStroke(g, s, W, H, from = 0, { erase = false } = {}) {
  const p = s.p;
  const n = p.length >> 1;
  if (n < 1) return;
  const lw = Math.max(1, s.w * W);
  const rubber = erase && s.c === ERASER;
  if (rubber) g.globalCompositeOperation = 'destination-out';
  g.strokeStyle = s.c;
  g.fillStyle = s.c;
  g.lineWidth = lw;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const X = (i) => p[2 * i] * W;
  const Y = (i) => p[2 * i + 1] * H;
  if (n === 1) {
    g.beginPath();
    g.arc(X(0), Y(0), lw / 2, 0, Math.PI * 2);
    g.fill();
  } else {
    // Segment i (1 … n-2) läuft von der Mitte (i-1,i) über Punkt i zur Mitte (i,i+1).
    const first = Math.max(1, (from >> 1) - 1);
    g.beginPath();
    if (first <= 1) g.moveTo(X(0), Y(0));
    else g.moveTo((X(first - 1) + X(first)) / 2, (Y(first - 1) + Y(first)) / 2);
    for (let i = first; i < n - 1; i++) {
      g.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2);
    }
    g.lineTo(X(n - 1), Y(n - 1));
    g.stroke();
  }
  if (rubber) g.globalCompositeOperation = 'source-over';
}

/**
 * Hinweis „_ _ R _ _“ (Zeichen mit Leerzeichen getrennt) → Kacheln.
 * @returns {{ch:string, kind:'blank'|'letter'|'gap'|'sign'}[]}
 */
export function hintTiles(hint) {
  const chars = [...String(hint ?? '')].filter((_, i) => i % 2 === 0);
  return chars.map((ch) => {
    if (ch === '_') return { ch: '', kind: 'blank' };
    if (ch === ' ') return { ch: '', kind: 'gap' };
    return { ch, kind: /[\p{L}\p{N}]/u.test(ch) ? 'letter' : 'sign' };
  });
}

/** Papierkörnung: einmal als kleine Kachel erzeugt und als CSS-Hintergrund wiederholt. */
let grainUrl = '';
export function paperGrain() {
  if (grainUrl) return grainUrl;
  const N = 128;
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const g = c.getContext('2d');
  const img = g.createImageData(N, N);
  let seed = 0x2f6b1;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    const v = seed >>> 24;
    img.data[i] = 110;
    img.data[i + 1] = 84;
    img.data[i + 2] = 48;
    img.data[i + 3] = v > 210 ? 18 : v > 120 ? 8 : 0;
  }
  g.putImageData(img, 0, 0);
  grainUrl = c.toDataURL('image/png');
  return grainUrl;
}
