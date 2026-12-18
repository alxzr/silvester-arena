// Spieler-Avatare: gemalte Avatare (Striche vom Handy) oder Anfangsbuchstabe auf Farbkreis.
import { esc } from './dom.js';

const cache = new Map();

/**
 * Avatar als HTML. Gemalte Avatare werden einmal in ein Bild umgerechnet und gecacht.
 * @param {{name:string,color:string,avatar?:{strokes:any[]}|null}} p
 */
export function avatarHtml(p, size) {
  const style = `width:${size}px;height:${size}px;background:${p.color};font-size:${Math.round(size / 2)}px`;
  const url = p.avatar?.strokes?.length ? avatarUrl(p) : null;
  if (url) return `<span class="avatar" style="${style}"><img src="${url}" alt=""></span>`;
  return `<span class="avatar" style="${style}">${esc(p.name?.[0]?.toUpperCase() ?? '?')}</span>`;
}

function avatarUrl(p) {
  const key = JSON.stringify(p.avatar.strokes).length + ':' + p.color + ':' + hash(JSON.stringify(p.avatar.strokes));
  if (cache.has(key)) return cache.get(key);
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const s of p.avatar.strokes) {
    const pts = s.p;
    g.strokeStyle = s.c;
    g.fillStyle = s.c;
    g.lineWidth = Math.max(2, s.w * size);
    if (pts.length === 2) {
      g.beginPath();
      g.arc(pts[0] * size, pts[1] * size, g.lineWidth / 2, 0, Math.PI * 2);
      g.fill();
      continue;
    }
    g.beginPath();
    g.moveTo(pts[0] * size, pts[1] * size);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i] * size, pts[i + 1] * size);
    g.stroke();
  }
  const url = c.toDataURL('image/png');
  cache.set(key, url);
  return url;
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
