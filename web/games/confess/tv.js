// Hand aufs Herz – geheime Beichte am Handy, der TV verrät nur, wie viele „Ja“ gesagt haben.
// Datenschutz ist der Kern: Einzelantworten erscheinen nie auf dem TV und nie auf fremden Handys.
import { freshPool, topUp } from '../../core/used-store.js';
import { RoundGame, ROW_STEP } from '../kit/rounds.js';
import { STATEMENTS } from './statements.js';
import { validAnswer, scoreRound, pickStatements, isDoubleRound } from './logic.js';
import { shuffle } from '../../shared/util.js';
import { seasonInfo, seasonPool } from '../kit/season.js';
import { esc } from '../../tv/dom.js';
import { topOf } from '../../core/highlights.js';

const ROUNDS = [6, 10, 15];
const FLIP_START = 0.5; // s bis zur ersten Hand
const FLIP_STEP = 0.75; // s zwischen den Händen

export default {
  id: 'confess',
  title: 'Hand aufs Herz',
  icon: '🤚',
  blurb: 'Geheim beichten, dann tippen: Wie viele von euch haben das schon mal gemacht?',
  rules: ["Eine Aussage – geheim am Handy: Trifft das auf dich zu? Ja oder Nein.", "Dazu tippen: Wie viele von uns sagen Ja?", "Der Fernseher verrät nur die Anzahl, nie wer. Gut getippt = Punkte."],
  minPlayers: 3, // mit zwei Leuten wäre jede Antwort zuordenbar
  maxPlayers: 4,
  options: [
    { key: 'rounds', label: 'Runden', choices: ROUNDS.map((n) => ({ value: n, label: String(n) })), default: 10 },
    { key: 'spice', label: 'Schärfe', choices: [{ value: 'mild', label: 'Harmlos' }, { value: 'spicy', label: 'Pikant' }], default: 'spicy' },
  ],
  create: (ctx) => new ConfessTv(ctx),
};

class ConfessTv extends RoundGame {
  constructor(ctx) {
    super(ctx, { title: 'Hand aufs Herz', icon: '🤚', answerMs: 30000, revealMs: 11000, className: 'confess', used: 'confess', usedKey: (r) => r.t });
    this.count = ROUNDS.includes(ctx.options.rounds) ? ctx.options.rounds : 10;
    this.spicy = ctx.options.spice !== 'mild';
    this.n = this.players.length;
  }

  buildRounds() {
    const info = seasonInfo(this.ctx);
    const all = seasonPool(STATEMENTS.filter((x) => this.spicy || !x.spicy), info); // Modus „Aus“: ohne Silvester
    const bank = freshPool('confess', all, (x) => x.t, this.count);
    return topUp(pickStatements(bank, this.count, { spicy: this.spicy, season: info.level }), this.count, bank, all).map((st, i) => ({ ...st, double: isDoubleRound(i) }));
  }

  introHtml(r) {
    if (r.double) return '<div class="cf-double">🔥 Doppelte Punkte! 🔥</div>';
    return `<div class="sub">${r.s ? '🎆 Silvester-Beichte' : 'Hand aufs Herz …'}</div>`;
  }

  promptHtml(r) {
    return `${r.double ? '<div class="cf-badge">🔥 Doppelte Punkte</div>' : ''}
      <div class="q cf-q">${esc(r.t)}</div>
      <div class="hint">Geheim am Handy: <b>Ja oder Nein?</b> · Und wie viele von euch sagen Ja?</div>`;
  }

  highlights() {
    return topOf(this.exact ?? {}, { min: 2 }).map((id) => ({ id, icon: '🔍', title: 'Menschenkenner', text: `${this.byId[id].name} hat euch ${this.exact[id]}× genau durchschaut` }));
  }

  inputView(r) {
    return { view: 'confess.answer', statement: r.t, n: this.n, double: !!r.double };
  }

  checkAnswer(r, id, value) {
    return validAnswer(value, this.n) ? { ok: true, final: true } : null;
  }

  score(r, answers) {
    const valid = {};
    for (const [id, a] of Object.entries(answers)) {
      const v = validAnswer(a.value, this.n);
      if (v) valid[id] = v;
    }
    const { yes, total, gains, order } = scoreRound(valid, this.n, r.double);
    this.exact ??= {};
    if (total >= 3) for (const o of order) if (o.exact) this.exact[o.id] = (this.exact[o.id] ?? 0) + 1;

    // Hände in zufälliger Reihenfolge umdrehen – ohne jede Zuordnung zu Spielern.
    const hands = shuffle([...Array(total)].map((_, i) => i < yes));
    const handsHtml = hands
      .map((y, i) => `<div class="cf-hand ${y ? 'yes' : 'no'}" style="animation-delay:${FLIP_START + i * FLIP_STEP}s">
          <div class="face back">?</div>
          <div class="face front"><span class="ic">${y ? '✋' : '🙅'}</span><span class="lb">${y ? 'Ja' : 'Nein'}</span></div>
        </div>`)
      .join('');
    const countAt = FLIP_START + total * FLIP_STEP + 0.4;

    const rows = order
      .map((o) => {
        const tag = o.exact ? ' <span class="gold">· Volltreffer!</span>' : o.points > 0 ? ' <span class="cf-near">· knapp dran</span>' : '';
        return this.resultRow(o.id, `tippt <b>${o.guess}</b>${tag}`, o.points);
      })
      .join('');
    const silent = this.players.filter((p) => !(p.id in valid)).map((p) => this.name(p.id));

    let headline = yes === 1 ? 'sagt: Hab ich schon gemacht!' : 'sagen: Hab ich schon gemacht!';
    if (yes === 0) headline = 'Niemand! Lauter Unschuldslämmer.';
    else if (yes === total && total > 1) headline = 'Alle! Ihr seid mir welche.';
    const countHtml = `<span class="big">${yes}</span><span class="of">von ${total}</span><span class="txt">${headline}</span>`;

    const lines = {};
    for (const o of order) {
      lines[o.id] = `Dein Tipp: ${o.guess} · Ja gesagt: ${yes} von ${total}${o.exact ? ' · Volltreffer!' : o.points > 0 ? ' · knapp dran!' : ''}`;
    }

    // Weniger als drei Antworten → Zahl würde Einzelne verraten: nicht auflösen, keine Punkte.
    if (total < 3) {
      return {
        gains: {},
        html: `<div class="q cf-rq">${esc(r.t)}</div><div class="cf-count" style="animation:none;opacity:1"><span class="txt">Zu wenige Antworten – Geheimnisse bleiben geheim. 🤐</span></div>`,
        lines: Object.fromEntries(Object.keys(valid).map((id) => [id, 'Zu wenige Antworten – diesmal wird nichts verraten.'])),
      };
    }
    const html = total
      ? `<div class="q cf-rq">${esc(r.t)}</div>
        <div class="cf-hands">${handsHtml}</div>
        <div class="cf-count" style="animation-delay:${countAt}s">${countHtml}</div>
        <div class="cf-after" style="animation-delay:${countAt + 0.6}s;--rr-base:${(countAt + 0.7).toFixed(2)}s">
          ${rows ? `<div class="rr-list cf-rows">${rows}</div>` : ''}
          ${r.double ? '<div class="note">🔥 Doppelte Punkte in dieser Runde</div>' : ''}
          ${silent.length ? `<div class="note">Keine Antwort: ${silent.join(', ')}</div>` : ''}
        </div>`
      : `<div class="q cf-rq">${esc(r.t)}</div><div class="note">Niemand hat geantwortet – Geheimnisse bleiben Geheimnisse.</div>`;
    const nRows = order.length;
    return { gains, html, lines, revealDelayMs: Math.round((countAt + 0.7 + Math.max(0, nRows - 1) * ROW_STEP + 0.6) * 1000) };
  }
}
