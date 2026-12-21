// Systemzeichen im Bastel-Stil (TV und Handy): flächig, dicker Tintenrand, kein Verlauf.
// Ersetzen Emoji, die als Grafik der Oberfläche dienen (Pokal, Medaillen, Pause, Haken …).
// Emoji, die Inhalt sind (Emoji-Orakel, Reaktionen), bleiben Emoji.
//
//   icon('crown')                     → <svg class="ico ico-crown" …>  (1em groß, skaliert mit font-size)
//   icon('medal1', { size: 48 })      → feste Größe in px
//   icon('check', { title: 'fertig' }) → mit Beschriftung für Screenreader statt aria-hidden
//
// Farben: Akzent über CSS (var(--accent) → in der Saison Goldfolie), Rest fest aus der Palette.
import { hasOwn } from './util.js';

const INK = '#1B1630';
const PAPER = '#FFF4DC';
const ACC = 'style="fill:var(--accent,#FFD23F)"';
const W = 'stroke="#1B1630" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"';

const medal = (n, fill) => `<path d="M20 4h10l6 16-8 6zM44 4H34l-6 16 8 6z" fill="#E8473F" ${W}/>
  <circle cx="32" cy="40" r="19" fill="${fill}" ${W}/><circle cx="32" cy="40" r="12.5" fill="none" stroke="${INK}" stroke-width="2.5" opacity=".35"/>
  <text x="32" y="47.5" text-anchor="middle" font-family="'Bricolage Grotesque',sans-serif" font-weight="800" font-size="21" fill="${INK}">${n}</text>`;

const hand = (sign) => `<path d="M17 36V20a4.5 4.5 0 0 1 9 0v-6a4.5 4.5 0 0 1 9 0v3a4.5 4.5 0 0 1 9 0v5a4.5 4.5 0 0 1 9 0v17c0 12-8 20-19 20-9 0-14-5-18-11l-8-12a4.5 4.5 0 0 1 7-5z" fill="${PAPER}" ${W}/>
  <path d="M26 20v14M35 17v17M44 22v13" stroke="${INK}" stroke-width="3" stroke-linecap="round" fill="none"/>
  ${sign}`;

const PATHS = {
  crown: `<path d="M8 46L5 18l14 11 13-19 13 19 14-11-3 28z" ${ACC} ${W}/><rect x="8" y="46" width="48" height="10" rx="2" fill="#E8473F" ${W}/><circle cx="32" cy="34" r="4" fill="${PAPER}" ${W.replace('4', '3')}/>`,
  trophy: `<path d="M19 8h26v16c0 10-6 17-13 17S19 34 19 24z" ${ACC} ${W}/><path d="M19 14H9c0 10 4 15 10 16M45 14h10c0 10-4 15-10 16" stroke="${INK}" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M28 41h8v9h-8z" ${ACC} ${W}/><rect x="17" y="50" width="30" height="9" rx="2" fill="#E8473F" ${W}/><path d="M27 14v9" stroke="${PAPER}" stroke-width="4" stroke-linecap="round"/>`,
  medal1: medal(1, 'var(--medal-1,#FFD23F)'),
  medal2: medal(2, '#CFD3E6'),
  medal3: medal(3, '#E0965A'),
  check: `<circle cx="32" cy="32" r="26" fill="#3FBF7F" ${W}/><path d="M19 33l9 9 18-20" stroke="${INK}" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  cross: `<circle cx="32" cy="32" r="26" fill="#E8473F" ${W}/><path d="M22 22l20 20M42 22L22 42" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>`,
  // Rückfrage (kein Fehler): Gold statt Rot
  question: `<circle cx="32" cy="32" r="26" ${ACC} ${W}/><path d="M24 25a8 8 0 1 1 11 7.4c-2 .9-3 2.4-3 4.6v2" stroke="${INK}" stroke-width="6.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="32" cy="47.5" r="4" fill="${INK}"/>`,
  pause: `<circle cx="32" cy="32" r="26" fill="${PAPER}" ${W}/><rect x="21" y="19" width="8" height="26" rx="2" fill="${INK}"/><rect x="35" y="19" width="8" height="26" rx="2" fill="${INK}"/>`,
  play: `<circle cx="32" cy="32" r="26" fill="${PAPER}" ${W}/><path d="M25 19l20 13-20 13z" fill="${INK}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`,
  offline: `<path d="M7 27c14-14 36-14 50 0M15 36c9-9 25-9 34 0M23 45c5-5 13-5 18 0" stroke="${INK}" stroke-width="10" fill="none" stroke-linecap="round"/><path d="M7 27c14-14 36-14 50 0M15 36c9-9 25-9 34 0M23 45c5-5 13-5 18 0" stroke="#FFB020" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="32" cy="53" r="5" fill="#FFB020" ${W.replace('4', '3')}/><path d="M10 8l44 48" stroke="${INK}" stroke-width="10" stroke-linecap="round"/><path d="M10 8l44 48" stroke="#E8473F" stroke-width="5" stroke-linecap="round"/>`,
  mute: `<path d="M6 24h10l15-13v42L16 40H6z" fill="${PAPER}" ${W}/><path d="M41 23l16 18M57 23L41 41" stroke="${INK}" stroke-width="10" stroke-linecap="round"/><path d="M41 23l16 18M57 23L41 41" stroke="#E8473F" stroke-width="5" stroke-linecap="round"/>`,
  sound: `<path d="M6 24h10l15-13v42L16 40H6z" fill="${PAPER}" ${W}/><path d="M40 22c5 5 5 15 0 20M47 15c9 9 9 25 0 34" stroke="${INK}" stroke-width="4.5" fill="none" stroke-linecap="round"/>`,
  megaphone: `<path d="M8 26h10l28-14v40L18 38H8z" ${ACC} ${W}/><path d="M18 38l4 16h9l-3-16" fill="${PAPER}" ${W}/><path d="M52 24v16" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><path d="M54 16l5-4M54 48l5 4" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`,
  star: `<path d="M32 5l8 17 18 2-13 13 4 18-17-9-17 9 4-18L6 24l18-2z" ${ACC} ${W}/>`,
  clock: `<circle cx="32" cy="34" r="25" fill="${PAPER}" ${W}/><path d="M26 4h12M32 4v5" stroke="${INK}" stroke-width="4" stroke-linecap="round"/><path d="M32 34V19M32 34l10 7" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><circle cx="32" cy="34" r="3" fill="${INK}"/>`,
  handYes: hand(`<circle cx="50" cy="14" r="11" fill="#3FBF7F" ${W.replace('4', '3')}/><path d="M45 14l4 4 7-8" stroke="${INK}" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`),
  handNo: hand(`<circle cx="50" cy="14" r="11" fill="#E8473F" ${W.replace('4', '3')}/><path d="M46 10l8 8M54 10l-8 8" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>`),
  bot: `<path d="M32 6v8" stroke="${INK}" stroke-width="4" stroke-linecap="round"/><circle cx="32" cy="6" r="4" fill="#E8473F" ${W.replace('4', '3')}/><rect x="10" y="14" width="44" height="36" rx="9" fill="#CFD3E6" ${W}/><rect x="17" y="22" width="30" height="17" rx="5" fill="${INK}"/><circle cx="25" cy="30" r="4" fill="#2ED3E6"/><circle cx="39" cy="30" r="4" fill="#2ED3E6"/><path d="M4 28v10M60 28v10" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><path d="M22 50v8h20v-8" fill="#CFD3E6" ${W}/>`,
  party: `<path d="M10 56L24 16l24 24z" ${ACC} ${W}/><path d="M17 36l10 10M21 25l16 16" stroke="#E8473F" stroke-width="4"/><path d="M34 12c4-6 10-6 12 0M44 26c6-4 12-2 12 4" stroke="${INK}" stroke-width="4" fill="none" stroke-linecap="round"/><rect x="48" y="8" width="7" height="7" rx="1" fill="#2ED3E6" ${W.replace('4', '2.5')} transform="rotate(20 51 11)"/><circle cx="54" cy="44" r="4" fill="#FF5FA2" ${W.replace('4', '2.5')}/>`,
  gear: `<path d="M27 5h10l2 8 6 3 7-4 7 7-4 7 3 6 8 2v10l-8 2-3 6 4 7-7 7-7-4-6 3-2 8H27l-2-8-6-3-7 4-7-7 4-7-3-6-8-2V27l8-2 3-6-4-7 7-7 7 4 6-3z" fill="#CFD3E6" ${W} transform="translate(32 32) scale(.88) translate(-32 -32)"/><circle cx="32" cy="32" r="9" fill="${PAPER}" ${W}/>`,
  qr: `<rect x="6" y="6" width="52" height="52" rx="5" fill="${PAPER}" ${W}/><path d="M14 14h12v12H14zM38 14h12v12H38zM14 38h12v12H14z" fill="${INK}"/><path d="M38 38h5v5h-5zM45 45h5v5h-5zM38 47h4v3h-4zM46 38h4v4h-4z" fill="${INK}"/>`,
  phone: `<rect x="16" y="4" width="32" height="56" rx="7" fill="${PAPER}" ${W}/><rect x="21" y="12" width="22" height="34" rx="2" fill="#2B2757"/><circle cx="32" cy="52" r="3" fill="${INK}"/>`,
  arrow: `<path d="M8 26h28V12l22 20-22 20V38H8z" ${ACC} ${W}/>`,
  heart: `<path d="M32 56C14 44 6 34 6 23 6 14 13 8 21 8c5 0 9 3 11 7 2-4 6-7 11-7 8 0 15 6 15 15 0 11-8 21-26 33z" fill="#FF5F8A" ${W}/>`,
  bolt: `<path d="M36 4L12 36h16l-6 24 26-34H32z" ${ACC} ${W}/>`,
};

/** Namen aller Systemzeichen (Styleguide, Tests). */
export const ICON_NAMES = Object.keys(PATHS);

/**
 * Systemzeichen als SVG-Text.
 * @param {string} name siehe ICON_NAMES
 * @param {{size?: number, title?: string, cls?: string}} [o]
 */
export function icon(name, o = {}) {
  const body = PATHS[name] ?? PATHS.star;
  const size = o.size ? ` width="${o.size}" height="${o.size}"` : '';
  const a11y = o.title ? ` role="img" aria-label="${String(o.title).replace(/[&<>"]/g, '')}"` : ' aria-hidden="true"';
  return `<svg class="ico ico-${name}${o.cls ? ` ${o.cls}` : ''}" viewBox="0 0 64 64"${size}${a11y} focusable="false">${body}</svg>`;
}

/** Medaille als Zeichen für Platz 1–3 (sonst ''). */
export const medalIcon = (place, o) => (place >= 1 && place <= 3 ? icon(`medal${place}`, o) : '');

// ---- Bedienzeichen (Handy-Hülle, Phase 2b): Strich in Schriftfarbe (currentColor), für Knöpfe und Menüs ----
const L = 'fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"';
const LINE_ICONS = {
  menu: `<path d="M12 18h40M12 32h40M12 46h40" ${L}/>`,
  close: `<path d="M17 17l30 30M47 17L17 47" ${L}/>`,
  lock: `<rect x="14" y="28" width="36" height="26" rx="5" ${L}/><path d="M22 28v-7a10 10 0 0 1 20 0v7" ${L}/>`,
  send: `<path d="M12 32h38M36 17l15 15-15 15" ${L}/>`,
  chevron: `<path d="M25 16l16 16-16 16" ${L}/>`,
  chevronDown: `<path d="M16 25l16 16 16-16" ${L}/>`,
  backspace: `<path d="M22 14h30a4 4 0 0 1 4 4v28a4 4 0 0 1-4 4H22L7 32z" ${L}/><path d="M30 24l14 16M44 24L30 40" ${L}/>`,
  undo: `<path d="M20 22h20a14 14 0 0 1 0 28H24" ${L}/><path d="M28 12L18 22l10 10" ${L}/>`,
  trash: `<path d="M12 18h40M26 18v-6h12v6M17 18l3 34h24l3-34" ${L}/><path d="M28 28v16M36 28v16" ${L}/>`,
  eraser: `<path d="M36 10l18 18-22 22H20L10 40a4 4 0 0 1 0-6z" ${L}/><path d="M24 22l18 18M20 50h34" ${L}/>`,
  pencil: `<path d="M42 10l12 12-30 30-15 3 3-15z" ${L}/><path d="M36 16l12 12" ${L}/>`,
  refresh: `<path d="M50 30a18 18 0 1 1-6-14" ${L}/><path d="M46 6v12H34" ${L}/>`,
  skip: `<path d="M14 14l24 18-24 18z" ${L}/><path d="M48 14v36" ${L}/>`,
  stop: `<rect x="15" y="15" width="34" height="34" rx="5" ${L}/>`,
  tv: `<rect x="8" y="12" width="48" height="32" rx="5" ${L}/><path d="M22 54h20M32 44v10" ${L}/>`,
  image: `<rect x="8" y="12" width="48" height="40" rx="5" ${L}/><path d="M12 46l14-14 10 10 6-6 10 10" ${L}/><circle cx="42" cy="24" r="4" fill="currentColor"/>`,
  wifi: `<path d="M8 26c14-13 34-13 48 0M16 35c9-8 23-8 32 0M24 44c4-4 12-4 16 0" ${L}/><circle cx="32" cy="52" r="3.5" fill="currentColor"/>`,
  people: `<circle cx="24" cy="22" r="9" ${L}/><path d="M8 52c2-10 8-15 16-15s14 5 16 15" ${L}/><path d="M40 14a8 8 0 0 1 0 16M46 38c5 2 9 7 10 14" ${L}/>`,
  play2: `<path d="M18 12l32 20-32 20z" ${L}/>`,
  pause2: `<path d="M22 14v36M42 14v36" ${L}/>`,
  soundLine: `<path d="M8 24h10l14-12v40L18 40H8z" ${L}/><path d="M42 22c5 5 5 15 0 20M49 15c9 9 9 25 0 34" ${L}/>`,
  muteLine: `<path d="M8 24h10l14-12v40L18 40H8z" ${L}/><path d="M42 24l14 16M56 24L42 40" ${L}/>`,
  rocket: `<path d="M32 6c10 8 14 20 12 34H20C18 26 22 14 32 6z" fill="${PAPER}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><circle cx="32" cy="24" r="6" fill="#2ED3E6" stroke="${INK}" stroke-width="3.5"/><path d="M20 30l-8 10v8l9-6M44 30l8 10v8l-9-6" fill="#E8473F" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/><path d="M25 40h14l-3 8h-8z" fill="#E8473F" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/><path d="M28 50l4 10 4-10" fill="#FFB020" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`,
  drum: `<ellipse cx="32" cy="24" rx="22" ry="8" fill="${PAPER}" ${W}/><path d="M10 24v20c0 5 10 9 22 9s22-4 22-9V24" fill="#E8473F" ${W}/><path d="M14 30l8 20M26 33l4 20M38 33l-4 20M50 30l-8 20" stroke="${PAPER}" stroke-width="3"/><path d="M40 4L28 20M52 8L38 20" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`,
  hidden: `<rect x="8" y="14" width="48" height="36" rx="6" fill="${PAPER}" ${W}/><path d="M8 26h48" stroke="${INK}" stroke-width="4"/><path d="M20 38c6-6 18-6 24 0" stroke="${INK}" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M14 14l8-8h20l8 8" fill="#E8473F" ${W}/>`,
};
Object.assign(PATHS, LINE_ICONS);
ICON_NAMES.push(...Object.keys(LINE_ICONS));

// ---- Auszeichnungen (Spielende, Siegerehrung, Ruhmeshalle): flächig wie oben ----
const AWARD_PATHS = {
  target: `<circle cx="32" cy="32" r="26" fill="#E8473F" ${W}/><circle cx="32" cy="32" r="17" fill="${PAPER}" ${W}/><circle cx="32" cy="32" r="8" fill="#E8473F" ${W}/><path d="M32 32L54 10" stroke="${INK}" stroke-width="4" stroke-linecap="round"/><path d="M48 8l7 1 1 7" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
  search: `<circle cx="27" cy="27" r="18" fill="#2ED3E6" ${W}/><path d="M18 22c2-5 6-7 11-7" stroke="${PAPER}" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M40 40l16 16" stroke="${INK}" stroke-width="9" stroke-linecap="round"/>`,
  music: `<path d="M24 48V14l28-6v34" fill="none" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/><ellipse cx="17" cy="48" rx="9" ry="7" ${ACC} ${W}/><ellipse cx="45" cy="42" rx="9" ry="7" ${ACC} ${W}/><path d="M24 22l28-6" stroke="${INK}" stroke-width="5"/>`,
  flame: `<path d="M32 4c4 10 18 16 18 34a18 18 0 0 1-36 0c0-9 4-14 8-18 1 6 3 9 7 10-2-10 0-19 3-26z" fill="#FF7A3D" ${W}/><path d="M32 34c3 4 8 7 8 12a8 8 0 0 1-16 0c0-5 5-7 8-12z" ${ACC} stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`,
  clover: `<g fill="#3FBF7F" ${W}><circle cx="22" cy="22" r="11"/><circle cx="42" cy="22" r="11"/><circle cx="22" cy="40" r="11"/><circle cx="42" cy="40" r="11"/></g><path d="M32 31c2 12 6 20 14 27" stroke="${INK}" stroke-width="5" fill="none" stroke-linecap="round"/>`,
  palette: `<path d="M32 6C16 6 6 17 6 30c0 14 11 24 22 24 5 0 6-4 4-7s0-7 5-7h8c8 0 13-5 13-12C58 16 47 6 32 6z" fill="${PAPER}" ${W}/><circle cx="20" cy="26" r="5" fill="#E8473F" ${W.replace('4', '3')}/><circle cx="30" cy="16" r="5" fill="#2ED3E6" ${W.replace('4', '3')}/><circle cx="43" cy="19" r="5" ${ACC} ${W.replace('4', '3')}/><circle cx="47" cy="31" r="5" fill="#B38CFF" ${W.replace('4', '3')}/>`,
  bubble: `<path d="M10 14h44a4 4 0 0 1 4 4v24a4 4 0 0 1-4 4H30l-12 10v-10h-8a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z" fill="${PAPER}" ${W}/><circle cx="22" cy="30" r="3.5" fill="${INK}"/><circle cx="32" cy="30" r="3.5" fill="${INK}"/><circle cx="42" cy="30" r="3.5" fill="${INK}"/>`,
  dice: `<rect x="8" y="8" width="48" height="48" rx="9" fill="${PAPER}" ${W}/><g fill="${INK}"><circle cx="21" cy="21" r="4.5"/><circle cx="43" cy="21" r="4.5"/><circle cx="32" cy="32" r="4.5"/><circle cx="21" cy="43" r="4.5"/><circle cx="43" cy="43" r="4.5"/></g>`,
  eye: `<path d="M4 32C12 18 22 12 32 12s20 6 28 20c-8 14-18 20-28 20S12 46 4 32z" fill="${PAPER}" ${W}/><circle cx="32" cy="32" r="11" fill="#B38CFF" ${W}/><circle cx="32" cy="32" r="4.5" fill="${INK}"/>`,
  flag: `<path d="M18 58V6" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><path d="M18 8l34 10-34 12z" fill="#E8473F" ${W}/><ellipse cx="22" cy="58" rx="14" ry="4" fill="#3FBF7F" ${W.replace('4', '3')}/>`,
};
Object.assign(PATHS, AWARD_PATHS);
ICON_NAMES.push(...Object.keys(AWARD_PATHS));

/** Ältere Daten (Ruhmeshalle im localStorage) tragen noch ein Emoji statt eines Zeichen-Namens. */
const LEGACY_AWARD = [[/⚡|💨|🚀|🔔|🦶/u, 'bolt'], [/⏱|⏰|🕰|⌛/u, 'clock'], [/👑/u, 'crown'], [/🏆|🥇|🎖|🏅/u, 'trophy'],
  [/❤|💖|💘|♥|👏/u, 'heart'], [/🎉|🎊|🥳|🍾|🎆|😂|🧨/u, 'party'], [/🎯/u, 'target'], [/🔍|🕵/u, 'search'], [/🔮|👁/u, 'eye'],
  [/🎵|🎶/u, 'music'], [/🔥|💥/u, 'flame'], [/🍀/u, 'clover'], [/🎨|🖼/u, 'palette'], [/💬/u, 'bubble'], [/🎲/u, 'dice'], [/⛳/u, 'flag'], [/🙈|🐑/u, 'hidden']];

/** Name des Zeichens einer Auszeichnung: Zeichen-Name, sonst (alte Daten) aus dem Emoji abgeleitet, sonst Stern. */
export function awardIconName(v) {
  const s = String(v ?? '');
  if (hasOwn(PATHS, s)) return s;
  return LEGACY_AWARD.find(([re]) => re.test(s))?.[1] ?? 'star';
}

/** Zeichen einer Auszeichnung als SVG (siehe awardIconName). */
export const awardIcon = (v, o) => icon(awardIconName(v), o);
