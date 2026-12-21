// Spieler-Avatare: gemalt (Striche vom Handy) oder eine gezeichnete Standard-Figur aus Name + Farbe.
// Das Bild wird einmal (256 px) gerendert und als Data-URL gecacht; Rahmen, Glanz und Partyhut sind
// statisches CSS/SVG – nichts läuft pro Frame. Wird auch vom Handy (Vorschau im Avatar-Editor) benutzt.
import { esc } from './dom.js';
import { paintAvatar, avatarKey, darken, lighten, hash } from '../shared/avatar-art.js';

const cache = new Map();
const CACHE_MAX = 64;
let festive = false;

/** Gesicht in der Spielerleiste am TV (Kopfleiste, web/tv/stage.js) – der Avatar-Editor am Handy zeigt seine
 *  Vorschau in genau dieser Größe, damit zu feine Striche schon beim Malen auffallen. */
export const BAR_FACE = 56;

/** Silvester-Modus: Avatare bekommen einen Partyhut. */
export function setAvatarFestive(on) {
  festive = !!on;
}

/**
 * Avatar als HTML.
 * @param {{name:string,color:string,avatar?:{strokes:any[],bg?:string}|null}} p
 * @param {number} size Kantenlänge in px
 * @param {{turn?:boolean, festive?:boolean, hi?:boolean}} [o] turn = sanft hüpfen (wer dran ist);
 *   hi = einmalig in 512 px rendern (Sieger-Porträt), statt das 256-px-Bild hochzuskalieren
 */
export function avatarHtml(p, size, o = {}) {
  if (!p) return '';
  ensureStyle();
  const ring = Math.max(2, Math.round(size * 0.055));
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size / 2)}px;--pc:${p.color};--pc-d:${darken(p.color, 0.35)};--pc-l:${lighten(p.color, 0.5)};--ring:${ring}px`;
  const drawn = !!p.avatar?.strokes?.length;
  const cls = `avatar ${drawn ? 'av-drawn' : 'av-face'}${o.turn ? ' av-turn' : ''}`;
  // Wer sich selbst schon einen Partyhut gemalt hat (Sticker), bekommt keinen zweiten.
  const hat = (o.festive ?? festive) && size >= 48 && !(drawn && p.avatar.hat) ? hatSvg(p) : '';
  const url = avatarUrl(p, o.hi && size > 256 ? 512 : 256);
  if (!url) return `<span class="${cls}" style="${style}"><i class="av-letter">${esc(p.name?.[0]?.toUpperCase() ?? '?')}</i>${hat}</span>`;
  // Gemalte Avatare als <img> (darauf warten Tests), Standard-Figuren als Hintergrundbild
  const art = drawn ? `<img src="${url}" alt="">` : `<i class="av-art" style="background-image:url(${url})"></i>`;
  return `<span class="${cls}" style="${style}">${art}${hat}</span>`;
}

/** Kleines Vorschaubild (Data-URL) – z. B. für die Spielerchips in der Handy-Lobby. */
export function avatarThumb(p, size = 64) {
  return p ? avatarUrl(p, size) : null;
}

function avatarUrl(p, size = 256) {
  if (typeof document === 'undefined') return null;
  const key = size === 256 ? avatarKey(p) : `${size}|${avatarKey(p)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return null;
  paintAvatar(g, p, size);
  const url = c.toDataURL('image/png');
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, url);
  return url;
}

/** Kleiner Partyhut, Streifen in der Spielerfarbe, Neigung je Spieler etwas anders. */
function hatSvg(p) {
  const tilt = 14 + (hash(p.name ?? '') % 14);
  const c = p.color;
  return `<i class="av-hat" style="--tilt:${tilt}deg"><svg viewBox="0 0 40 48" aria-hidden="true">
    <path d="M20 3 L35 40 Q20 46 5 40 Z" fill="${c}"/>
    <path d="M20 3 L26.5 19 Q20 22 13.5 19 Z" fill="#fff" opacity=".85"/>
    <path d="M10.4 28 Q20 32 29.6 28 L32 34 Q20 39 8 34 Z" fill="#fff" opacity=".85"/>
    <path d="M20 3 L35 40 Q20 46 5 40 Z" fill="none" stroke="${darken(c, 0.35)}" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M4 41 q4 -3 8 0 q4 3 8 0 q4 -3 8 0 q4 3 8 0" fill="none" stroke="#ffd34d" stroke-width="3.4" stroke-linecap="round"/>
    <circle cx="20" cy="4" r="4.6" fill="#ffd34d" stroke="#e0a800" stroke-width="1"/>
  </svg></i>`;
}

let styled = false;
function ensureStyle() {
  if (styled || typeof document === 'undefined') return;
  styled = true;
  const s = document.createElement('style');
  s.id = 'avatar-style';
  s.textContent = AVATAR_CSS;
  document.head.append(s);
}

// Bewusst hier statt in tv.css: TV und Handy-Vorschau teilen sich die Optik.
const AVATAR_CSS = `
.avatar {
  position: relative; display: inline-block; flex: none; vertical-align: middle;
  box-sizing: border-box; border-radius: 50%; padding: var(--ring, 3px); background: var(--pc, #888);
  /* Bastelparty: Tintenrand + harter Schatten statt Glanz */
  box-shadow: 0 0 0 max(2px, calc(var(--ring, 3px) * 0.6)) var(--ink, #1B1630), 0.05em 0.06em 0 max(2px, calc(var(--ring, 3px) * 0.6)) var(--shadow-ink, #0E0C22);
  overflow: visible; font-weight: 900; color: var(--ink, #1B1630); line-height: 1;
}
.avatar > img, .avatar > .av-art, .avatar > .av-letter {
  display: block; width: 100%; height: 100%; border-radius: 50%; background: #fffdf7 center / cover no-repeat;
}
.avatar > .av-letter { display: grid; place-items: center; font-style: normal; background: var(--pc, #888); font-family: var(--font-display, sans-serif); }
.avatar > .av-hat {
  position: absolute; z-index: 1; width: 46%; height: 55%; left: 52%; top: -32%;
  transform: translateX(-10%) rotate(var(--tilt, 18deg)); transform-origin: 50% 100%;
  pointer-events: none;
}
.avatar > .av-hat svg { display: block; width: 100%; height: 100%; }
.avatar.av-turn { animation: av-bob 1.4s ease-in-out infinite; }
@keyframes av-bob { 0%, 100% { transform: translateY(0) rotate(0); } 30% { transform: translateY(-10%) rotate(-4deg); } 60% { transform: translateY(0) rotate(3deg); } }
@media (prefers-reduced-motion: reduce) { .avatar.av-turn { animation: none; } }
`;
