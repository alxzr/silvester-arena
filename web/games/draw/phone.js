// Malen & Raten – Handy-Ansichten.
import { ASPECT, COLORS, ERASER, SIZES, drawStroke, hintTiles, paperGrain } from './shared.js';
import { esc, h, countdown } from '../../phone/ui.js';

const ERASE = { erase: true };
const buzz = (ms) => navigator.vibrate?.(ms);

const ICON_UNDO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
const ICON_TRASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>';
const ICON_ERASER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21h10"/><path d="m5.5 14.5 8-8a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L12 18H9l-3.5-3.5Z"/><path d="m9.5 10.5 5 5"/></svg>';
const ICON_CHECK = '<svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="23"/><path d="M15 27l7 7 15-16"/></svg>';

/** Buchstaben-Kacheln aus einem Hinweis („_ _ R _ _“). */
function tilesHtml(hint, { flip = false } = {}) {
  const tiles = hintTiles(hint);
  const n = Math.max(1, ...hint.split('   ').map((w) => hintTiles(w).length));
  let k = 0;
  const html = tiles.map((t) => {
    if (t.kind === 'gap') return '<i class="gap"></i>';
    const style = flip && t.kind === 'letter' ? ` style="animation-delay:${100 + k++ * 60}ms"` : '';
    return `<span class="tile ${t.kind}${flip ? ' flip' : ''}"${style}>${esc(t.ch)}</span>`;
  }).join('');
  return `<div class="draw-tiles" style="--n:${n}">${html}</div>`;
}
const wordTiles = (word, opts) => tilesHtml([...String(word ?? '')].join(' '), opts);

export const views = {
  'draw.wait'(el, d) {
    el.append(h(`<div class="center draw-waiting"><div class="draw-pencil">✏️</div><h2>${esc(d.text)}</h2>
      <p class="muted">Deine Punkte: <b class="gold">${d.score}</b></p></div>`));
  },

  'draw.choose'(el, d, api) {
    const wrap = h(`<div class="center draw-choose" style="justify-content:flex-start;gap:16px">
      <h1>Du malst! ✏️</h1><p class="muted">Such dir einen Begriff aus – niemand sonst sieht ihn.</p>
      <div class="timerbar" style="width:100%"><div></div></div>
      <div id="opts" class="draw-opts"></div>
    </div>`);
    for (const [i, w] of d.options.entries()) {
      const letters = [...w].filter((c) => /[\p{L}\p{N}]/u.test(c)).length;
      const b = h(`<button class="choice" data-len="${letters} Buchstaben">${esc(w)}</button>`);
      b.onclick = () => {
        wrap.querySelectorAll('button').forEach((x) => { x.disabled = true; });
        b.classList.add('picked');
        buzz(15);
        api.game({ action: 'choose', index: i });
      };
      wrap.querySelector('#opts').append(b);
    }
    el.append(wrap);
    api.attention();
    const bar = wrap.querySelector('.timerbar > div');
    const stop = countdown(d.remaining, d.total ?? 15000, (_, frac) => { bar.style.width = `${frac * 100}%`; });
    return { destroy: stop };
  },

  'draw.canvas': canvasView,
  'draw.guess': guessView,

  'draw.reveal'(el, d) {
    el.append(h(`<div class="center draw-revealed"><p class="draw-kicker">Der Begriff war</p>
      ${wordTiles(d.word ?? '—', { flip: true })}
      <p class="draw-gain ${d.gained ? 'plus' : ''}">${d.gained ? `<b>+${d.gained}</b> Punkte für dich` : 'Diesmal keine Punkte'}</p>
      <p class="muted">Gesamt: <b class="gold">${d.score}</b></p></div>`));
  },
};

/** Kopfzeile mit Rest-Sekunden und Zeitbalken; liefert die Aktualisierung für countdown(). */
function clockHtml() {
  return '<div class="draw-clock"><span id="t"></span></div>';
}
function tickClock(root) {
  const tEl = root.querySelector('#t');
  const clock = root.querySelector('.draw-clock');
  const bar = root.querySelector('.timerbar');
  return (left, frac) => {
    tEl.textContent = `${Math.ceil(left / 1000)}`;
    bar.firstElementChild.style.width = `${frac * 100}%`;
    const low = frac < 0.2;
    bar.classList.toggle('low', low);
    clock.classList.toggle('low', low);
  };
}

function canvasView(el, d, api) {
  let color = COLORS[0];
  let size = SIZES[1];
  const strokes = (d.strokes || []).map((s) => ({ ...s, p: [...s.p] }));

  const wrap = h(`<div class="draw-pad">
    <div class="draw-top">
      <div class="draw-secret"><span class="k">Du malst</span><span class="w">${esc(d.word)}</span></div>
      ${clockHtml()}
    </div>
    <div class="timerbar"><div></div></div>
    <div id="boardbox" class="draw-boardbox">
      <div class="board draw-paper" style="--grain:url(${paperGrain()})"><canvas></canvas></div>
    </div>
    <div class="draw-dock">
      <div class="palette draw-pal"></div>
      <div class="draw-tools">
        <div class="draw-sizes">
          ${SIZES.map((s, i) => `<button class="sz" data-size="${i}" aria-label="Pinsel ${['fein', 'mittel', 'dick'][i]}"><span class="size" style="--d:${5 + i * 7}px"></span></button>`).join('')}
        </div>
        <button class="tool" id="undo" aria-label="Rückgängig">${ICON_UNDO}<span>Zurück</span></button>
        <button class="tool" id="clear" aria-label="Alles löschen">${ICON_TRASH}<span>Leeren</span></button>
      </div>
    </div>
  </div>`);
  el.append(wrap);

  const box = wrap.querySelector('#boardbox');
  const board = wrap.querySelector('.board');
  const canvas = wrap.querySelector('canvas');
  const dock = wrap.querySelector('.draw-dock');
  const undoBtn = wrap.querySelector('#undo');
  const clearBtn = wrap.querySelector('#clear');
  const g = canvas.getContext('2d');
  let W = 0;
  let H = 0;

  function layout() {
    const maxW = box.clientWidth;
    const maxH = box.clientHeight;
    const w = Math.max(100, Math.min(maxW, maxH * ASPECT));
    board.style.width = `${w}px`;
    board.style.height = `${w / ASPECT}px`;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round((w / ASPECT) * dpr);
    W = canvas.width;
    H = canvas.height;
    redraw();
  }

  function redraw() {
    g.clearRect(0, 0, W, H);
    for (const s of strokes) drawStroke(g, s, W, H, 0, ERASE);
    syncTools();
  }

  // Palette & Werkzeuge
  const pal = wrap.querySelector('.palette');
  function setInk() {
    dock.style.setProperty('--ink', color === ERASER ? 'transparent' : color);
    dock.classList.toggle('rubber', color === ERASER);
  }
  for (const c of COLORS) {
    const rubber = c === ERASER;
    const b = h(`<button class="c ${rubber ? 'eraser' : ''} ${c === color ? 'on' : ''}" style="--sw:${c}" aria-label="${rubber ? 'Radierer' : 'Farbe'}">${rubber ? ICON_ERASER : ''}</button>`);
    b.onclick = () => {
      color = c;
      pal.querySelectorAll('.c').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      setInk();
      buzz(8);
    };
    pal.append(b);
  }
  setInk();
  const sizeBtns = wrap.querySelectorAll('[data-size]');
  const markSize = () => sizeBtns.forEach((b) => b.classList.toggle('on', SIZES[b.dataset.size] === size));
  sizeBtns.forEach((b) => { b.onclick = () => { size = SIZES[b.dataset.size]; markSize(); buzz(8); }; });
  markSize();

  function syncTools() {
    const empty = !strokes.length;
    undoBtn.classList.toggle('off', empty);
    clearBtn.classList.toggle('off', empty);
    if (empty) disarm();
  }
  // Leeren braucht ein zweites Tippen – ein versehentlicher Wisch kostet sonst die ganze Zeichnung
  let armTimer = null;
  function disarm() {
    clearTimeout(armTimer);
    armTimer = null;
    clearBtn.classList.remove('arm');
    clearBtn.querySelector('span').textContent = 'Leeren';
  }

  // Während ein Finger noch malt, nicht rückgängig machen (sonst landen Punkte im falschen Strich)
  undoBtn.onclick = () => {
    if (active !== null || !strokes.length) return;
    lastLocal = Date.now();
    strokes.pop();
    redraw();
    buzz(10);
    api.game({ action: 'undo' });
  };
  clearBtn.onclick = () => {
    if (active !== null || !strokes.length) return;
    if (!armTimer) {
      clearBtn.classList.add('arm');
      clearBtn.querySelector('span').textContent = 'Sicher?';
      armTimer = setTimeout(disarm, 2500);
      buzz(10);
      return;
    }
    disarm();
    lastLocal = Date.now();
    strokes.length = 0;
    redraw();
    buzz([20, 30, 20]);
    api.game({ action: 'clear' });
  };

  // Zeichnen
  let active = null;
  let lastLocal = 0; // letzte eigene Änderung – kurz danach keinen (evtl. älteren) TV-Stand übernehmen
  let buffer = [];
  let flushTimer = null;
  const norm = (e) => {
    const r = canvas.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    return [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000];
  };
  const flush = () => {
    flushTimer = null;
    if (!buffer.length) return;
    api.game({ action: 'pts', p: buffer });
    buffer = [];
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (active !== null) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    active = e.pointerId;
    disarm();
    const p = norm(e);
    const s = { c: color, w: size, p: [...p] };
    strokes.push(s);
    drawStroke(g, s, W, H, 0, ERASE);
    syncTools();
    api.game({ action: 'stroke', c: color, w: size, p });
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== active) return;
    const s = strokes[strokes.length - 1];
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const from = s.p.length;
    for (const ev of events.length ? events : [e]) {
      const p = norm(ev);
      const lx = s.p[s.p.length - 2];
      const ly = s.p[s.p.length - 1];
      if (Math.abs(p[0] - lx) + Math.abs(p[1] - ly) < 0.002) continue;
      s.p.push(...p);
      buffer.push(...p);
    }
    if (s.p.length > from) drawStroke(g, s, W, H, from, ERASE);
    if (!flushTimer) flushTimer = setTimeout(flush, 40);
  });
  const end = (e) => {
    if (e.pointerId !== active) return;
    active = null;
    lastLocal = Date.now();
    clearTimeout(flushTimer);
    flush();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  const onTick = tickClock(wrap);
  let stop = countdown(d.remaining, d.total, onTick);

  const ro = new ResizeObserver(layout);
  ro.observe(box);
  layout();

  const sig = (list) => `${list.length}:${list.reduce((n, x) => n + (x.p?.length ?? 0), 0)}`;
  return {
    update(nd) {
      // Was die Ratenden sehen, ist maßgeblich: weicht der TV ab (z. B. Striche in einer Pause verworfen), übernehmen
      if (active === null && Date.now() - lastLocal > 400 && Array.isArray(nd.strokes) && sig(nd.strokes) !== sig(strokes)) {
        strokes.length = 0;
        for (const x of nd.strokes) strokes.push({ c: x.c, w: x.w, p: [...x.p] });
        redraw();
      }
      stop();
      stop = countdown(nd.remaining, nd.total, onTick);
    },
    /** Pause: laufenden Strich beenden – der TV nimmt jetzt nichts an. */
    paused(on) {
      if (!on || active === null) return;
      try { canvas.releasePointerCapture(active); } catch { /* egal */ }
      active = null;
      clearTimeout(flushTimer);
      flushTimer = null;
      buffer = [];
    },
    destroy() {
      stop();
      ro.disconnect();
      clearTimeout(flushTimer);
      clearTimeout(armTimer);
    },
  };
}

function guessView(el, d, api) {
  let data = d;
  let stop = () => {};
  const feedback = [];

  function render() {
    stop();
    el.innerHTML = '';
    if (data.solved) {
      el.append(h(`<div class="center draw-solved"><div class="draw-check">${ICON_CHECK}</div><h1>Richtig!</h1>
        ${wordTiles(data.word, { flip: true })}
        <p class="muted">Warte, bis die anderen es erraten oder die Zeit abläuft …</p>
        <p class="muted">Punkte: <b class="gold">${data.score}</b></p></div>`));
      return;
    }
    const wrap = h(`<div class="draw-guess">
      <div class="draw-top">
        <div class="draw-secret"><span class="k"><b>${esc(data.drawer)}</b> malt …</span><span class="w q">Was ist das?</span></div>
        ${clockHtml()}
      </div>
      <div class="timerbar"><div></div></div>
      <div class="card draw-hintcard"><div id="hint"></div><div class="draw-count" id="count"></div></div>
      <div class="row draw-input"><input type="text" id="g" maxlength="40" placeholder="Dein Tipp …" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="send"><button id="send">Raten</button></div>
      <div class="draw-fb" id="fb"></div>
    </div>`);
    el.append(wrap);
    const input = wrap.querySelector('#g');
    const send = () => {
      const v = input.value.trim();
      if (!v) return;
      api.game({ action: 'guess', text: v });
      input.value = '';
      input.focus();
    };
    wrap.querySelector('#send').onclick = send;
    input.onkeydown = (e) => { if (e.key === 'Enter') send(); };
    renderHint();
    renderFeedback();
    startTimer();
  }

  function startTimer() {
    stop();
    if (!el.querySelector('#t')) return;
    stop = countdown(data.remaining, data.total, tickClock(el));
  }

  function renderHint() {
    const hint = el.querySelector('#hint');
    if (!hint || hint.dataset.h === data.hint) return;
    hint.dataset.h = data.hint;
    hint.innerHTML = tilesHtml(data.hint ?? '');
    const n = hintTiles(data.hint ?? '').filter((t) => t.kind === 'letter' || t.kind === 'blank').length;
    el.querySelector('#count').textContent = `${n} Buchstaben`;
  }

  function renderFeedback() {
    const fb = el.querySelector('#fb');
    if (!fb) return;
    fb.innerHTML = feedback.slice(-5).reverse().map((f, i) => (f.result === 'close'
      ? `<div class="close${i === 0 && f.fresh ? ' fresh' : ''}">🔥 „${esc(f.text)}“ ist ganz knapp daneben!</div>`
      : `<div class="wrong${i === 0 && f.fresh ? ' fresh' : ''}"><span>✗</span>${esc(f.text)}</div>`)).join('');
    feedback.forEach((f) => { f.fresh = false; });
  }

  render();
  return {
    update(nd) {
      const solvedChanged = nd.solved !== data.solved;
      data = nd;
      if (solvedChanged) render();
      else { renderHint(); startTimer(); }
    },
    event(msg) {
      if (msg.event !== 'draw.result') return;
      if (msg.result === 'correct') {
        navigator.vibrate?.([60, 40, 120]);
        return;
      }
      if (msg.result === 'close') navigator.vibrate?.(40);
      feedback.push({ result: msg.result, text: msg.text, fresh: true });
      renderFeedback();
      const input = el.querySelector('.draw-input');
      if (input) {
        input.classList.remove('shake', 'warm');
        void input.offsetWidth;
        input.classList.add(msg.result === 'close' ? 'warm' : 'shake');
      }
    },
    destroy: () => stop(),
  };
}
