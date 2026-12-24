// Zeitgefühl – wer stoppt die unsichtbare Uhr am genauesten? (TV-Seite)
import { seasonInfo } from '../kit/season.js';
import { RoundGame, ROW_STEP } from '../kit/rounds.js';
import { resultLines } from '../kit/result-lines.js';
import { scoreTimes, planRounds, fmtSec, precisionLabel, applyFactor, revealPlan, FINAL_FACTOR, PRECISION, BEST_MAX_ERR } from './logic.js';
import { lowestOf } from '../../core/highlights.js';
import { icon } from '../../shared/icons.js';
import { avatarHtml } from '../../tv/avatar.js';
import { esc } from '../../tv/dom.js';
import { MIX_SHORT } from '../../core/mix.js';
import { scrapsHtml } from '../kit/scraps.js';
import { SOLO_RECORD } from '../kit/howto.js';

const ROUNDS = [5, 8, 12];

/** „1,5 s“ für die Regeln (geschütztes Leerzeichen). */
const sec = (s) => `${String(s).replace('.', ',')}\u00a0s`;
/** Punkte nach Genauigkeit (logic.js: PRECISION), z. B. „Bis 0,05 s daneben 5 Punkte (Punktlandung), bis 0,15 s 3 …“. */
function precisionText() {
  const [[max, pts], ...rest] = PRECISION;
  return `Bis ${sec(max)} daneben ${pts} Punkte (Punktlandung), ${rest.map(([m, p]) => `bis ${sec(m)} ${p}`).join(', ')}.`;
}

export default {
  id: 'timing',
  title: 'Zeitgefühl',
  blurb: 'Stoppuhr starten, sie verschwindet – und genau bei der Zielzeit stoppen. Wer hat die beste innere Uhr?',
  howto: (n) => ({
    goal: 'Stopp deine Uhr genau bei der Zielzeit – im Kopf gezählt.',
    play: [
      'Tipp am Handy START – die Uhr verschwindet nach ein paar Sekunden, später ist sie gleich zugedeckt. Bei der Zielzeit STOPP!',
      'Manche Runden zählen rückwärts – dann tippst du genau bei 0.',
    ],
    points: [
      precisionText(),
      n !== 1 && `Die Genauesten der Runde kriegen +1, wenn sie höchstens ${sec(BEST_MAX_ERR)} daneben liegen – aber nur, wenn mindestens zwei eine Zeit gestoppt haben.`,
      `Die Schlussrunde ist blind und zählt ${FINAL_FACTOR === 2 ? 'doppelt' : `${FINAL_FACTOR}-fach`}.`,
    ],
    special: [
      'Störuhr: Die Uhr am Fernseher geht falsch – nicht hinschauen, im Kopf zählen.',
      'Setzt du bei laufender Uhr aus oder ist dein Handy weg, bist du diese Runde raus. Nach einer Pause starten alle neu.',
      n === 1 && SOLO_RECORD,
    ],
  }),
  minPlayers: 1,
  maxPlayers: 4,
  kind: 'skill', // Spielart auf Karte und Plakat (web/core/game-meta.js)
  duration: { rounds: 'rounds', round: 31 }, // grobe Dauer: je Runde: Intro 2,6 s + ca. 20 s Stoppen (von 30 s) + Auflösung 8 s
  options: [
    { key: 'rounds', label: 'Runden', choices: ROUNDS.map((n) => ({ value: n, label: String(n) })), default: 8 },
  ],
  create: (ctx) => new TimingTv(ctx),
};

class TimingTv extends RoundGame {
  constructor(ctx) {
    // Keine Nachzügler-Bremse (finishMs: 0): Hier ist die Zeit das Spiel – eine gekürzte Frist schnitte laufende Stoppuhren ab.
    super(ctx, { title: 'Zeitgefühl', answerMs: 30000, revealMs: 8000, className: 'timing', finishMs: 0, staged: true });
    this.count = ROUNDS.includes(ctx.options.rounds) || ctx.options.rounds === MIX_SHORT.timing.rounds ? ctx.options.rounds : 8; // Party-Mix „Kurz“: weniger
    this.season = seasonInfo(ctx).season; // Countdown-Runde nur in der Saison mit Mitternacht/🎆
    this.errors = {}; // id → Summe der Abweichungen
    this.played = {}; // id → Anzahl Runden mit Zeit
    this.running = new Set(); // Stoppuhr läuft, noch nicht gestoppt
    this.dropped = new Map(); // Uhr lief, dann ausgesetzt oder Verbindung weg → diese Runde ohne Zeit
  }

  /** Uhrwerk-Kulisse (Messing-Zahnräder auf Petrol) – einmal gebaut, bleibt über alle Phasen. */
  buildDom() {
    super.buildDom();
    this.refs.root.insertAdjacentHTML('afterbegin', clockworkHtml());
  }

  openAnswers() {
    this.running.clear();
    this.dropped.clear();
    this.coverTimer = null;
    this.fakeT0 = null;
    super.openAnswers();
    // Musik hat einen Takt, an dem man mitzählen könnte: Solange gestoppt wird, ist sie still
    this.ctx.sound.mood?.('none');
    // Blind-Runde: Tuch liegt von Anfang an drauf; sonst fällt es, sobald jemand gestartet hat.
    // Störuhr: kein Tuch – die (falsche) Uhr soll ja sichtbar laufen
    this.stopFake();
    this.cover(this.covered(this.round));
  }

  render() {
    if (this.phase !== 'answer' && this.phase !== 'closing') this.cover(this.phase === 'intro');
    super.render();
  }

  reveal() {
    if (this.phase !== 'reveal') this.ctx.sound.mood?.(null); // Musik wieder an
    super.reveal();
  }

  /** Läuft irgendwo eine Uhr, gibt der Fernseher keinen Laut: keine Sekunden-Ticks, keine Spannungsmusik. */
  tick() {
    if (this.phase !== 'answer' || !this.running.size) return super.tick();
    if (this.ctx.now() >= this.deadline) this.reveal();
  }

  /** Liegt das Tuch von Anfang an drauf? (blind, außer bei der Störuhr) */
  covered(r) {
    return !r.visible && r.mode !== 'fake';
  }

  /** Störuhr am TV starten: zählt sichtbar im falschen Tempo (rate) – ab dem ersten START. */
  startFake() {
    if (this.fakeTimer || this.round?.mode !== 'fake') return;
    // Läuft schon seit einem früheren START (Timer nur durch clearTimers weg, z. B. Rückkehr in „closing“) → dort weiter
    if (this.fakeT0 == null) this.fakeT0 = this.ctx.now();
    const t0 = this.fakeT0;
    const rate = this.round.rate ?? 1.2;
    const step = () => {
      const secs = ((this.ctx.now() - t0) / 1000) * rate;
      const box = this.refs?.main?.querySelector?.('.tm-watchbox');
      if (box) {
        const read = box.querySelector('.tm-fakeread');
        if (read) read.textContent = secs.toFixed(1).replace('.', ',');
        const hand = box.querySelector('.tm-fakehand');
        const dial = Number(hand?.dataset.dial) || DIAL;
        hand?.setAttribute('transform', `rotate(${((secs / dial) * 360).toFixed(1)} ${C} ${C})`);
      }
    };
    step();
    this.fakeTimer = this.ctx.every(100, step);
    this.timers.push(this.fakeTimer); // endet spätestens mit der Runde (clearTimers)
  }

  stopFake() {
    this.fakeTimer?.();
    this.fakeTimer = null;
    this.fakeT0 = null;
  }

  /** clearTimers beendet auch Störuhr und Tuch-Timer – die Merker mit löschen, sonst startet beides nie wieder. */
  clearTimers() {
    super.clearTimers();
    this.fakeTimer = null;
    this.coverTimer = null;
  }

  /** Tuch über die Stoppuhr (Klasse am Bühnen-Element, überlebt das Neuzeichnen der Frage). */
  cover(on) {
    this.refs?.root.classList.toggle('tm-covered', !!on);
  }

  /** Die Zeit-Kapsel würde die verstrichene Zeit verraten – hier gibt es keine. */
  renderTimer() {
    this.head.setTime(null);
  }

  renderStatus() {
    super.renderStatus();
    this.refs?.root.classList.toggle('tm-ticking', this.phase === 'answer' && this.running.size > 0);
    // Hinweis nur, solange noch jemand starten muss
    const hint = this.refs?.main?.querySelector?.('.tm-start');
    if (hint) {
      const waiting = this.players.filter((p) => this.ctx.isConnected(p.id) && !this.running.has(p.id) && !this.answers[p.id]);
      hint.hidden = !waiting.length;
      hint.textContent = this.running.size ? 'Noch nicht gestartet? Am Handy START tippen' : 'Am Handy START tippen, wenn du bereit bist';
    }
  }

  onMessage(id, msg) {
    if (!this.hasPlayer(id)) return;
    if (msg.action === 'started') {
      if (this.phase !== 'answer' || msg.round !== this.index || this.answers[id] || this.dropped.has(id)) return;
      this.running.add(id);
      if (this.tense) {
        this.tense = false;
        this.ctx.sound.tension?.(false);
      }
      if (this.round.mode === 'fake') this.startFake();
      else if (!this.coverTimer) {
        // Wie am Handy: nach „visible“ Sekunden verschwindet die Uhr – am TV fällt das Tuch drüber
        const cancel = this.ctx.after(this.round.visible * 1000, () => this.cover(true));
        this.coverTimer = cancel;
        this.timers.push(cancel);
      }
      this.renderStatus();
      // Wer spät startet, wird nicht mitten im Zählen abgeschnitten
      const later = this.ctx.now() + (this.round.target * 2 + 6) * 1000;
      if (later > this.deadline) {
        this.deadline = later;
        this.syncEveryone(); // Timer-Leisten der Handys mitziehen (laufende Stoppuhren bleiben erhalten)
      }
      return;
    }
    if (msg.action === 'answer') this.running.delete(id);
    super.onMessage(id, msg);
    // Abgelehnt (z. B. unplausible Zeit) → Handy bekommt die Eingabe neu statt „Gestoppt ✓“ zu hängen
    if (msg.action === 'answer' && this.phase === 'answer' && msg.round === this.index && !this.answers[id]) this.syncPlayer(id);
  }

  /** Wer mit laufender Uhr aussetzt oder die Verbindung verliert, ist diese Runde raus (zählt als nicht gestoppt). */
  onPlayerLeft(id) {
    if (this.phase === 'answer' && this.running.has(id)) {
      this.running.delete(id);
      this.dropped.set(id, this.ctx.isAway?.(id) ? 'Du hast ausgesetzt.' : 'Verbindung verloren.');
    }
    super.onPlayerLeft(id);
  }

  isDone(id) {
    return super.isDone(id) || this.dropped.has(id);
  }

  syncPlayer(id) {
    if ((this.phase === 'answer' || this.phase === 'closing') && this.dropped.has(id)) {
      return this.ctx.send(id, { type: 'view', round: this.index, rounds: this.rounds.length, label: this.roundLabel(), score: this.scores[id], theme: 'timing', game: this.cfg.title,
        view: 'kit.wait', kind: 'idle', title: 'Diese Runde ohne dich', text: `${this.dropped.get(id)} Deine Messung wurde abgebrochen. Ab der nächsten Runde bist du wieder dabei (nach einer Pause schon früher).` });
    }
    return super.syncPlayer(id);
  }

  /** Nicht auflösen, solange noch eine Stoppuhr läuft. */
  checkAllIn() {
    if ([...this.running].some((id) => !this.answers[id]?.final)) return;
    super.checkAllIn();
  }

  onPause() {
    this.running.clear(); // Handys setzen ihre Uhr bei Pause zurück
    this.dropped.clear(); // … und nach der Pause starten alle diese Runde neu
    // … also auch das Tuch: es fällt nach dem nächsten START wieder im Takt der Handy-Uhr
    this.coverTimer?.();
    this.coverTimer = null;
    // … und die Störuhr: sie läuft erst mit dem nächsten START wieder los (von vorn)
    this.stopFake();
    if (this.phase === 'answer') {
      this.cover(this.covered(this.round));
      const read = this.refs?.main?.querySelector?.('.tm-fakeread');
      if (read) read.textContent = '0,0';
      this.refs?.main?.querySelector?.('.tm-fakehand')?.setAttribute('transform', `rotate(0 ${C} ${C})`);
    }
    this.renderStatus();
  }

  /** Statuszeile: wer seine Stoppuhr gerade laufen hat. */
  statusMark(id) {
    if (this.running.has(id)) return `<span class="tm-run">${icon('clock')} zählt</span>`;
    if (!this.ctx.isConnected(id)) return null; // „setzt aus“ / „Verbindung weg“ aus dem Gerüst
    if (this.dropped.has(id)) return '<span class="think">nächste Runde wieder</span>';
    return '<span class="dots"><i></i><i></i><i></i></span><span class="think">bereit?</span>'; // noch nicht gestartet – „überlegt“ passt hier nicht
  }

  buildRounds() {
    return planRounds(this.count);
  }

  /** Zielzeit plus Luft zum Starten. */
  answerMs(r) {
    return (r.target + 22) * 1000;
  }

  introTitle() {
    return this.round.mode === 'final' ? 'Schlussrunde' : super.introTitle();
  }

  introHtml(r) {
    if (r.mode === 'final') return `<div class="tm-x2 sticker gold pop">Doppelte Punkte!</div><div class="sub tm-isub">${icon('hidden')} Blind – die Uhr bleibt zugedeckt</div>`;
    if (r.mode === 'fake') return `<div class="tm-x2 tm-fakesign sticker pop">Störuhr!</div><div class="sub tm-isub">${icon('clock')} Die Uhr am Fernseher geht falsch – nicht hinschauen</div>`;
    const what = r.mode === 'down' ? `Countdown-Runde${this.season ? ' – bis Mitternacht' : ''}`
      : r.visible ? `Die Uhr verschwindet nach ${r.visible} s` : 'Blind – die Uhr bleibt zugedeckt';
    return `<div class="sub tm-isub">${icon('clock')} ${what}</div>`;
  }

  promptHtml(r) {
    const down = r.mode === 'down';
    const goal = down
      ? `<div class="tm-kick">Countdown ab ${r.target} – tippe genau bei</div><div class="tm-goal"><b class="tnum">0</b></div><div class="tm-sub">${this.season ? 'Mitternacht! Wer trifft den Jahreswechsel?' : 'Null ist das Ziel.'}</div>`
      : `<div class="tm-kick">Stoppe bei genau</div><div class="tm-goal"><b class="tnum">${fmtSec(r.target)}</b><span>Sekunden</span></div>`;
    const hide = r.mode === 'fake' ? 'Störuhr! Diese Uhr geht falsch – nicht hinschauen, im Kopf zählen.'
      : r.visible ? `Die Uhr verschwindet nach ${r.visible} s – dann im Kopf weiterzählen.` : 'Die Uhr ist zugedeckt – im Kopf zählen!';
    const badge = r.mode === 'final' ? `<div class="tm-final">${icon('star')}Schlussrunde · doppelte Punkte</div>` : '';
    return `<div class="tm-stage">${watchHtml(r)}<div class="tm-text">${badge}${goal}<div class="tm-hide">${hide}</div><div class="hint tm-start">Am Handy START tippen, wenn du bereit bist</div></div></div>`;
  }

  inputView(r) {
    return { view: 'timing.play', target: r.target, visible: r.visible, mode: r.mode, factor: r.mode === 'final' ? FINAL_FACTOR : 1 };
  }

  checkAnswer(r, id, value) {
    if (this.dropped.has(id)) return null; // Uhr lief beim Weggehen – diese Runde zählt nicht
    const t = Number(value);
    if (!Number.isFinite(t) || t <= 0.3 || t >= r.target * 4 + 5) return null;
    // Das Handy kann nicht länger gestoppt haben, als die Runde (ohne Pausen) offen ist
    const open = (this.ctx.now() - this.startedAt) / 1000;
    return t <= open + 1.5 ? { ok: true, final: true } : null;
  }

  score(r, answers) {
    const times = Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, Number(a.value)]));
    const final = r.mode === 'final';
    const { gains, order } = applyFactor(scoreTimes(r.target, times), final ? FINAL_FACTOR : 1);
    for (const o of order) {
      this.errors[o.id] = (this.errors[o.id] ?? 0) + o.err;
      this.played[o.id] = (this.played[o.id] ?? 0) + 1;
    }
    const down = r.mode === 'down';
    const late = (o) => o.time >= r.target;
    const n = order.length;
    // Zeiger laufen nacheinander über die Skala bis zu ihrer Zeit: der Weiteste zuerst, der Genaueste zuletzt
    const plan = revealPlan(r.target, order, ROW_STEP);
    const { rowsAt } = plan;
    const rows = order
      .map((o) => {
        const exact = o.err < 0.005;
        const delta = exact ? '±0,00' : `${late(o) ? '+' : '−'}${fmtSec(o.err)}`;
        const direction = exact ? 'im Ziel' : late(o) ? 'zu spät' : 'zu früh';
        const time = `<b class="tm-t tnum">${down ? delta : fmtSec(o.time)}&nbsp;s</b>`;
        const diff = down ? '' : ` <span class="tm-d tnum">${delta}</span>`;
        return this.resultRow(o.id, `${time}${diff} <span class="tm-l">${direction}</span>`, o.points);
      })
      .join('');
    const silent = this.players.filter((p) => !(p.id in times)).map((p) => this.name(p.id));
    const goal = down ? `Countdown ab ${r.target} · Ziel <b>0</b>` : `Ziel <b class="tnum">${fmtSec(r.target)} s</b>`;
    const extra = final ? `<div class="tm-final">${icon('star')}Schlussrunde · doppelte Punkte</div>`
      : r.mode === 'fake' ? `<div class="tm-fakenote">${icon('clock')}<span>Die Störuhr lief ${fakeText(r.rate)}</span></div>` : '';
    const html = `<div class="tm-res">
        ${dialHtml(order.map((o, i) => ({ p: this.byId[o.id], d: o.time - r.target, best: o.best, at: plan.hands[i] })), plan, down ? '0' : fmtSec(r.target))}
        <div class="tm-side">
          <div class="tm-target">${goal}</div>${extra}
          ${rows ? `<div class="rr-list" style="--rr-base:${rowsAt.toFixed(2)}s">${rows}</div>` : '<div class="note">Niemand hat gestoppt.</div>'}
          ${silent.length ? `<div class="note">Keine Zeit: ${silent.join(', ')}</div>` : ''}
        </div>
      </div>`;
    const revealDelayMs = Math.round(plan.endAt * 1000);
    // Räder der Kulisse laufen mit, bis der letzte Zeiger steht
    this.refs?.root.style.setProperty('--tm-run', `${(n ? plan.stops[0] : 0).toFixed(2)}s`);
    const ms = (s) => Math.round(s * 1000);
    const cues = plan.stops.map((s) => [ms(s), 'rim', 0.8]);
    if (n > 1) cues.push([ms(plan.hands[0] - 0.2), 'drum', 0.9]);
    if (plan.spring != null) cues.push([ms(plan.spring + 0.05), 'boing', 1]);
    if (plan.ring != null) cues.push([ms(plan.ring), 'ring']);
    const lines = {};
    const note = final ? 'Schlussrunde: doppelte Punkte' : r.mode === 'fake' ? `Die Störuhr am Fernseher lief ${fakeText(r.rate)}.` : null;
    for (const o of order) {
      const label = precisionLabel(o.err);
      lines[o.id] = down
        ? resultLines([['Getippt', o.err < 0.005 ? 'genau bei 0' : `${fmtSec(o.err)} s ${late(o) ? 'nach' : 'vor'} 0`]], label)
        : resultLines([['Du', `${fmtSec(o.time)} s`], ['Ziel', `${fmtSec(r.target)} s`], [o.err < 0.005 ? 'Abweichung' : late(o) ? 'Zu spät um' : 'Zu früh um', `${fmtSec(o.err)} s`]], label, note);
    }
    return { gains, html, lines, revealDelayMs, cues };
  }

  highlights() {
    // Innere Uhr: kleinste durchschnittliche Abweichung, nur wer mind. die Hälfte der Runden gestoppt hat
    const avg = {};
    for (const [id, n] of Object.entries(this.played)) if (n >= Math.ceil(this.rounds.length / 2)) avg[id] = this.errors[id] / n;
    if (Object.keys(avg).length < 2) return [];
    return lowestOf(avg).map((id) => ({ id, icon: 'clock', title: 'Innere Uhr', text: `${this.byId[id].name} lag im Schnitt nur ${fmtSec(avg[id])} s daneben` }));
  }
}

/** „20 % zu schnell“ / „25 % zu langsam“ */
function fakeText(rate = 1) {
  const pct = Math.round(Math.abs(rate - 1) * 100);
  return `${pct} % zu ${rate > 1 ? 'schnell' : 'langsam'}`;
}

// ---- Gezeichnete Stoppuhr (Papier-Collage: flaches Messing, Tintenrand, harter Schatten) ----
const INK = '#1B1630';
const BRASS = '#D9A441';
const BRASS_D = '#A8742A';
const BRASS_L = '#F2CF7A';
const PAPER = '#FFF4DC';
const WARN = '#FFB020'; // --warn (Störuhr)
const DIAL = 20; // Sekunden pro Umdrehung (lange Runde: 30)
const C = 200;
const R = 150;
const dialOf = (target) => (target >= DIAL ? 30 : DIAL);
const pt = (sec, r = R, dial = DIAL) => {
  const a = -Math.PI / 2 + (sec / dial) * Math.PI * 2;
  return [C + Math.cos(a) * r, C + Math.sin(a) * r];
};
const arc = (from, to, r = R, dial = DIAL) => {
  const [x1, y1] = pt(from, r, dial);
  const [x2, y2] = pt(to, r, dial);
  const large = to - from > dial / 2 ? 1 : 0;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
};

/** Gehäuse: Schatten, Krone, Drücker, Messingring, Zifferblatt-Papier. cx/cy Mitte, r Radius des Zifferblatts. */
function caseSvg(cx, cy, r, crown = true) {
  const k = r / R;
  const btn = (deg) => `<g transform="rotate(${deg} ${cx} ${cy})"><rect x="${cx - 16 * k}" y="${cy - r - 58 * k}" width="${32 * k}" height="${34 * k}" rx="4" fill="${BRASS}" stroke="${INK}" stroke-width="5"/></g>`;
  return `<circle cx="${cx + 12}" cy="${cy + 16}" r="${r + 34 * k}" fill="#0E0C22"/>
    ${crown ? `${btn(-42)}${btn(42)}<rect x="${cx - 22 * k}" y="${cy - r - 74 * k}" width="${44 * k}" height="${40 * k}" rx="6" fill="${BRASS}" stroke="${INK}" stroke-width="5"/>
    <rect x="${cx - 40 * k}" y="${cy - r - 86 * k}" width="${80 * k}" height="${24 * k}" rx="10" fill="${BRASS}" stroke="${INK}" stroke-width="5"/>
    <rect x="${cx - 30 * k}" y="${cy - r - 81 * k}" width="${34 * k}" height="${7 * k}" rx="3" fill="${BRASS_L}"/>` : ''}
    <circle cx="${cx}" cy="${cy}" r="${r + 30 * k}" fill="${BRASS}" stroke="${INK}" stroke-width="6"/>
    <path d="M${cx + (r + 22 * k) * Math.cos(2.4)} ${cy + (r + 22 * k) * Math.sin(2.4)}A${r + 22 * k} ${r + 22 * k} 0 0 0 ${cx + (r + 22 * k) * Math.cos(-0.6)} ${cy + (r + 22 * k) * Math.sin(-0.6)}" stroke="${BRASS_D}" stroke-width="${12 * k}" fill="none"/>
    <path d="M${cx + (r + 20 * k) * Math.cos(3.6)} ${cy + (r + 20 * k) * Math.sin(3.6)}A${r + 20 * k} ${r + 20 * k} 0 0 1 ${cx + (r + 20 * k) * Math.cos(4.4)} ${cy + (r + 20 * k) * Math.sin(4.4)}" stroke="${BRASS_L}" stroke-width="${7 * k}" stroke-linecap="round" fill="none"/>
    <circle cx="${cx}" cy="${cy}" r="${r + 8 * k}" fill="${PAPER}" stroke="${INK}" stroke-width="5"/>`;
}

export function stopwatchSvg(r) {
  const down = r.mode === 'down';
  const fake = r.mode === 'fake';
  const target = r.target;
  const dial = dialOf(target);
  // Im Countdown läuft die Uhr von „target“ nach 0 – gezeigt wird die verstrichene Zeit, Ziel ist also auch hier target
  const visible = Math.min(r.visible ?? 0, target);
  const ticks = Array.from({ length: dial }, (_, i) => {
    const [x1, y1] = pt(i, R - (i % 5 ? 10 : 22), dial);
    const [x2, y2] = pt(i, R, dial);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${INK}" stroke-width="${i % 5 ? 3 : 7}" stroke-linecap="round"/>`;
  }).join('');
  const nums = Array.from({ length: dial / 5 }, (_, k) => k * 5).map((n) => {
    const [x, y] = pt(n, R - 46, dial);
    const label = down ? Math.max(0, target - n) : n;
    return n <= target || !down ? `<text x="${x.toFixed(1)}" y="${(y + 12).toFixed(1)}" text-anchor="middle" font-family="'Bricolage Grotesque',sans-serif" font-size="36" font-weight="800" fill="${INK}">${label}</text>` : '';
  }).join('');
  const [hx, hy] = pt(target, R - 74, dial);
  const [tx, ty] = pt(target, R - 12, dial);
  const [fx, fy] = pt(0, R - 30, dial);
  // Störuhr: statt des Zielzeigers ein laufender Zeiger (dreht per transform, s. startFake); Zielpunkt bleibt
  const hand = fake
    ? `<g class="tm-fakehand" data-dial="${dial}" transform="rotate(0 ${C} ${C})"><line x1="${C}" y1="${C}" x2="${fx.toFixed(1)}" y2="${fy.toFixed(1)}" stroke="${INK}" stroke-width="14" stroke-linecap="round"/><line x1="${C}" y1="${C}" x2="${fx.toFixed(1)}" y2="${fy.toFixed(1)}" stroke="${WARN}" stroke-width="7" stroke-linecap="round"/></g>`
    : `<line x1="${C}" y1="${C}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" stroke="${INK}" stroke-width="14" stroke-linecap="round"/>
      <line x1="${C}" y1="${C}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" stroke="#E8473F" stroke-width="7" stroke-linecap="round"/>`;
  // Hinterlegter Bogen: sichtbarer Teil türkis, verdeckter schraffiert; volle Umdrehung als Kreis (Bogen wäre leer)
  const band = (from, to, stroke) => (to - from >= dial
    ? `<circle cx="${C}" cy="${C}" r="${R - 12}" stroke="${stroke}" stroke-width="26" fill="none"/>`
    : `<path d="${arc(from, to, R - 12, dial)}" stroke="${stroke}" stroke-width="26" fill="none"/>`);
  return `<svg class="tm-watch" viewBox="0 0 400 440" aria-hidden="true" focusable="false">
    <defs><pattern id="tm-hatch" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="14" height="14" fill="${PAPER}"/><rect width="6" height="14" fill="#C9BFA3"/>
    </pattern></defs>
    <g transform="translate(0 36)">
      ${caseSvg(C, C, R)}
      ${!fake && visible < target ? band(visible, target, 'url(#tm-hatch)') : ''}
      ${!fake && visible > 0 ? band(0, visible, '#9ED9C8') : ''}
      ${ticks}${nums}
      ${hand}
      <circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="18" fill="#E8473F" stroke="${INK}" stroke-width="5"/>
      <circle cx="${C}" cy="${C}" r="15" fill="${INK}"/><circle cx="${C}" cy="${C}" r="6" fill="${BRASS}"/>
    </g>
  </svg>`;
}

/** Stoppuhr mit Tuch (fällt drüber, sobald die Uhr am Handy verschwindet) und kleinem Zahnrad, das tickt. */
function watchHtml(r) {
  const read = r.mode === 'fake' ? '<div class="tm-fakeread tnum" aria-hidden="true">0,0</div>' : '';
  return `<div class="tm-watchbox ${r.mode === 'fake' ? 'fake' : ''}">${stopwatchSvg(r)}${read}
    <svg class="tm-cog" viewBox="0 0 64 64" aria-hidden="true"><use href="#tm-gear"/></svg>
    <div class="tm-cloth" aria-hidden="true">${clothSvg()}</div></div>`;
}

function clothSvg() {
  const folds = [70, 130, 190, 250, 310].map((x, i) => `<path d="M${x} ${40 + (i % 2) * 14}C${x - 10} 200 ${x + 16} 320 ${x - 4} ${430 + (i % 2) * 10}" stroke="#7A1A24" stroke-width="16" fill="none" stroke-linecap="round"/>`).join('');
  return `<svg viewBox="0 0 380 480" focusable="false">
    <path d="M60 60C120 6 260 6 320 60C356 150 352 330 366 432q-30 26-58 0q-28 24-56 0q-30 26-60 0q-28 24-58 0q-28 26-58 0C30 330 22 150 60 60z" fill="#C8352D" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>
    ${folds}
    <path d="M86 70C140 34 236 34 290 66" stroke="#E86A5C" stroke-width="12" fill="none" stroke-linecap="round"/>
    ${[18, 76, 134, 192, 250, 308, 366].map((x) => `<path d="M${x} 438v26" stroke="${INK}" stroke-width="5"/><circle cx="${x}" cy="470" r="9" fill="${BRASS}" stroke="${INK}" stroke-width="4"/>`).join('')}
    <text x="190" y="300" text-anchor="middle" font-family="'Bricolage Grotesque',sans-serif" font-size="230" font-weight="800" fill="var(--accent,#FFD23F)" stroke="${INK}" stroke-width="9" paint-order="stroke">?</text>
  </svg>`;
}

/** Zahnrad-Umriss (64×64) für Kulisse und kleines Tick-Rad. */
function gearPath(teeth = 10, ro = 30, ri = 24, hole = 9) {
  const d = [];
  for (let i = 0; i < teeth * 2; i++) {
    const a0 = (i / (teeth * 2)) * Math.PI * 2;
    const a1 = ((i + 1) / (teeth * 2)) * Math.PI * 2;
    const r = i % 2 ? ri : ro;
    d.push(`${i ? 'L' : 'M'}${(32 + Math.cos(a0 + 0.08) * r).toFixed(2)} ${(32 + Math.sin(a0 + 0.08) * r).toFixed(2)}L${(32 + Math.cos(a1 - 0.08) * r).toFixed(2)} ${(32 + Math.sin(a1 - 0.08) * r).toFixed(2)}`);
  }
  return `<path d="${d.join('')}Z" fill="${BRASS}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
    <circle cx="32" cy="32" r="${ri - 7}" fill="none" stroke="${BRASS_D}" stroke-width="3"/>
    <circle cx="32" cy="32" r="${hole}" fill="#0E2030" stroke="${INK}" stroke-width="2.2"/>`;
}

/** Kulisse: Petrol, zwei große angeschnittene Messing-Zahnräder (statisch), Nieten. */
function clockworkHtml() {
  return `<div class="tm-scene" aria-hidden="true">
    <svg width="0" height="0" style="position:absolute"><defs><g id="tm-gear">${gearPath(10)}</g>
      <g id="tm-gear-big">${gearPath(14, 30.5, 26, 6)}<circle cx="21" cy="32" r="3.2" fill="#0E2030" stroke="${INK}" stroke-width="1.4"/><circle cx="43" cy="32" r="3.2" fill="#0E2030" stroke="${INK}" stroke-width="1.4"/><circle cx="32" cy="21" r="3.2" fill="#0E2030" stroke="${INK}" stroke-width="1.4"/><circle cx="32" cy="43" r="3.2" fill="#0E2030" stroke="${INK}" stroke-width="1.4"/></g></defs></svg>
    <svg class="tm-gear g1" viewBox="0 0 64 64"><use href="#tm-gear-big"/></svg>
    <svg class="tm-gear g2" viewBox="0 0 64 64"><use href="#tm-gear-big"/></svg>
    <svg class="tm-gear g3" viewBox="0 0 64 64"><use href="#tm-gear"/></svg>
    <div class="confetti-bits"></div>
  </div>`;
}

/**
 * Auflösung: dasselbe Zifferblatt, Zielmarke oben (12 Uhr), Skala ± span als Bogen (±135°).
 * marks: [{p, d (Abweichung in s, Vorzeichen), best, at (Start in s)}] – sortiert nach Genauigkeit (Bester zuerst).
 * plan: revealPlan() – bei einer Punktlandung klingelt die Uhr, bei großer Abweichung springt eine Feder heraus.
 */
function dialHtml(marks, plan, goal) {
  const SPANS = [0.2, 0.5, 1, 2, 5];
  const worst = Math.max(0, ...marks.map((m) => Math.abs(m.d)));
  const span = SPANS.find((s) => s >= worst) ?? SPANS[SPANS.length - 1];
  const RD = 220; // Zifferblatt-Radius in px (Box 700 × 740, Mitte 350/380)
  const cx = 350;
  const cy = 380;
  const ang = (d) => (Math.max(-1, Math.min(1, d / span)) * 135);
  const xy = (deg, rr) => [cx + Math.sin((deg * Math.PI) / 180) * rr, cy - Math.cos((deg * Math.PI) / 180) * rr];
  const fmt = (v) => `${v > 0 ? '+' : '−'}${String(Math.abs(v)).replace('.', ',')} s`;
  // Skalenmarken als Papierschildchen über den Zeigern – ein Zeiger genau auf der Marke verdeckt sie nicht
  const labels = [-0.5, 0.5].map((f) => {
    const [x, y] = xy(f * 135, RD - 62);
    return `<span class="tm-scale" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px">${fmt(f * span)}</span>`;
  }).join('');
  const ticks = Array.from({ length: 21 }, (_, i) => {
    const f = (i - 10) / 10;
    const [x1, y1] = xy(f * 135, RD - (i % 5 ? 12 : 26));
    const [x2, y2] = xy(f * 135, RD - 2);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${INK}" stroke-width="${i % 5 ? 3 : 7}" stroke-linecap="round"/>`;
  }).join('');
  const [ex1, ey1] = xy(-135, RD - 18);
  const [ex2, ey2] = xy(135, RD - 18);
  // Nur die Porträts am Rand auffächern. Die Zeiger behalten ihren exakten Winkel.
  const sorted = marks.map((m, i) => ({ ...m, a: ang(m.d), i })).sort((a, b) => a.a - b.a);
  const gap = 19; // 96 px Bogenlänge bei 290 px Radius, inklusive Siegerkontur
  // Von beiden Seiten Platz reservieren, damit gleiche Zeiten mittig bleiben.
  let edge = -135;
  for (const m of sorted) {
    m.face = Math.max(edge, m.a);
    edge = m.face + gap;
  }
  edge = 135;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const m = sorted[i];
    const right = Math.min(edge, m.a);
    edge = right - gap;
    m.face = Math.max(-135 + i * gap, Math.min(135 - (sorted.length - 1 - i) * gap, (m.face + right) / 2));
  }
  const hands = sorted.map((m) => {
    const offset = (m.face - m.a) * Math.PI / 180;
    const dx = 290 * Math.sin(offset);
    const dy = 290 * Math.cos(offset) - 200;
    return `<div class="tm-hand ${m.best ? 'best' : ''}" style="--a:${m.a.toFixed(1)}deg;--offset:${(m.face - m.a).toFixed(1)}deg;--line:${Math.hypot(dx, dy).toFixed(1)}px;--turn:${Math.atan2(dx, dy).toFixed(3)}rad;--c:${m.p.color};--hd:${m.at.toFixed(2)}s">
        <i></i><span class="tm-pin"><span class="tm-hav" data-mood-for="${esc(m.p.id)}">${avatarHtml(m.p, 64)}</span></span></div>`;
  }).join('');
  // Skalen-Enden mittig unter dem Zifferblatt – an den Anschlägen (±135°) sitzen die Avatare früher/später Stopps
  const ring = plan.ring != null;
  const spring = plan.spring != null;
  return `<div class="tm-dial${ring ? ' ring' : ''}${spring ? ' jolt' : ''}" style="--ring:${(plan.ring ?? 0).toFixed(2)}s;--spring:${(plan.spring ?? 0).toFixed(2)}s">
    ${spring ? springHtml() : ''}${ring ? bellsHtml() : ''}
    <svg viewBox="0 0 700 740" aria-hidden="true" focusable="false">
      ${caseSvg(cx, cy, RD, false)}
      <path d="M${ex1.toFixed(1)} ${ey1.toFixed(1)}A${RD - 18} ${RD - 18} 0 1 1 ${ex2.toFixed(1)} ${ey2.toFixed(1)}" stroke="#9ED9C8" stroke-width="22" fill="none" opacity=".7"/>
      ${ticks}
      <path d="M${cx - 26} ${cy - RD - 46}h52l-26 36z" fill="#E8473F" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
      ${[[`${fmt(-span)} früh`, -1], [`${fmt(span)} spät`, 1]].map(([t, f]) => { const [x, y] = [cx + f * 140, cy + RD + 88]; return `<text x="${x.toFixed(1)}" y="${(y + 10).toFixed(1)}" text-anchor="middle" font-family="'Bricolage Grotesque',sans-serif" font-size="30" font-weight="800" fill="#FFF4DC">${t}</text>`; }).join('')}
    </svg>
    <div class="tm-goalmark"><small>Ziel</small><b class="tnum">${goal}</b></div>
    ${hands}
    <span class="tm-hub"></span>${labels}
    ${ring ? `<div class="tm-burst">${scrapsHtml({ bits: 12, dust: 0, rx: 330, ry: 190, fall: 240, size: 30, at: plan.ring, dur: 1.3, colors: ['#FFD23F', PAPER, '#E8473F', '#9ED9C8'] })}</div>` : ''}
  </div>`;
}

/** Zwei Glocken, die bei einer Punktlandung hinter dem Gehäuse hochspringen und klingeln. */
function bellsHtml() {
  const bell = (side) => `<svg class="tm-bell ${side}" viewBox="0 0 170 130" aria-hidden="true" focusable="false">
    <path d="M76 108h18v22H76z" fill="${BRASS_D}" stroke="${INK}" stroke-width="5"/>
    <path d="M12 104C12 42 44 14 85 14s73 28 73 90z" fill="${BRASS}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M36 82C40 56 54 42 72 37" fill="none" stroke="${BRASS_L}" stroke-width="9" stroke-linecap="round"/>
    <rect x="4" y="98" width="162" height="16" rx="6" fill="${BRASS_D}" stroke="${INK}" stroke-width="5"/><circle cx="85" cy="12" r="9" fill="#E8473F" stroke="${INK}" stroke-width="4"/></svg>`;
  return `<div class="tm-bells" aria-hidden="true">${bell('l')}${bell('r')}
    <svg class="tm-rrr" viewBox="0 0 700 300" focusable="false"><path d="M112 128l-44 10 26 22-46 14M588 128l44 10-26 22 46 14M196 34l-16-34M504 34l16-34" fill="none" stroke="${PAPER}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`;
}

/** Triebfeder, die unten aus dem Gehäuse springt und dort wackelnd hängen bleibt. */
function springHtml() {
  const coil = Array.from({ length: 5 }, (_, i) => `M22 ${22 + i * 22}C22 ${6 + i * 22} 78 ${6 + i * 22} 78 ${22 + i * 22}S30 ${46 + i * 22} 24 ${40 + i * 22}`).join('');
  return `<div class="tm-spring" aria-hidden="true"><svg viewBox="0 0 100 150" focusable="false">
    <path d="${coil}" fill="none" stroke="${INK}" stroke-width="15" stroke-linecap="round"/><path d="${coil}" fill="none" stroke="#AEB9CF" stroke-width="7" stroke-linecap="round"/>
    <circle cx="50" cy="134" r="12" fill="#E8473F" stroke="${INK}" stroke-width="5"/></svg></div>`;
}
