// Flunkerfakten – verblüffende Behauptung auf dem TV: wahr oder gelogen? Alle tippen am Handy,
// setzen vorsichtig oder sicher, der Schnellste mit richtigem Tipp bekommt einen Tempo-Bonus.
import { RoundGame, ROW_STEP } from '../kit/rounds.js';
import { FACTS, CATEGORIES } from './facts.js';
import { scoreRound, chooseFacts, validTip, BETS, FAST_BONUS } from './logic.js';
import { seasonInfo } from '../kit/season.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml } from '../../tv/avatar.js';
import { topOf } from '../../core/highlights.js';

const ROUNDS = [8, 12, 16];
const TIMES = [15, 25];
const STAMP_AT = 0.55; // s bis der Stempel aufschlägt
const KEY = (f) => f.s;

export default {
  id: 'fib',
  title: 'Flunkerfakten',
  icon: '🤥',
  blurb: 'Verblüffende Behauptungen – wahr oder gelogen? Tippen, Einsatz wählen, und wer schnell richtig liegt, kriegt extra.',
  rules: [
    'Der Fernseher zeigt eine Behauptung – am Handy tippen: WAHR oder GELOGEN?',
    `Einsatz wählen: 🛡️ vorsichtig (richtig +${BETS.safe.right}) oder 🔥 sicher (richtig +${BETS.sure.right}, falsch −${-BETS.sure.wrong}).`,
    `Ab 2 Spielern: Wer als Schnellster richtig liegt, kriegt +${FAST_BONUS} Tempo-Bonus.`,
  ],
  minPlayers: 1,
  maxPlayers: 4,
  options: [
    { key: 'rounds', label: 'Aussagen', choices: ROUNDS.map((n) => ({ value: n, label: String(n) })), default: 12 },
    { key: 'time', label: 'Zeit', choices: TIMES.map((n) => ({ value: n, label: `${n} s` })), default: 15 },
  ],
  create: (ctx) => new FibTv(ctx),
};

export const verdict = (t) => (t ? 'WAHR' : 'GELOGEN');

class FibTv extends RoundGame {
  constructor(ctx) {
    const seconds = TIMES.includes(ctx.options.time) ? ctx.options.time : 15;
    super(ctx, { title: 'Flunkerfakten', icon: '🤥', answerMs: seconds * 1000, revealMs: 7000, className: 'fib', used: 'fib', usedKey: KEY });
    this.count = ROUNDS.includes(ctx.options.rounds) ? ctx.options.rounds : 12;
    this.stats = { right: {}, sure: {}, fooled: {} };
  }

  buildRounds() {
    return chooseFacts(FACTS, this.count, { season: seasonInfo(this.ctx).level });
  }

  category(f) {
    const c = CATEGORIES[f.c] ?? { icon: '❓', label: f.c };
    return `<span class="fib-cat">${c.icon} ${esc(c.label)}</span>`;
  }

  introHtml(f) {
    return `<div class="sub">Wahr oder gelogen?</div>${this.category(f)}`;
  }

  promptHtml(f) {
    return `<div class="fib-desk">
        <div class="fib-card">${this.category(f)}<div class="q fib-q">${esc(f.s)}</div><div class="fib-file">Akte Nr. ${String(this.index + 1).padStart(2, '0')}</div></div>
        ${detectorSvg()}
      </div>
      <div class="hint"><span>Am Handy: <b class="fib-w">WAHR</b> oder <b class="fib-l">GELOGEN</b>?</span><span>·</span><span>🛡️ vorsichtig +1</span><span>·</span><span>🔥 sicher +3 / −1</span></div>`;
  }

  inputView(f) {
    const c = CATEGORIES[f.c];
    return { view: 'fib.answer', statement: f.s, cat: c ? `${c.icon} ${c.label}` : '' };
  }

  checkAnswer(f, id, value) {
    return validTip(value) ? { ok: true, final: true } : null;
  }

  score(f, answers) {
    const { gains, order } = scoreRound(f, answers, this.players.length);
    this.lastOrder = order;
    const s = this.stats;
    for (const o of order) {
      if (o.ok) s.right[o.id] = (s.right[o.id] ?? 0) + 1;
      if (o.bet === 'sure') s.sure[o.id] = (s.sure[o.id] ?? 0) + 1;
      if (!f.t && o.pick) s.fooled[o.id] = (s.fooled[o.id] ?? 0) + 1;
    }
    // Tabelle nach Rundengewinn (bei Gleichstand bleibt die Reihenfolge: richtig und schnell zuerst)
    const rows = [...order].sort((a, b) => b.points - a.points).map((o) => this.tipRow(o));
    for (const p of this.players) if (!order.some((o) => o.id === p.id)) rows.push(this.row(p.id, '<span class="muted">kein Tipp</span>', 0));
    const lines = {};
    for (const o of order) lines[o.id] = `${o.ok ? 'Richtig' : 'Daneben'} · ${verdict(o.pick)} · ${BETS[o.bet].label}`;
    const rowsAt = STAMP_AT + 1.35;
    const html = `
      <div class="fib-verdict">
        <div class="fib-card small">${this.category(f)}<div class="fib-q">${esc(f.s)}</div>
          <div class="fib-stamp ${f.t ? 'true' : 'false'}" style="animation-delay:${STAMP_AT}s"><span>${verdict(f.t)}</span></div>
        </div>
      </div>
      <div class="fib-x" style="animation-delay:${(STAMP_AT + 0.6).toFixed(2)}s">${f.t ? '💡' : '🔎 In Wahrheit:'} ${esc(f.x)}</div>
      <div class="rr-list fib-rows" style="--rr-base:${rowsAt.toFixed(2)}s">${rows.join('')}</div>`;
    // Stempel-Knall genau beim Aufschlag
    this.later(STAMP_AT * 1000 + 120, () => this.ctx.sound.hit?.());
    const revealDelayMs = Math.round((rowsAt + Math.max(0, rows.length - 1) * ROW_STEP + 0.6) * 1000);
    return { gains, html, lines, revealDelayMs };
  }

  tipRow(o) {
    const tag = `<span class="fib-pick ${o.pick ? 'w' : 'l'}">${verdict(o.pick)}</span>`;
    const bet = `<span class="fib-bet ${o.bet}">${BETS[o.bet].icon} ${BETS[o.bet].label}</span>`;
    const res = o.ok ? '<span class="fib-ok">✓</span>' : '<span class="fib-no">✗</span>';
    const fast = o.fast ? ` <span class="gold fib-fast">⚡ am schnellsten +${FAST_BONUS}</span>` : '';
    return this.row(o.id, `${res} ${tag} ${bet}${fast}`, o.points);
  }

  /** Wie resultRow, zeigt aber auch Minuspunkte. */
  row(id, text, gain) {
    const p = this.byId[id];
    const g = Number(gain) || 0;
    const shown = g > 0 ? `+${g}` : g < 0 ? `−${-g}` : '0';
    return `<div class="rr ${g > 0 ? 'win' : g < 0 ? 'minus' : ''}" data-gain="${g}">${avatarHtml(p, 52)}<span class="nm">${esc(p.name)}</span><span class="val">${text}</span><span class="gain ${g < 0 ? 'neg' : g === 0 ? 'zero' : ''}" ${g > 0 ? `data-gain-for="${esc(id)}"` : ''}>${shown}</span></div>`;
  }

  /** Auflösung am Handy: persönliches Ergebnis statt der allgemeinen Ansicht. */
  syncPlayer(id) {
    if (this.phase !== 'reveal' || !this.revealed) return super.syncPlayer(id);
    const f = this.round;
    const o = this.lastOrder?.find((x) => x.id === id) ?? null;
    return this.ctx.send(id, {
      type: 'view',
      view: 'fib.result',
      round: this.index,
      rounds: this.rounds.length,
      label: this.roundLabel(),
      score: this.scores[id],
      theme: this.cfg.className,
      truth: f.t,
      text: f.x,
      tip: o ? { pick: o.pick, bet: o.bet, ok: o.ok, fast: o.fast } : null,
      gained: o?.points ?? 0,
    });
  }

  highlights() {
    const { right, sure, fooled } = this.stats;
    const n = (id) => this.byId[id].name;
    return [
      ...topOf(right, { min: 2 }).map((id) => ({ id, icon: '🕵️', title: 'Lügendetektor', text: `${n(id)} lag ${right[id]}× richtig` })),
      ...topOf(sure, { min: 3 }).map((id) => ({ id, icon: '🎲', title: 'Zocker', text: `${n(id)} setzte ${sure[id]}× auf „sicher“` })),
      ...topOf(fooled, { min: 2 }).map((id) => ({ id, icon: '🐑', title: 'Leichtgläubig', text: `${n(id)} fiel ${fooled[id]}× auf eine Lüge herein` })),
    ];
  }
}

/** Lügendetektor: Skala mit ausschlagender Nadel und Papierstreifen mit Kurve (nur CSS-Transform). */
function detectorSvg() {
  const ticks = Array.from({ length: 11 }, (_, i) => {
    const a = (-60 + i * 12) * (Math.PI / 180);
    const r1 = i % 5 ? 118 : 108;
    return `<line x1="${(150 + Math.sin(a) * r1).toFixed(1)}" y1="${(160 - Math.cos(a) * r1).toFixed(1)}" x2="${(150 + Math.sin(a) * 130).toFixed(1)}" y2="${(160 - Math.cos(a) * 130).toFixed(1)}"/>`;
  }).join('');
  // Kurve: zwei gleiche Hälften, damit das Verschieben nahtlos läuft
  let d = 'M0 40';
  for (let x = 10; x <= 800; x += 10) {
    const k = x % 400;
    const y = 40 + Math.sin(k / 9) * (8 + (k % 70 < 20 ? 22 : 4)) * (k % 130 < 60 ? 1 : 0.4);
    d += ` L${x} ${y.toFixed(1)}`;
  }
  return `<div class="fib-detector" aria-hidden="true">
    <div class="fib-gauge">
      <svg viewBox="0 0 300 180">
        <path d="M30 160 A120 120 0 0 1 150 40" stroke="#4fd18b" stroke-width="16" fill="none"/>
        <path d="M150 40 A120 120 0 0 1 270 160" stroke="#ff5a5a" stroke-width="16" fill="none"/>
        <g stroke="#e9dcc0" stroke-width="3">${ticks}</g>
        <text x="58" y="150" fill="#4fd18b" font-size="20" font-weight="900">WAHR</text>
        <text x="172" y="150" fill="#ff7a7a" font-size="20" font-weight="900">LÜGE</text>
      </svg>
      <div class="fib-needle"></div><div class="fib-hub"></div>
    </div>
    <div class="fib-strip"><svg viewBox="0 0 800 80" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="#2b2238" stroke-width="2.5"/></svg></div>
    <div class="fib-lamp"></div>
  </div>`;
}
