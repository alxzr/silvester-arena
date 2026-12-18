// Schätzeisen – alle schätzen eine Zahl, wer am nächsten dran ist, räumt ab.
import { freshPool, topUp } from '../../core/used-store.js';
import { RoundGame } from '../kit/rounds.js';
import { QUESTIONS } from './questions.js';
import { scoreRound, fmt } from './logic.js';
import { shuffle } from '../../shared/util.js';
import { isSilvesterSeason } from '../../tv/midnight.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml } from '../../tv/avatar.js';
import { topOf } from '../../core/highlights.js';

export default {
  id: 'estimate',
  title: 'Schätzeisen',
  icon: '🎯',
  blurb: 'Wie hoch, wie weit, wie viele? Wer am nächsten dran ist, räumt ab.',
  rules: ["Eine Schätzfrage – alle tippen geheim eine Zahl ins Handy.", "Je genauer, desto mehr Punkte (bis 3) – wer am nächsten dran ist, kriegt 2 extra.", "Nicht googeln. 😉"],
  minPlayers: 1,
  maxPlayers: 4,
  options: [
    { key: 'rounds', label: 'Fragen', choices: [{ value: 5, label: '5' }, { value: 8, label: '8' }, { value: 12, label: '12' }], default: 8 },
    { key: 'time', label: 'Zeit', choices: [{ value: 25, label: '25 s' }, { value: 40, label: '40 s' }], default: 40 },
  ],
  create: (ctx) => new EstimateTv(ctx),
};

class EstimateTv extends RoundGame {
  constructor(ctx) {
    const seconds = [25, 40].includes(ctx.options.time) ? ctx.options.time : 40;
    super(ctx, { title: 'Schätzeisen', icon: '🎯', answerMs: seconds * 1000, revealMs: 9000, className: 'estimate', used: 'estimate', usedKey: (q) => q.q });
    this.count = [5, 8, 12].includes(ctx.options.rounds) ? ctx.options.rounds : 8;
  }

  buildRounds() {
    const season = isSilvesterSeason(new Date());
    const pool = freshPool('estimate', QUESTIONS, (q) => q.q, this.count);
    const silvester = shuffle(pool.filter((q) => q.s));
    const rest = shuffle(pool.filter((q) => !q.s));
    // In der Silvesterzeit: ein paar Silvesterfragen, sonst nur gelegentlich eine.
    const nSil = Math.min(silvester.length, season ? Math.min(3, Math.ceil(this.count / 3)) : Math.random() < 0.3 ? 1 : 0);
    const picked = [...silvester.slice(0, nSil), ...rest.slice(0, this.count - nSil)];
    return shuffle(topUp(picked, this.count, pool, QUESTIONS));
  }

  introHtml(q) {
    return `<div class="sub">${q.s ? '🎆 Silvester-Frage' : 'Schätzt mal!'}</div>`;
  }

  promptHtml(q) {
    return `<div class="q">${esc(q.q)}</div><div class="hint">${q.year ? 'Jahreszahl' : `Antwort in <b>${esc(q.u ?? '')}</b>`} · auf dem Handy eintippen</div>`;
  }

  inputView(q) {
    return { view: 'kit.number', prompt: q.q, unit: q.year ? '' : q.u, decimals: !q.year };
  }

  /** Nur echte Zahlen (Handy-Tastatur liefert ≥ 0, max. 12 Stellen). */
  checkAnswer(q, id, value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1e13 ? { ok: true, final: true } : null;
  }

  score(q, answers) {
    const guesses = Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, Number(a.value)]));
    const { gains, order } = scoreRound(q, guesses);
    this.closest ??= {};
    for (const o of order) if (o.closest) this.closest[o.id] = (this.closest[o.id] ?? 0) + 1;
    const unit = q.year ? '' : ` ${esc(q.u ?? '')}`;
    const rows = order
      .map((o) => this.resultRow(o.id, `${fmt(o.guess, q.year)}${unit}${o.closest ? ' <span class="gold">· am nächsten!</span>' : ''}`, o.points))
      .join('');
    const silent = this.players.filter((p) => !(p.id in guesses)).map((p) => this.name(p.id));
    const lines = {};
    for (const o of order) {
      lines[o.id] = `Du: ${fmt(o.guess, q.year)}${q.year ? '' : ` ${q.u ?? ''}`} · richtig: ${fmt(q.a, q.year)}${q.year ? '' : ` ${q.u ?? ''}`}${o.closest ? ' · am nächsten!' : ''}`;
    }
    const html = `
      <div class="q">${esc(q.q)}</div>
      <div class="answer">${fmt(q.a, q.year)}<span class="unit">${unit}</span></div>
      ${this.scale(q, order)}
      ${rows ? `<div class="rr-list">${rows}</div>` : '<div class="note">Niemand hat geschätzt.</div>'}
      ${silent.length ? `<div class="note">Keine Antwort: ${silent.join(', ')}</div>` : ''}
      ${q.n ? `<div class="note">💡 ${esc(q.n)}</div>` : ''}`;
    return { gains, html, lines };
  }

  highlights() {
    return topOf(this.closest ?? {}, { min: 2 }).map((id) => ({ id, icon: '🎯', title: 'Augenmaß des Abends', text: `${this.byId[id].name} lag ${this.closest[id]}× am nächsten dran` }));
  }

  /** Zahlenstrahl: Mitte = richtige Antwort, links zu wenig, rechts zu viel. */
  scale(q, order) {
    if (!order.length) return '';
    const absolute = q.year || q.tol || q.a <= 0;
    const span = absolute ? Math.max(...order.map((o) => Math.abs(o.guess - q.a)), (q.tol?.[2] ?? Math.abs(q.a) * 0.3) || 1) : 1;
    const pos = (g) => {
      let t = absolute ? (g - q.a) / span : g > 0 ? Math.log10(g / q.a) : -1;
      t = Math.max(-1, Math.min(1, t));
      return 50 + t * 45;
    };
    const marks = order
      .map((o, i) => `<div class="est-mark" style="left:${pos(o.guess)}%;--row:${i % 2}">${avatarHtml(this.byId[o.id], 50)}</div>`)
      .join('');
    return `<div class="est-scale"><div class="line"></div><div class="target"></div>${marks}
      <span class="lbl l">${absolute ? 'zu wenig' : '÷10'}</span><span class="lbl r">${absolute ? 'zu viel' : '×10'}</span></div>`;
  }
}
