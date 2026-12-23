// Spieler-Avatare: Figur im Ring (Kopf schaut oben heraus), ausgeschnittene Pappfigur oder selbst gemaltes Bild.
// Jedes Bild wird einmal gerendert und als Data-URL gecacht; der Rest ist statisches CSS – nichts läuft pro Frame.
// Wird auch vom Handy benutzt.
import { esc } from './dom.js';
import { avatarKey, darken, figureOf, hash, hasOwnHat, isDrawn, lighten, paintAvatar } from '../shared/avatar-art.js';
import { FRAMES, paintFigure } from '../shared/figures.js';

export { isDrawn }; // gemalte Bilder: Hut und Krone sitzen als Extra obendrauf, Figuren tragen sie selbst (hat)

const cache = new Map(); // zuletzt benutzte Bilder stehen hinten
const CACHE_MAX = 96; // vier Leute mit allen Stimmungen in mehreren Rahmen
let festive = false;

/** Gesicht in der Spielerleiste am TV (Kopfleiste, web/tv/stage.js) – der Avatar-Editor am Handy zeigt seine
 *  Vorschau in genau dieser Größe, damit zu feine Striche schon beim Malen auffallen. */
export const BAR_FACE = 56;

/** Silvester-Modus: Avatare bekommen einen Partyhut. */
export function setAvatarFestive(on) {
  festive = !!on;
}

/**
 * Avatar als HTML. Das Element ist size × size groß (cutout: etwas höher als breit), egal was darauf zu sehen ist:
 * Köpfe und Hüte ragen über den Ring hinaus, ohne das Layout zu verschieben – umgebende Kästen dürfen nicht abschneiden.
 * @param {{name:string,color:string,figure?:object,avatar?:{strokes?:any[],bg?:string,fig?:object}|null}} p
 * @param {number} size Kantenlänge in px
 * @param {{mood?:'normal'|'dran'|'jubel'|'autsch', frame?:'ring'|'cutout'|'none', turn?:boolean, festive?:boolean, hi?:boolean, hat?:string}} [o]
 *   mood, frame und hat wirken nur auf Figuren; gemalte Bilder sind immer rund.
 *   turn = sanft hüpfen (wer dran ist); hi = einmalig in 512 px rendern, statt das 256-px-Bild hochzuskalieren;
 *   hat = ersetzt die Kopfbedeckung der Figur ('krone' für Sieger, 'ohne', wenn schon etwas anderes auf dem Kopf sitzt)
 */
export function avatarHtml(p, size, o = {}) {
  if (!p) return '';
  ensureStyle();
  const ring = Math.max(2, Math.round(size * 0.055));
  const drawn = isDrawn(p);
  const frame = !drawn && (o.frame === 'cutout' || o.frame === 'none') ? o.frame : 'ring';
  const height = frame === 'ring' ? size : Math.round((size * FRAMES[frame].h) / FRAMES[frame].w);
  const style = `width:${size}px;height:${height}px;font-size:${Math.round(size / 2)}px;--pc:${p.color};--pc-d:${darken(p.color, 0.35)};--pc-l:${lighten(p.color, 0.5)};--ring:${ring}px`;
  const party = (o.festive ?? festive) && size >= 48 && !hasOwnHat(p);
  const hat = o.hat ?? (party ? 'party' : undefined);
  const cls = `avatar ${drawn ? 'av-drawn' : `av-face av-${frame}`}${o.turn ? ' av-turn' : ''}`;
  const url = avatarUrl(p, o.hi && size > 256 ? 512 : 256, { mood: o.mood, frame, hat });
  if (!url) return `<span class="${cls}" style="${style}"><i class="av-letter">${esc(p.name?.[0]?.toUpperCase() ?? '?')}</i>${drawn && party ? hatSvg(p) : ''}</span>`;
  if (drawn) return `<span class="${cls}" style="${style}"><img src="${url}" alt="">${party ? hatSvg(p) : ''}</span>`;
  return `<span class="${cls}" data-hat="${hat ?? figureOf(p).hat}" style="${style}"><i class="av-art" style="background-image:url(${url})"></i></span>`;
}

/**
 * Vorschaubild als Data-URL: quadratisch und ohne Ring, darf rund beschnitten werden (Fähnchen im Minigolf, Bilder fürs
 * Handy). Mit frame gibt es die Figur im gewünschten Rahmen; size ist dann die Breite, die Höhe steht in FRAMES.
 * @param {{mood?:string, frame?:'disc'|'ring'|'cutout'|'none', hat?:string}} [o]
 */
export function avatarThumb(p, size = 64, o = {}) {
  return p ? avatarUrl(p, size, { ...o, frame: o.frame ?? 'disc' }) : null;
}

function avatarUrl(p, size, { mood = 'normal', frame, hat }) {
  const drawn = isDrawn(p);
  if (typeof document === 'undefined' || (!drawn && typeof Path2D === 'undefined')) return null; // Tests ohne Browser
  const key = drawn ? `${size}|${avatarKey(p)}` : `${size}|${frame}|${mood}|${hat ?? ''}|${avatarKey(p)}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const c = document.createElement('canvas');
  const view = FRAMES[frame];
  c.width = size;
  c.height = drawn ? size : Math.round((size * view.h) / view.w);
  const g = c.getContext('2d');
  if (!g) return null;
  if (drawn || frame === 'disc') paintAvatar(g, p, size, { mood, hat });
  else paintFigure(g, figureOf(p), p.color, size, { mood, frame, hat, strokes: p.avatar?.strokes });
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
.avatar > img, .avatar > .av-letter {
  display: block; width: 100%; height: 100%; border-radius: 50%; background: #fffdf7 center / cover no-repeat;
}
.avatar > .av-letter { display: grid; place-items: center; font-style: normal; background: var(--pc, #888); font-family: var(--font-display, sans-serif); }
.avatar > .av-hat {
  position: absolute; z-index: 1; width: 46%; height: 55%; left: 52%; top: -32%;
  transform: translateX(-10%) rotate(var(--tilt, 18deg)); transform-origin: 50% 100%;
  pointer-events: none;
}
.avatar > .av-hat svg { display: block; width: 100%; height: 100%; }
/* Figur: Der Ring steckt im Bild (200 Einheiten breit, Mitte bei 100/158 von 250) und deckt sich mit dem gemalter Avatare. */
.avatar.av-face { background: none; }
.avatar.av-ring { box-shadow: 0.05em 0.06em 0 max(2px, calc(var(--ring, 3px) * 0.6)) var(--shadow-ink, #0E0C22); }
.avatar.av-cutout, .avatar.av-none { border-radius: 0; box-shadow: none; }
.avatar > .av-art { position: absolute; inset: 0; background: center / 100% 100% no-repeat; pointer-events: none; }
.avatar.av-ring > .av-art { left: -8.25%; top: -42.04%; right: auto; bottom: auto; width: 116.5%; height: 145.63%; }
.avatar.av-turn { animation: av-bob 1.4s ease-in-out infinite; }
@keyframes av-bob { 0%, 100% { transform: translateY(0) rotate(0); } 30% { transform: translateY(-10%) rotate(-4deg); } 60% { transform: translateY(0) rotate(3deg); } }
@media (prefers-reduced-motion: reduce) { .avatar.av-turn { animation: none; } }
`;
