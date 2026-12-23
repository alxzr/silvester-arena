// Flunkerfakten – Kulisse „Detektivbüro“: gestreifte Tapete, Schreibtischlampe mit Lichtkegel,
// Schreibtisch mit zwei Stempeln und Zetteln WAHR / GELOGEN. Dazu Detektor und Einsatz-Zeichen.
import { piece, sceneSvg, INK, PAPER } from '../kit/collage.js';
import { scrapsHtml } from '../kit/scraps.js';

const WALL = '#26392F';
const WALL_STRIPE = '#2B4135';
const LIGHT = '#35503F';
const DESK = '#6B4226';
const DESK_TOP = '#8A5A34';
const GREEN = '#2F9E62';
const RED = '#E8473F';

function stamp(x, pad) {
  return `<g transform="translate(${x} 0)">
    ${piece(`<rect x="-62" y="790" width="124" height="44" rx="6"`, '#A8713F')}
    <rect x="-56" y="834" width="112" height="16" fill="${pad}" stroke="${INK}" stroke-width="4"/>
    ${piece(`<rect x="-16" y="730" width="32" height="64" rx="6"`, '#3A2F28', { dx: 4, dy: 5 })}
    ${piece(`<ellipse cx="0" cy="724" rx="42" ry="26"`, '#3A2F28', { dx: 4, dy: 5 })}
    <ellipse cx="-12" cy="716" rx="14" ry="7" fill="${PAPER}" opacity=".35"/></g>`;
}

function slip(x, y, rot, word, color, w, k = 1) {
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${k})">
    ${piece(`<rect x="0" y="0" width="${w}" height="104" rx="4"`, PAPER, { dx: 5, dy: 6 })}
    <rect x="22" y="20" width="${w - 44}" height="64" rx="8" fill="none" stroke="${color}" stroke-width="7" transform="rotate(-3 ${w / 2} 52)"/>
    <text x="${w / 2}" y="70" text-anchor="middle" font-family="'Bricolage Grotesque',sans-serif" font-weight="800" font-size="46" letter-spacing="4" fill="${color}" transform="rotate(-3 ${w / 2} 52)">${word}</text></g>`;
}

export function officeScene() {
  const stripes = `<pattern id="fib-wall" width="120" height="40" patternUnits="userSpaceOnUse"><rect width="60" height="40" fill="${WALL_STRIPE}"/></pattern>`;
  const cone = `<path d="M150 96L-40 700H640L330 96z" fill="${LIGHT}" opacity=".9"/>`;
  const lamp = `<path d="M232 -10V44" stroke="${INK}" stroke-width="6"/>
    ${piece(`<path d="M150 98L190 40H280L320 98z"`, '#2F7A4F')}
    <rect x="148" y="96" width="174" height="12" rx="4" fill="#E0A93A" stroke="${INK}" stroke-width="4"/>`;
  // Pinnwand-Zettel rechts oben (Ermittlungs-Notizen mit rotem Faden)
  const notes = `${piece(`<rect x="1660" y="70" width="170" height="120" rx="3" transform="rotate(4 1745 130)"`, '#F3E3B5', { dx: 5, dy: 6 })}
    ${piece(`<rect x="1700" y="250" width="150" height="110" rx="3" transform="rotate(-5 1775 305)"`, PAPER, { dx: 5, dy: 6 })}
    <path d="M1690 100h110M1690 124h90M1690 148h100M1724 284h90M1724 306h70" stroke="#8B7350" stroke-width="5" stroke-linecap="round"/>
    <path d="M1745 80C1700 180 1820 200 1775 262" stroke="${RED}" stroke-width="5" fill="none"/>
    <circle cx="1745" cy="80" r="10" fill="${RED}" stroke="${INK}" stroke-width="4"/><circle cx="1775" cy="262" r="10" fill="${RED}" stroke="${INK}" stroke-width="4"/>`;
  const desk = `<rect x="-10" y="700" width="1940" height="300" fill="${DESK}"/>
    <path d="M-10 800H1930M-10 900H1930" stroke="#5A3720" stroke-width="5"/>
    ${piece(`<rect x="-10" y="686" width="1940" height="44"`, DESK_TOP, { dx: 0, dy: 8 })}`;
  // Zettel klein und außen neben den Stempeln (Stempel liegen obenauf): Die Mitte des Tisches bleibt frei für die
  // reservierte Hinweiszeile über der Rampe (bis 1200 px breit, x 360–1560 der Bühne) – nichts Gemaltes darunter.
  const props = `<g class="fib-props">${slip(118, 748, -4, 'WAHR', GREEN, 300, 0.7)}${slip(1566, 742, 3, 'GELOGEN', RED, 360, 0.7)}${stamp(92, GREEN)}${stamp(1852, RED)}</g>`;
  return sceneSvg(`<defs>${stripes}</defs><rect width="1920" height="992" fill="${WALL}"/><rect width="1920" height="700" fill="url(#fib-wall)"/>${cone}${notes}${desk}${lamp}${props}`, 'fib-scene');
}

/**
 * Der große Stempel der Auflösung samt Schatten, Papierfetzen und Staub (Ablauf: .fib-tool in tv.css, Aufschlag bei `at` s).
 * Schräg von oben gesehen: Holzklotz, gedrechselter Griff. Nur das Kissen (.fib-pad) verrät die Farbe, und zwar erst ab `at`.
 */
export function stampToolHtml(truth, at) {
  return `<div class="fib-punch" aria-hidden="true">
    <div class="fib-toolshade"></div>
    ${scrapsHtml({ bits: 9, dust: 3, rx: 390, ry: 170, fall: 130, size: 36, puff: 230, at, colors: [PAPER, '#D9B26A', '#F3E3B5'] })}
    <div class="fib-tool"><svg viewBox="0 0 560 360" focusable="false">
      <path d="M22 238L62 152H498L538 238V332a12 12 0 0 1-12 12H34a12 12 0 0 1-12-12z" fill="#A8713F" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
      <path d="M25 238L64 155H496L535 238z" fill="#C98F55"/>
      <path d="M22 238H538" stroke="${INK}" stroke-width="5"/>
      <path d="M96 176H250M330 176H462M70 216H190M380 212H490M60 266H230M300 270H500M60 296H380" stroke="#8A5A34" stroke-width="5" stroke-linecap="round" opacity=".6"/>
      <ellipse cx="280" cy="198" rx="92" ry="30" fill="#5A3720" stroke="${INK}" stroke-width="6"/>
      <path d="M236 196C250 150 246 120 232 88H328C314 120 310 150 324 196A44 14 0 0 1 236 196z" fill="#3A2F28" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
      <ellipse cx="280" cy="66" rx="92" ry="58" fill="#3A2F28" stroke="${INK}" stroke-width="6"/>
      <ellipse cx="250" cy="44" rx="34" ry="15" fill="${PAPER}" opacity=".35"/>
      <path d="M262 112C268 136 266 160 260 184" stroke="${PAPER}" stroke-width="7" stroke-linecap="round" fill="none" opacity=".25"/>
      <rect x="26" y="322" width="508" height="22" rx="8" fill="#2A211B" stroke="${INK}" stroke-width="5"/>
    </svg><i class="fib-pad ${truth ? 'true' : 'false'}"></i></div>
  </div>`;
}

/** Lügendetektor: Skala mit neutraler Nadel und Papierstreifen mit Kurve (nur CSS-Transform). */
export function detectorHtml() {
  const ticks = Array.from({ length: 11 }, (_, i) => {
    const a = (-60 + i * 12) * (Math.PI / 180);
    const r1 = i % 5 ? 118 : 106;
    return `<line x1="${(150 + Math.sin(a) * r1).toFixed(1)}" y1="${(160 - Math.cos(a) * r1).toFixed(1)}" x2="${(150 + Math.sin(a) * 130).toFixed(1)}" y2="${(160 - Math.cos(a) * 130).toFixed(1)}"/>`;
  }).join('');
  // Kurve: zwei gleiche Hälften, damit das Verschieben nahtlos läuft
  let d = 'M0 40';
  for (let x = 10; x <= 800; x += 10) {
    const k = x % 400;
    const y = 40 + Math.sin(k / 9) * (8 + (k % 70 < 20 ? 22 : 4)) * (k % 130 < 60 ? 1 : 0.4);
    d += ` L${x} ${y.toFixed(1)}`;
  }
  return `<div class="fib-detector" aria-hidden="true">
    <div class="fib-dlabel">Detektor<span class="fib-lamp"></span><span class="fib-lamp"></span></div>
    <div class="fib-gauge">
      <svg viewBox="0 0 300 180">
        <path d="M35.9 122.9 A120 120 0 0 1 150 40" stroke="${GREEN}" stroke-width="18" fill="none"/>
        <path d="M150 40 A120 120 0 0 1 264.1 122.9" stroke="${RED}" stroke-width="18" fill="none"/>
        <g stroke="${INK}" stroke-width="4" stroke-linecap="round">${ticks}</g>
        <text x="8" y="177" fill="${GREEN}" font-family="'Bricolage Grotesque',sans-serif" font-size="23" font-weight="800">WAHR</text>
        <text x="292" y="177" text-anchor="end" fill="${RED}" font-family="'Bricolage Grotesque',sans-serif" font-size="23" font-weight="800">GELOGEN</text>
      </svg>
      <div class="fib-needle"></div><div class="fib-hub"></div>
    </div>
    <div class="fib-strip"><svg viewBox="0 0 800 80" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="${RED}" stroke-width="3"/></svg></div>
  </div>`;
}

/** Einsatz-Zeichen (gemalt statt Emoji): Schild = vorsichtig, Flamme = sicher; Blitz = schnellster. */
export const BET_ICONS = {
  safe: `<svg class="ico" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 5l23 9v16c0 15-10 25-23 30C19 55 9 45 9 30V14z" fill="#6FB8FF" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><path d="M32 13v39" stroke="${INK}" stroke-width="3" opacity=".4"/></svg>`,
  sure: `<svg class="ico" viewBox="0 0 64 64" aria-hidden="true"><path d="M33 4c5 12 19 18 19 35a20 20 0 0 1-40 0c0-9 5-15 10-19 0 7 2 11 6 12-3-11 0-20 5-28z" fill="#FF7A3D" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><path d="M32 34c4 5 9 8 9 15a9 9 0 0 1-18 0c0-5 4-8 9-15z" fill="#FFD23F" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/></svg>`,
};
