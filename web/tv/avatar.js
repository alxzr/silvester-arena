// Spieler-Avatare: Figur im Ring (Kopf schaut oben heraus), ausgeschnittene Pappfigur oder selbst gemaltes Bild.
// Jedes Bild wird einmal gerendert und als Data-URL gecacht; der Rest ist statisches CSS – nichts läuft pro Frame.
// Wird auch vom Handy benutzt.
import { esc } from './dom.js';
import { avatarKey, crownSeat, darken, figureOf, hash, hasOwnHat, isDrawn, lighten, paintAvatar, paintStandee } from '../shared/avatar-art.js';
import { FRAMES, hatLayer, paintCutout, paintFigure } from '../shared/figures.js';

export { isDrawn }; // gemalte Bilder: Hut und Krone sitzen als Extra obendrauf, Figuren tragen sie selbst (hat)

const cache = new Map(); // Schlüssel → { url, img: geladenes Bild (nur vorab erzeugte) }; zuletzt benutzte stehen hinten
// Vier Leute × vier Stimmungen × (Ring mit eigenem Hut, Partyhut, Krone, ohne Hut) = 64, dazu Pappfiguren und Handy-Bilder
const CACHE_MAX = 128;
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
 * @param {{mood?:'normal'|'dran'|'jubel'|'autsch', frame?:'ring'|'cutout'|'none', body?:boolean, turn?:boolean, festive?:boolean, hi?:boolean, hat?:string}} [o]
 *   mood, frame und hat wirken nur auf Figuren; gemalte Bilder sind immer rund – außer mit frame 'cutout' und body: Dann stehen
 *   auch sie als Pappfigur da, das Bild als Kopf auf Schultern, Krone und Hut aufgesetzt (Podest).
 *   turn = sanft hüpfen (wer dran ist); hi = einmalig in 512 px rendern, statt das 256-px-Bild hochzuskalieren;
 *   hat = ersetzt die Kopfbedeckung der Figur ('krone' für Sieger, 'ohne', wenn schon etwas anderes auf dem Kopf sitzt)
 *   bare = nur auf dem Podest: alles für den Hut hergerichtet, er selbst fehlt noch (kommt als crownHtml dazu)
 */
export function avatarHtml(p, size, o = {}) {
  if (!p) return '';
  ensureStyle();
  const ring = Math.max(2, Math.round(size * 0.055));
  const standee = !!o.body && o.frame === 'cutout';
  const drawn = isDrawn(p) && !standee;
  const frame = !drawn && (o.frame === 'cutout' || o.frame === 'none') ? o.frame : 'ring';
  const height = frame === 'ring' ? size : Math.round((size * FRAMES[frame].h) / FRAMES[frame].w);
  const style = `width:${size}px;height:${height}px;font-size:${Math.round(size / 2)}px;--pc:${p.color};--pc-d:${darken(p.color, 0.35)};--pc-l:${lighten(p.color, 0.5)};--ring:${ring}px`;
  const party = (o.festive ?? festive) && size >= 48 && !hasOwnHat(p);
  const hat = o.hat ?? (party ? 'party' : undefined);
  const cls = `avatar ${drawn ? 'av-drawn' : `av-face av-${frame}`}${o.turn ? ' av-turn' : ''}`;
  const url = avatarUrl(p, o.hi && size > 256 ? 512 : 256, { mood: o.mood, frame, hat, body: standee, bare: standee && !!o.bare });
  if (!url) return `<span class="${cls}" style="${style}"><i class="av-letter">${esc(p.name?.[0]?.toUpperCase() ?? '?')}</i>${drawn && party ? hatSvg(p) : ''}</span>`;
  if (drawn) return `<span class="${cls}" style="${style}"><img src="${url}" alt="">${party ? hatSvg(p) : ''}</span>`;
  return `<span class="${cls}" data-hat="${hat ?? figureOf(p).hat}" data-mood="${o.mood ?? 'normal'}" style="${style}"><i class="av-art" style="background-image:url(${url})"></i></span>`;
}

/**
 * Vorschaubild als Data-URL: quadratisch und ohne Ring, darf rund beschnitten werden (Fähnchen im Minigolf, Bilder fürs
 * Handy). Mit frame gibt es die Figur im gewünschten Rahmen; size ist dann die Breite, die Höhe steht in FRAMES.
 * @param {{mood?:string, frame?:'disc'|'ring'|'cutout'|'none', hat?:string}} [o]
 */
export function avatarThumb(p, size = 64, o = {}) {
  return p ? avatarUrl(p, size, { ...o, frame: o.frame ?? 'disc' }) : null;
}

const avatarUrl = (p, size, o) => picture(p, size, o)?.url ?? null;

/** Krone als eigenes Bild, deckungsgleich mit der Pappfigur derselben Breite (Podest: Sie fällt erst nach der Landung herab). */
export function crownHtml(p, size) {
  const seat = crownSeat(p);
  const h = Math.round((size * FRAMES.cutout.h) / FRAMES.cutout.w);
  const pic = picture(p, 256, { frame: 'cutout', hat: 'krone', crown: seat });
  return pic ? `<i class="pod-crown${seat.behind ? ' behind' : ''}" style="width:${size}px;height:${h}px;background-image:url(${pic.url})"></i>` : '';
}

function picture(p, size, { mood = 'normal', frame, hat, body = false, bare = false, crown = null }) {
  const drawn = isDrawn(p);
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return null; // Tests ohne Browser
  const worn = hat ?? (drawn ? 'ohne' : figureOf(p).hat);
  const key = `${crown ? 'krone|' : bare ? 'bar|' : ''}` + (drawn ? `${size}|${body ? `${frame}|${worn}|` : ''}${avatarKey(p)}` : `${size}|${frame}|${mood}|${worn}|${avatarKey(p)}`);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const c = document.createElement('canvas');
  const view = FRAMES[frame];
  c.width = size;
  c.height = drawn && !body && !crown ? size : Math.round((size * view.h) / view.w);
  const g = c.getContext('2d');
  if (!g) return null;
  if (crown) paintCutout(g, [hatLayer('krone', p.color, crown)], size);
  else if (body) paintStandee(g, p, size, { mood, hat, bare });
  else if (drawn || frame === 'disc') paintAvatar(g, p, size, { mood, hat });
  else paintFigure(g, figureOf(p), p.color, size, { mood, frame, hat, strokes: p.avatar?.strokes });
  const made = { url: c.toDataURL('image/png'), img: null };
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, made);
  return made;
}

/** Bild fertig entpackt bereithalten. @returns {Promise<void>} */
function ready(pic) {
  if (!pic.img && typeof Image !== 'undefined') {
    pic.img = new Image();
    pic.img.src = pic.url;
  }
  return pic.img?.decode?.().catch(() => {}) ?? Promise.resolve();
}

/**
 * Stimmung eines schon gezeigten Avatars wechseln: Nur das Bild wird getauscht, Element, Hut und Größe bleiben. Bis das neue
 * Bild entpackt ist, liegt das alte noch darunter – nichts flackert. Gemalte Bilder und Rahmen ohne Figur: ohne Wirkung.
 * @param {ParentNode|null} root der Avatar oder etwas, das genau einen enthält @param {object} p Spieler dazu
 * @param {'normal'|'dran'|'jubel'|'autsch'} [mood]
 */
export function setAvatarMood(root, p, mood = 'normal') {
  const el = root?.classList?.contains('av-face') ? root : root?.querySelector?.('.avatar.av-face');
  const art = el?.querySelector('.av-art');
  if (!art || !p || el.dataset.mood === mood) return;
  const frame = ['cutout', 'none'].find((f) => el.classList.contains(`av-${f}`)) ?? 'ring';
  const pic = picture(p, 256, { mood, frame, hat: el.dataset.hat });
  if (!pic) return;
  el.dataset.mood = mood;
  art.style.backgroundImage = `url(${pic.url}), ${art.style.backgroundImage.split(', ')[0]}`;
  ready(pic).then(() => { if (el.dataset.mood === mood) art.style.backgroundImage = `url(${pic.url})`; });
}

/**
 * Bilder vorab malen und entpacken, damit bei der Auflösung nichts ruckelt: eins nach dem anderen, wenn gerade Luft ist.
 * @param {object[]} players @param {{mood:string, festive?:boolean, hat?:string}[]} looks wie bei avatarHtml (Ring)
 */
export function warmAvatars(players, looks) {
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return;
  const todo = looks.flatMap((o) => players.filter((p) => !p.bot && !isDrawn(p)).map((p) => [p, o]));
  const later = globalThis.requestIdleCallback ? (fn) => globalThis.requestIdleCallback(fn, { timeout: 600 }) : (fn) => setTimeout(fn, 60);
  const step = () => {
    const next = todo.shift();
    if (!next) return;
    const [p, o] = next;
    const party = (o.festive ?? festive) && !hasOwnHat(p);
    const pic = picture(p, 256, { mood: o.mood, frame: 'ring', hat: o.hat ?? (party ? 'party' : undefined) });
    if (pic) ready(pic);
    later(step);
  };
  later(step);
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
