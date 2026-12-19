// Malen & Raten – TV-Seite.
import { rememberDrawing } from '../../tv/gallery.js';
import { freshPool, markUsed } from '../../core/used-store.js';
import { DrawGame, DEFAULTS } from './logic.js';
import { DEFAULT_WORDS, PARTY_WORDS, ADULT } from './words.js';
import { BOARD_W, BOARD_H, COLORS, ERASER, drawStroke, hintTiles, paperGrain } from './shared.js';
import { esc } from '../../tv/dom.js';
import { topOf } from '../../core/highlights.js';
import { avatarHtml } from '../../tv/avatar.js';

const REVEAL_MS = 5500;
const CHOOSE_MS = DEFAULTS.chooseTimeMs;
const MIN_CUSTOM = 6;
const RING_R = 44;
const RING_C = 2 * Math.PI * RING_R;
/** Breite für die Buchstaben-Kacheln (Seitenleiste abzüglich Rand). */
const HINT_W = 510;
const ERASE = { erase: true };
const FEED_EMPTY = '<div class="empty">Hier landen gleich die Tipps …</div>';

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

  destroy() {
    clearTimeout(this.penTimer);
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
    if (!l.nextTurn()) {
      const ranking = l.ranking().map((r) => ({ id: r.id, place: r.place, scoreLabel: `${r.score} Punkte` }));
      const picasso = topOf(l.drawerHits).map((id) => ({ id, icon: '🎨', title: 'Picasso des Abends', text: `Zeichnungen von ${this.names[id]} wurden ${l.drawerHits[id]}× erraten` }));
      return this.ctx.finish(ranking, picasso);
    }
    this.strokes = [];
    this.turnGain = {};
    this.refs.feed.innerHTML = FEED_EMPTY;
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
    if (l.word && this.strokes.length) rememberDrawing(this.canvas,l.word,this.names[l.drawer]);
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
          this.movePen();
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
          this.movePen();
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
        this.justScored = id;
        this.addFeed(`<span class="ok">✓</span><span class="txt"><b style="color:${this.colors[id]}">${esc(this.names[id])}</b> hat es erraten!</span><span class="plus">+${c.points}</span>`, 'good');
        this.ctx.sound.ding();
        this.ctx.send(id, { type: 'event', event: 'draw.result', result: 'correct', points: c.points });
        if (l.phase === 'reveal') return this.onReveal();
        this.syncPlayer(id);
        this.renderSide();
      } else {
        this.addFeed(res === 'close'
          ? `<span class="hot">🔥</span><span class="txt"><b>${esc(this.names[id])}</b> ist ganz nah dran …</span>`
          : `<span class="who" style="color:${this.colors[id]}">${esc(this.names[id])}</span><span class="txt">${esc(text)}</span>`, res);
        this.ctx.send(id, { type: 'event', event: 'draw.result', result: res, text });
      }
    }
  }

  onPlayerLeft(id) {
    const wasDrawer = id === this.logic.drawer;
    this.logic.dropPlayer(id);
    this.addFeed(`<span class="txt">${esc(this.names[id])} ist nicht mehr verbunden</span>`, 'sys');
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
        <div class="board" style="--grain:url(${paperGrain()})">
          <canvas width="${BOARD_W}" height="${BOARD_H}"></canvas>
          <div class="pen" data-ref="pen"></div>
          <div class="sign" data-ref="sign" hidden></div>
          <div class="overlay" data-ref="overlay" hidden></div>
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
            </div>
            <div class="pattern" data-ref="hint"></div>
          </div>
          <div class="scores panel" data-ref="scores"></div>
          <div class="feed panel" data-ref="feed">${FEED_EMPTY}</div>
        </div>
      </div>`;
    this.refs = {};
    this.ctx.stage.querySelectorAll('[data-ref]').forEach((n) => { this.refs[n.dataset.ref] = n; });
    this.canvas = this.ctx.stage.querySelector('canvas');
    this.g = this.canvas.getContext('2d');
    this.byId = Object.fromEntries(this.ctx.players.map((p) => [p.id, p]));
  }

  // Die Tafel ist transparent – das Papier liegt (statisch) als CSS-Hintergrund darunter.
  redraw() {
    this.g.clearRect(0, 0, BOARD_W, BOARD_H);
    for (const s of this.strokes) drawStroke(this.g, s, BOARD_W, BOARD_H, 0, ERASE);
  }

  drawLast(from) {
    const s = this.strokes[this.strokes.length - 1];
    if (s) drawStroke(this.g, s, BOARD_W, BOARD_H, from, ERASE);
  }

  /** Stiftspitze: zeigt live, wo gerade gemalt wird, und blendet kurz danach aus. */
  movePen() {
    const s = this.strokes[this.strokes.length - 1];
    const pen = this.refs.pen;
    if (!s || s.p.length < 2) return;
    const x = s.p[s.p.length - 2] * BOARD_W;
    const y = s.p[s.p.length - 1] * BOARD_H;
    pen.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    if (pen.dataset.c !== s.c) {
      pen.dataset.c = s.c;
      pen.style.setProperty('--c', s.c);
      pen.classList.toggle('rubber', s.c === ERASER);
    }
    pen.classList.add('on');
    clearTimeout(this.penTimer);
    this.penTimer = setTimeout(() => pen.classList.remove('on'), 700);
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
    ov.className = `overlay ${l.phase}`;
    if (l.phase === 'choose') {
      ov.hidden = false;
      ov.innerHTML = `<div class="choosing">
          <div class="cards" style="--c:${this.colors[d]}"><span>?</span><span>?</span><span>?</span></div>
          <div class="line"><b style="color:${this.colors[d]}">${esc(this.names[d])}</b> sucht sich einen Begriff aus …</div>
          <div class="sub">Gleich wird gemalt – Handys bereithalten!</div>
        </div>`;
    } else if (l.phase === 'reveal') {
      ov.hidden = false;
      ov.innerHTML = l.word ? this.revealHtml() : `<div class="reveal-card"><div class="kicker">Zug übersprungen</div><div class="verdict">${esc(this.names[d])} wurde übersprungen</div></div>`;
    } else {
      ov.hidden = true;
      ov.innerHTML = '';
    }
    this.renderSide();
  }

  revealHtml() {
    const l = this.logic;
    const chars = [...l.word];
    const size = Math.max(56, Math.min(132, Math.floor(1060 / (chars.length * 0.64))));
    const letters = chars.map((ch, i) => (ch === ' '
      ? '<span class="sp"> </span>'
      : `<span style="animation-delay:${250 + i * 55}ms">${esc(ch)}</span>`)).join('');
    const guessers = l.guessers.length;
    const hits = l.correct.length;
    const verdict = !hits
      ? 'Diesmal hat es niemand erraten 😅'
      : hits >= guessers ? (guessers > 1 ? 'Alle haben es erraten! 🎉' : 'Erraten! 🎉') : `${hits} von ${guessers} haben es erraten`;
    const delay = 450 + chars.length * 55;
    const gains = Object.entries(this.turnGain)
      .sort((a, b) => b[1] - a[1])
      .map(([id, pts], i) => `<span class="gain" style="animation-delay:${delay + 150 + i * 120}ms">${avatarHtml(this.byId[id], 40)}<span class="nm">${esc(this.names[id])}</span><b>+${pts}</b></span>`)
      .join('');
    return `<div class="reveal-card">
        <div class="kicker">Gesucht war</div>
        <div class="word" style="font-size:${size}px">${letters}</div>
        <div class="verdict" style="animation-delay:${delay}ms">${verdict}</div>
        ${gains ? `<div class="gains">${gains}</div>` : ''}
      </div>`;
  }

  renderSide() {
    const l = this.logic;
    const r = this.refs;
    const now = this.now();
    if (l.phase === 'draw') {
      const left = Math.max(0, l.deadline - now);
      this.setRing(left / l.drawTimeMs, String(Math.ceil(left / 1000)), left < 10_000 ? 'low' : '');
      this.setHint(l.hint(now));
      setText(r.hintLabel, 'Gesucht');
      setText(r.hintMeta, wordMeta(l.word));
    } else if (l.phase === 'choose') {
      const left = Math.max(0, this.chooseDeadline - now);
      this.setRing(left / CHOOSE_MS, String(Math.ceil(left / 1000)), 'choose');
      this.setHint('');
      setText(r.hintLabel, 'Begriff');
      setText(r.hintMeta, 'wird gerade ausgesucht …');
    } else {
      this.setRing(0, l.word && l.correct.length ? '✓' : '–', 'done');
      this.setHint(l.word ? l.hint(now) : '');
      setText(r.hintLabel, l.word ? 'Aufgelöst' : 'Begriff');
      setText(r.hintMeta, l.word ? wordMeta(l.word) : '');
    }
    this.renderScores();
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
    if (size < 34 && words.length > 1) {
      wrap = true;
      size = Math.floor(HINT_W / Math.max(...words)) - 8;
    }
    size = Math.max(20, Math.min(56, size));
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

  renderScores() {
    const l = this.logic;
    const sorted = [...l.players].sort((a, b) => l.scores[b.id] - l.scores[a.id]);
    const html = sorted.map((p) => {
      const done = l.correct?.some((c) => c.id === p.id);
      const drawer = p.id === l.drawer;
      const gain = this.turnGain[p.id];
      const tag = drawer
        ? `<span class="tag pen">✏️ malt${gain ? ` <b>+${gain}</b>` : ''}</span>`
        : done ? `<span class="tag ok">✓ <b>+${gain ?? ''}</b></span>` : '';
      const cls = `row${drawer ? ' drawer' : ''}${done ? ' done' : ''}${this.ctx.isConnected(p.id) ? '' : ' off'}`;
      return `<div class="${cls}" data-id="${esc(p.id)}">${avatarHtml(this.byId[p.id], 44, { turn: drawer })}<span class="name">${esc(p.name)}</span>${tag}<span class="pts">${l.scores[p.id]}</span></div>`;
    }).join('');
    if (html === this.scoresHtml) return;
    this.scoresHtml = html;
    this.refs.scores.innerHTML = html;
    // Wer gerade getroffen hat, bekommt einen kurzen Puls (nur einmal)
    if (this.justScored) {
      for (const n of this.refs.scores.children) {
        if (n.dataset.id === this.justScored || (n.classList.contains('drawer') && l.phase === 'draw')) n.classList.add('pop');
      }
      this.justScored = null;
    }
  }

  addFeed(html, kind = '') {
    const feed = this.refs.feed;
    feed.querySelector('.empty')?.remove();
    const el = document.createElement('div');
    el.className = `msg ${kind}`;
    el.innerHTML = html;
    feed.append(el);
    while (feed.children.length > 10) feed.firstElementChild.remove();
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
