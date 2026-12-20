// „Wer von uns …?“ – alle zeigen geheim auf jemanden, wer mit der Mehrheit stimmt, punktet.
import { freshPool, topUp } from '../../core/used-store.js';
import { RoundGame } from '../kit/rounds.js';
import { PROMPTS } from './prompts.js';
import { scoreVotes } from './logic.js';
import { shuffle } from '../../shared/util.js';
import { seasonInfo, seasonPool, levelOf } from '../kit/season.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml } from '../../tv/avatar.js';
import { topOf } from '../../core/highlights.js';

const ROUNDS = [6, 10, 15];

export default {
  id: 'whowould',
  title: 'Wer von uns …?',
  icon: '👉',
  blurb: 'Wer würde am ehesten …? Alle zeigen geheim auf jemanden – wer mit der Mehrheit stimmt, punktet.',
  rules: ["„Wer von uns würde am ehesten …?“ – geheim am Handy auf jemanden tippen.", "Wer mit der Mehrheit stimmt, bekommt 2 Punkte (bei Gleichstand 1).", "Wer klar die meisten Stimmen hat – davon mindestens zwei von anderen –, kriegt einen Ehrenpunkt."],
  minPlayers: 3,
  maxPlayers: 4,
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
    super(ctx, { title: 'Wer von uns …?', icon: '👉', answerMs: 25000, revealMs: 8500, className: 'whowould', used: 'whowould', usedKey: (r) => r.t });
    this.count = ROUNDS.includes(ctx.options.rounds) ? ctx.options.rounds : 10;
    this.spicy = ctx.options.spice !== 'mild';
    this.picked = {};
  }

  buildRounds() {
    const info = seasonInfo(this.ctx);
    const all = seasonPool(PROMPTS.filter((p) => this.spicy || !p.spicy), info); // Modus „Aus“: ohne Silvester
    const pool = freshPool('whowould', all, (p) => p.t, this.count);
    return topUp(pickPrompts(pool, this.count, { spicy: this.spicy, season: info.level }), this.count, pool, all);
  }

  introHtml(r) {
    return `<div class="sub">${r.s ? '🎆 Silvester-Frage' : 'Zeigt mit dem Finger …'}</div>`;
  }

  promptHtml(r) {
    return `<div class="cast">${this.players.map(p => `<div>${avatarHtml(p,108)}<span>${esc(p.name)}</span></div>`).join('')}</div><div class="ww-lead">Wer von uns würde am ehesten</div><div class="q">${esc(r.t)}</div>
      <div class="hint">Geheim am Handy abstimmen – sich selbst wählen ist erlaubt</div>`;
  }

  inputView(r, id) {
    return {
      view: 'kit.choice',
      prompt: `Wer von uns würde am ehesten ${tail(r)}`,
      choices: this.players.map((p) => ({ value: p.id, label: p.id === id ? `${p.name} (ich)` : p.name, color: p.color })),
    };
  }

  checkAnswer(r, id, value) {
    return typeof value === 'string' && Object.hasOwn(this.byId, value) ? { ok: true, final: true } : null;
  }

  score(r, answers) {
    const votes = Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, a.value]));
    const ids = this.players.map((p) => p.id);
    const { counts, top, gains, total, honor } = scoreVotes(votes, ids);
    if (top.length === 1) this.picked[top[0]] = (this.picked[top[0]] ?? 0) + 1;
    const max = Math.max(1, ...Object.values(counts));
    // Spannung: die Balken bauen sich von wenig nach viel auf, Schlagzeile und Punkte kommen zuletzt.
    const order = [...this.players].sort((a, b) => counts[a.id] - counts[b.id]);
    const step = 0.45;
    const bars = order
      .map((p, i) => {
        const delay = `${0.3 + i * step}s`;
        return `<div class="ww-bar ${top.includes(p.id) ? 'top' : ''} ${top.length === 1 && top[0] === p.id ? 'king' : ''}" style="animation-delay:${delay};--late:${(0.3 + order.length * step + 0.4).toFixed(2)}s">
          ${avatarHtml(p, 64)}<span class="nm">${esc(p.name)}</span>
          <span class="track"><span class="fill" style="width:${(counts[p.id] / max) * 100}%;background:${p.color};animation-delay:${delay}"></span></span>
          <span class="n" style="animation-delay:${0.3 + i * step + 0.55}s">${counts[p.id]}</span></div>`;
      })
      .join('');
    const revealDelayMs = Math.round((0.3 + order.length * step + 0.4) * 1000);
    const late = `style="animation-delay:${(revealDelayMs / 1000 - 0.45).toFixed(2)}s"`;
    const names = top.map((id) => this.name(id));
    const headline = !total ? 'Niemand hat abgestimmt.'
      : !top.length ? 'Keine Mehrheit – ihr seid euch völlig uneins!'
      : top.length === 1 ? `Eindeutig: <b class="gold">${names[0]}</b>!`
      : `Unentschieden: ${names.join(' & ')}`;
    const per = top.length === 1 ? 2 : 1;
    const winners = ids.filter((id) => id in votes && top.includes(votes[id]));
    const lines = {};
    for (const p of this.players) {
      const parts = [];
      if (!(p.id in votes)) parts.push('Du hast nicht abgestimmt.');
      else {
        const mine = this.byId[votes[p.id]]?.name ?? '?';
        const self = votes[p.id] === p.id;
        const who = self ? 'dich selbst' : mine;
        if (!top.length) parts.push(`Du hast auf ${who} getippt – eine Mehrheit gab es nicht.`);
        else if (!top.includes(votes[p.id])) parts.push(`Du hast auf ${who} getippt – die Mehrheit sah das anders.`);
        else if (top.length > 1) parts.push(`Du hast auf ${who} getippt – Gleichstand, halber Treffer!`);
        else parts.push(`Du hast auf ${who} getippt – wie die Mehrheit!`);
      }
      if (honor === p.id) parts.push('Und die Mehrheit zeigt auf dich! 😅 (+1 Ehrenpunkt)');
      lines[p.id] = parts.join(' ');
    }
    const html = `<div class="q">Wer von uns würde am ehesten ${esc(tail(r))}</div>
      <div class="ww-head ww-late" ${late}>${headline}</div>
      <div class="ww-bars">${bars}</div>
      ${winners.length || honor ? `<div class="ww-gains ww-late" ${late}>
        ${winners.length ? `<span class="ww-lbl">Mit der Mehrheit gestimmt:</span>${winners.map((id) => this.gainChip(id, per)).join('')}` : ''}
        ${honor ? `<span class="ww-lbl">Ehrenpunkt 🏅</span>${this.gainChip(honor, 1)}` : ''}
      </div>` : ''}`;
    return { gains, html, lines, revealDelayMs };
  }

  /** Kleiner Punkte-Chip (Avatar, Name, +n) – die Punkte fliegen von hier zur Anzeigetafel. */
  gainChip(id, pts) {
    return `<span class="ww-g">${avatarHtml(this.byId[id], 40)}<span>${this.name(id)}</span><b data-gain-for="${esc(id)}" data-gain-pts="${pts}">+${pts}</b></span>`;
  }

  highlights() {
    return topOf(this.picked, { min: 2 }).map((id) => ({
      id,
      icon: '👉',
      title: 'Am ehesten …',
      text: `${this.byId[id].name} war ${this.picked[id]}× die klare Wahl`,
    }));
  }
}
