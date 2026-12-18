// Gemeinsame Konstanten für TV- und Handy-Seite von Malen & Raten.

/** Seitenverhältnis der Zeichenfläche (TV-Tafel 1200 × 844). */
export const BOARD_W = 1200;
export const BOARD_H = 844;
export const ASPECT = BOARD_W / BOARD_H;

export const COLORS = ['#1d1d24', '#e8423f', '#f39c12', '#f7d51d', '#2ecc71', '#2d8cf0', '#9b59b6', '#8b5a2b', '#ff8fc7', '#ffffff'];
/** Strichstärken relativ zur Tafelbreite. */
export const SIZES = [0.006, 0.014, 0.032];

/** Zeichnet einen Strich {c, w, p:[x,y,x,y,…]} (normierte Koordinaten). */
export function drawStroke(g, s, W, H, from = 0) {
  const p = s.p;
  if (p.length < 2) return;
  g.strokeStyle = s.c;
  g.fillStyle = s.c;
  g.lineWidth = Math.max(1, s.w * W);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (p.length === 2) {
    g.beginPath();
    g.arc(p[0] * W, p[1] * H, g.lineWidth / 2, 0, Math.PI * 2);
    g.fill();
    return;
  }
  const start = Math.max(0, from - 2);
  g.beginPath();
  g.moveTo(p[start] * W, p[start + 1] * H);
  for (let i = start + 2; i < p.length; i += 2) g.lineTo(p[i] * W, p[i + 1] * H);
  g.stroke();
}
