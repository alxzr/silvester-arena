// Schätzeisen – Kulisse „Schätz-Werkstatt“: Lochwand mit Werkzeug aus Tonpapier, Werkbank, Zollstock
// und Bleistift. Ganzjährig (kein Eis, kein Schnee); Silvester kommt als Schicht dazu (collage.js).
import { piece, pin, sceneSvg, INK, PAPER } from '../kit/collage.js';

const WALL = '#22314A';
const HOLE = '#17223A';
const METAL = '#5B7193';
const METAL_D = '#45597A';
const WOOD = '#B07A45';
const WOOD_D = '#8A5A34';
const BLUE = '#6FB8FF'; // Spielakzent
const YELLOW = '#FFD23F';

export function workshopScene() {
  const holes = `<pattern id="est-peg" width="48" height="48" patternUnits="userSpaceOnUse"><circle cx="24" cy="24" r="5" fill="${HOLE}"/></pattern>`;
  // Hammer (links oben)
  const hammer = `<g transform="rotate(-12 150 250)">
    ${piece(`<rect x="134" y="150" width="34" height="280" rx="10"`, WOOD)}
    ${piece(`<path d="M70 112h150l12 18v40l-12 14H70z"`, METAL)}
    <path d="M232 128l26-16M232 168l26 14" stroke="${INK}" stroke-width="10" stroke-linecap="round"/>
    <path d="M150 380v34" stroke="${WOOD_D}" stroke-width="5" stroke-linecap="round"/></g>${pin(150, 92)}`;
  // Säge (links unten)
  const teeth = Array.from({ length: 11 }, (_, i) => `L${66 + i * 18} ${i % 2 ? 628 : 640}`).join('');
  const saw = `<g transform="rotate(4 150 560)">
    ${piece(`<path d="M50 500L250 520V600${teeth}L50 630z"`, '#AEB9CF')}
    ${piece(`<path d="M250 506h64a26 26 0 0 1 26 26v52a26 26 0 0 1-26 26h-64z"`, '#E8473F')}
    <rect x="276" y="534" width="40" height="42" rx="12" fill="${WALL}" stroke="${INK}" stroke-width="4"/></g>${pin(110, 498)}`;
  // Maulschlüssel (rechts oben)
  const wrench = `<g transform="rotate(32 1790 260)">
    ${piece(`<path d="M1772 150h36v230h-36z"`, METAL)}
    ${piece(`<path d="M1744 110a46 46 0 0 1 92 0l-18 0v40h-56v-40z"`, METAL)}
    ${piece(`<circle cx="1790" cy="410" r="38"`, METAL)}
    <circle cx="1790" cy="410" r="16" fill="${WALL}" stroke="${INK}" stroke-width="4"/></g>${pin(1792, 118)}`;
  // Wasserwaage in Spielfarbe (rechts unten)
  const level = `${piece(`<rect x="1676" y="500" width="230" height="62" rx="8"`, BLUE)}
    <rect x="1762" y="512" width="58" height="38" rx="8" fill="#DFF3C9" stroke="${INK}" stroke-width="4"/>
    <ellipse cx="1786" cy="531" rx="12" ry="9" fill="${PAPER}" stroke="${INK}" stroke-width="3"/>
    <path d="M1700 520v22M1882 520v22" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>${pin(1700, 490)}`;
  // Winkel (rechts Mitte, nur angeschnitten)
  const square = `${piece(`<path d="M1850 600h60v190h-200v-56h140z"`, METAL_D)}${pin(1878, 620)}`;
  // Werkbank: Platte + Front mit Brettern
  const bench = `<rect x="-10" y="700" width="1940" height="300" fill="${WOOD_D}"/>
    <path d="M-10 822H1930M-10 910H1930" stroke="#6E4426" stroke-width="5"/>
    <path d="M300 760h90M520 852h70M1140 770h120M1420 862h80M820 940h110" stroke="#7A4C2A" stroke-width="4" stroke-linecap="round"/>
    ${piece(`<rect x="-10" y="684" width="1940" height="46"`, WOOD, { dx: 0, dy: 8 })}`;
  // Zollstock zusammengeklappt + Bleistift auf der Werkbank
  const ruler = `<g transform="translate(120 640) rotate(-3)">
    ${piece(`<rect x="0" y="0" width="230" height="34" rx="3"`, YELLOW, { dx: 4, dy: 5 })}
    ${piece(`<rect x="0" y="0" width="230" height="34" rx="3" transform="translate(226 2) rotate(-14)"`, YELLOW, { dx: 4, dy: 5 })}
    <path d="M20 0v12M40 0v8M60 0v12M80 0v8M100 0v16M120 0v8M140 0v12M160 0v8M180 0v12M200 0v8" stroke="${INK}" stroke-width="3"/>
    <circle cx="228" cy="18" r="6" fill="${PAPER}" stroke="${INK}" stroke-width="3"/></g>`;
  const pencil = `<g transform="translate(1440 650) rotate(-9)">
    ${piece(`<path d="M0 6h250v26H0z"`, YELLOW, { dx: 4, dy: 5 })}
    ${piece(`<path d="M250 6l44 13-44 13z"`, '#F2D3A0', { dx: 4, dy: 5 })}
    <path d="M280 15l14 4-14 4z" fill="${INK}"/>
    ${piece(`<rect x="-30" y="6" width="34" height="26" rx="4"`, '#FF8FB0', { dx: 4, dy: 5 })}
    <path d="M10 19h230" stroke="#E0A93A" stroke-width="4"/></g>`;
  return sceneSvg(`<defs>${holes}</defs>
    <rect width="1920" height="992" fill="${WALL}"/>
    <rect width="1920" height="700" fill="url(#est-peg)"/>
    <g opacity=".55">${hammer}${saw}${wrench}${level}${square}</g>${bench}<g class="est-props">${ruler}${pencil}</g>`, 'est-scene');
}
