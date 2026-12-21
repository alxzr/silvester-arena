// Malen & Raten – Handy-Ansichten.
import { ASPECT, PALETTE, SIZES, RUBBER, RUBBER_SCALE, MAX_OPS, MAX_STROKE_VALUES, MAX_TOTAL_VALUES, totalValues, StrokeReducer, hintTiles, paperGrain } from './shared.js';
import { Painter } from './board.js';
import { isFill } from './raster.js';
import { esc, h, countdown } from '../../phone/ui.js';
import { icon } from '../../shared/icons.js';

const buzz = (ms) => navigator.vibrate?.(ms);
/** Punkte bündeln: höchstens ~16 Nachrichten pro Sekunde (Relay: 100/s, Puffer 200). */
const FLUSH_MS = 60;
/** Zweiter Finger so kurz nach dem ersten → war wohl Handballen oder Zoom-Geste: Strich verwerfen. */
const PALM_MS = 250;
/** Berührungen mit großer Kontaktfläche (Handballen) ignorieren. */
const PALM_PX = 60;
/** Strichanfang kurz zurückhalten – so lässt sich ein Handballen-Strich noch verwerfen. */
const START_HOLD = 150;

const ICON_UNDO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
const ICON_TRASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>';
const ICON_ERASER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21h10"/><path d="m5.5 14.5 8-8a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L12 18H9l-3.5-3.5Z"/><path d="m9.5 10.5 5 5"/></svg>';
const ICON_PEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1.2-4.6L15.6 5a2 2 0 0 1 2.8 0l.6.6a2 2 0 0 1 0 2.8L8.6 18.8Z"/><path d="M13.5 7l3.5 3.5"/></svg>';
const ICON_FILL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 11.5 11.5 5l7 7-6.5 6.5a2 2 0 0 1-2.8 0L5 14.3a2 2 0 0 1 0-2.8Z"/><path d="M8 3.5 11.5 7"/><path class="drop" d="M20.5 15.5s1.8 2.2 1.8 3.4a1.8 1.8 0 0 1-3.6 0c0-1.2 1.8-3.4 1.8-3.4Z"/></svg>';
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
const lvlTag = (d) => (d.levelLabel ? `<span class="draw-lvl lv${d.level}">${esc(d.levelLabel)}</span>` : '');

export const views = {
  'draw.wait'(el, d) {
    el.append(h(`<div class="center draw-waiting"><div class="draw-card paper ink tilt-l"><div class="draw-pencil${d.away ? ' away' : ''}">${d.away ? icon('offline') : ICON_PEN}</div><h2>${esc(d.text)}</h2>
      <p class="draw-pts">Deine Punkte: <b>${d.score}</b></p></div></div>`));
  },

  'draw.choose'(el, d, api) {
    const wrap = h(`<div class="center draw-choose" style="justify-content:flex-start;gap:16px">
      <div class="draw-choose-head"><h1>Du malst!</h1><div class="time-capsule draw-clock"><b id="t"></b><i></i></div></div>
      <p class="muted">Such dir einen Begriff aus – schwerer gibt mehr Punkte.</p>
      <div id="opts" class="draw-opts"></div>
    </div>`);
    for (const [i, o] of d.options.entries()) {
      const w = o.word ?? o;
      const letters = [...w].filter((c) => /[\p{L}\p{N}]/u.test(c)).length;
      const lvl = o.label ? `${o.label} · ×${String(o.mult).replace('.', ',')}${o.own ? ' · eigener' : ''}` : '';
      const b = h(`<button class="choice lv${o.level ?? 2}" data-lvl="${esc(lvl)}" data-len="${letters} Buchstaben">${esc(w)}</button>`);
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
    const tick = capsuleTick(wrap);
    let stop = countdown(d.remaining, d.total ?? 15000, tick);
    const words = (x) => JSON.stringify(x.options.map((o) => o.word ?? o));
    return {
      // Sync-Welle (jemand verbindet sich neu): Knöpfe nicht unter dem Finger neu bauen, kein neuer Alarm
      update(nd) {
        if (words(nd) !== words(d)) return false;
        stop();
        stop = countdown(nd.remaining, nd.total ?? 15000, tick);
      },
      destroy: () => stop(),
    };
  },

  'draw.canvas': canvasView,
  'draw.guess': guessView,

  'draw.reveal'(el, d) {
    const hits = d.hits ?? [];
    let line = '';
    if (d.role === 'drawer' && d.word) {
      line = hits.length
        ? `Erraten von ${hits.map((x) => `<b>${esc(x.name)}</b> (${x.s} s)`).join(', ')}`
        : 'Niemand hat’s erkannt – abstrakte Kunst!';
    } else if (d.role === 'hit') {
      const me = hits.find((x) => x.me);
      line = me ? `Du hattest es nach <b>${me.s} s</b>!` : '';
    } else if (d.word) {
      line = hits.length ? `${hits.map((x) => `<b>${esc(x.name)}</b>`).join(', ')} hatte${hits.length > 1 ? 'n' : ''} es.` : `Das Bild von <b>${esc(d.drawer ?? '')}</b> blieb ein Rätsel.`;
    }
    el.append(h(`<div class="center draw-revealed"><div class="draw-card paper ink tilt-r"><p class="draw-kicker">${d.word ? 'Der Begriff war' : 'Zug übersprungen'}</p>
      ${d.word ? wordTiles(d.word, { flip: true }) : ''}
      ${line ? `<p class="draw-who">${line}</p>` : ''}
      <p class="draw-gain ${d.gained ? 'plus' : ''}">${d.gained ? `<b>+${d.gained}</b> Punkte für dich` : 'Diesmal keine Punkte'}</p>
      <p class="draw-pts">Gesamt: <b>${d.score}</b></p></div></div>`));
  },
};

/** Zeit-Kapsel in der Kopfzeile; liefert die Aktualisierung für countdown(). */
function clockHtml() {
  return '<div class="time-capsule draw-clock"><b id="t"></b><i></i></div>';
}
function capsuleTick(root) {
  const tEl = root.querySelector('#t');
  const clock = root.querySelector('.draw-clock');
  return (left, frac) => {
    const s = Math.ceil(left / 1000);
    const txt = String(s);
    if (tEl.textContent !== txt) tEl.textContent = txt;
    clock.style.setProperty('--p', Math.max(0, Math.min(1, frac)).toFixed(3));
    clock.classList.toggle('warn', s <= 10 && s > 5);
    clock.classList.toggle('hot', s <= 5 && s > 0);
  };
}
const tickClock = capsuleTick;

/** Kopie der Operationen (die Ansicht verändert ihre Liste). */
const copyOps = (ops) => (Array.isArray(ops) ? ops : []).map((o) => (isFill(o) ? { ...o } : { c: o.c, w: o.w, p: [...o.p] }));
/** Kurzform zum Vergleich mit dem TV-Stand. */
const sig = (ops) => `${ops.length}:${ops.reduce((n, x) => n + (x.p?.length ?? 1), 0)}`;

function canvasView(el, d, api) {
  let color = PALETTE[0].c;
  let size = SIZES[1];
  let tool = 'pen'; // pen | fill | rubber

  const wrap = h(`<div class="draw-pad">
    <div class="draw-top">
      <div class="draw-secret"><span class="k">Du malst ${lvlTag(d)}</span><span class="w">${esc(d.word)}</span></div>
      ${clockHtml()}
    </div>
    <div class="draw-ticker" id="ticker"><span class="idle">Hier siehst du die Tipps der anderen</span></div>
    <div id="boardbox" class="draw-boardbox">
      <div class="board draw-paper" style="--grain:url(${paperGrain()})"><canvas></canvas></div>
    </div>
    <div class="draw-dock">
      <div class="palette draw-pal">
        ${PALETTE.map((x) => `<button class="c" data-c="${x.c}" style="--sw:${x.c}" aria-label="${x.n}"></button>`).join('')}
      </div>
      <div class="draw-tools">
        <div class="draw-modes">
          <button class="md" data-tool="pen" aria-label="Stift">${ICON_PEN}</button>
          <button class="md" data-tool="fill" aria-label="Füllen">${ICON_FILL}</button>
          <button class="md" data-tool="rubber" aria-label="Radierer">${ICON_ERASER}</button>
        </div>
        <div class="draw-sizes">
          ${SIZES.map((s, i) => `<button class="sz" data-size="${i}" aria-label="Strich ${['fein', 'mittel', 'dick'][i]}"><span class="size" style="--stroke:${s}"></span></button>`).join('')}
        </div>
        <button class="tool" id="undo" aria-label="Rückgängig">${ICON_UNDO}</button>
        <button class="tool" id="clear" aria-label="Alles löschen">${ICON_TRASH}</button>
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
  const ticker = wrap.querySelector('#ticker');
  const vg = canvas.getContext('2d');
  // Unsichtbare Ebenen (Füllung, Tinte) – die sichtbare Fläche zeigt beide plus die Live-Spitze
  const painter = new Painter(document.createElement('canvas'), document.createElement('canvas'));
  painter.ops = copyOps(d.ops ?? d.strokes);
  const reducer = new StrokeReducer();
  let frame = 0;

  function layout() {
    const maxW = box.clientWidth;
    const maxH = box.clientHeight;
    const w = Math.max(100, Math.floor(Math.min(maxW, maxH * ASPECT)));
    dock.style.setProperty('--board-width', w + 'px');
    board.style.width = `${w}px`;
    board.style.height = `${Math.round(w / ASPECT)}px`;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round((w / ASPECT) * dpr);
    painter.resize(canvas.width, canvas.height);
    show();
    syncTools();
  }

  /** Sichtbare Fläche im nächsten Bild neu zusammensetzen. */
  function show() {
    if (!frame) frame = requestAnimationFrame(compose);
  }
  function compose() {
    frame = 0;
    const W = canvas.width;
    const H = canvas.height;
    vg.globalCompositeOperation = 'source-over';
    vg.clearRect(0, 0, W, H);
    vg.drawImage(painter.fc, 0, 0);
    vg.drawImage(painter.ic, 0, 0);
    // Live-Spitze: Stück vom letzten bestätigten Punkt bis zum Finger
    const s = active !== null ? cur : null;
    const tail = reducer.tail;
    if (s && tail && s.p.length >= 2) {
      vg.lineCap = 'round';
      vg.lineWidth = Math.max(1, s.w * W);
      vg.strokeStyle = s.c === RUBBER ? '#000' : s.c;
      if (s.c === RUBBER) vg.globalCompositeOperation = 'destination-out';
      vg.beginPath();
      vg.moveTo(s.p[s.p.length - 2] * W, s.p[s.p.length - 1] * H);
      vg.lineTo(tail[0] * W, tail[1] * H);
      vg.stroke();
      vg.globalCompositeOperation = 'source-over';
    }
  }

  // ---- Werkzeuge ----
  const pal = wrap.querySelector('.palette');
  const modeBtns = wrap.querySelectorAll('[data-tool]');
  const sizeBtns = wrap.querySelectorAll('[data-size]');
  function markTools() {
    pal.querySelectorAll('.c').forEach((x) => x.classList.toggle('on', tool !== 'rubber' && x.dataset.c === color));
    modeBtns.forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
    sizeBtns.forEach((b) => b.classList.toggle('on', SIZES[b.dataset.size] === size));
    dock.style.setProperty('--pen', tool === 'rubber' ? 'transparent' : color);
    dock.dataset.tool = tool;
    dock.style.setProperty('--scale', tool === 'rubber' ? RUBBER_SCALE : 1);
    for (const button of dock.querySelectorAll('.c, .md, .sz')) button.setAttribute('aria-pressed', String(button.classList.contains('on')));
    canvas.dataset.tool = tool;
  }
  pal.querySelectorAll('.c').forEach((b) => {
    b.onclick = () => {
      color = b.dataset.c;
      if (tool === 'rubber') tool = 'pen';
      markTools();
      buzz(8);
    };
  });
  modeBtns.forEach((b) => { b.onclick = () => { tool = b.dataset.tool; markTools(); buzz(8); }; });
  sizeBtns.forEach((b) => {
    b.onclick = () => {
      size = SIZES[b.dataset.size];
      if (tool === 'fill') tool = 'pen';
      markTools();
      buzz(8);
    };
  });
  markTools();

  function syncTools() {
    const empty = !painter.ops.length;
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
    clearBtn.setAttribute('aria-label', 'Alles löschen');
  }

  // Während ein Finger noch malt, nicht rückgängig machen (sonst landen Punkte im falschen Strich)
  undoBtn.onclick = () => {
    if (active !== null || !painter.ops.length) return;
    flush();
    painter.pop();
    show();
    syncTools();
    buzz(10);
    paint({ action: 'undo' });
  };
  clearBtn.onclick = () => {
    if (active !== null || !painter.ops.length) return;
    if (!armTimer) {
      clearBtn.classList.add('arm');
      clearBtn.setAttribute('aria-label', 'Wirklich alles löschen?');
      armTimer = setTimeout(disarm, 2500);
      buzz(10);
      return;
    }
    disarm();
    flush();
    painter.clear();
    show();
    syncTools();
    buzz([20, 30, 20]);
    paint({ action: 'clear' });
  };

  // ---- Zeichnen ----
  let active = null; // pointerId des malenden Fingers
  let cur = null; // aktueller Strich
  let curSent = false; // Strichanfang schon beim TV?
  let curStart = 0;
  // Malnachrichten werden nummeriert; der TV meldet in draw.canvas als `ack`, bis wohin sein Stand reicht.
  // Nur ein Stand, der alles Gesendete enthält, ersetzt die eigene Zeichnung (sonst gingen Striche
  // verloren, die noch unterwegs sind – z. B. im Nachsende-Puffer nach einem Funkloch).
  let seq = Number.isInteger(d.ack) ? d.ack : 0;
  let recheck = false; // TV-Stand verpasst (Finger auf der Fläche, Nachrichten unterwegs) → neu anfragen
  let asked = 0; // Nummer der offenen sync-Anfrage – bis zur Antwort keine weitere (sonst schaukelt es sich auf)
  let askedAt = 0;
  const paint = (msg) => api.game({ ...msg, n: ++seq });
  let buffer = [];
  let flushTimer = null;
  const norm = (e) => {
    const r = canvas.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    return [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000];
  };
  /** Gepufferte Punkte (bzw. den Strichanfang) an den TV. */
  function flush() {
    clearTimeout(flushTimer);
    flushTimer = null;
    if (!cur) return;
    const age = Date.now() - curStart;
    if (!curSent && active !== null && age < START_HOLD) {
      flushTimer = setTimeout(flush, START_HOLD - age);
      return;
    }
    if (!curSent) {
      curSent = true;
      buffer = [];
      paint({ action: 'stroke', c: cur.c, w: cur.w, p: [...cur.p] });
      return;
    }
    if (!buffer.length) return;
    paint({ action: 'pts', p: buffer });
    buffer = [];
  }
  const later = () => { if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS); };
  /** TV-Stand neu anfordern – die Antwort kommt nach allem bisher Gesendeten (ack deckt dann alles ab). */
  function requestSync() {
    recheck = false;
    flush();
    paint({ action: 'sync' });
    asked = seq;
    askedAt = Date.now();
  }
  /** Gleiche Obergrenzen wie der TV: Werte, die der TV verwerfen würde, gar nicht erst malen. */
  const room = () => Math.min(MAX_TOTAL_VALUES - totalValues(painter.ops), MAX_STROKE_VALUES - (cur?.p.length ?? 0));
  const fit = (add) => {
    const n = Math.max(0, room());
    return add.length > n ? add.slice(0, n - (n % 2)) : add;
  };

  /** Strich abbrechen, der noch nicht beim TV ist (Handballen, Zwei-Finger-Geste). */
  function cancelStroke() {
    if (!cur || curSent) return false;
    try { canvas.releasePointerCapture(active); } catch { /* egal */ }
    clearTimeout(flushTimer);
    flushTimer = null;
    painter.pop();
    cur = null;
    active = null;
    buffer = [];
    show();
    syncTools();
    return true;
  }

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (e.pointerType === 'touch' && (e.width > PALM_PX || e.height > PALM_PX)) return;
    if (active !== null) {
      // zweiter Finger: ganz frischen Strich verwerfen, sonst ignorieren
      if (Date.now() - curStart < PALM_MS) cancelStroke();
      return;
    }
    disarm();
    const [x, y] = norm(e);
    if (painter.ops.length >= MAX_OPS) {
      buzz(30);
      return;
    }
    if (tool === 'fill') {
      if (!painter.canFill(x, y)) {
        buzz(30);
        return;
      }
      flush();
      painter.push({ k: 'f', c: color, x, y });
      show();
      syncTools();
      buzz(12);
      paint({ action: 'fill', c: color, x, y });
      return;
    }
    if (totalValues(painter.ops) >= MAX_TOTAL_VALUES) {
      buzz(30);
      return;
    }
    // Letzter Strich ist sicher fertig gesendet (pointerup hat gespült)
    canvas.setPointerCapture(e.pointerId);
    active = e.pointerId;
    curStart = Date.now();
    curSent = false;
    buffer = [];
    const c = tool === 'rubber' ? RUBBER : color;
    const w = tool === 'rubber' ? Math.round(size * RUBBER_SCALE * 1000) / 1000 : size;
    cur = { c, w, p: reducer.start(x, y) };
    painter.push(cur);
    show();
    syncTools();
    later();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== active || !cur) return;
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const from = cur.p.length;
    for (const ev of events.length ? events : [e]) {
      const add = fit(reducer.add(...norm(ev)));
      if (!add.length) continue;
      cur.p.push(...add);
      if (curSent) buffer.push(...add);
    }
    if (cur.p.length > from) painter.extend(from);
    show();
    later();
  });
  const end = (e) => {
    if (e.pointerId !== active) return;
    const add = fit(reducer.end());
    if (cur && add.length) {
      const from = cur.p.length;
      cur.p.push(...add);
      if (curSent) buffer.push(...add);
      painter.extend(from);
    }
    active = null;
    flush();
    cur = null;
    show();
    if (recheck) requestSync();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---- Tipps der anderen (Ticker) ----
  function tip(msg) {
    ticker.querySelector('.idle')?.remove();
    const chip = document.createElement('span');
    chip.className = `tk ${msg.result === 'correct' ? 'ok' : ''}`;
    chip.innerHTML = msg.result === 'correct' ? `${icon('check')}<b>${esc(msg.name)}</b> hat es!` : `<b>${esc(msg.name)}:</b> <s>${esc(msg.text)}</s>`;
    ticker.prepend(chip);
    while (ticker.children.length > 6) ticker.lastElementChild.remove();
  }

  const onTick = tickClock(wrap);
  let stop = countdown(d.remaining, d.total, onTick);

  const ro = new ResizeObserver(layout);
  ro.observe(box);
  layout();

  return {
    update(nd) {
      // Was die Ratenden sehen, ist maßgeblich: weicht der TV ab (z. B. Striche in einer Pause verworfen), übernehmen –
      // aber nur, wenn sein Stand alles enthält, was wir gesendet haben, und gerade kein Finger malt
      const ops = nd.ops ?? nd.strokes;
      if (Array.isArray(ops)) {
        const ack = Number.isInteger(nd.ack) ? nd.ack : 0;
        if (active !== null || ack < seq) {
          recheck = true;
          // erst nachfragen, wenn die letzte Anfrage beantwortet ist (oder verworfen wurde, z. B. in der Pause)
          if (active === null && (ack >= asked || Date.now() - askedAt > 3000)) requestSync();
        } else {
          recheck = false;
          seq = ack;
          if (sig(ops) !== sig(painter.ops)) {
            painter.load(copyOps(ops));
            show();
            syncTools();
          }
        }
      }
      stop();
      stop = countdown(nd.remaining, nd.total, onTick);
    },
    event(msg) {
      if (msg.event === 'draw.tip') tip(msg);
      if (msg.event === 'draw.tip' && msg.result === 'correct') buzz([30, 40, 30]);
    },
    /** Pause: laufenden Strich beenden – der TV nimmt jetzt nichts an. */
    paused(on) {
      if (!on) asked = 0; // eine in der Pause verworfene sync-Anfrage darf sofort neu gestellt werden (Review E, N1)
      if (!on || active === null) return;
      try { canvas.releasePointerCapture(active); } catch { /* egal */ }
      active = null;
      cur = null;
      clearTimeout(flushTimer);
      flushTimer = null;
      buffer = [];
      reducer.end();
      show();
    },
    destroy() {
      stop();
      ro.disconnect();
      clearTimeout(flushTimer);
      clearTimeout(armTimer);
      cancelAnimationFrame(frame);
    },
  };
}

function guessView(el, d, api) {
  let data = d;
  let stop = () => {};
  const feedback = (d.tips ?? []).filter((t) => t.res !== 'correct').map((t) => ({ result: t.res, text: t.text, fresh: false }));

  function render() {
    stop();
    el.innerHTML = '';
    if (data.solved) {
      el.append(h(`<div class="center draw-solved"><div class="draw-check">${ICON_CHECK}</div><h1>Richtig!</h1>
        ${wordTiles(data.word, { flip: true })}
        <p class="muted">Psst – nicht verraten! Warte, bis die anderen es erraten oder die Zeit abläuft …</p>
        <p class="muted">Punkte: <b class="gold">${data.score}</b></p></div>`));
      return;
    }
    const wrap = h(`<div class="draw-guess">
      <div class="draw-top">
        <div class="draw-secret"><span class="k"><b>${esc(data.drawer)}</b> malt ${lvlTag(data)}</span><span class="w q">Was ist das?</span></div>
        ${clockHtml()}
      </div>
      <div class="card draw-hintcard paper ink"><div id="hint"></div><div class="draw-count" id="count"></div></div>
      <div class="row draw-input"><input type="text" id="g" maxlength="40" placeholder="Dein Tipp …" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="send"><button id="send">Raten</button></div>
      <div class="draw-fb" id="fb" aria-live="polite"></div>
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
    input.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) send(); };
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
    const before = hint.dataset.h;
    hint.dataset.h = data.hint;
    hint.innerHTML = tilesHtml(data.hint ?? '');
    const tiles = hintTiles(data.hint ?? '');
    const n = tiles.filter((t) => t.kind === 'letter' || t.kind === 'blank').length;
    const open = tiles.filter((t) => t.kind === 'letter').length;
    el.querySelector('#count').textContent = `${n} Buchstaben${open ? ` · ${open} verraten` : ''}`;
    if (before !== undefined && open) {
      hint.classList.remove('bump');
      void hint.offsetWidth;
      hint.classList.add('bump');
    }
  }

  function renderFeedback() {
    const fb = el.querySelector('#fb');
    if (!fb) return;
    fb.innerHTML = feedback.slice(-5).reverse().map((f, i) => (f.result === 'close'
      ? `<div class="close${i === 0 && f.fresh ? ' fresh' : ''}">${icon('bolt')} „${esc(f.text)}“ – ganz nah dran!</div>`
      : `<div class="wrong${i === 0 && f.fresh ? ' fresh' : ''}">${icon('cross')}<s>${esc(f.text)}</s></div>`)).join('');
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
