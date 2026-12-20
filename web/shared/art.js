// Spiel-Embleme und Deko im Bastel-Stil (TV und Handy, offline).
// Embleme: rund wie ausgeschnittenes Papier – Tintenrand, Ring in der Spiel-Akzentfarbe (ui-C 5.5),
// dunkler Grund, Motiv flächig in Papier + Akzent mit Tintenkontur. Kein Verlauf. Lesbar von 44 bis 320 px.

const INK = '#1B1630';
const PAPER = '#FFF4DC';
const RED = '#E8473F';
const o = (w = 3.5) => `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
const DISPLAY = `font-family="'Bricolage Grotesque',sans-serif" font-weight="800"`;

/** id → [Akzent, Grund, Motiv (viewBox 0 0 120 120, innerhalb r≈44 um 60/60)] */
const EMBLEMS = {
  golf: ['#3FBF7A', '#0E1B33', `
    <ellipse cx="60" cy="84" rx="38" ry="13" fill="#3FBF7A" ${o()}/>
    <ellipse cx="72" cy="83" rx="9" ry="3.6" fill="${INK}"/>
    <path d="M72 83V28" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
    <path d="M72 83V28" stroke="${PAPER}" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M74 27l26 10-26 10z" fill="#3FBF7A" ${o()}/>
    <circle cx="40" cy="76" r="8" fill="${PAPER}" ${o()}/>
    <path d="M17 70h11M15 79h9" stroke="${PAPER}" stroke-width="4" stroke-linecap="round"/>`],
  tiel: ['#FFD34D', '#3A2A4A', `
    <path d="M50 44c-7-12-6-23 2-30 0 9 3 18 9 25zM60 40c1-12 7-21 16-23-4 8-5 16-5 25z" fill="#FFD34D" ${o()}/>
    <circle cx="60" cy="66" r="25" fill="#FFD34D" ${o()}/>
    <path d="M37 90c9-7 37-7 47 1l-2 14H39z" fill="#B7B3D9" ${o()}/>
    <circle cx="69" cy="61" r="5" fill="${INK}"/><circle cx="70.6" cy="59.4" r="1.6" fill="${PAPER}"/>
    <circle cx="62" cy="76" r="7" fill="#F2894B"/>
    <path d="M83 62c8 2 9 8 5 12-4-1-7-3-8-6z" fill="${PAPER}" ${o(3)}/>`],
  kork: ['#FF5FA2', '#141A4A', `
    <g transform="rotate(-28 58 78)">
      <path d="M47 104V66c0-8 4-12 6-18V36h12v12c2 6 6 10 6 18v38z" fill="#2E8B62" ${o()}/>
      <rect x="47" y="72" width="24" height="16" fill="#FF5FA2" ${o(3)}/>
      <path d="M53 40h12" stroke="${PAPER}" stroke-width="3" stroke-linecap="round"/>
    </g>
    <rect x="76" y="14" width="13" height="17" rx="4" fill="#D9A441" ${o(3)} transform="rotate(25 82 22)"/>
    <path d="M70 42l-7-6M78 44l2-9M64 50h-9" stroke="${PAPER}" stroke-width="4" stroke-linecap="round"/>
    <circle cx="95" cy="46" r="4" fill="#FF5FA2" ${o(2)}/><circle cx="54" cy="25" r="3.5" fill="${PAPER}"/>`],
  draw: ['#FF9F5A', '#2A1F2E', `
    <rect x="22" y="25" width="60" height="68" rx="3" fill="${PAPER}" ${o()} transform="rotate(-6 52 59)"/>
    <path d="M32 74c6-14 10-21 16-8s10 4 14-10 9 6 12 11" stroke="#FF9F5A" stroke-width="5.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <g transform="rotate(40 82 58)">
      <rect x="76" y="20" width="13" height="56" fill="#FF9F5A" ${o()}/>
      <rect x="76" y="20" width="13" height="9" fill="${PAPER}" ${o(3)}/>
      <path d="M76 76h13l-6.5 15z" fill="${PAPER}" ${o(3)}/>
      <path d="M80.5 85.5h4l-2 5z" fill="${INK}"/>
    </g>`],
  estimate: ['#6FB8FF', '#1D2A3A', `
    <rect x="25" y="30" width="56" height="54" rx="10" fill="#CFE9FF" ${o()}/>
    <path d="M34 42h14M34 50h7" stroke="${PAPER}" stroke-width="5" stroke-linecap="round"/>
    <g transform="rotate(-22 66 76)">
      <rect x="38" y="68" width="64" height="15" rx="1.5" fill="#FFD23F" ${o()}/>
      <path d="M47 68v6M55 68v4M63 68v6M71 68v4M79 68v6M87 68v4M95 68v6" stroke="${INK}" stroke-width="2.4"/>
    </g>`],
  emoji: ['#B98CFF', '#2A1452', `
    <path d="M40 88h40l-5 15H45z" fill="#D9A441" ${o()}/>
    <circle cx="60" cy="56" r="31" fill="#B98CFF" ${o()}/>
    <path d="M60 38l5 12 12 5-12 5-5 12-5-12-12-5 12-5z" fill="${PAPER}" ${o(2.5)}/>
    <path d="M40 45c3-7 8-11 14-12" stroke="${PAPER}" stroke-width="5" fill="none" stroke-linecap="round"/>`],
  fib: ['#E9D9AE', '#22302A', `
    <g transform="rotate(5 58 57)">
      <rect x="31" y="20" width="52" height="70" rx="3" fill="#E9D9AE" ${o()}/>
      <path d="M40 35h32M40 45h34M40 55h26M40 65h30" stroke="${INK}" stroke-width="3.5" stroke-linecap="round" opacity=".55"/>
    </g>
    <g transform="rotate(-16 76 82)">
      <circle cx="76" cy="82" r="18" fill="${PAPER}" stroke="${RED}" stroke-width="5.5"/>
      <path d="M68 74l16 16M84 74L68 90" stroke="${RED}" stroke-width="6" stroke-linecap="round"/>
    </g>`],
  confess: ['#FF5F8A', '#4A0F2A', `
    <path d="M60 100C31 81 19 64 22 48c3-15 25-19 38-4 13-15 35-11 38 4 3 16-9 33-38 52z" fill="#FF5F8A" ${o()}/>
    <path d="M46 66V42a4.5 4.5 0 0 1 9 0v-6a4.5 4.5 0 0 1 9 0v3a4.5 4.5 0 0 1 9 0v4a4.5 4.5 0 0 1 9 0v20c0 10-7 16-16 16-8 0-12-4-16-9l-7-9a4 4 0 0 1 6-5z" fill="${PAPER}" ${o()}/>`],
  whowould: ['#C8352D', '#1A1020', `<g transform="translate(60 62) scale(.8) translate(-60 -60)">
    <path d="M60 26L34 100h52z" fill="${PAPER}" opacity=".16"/>
    <path d="M16 22h24c-2 30 2 56 9 80H16z" fill="#C8352D" ${o()}/>
    <path d="M104 22H80c2 30-2 56-9 80h33z" fill="#C8352D" ${o()}/>
    <path d="M26 26v74M96 26v74" stroke="#7A1520" stroke-width="3"/>
    <rect x="14" y="15" width="92" height="11" rx="2" fill="#8A1A24" ${o(3)}/>
    <text x="60" y="84" text-anchor="middle" ${DISPLAY} font-size="48" fill="${PAPER}" stroke="${INK}" stroke-width="2.5" paint-order="stroke">?</text></g>`],
  timing: ['#D9A441', '#12283A', `
    <rect x="53" y="14" width="14" height="11" rx="2" fill="#D9A441" ${o(3)}/>
    <rect x="47" y="9" width="26" height="8" rx="3" fill="#D9A441" ${o(3)}/>
    <circle cx="60" cy="66" r="35" fill="#D9A441" ${o()}/>
    <circle cx="60" cy="66" r="26" fill="${PAPER}" ${o(3)}/>
    <path d="M60 66L60 40A26 26 0 0 1 83 54z" fill="#D9A441" opacity=".4"/>
    <path d="M60 44v4M60 84v4M38 66h4M78 66h4" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M60 66V50M60 66l11 7" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`],
  blei: ['#C9CDE4', '#120C10', `
    <path d="M57 105c-11 0-15-11-9-20s9-13 9-20c6 6 15 15 13 28-1 7-6 12-13 12z" fill="#FFAA46" ${o()}/>
    <path d="M57 100c-4 0-7-5-4-10 2-3 4-5 4-9 3 4 7 9 5 14-1 3-3 5-5 5z" fill="#FFE2A0"/>
    <g transform="rotate(-18 60 44)">
      <rect x="64" y="38" width="44" height="10" rx="5" fill="#C9CDE4" ${o()}/>
      <ellipse cx="45" cy="43" rx="25" ry="14" fill="#C9CDE4" ${o()}/>
      <path d="M31 42c4-6 10-4 14-8 4 6 11 2 15 6 3 4-4 9-10 8-6 2-13 3-19-6z" fill="${PAPER}" ${o(2.5)}/>
    </g>`],
  slk: ['#7FD6A0', '#1B3326', `<g transform="translate(60 62) scale(.8) translate(-60 -60)">
    <rect x="17" y="27" width="74" height="60" rx="4" fill="#24493A" stroke="#A8703F" stroke-width="7"/>
    <rect x="13.5" y="23.5" width="81" height="67" rx="6" fill="none" ${o(3)}/>
    <text x="50" y="76" text-anchor="middle" ${DISPLAY} font-size="42" fill="${PAPER}">S</text>
    <rect x="78" y="62" width="14" height="34" rx="2" fill="${RED}" ${o(3)} transform="rotate(20 85 79)"/>
    <path d="M91 62c4-6 2-10 6-14" stroke="${PAPER}" stroke-width="3" fill="none" stroke-linecap="round"/>
    <path d="M99 30l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="#7FD6A0" ${o(2)}/></g>`],
};

/** Akzentfarbe je Spiel (für Spiel-CSS, Kopfleisten-Linie usw.). */
export const GAME_ACCENTS = Object.fromEntries(Object.entries(EMBLEMS).map(([id, [acc]]) => [id, acc]));
export const EMBLEM_IDS = Object.keys(EMBLEMS);

/**
 * Rundes Spiel-Emblem als SVG-Text. Größe per CSS (.emblem / --emblem) oder size.
 * @param {string} id Spiel-ID
 * @param {{size?: number}} [opt]
 */
export function badge(id, opt = {}) {
  const [acc, ground, art] = EMBLEMS[id] || EMBLEMS.emoji;
  const size = opt.size ? ` width="${opt.size}" height="${opt.size}"` : '';
  return `<svg aria-hidden="true" focusable="false" class="game-art emblem emblem-${EMBLEMS[id] ? id : 'emoji'}" viewBox="0 0 120 120"${size}>`
    + `<circle cx="60" cy="60" r="56" fill="${acc}" stroke="${INK}" stroke-width="6"/>`
    + `<circle cx="60" cy="60" r="46" fill="${ground}" stroke="${INK}" stroke-width="3"/>`
    + art
    + `</svg>`;
}

/**
 * Papier-Wimpelkette quer über die Bühne (ersetzt die alte Lichterkette).
 * Statisch; mit .sway schaukeln zwei Gruppen abwechselnd (nur transform).
 * Ganzjahr: bunte Wimpel. Saison: Goldfolie, Papier und Nachtblau mit Sternchen.
 */
export function lights(festive) {
  return `<svg class="garland bunting" viewBox="0 0 1920 150" aria-hidden="true" focusable="false">${garlandBody(festive)}</svg>`;
}

/** Inhalt der Wimpelkette (Schnur + Wimpel, Raster 1920 × 150) – zum Einbetten in ein anderes SVG (Kulissen). */
export function garlandBody(festive) {
  const n = 22;
  const w = 1920 / n;
  const sag = (x) => 10 + 70 * Math.sin(Math.PI * ((x / 640) % 1)); // drei Bögen
  const cols = festive ? ['#F2C14E', PAPER, '#3B4C8E', '#F2C14E', '#FF5FA2'] : ['#FF7A3D', PAPER, '#2ED3E6', '#FFD23F', '#FF5FA2', '#B38CFF'];
  const flags = Array.from({ length: n }, (_, i) => {
    const x = i * w + w / 2;
    if (Math.abs(((x / 640) % 1) - 0) < 0.03) return '';
    const y = sag(x);
    const c = cols[i % cols.length];
    const star = festive && i % 5 === 2 ? `<path d="M${x} ${y + 16}l3 6 6 1-4.5 4 1 6.5-5.5-3-5.5 3 1-6.5-4.5-4 6-1z" fill="${INK}" opacity=".55"/>` : '';
    return `<g class="flag ${i % 2 ? 'b' : 'a'}"><path d="M${x - 30} ${y - 2}L${x + 30} ${y + 2}L${x + 2} ${y + 62}z" fill="${c}" ${o(4)}/>${star}</g>`;
  }).join('');
  return `<path d="${Array.from({ length: 97 }, (_, k) => `${k ? 'L' : 'M'}${k * 20} ${sag(k * 20).toFixed(1)}`).join('')}" stroke="${INK}" stroke-width="4" fill="none"/>
    ${flags}`;
}

/** Nachtfenster mit Skyline (nur in der Saison – Ganzjahr liefert ''). */
export function partyWindow(festive = true) {
  if (!festive) return '';
  const towers = Array.from({ length: 21 }, (_, i) => {
    const y = 110 - (i * 37 % 83);
    return `<rect x="${i * 30}" y="${y}" width="29" height="140" fill="#0E1638"/>
      ${Array.from({ length: 8 }, (_, j) => `<rect x="${i * 30 + 6 + j % 2 * 12}" y="${y + 10 + Math.floor(j / 2) * 15}" width="6" height="7" fill="${(i + j) % 3 ? '#3B4C8E' : '#F2C14E'}"/>`).join('')}`;
  }).join('');
  return `<svg class="party-window" aria-hidden="true" viewBox="0 0 640 160" preserveAspectRatio="none">
    <rect width="640" height="160" fill="#16224F"/>
    <path d="M470 12a23 23 0 1 0 26 31q-33 4-26-31" fill="${PAPER}"/>
    ${towers}
    <path d="M0 154H640" stroke="${INK}" stroke-width="12"/>
  </svg>`;
}
