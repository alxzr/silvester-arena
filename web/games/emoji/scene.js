// Emoji-Orakel – Kulisse „Orakelzelt“: Zeltbahnen, Vorhänge mit Raffband, goldene Bogenkante,
// Wahrsager-Tisch mit Samtdecke. Die Kristallkugel selbst steht im Inhalt (tv.js), weil die Emoji darin wohnen.
import { piece, sceneSvg, INK, PAPER } from '../kit/collage.js';

const NIGHT = '#2A1452';
const STRIPE_A = '#3A1D6E';
const STRIPE_B = '#311862';
const DRAPE = '#5B2A9E';
const DRAPE_D = '#4A2088';
const GOLD = '#E0A93A';
const VELVET = '#6A2C8E';
const VELVET_D = '#56217A';

const star = (x, y, r, c = GOLD) => `<path d="M${x} ${y - r}Q${x + r * 0.18} ${y - r * 0.18} ${x + r} ${y}Q${x + r * 0.18} ${y + r * 0.18} ${x} ${y + r}Q${x - r * 0.18} ${y + r * 0.18} ${x - r} ${y}Q${x - r * 0.18} ${y - r * 0.18} ${x} ${y - r}z" fill="${c}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`;

export function tentScene() {
  // Zeltbahnen laufen oben in der Mitte zusammen
  const n = 14;
  const wedges = Array.from({ length: n }, (_, i) => {
    const x0 = -200 + (i * 2320) / n;
    const x1 = -200 + ((i + 1) * 2320) / n;
    return `<path d="M960 -260L${x0.toFixed(0)} 720H${x1.toFixed(0)}z" fill="${i % 2 ? STRIPE_A : STRIPE_B}"/>`;
  }).join('');
  // Vorhänge links und rechts, mit Raffband
  const drapeL = `${piece(`<path d="M-10 40H300C270 220 230 420 150 560C190 640 230 690 250 740H-10z"`, DRAPE)}
    <path d="M60 60C70 260 80 420 60 600M150 60C150 260 140 400 110 560M230 60C210 240 180 400 140 540" stroke="${DRAPE_D}" stroke-width="10" fill="none" stroke-linecap="round"/>
    ${piece(`<path d="M120 530l90 30-14 40-92-26z"`, GOLD, { dx: 4, dy: 5 })}`;
  const drapeR = `<g transform="translate(1920 0) scale(-1 1)">${drapeL}</g>`;
  // Bogenkante (Schabracke) oben
  const scallops = Array.from({ length: 31 }, (_, i) => `<circle cx="${i * 64}" cy="56" r="34"/>`).join('');
  const valance = `<g fill="${GOLD}" stroke="${INK}" stroke-width="4">${scallops}</g>${piece(`<rect x="-10" y="0" width="1940" height="58"`, GOLD, { dx: 0, dy: 6 })}
    <path d="M-10 26H1930" stroke="#C48A22" stroke-width="5"/>`;
  // Sterne aus Papier
  const stars = [[330, 210, 22], [470, 400, 14], [1610, 250, 24], [1460, 450, 14], [380, 600, 12], [1540, 620, 16], [700, 130, 12], [1240, 140, 14]]
    .map(([x, y, r], i) => star(x, y, r, i % 3 ? GOLD : PAPER)).join('');
  // Tisch mit Samtdecke und Fransen
  const fringe = Array.from({ length: 49 }, (_, i) => `M${i * 40 + 8} 760v26`).join('');
  const table = `${piece(`<path d="M-10 704H1930V1000H-10z"`, VELVET, { dx: 0, dy: -8 })}
    <path d="M200 800C210 880 190 940 200 1000M700 800C710 880 690 940 700 1000M1220 800C1230 880 1210 940 1220 1000M1720 800C1730 880 1710 940 1720 1000" stroke="${VELVET_D}" stroke-width="12" fill="none" stroke-linecap="round"/>
    <rect x="-10" y="740" width="1940" height="22" fill="${GOLD}" stroke="${INK}" stroke-width="4"/>
    <path d="${fringe}" stroke="${GOLD}" stroke-width="8" stroke-linecap="round"/>`;
  return sceneSvg(`<rect width="1920" height="992" fill="${NIGHT}"/>${wedges}${stars}${drapeL}${drapeR}${table}${valance}`, 'emo-scene');
}

/**
 * Glaskugel in Schichten, alle HINTER den Emoji (tv.js hängt sie danach an): Kugelkörper, zwei Nebelschichten, Glanz.
 * Jede Schicht ist ein stehendes Bild, das einmal gerastert wird. Der Nebel zieht, weil sich seine beiden Schichten
 * langsam gegeneinander drehen (nur transform); er bleibt dabei von selbst im runden Glas, ganz ohne Maske oder Filter.
 * Glas und Nebel bleiben mitteldunkel, damit helle, lila und schwarze Emoji sich gleichermaßen abheben.
 */
export function ballSvg() {
  const layer = (cls, body) => `<svg class="emo-glass ${cls}" viewBox="0 0 200 200" aria-hidden="true" focusable="false">${body}</svg>`;
  const grad = (id, stops, at = '') => `<radialGradient id="${id}" ${at}>${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</radialGradient>`;
  // Nebelschwade: längliche weiche Wolke, außerhalb der Mitte
  const wisp = (id, r, a, rx, ry, tilt = 0) => `<ellipse cx="${100 + r}" cy="100" rx="${rx}" ry="${ry}" fill="url(#${id})" transform="rotate(${a} 100 100) rotate(${tilt} ${100 + r} 100)"/>`;
  const body = layer('body', `<defs>${grad('emo-core', [[0, '#7F5CCB'], [0.5, '#6D49BA'], [0.8, '#4F2F9A'], [0.95, '#321A70'], [1, '#22104F']], 'cx=".56" cy=".6" r=".56"')}</defs>
    <circle cx="103" cy="104" r="96" fill="#0E0C22"/>
    <circle cx="100" cy="100" r="96" fill="url(#emo-core)" stroke="${INK}" stroke-width="3"/>`);
  const fogA = layer('fog a', `<defs>${grad('emo-fog-a', [[0, '#D9C4FF', 0.36], [0.5, '#C3A6FF', 0.19], [1, '#D3BCFF', 0]])}</defs>
    ${wisp('emo-fog-a', 56, 20, 26, 48)}${wisp('emo-fog-a', 60, 75, 20, 40, 14)}${wisp('emo-fog-a', 58, 190, 24, 52, -12)}${wisp('emo-fog-a', 30, 290, 30, 24)}`);
  const fogB = layer('fog b', `<defs>${grad('emo-fog-b', [[0, '#7FD0FF', 0.34], [0.55, '#8FB8FF', 0.15], [1, '#8FB8FF', 0]])}${grad('emo-fog-c', [[0, '#FF8FDC', 0.36], [0.55, '#E88BFF', 0.16], [1, '#E88BFF', 0]])}</defs>
    ${wisp('emo-fog-b', 52, 130, 30, 46, 10)}${wisp('emo-fog-c', 54, 320, 28, 50, -10)}${wisp('emo-fog-b', 62, 240, 18, 36)}`);
  const shine = layer('shine', `<defs>
      ${grad('emo-edge', [[0, '#fff', 0], [0.86, '#C9B4FF', 0], [0.95, '#CDBBFF', 0.5], [1, '#fff', 0.85]], 'cx=".5" cy=".5" r=".5"')}
      <linearGradient id="emo-side" x1=".1" y1=".1" x2=".9" y2=".95"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#fff" stop-opacity=".12"/><stop offset=".7" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity=".9"/></linearGradient>
      <mask id="emo-lit"><rect width="200" height="200" fill="url(#emo-side)"/></mask>
      <linearGradient id="emo-gloss" x1="0" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity=".3"/></linearGradient>
    </defs>
    <circle cx="100" cy="100" r="94.5" fill="url(#emo-edge)" mask="url(#emo-lit)"/>
    <path d="M14 78C24 40 58 12 98 9C62 20 37 42 24 80C21 87 12 86 14 78z" fill="url(#emo-gloss)"/>
    <ellipse cx="14.5" cy="99" rx="4" ry="6.5" fill="#fff" opacity=".75"/>
    <path d="M118 187C150 181 176 157 185 124C186 152 157 185 122 191C116 192 113 188 118 187z" fill="#E9DDFF" opacity=".55"/>
    <path d="M138 15C153 20 166 30 175 43" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none" opacity=".5"/>`);
  return `${body}${fogA}${fogB}${shine}`;
}

/** Goldener Fuß der Kugel: Schale, Wulst und Sockel; die Kugel liegt in der Schale. */
export function footSvg() {
  return `<svg class="emo-foot" viewBox="0 0 520 124" aria-hidden="true" focusable="false">
    <defs><linearGradient id="emo-gold"><stop offset="0" stop-color="#8F5F14"/><stop offset=".14" stop-color="#E0A93A"/><stop offset=".27" stop-color="#FFF0B4"/><stop offset=".42" stop-color="#EDBE52"/><stop offset=".72" stop-color="#C48A22"/><stop offset=".88" stop-color="#F2CB66"/><stop offset="1" stop-color="#8F5F14"/></linearGradient></defs>
    <g stroke="${INK}" stroke-width="5" stroke-linejoin="round" fill="url(#emo-gold)">
      <path d="M26 118C30 94 84 92 112 70H408C436 92 490 94 494 118z"/>
      <path d="M92 8C150 50 370 50 428 8C436 40 410 66 380 74H140C110 66 84 40 92 8z"/>
      <rect x="112" y="62" width="296" height="20" rx="10"/>
    </g>
    <path d="M106 26C160 60 360 60 414 26" stroke="#FFF0B4" stroke-width="4" fill="none" stroke-linecap="round" opacity=".8"/>
    <path d="M44 108H476" stroke="#FFF0B4" stroke-width="4" stroke-linecap="round" opacity=".55"/>
  </svg>`;
}
