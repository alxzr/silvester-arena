// Hand aufs Herz – geheime Beichte am Handy, der TV verrät nur, wie viele „Ja“ gesagt haben.
// Datenschutz ist der Kern: Einzelantworten erscheinen nie auf dem TV und nie auf fremden Handys.
import { freshPool, topUp } from '../../core/used-store.js';
import { RoundGame } from '../kit/rounds.js';
import { resultLines } from '../kit/result-lines.js';
import { confessionScene, candlesHtml } from './scene.js';
import { icon } from '../../shared/icons.js';
import { STATEMENTS } from './statements.js';
import { validAnswer, scoreRound, pickStatements, isDoubleRound, revealPlan, EXACT, NEAR } from './logic.js';
import { shuffle } from '../../shared/util.js';
import { reelHtml } from '../kit/reel.js';
import { scrapsHtml } from '../kit/scraps.js';
import { seasonInfo, seasonPool } from '../kit/season.js';
import { esc } from '../../tv/dom.js';
import { topOf } from '../../core/highlights.js';
import { MIX_SHORT } from '../../core/mix.js';
import { hurryLine } from '../kit/howto.js';

const ROUNDS = [6, 10, 15];
const CARD_W = 196; // Kartenbreite (px, wie tv.css)
const CARD_GAP = 24;
const COUNT_W = 520; // Platz für die große Zahl zwischen JA und NEIN

export default {
  id: 'confess',
  title: 'Hand aufs Herz',
  blurb: 'Geheim beichten, dann tippen: Wie viele von euch haben das schon mal gemacht?',
  howto: (n) => ({
    goal: 'Tipp richtig, wie viele von euch Ja sagen – wer was gesagt hat, bleibt geheim.',
    play: ['Eine Aussage – sag geheim am Handy: Trifft das auf dich zu? Ja oder Nein.', 'Dazu tippst du: Wie viele von uns sagen Ja? Der Fernseher verrät nur die Anzahl, nie wer.'],
    points: [`Genau getippt: ${EXACT} Punkte, um eins daneben: ${NEAR}.`, 'Jede vierte Runde zählt doppelt.'],
    special: ['Unter drei Antworten wird nichts verraten – dann gibt’s für niemanden Punkte.', (n === 4 || !n) && `Zu viert: ${hurryLine()}`],
  }),
  minPlayers: 3, // mit zwei Leuten wäre jede Antwort zuordenbar
  maxPlayers: 4,
  kind: 'social', // Spielart auf Karte und Plakat (web/core/game-meta.js)
  duration: { rounds: 'rounds', round: 32 }, // grobe Dauer: je Runde: Intro 2,6 s + ca. 18 s Antworten (von 30 s) + Auflösung 11 s
  options: [
    { key: 'rounds', label: 'Runden', choices: ROUNDS.map((n) => ({ value: n, label: String(n) })), default: 10 },
    { key: 'spice', label: 'Schärfe', choices: [{ value: 'mild', label: 'Harmlos' }, { value: 'spicy', label: 'Pikant' }], default: 'spicy' },
  ],
  create: (ctx) => new ConfessTv(ctx),
};

/** Erst ab so vielen Antworten wird aufgelöst und gewertet. */
const MIN_ANSWERS = 3;

class ConfessTv extends RoundGame {
  constructor(ctx) {
    super(ctx, { title: 'Hand aufs Herz', answerMs: 30000, revealMs: 11000, className: 'confess', used: 'confess', usedKey: (r) => r.t, moods: false, staged: true });
    this.count = ROUNDS.includes(ctx.options.rounds) || ctx.options.rounds === MIX_SHORT.confess.rounds ? ctx.options.rounds : 10; // Party-Mix „Kurz“: weniger
    this.spicy = ctx.options.spice !== 'mild';
    this.n = this.players.length;
  }

  buildRounds() {
    const info = seasonInfo(this.ctx);
    const all = seasonPool(STATEMENTS.filter((x) => this.spicy || !x.spicy), info); // Modus „Aus“: ohne Silvester
    const bank = freshPool('confess', all, (x) => x.t, this.count);
    return topUp(pickStatements(bank, this.count, { spicy: this.spicy, season: info.level }), this.count, bank, all).map((st, i) => ({ ...st, double: isDoubleRound(i) }));
  }

  sceneHtml() {
    return confessionScene() + candlesHtml();
  }

  /**
   * Nachzügler-Bremse nur ab vier Aktiven: Gewertet wird erst ab drei Antworten (sonst verriete die Zahl
   * Einzelne). Zu dritt fehlte mit der Bremse dem Letzten oft nur Zeit – und dann gäbe es für niemanden Punkte.
   */
  finishMs(r) {
    return this.players.filter((p) => this.ctx.isConnected(p.id)).length <= MIN_ANSWERS ? 0 : super.finishMs(r);
  }

  introHtml(r) {
    if (r.double) return '<div class="cf-double sticker gold pop">Doppelte Punkte!</div>';
    return `<div class="sub">${r.s ? 'Silvester-Beichte' : 'Ganz ehrlich …'}</div>`;
  }

  /** Die Aussage ist der Witz: groß auf dem Beichtzettel (≥ 64 px, auch in der Auflösung). */
  statement(r, cls) {
    const long = r.t.length > 90 ? ' long' : '';
    return `<div class="q ${cls}${long}">${r.double ? '<span class="cf-x2 sticker gold">×2</span>' : ''}${esc(r.t)}</div>`;
  }

  promptHtml(r) {
    return `${this.statement(r, 'cf-q')}
      <div class="hint cf-hint">${icon('phone')}<span>Geheim am Handy: <b>Ja oder Nein?</b> Und wie viele sagen Ja?</span></div>`;
  }

  /** Rampe in der Auflösung: der eigene Tipp (die Münze zeigt die Punkte). */
  revealMark(id) {
    const o = this.lastOrder?.find((x) => x.id === id);
    if (!o) return null;
    return `<span class="${o.exact ? 'won' : 'none'}">Tipp ${o.guess}${o.exact ? ' · genau!' : o.points > 0 ? ' · knapp' : ''}</span>`;
  }

  highlights() {
    return topOf(this.exact ?? {}, { min: 2 }).map((id) => ({ id, icon: 'search', title: 'Menschenkenner', text: `${this.byId[id].name} hat euch ${this.exact[id]}× genau durchschaut` }));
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
    if (this.exact == null) this.exact = {};
    if (total >= MIN_ANSWERS) for (const o of order) if (o.exact) this.exact[o.id] = (this.exact[o.id] ?? 0) + 1;

    this.lastOrder = order;
    const lines = {};
    for (const o of order) {
      lines[o.id] = resultLines([['Dein Tipp', `${o.guess}× Ja`], ['Ja gesagt', `${yes} von ${total}`]], o.exact ? 'Volltreffer!' : o.points > 0 ? 'knapp dran!' : '');
    }

    // Weniger als drei Antworten → Zahl würde Einzelne verraten: nicht auflösen, keine Punkte.
    if (total < MIN_ANSWERS) {
      this.lastOrder = [];
      return {
        gains: {},
        html: `${this.statement(r, 'cf-rq')}<div class="cf-say">Zu wenige Antworten – Geheimnisse bleiben geheim.</div>`,
        lines: Object.fromEntries(Object.keys(valid).map((id) => [id, 'Zu wenige Antworten – diesmal wird nichts verraten.'])),
      };
    }

    // Karten verdeckt in zufälliger Reihenfolge umdrehen – ohne jede Zuordnung zu Spielern, alle mit gleicher Bewegung,
    // gleichem Ton und einem Takt, der nur von ihrer Anzahl abhängt (revealPlan) –,
    // danach rutschen die JA-Karten nach links, die NEIN-Karten nach rechts, die Zahl steht dazwischen.
    const hands = shuffle([...Array(total)].map((_, i) => i < yes));
    const plan = revealPlan(total);
    const step = CARD_W + CARD_GAP;
    // Bei Einstimmigkeit dieselben Karten symmetrisch um das Ergebnis verteilen.
    const unanimous = yes === 0 || yes === total;
    const left = unanimous ? Math.floor(total / 2) : yes;
    let leftIndex = 0;
    let rightIndex = 0;
    const handsHtml = hands
      .map((y, i) => {
        const x0 = (i - (total - 1) / 2) * step;
        const onLeft = unanimous ? i < left : y;
        const x1 = (onLeft ? -1 : 1) * (COUNT_W / 2 + CARD_W / 2 + (onLeft ? leftIndex++ : rightIndex++) * step);
        return `<div class="cf-hand ${y ? 'yes' : 'no'}" style="--x0:${x0.toFixed(0)}px;--x1:${x1.toFixed(0)}px;--d:${plan.flips[i].toFixed(2)}s">
          <div class="cf-lift${i === total - 1 ? ' last' : ''}"><div class="cf-inner"><div class="face back">?</div>
          <div class="face front">${icon(y ? 'handYes' : 'handNo')}<span class="lb">${y ? 'Ja' : 'Nein'}</span></div></div>${yes === 0 ? HALO : ''}</div>
        </div>`;
      })
      .join('');
    let say = '';
    if (yes === 0) say = 'Niemand! Lauter Unschuldslämmer.';
    else if (yes === total && total > 1) say = 'Alle! Ihr seid mir welche.';
    const html = `${this.statement(r, 'cf-rq')}
        <div class="cf-board${yes === total ? ' all' : yes === 0 ? ' none' : ''}" style="--sort:${plan.sortAt.toFixed(2)}s;--count:${plan.countAt.toFixed(2)}s;--land:${plan.landAt.toFixed(2)}s">
          <div class="cf-hands">${handsHtml}</div>
          <div class="cf-count"><span class="big">${reelHtml(yes, { at: plan.countAt + 0.1, dur: 0.45, spin: 5 })}</span> <span class="of">von ${total}</span> <span class="txt">${yes === 1 ? 'sagt' : 'sagen'} Ja</span></div>
          ${yes === total ? `<div class="cf-burst">${scrapsHtml({ bits: 18, dust: 0, rx: 780, ry: 220, fall: 170, size: 32, at: plan.landAt, dur: 1.4, colors: ['#FF5F8A', '#FFD23F', '#FFF4DC', '#2ED3E6'] })}</div>` : ''}
        </div>
        ${say ? `<div class="cf-say" style="animation-delay:${(plan.landAt + 0.15).toFixed(2)}s">${say}</div>` : ''}`;
    const ms = (s) => Math.round(s * 1000);
    const cues = [
      ...plan.flips.map((s) => [ms(s + 0.3), 'hit', 0.5]),
      [ms(plan.flips[total - 1] - 0.75), 'drum', 0.8],
      [ms(plan.sortAt), 'flap'],
      [ms(plan.landAt), 'hit', 1],
    ];
    if (unanimous) cues.push([ms(plan.landAt + 0.1), yes ? 'pop' : 'golden']);
    return { gains, html, lines, revealDelayMs: ms(plan.endAt), cues };
  }
}

/** Heiligenschein über jeder Karte, wenn niemand Ja sagt. */
const HALO = '<svg class="cf-halo" viewBox="0 0 120 44" aria-hidden="true" focusable="false"><ellipse cx="60" cy="22" rx="48" ry="13" fill="none" stroke="#1B1630" stroke-width="15"/><ellipse cx="60" cy="22" rx="48" ry="13" fill="none" stroke="#FFD23F" stroke-width="8"/></svg>';
