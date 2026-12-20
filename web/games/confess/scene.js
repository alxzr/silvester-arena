// Hand aufs Herz – Kulisse „Beichtstuhl“: dunkles Holz, Gitterfenster links und rechts, geschnitzte
// Kante oben, warmer Lichtschein in der Mitte, Kniebank unten. Keine Herz-Tapete.
import { piece, sceneSvg, INK } from '../kit/collage.js';

const WOOD = '#3B1424';
const WOOD_LINE = '#30101D';
const FRAME = '#6B2A3E';
const SLAT = '#5A2235';
const HOLE = '#1E0812';
const GLOW = '#55203A';
const GLOW_2 = '#6A2944';

function lattice(x, y, w, h, id) {
  return `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></clipPath>
    ${piece(`<rect x="${x - 26}" y="${y - 26}" width="${w + 52}" height="${h + 52}" rx="6"`, FRAME)}
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#cf-grid)" clip-path="url(#${id})" stroke="${INK}" stroke-width="4"/>
    <path d="M${x - 26} ${y + h / 2}h${w + 52}" stroke="${INK}" stroke-width="4"/>
    <rect x="${x - 26}" y="${y + h / 2 - 12}" width="${w + 52}" height="24" fill="${FRAME}" stroke="${INK}" stroke-width="4"/>`;
}

export function confessionScene() {
  const defs = `<pattern id="cf-grid" width="58" height="58" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="58" height="58" fill="${HOLE}"/><rect width="14" height="58" fill="${SLAT}"/><rect width="58" height="14" fill="${SLAT}"/></pattern>
    <pattern id="cf-planks" width="160" height="992" patternUnits="userSpaceOnUse"><path d="M0 0V992" stroke="${WOOD_LINE}" stroke-width="6"/><path d="M80 120c6 30-6 60 0 90M40 520c6 30-6 60 0 90M120 760c6 30-6 60 0 90" stroke="${WOOD_LINE}" stroke-width="4" fill="none"/></pattern>`;
  // Warmer Lichtschein (flach, zwei Stufen statt Verlauf)
  const glow = `<ellipse cx="960" cy="430" rx="760" ry="420" fill="${GLOW}"/><ellipse cx="960" cy="430" rx="560" ry="300" fill="${GLOW_2}" opacity=".55"/>`;
  // Geschnitzte Kante oben mit Zähnchen
  const dentils = Array.from({ length: 40 }, (_, i) => `<rect x="${i * 50 + 6}" y="44" width="28" height="22" fill="${FRAME}" stroke="${INK}" stroke-width="3"/>`).join('');
  const cornice = `${piece(`<rect x="-10" y="-10" width="1940" height="56"`, FRAME, { dx: 0, dy: 8 })}${dentils}`;
  // Kniebank
  const kneeler = `<rect x="-10" y="760" width="1940" height="240" fill="#2A0C18"/>
    ${piece(`<rect x="-10" y="716" width="1940" height="50"`, '#7A3248', { dx: 0, dy: 8 })}
    <path d="M-10 740H1930" stroke="#5A2235" stroke-width="4"/>`;
  return sceneSvg(`<defs>${defs}</defs><rect width="1920" height="992" fill="${WOOD}"/><rect width="1920" height="992" fill="url(#cf-planks)"/>
    ${glow}${lattice(60, 110, 230, 560, 'cf-l')}${lattice(1630, 110, 230, 560, 'cf-r')}${cornice}${kneeler}`, 'cf-scene');
}
