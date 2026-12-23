// Flunkerfakten – verblüffende Behauptung auf dem TV: wahr oder gelogen? Alle tippen am Handy,
// setzen vorsichtig oder sicher, der Schnellste mit richtigem Tipp bekommt einen Tempo-Bonus.
import { RoundGame, ROW_STEP } from '../kit/rounds.js';
import { FACTS, CATEGORIES } from './facts.js';
import { scoreRound, chooseFacts, validTip, BETS, FAST_BONUS } from './logic.js';
import { seasonInfo } from '../kit/season.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml } from '../../tv/avatar.js';
import { topOf } from '../../core/highlights.js';
import { icon } from '../../shared/icons.js';
import { officeScene, detectorHtml, stampToolHtml, BET_ICONS } from './scene.js';
import { calm } from '../kit/scraps.js';
import { MIX_SHORT } from '../../core/mix.js';
import { SOLO_RECORD } from '../kit/howto.js';

const ROUNDS = [8, 12, 16];
const TIMES = [15, 25];
const STAMP_AT = 0.55; // s: Takt der Auflösung (Erklärung und Karten folgen darauf)
const HIT_AT = STAMP_AT + 0.18; // s bis der Stempel aufschlägt – bis dahin ist nichts von der Lösung zu sehen
const KEY = (f) => f.s;

export default {
  id: 'fib',
  title: 'Flunkerfakten',
  blurb: 'Verblüffende Behauptungen – wahr oder gelogen? Tippen, Einsatz wählen, und wer schnell richtig liegt, kriegt extra.',
  howto: (n) => ({
    goal: 'Durchschau, welche Behauptung wahr und welche gelogen ist.',
    play: ['Der Fernseher zeigt eine Behauptung – tipp am Handy WAHR oder GELOGEN.', `Dazu wählst du deinen Einsatz: vorsichtig oder sicher. Zeit je Aussage: ${TIMES.join(' oder ')} Sekunden.`],
    points: [
      `Vorsichtig: richtig +${BETS.safe.right}, falsch ${BETS.safe.wrong}. Sicher: richtig +${BETS.sure.right}, falsch −${-BETS.sure.wrong}.`,
      n !== 1 && `Wer als Schnellster richtig liegt, kriegt +${FAST_BONUS} Tempo-Bonus.`,
    ],
    special: ['Kein Tipp: keine Punkte, aber auch kein Abzug.', n === 1 && SOLO_RECORD],
  }),
  minPlayers: 1,
  maxPlayers: 4,
  kind: 'quiz', // Spielart auf Karte und Plakat (web/core/game-meta.js)
  duration: { rounds: 'rounds', round: 10, time: 'time', share: 0.6 }, // grobe Dauer: je Aussage: Intro 2,6 s + Auflösung 7 s, Antwortzeit meist zu 60 % genutzt
  options: [
    { key: 'rounds', label: 'Aussagen', choices: ROUNDS.map((n) => ({ value: n, label: String(n) })), default: 12 },
    { key: 'time', label: 'Zeit je Aussage', choices: TIMES.map((n) => ({ value: n, label: `${n} s` })), default: 15 },
  ],
  create: (ctx) => new FibTv(ctx),
};

export const verdict = (t) => (t ? 'WAHR' : 'GELOGEN');

class FibTv extends RoundGame {
  constructor(ctx) {
    const seconds = TIMES.includes(ctx.options.time) ? ctx.options.time : 15;
    // revealLayout 'cards': Die Auflösung zeigt je Person eine vollständige Karte (Tipp, Einsatz, Tempo-Bonus,
    // Rundengewinn) – die Rampe unten wäre doppelt und gibt ihren Platz der Bühne (web/tv/stage.js, Phasentabelle).
    super(ctx, { title: 'Flunkerfakten', answerMs: seconds * 1000, revealMs: 7000, className: 'fib', used: 'fib', usedKey: KEY, revealLayout: 'cards' });
    this.count = ROUNDS.includes(ctx.options.rounds) || ctx.options.rounds === MIX_SHORT.fib.rounds ? ctx.options.rounds : 12; // Party-Mix „Kurz“: weniger
    this.stats = { right: {}, sure: {}, fooled: {} };
  }

  buildRounds() {
    return chooseFacts(FACTS, this.count, { season: seasonInfo(this.ctx).level });
  }

  sceneHtml() {
    return officeScene();
  }

  category(f) {
    const c = CATEGORIES[f.c] ?? { label: f.c };
    return `<span class="fib-cat">${esc(c.label)}</span>`;
  }

  fileNo() {
    return `Akte Nr. ${String(this.index + 1).padStart(2, '0')}`;
  }

  introHtml(f) {
    return `<div class="fib-introfile">${this.category(f)}<span class="fib-secret">Geheim</span></div>`;
  }

  introTitle() {
    return this.fileNo();
  }

  promptHtml(f) {
    const long = f.s.length > 120 ? ' long' : '';
    return `<div class="fib-desk">
        <div class="fib-card${long}">${this.category(f)}<div class="q fib-q">${esc(f.s)}</div><div class="fib-file">${this.fileNo()}</div></div>
        ${detectorHtml()}
      </div>`;
  }

  /** Rampe in der Auflösung: richtig gelegen oder reingefallen. */
  revealMark(id) {
    const o = this.lastOrder?.find((x) => x.id === id);
    if (!o) return '<span class="none">kein Tipp</span>';
    return o.ok ? '<span class="won">richtig getippt</span>' : '<span class="lost">reingefallen</span>';
  }

  inputView(f) {
    const c = CATEGORIES[f.c];
    return { view: 'fib.answer', statement: f.s, cat: c ? c.label : '' };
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
    for (const p of this.players) if (!order.some((o) => o.id === p.id)) rows.push(this.row(p.id, '<span class="fib-line muted">kein Tipp</span>', 0));
    const lines = {};
    for (const o of order) lines[o.id] = `${o.ok ? 'Richtig' : 'Daneben'} · ${verdict(o.pick)} · ${BETS[o.bet].label}`;
    const rowsAt = STAMP_AT + 1.35;
    const html = `
      <div class="fib-verdict" style="--hit:${HIT_AT.toFixed(2)}s">
        <div class="fib-card small${f.s.length > 120 ? ' long' : ''}">${this.category(f)}<div class="fib-q">${esc(f.s)}</div>
          <div class="fib-ink"><div class="fib-stamp ${f.t ? 'true' : 'false'}"><span>${verdict(f.t)}</span></div></div>
        </div>
        ${stampToolHtml(f.t, HIT_AT)}
      </div>
      <div class="fib-x" style="animation-delay:${(STAMP_AT + 0.6).toFixed(2)}s"><b class="${f.t ? 'yes' : 'no'}">${f.t ? 'Stimmt:' : 'In Wahrheit:'}</b> ${esc(f.x)}</div>
      <div class="rr-list fib-rows" style="--rr-base:${rowsAt.toFixed(2)}s">${rows.join('')}</div>`;
    // Stempel-Knall genau beim Aufschlag (ruhige Darstellung: der Abdruck steht sofort da), dann rieseln die Fetzen
    const hitMs = calm() ? 0 : HIT_AT * 1000;
    this.later(hitMs, () => this.ctx.sound.hit?.(1));
    if (hitMs) this.later(hitMs + 130, () => this.ctx.sound.crunch?.());
    const revealDelayMs = Math.round((rowsAt + Math.max(0, rows.length - 1) * ROW_STEP + 0.6) * 1000);
    return { gains, html, lines, revealDelayMs };
  }

  tipRow(o) {
    const tag = `<span class="fib-pick ${o.pick ? 'w' : 'l'}">${verdict(o.pick)}</span>`;
    const bet = `<span class="fib-bet ${o.bet}">${BET_ICONS[o.bet]}${BETS[o.bet].label}</span>`;
    const res = `<span class="fib-res-ic">${icon(o.ok ? 'check' : 'cross', { title: o.ok ? 'richtig' : 'falsch' })}</span>`;
    const fast = o.fast ? `<span class="fib-fast">${icon('bolt')}Tempo +${FAST_BONUS}</span>` : '';
    return this.row(o.id, `<span class="fib-line">${res}${tag}</span><span class="fib-line">${bet}${fast}</span>`, o.points);
  }

  /** Wie resultRow, zeigt aber auch Minuspunkte. */
  row(id, text, gain) {
    const p = this.byId[id];
    const g = Number(gain) || 0;
    const shown = g > 0 ? `+${g}` : g < 0 ? `−${-g}` : '0';
    return `<div class="rr ${g > 0 ? 'win' : g < 0 ? 'minus' : ''}" data-gain="${g}" style="--c:${esc(p.color)}">${avatarHtml(p, 64, { mood: this.faceMood(id, g) })}<span class="nm ${String(p.name).length > 9 ? 'long' : ''}">${esc(p.name)}</span><span class="val">${text}</span><span class="gain ${g < 0 ? 'neg' : g === 0 ? 'zero' : ''}" ${g > 0 ? `data-gain-for="${esc(id)}"` : ''}>${shown}</span></div>`;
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
      game: this.cfg.title ?? null,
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
      ...topOf(right, { min: 2 }).map((id) => ({ id, icon: 'search', title: 'Lügendetektor', text: `${n(id)} lag ${right[id]}× richtig` })),
      ...topOf(sure, { min: 3 }).map((id) => ({ id, icon: 'dice', title: 'Zocker', text: `${n(id)} setzte ${sure[id]}× auf „sicher“` })),
      ...topOf(fooled, { min: 2 }).map((id) => ({ id, icon: 'hidden', title: 'Leichtgläubig', text: `${n(id)} fiel ${fooled[id]}× auf eine Lüge herein` })),
    ];
  }
}
