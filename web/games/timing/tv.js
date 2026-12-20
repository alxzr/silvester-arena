// Zeitgefühl – wer stoppt die unsichtbare Uhr am genauesten? (TV-Seite)
import { seasonInfo } from '../kit/season.js';
import { RoundGame, ROW_STEP, scaleHtml } from '../kit/rounds.js';
import { scoreTimes, planRounds, fmtSec, precisionLabel } from './logic.js';
import { lowestOf } from '../../core/highlights.js';

const ROUNDS = [5, 8, 12];

export default {
  id: 'timing',
  title: 'Zeitgefühl',
  icon: '⏱️',
  blurb: 'Stoppuhr starten, sie verschwindet – und genau bei der Zielzeit stoppen. Wer hat die beste innere Uhr?',
  rules: ["Am Handy auf START tippen – die Uhr läuft und verschwindet nach ein paar Sekunden, später ist sie von Anfang an unsichtbar.", "Bei der Zielzeit (oder bei 0 im Countdown) auf STOPP tippen – im Kopf mitzählen!", "Je genauer, desto mehr Punkte – bis 0,05\u00a0s: Punktlandung! Ab 2 Spielern kriegen die Genauesten (max. 1\u00a0s daneben) +1."],
  minPlayers: 1,
  maxPlayers: 4,
  options: [
    { key: 'rounds', label: 'Runden', choices: ROUNDS.map((n) => ({ value: n, label: String(n) })), default: 8 },
  ],
  create: (ctx) => new TimingTv(ctx),
};

class TimingTv extends RoundGame {
  constructor(ctx) {
    super(ctx, { title: 'Zeitgefühl', icon: '⏱️', answerMs: 30000, revealMs: 8000, className: 'timing' });
    this.count = ROUNDS.includes(ctx.options.rounds) ? ctx.options.rounds : 8;
    this.season = seasonInfo(ctx).season; // Countdown-Runde nur in der Saison mit Mitternacht/🎆
    this.errors = {}; // id → Summe der Abweichungen
    this.played = {}; // id → Anzahl Runden mit Zeit
    this.running = new Set(); // Stoppuhr läuft, noch nicht gestoppt
  }

  openAnswers() {
    this.running.clear();
    super.openAnswers();
  }

  onMessage(id, msg) {
    if (!this.hasPlayer(id)) return;
    if (msg.action === 'started') {
      if (this.phase !== 'answer' || msg.round !== this.index || this.answers[id]) return;
      this.running.add(id);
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

  /** Nicht auflösen, solange noch eine Stoppuhr läuft (auch bei kurz gesperrtem Handy). */
  checkAllIn() {
    if ([...this.running].some((id) => !this.answers[id]?.final)) return;
    super.checkAllIn();
  }

  onPause() {
    this.running.clear(); // Handys setzen ihre Uhr bei Pause zurück
    this.renderStatus();
  }

  /** Statuszeile: wer seine Stoppuhr gerade laufen hat. */
  statusMark(id) {
    return this.running.has(id) ? '<span class="tm-run">⏱️ läuft</span>' : null;
  }

  buildRounds() {
    return planRounds(this.count);
  }

  /** Zielzeit plus Luft zum Starten. */
  answerMs(r) {
    return (r.target + 22) * 1000;
  }

  introHtml(r) {
    return `<div class="sub">${r.mode === 'down' ? (this.season ? '🎆 Countdown-Runde' : '⏳ Countdown-Runde') : r.visible ? `Die Uhr verschwindet nach ${r.visible} s` : '🙈 Blind – die Uhr ist von Anfang an unsichtbar'}</div>`;
  }

  promptHtml(r) {
    const goal = r.mode === 'down'
      ? `<div class="tm-goal">Countdown ab <b class="gold">${r.target}</b></div><div class="tm-sub">Tippe genau bei <b>0</b>${this.season ? ' – Mitternacht' : ''}!</div>`
      : `<div class="tm-goal">Stoppe bei <b class="gold">${fmtSec(r.target)} s</b></div>`;
    const hide = r.visible ? `🙈 Die Uhr verschwindet nach ${r.visible} s` : '🙈 Die Uhr ist unsichtbar – nur zählen!';
    return `<div class="clockwork" aria-hidden="true"><i>⚙︎</i><i>⚙︎</i></div><div class="tm-stage">${stopwatchSvg(r)}<div class="tm-text">${goal}<div class="tm-hide">${hide}</div></div></div><div class="hint">Am Handy START tippen, wenn du bereit bist</div>`;
  }

  inputView(r) {
    return { view: 'timing.play', target: r.target, visible: r.visible, mode: r.mode };
  }

  checkAnswer(r, id, value) {
    const t = Number(value);
    if (!Number.isFinite(t) || t <= 0.3 || t >= r.target * 4 + 5) return null;
    // Das Handy kann nicht länger gestoppt haben, als die Runde (ohne Pausen) offen ist
    const open = (this.ctx.now() - this.startedAt) / 1000;
    return t <= open + 1.5 ? { ok: true, final: true } : null;
  }

  score(r, answers) {
    const times = Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, Number(a.value)]));
    const { gains, order } = scoreTimes(r.target, times);
    for (const o of order) {
      this.errors[o.id] = (this.errors[o.id] ?? 0) + o.err;
      this.played[o.id] = (this.played[o.id] ?? 0) + 1;
    }
    const down = r.mode === 'down';
    const late = (o) => o.time >= r.target;
    const shown = (o) => (down
      ? (o.err < 0.005 ? 'genau bei 0' : `${fmtSec(o.err)} s ${late(o) ? 'nach' : 'vor'} 0`)
      : `${fmtSec(o.time)} s <span class="muted">(${late(o) ? '+' : '−'}${fmtSec(o.err)})</span>`);
    const rows = order
      .map((o) => this.resultRow(o.id, `${shown(o)}${o.err < .1 ? ` · ${Math.round(o.err*1000)} ms` : ''}${o.best ? ' <span class="gold">· am genauesten!</span>' : ''}`, o.points))
      .join('');
    const span = Math.max(.025, ...order.map((o) => o.err));
    const pos = (o) => 50 + Math.max(-1, Math.min(1, (o.time - r.target) / span)) * 38;
    const n = order.length;
    const rowsAt = 0.55 + n * 0.14 + 0.5;
    const scale = n ? scaleHtml(order.map((o) => ({ p: this.byId[o.id], at: pos(o), best: o.best })), span < .5 ? [`−${Math.round(span*1000)} ms`,`+${Math.round(span*1000)} ms`] : ['zu früh', 'zu spät'], 0.1) : '';
    const lines = {};
    for (const o of order) {
      const label = precisionLabel(o.err);
      const what = down ? `Du hast ${fmtSec(o.err)} s ${late(o) ? 'nach' : 'vor'} 0 getippt` : `Du: ${fmtSec(o.time)} s statt ${fmtSec(r.target)} s – ${late(o) ? 'zu spät' : 'zu früh'} um ${fmtSec(o.err)} s`;
      lines[o.id] = `${what}${label ? ` · ${label}` : ''}`;
    }
    const silent = this.players.filter((p) => !(p.id in times)).map((p) => this.name(p.id));
    const html = `
      <div class="tm-target">${r.mode === 'down' ? `Countdown ab ${r.target} · Ziel: <b class="gold">0</b>` : `Ziel: <b class="gold">${fmtSec(r.target)} s</b>`}</div>
      ${scale}
      ${rows ? `<div class="rr-list" style="--rr-base:${rowsAt.toFixed(2)}s">${rows}</div>` : '<div class="note">Niemand hat gestoppt.</div>'}
      ${silent.length ? `<div class="note">Keine Zeit: ${silent.join(', ')}</div>` : ''}`;
    const revealDelayMs = n ? Math.round((rowsAt + (n - 1) * ROW_STEP + 0.6) * 1000) : 0;
    return { gains, html, lines, revealDelayMs };
  }

  highlights() {
    // Innere Uhr: kleinste durchschnittliche Abweichung, nur wer mind. die Hälfte der Runden gestoppt hat
    const avg = {};
    for (const [id, n] of Object.entries(this.played)) if (n >= Math.ceil(this.rounds.length / 2)) avg[id] = this.errors[id] / n;
    if (Object.keys(avg).length < 2) return [];
    return lowestOf(avg).map((id) => ({ id, icon: '⏱️', title: 'Innere Uhr', text: `${this.byId[id].name} lag im Schnitt nur ${fmtSec(avg[id])} s daneben` }));
  }
}

// ---- Gezeichnete Stoppuhr: Ziel golden, unsichtbarer Bereich schraffiert ----
const DIAL = 20; // Sekunden pro Umdrehung
const C = 200;
const R = 150;
const pt = (sec, r = R) => {
  const a = -Math.PI / 2 + (sec / DIAL) * Math.PI * 2;
  return [C + Math.cos(a) * r, C + Math.sin(a) * r];
};
const arc = (from, to, r = R) => {
  const [x1, y1] = pt(from, r);
  const [x2, y2] = pt(to, r);
  const large = to - from > DIAL / 2 ? 1 : 0;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
};

export function stopwatchSvg(r) {
  const down = r.mode === 'down';
  const target = r.target;
  // Im Countdown läuft die Uhr von „target“ nach 0 – gezeigt wird die verstrichene Zeit, Ziel ist also auch hier target
  const visible = Math.min(r.visible ?? 0, target);
  const ticks = Array.from({ length: DIAL }, (_, i) => {
    const [x1, y1] = pt(i, R - (i % 5 ? 10 : 20));
    const [x2, y2] = pt(i, R);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#3a3350" stroke-width="${i % 5 ? 3 : 6}" stroke-linecap="round"/>`;
  }).join('');
  const nums = [0, 5, 10, 15].map((n) => {
    const [x, y] = pt(n, R - 44);
    const label = down ? Math.max(0, target - n) : n;
    return n <= target || !down ? `<text x="${x.toFixed(1)}" y="${(y + 12).toFixed(1)}" text-anchor="middle" font-size="34" font-weight="800" fill="#3a3350">${label}</text>` : '';
  }).join('');
  const [hx, hy] = pt(target, R - 34);
  return `<svg class="tm-watch" viewBox="0 0 400 440" aria-hidden="true">
    <defs>
      <linearGradient id="glass" x2=".6" y2="1"><stop stop-color="#fff" stop-opacity=".85"/><stop offset=".48" stop-color="#fff" stop-opacity=".1"/><stop offset=".49" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <pattern id="tm-hatch" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="12" height="12" fill="#cfd3e6"/><rect width="5" height="12" fill="#9aa1c0"/>
      </pattern>
      <radialGradient id="tm-face" cx="40%" cy="35%" r="75%"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e3e1ee"/></radialGradient>
      <linearGradient id="tm-case" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe9a0"/><stop offset=".5" stop-color="#e0a800"/><stop offset="1" stop-color="#9a6c00"/></linearGradient>
    </defs>
    <rect x="178" y="0" width="44" height="34" rx="8" fill="url(#tm-case)"/>
    <rect x="160" y="26" width="80" height="22" rx="10" fill="url(#tm-case)"/>
    <circle cx="${C}" cy="${C + 20}" r="${R + 34}" fill="rgba(0,0,0,.35)"/>
    <g transform="translate(0 20)">
      <circle cx="${C}" cy="${C}" r="${R + 30}" fill="url(#tm-case)"/>
      <circle cx="${C}" cy="${C}" r="${R + 8}" fill="url(#tm-face)"/>
      ${visible < target ? `<path d="${arc(visible, target, R - 12)}" stroke="url(#tm-hatch)" stroke-width="26" fill="none"/>` : ''}
      ${visible > 0 ? `<path d="${arc(0, visible, R - 12)}" stroke="#8fd3ff" stroke-width="26" fill="none" opacity=".55"/>` : ''}
      ${ticks}${nums}
      <line x1="${C}" y1="${C}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" stroke="#e0a800" stroke-width="9" stroke-linecap="round"/>
      <circle cx="${pt(target, R - 12)[0].toFixed(1)}" cy="${pt(target, R - 12)[1].toFixed(1)}" r="17" fill="#ffcc33" stroke="#fff" stroke-width="5"/>
      <text x="${C}" y="${C + 62}" text-anchor="middle" font-size="40">${visible < target ? '🙈' : ''}</text>
      <circle cx="${C}" cy="${C}" r="13" fill="#3a3350"/>
      <circle cx="${C}" cy="${C}" r="${R+8}" fill="url(#glass)" stroke="#654124" stroke-width="4"/>
    </g>
  </svg>`;
}
