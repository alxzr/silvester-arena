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

/** Kristallkugel aus Papier (flach): Glas, Innenschimmer, Glanzsichel, Funkeln. */
export function ballSvg() {
  return `<svg class="emo-glass" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
    <circle cx="103" cy="104" r="96" fill="#0E0C22"/>
    <circle cx="100" cy="100" r="96" fill="#7D5BCB" stroke="${INK}" stroke-width="3"/>
    <circle cx="112" cy="112" r="74" fill="#8C6BD6"/>
    <circle cx="86" cy="118" r="50" fill="#9A7CDF" opacity=".8"/>
    <path d="M34 82C42 50 70 26 104 22C80 34 60 54 52 86z" fill="${PAPER}" opacity=".85"/>
    <circle cx="50" cy="104" r="7" fill="${PAPER}" opacity=".7"/>
  </svg>`;
}
