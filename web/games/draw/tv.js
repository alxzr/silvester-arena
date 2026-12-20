// Malen & Raten – TV-Seite.
import { rememberDrawing } from '../../tv/gallery.js';
import { freshPool, markUsed } from '../../core/used-store.js';
import { DrawGame, DEFAULTS, ORDER_BONUS } from './logic.js';
import { DEFAULT_WORDS, NEUTRAL_WORDS, PARTY_WORDS, ADULT } from './words.js';
import { seasonInfo } from '../kit/season.js';
import { plural } from '../kit/plural.js';
import { LEVELS } from './levels.js';
import { BOARD_W, BOARD_H, INKS, RUBBER, MAX_OPS, MAX_STROKE_VALUES, MAX_TOTAL_VALUES, totalValues, hintTiles, paperGrain } from './shared.js';
import { Painter } from './board.js';
import { isFill } from './raster.js';
import { esc } from '../../tv/dom.js';
import { topOf, lowestOf } from '../../core/highlights.js';
import { avatarHtml } from '../../tv/avatar.js';

/** Auflösung: Bild schrumpft aufs Schild, Zeitraffer, dann Lesezeit. */
const REVEAL_MS = 9000;
const REPLAY_DELAY = 700;
const REPLAY_MS = 3500;
const CHOOSE_MS = DEFAULTS.chooseTimeMs;
/** So lange wartet ein Zug auf einen getrennten Zeichner, dann geht es weiter. */
const AWAY_MS = 25_000;
const MIN_CUSTOM = 6;
const RING_R = 44;
const RING_C = 2 * Math.PI * RING_R;
/** Breite für die Buchstaben-Kacheln (Seitenleiste abzüglich Rand). */
const HINT_W = 820;
/** Sprechblasen je Spieler (neueste groß, ältere klein daneben). */
const BUBBLES = 3;
const secs = (ms) => Math.max(1, Math.round(ms / 1000));
const levelLabel = (level) => `${LEVELS[level].label} ×${String(LEVELS[level].mult).replace('.', ',')}`;

export default {
  id: 'draw',
  title: 'Malen & Raten',
  icon: '🎨',
  blurb: 'Einer malt auf dem Handy, alle anderen raten auf ihrem.',
  rules: [
    'Reihum malt jemand am Handy – die Zeichnung erscheint live auf dem Fernseher. Keine Buchstaben malen!',
    'Wer malt, wählt einen von drei Begriffen: leicht ×1, mittel ×1,25 oder schwer ×1,5 Punkte.',
    `Alle anderen tippen ihre Tipps ins Handy. Erraten: 50 + bis zu 250 Punkte je nach Restzeit, erster Treffer +${ORDER_BONUS[0]}, zweiter +${ORDER_BONUS[1]}.`,
    'Wer malt, bekommt je Treffer 25 + bis zu 75 Punkte – schnell erkannte Bilder zahlen sich aus.',
  ],
  minPlayers: 2,
  maxPlayers: 4,
  options: [
    { key: 'rounds', label: 'Runden', choices: [{ value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }], default: 2 },
    { key: 'time', label: 'Zeit zum Malen', choices: [{ value: 60, label: '60 s' }, { value: 80, label: '80 s' }, { value: 100, label: '100 s' }], default: 80 },
    {
      key: 'words',
      label: 'Begriffe',
      choices: [
        { value: 'mixed', label: 'Standard + eigene' },
        { value: 'party', label: 'Silvester & Party' },
        { value: 'adult', label: 'Ab 18 😏' },
        { value: 'custom', label: 'Nur eigene' },
        { value: 'standard', label: 'Nur Standard' },
      ],
      default: 'mixed',
    },
  ],
  create: (ctx) => new DrawTv(ctx),
};

class DrawTv {
  constructor(ctx) {
    this.ctx = ctx;
    const o = ctx.options;
    const rounds = [1, 2, 3].includes(o.rounds) ? o.rounds : 2;
    const seconds = [60, 80, 100].includes(o.time) ? o.time : 80;
    const custom = ctx.customWords();
    // Silvester-Modus „Aus“: Standard ohne Silvester-Begriffe („Silvester & Party“ bleibt bewusste Wahl)
    const standard = (seasonInfo(ctx).level === 'off' ? NEUTRAL_WORDS : DEFAULT_WORDS).map((word) => ({ word }));
    let pool;
    if (o.words === 'custom' && custom.length >= MIN_CUSTOM) pool = custom;
    else if (o.words === 'standard') pool = standard;
    else if (o.words === 'party') pool = [...custom, ...PARTY_WORDS.map((word) => ({ word }))];
    else if (o.words === 'adult') pool = [...custom, ...ADULT.map((word) => ({ word }))];
    else {
      if (o.words === 'custom') ctx.toast(`Zu wenige eigene Begriffe (mind. ${MIN_CUSTOM}) – Standardbegriffe werden ergänzt`);
      pool = [...custom, ...standard];
    }
    this.colors = Object.fromEntries(ctx.players.map((p) => [p.id, p.color]));
    this.names = Object.fromEntries(ctx.players.map((p) => [p.id, p.name]));
    // Begriffe, die heute schon gemalt wurden, erst einmal weglassen (3 Vorschläge je Zug)
    pool = freshPool('draw', pool, (w) => w.word, rounds * ctx.players.length * 3);
    // Reserve: falls für jemanden kaum Begriffe übrig sind (z. B. „Nur eigene“, alle von einer Person)
    this.logic = new DrawGame({ players: ctx.players, words: pool, fallback: standard, rounds, drawTimeMs: seconds * 1000 });
    this.rounds = rounds;
    this.ops = [];
    /** höchste Nummer einer Malnachricht des Zeichners in diesem Zug (geht als `ack` ans Handy) */
    this.ack = 0;
    this.turnGain = {};
    this.tips = {};
    this.awayUntil = null;
  }

  hasPlayer(id) {
    return id in this.logic.scores;
  }

  /** Virtuelle Spielzeit (steht bei Pause still). */
  now() {
    return this.ctx.now();
  }

  // ---- Lebenszyklus ----
  start() {
    this.buildDom();
    this.ctx.every(200, () => this.tick());
    this.nextTurn();
  }

  destroy() {
    clearTimeout(this.penTimer);
    this.stopReplay?.();
  }

  /** Spielleitung überspringt: laufenden Zug aufdecken bzw. direkt weiter. */
  onSkip() {
    const l = this.logic;
    if (l.phase === 'choose' || l.phase === 'draw') {
      l.reveal();
      this.onReveal();
    } else if (l.phase === 'reveal') {
      this.cancelReveal?.();
      this.nextTurn();
    }
  }

  nextTurn() {
    const l = this.logic;
    this.stopReplay?.();
    if (!l.nextTurn()) return this.finish();
    this.ops = [];
    this.ack = 0;
    this.painter.load(this.ops);
    this.turnGain = {};
    this.tips = {};
    this.dropping = false;
    this.lostStroke = false;
    this.awayUntil = null;
    this.chooseDeadline = this.now() + CHOOSE_MS;
    this.refs.easel.classList.remove('revealing');
    this.buildCrowd();
    // Zeichner gerade nicht verbunden → kurz warten statt sofort zu überspringen
    if (!this.ctx.isConnected(l.drawer)) this.drawerAway();
    this.renderAll();
    this.syncEveryone();
  }

  finish() {
    const l = this.logic;
    const ranking = l.ranking().map((r) => ({ id: r.id, place: r.place, scoreLabel: plural(r.score, 'Punkt', 'Punkte'), score: r.score })); // score: Rekorde der Ruhmeshalle
    return this.ctx.finish(ranking, this.highlights());
  }

  highlights() {
    const s = this.logic.stats();
    const n = (id) => this.names[id];
    const out = [];
    for (const id of lowestOf(s.picasso)) out.push({ id, icon: '🎨', title: 'Picasso des Abends', text: `Bilder von ${n(id)} wurden im Schnitt nach ${secs(s.picasso[id])} s erraten` });
    if (s.seer) out.push({ id: s.seer.id, icon: '🔮', title: 'Hellseher', text: `${n(s.seer.id)} erriet „${s.seer.word}“ schon nach ${secs(s.seer.ms)} s` });
    for (const id of topOf(s.abstract)) {
      const k = s.abstract[id];
      out.push({ id, icon: '🖼️', title: 'Abstrakte Kunst', text: k > 1 ? `${k} Bilder von ${n(id)} erkannte niemand` : `Ein Bild von ${n(id)} erkannte niemand` });
    }
    for (const id of topOf(s.chatter, { min: 8 })) out.push({ id, icon: '💬', title: 'Ideen-Feuerwerk', text: `${n(id)} tippte ${s.chatter[id]} Begriffe` });
    return out;
  }

  tick() {
    const l = this.logic;
    const now = this.now();
    if (this.awayUntil !== null) {
      if (now >= this.awayUntil) {
        // Zeichner kommt nicht zurück → Zug beenden, künftige Züge von ihm überspringen
        this.awayUntil = null;
        l.dropPlayer(l.drawer);
        return this.onReveal();
      }
      this.renderAway();
      return;
    }
    if (l.phase === 'choose' && now >= this.chooseDeadline) {
      l.choose(l.drawer, undefined, now);
      this.onDrawStart();
    }
    if (l.phase === 'draw') {
      l.tick(now);
      if (l.phase === 'reveal') return this.onReveal();
      const hint = l.hint(now);
      if (hint !== this.lastHint) {
        this.lastHint = hint;
        for (const id of l.guessers) this.syncPlayer(id);
      }
      const left = l.remaining(now);
      if (left < 10_000 && Math.ceil(left / 1000) !== this.lastBeep) {
        this.lastBeep = Math.ceil(left / 1000);
        this.ctx.sound.tick();
      }
    }
    this.renderSide();
  }

  onDrawStart() {
    if (this.logic.word) markUsed('draw', [this.logic.word]);
    this.lastHint = this.logic.hint(this.now());
    this.renderAll();
    this.syncEveryone();
  }

  /** Idempotent: deckt den aktuellen Zug genau einmal auf. */
  onReveal() {
    const l = this.logic;
    if (this.revealedTurn === l.turnIndex) return;
    this.revealedTurn = l.turnIndex;
    this.awayUntil = null;
    const last = l.history.at(-1);
    if (last && last.drawer === l.drawer) last.drawn = this.ops.length > 0;
    if (l.word && this.ops.length) rememberDrawing(this.painter.snapshot(BOARD_W), l.word, this.names[l.drawer]);
    if (l.word) this.ctx.sound[l.correct.length ? 'ding' : 'wrong']();
    this.renderAll();
    this.syncEveryone();
    if (l.word && this.ops.length) this.startReplay();
    this.cancelReveal?.();
    this.cancelReveal = this.ctx.after(REVEAL_MS, () => this.nextTurn());
  }

  /** Zeitraffer: das Bild entsteht noch einmal (läuft in Spielzeit, steht also bei Pause still). */
  startReplay() {
    this.stopReplay?.();
    const t0 = this.now() + REPLAY_DELAY;
    let step = null;
    const stop = this.ctx.loop((dt, now) => {
      const t = now - t0;
      if (t < 0) return;
      step ??= this.painter.replay(REPLAY_MS);
      if (step(t)) {
        stop();
        this.stopReplay = null;
      }
    });
    this.stopReplay = () => {
      stop();
      if (step) this.painter.redraw();
      this.stopReplay = null;
    };
  }

  // ---- Zeichner weg ----
  drawerAway() {
    const l = this.logic;
    const now = this.now();
    if (l.phase === 'draw') l.drawerAway(now);
    if (l.phase === 'choose') this.chooseLeft = Math.max(0, this.chooseDeadline - now);
    this.awayUntil = now + AWAY_MS;
  }

  drawerBack() {
    const l = this.logic;
    const now = this.now();
    this.awayUntil = null;
    if (l.phase === 'draw') l.drawerBack(now);
    if (l.phase === 'choose') this.chooseDeadline = now + Math.max(8000, this.chooseLeft ?? CHOOSE_MS);
    this.renderAll();
    this.syncEveryone();
  }

  // ---- Nachrichten vom Handy ----
  onMessage(id, msg) {
    const l = this.logic;
    const now = this.now();
    if (id === l.drawer) {
      if (this.awayUntil !== null) return;
      if (msg.action === 'choose' && l.phase === 'choose') {
        if (l.choose(id, msg.index, now)) this.onDrawStart();
        return;
      }
      if (l.phase !== 'draw') return;
      // Malnachrichten sind nummeriert: `ack` sagt dem Handy, bis wohin der TV-Stand reicht.
      // Lücke = Nachrichten unterwegs verloren (Puffer übergelaufen) → Handy auf den TV-Stand bringen
      const n = Number.isInteger(msg.n) ? msg.n : null;
      const gap = n !== null && n > this.ack + 1;
      if (n !== null && n > this.ack) this.ack = n;
      // Punkte, deren Strichanfang verloren ging, nicht an einen fremden Strich hängen
      // … und merken, dass der neueste Strich hier fehlt: ein folgendes „Rückgängig“ gilt ihm, nicht dem davor
      if (gap && msg.action === 'pts') this.dropping = this.lostStroke = true;
      this.onPaint(msg);
      if (gap || msg.action === 'sync') this.syncPlayer(id);
      return;
    }
    if (msg.action === 'guess') this.onGuess(id, String(msg.text ?? '').trim().slice(0, 40), now);
  }

  onPaint(msg) {
    switch (msg.action) {
      case 'stroke': {
        // Obergrenze gegen Datenfluten; die Punkte eines abgelehnten Strichs ebenfalls verwerfen
        this.lostStroke = false;
        this.dropping = this.ops.length >= MAX_OPS || totalValues(this.ops) >= MAX_TOTAL_VALUES;
        if (this.dropping) return;
        const c = msg.c === RUBBER || INKS.includes(msg.c) ? msg.c : INKS[0];
        const w = Math.min(0.08, Math.max(0.002, Number(msg.w) || 0.018));
        const p = cleanPts(msg.p);
        if (!p.length) return;
        this.painter.push({ c, w, p });
        this.movePen();
        break;
      }
      case 'pts': {
        const s = this.ops[this.ops.length - 1];
        if (this.dropping || !s || isFill(s)) return;
        const from = s.p.length;
        s.p.push(...cleanPts(msg.p));
        if (s.p.length > MAX_STROKE_VALUES) s.p.length = MAX_STROKE_VALUES;
        const over = totalValues(this.ops) - MAX_TOTAL_VALUES;
        if (over > 0) {
          s.p.length = Math.max(from, s.p.length - over - (over % 2));
          this.dropping = true;
        }
        this.painter.extend(from);
        this.movePen();
        break;
      }
      case 'fill': {
        if (this.ops.length >= MAX_OPS || !INKS.includes(msg.c)) return;
        const [x, y] = cleanPts([msg.x, msg.y]);
        if (x === undefined) return;
        this.dropping = this.lostStroke = false;
        this.painter.push({ k: 'f', c: msg.c, x, y });
        break;
      }
      case 'undo':
        this.dropping = false;
        // Der zurückgenommene Strich kam nie an (Funkloch, Review E N2) → nichts entfernen
        if (this.lostStroke) this.lostStroke = false;
        else if (this.ops.length) this.painter.pop();
        break;
      case 'clear':
        this.dropping = this.lostStroke = false;
        this.painter.clear();
        break;
    }
  }

  onGuess(id, text, now) {
    const l = this.logic;
    const res = l.guess(id, text, now);
    if (res === 'ignored') return;
    (this.tips[id] ??= []).push({ text, res });
    if (res === 'correct') {
      const c = l.correct[l.correct.length - 1];
      this.turnGain[id] = c.points;
      this.turnGain[l.drawer] = l.scores[l.drawer] - (this.drawerBase ?? 0);
      this.ctx.sound.ding();
      this.ctx.send(id, { type: 'event', event: 'draw.result', result: 'correct', points: c.points });
      this.ctx.send(l.drawer, { type: 'event', event: 'draw.tip', name: this.names[id], result: 'correct' });
      this.bubble(id, { kind: 'good', html: `<b>✓ hat es!</b><span class="plus">+${c.points}</span><span class="t">${secs(c.ms)} s</span>` });
      this.pulse(id);
      this.pulse(l.drawer);
      if (l.phase === 'reveal') return this.onReveal();
      this.syncPlayer(id);
      this.renderSide();
      return;
    }
    this.ctx.send(id, { type: 'event', event: 'draw.result', result: res, text });
    // „Fast richtig“ erfährt nur, wer getippt hat – am TV und beim Zeichner nur die falschen Tipps
    if (res === 'wrong') {
      this.bubble(id, { kind: 'tip', html: esc(text) });
      this.ctx.send(l.drawer, { type: 'event', event: 'draw.tip', name: this.names[id], text, result: 'wrong' });
    }
  }

  onPlayerLeft(id) {
    const l = this.logic;
    if (id === l.drawer && (l.phase === 'choose' || l.phase === 'draw')) {
      this.drawerAway();
      this.renderAll();
      this.syncEveryone();
      return;
    }
    l.dropPlayer(id);
    this.setRowState(id);
    if (l.phase === 'reveal') this.onReveal();
    else this.renderSide();
  }

  onPlayerReturned(id) {
    const l = this.logic;
    l.restorePlayer(id);
    this.setRowState(id);
    if (id === l.drawer && this.awayUntil !== null) this.drawerBack();
    else this.syncPlayer(id);
  }

  // ---- Handys ----
  syncEveryone() {
    for (const id of Object.keys(this.logic.scores)) if (this.ctx.isConnected(id)) this.syncPlayer(id);
  }

  syncPlayer(id) {
    const l = this.logic;
    const now = this.now();
    const drawerName = this.names[l.drawer];
    const base = { type: 'view', score: l.scores[id] };
    if (this.awayUntil !== null && id !== l.drawer && (l.phase === 'choose' || l.phase === 'draw')) {
      return this.ctx.send(id, { ...base, view: 'draw.wait', text: `${drawerName} ist nicht verbunden – wir warten kurz …`, away: true });
    }
    if (l.phase === 'choose') {
      if (id === l.drawer) {
        return this.ctx.send(id, { ...base, view: 'draw.choose', options: l.options.map((o) => ({ ...o, label: LEVELS[o.level].label, mult: LEVELS[o.level].mult })), remaining: this.chooseDeadline - now, total: CHOOSE_MS });
      }
      return this.ctx.send(id, { ...base, view: 'draw.wait', text: `${drawerName} sucht sich einen Begriff aus …` });
    }
    if (l.phase === 'draw') {
      const common = { remaining: l.remaining(now), total: l.drawTimeMs, level: l.level, levelLabel: levelLabel(l.level) };
      if (id === l.drawer) {
        return this.ctx.send(id, { ...base, ...common, view: 'draw.canvas', word: l.word, ops: this.ops, ack: this.ack, guessed: l.correct.map((c) => this.names[c.id]) });
      }
      const solved = l.correct.some((c) => c.id === id);
      return this.ctx.send(id, {
        ...base,
        ...common,
        view: 'draw.guess',
        drawer: drawerName,
        hint: l.hint(now),
        solved,
        word: solved ? l.word : null,
        tips: (this.tips[id] ?? []).slice(-5),
      });
    }
    if (l.phase === 'reveal') {
      const hits = l.correct.map((c) => ({ name: this.names[c.id], s: secs(c.ms), me: c.id === id }));
      const role = id === l.drawer ? 'drawer' : l.correct.some((c) => c.id === id) ? 'hit' : 'miss';
      return this.ctx.send(id, { ...base, view: 'draw.reveal', word: l.word, gained: this.turnGain[id] ?? 0, hits, role, drawer: drawerName });
    }
  }

  // ---- Darstellung ----
  buildDom() {
    this.ctx.stage.innerHTML = `
      <div class="game-head">
        <span class="title">🎨 Malen &amp; Raten</span>
        <span class="sub" data-ref="round"></span>
        <span class="right" data-ref="drawer"></span>
      </div>
      <div class="draw atelier">
        <div class="easel" data-ref="easel">
          <div class="board" style="--grain:url(${paperGrain()})">
            <canvas class="fill-layer" width="${BOARD_W}" height="${BOARD_H}"></canvas>
            <canvas class="ink-layer" width="${BOARD_W}" height="${BOARD_H}"></canvas>
            <div class="pen" data-ref="pen"></div>
            <div class="sign" data-ref="sign" hidden></div>
            <div class="overlay" data-ref="overlay" hidden></div>
          </div>
          <div class="plate overlay" data-ref="plate" hidden></div>
        </div>
        <div class="side">
          <div class="hint panel">
            <div class="hint-top">
              <div class="ring" data-ref="ring">
                <svg viewBox="0 0 100 100" aria-hidden="true">
                  <circle class="track" cx="50" cy="50" r="${RING_R}"></circle>
                  <circle class="bar" data-ref="ringBar" cx="50" cy="50" r="${RING_R}" stroke-dasharray="${RING_C.toFixed(1)}" stroke-dashoffset="0"></circle>
                </svg>
                <span class="secs" data-ref="secs"></span>
              </div>
              <div class="hint-info">
                <div class="label" data-ref="hintLabel"></div>
                <div class="meta" data-ref="hintMeta"></div>
              </div>
              <div class="level" data-ref="level" hidden></div>
            </div>
            <div class="pattern" data-ref="hint"></div>
          </div>
          <div class="crowd panel" data-ref="crowd"></div>
        </div>
      </div>`;
    this.refs = {};
    this.ctx.stage.querySelectorAll('[data-ref]').forEach((n) => { this.refs[n.dataset.ref] = n; });
    const [fill, ink] = this.ctx.stage.querySelectorAll('.board canvas');
    this.painter = new Painter(fill, ink);
    this.painter.ops = this.ops;
    this.byId = Object.fromEntries(this.ctx.players.map((p) => [p.id, p]));
  }

  /** Stiftspitze: zeigt live, wo gerade gemalt wird, und blendet kurz danach aus. */
  movePen() {
    const s = this.ops[this.ops.length - 1];
    const pen = this.refs.pen;
    if (!s || isFill(s) || s.p.length < 2) return;
    const x = s.p[s.p.length - 2] * BOARD_W;
    const y = s.p[s.p.length - 1] * BOARD_H;
    pen.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    if (pen.dataset.c !== s.c) {
      pen.dataset.c = s.c;
      pen.style.setProperty('--c', s.c === RUBBER ? '#b9ad94' : s.c);
      pen.classList.toggle('rubber', s.c === RUBBER);
    }
    pen.classList.add('on');
    clearTimeout(this.penTimer);
    this.penTimer = setTimeout(() => pen.classList.remove('on'), 700);
  }

  get ops() {
    return this._ops;
  }

  set ops(list) {
    this._ops = list;
    if (this.painter) this.painter.ops = list;
  }

  renderAll() {
    const l = this.logic;
    const r = this.refs;
    const turnNo = l.turnIndex + 1;
    const perRound = l.players.length;
    r.round.textContent = `Runde ${Math.min(this.rounds, Math.floor(l.turnIndex / perRound) + 1)} von ${this.rounds} · Zug ${turnNo}/${l.turns.length}`;
    const d = l.drawer;
    r.drawer.innerHTML = `<span class="chip drawer-chip" style="--c:${this.colors[d]}"><span class="dot"></span><b>${esc(this.names[d])}</b> malt ✏️</span>`;
    r.sign.hidden = l.phase !== 'draw';
    r.sign.innerHTML = `<span style="color:${this.colors[d]}">${esc(this.names[d])}</span>`;

    const ov = r.overlay;
    const away = this.awayUntil !== null;
    ov.className = `overlay ${away ? 'away' : l.phase}`;
    if (away) {
      ov.hidden = false;
      ov.innerHTML = `<div class="away-card">
          <div class="plug">📵</div>
          <div class="line"><b style="color:${this.colors[d]}">${esc(this.names[d])}</b> ist nicht mehr verbunden</div>
          <div class="sub" data-ref="awayLeft"></div>
        </div>`;
      this.renderAway();
    } else if (l.phase === 'choose') {
      ov.hidden = false;
      ov.innerHTML = `<div class="choosing">
          <div class="cards">${l.options.map((o) => `<span class="lv${o.level}"><i>?</i><em>${LEVELS[o.level].label}</em></span>`).join('')}</div>
          <div class="line"><b style="color:${this.colors[d]}">${esc(this.names[d])}</b> sucht sich einen Begriff aus …</div>
          <div class="sub">Gleich wird gemalt – Handys bereithalten!</div>
        </div>`;
    } else if (l.phase === 'reveal' && !l.word) {
      ov.hidden = false;
      ov.innerHTML = `<div class="skip-card"><div class="kicker">Zug übersprungen</div><div class="line">${esc(this.names[d])} ist diesmal nicht dran</div></div>`;
    } else {
      ov.hidden = true;
      ov.innerHTML = '';
    }

    const reveal = l.phase === 'reveal' && !!l.word;
    r.easel.classList.toggle('revealing', reveal && this.ops.length > 0);
    r.plate.hidden = !reveal;
    r.plate.innerHTML = reveal ? this.plateHtml() : '';
    this.renderSide();
    this.renderCrowd();
  }

  renderAway() {
    const n = this.refs.overlay.querySelector('[data-ref="awayLeft"]');
    if (!n || this.awayUntil === null) return;
    setText(n, `Wir warten noch ${Math.max(0, Math.ceil((this.awayUntil - this.now()) / 1000))} s – dann geht’s weiter.`);
  }

  /** Schild unter dem Bild: Begriff und wer ihn wann erraten hat. */
  plateHtml() {
    const l = this.logic;
    const chars = [...l.word];
    const size = Math.max(44, Math.min(92, Math.floor(1300 / (chars.length * 0.62 + 2))));
    const letters = chars.map((ch, i) => (ch === ' '
      ? '<span class="sp"> </span>'
      : `<span style="animation-delay:${250 + i * 45}ms">${esc(ch)}</span>`)).join('');
    const hits = l.correct.map((c) => `<span class="hit" style="--c:${this.colors[c.id]}"><b>${esc(this.names[c.id])}</b> ${secs(c.ms)} s</span>`).join('');
    const who = l.correct.length
      ? `<span class="lead">Erraten von</span>${hits}`
      : this.ops.length ? '<span class="none">Niemand hat’s erkannt – abstrakte Kunst! 🖼️</span>' : '<span class="none">Diesmal blieb die Leinwand leer</span>';
    return `<div class="plate-in">
        <div class="kicker">Gesucht war <span class="lvl lv${l.level}">${levelLabel(l.level)}</span></div>
        <div class="word" style="font-size:${size}px">${letters}</div>
        <div class="who">${who}</div>
      </div>`;
  }

  renderSide() {
    const l = this.logic;
    const r = this.refs;
    const now = this.now();
    const away = this.awayUntil !== null;
    if (l.phase === 'draw') {
      const left = l.remaining(now);
      this.setRing(left / l.drawTimeMs, String(Math.ceil(left / 1000)), away ? 'choose' : left < 10_000 ? 'low' : '');
      this.setHint(l.hint(now));
      setText(r.hintLabel, 'Gesucht');
      setText(r.hintMeta, wordMeta(l.word));
    } else if (l.phase === 'choose') {
      const left = away ? this.chooseLeft ?? CHOOSE_MS : Math.max(0, this.chooseDeadline - now);
      this.setRing(left / CHOOSE_MS, String(Math.ceil(left / 1000)), 'choose');
      this.setHint('');
      setText(r.hintLabel, 'Begriff');
      setText(r.hintMeta, 'wird gerade ausgesucht …');
    } else {
      this.setRing(0, l.word && l.correct.length ? '✓' : '–', 'done');
      this.setHint(l.word ? l.hint(now) : '');
      setText(r.hintLabel, l.word ? 'Aufgelöst' : 'Begriff');
      setText(r.hintMeta, l.word ? verdict(l) : '');
    }
    const lvl = l.word ? `lv${l.level}` : '';
    if (r.level.dataset.lv !== lvl) {
      r.level.dataset.lv = lvl;
      r.level.hidden = !lvl;
      r.level.className = `level ${lvl}`;
      r.level.innerHTML = lvl ? `<b>${LEVELS[l.level].label}</b><span>×${String(LEVELS[l.level].mult).replace('.', ',')}</span>` : '';
    }
    this.renderCrowd();
  }

  setRing(frac, label, mode) {
    const r = this.refs;
    const off = (RING_C * (1 - Math.max(0, Math.min(1, frac)))).toFixed(1);
    if (r.ringBar.getAttribute('stroke-dashoffset') !== off) r.ringBar.setAttribute('stroke-dashoffset', off);
    setText(r.secs, label);
    const cls = `ring ${mode}`;
    if (r.ring.getAttribute('class') !== cls) r.ring.setAttribute('class', cls);
  }

  /** Buchstaben-Kacheln; neu aufgedeckte Buchstaben klappen auf. */
  setHint(hint) {
    if (hint === this.shownHint) return;
    const prev = hintTiles(this.shownHint ?? '');
    this.shownHint = hint;
    const node = this.refs.hint;
    if (!hint) {
      node.style.removeProperty('--tile');
      node.innerHTML = '<span class="placeholder"><i></i><i></i><i></i></span>';
      return;
    }
    const tiles = hintTiles(hint);
    const words = hint.split('   ').map((w) => hintTiles(w).length);
    const units = tiles.reduce((n, t) => n + (t.kind === 'gap' ? 0.6 : 1), 0);
    let size = Math.floor(HINT_W / units) - 8;
    let wrap = false;
    if (size < 40 && words.length > 1) {
      wrap = true;
      size = Math.floor(HINT_W / Math.max(...words)) - 8;
    }
    size = Math.max(22, Math.min(64, size));
    node.style.setProperty('--tile', `${size}px`);
    node.classList.toggle('wrap', wrap);
    const same = prev.length === tiles.length;
    let k = 0;
    node.innerHTML = tiles.map((t, i) => {
      if (t.kind === 'gap') return '<i class="gap"></i>';
      const fresh = same && t.kind === 'letter' && prev[i].kind === 'blank';
      const style = fresh ? ` style="animation-delay:${k++ * 70}ms"` : '';
      return `<span class="tile ${t.kind}${fresh ? ' new' : ''}"${style}>${esc(t.ch)}</span>`;
    }).join('');
  }

  // ---- Publikum: eine Zeile je Spieler mit Sprechblasen ----
  buildCrowd() {
    const l = this.logic;
    this.drawerBase = l.scores[l.drawer];
    this.rows = {};
    const box = this.refs.crowd;
    box.innerHTML = '';
    const order = [l.drawer, ...l.players.map((p) => p.id).filter((id) => id !== l.drawer)];
    box.style.setProperty('--rows', order.length);
    for (const id of order) {
      const row = document.createElement('div');
      row.className = `who-row${id === l.drawer ? ' drawer' : ''}`;
      row.dataset.id = id;
      row.style.setProperty('--c', this.colors[id]);
      row.innerHTML = `${avatarHtml(this.byId[id], 64, { turn: id === l.drawer })}
        <div class="id"><span class="name">${esc(this.names[id])}</span><span class="pts">${l.scores[id]}</span></div>
        <div class="talk"></div>`;
      box.append(row);
      this.rows[id] = { row, talk: row.querySelector('.talk'), pts: row.querySelector('.pts'), shown: null };
      this.setRowState(id);
    }
  }

  setRowState(id) {
    const r = this.rows?.[id];
    if (r) r.row.classList.toggle('off', !this.ctx.isConnected(id));
  }

  /** Neue Sprechblase eines Spielers (die älteren rücken nach rechts und verblassen). */
  bubble(id, { kind, html }) {
    const r = this.rows?.[id];
    if (!r) return;
    if (kind === 'good') r.talk.innerHTML = '';
    const el = document.createElement('div');
    el.className = `bubble ${kind}`;
    el.innerHTML = html;
    r.talk.prepend(el);
    while (r.talk.children.length > BUBBLES) r.talk.lastElementChild.remove();
    r.shown = 'tips';
  }

  pulse(id) {
    const row = this.rows?.[id]?.row;
    if (!row) return;
    row.classList.remove('pop');
    void row.offsetWidth;
    row.classList.add('pop');
  }

  /** Punktestände und Status-Blasen (Zeichner, Auflösung, offline) aktualisieren. */
  renderCrowd() {
    const l = this.logic;
    if (!this.rows) return;
    for (const [id, r] of Object.entries(this.rows)) {
      setText(r.pts, String(l.scores[id]));
      const done = l.correct?.some((c) => c.id === id);
      r.row.classList.toggle('done', !!done);
      let state = null;
      if (!this.ctx.isConnected(id)) state = 'off';
      else if (id === l.drawer) state = `${l.phase === 'reveal' ? 'reveal-drawer' : l.phase === 'draw' ? 'drawing' : 'choosing'}:${this.turnGain[id] ?? 0}`;
      else if (l.phase === 'reveal' && !done) state = 'miss';
      else if (l.phase === 'reveal') state = 'hit';
      if (state === r.state) continue;
      r.state = state;
      const kind = state?.split(':')[0];
      if (state === 'off') this.status(r, 'sys', '📵 nicht verbunden');
      else if (kind === 'drawing') this.status(r, 'pen', `✏️ malt gerade${this.turnGain[id] ? ` <span class="plus">+${this.turnGain[id]}</span>` : ''}`);
      else if (kind === 'choosing') this.status(r, 'pen', '🤔 sucht einen Begriff aus');
      else if (kind === 'reveal-drawer') this.status(r, 'pen', this.turnGain[id] ? `🎨 Bild erkannt <span class="plus">+${this.turnGain[id]}</span>` : l.word ? '🎨 Bild nicht erkannt' : '⏭️ übersprungen');
      else if (!state && r.shown === 'status') {
        r.talk.innerHTML = '';
        r.statusKey = null;
        r.shown = null;
      } else if (state === 'miss' && l.word) this.status(r, 'sys', r.shown === 'tips' ? null : '✗ nicht erraten', true);
    }
  }

  /** Status-Blase (ersetzt Tipps nur, wenn `keep` nicht gesetzt ist bzw. keine Tipps da sind). */
  status(r, kind, html, keep = false) {
    if (keep && r.shown === 'tips') {
      const tag = document.createElement('div');
      tag.className = 'bubble sys small';
      tag.textContent = '✗ nicht erraten';
      r.talk.prepend(tag);
      while (r.talk.children.length > BUBBLES) r.talk.lastElementChild.remove();
      return;
    }
    if (!html) return;
    const key = `${kind}:${html}`;
    if (r.statusKey === key) return;
    r.statusKey = key;
    r.talk.innerHTML = `<div class="bubble ${kind}">${html}</div>`;
    r.shown = 'status';
  }
}

function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function wordMeta(word) {
  const parts = word.split(/[\s-]+/).filter(Boolean).length;
  const letters = [...word].filter((c) => /[\p{L}\p{N}]/u.test(c)).length;
  return `${letters} Buchstaben${parts > 1 ? ` · ${parts} Wörter` : ''}`;
}

function verdict(l) {
  const guessers = l.history.at(-1)?.guessers ?? l.guessers.length;
  const hits = l.correct.length;
  if (!hits) return 'Niemand hat’s erraten 😅';
  if (hits >= guessers) return guessers > 1 ? 'Alle haben es erraten! 🎉' : 'Erraten! 🎉';
  return `${hits} von ${guessers} haben es erraten`;
}

function cleanPts(p) {
  if (!Array.isArray(p)) return [];
  const out = [];
  for (let i = 0; i + 1 < p.length && i < 4000; i += 2) {
    const x = Number(p[i]);
    const y = Number(p[i + 1]);
    // auf 3 Stellen wie am Handy – hält die Zeichnung beim Zurückschicken klein (siehe MAX_TOTAL_VALUES)
    if (Number.isFinite(x) && Number.isFinite(y)) out.push(Math.round(Math.min(1, Math.max(0, x)) * 1000) / 1000, Math.round(Math.min(1, Math.max(0, y)) * 1000) / 1000);
  }
  return out;
}
