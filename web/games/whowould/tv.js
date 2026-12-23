// „Wer von uns …?“ – alle zeigen geheim auf jemanden, wer mit der Mehrheit stimmt, punktet.
import { freshPool, topUp } from '../../core/used-store.js';
import { RoundGame } from '../kit/rounds.js';
import { resultLines, nameOf } from '../kit/result-lines.js';
import { PROMPTS } from './prompts.js';
import { scoreVotes } from './logic.js';
import { shuffle, hasOwn } from '../../shared/util.js';
import { seasonInfo, seasonPool, levelOf } from '../kit/season.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml } from '../../tv/avatar.js';
import { topOf } from '../../core/highlights.js';
import { lights } from '../../shared/art.js';
import { icon } from '../../shared/icons.js';
import { MIX_SHORT } from '../../core/mix.js';
import { hurryLine } from '../kit/howto.js';

const ROUNDS = [6, 10, 15];

export default {
  id: 'whowould',
  title: 'Wer von uns …?',
  blurb: 'Wer würde am ehesten …? Alle zeigen geheim auf jemanden – wer mit der Mehrheit stimmt, punktet.',
  howto: () => ({
    goal: 'Stimm so ab wie die Mehrheit.',
    play: ['„Wer von uns würde am ehesten …?“ – tipp geheim am Handy auf jemanden. Dich selbst wählen ist erlaubt.', 'Pro Frage habt ihr 25 Sekunden.'],
    points: ['Mit der Mehrheit gestimmt: 2 Punkte, bei Gleichstand an der Spitze 1.', 'Wer klar die meisten Stimmen hat – davon mindestens zwei von anderen –, kriegt einen Ehrenpunkt.'],
    special: ['Eine Einzelstimme ist keine Mehrheit: Hat niemand mindestens zwei Stimmen, gibt’s keine Punkte.', hurryLine(20, 'Stimme')],
  }),
  minPlayers: 3,
  maxPlayers: 4,
  kind: 'social', // Spielart auf Karte und Plakat (web/core/game-meta.js)
  duration: { rounds: 'rounds', round: 26 }, // grobe Dauer: je Runde: Intro 2,6 s + ca. 15 s Abstimmen (von 25 s) + Auflösung 8,5 s
  options: [
    { key: 'rounds', label: 'Runden', choices: ROUNDS.map((n) => ({ value: n, label: String(n) })), default: 10 },
    { key: 'spice', label: 'Schärfe', choices: [{ value: 'mild', label: 'Harmlos' }, { value: 'spicy', label: 'Frech' }], default: 'spicy' },
  ],
  create: (ctx) => new WhoWouldTv(ctx),
};

/**
 * Auswahl: in der Silvesterzeit ein gutes Drittel Silvester-Sätze, sonst wenige, bei Modus „Aus“ keine.
 * season: true/false oder Stufe 'season' | 'auto' | 'off' (kit/season.js).
 */
export function pickPrompts(list, count, { spicy, season }, rng = Math.random) {
  const level = levelOf(season);
  const pool = list.filter((p) => (spicy || !p.spicy) && !(level === 'off' && p.s));
  const sil = shuffle(pool.filter((p) => p.s), rng);
  const rest = shuffle(pool.filter((p) => !p.s), rng);
  const nSil = Math.min(sil.length, level === 'season' ? Math.ceil(count / 3) : level === 'off' ? 0 : Math.floor(count / 8));
  return shuffle([...sil.slice(0, nSil), ...rest.slice(0, count - nSil)], rng);
}

/** Satzende ohne führendes „… “ – für Stellen, an denen der Satz in einem Stück steht. */
const tail = (r) => r.t.replace(/^…\s*/, '');

class WhoWouldTv extends RoundGame {
  constructor(ctx) {
    super(ctx, { title: 'Wer von uns …?', answerMs: 25000, revealMs: 8500, className: 'whowould', used: 'whowould', usedKey: (r) => r.t, moodHats: ['ohne'] });
    this.count = ROUNDS.includes(ctx.options.rounds) || ctx.options.rounds === MIX_SHORT.whowould.rounds ? ctx.options.rounds : 10; // Party-Mix „Kurz“: weniger
    this.spicy = ctx.options.spice !== 'mild';
    this.picked = {};
  }

  buildRounds() {
    const info = seasonInfo(this.ctx);
    const all = seasonPool(PROMPTS.filter((p) => this.spicy || !p.spicy), info); // Modus „Aus“: ohne Silvester
    const pool = freshPool('whowould', all, (p) => p.t, this.count);
    return topUp(pickPrompts(pool, this.count, { spicy: this.spicy, season: info.level }), this.count, pool, all);
  }

  /** Papiertheater: Rückwand, Bühnenholz, Schabracke und zwei Vorhänge – einmal gebaut, bleibt über alle Phasen. */
  buildDom() {
    super.buildDom();
    this.refs.root.insertAdjacentHTML('afterbegin', theaterHtml(seasonInfo(this.ctx).season));
    this.refs.spots = this.refs.root.querySelectorAll('.ww-spot');
  }

  render() {
    super.render();
    if (this.phase !== 'reveal') this.refs.spots?.forEach((spot) => spot.classList.remove('on'));
  }

  introHtml(r) {
    return `<div class="sub ww-isub">${r.s ? `${icon('star')} Silvester-Frage` : 'Zeigt mit dem Finger …'}</div>`;
  }

  promptHtml(r) {
    return `<div class="ww-lead">Wer von uns würde am ehesten …</div>
      <div class="q ww-sign">${esc(tail(r))}</div>
      <div class="hint">Geheim am Handy abstimmen – dich selbst wählen ist erlaubt</div>
      <div class="cast">${this.players.map((p) => `<div>${avatarHtml(p, 128)}<span>${esc(p.name)}</span></div>`).join('')}</div>`;
  }

  inputView(r, id) {
    return {
      view: 'kit.choice',
      prompt: `Wer von uns würde am ehesten ${tail(r)}`,
      choices: this.players.map((p) => ({ value: p.id, label: p.id === id ? `${p.name} (ich)` : p.name, color: p.color })),
    };
  }

  checkAnswer(r, id, value) {
    return typeof value === 'string' && hasOwn(this.byId, value) ? { ok: true, final: true } : null;
  }

  score(r, answers) {
    const votes = Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, a.value]));
    const ids = this.players.map((p) => p.id);
    const { counts, top, gains, total, honor } = scoreVotes(votes, ids);
    if (top.length === 1) this.picked[top[0]] = (this.picked[top[0]] ?? 0) + 1;
    // Spannung: Stimm-Klötze stapeln sich von wenig nach viel, Schlagzeile, Krone und Punkte kommen zuletzt.
    // Die Stimmen bleiben geheim – jeder Klotz ist eine neutrale Marke, nicht die Person, die gezeigt hat.
    const order = [...this.players].sort((a, b) => counts[a.id] - counts[b.id]);
    const STEP = 0.24; // s je Klotz
    let t = 0.5;
    const at = {};
    for (const p of order) {
      at[p.id] = t;
      t += Math.max(1, counts[p.id]) * STEP + 0.2;
    }
    const late = t + 0.2; // Schlagzeile, Krone, Scheinwerfer
    const king = top.length === 1 ? top[0] : null;
    // Die Krone fällt erst ganz am Schluss: Wer sie bekommt, steht schon ohne Hut da
    const stands = this.players.map((p, i) => {
      const n = counts[p.id];
      const blocks = Array.from({ length: n }, (_, k) => `<i class="ww-vote" style="--d:${(at[p.id] + k * STEP).toFixed(2)}s"></i>`).join('');
      const cls = `${top.includes(p.id) ? 'top' : ''} ${king === p.id ? 'king' : ''}`;
      return `<div class="ww-stand ${cls}" style="--c:${p.color};--i:${i}">
          <div class="ww-who" data-mood-for="${esc(p.id)}">${king === p.id ? `<span class="ww-crown">${icon('crown')}</span>` : ''}${avatarHtml(p, top.includes(p.id) ? 158 : 112, king === p.id ? { festive: false, hat: 'ohne' } : {})}</div>
          <div class="ww-stack${n ? '' : ' empty'}">${blocks}</div>
          <div class="ww-base" style="--d:${(at[p.id] + n * STEP).toFixed(2)}s"><b class="tnum">${n}</b> ${n === 1 ? 'Stimme' : 'Stimmen'}</div>
          <div class="ww-name">${esc(p.name)}</div>
          ${honor === p.id ? `<span class="sticker pop ww-honor"><span>+1<small>Ehren-<br>punkt</small></span></span>` : ''}
        </div>`;
    }).join('');
    const revealDelayMs = Math.round((late + 0.6) * 1000);
    const names = top.map((id) => this.name(id));
    const headline = !total ? 'Niemand hat abgestimmt.'
      : !top.length ? 'Keine Mehrheit – ihr seid euch völlig uneins!'
      : top.length === 1 ? `Eindeutig: <b style="color:${this.byId[top[0]].color}">${names[0]}</b>!`
      : `Unentschieden!`;
    const lines = {};
    for (const p of this.players) {
      const notes = [];
      if (!(p.id in votes)) notes.push('Du hast nicht abgestimmt.');
      else {
        const self = votes[p.id] === p.id;
        const who = self ? 'dich selbst' : nameOf(this.byId[votes[p.id]]);
        const tail = !top.length ? ' getippt – eine Mehrheit gab es nicht.'
          : !top.includes(votes[p.id]) ? ' getippt – die Mehrheit sah das anders.'
            : top.length > 1 ? ' getippt – Gleichstand, halber Treffer!' : ' getippt – wie die Mehrheit!';
        notes.push(['Du hast auf ', who, tail]);
      }
      if (honor === p.id) notes.push('Und die Mehrheit zeigt auf dich! (+1 Ehrenpunkt)');
      lines[p.id] = resultLines([], ...notes);
    }
    // Bei vier Stimmen können höchstens zwei Personen je zwei Stimmen haben.
    top.forEach((id, i) => {
      const spot = this.refs.spots?.[i];
      if (!spot) return;
      spot.style.setProperty('--x', `${standX(ids.indexOf(id), ids.length)}px`);
      spot.style.setProperty('--d', `${late.toFixed(2)}s`);
      this.later(0, () => spot.classList.add('on'));
    });
    const html = `<div class="ww-top"><div class="ww-lead">Wer von uns würde am ehesten …</div>
        <div class="q ww-sign">${esc(tail(r))}</div></div>
      <div class="ww-head" style="--d:${late.toFixed(2)}s">${headline}</div>
      <div class="ww-bars n${this.players.length}" style="--late:${late.toFixed(2)}s">${stands}</div>`;
    return { gains, html, lines, revealDelayMs };
  }

  /** Ohne Mehrheit lag niemand daneben. */
  revealMood(id) {
    return Object.keys(this.result?.gains ?? {}).length ? super.revealMood(id) : 'normal';
  }

  highlights() {
    return topOf(this.picked, { min: 2 }).map((id) => ({
      id,
      icon: 'crown',
      title: 'Am ehesten …',
      text: `${this.byId[id].name} war ${this.picked[id]}× die klare Wahl`,
    }));
  }
}

/** x-Mitte des i-ten Sockels in der Bühnenöffnung (1400 px breit, ab x = 260). */
function standX(i, n) {
  const w = 1400 / n;
  return Math.round(260 + w * i + w / 2);
}

const INK = '#1B1630';
const RED = '#8F1F2D';
const RED_L = '#C8352D';
const RED_D = '#6D1622';

/** Ein Vorhangflügel (980 × 780) als Papier-Collage: Grundton, helle und dunkle Falten, gewellter Saum. */
function drapeSvg(side) {
  const W = 980;
  const H = 780;
  const folds = Array.from({ length: 14 }, (_, i) => {
    const x = i * 70;
    return `<path d="M${x + 10} 0h20l-4 ${H - 46}h-14z" fill="${RED_L}"/><path d="M${x + 48} 0h16l4 ${H - 46}h-22z" fill="${RED_D}"/>`;
  }).join('');
  const hem = Array.from({ length: 14 }, (_, i) => `q35 ${i % 2 ? 26 : 34} 70 0`).join('');
  const flip = side === 'r' ? ` transform="translate(${W} 0) scale(-1 1)"` : '';
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" focusable="false"><g${flip}>
    <path d="M0 0H${W}V${H - 34}${hem.replace(/q35/g, 'q-35').replace(/ 70 0/g, ' -70 0')}Z" fill="${RED}"/>
    ${folds}
    <path d="M${W - 2} 0V${H - 30}" stroke="${INK}" stroke-width="8"/>
    <path d="M0 ${H - 34}${'q35 30 70 0'.repeat(14)}" stroke="${INK}" stroke-width="6" fill="none"/>
  </g></svg>`;
}

/** Bühne: Rückwand, Holzboden, Schabracke (oben), zwei Vorhänge (fahren auf/zu), Scheinwerfer (Auflösung). */
function theaterHtml(season) {
  const planks = Array.from({ length: 9 }, (_, i) => `<path d="M0 ${790 + i * 24}H1920" stroke="${INK}" stroke-width="3" opacity="${0.25 + i * 0.05}"/>`).join('');
  const joints = Array.from({ length: 24 }, (_, i) => `<path d="M${(i * 173) % 1920} ${790 + (i % 8) * 24}v24" stroke="${INK}" stroke-width="3" opacity=".45"/>`).join('');
  const scal = Array.from({ length: 12 }, () => 'q80 46 160 0').join('');
  return `<div class="ww-scene" aria-hidden="true">
    <svg class="ww-back" viewBox="0 0 1920 992" preserveAspectRatio="none" focusable="false">
      <rect width="1920" height="992" fill="#241330"/>
      <path d="M0 0H1920V770H0z" fill="#2B1838"/>
      ${Array.from({ length: 12 }, (_, i) => `<rect x="${i * 170 + 40}" y="0" width="60" height="770" fill="#241330"/>`).join('')}
      <path d="M0 766H1920V992H0z" fill="#7A4B27"/>
      <path d="M0 766H1920V790H0z" fill="#9C6534" stroke="${INK}" stroke-width="5"/>
      ${planks}${joints}
    </svg>
    <div class="ww-spot"></div><div class="ww-spot"></div>
    <div class="ww-drape l">${drapeSvg('l')}</div><div class="ww-drape r">${drapeSvg('r')}</div>
    <svg class="ww-valance" viewBox="0 0 1920 130" preserveAspectRatio="none" focusable="false">
      <path d="M0 0H1920V84${scal.replace(/q80 46 160 0/g, 'q-80 46 -160 0')}Z" transform="translate(0 0)" fill="${RED}"/>
      <path d="M0 0H1920V84${scal.replace(/q80 46 160 0/g, 'q-80 46 -160 0')}Z" fill="none" stroke="${INK}" stroke-width="6"/>
      ${Array.from({ length: 24 }, (_, i) => `<path d="M${i * 80 + 30} 0v${i % 2 ? 70 : 84}" stroke="${RED_D}" stroke-width="14"/>`).join('')}
      <path d="M0 74${'q80 46 160 0'.repeat(12)}" stroke="var(--accent)" stroke-width="10" fill="none"/>
      <path d="M0 84${'q80 46 160 0'.repeat(12)}" stroke="${INK}" stroke-width="5" fill="none"/>
    </svg>
    ${season ? `<div class="ww-bunting">${lights(true)}</div><div class="confetti-bits"></div>` : ''}
  </div>`;
}
