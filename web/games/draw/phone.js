// Malen & Raten – Handy-Ansichten.
import { ASPECT, COLORS, SIZES, drawStroke } from './shared.js';
import { esc, h, countdown } from '../../phone/ui.js';

export const views = {
  'draw.wait'(el, d) {
    el.append(h(`<div class="center"><div class="big-emoji pulse">✏️</div><h2>${esc(d.text)}</h2>
      <p class="muted">Deine Punkte: <b class="gold">${d.score}</b></p></div>`));
  },

  'draw.choose'(el, d, api) {
    const wrap = h(`<div class="center" style="justify-content:flex-start;gap:16px">
      <h1>Du malst!</h1><p class="muted">Such dir einen Begriff aus – niemand sonst sieht ihn.</p>
      <div class="timerbar" style="width:100%"><div></div></div>
      <div id="opts" style="display:flex;flex-direction:column;gap:12px;width:100%"></div>
    </div>`);
    for (const [i, w] of d.options.entries()) {
      const b = h(`<button class="choice">${esc(w)}</button>`);
      b.onclick = () => {
        wrap.querySelectorAll('button').forEach((x) => { x.disabled = true; });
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
    el.append(h(`<div class="center"><p class="muted">Der Begriff war</p>
      <h1 class="gold" style="font-size:36px">${esc(d.word ?? '—')}</h1>
      <p style="font-size:22px">${d.gained ? `<b class="gold">+${d.gained}</b> Punkte für dich` : 'Diesmal keine Punkte'}</p>
      <p class="muted">Gesamt: ${d.score}</p></div>`));
  },
};

function canvasView(el, d, api) {
  let color = COLORS[0];
  let size = SIZES[1];
  const strokes = (d.strokes || []).map((s) => ({ ...s, p: [...s.p] }));

  const wrap = h(`<div style="display:flex;flex-direction:column;gap:12px;flex:1;min-height:0">
    <div class="draw-word"><span class="w">${esc(d.word)}</span><span class="t" id="t"></span></div>
    <div class="timerbar"><div></div></div>
    <div id="boardbox" style="flex:1;min-height:0;display:flex;align-items:center;justify-content:center">
      <div class="board"><canvas></canvas></div>
    </div>
    <div class="palette"></div>
    <div class="tools">
      ${SIZES.map((s, i) => `<button class="secondary" data-size="${i}"><span class="size" style="width:${6 + i * 7}px;height:${6 + i * 7}px"></span></button>`).join('')}
      <button class="secondary" id="undo">↶</button>
      <button class="secondary" id="clear">🗑</button>
    </div>
  </div>`);
  el.append(wrap);

  const box = wrap.querySelector('#boardbox');
  const board = wrap.querySelector('.board');
  const canvas = wrap.querySelector('canvas');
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
    g.fillStyle = '#fffdf7';
    g.fillRect(0, 0, W, H);
    for (const s of strokes) drawStroke(g, s, W, H);
  }

  // Palette & Werkzeuge
  const pal = wrap.querySelector('.palette');
  for (const c of COLORS) {
    const b = h(`<button class="c ${c === color ? 'on' : ''}" style="background:${c}" aria-label="Farbe"></button>`);
    b.onclick = () => {
      color = c;
      pal.querySelectorAll('.c').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    };
    pal.append(b);
  }
  const sizeBtns = wrap.querySelectorAll('[data-size]');
  const markSize = () => sizeBtns.forEach((b) => { b.style.borderColor = SIZES[b.dataset.size] === size ? 'var(--gold)' : ''; });
  sizeBtns.forEach((b) => { b.onclick = () => { size = SIZES[b.dataset.size]; markSize(); }; });
  markSize();
  // Während ein Finger noch malt, nicht rückgängig machen (sonst landen Punkte im falschen Strich)
  wrap.querySelector('#undo').onclick = () => {
    if (active !== null || !strokes.length) return;
    lastLocal = Date.now();
    strokes.pop();
    redraw();
    api.game({ action: 'undo' });
  };
  wrap.querySelector('#clear').onclick = () => {
    if (active !== null || !strokes.length) return;
    lastLocal = Date.now();
    strokes.length = 0;
    redraw();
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
    const p = norm(e);
    const s = { c: color, w: size, p: [...p] };
    strokes.push(s);
    drawStroke(g, s, W, H);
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
    if (s.p.length > from) drawStroke(g, s, W, H, from);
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

  const tEl = wrap.querySelector('#t');
  const bar = wrap.querySelector('.timerbar');
  let stop = countdown(d.remaining, d.total, (left, frac) => {
    tEl.textContent = `${Math.ceil(left / 1000)} s`;
    bar.firstElementChild.style.width = `${frac * 100}%`;
    bar.classList.toggle('low', frac < 0.2);
  });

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
      stop = countdown(nd.remaining, nd.total, (left, frac) => {
        tEl.textContent = `${Math.ceil(left / 1000)} s`;
        bar.firstElementChild.style.width = `${frac * 100}%`;
        bar.classList.toggle('low', frac < 0.2);
      });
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
      el.append(h(`<div class="center"><div class="big-emoji">✅</div><h1>Richtig!</h1>
        <p style="font-size:24px" class="gold"><b>${esc(data.word)}</b></p>
        <p class="muted">Warte, bis die anderen es erraten oder die Zeit abläuft …</p>
        <p class="muted">Punkte: <b class="gold">${data.score}</b></p></div>`));
      return;
    }
    const wrap = h(`<div style="display:flex;flex-direction:column;gap:14px">
      <div class="draw-word"><span><b>${esc(data.drawer)}</b> malt …</span><span class="t" id="t"></span></div>
      <div class="timerbar"><div></div></div>
      <div class="card"><div class="hint-pattern" id="hint"></div></div>
      <div class="row"><input type="text" id="g" maxlength="40" placeholder="Was ist das?" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="send"><button id="send">Raten</button></div>
      <div class="feedback" id="fb"></div>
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
    const tEl = el.querySelector('#t');
    const bar = el.querySelector('.timerbar');
    if (!tEl || !bar) return;
    stop = countdown(data.remaining, data.total, (left, frac) => {
      tEl.textContent = `${Math.ceil(left / 1000)} s`;
      bar.firstElementChild.style.width = `${frac * 100}%`;
      bar.classList.toggle('low', frac < 0.2);
    });
  }

  function renderHint() {
    const hint = el.querySelector('#hint');
    if (hint) hint.textContent = data.hint;
  }

  function renderFeedback() {
    const fb = el.querySelector('#fb');
    if (!fb) return;
    fb.innerHTML = feedback.slice(-5).reverse().map((f) => `<div class="${f.result}">${f.result === 'close' ? `„${esc(f.text)}“ ist ganz knapp daneben!` : `✗ ${esc(f.text)}`}</div>`).join('');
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
      feedback.push({ result: msg.result, text: msg.text });
      renderFeedback();
    },
    destroy: () => stop(),
  };
}
