// Kleine, offline verfügbare Spielillustrationen auf TV und Handy.
const motifs = {
  golf: ['#107862','<ellipse cx="46" cy="72" rx="35" ry="12" fill="#7ad98c"/><ellipse cx="40" cy="72" rx="12" ry="5" fill="#103144"/><path d="M40 72V14" stroke="white" stroke-width="4"/><path d="M42 14l34 13-34 11" fill="#ff6558"/><circle cx="69" cy="64" r="8"/>'],
  tiel: ['#683d87','<path fill="#ffe371" d="M29 40L14 12l22 16-6-21 22 22Q82 33 73 63Q60 89 27 76Q10 59 29 40"/><circle cx="59" cy="44" r="5" fill="#292248"/><circle cx="41" cy="58" r="10" fill="#ff772e"/><path d="M69 45q18 5 7 19l-9-9" fill="#fff1d2"/>'],
  draw: ['#a34e28','<path d="M18 22h60v54H18z"/><path d="M26 61q8-30 17-11t18-10" stroke="#dc5354" stroke-width="6" fill="none"/><path d="M43 69l8-21 28-36 9 8-29 37z" fill="#2a85bf"/>'],
  estimate: ['#205493','<circle cx="46" cy="49" r="34"/><circle cx="46" cy="49" r="24" fill="#e85252"/><circle cx="46" cy="49" r="13"/><path d="M46 49L81 14" stroke="#17254c" stroke-width="6"/><path d="M65 30V17L81 6v10h10L78 30" fill="#ffca55"/>'],
  emoji: ['#713bae','<circle cx="48" cy="43" r="30" fill="#c59aff"/><path d="M48 20l5 18 17 5-17 5-5 17-5-17-17-5 17-5"/><path d="M26 69h44l8 13H18z" fill="#ffc652"/>'],
  confess: ['#a71c4a','<path d="M48 79Q-9 37 25 21Q38 15 48 30Q60 13 73 22Q102 39 48 79"/>'],
  whowould: ['#883552','<path d="M17 25q31 12 62 0 0 49-31 56Q17 74 17 25"/><path d="M26 43q7-7 16 0M54 43q9-7 16 0M37 58q11 14 22 0" fill="none" stroke="#753355" stroke-width="5"/>'],
  timing: ['#245076','<path d="M38 10h20v12H38z"/><circle cx="48" cy="54" r="30" stroke="#ffbf50" stroke-width="6"/><path d="M48 31v23l16 9" stroke="#17254c" stroke-width="6" fill="none"/>'],
  blei: ['#804634','<path d="M24 45h28v36H24z"/><path d="M38 39Q17 33 40 7Q41 17 48 26Q51 38 38 39" fill="#ffc246"/><path d="M53 40l31-27" stroke="#ecdaaf" stroke-width="7"/><ellipse cx="50" cy="39" rx="21" ry="9" fill="#ffc157"/>'],
};

export function badge(id) {
  const [color, art] = motifs[id] || motifs.emoji;
  return `<svg aria-hidden="true" class="game-art" viewBox="0 0 96 96" style="background:linear-gradient(145deg,${color},#12152e)" fill="#fff8e4">${art}</svg>`;
}

export function lights(festive) {
  return `<svg class="garland" viewBox="0 0 1920 110" aria-hidden="true">
    <path d="M0 4 Q240 122 480 4Q720 122 960 4 Q1200 122 1440 4 Q1680 122 1920 4" stroke="#a57a48" stroke-width="4" fill="none"/>
    ${Array.from({length: 40}, (_, i) => {
      const t = (i % 10 + .5) / 10;
      const color = festive ? ['#ffcc6d','#fff3ba'][i%2] : ['#ff8b89','#68ded7','#ffcf69'][i%3];
      return `<circle cx="${i*48+24}" cy="${12+236*t*(1-t)}" r="8" fill="${color}" style="animation-delay:-${i*.23}s"/>`;
    }).join('')}</svg>`;
}

export function partyWindow() {
  const towers = Array.from({length: 21}, (_,i) => {
    const y = 110 - (i*37%83);
    return `<rect x="${i*30}" y="${y}" width="29" height="140" fill="#111631"/>
      ${Array.from({length:8},(_,j) => `<rect x="${i*30+6+j%2*12}" y="${y+10+Math.floor(j/2)*15}" width="6" height="7" fill="${(i+j)%3 ? '#536095' : '#ffc87c'}"/>`).join('')}`;
  }).join('');
  return `<svg class="party-window" aria-hidden="true" viewBox="0 0 640 160" preserveAspectRatio="none">
    <defs><linearGradient id="twilight" x2="0" y2="1"><stop stop-color="#1b2451"/><stop offset="1" stop-color="#b35c77"/></linearGradient></defs>
    <rect width="640" height="160" fill="url(#twilight)"/>
    <path d="M470 12a23 23 0 1 0 26 31q-33 4-26-31" fill="#ffebbc"/>
    ${towers}
    <path d="M210 0V160M420 0V160M0 151H640" stroke="#573343" stroke-width="11"/>
    <path d="M0 0H120Q85 72 38 96L55 160H0M640 0H520Q555 72 602 96L585 160H640" fill="#872e48"/>
    <path d="M0 101L40 95M640 101L600 95" stroke="#fabc62" stroke-width="6"/>
  </svg>`;
}
