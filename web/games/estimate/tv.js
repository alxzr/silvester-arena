// Schätzeisen – alle schätzen eine Zahl, wer am nächsten dran ist, räumt ab.
import { freshPool, topUp } from '../../core/used-store.js';
import { RoundGame } from '../kit/rounds.js';
import { resultLines } from '../kit/result-lines.js';
import { workshopScene } from './scene.js';
import { avatarHtml } from '../../tv/avatar.js';
import { icon } from '../../shared/icons.js';
import { QUESTIONS } from './questions.js';
import { scoreRound, fmt, distUnit } from './logic.js';
import { shuffle } from '../../shared/util.js';
import { seasonInfo, seasonPool, silvesterQuota } from '../kit/season.js';
import { esc } from '../../tv/dom.js';
import { topOf } from '../../core/highlights.js';
import { MIX_SHORT } from '../../core/mix.js';

export default {
  id: 'estimate',
  title: 'Schätzeisen',
  blurb: 'Wie hoch, wie weit, wie viele? Wer am nächsten dran ist, räumt ab.',
  rules: ["Eine Schätzfrage – alle tippen geheim eine Zahl ins Handy.", "Je genauer, desto mehr Punkte (bis 3) – wer am nächsten dran ist, kriegt 2 extra.", "Und: nicht googeln!"],
  minPlayers: 1,
  maxPlayers: 4,
  kind: 'quiz', // Spielart auf Karte und Plakat (web/core/game-meta.js)
  duration: { rounds: 'rounds', round: 10, time: 'time', share: 0.6 }, // grobe Dauer: je Frage: Intro 2,6 s + Auflösung 7,5 s, Antwortzeit meist zu 60 % genutzt
  options: [
    { key: 'rounds', label: 'Fragen', choices: [{ value: 5, label: '5' }, { value: 8, label: '8' }, { value: 12, label: '12' }], default: 8 },
    { key: 'time', label: 'Zeit je Frage', choices: [{ value: 25, label: '25 s' }, { value: 40, label: '40 s' }], default: 40 },
  ],
  create: (ctx) => new EstimateTv(ctx),
};

class EstimateTv extends RoundGame {
  constructor(ctx) {
    const seconds = [25, 40].includes(ctx.options.time) ? ctx.options.time : 40;
    super(ctx, { title: 'Schätzeisen', answerMs: seconds * 1000, revealMs: 7500, className: 'estimate', used: 'estimate', usedKey: (q) => q.q });
    this.count = [5, 8, 12].includes(ctx.options.rounds) || ctx.options.rounds === MIX_SHORT.estimate.rounds ? ctx.options.rounds : 8; // Party-Mix „Kurz“: weniger
  }

  buildRounds() {
    const info = seasonInfo(this.ctx);
    const all = seasonPool(QUESTIONS, info); // Silvester-Modus „Aus“: keine Silvesterfragen
    const pool = freshPool('estimate', all, (q) => q.q, this.count);
    const silvester = shuffle(pool.filter((q) => q.s));
    const rest = shuffle(pool.filter((q) => !q.s));
    // In der Silvesterzeit: ein paar Silvesterfragen, sonst nur gelegentlich eine.
    const nSil = Math.min(silvester.length, silvesterQuota(info.level, Math.min(3, Math.ceil(this.count / 3)), 0.3));
    const picked = [...silvester.slice(0, nSil), ...rest.slice(0, this.count - nSil)];
    return shuffle(topUp(picked, this.count, pool, all));
  }

  sceneHtml() {
    return workshopScene();
  }

  introHtml(q) {
    return `<div class="sub est-tag">${q.s ? 'Silvester-Frage' : 'Schätzt mal!'}</div>`;
  }

  /** Einheit als Stempel auf dem Karoblatt. */
  unitStamp(q) {
    if (q.year) return '<div class="hint est-unit"><small>Antwort als</small><b>Jahreszahl</b></div>';
    if (q.u === 'Uhr') return '<div class="hint est-unit"><small>Antwort als</small><b>Uhrzeit</b></div>';
    return `<div class="hint est-unit"><small>Antwort in</small><b>${esc(q.u ?? '')}</b></div>`;
  }

  promptHtml(q) {
    const long = q.q.length > 95 ? ' long' : '';
    return `<div class="est-sheet${long}"><i class="est-clip l"></i><i class="est-clip r"></i>
      <span class="est-kicker">${q.s ? 'Silvester-Frage' : 'Schätzfrage'} ${this.index + 1}</span>
      <div class="q">${esc(q.q)}</div>
      <div class="est-foot">${this.unitStamp(q)}</div>
    </div>`;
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
    if (this.closest == null) this.closest = {};
    for (const o of order) if (o.closest) this.closest[o.id] = (this.closest[o.id] ?? 0) + 1;
    this.lastOrder = order;
    const lines = {};
    for (const o of order) {
      const unit = q.year ? '' : ` ${q.u ?? ''}`;
      const dist = Math.abs(o.guess - q.a);
      lines[o.id] = resultLines([
        ['Du', `${fmt(o.guess, q.year)}${unit}`.trim()],
        ['Richtig', `${fmt(q.a, q.year)}${unit}`.trim()],
        ['Abstand', `${fmt(dist)}${q.year ? '' : ` ${distUnit(q, dist)}`}`.trim()],
      ], o.closest ? 'am nächsten!' : '');
    }
    // Ablauf: Zählwerk rollt hoch → Zollstock klappt auf → Fähnchen stecken (Weiteste zuerst, Bester zuletzt) → Punkte
    const n = order.length;
    const rulerAt = 1.15;
    const dec = q.year ? 0 : (String(q.a).split('.')[1]?.length ?? 0);
    const unit = q.year ? '' : esc(q.u ?? '');
    const best = order.filter((o) => o.closest);
    const exact = order.filter((o) => o.guess === q.a);
    const who = (list) => list.map((o) => `<b style="color:${this.byId[o.id].color}">${this.name(o.id)}</b>`).join(' und ');
    const bestLine = exact.length
      ? `Volltreffer: ${who(exact)}!`
      : best.length
        ? `Am nächsten dran: ${who(best)} mit ${fmt(best[0].guess, q.year)}${unit ? ` ${unit}` : ''}`
        : n
          ? `Geschätzt: ${fmt(order[0].guess, q.year)}${unit ? ` ${unit}` : ''}`
          : 'Niemand hat geschätzt.';
    const html = `
      <div class="q">${esc(q.q)}</div>
      <div class="answer est-counter"><span class="est-digits" data-count-to="${q.a}" data-count-dec="${dec}" ${q.year ? 'data-count-year="1"' : ''} data-count-ms="1050">${fmt(q.a, q.year)}</span>${unit ? `<span class="unit">${unit}</span>` : ''}</div>
      <div class="est-best">${bestLine}</div>
      ${this.ruler(q, order, rulerAt)}
      ${q.n ? `<div class="est-fact"><b>Gut zu wissen:</b> ${esc(q.n)}</div>` : ''}`;
    const revealDelayMs = n ? Math.round((rulerAt + 0.6 + n * 0.22 + 0.7) * 1000) : 1200;
    return { gains, html, lines, revealDelayMs };
  }

  /** Rampe in der Auflösung: wie weit daneben (statt „+3 Punkte“ – die Münze zeigt die Punkte). */
  revealMark(id) {
    const q = this.round;
    const o = this.lastOrder?.find((x) => x.id === id);
    if (!q || !o) return null;
    const d = Math.abs(o.guess - q.a);
    const sign = o.guess < q.a ? '−' : '+';
    let txt;
    if (d === 0) txt = 'Volltreffer!';
    else if (q.year) txt = `${sign}${fmt(Math.round(d) || 1)} ${Math.round(d) === 1 ? 'Jahr' : 'Jahre'}`;
    else if (q.u === 'Uhr') txt = `${sign}${fmt(d)} ${distUnit(q, d)}`;
    else {
      const pct = (d / Math.abs(q.a || 1)) * 100;
      txt = pct < 1 ? 'knapp daneben' : pct >= 1000 ? 'weit daneben' : `${Math.round(pct)} % daneben`;
    }
    return `<span class="${o.closest || d === 0 ? 'won' : 'none'}">${txt}</span>`;
  }

  highlights() {
    return topOf(this.closest ?? {}, { min: 2 }).map((id) => ({ id, icon: 'target', title: 'Augenmaß des Abends', text: `${this.byId[id].name} lag ${this.closest[id]}× am nächsten dran` }));
  }

  /**
   * Zollstock: Mitte = richtige Antwort, links zu wenig, rechts zu viel. Jede Schätzung steckt als
   * Fähnchen (Avatar + Zahl in Spielerfarbe) im Zollstock; wer nah beieinander liegt, steht eine Reihe höher.
   */
  ruler(q, order, at = 0) {
    if (!order.length) return '';
    const W = 1340;
    const FLAG_W = 176; // Mindestabstand zweier Fähnchen in einer Reihe
    const absolute = q.year || q.tol || q.a <= 0;
    const span = absolute ? Math.max(...order.map((o) => Math.abs(o.guess - q.a)), (q.tol?.[2] ?? Math.abs(q.a) * 0.3) || 1) : 1;
    const flags = order.map((o, i) => {
      let t = absolute ? (o.guess - q.a) / span : o.guess > 0 ? Math.log10(o.guess / q.a) : -2;
      const out = t < -1 ? -1 : t > 1 ? 1 : 0;
      t = Math.max(-1.07, Math.min(1.07, t));
      return { o, x: W / 2 + t * W * 0.44, out, k: order.length - 1 - i };
    });
    // Weit außerhalb der Skala: nebeneinander vom Rand nach innen (der Extremste ganz außen) statt alle auf einem Punkt
    const edge = W * 0.44 * 1.07;
    const outer = (side, dir) => flags.filter((f) => f.out === side).sort((a, b) => dir * (a.o.guess - b.o.guess))
      .forEach((f, i) => { f.x = W / 2 + side * edge - side * i * FLAG_W; });
    outer(-1, 1);
    outer(1, -1);
    // Reihen: links nach rechts, jede Fahne in die unterste Reihe, in der sie Platz hat; sind alle drei Reihen
    // belegt (z. B. vier gleiche Tipps), rückt sie daneben
    const ends = [];
    for (const f of [...flags].sort((a, b) => a.x - b.x || a.o.guess - b.o.guess)) {
      let row = ends.findIndex((x) => f.x - x >= FLAG_W);
      if (row < 0 && ends.length < 3) row = ends.length;
      if (row < 0) {
        row = ends.indexOf(Math.min(...ends));
        f.x = ends[row] + FLAG_W;
      }
      ends[row] = f.x;
      f.row = row;
    }
    const rows = Math.min(3, ends.length);
    const html = flags
      .map((f) => {
        const p = this.byId[f.o.id];
        const val = `${f.out < 0 ? '≪ ' : ''}${fmt(f.o.guess, q.year)}${f.out > 0 ? ' ≫' : ''}`;
        const best = f.o.closest ? ' best' : '';
        return `<div class="est-flag${best}" style="left:${f.x.toFixed(0)}px;--c:${p.color};--row:${f.row};--k:${f.k}">
          ${best ? `<span class="est-crown">${icon('crown')}</span>` : ''}${avatarHtml(p, f.o.closest ? 76 : 62)}<span class="v">${val}</span><i class="pole"></i></div>`;
      })
      .join('');
    return `<div class="est-ruler rows-${rows}" style="--at:${at}s">
      <span class="lbl l">← viel zu wenig</span>
      <div class="est-stick"><div class="est-flags">${html}</div><div class="bar"><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="target"></div></div>
      <span class="lbl r">viel zu viel →</span>
    </div>`;
  }
}
