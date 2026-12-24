// Schätzeisen – alle schätzen eine Zahl, wer am nächsten dran ist, räumt ab.
import { freshPool, topUp } from '../../core/used-store.js';
import { RoundGame } from '../kit/rounds.js';
import { resultLines } from '../kit/result-lines.js';
import { workshopScene } from './scene.js';
import { avatarHtml, isDrawn } from '../../tv/avatar.js';
import { icon } from '../../shared/icons.js';
import { QUESTIONS } from './questions.js';
import { scoreRound, fmt, distUnit, absurd, revealPlan, MARCH, SEEK } from './logic.js';
import { reelHtml } from '../kit/reel.js';
import { calm, scrapsHtml } from '../kit/scraps.js';
import { shuffle } from '../../shared/util.js';
import { seasonInfo, seasonPool, silvesterQuota } from '../kit/season.js';
import { esc } from '../../tv/dom.js';
import { topOf } from '../../core/highlights.js';
import { MIX_SHORT } from '../../core/mix.js';
import { SOLO_RECORD, hurryLine } from '../kit/howto.js';

export default {
  id: 'estimate',
  title: 'Schätzeisen',
  blurb: 'Wie hoch, wie weit, wie viele? Wer am nächsten dran ist, räumt ab.',
  howto: (n) => ({
    goal: 'Komm mit deiner Schätzung so nah wie möglich an die richtige Zahl.',
    play: ['Der Fernseher stellt eine Schätzfrage – tipp geheim eine Zahl ins Handy. Und: nicht googeln!', 'Pro Frage gibt’s 25 oder 40 Sekunden, je nach Einstellung.'],
    points: [
      'Je genauer, desto mehr: 3, 2 oder 1 Punkt – wie viel Abweichung drin ist, hängt von der Frage ab. Zu weit daneben: 0.',
      n !== 1 && 'Wer am nächsten dran ist, kriegt 2 extra – bei Gleichstand alle Besten.',
      n !== 1 && 'Oft zählt dabei das Verhältnis statt der Differenz: Ist 100 richtig, liegen 50 und 200 gleich weit daneben.',
    ],
    special: [n === 1 ? SOLO_RECORD : 'Schätzt in einer Runde nur einer, gibt’s keine 2 extra.', n >= 3 || !n ? hurryLine() : null],
  }),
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
    super(ctx, { title: 'Schätzeisen', answerMs: seconds * 1000, revealMs: 7500, className: 'estimate', used: 'estimate', usedKey: (q) => q.q, moodHats: ['krone'], staged: true });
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
      <div class="est-foot">${pencilHtml()}${this.unitStamp(q)}</div>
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
      const direction = q.u === '°C' && fmt(dist) !== '0' ? (o.guess > q.a ? ' zu hoch' : ' zu niedrig') : '';
      lines[o.id] = resultLines([
        ['Du', `${fmt(o.guess, q.year)}${unit}`.trim()],
        ['Richtig', `${fmt(q.a, q.year)}${unit}`.trim()],
        ['Abstand', `${fmt(dist)}${q.year ? '' : ` ${distUnit(q, dist)}`}${direction}`.trim()],
      ], o.closest ? 'am nächsten!' : '');
    }
    // Ablauf: Zollstock klappt auf → Fähnchen marschieren zu ihrer Zahl → roter Zeiger sucht, Zählwerk rastet ein → Punkte
    const n = order.length;
    const plan = revealPlan(new Set(order.map((o) => o.guess)).size);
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
      <div class="answer est-counter${exact.length ? ' exact' : ''}" style="--land:${plan.land.toFixed(2)}s"><span class="est-digits">${reelHtml(fmt(q.a, q.year), { at: plan.solve, dur: SEEK, order: q.year ? 'ltr' : 'rtl' })}</span>${unit ? `<span class="unit">${unit}</span>` : ''}
        ${exact.length ? `<span class="sticker gold pop est-bull">Genau!</span>${scrapsHtml({ bits: 14, dust: 0, rx: 560, ry: 150, fall: 190, size: 30, at: plan.land, dur: 1.3, colors: ['#FFD23F', '#FFF4DC', '#E8473F', '#6FB8FF'] })}` : ''}</div>
      <div class="est-best" style="animation-delay:${(plan.land + 0.1).toFixed(2)}s">${bestLine}</div>
      ${this.ruler(q, order, plan)}
      ${q.n ? `<div class="est-fact" style="animation-delay:${(plan.land + 0.5).toFixed(2)}s"><b>Gut zu wissen:</b> ${esc(q.n)}</div>` : ''}`;
    const ms = (s) => Math.round(s * 1000);
    const cues = [
      ...plan.march.map((s) => [ms(s + MARCH * 0.8), 'wall', 0.4]),
      [ms(plan.solve), 'drum', SEEK - 0.1],
      [ms(plan.land), 'hit', 1],
      [ms(plan.land + 0.1), () => this.crown()],
    ];
    if (exact.length) cues.push([ms(plan.land + 0.05), 'golden']);
    if (order.some((o) => absurd(q, o.guess))) cues.push([ms(plan.land + 0.2), 'boing', 0.6]);
    return { gains, html, lines, revealDelayMs: ms(plan.endAt), cues };
  }

  /** Krone für die Nächsten. Erst nach der Lösung – vorher verriete sie, wer am besten geschätzt hat. */
  crown() {
    for (const el of this.refs.main.querySelectorAll('.est-flag.best [data-mood-for]')) {
      const p = this.byId[el.dataset.moodFor];
      if (!isDrawn(p) && el.firstElementChild?.dataset.hat !== 'krone') el.innerHTML = avatarHtml(p, 64, { hat: 'krone' });
    }
  }

  showMoods() {
    this.crown();
    super.showMoods();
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
  ruler(q, order, plan = revealPlan(new Set(order.map((o) => o.guess)).size)) {
    if (!order.length) return '';
    const W = 1340;
    const absolute = q.year || q.tol || q.a <= 0;
    const groups = new Map();
    for (const o of order) {
      if (!groups.has(o.guess)) {
        const delta = absolute ? o.guess - q.a : o.guess > 0 ? Math.log10(o.guess / q.a) : -Infinity;
        groups.set(o.guess, { delta, faces: [], best: o.closest, way: absurd(q, o.guess), value: fmt(o.guess, q.year) });
      }
      groups.get(o.guess).faces.push(this.byId[o.id]);
    }
    const flags = [...groups.values()].sort((a, b) => a.delta - b.delta);
    // Eine gemeinsame Skala, auch für Ausreißer. Null liegt außerhalb der logarithmischen Skala.
    const minSpan = absolute ? (q.tol?.[2] ?? Math.abs(q.a) * 0.3) || 1 : 1;
    const span = Math.max(minSpan, ...flags.map(({ delta }) => Number.isFinite(delta) ? Math.abs(delta) : 0));
    // Dichte Nachbarn abwechselnd höher stellen. Jede Leitung bekommt eine eigene Spur.
    let left = 0;
    let previous;
    for (const f of flags) {
      f.anchor = Number.isFinite(f.delta) ? W / 2 + f.delta / span * W * 0.44 : 0;
      f.width = Math.max(136, f.faces.length * 68 + 12, Math.min(330, f.value.length * 20 + 48));
      f.row = previous && !previous.row && f.anchor - previous.anchor < (previous.width + f.width) / 2 ? 1 : 0;
      f.x = Math.max(f.anchor, left + f.width / 2);
      left = f.x + f.width / 2;
      previous = f;
    }
    // Mittel aus Links- und Rechtsanordnung zentriert dichte Gruppen über ihren Messpunkten.
    // Am Rand bleibt Platz für die übrigen Etiketten (höchstens vier à 330 px).
    let right = W;
    let limit = W;
    let required = flags.reduce((sum, f) => sum + f.width, 0);
    for (const f of [...flags].reverse()) {
      required -= f.width;
      const fromRight = Math.min(f.anchor, right - f.width / 2);
      right = fromRight - f.width / 2;
      f.x = Math.max(required + f.width / 2, Math.min((fromRight + f.x) / 2, limit - f.width / 2));
      limit = f.x - f.width / 2;
    }
    // Marschordnung nach der Position (wer am weitesten läuft, zuerst) – die Reihenfolge verrät nicht, wer gut lag
    const html = flags.map((f, i) => {
      const height = 32 + f.row * 128;
      const style = `--go:${plan.march[flags.length - 1 - i].toFixed(2)}s;--c:${f.faces.length === 1 ? f.faces[0].color : 'var(--paper)'}`;
      return `<svg class="est-lead" aria-hidden="true" width="${W}" height="${height}" style="${style}">
        <polyline fill="none" points="${f.x},0 ${f.x},${height - 28} ${f.anchor},${height}"/>
        <circle cx="${f.anchor}" cy="${height}" r="6"/></svg>
        <div class="est-flag${f.best ? ' best' : ''}${f.way ? ' way' : ''}" style="${style};left:${f.x}px;bottom:${height}px;--far:${(-f.x - 150).toFixed(0)}px;--up:${f.row * 128}px"><div class="est-walk">
          ${f.best && isDrawn(f.faces[0]) ? `<span class="est-crown">${icon('crown')}</span>` : ''}
          <div class="est-faces">${f.faces.map((p) => `<span data-mood-for="${esc(p.id)}">${avatarHtml(p, 64, f.best && calm() ? { hat: 'krone' } : {})}</span>`).join('')}</div>
          <span class="v${f.value.length > 15 ? ' xlong' : f.value.length > 9 ? ' long' : ''}">${f.value}</span></div>${f.way ? '<span class="est-huh" aria-hidden="true">?!</span>' : ''}</div>`;
    }).join('');
    const count = flags.some((f) => f.row) ? 2 : 1;
    return `<div class="est-ruler rows-${count}" style="--at:${plan.ruler}s;--solve:${plan.solve.toFixed(2)}s;--seek:${SEEK}s;--land:${plan.land.toFixed(2)}s;--march:${MARCH}s">
      <span class="lbl l">← viel zu wenig</span>
      <div class="est-stick"><div class="est-flags">${html}</div><div class="bar"><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="target"></div></div>
      <span class="lbl r">viel zu viel →</span>
    </div>`;
  }
}

/** Bleistift unten auf dem Karoblatt: kritzelt ab und zu an einem Fragezeichen, solange geschätzt wird. */
function pencilHtml() {
  return `<div class="est-doodle" aria-hidden="true"><svg viewBox="0 0 90 110" focusable="false"><path d="M22 34C24 8 66 8 64 36C62 56 42 54 43 76" fill="none" stroke="#5B7193" stroke-width="9" stroke-linecap="round"/><circle cx="43" cy="97" r="6" fill="#5B7193"/></svg>
    <svg class="est-pencil" viewBox="0 0 150 40" focusable="false"><path d="M4 20L36 6H128V34H36z" fill="#FFD23F" stroke="#1B1630" stroke-width="4" stroke-linejoin="round"/><path d="M4 20L36 6V34z" fill="#F2D3A0" stroke="#1B1630" stroke-width="4" stroke-linejoin="round"/><path d="M4 20l12-5v10z" fill="#1B1630"/><path d="M40 20H126" stroke="#E0A93A" stroke-width="5"/><rect x="126" y="6" width="20" height="28" rx="4" fill="#FF8FB0" stroke="#1B1630" stroke-width="4"/></svg></div>`;
}
