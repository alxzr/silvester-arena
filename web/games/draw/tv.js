// Malen & Raten – TV-Seite.
import { freshPool, markUsed } from '../../core/used-store.js';
import { DrawGame, DEFAULTS } from './logic.js';
import { DEFAULT_WORDS, PARTY_WORDS, ADULT } from './words.js';
import { BOARD_W, BOARD_H, COLORS, drawStroke } from './shared.js';
import { esc } from '../../tv/dom.js';
import { topOf } from '../../core/highlights.js';

const REVEAL_MS = 5500;
const CHOOSE_MS = DEFAULTS.chooseTimeMs;
const MIN_CUSTOM = 6;

export default {
  id: 'draw',
  title: 'Malen & Raten',
  icon: '🎨',
  blurb: 'Einer malt auf dem Handy, alle anderen raten auf ihrem.',
  rules: ["Reihum malt jemand am Handy – die Zeichnung erscheint live hier.", "Alle anderen raten und tippen den Begriff ins Handy. Wer schneller rät, bekommt mehr.", "Wer malt, punktet für jeden Treffer. Keine Buchstaben malen!"],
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
    const standard = DEFAULT_WORDS.map((word) => ({ word }));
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
    this.strokes = [];
    this.feed = [];
    this.turnGain = {};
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

  destroy() {}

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
    if (!l.nextTurn()) {
      const ranking = l.ranking().map((r) => ({ id: r.id, place: r.place, scoreLabel: `${r.score} Punkte` }));
      const picasso = topOf(l.drawerHits).map((id) => ({ id, icon: '🎨', title: 'Picasso des Abends', text: `Zeichnungen von ${this.names[id]} wurden ${l.drawerHits[id]}× erraten` }));
      return this.ctx.finish(ranking, picasso);
    }
    this.strokes = [];
    this.turnGain = {};
    this.feed = [];
    this.chooseDeadline = this.now() + CHOOSE_MS;
    if (!this.ctx.isConnected(l.drawer)) l.dropPlayer(l.drawer);
    this.redraw();
    this.renderAll();
    this.syncEveryone();
    if (l.phase === 'reveal') this.onReveal();
  }

  tick() {
    const l = this.logic;
    const now = this.now();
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
      const left = l.deadline - now;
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
    if (l.word) {
      this.ctx.sound[l.correct.length ? 'ding' : 'wrong']();
    }
    this.renderAll();
    this.syncEveryone();
    this.cancelReveal?.();
    this.cancelReveal = this.ctx.after(REVEAL_MS, () => this.nextTurn());
  }

  // ---- Nachrichten vom Handy ----
  onMessage(id, msg) {
    const l = this.logic;
    const now = this.now();
    if (id === l.drawer) {
      if (msg.action === 'choose' && l.phase === 'choose') {
        if (l.choose(id, msg.index, now)) this.onDrawStart();
        return;
      }
      if (l.phase !== 'draw') return;
      switch (msg.action) {
        case 'stroke': {
          // Obergrenze gegen Datenfluten; die Punkte eines abgelehnten Strichs ebenfalls verwerfen
          this.dropping = this.strokes.length >= 600;
          if (this.dropping) return;
          const c = COLORS.includes(msg.c) ? msg.c : COLORS[0];
          const w = Math.min(0.06, Math.max(0.002, Number(msg.w) || 0.01));
          this.strokes.push({ c, w, p: cleanPts(msg.p) });
          this.drawLast(0);
          break;
        }
        case 'pts': {
          if (this.dropping) return;
          const s = this.strokes[this.strokes.length - 1];
          if (!s) return;
          const from = s.p.length;
          s.p.push(...cleanPts(msg.p));
          if (s.p.length > 20000) s.p.length = 20000;
          this.drawLast(from);
          break;
        }
        case 'undo':
          this.dropping = false;
          this.strokes.pop();
          this.redraw();
          break;
        case 'clear':
          this.dropping = false;
          this.strokes = [];
          this.redraw();
          break;
      }
      return;
    }
    if (msg.action === 'guess') {
      const text = String(msg.text ?? '').slice(0, 40);
      const res = l.guess(id, text, now);
      if (res === 'ignored') return;
      if (res === 'correct') {
        const c = l.correct[l.correct.length - 1];
        this.turnGain[id] = c.points;
        this.turnGain[l.drawer] = (this.turnGain[l.drawer] ?? 0) + 80;
        this.addFeed(`${esc(this.names[id])} hat es erraten! +${c.points}`, 'good');
        this.ctx.sound.ding();
        this.ctx.send(id, { type: 'event', event: 'draw.result', result: 'correct', points: c.points });
        if (l.phase === 'reveal') return this.onReveal();
        this.syncPlayer(id);
        this.renderSide();
      } else {
        this.addFeed(res === 'close'
          ? `${esc(this.names[id])} ist ganz nah dran …`
          : `<b style="color:${this.colors[id]}">${esc(this.names[id])}:</b> ${esc(text)}`, res);
        this.ctx.send(id, { type: 'event', event: 'draw.result', result: res, text });
      }
    }
  }

  onPlayerLeft(id) {
    const wasDrawer = id === this.logic.drawer;
    this.logic.dropPlayer(id);
    this.addFeed(`${esc(this.names[id])} ist nicht mehr verbunden`, 'close');
    if (this.logic.phase === 'reveal') this.onReveal();
    else if (wasDrawer) this.renderAll();
    else this.renderSide();
  }

  onPlayerReturned(id) {
    this.logic.restorePlayer(id);
    this.syncPlayer(id);
  }

  // ---- Handys ----
  syncEveryone() {
    for (const id of Object.keys(this.logic.scores)) this.syncPlayer(id);
  }

  syncPlayer(id) {
    const l = this.logic;
    const now = this.now();
    const drawerName = this.names[l.drawer];
    const base = { type: 'view', score: l.scores[id] };
    if (l.phase === 'choose') {
      if (id === l.drawer) {
        return this.ctx.send(id, { ...base, view: 'draw.choose', options: l.options, remaining: this.chooseDeadline - now, total: CHOOSE_MS });
      }
      return this.ctx.send(id, { ...base, view: 'draw.wait', text: `${drawerName} sucht sich einen Begriff aus …` });
    }
    if (l.phase === 'draw') {
      if (id === l.drawer) {
        return this.ctx.send(id, { ...base, view: 'draw.canvas', word: l.word, remaining: l.deadline - now, total: l.drawTimeMs, strokes: this.strokes });
      }
      const solved = l.correct.some((c) => c.id === id);
      return this.ctx.send(id, {
        ...base,
        view: 'draw.guess',
        drawer: drawerName,
        hint: l.hint(now),
        solved,
        word: solved ? l.word : null,
        remaining: l.deadline - now,
        total: l.drawTimeMs,
      });
    }
    if (l.phase === 'reveal') {
      return this.ctx.send(id, { ...base, view: 'draw.reveal', word: l.word, gained: this.turnGain[id] ?? 0 });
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
      <div class="draw">
        <div class="board">
          <canvas width="${BOARD_W}" height="${BOARD_H}"></canvas>
          <div class="overlay" data-ref="overlay" hidden></div>
        </div>
        <div class="side">
          <div class="hint panel">
            <div class="pattern" data-ref="hint"></div>
            <div class="meta" data-ref="hintMeta"></div>
            <div class="timer" data-ref="timer" style="margin-top:16px"><div></div></div>
          </div>
          <div class="scores panel" data-ref="scores"></div>
          <div class="feed panel" data-ref="feed"></div>
        </div>
      </div>`;
    this.refs = {};
    this.ctx.stage.querySelectorAll('[data-ref]').forEach((n) => { this.refs[n.dataset.ref] = n; });
    this.canvas = this.ctx.stage.querySelector('canvas');
    this.g = this.canvas.getContext('2d');
  }

  redraw() {
    this.g.fillStyle = '#fffdf7';
    this.g.fillRect(0, 0, BOARD_W, BOARD_H);
    for (const s of this.strokes) drawStroke(this.g, s, BOARD_W, BOARD_H);
  }

  drawLast(from) {
    const s = this.strokes[this.strokes.length - 1];
    if (s) drawStroke(this.g, s, BOARD_W, BOARD_H, from);
  }

  renderAll() {
    const l = this.logic;
    const r = this.refs;
    const turnNo = l.turnIndex + 1;
    const perRound = l.players.length;
    r.round.textContent = `Runde ${Math.min(this.rounds, Math.floor(l.turnIndex / perRound) + 1)} von ${this.rounds} · Zug ${turnNo}/${l.turns.length}`;
    const d = l.drawer;
    r.drawer.innerHTML = `<span class="chip"><span class="dot" style="background:${this.colors[d]}"></span>${esc(this.names[d])} malt</span>`;

    const ov = r.overlay;
    if (l.phase === 'choose') {
      ov.hidden = false;
      ov.innerHTML = `<div class="line">✏️</div><div class="line"><b style="color:${this.colors[d]}">${esc(this.names[d])}</b> ist dran und sucht sich einen Begriff aus …</div>`;
    } else if (l.phase === 'reveal') {
      ov.hidden = false;
      const gains = Object.entries(this.turnGain)
        .sort((a, b) => b[1] - a[1])
        .map(([id, pts]) => `<span class="chip"><span class="dot" style="background:${this.colors[id]}"></span>${esc(this.names[id])} +${pts}</span>`)
        .join(' ');
      ov.innerHTML = l.word
        ? `<div class="line muted">Gesucht war</div><div class="word">${esc(l.word)}</div>
           <div class="line">${gains || 'Diesmal hat es niemand erraten 😅'}</div>`
        : `<div class="line">${esc(this.names[d])} wurde übersprungen</div>`;
      ov.style.background = 'rgba(10,15,38,0.72)';
    } else {
      ov.hidden = true;
      ov.style.background = '';
    }
    this.renderSide();
  }

  renderSide() {
    const l = this.logic;
    const r = this.refs;
    const now = this.now();
    if (l.phase === 'draw') {
      setHint(r.hint, l.hint(now));
      const letters = [...l.word].filter((c) => /[\p{L}\p{N}]/u.test(c)).length;
      r.hintMeta.textContent = `${letters} Buchstaben · noch ${Math.max(0, Math.ceil((l.deadline - now) / 1000))} s`;
      const frac = Math.max(0, (l.deadline - now) / l.drawTimeMs);
      r.timer.firstElementChild.style.width = `${frac * 100}%`;
      r.timer.classList.toggle('low', frac < 0.2);
    } else {
      setHint(r.hint, l.phase === 'reveal' && l.word ? l.hint(now) : '…');
      r.hintMeta.textContent = l.phase === 'choose' ? 'Begriff wird gewählt' : '';
      r.timer.firstElementChild.style.width = l.phase === 'choose'
        ? `${Math.max(0, (this.chooseDeadline - now) / CHOOSE_MS) * 100}%`
        : '0%';
    }
    const sorted = [...l.players].sort((a, b) => l.scores[b.id] - l.scores[a.id]);
    r.scores.innerHTML = sorted.map((p) => {
      const done = l.correct?.some((c) => c.id === p.id);
      const role = p.id === l.drawer ? '<span class="role">✏️ malt</span>' : '';
      const off = this.ctx.isConnected(p.id) ? '' : ' style="opacity:.45"';
      return `<div class="row ${done ? 'done' : ''}"${off}><span class="dot" style="background:${this.colors[p.id]}"></span><span class="name">${esc(p.name)}</span>${role}<span class="pts">${l.scores[p.id]}</span></div>`;
    }).join('');
  }

  addFeed(html, kind = '') {
    this.feed.push({ html, kind });
    if (this.feed.length > 12) this.feed.shift();
    this.refs.feed.innerHTML = this.feed.map((f) => `<div class="msg ${f.kind}">${f.html}</div>`).join('');
  }
}

/** Hinweis einzeilig halten: Schriftgröße an die Länge anpassen (Monospace ≈ 0,6 em breit). */
function setHint(node, text) {
  if (node.textContent === text) return;
  node.textContent = text;
  const size = Math.floor((500 / Math.max(1, text.length) - 2) / 0.6);
  node.style.fontSize = `${Math.max(18, Math.min(52, size))}px`;
}

function cleanPts(p) {
  if (!Array.isArray(p)) return [];
  const out = [];
  for (let i = 0; i + 1 < p.length && i < 4000; i += 2) {
    const x = Number(p[i]);
    const y = Number(p[i + 1]);
    if (Number.isFinite(x) && Number.isFinite(y)) out.push(Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y)));
  }
  return out;
}
