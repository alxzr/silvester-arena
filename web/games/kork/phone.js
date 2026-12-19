// Korkenknall – Handy: Schleuder-Pad (zurückziehen = Richtung + Kraft, loslassen = Schuss),
// Punktestand, Nachlade-Anzeige und Vibration bei Treffern.
import { esc, h, countdown, vibrate } from '../../phone/ui.js';
import { clampAngle } from './logic.js';

const TAU = Math.PI * 2;

const FLASH = {
  pyramid: (m) => [`Pyramide abgeräumt! +${m.points} 🥂`, [30, 30, 30, 30, 60]],
  boom: (m) => [m.lost ? `BUMM! −${m.lost} · Ladehemmung 💥` : 'BUMM! Ladehemmung 💥', [220]],
};
const KIND_TEXT = { balloon: 'Ballon', goldBalloon: 'Goldballon', star: 'Stern ⭐', glass: 'Sektglas 🥂', clover: 'Kleeblatt 🍀 – doppelte Punkte!', pig: 'Glücksschwein 🐷' };

export const views = {
  'kork.pad': padView,
  'kork.wait'(el, d) {
    const render = (x) => {
      el.innerHTML = '';
      el.append(h(`<div class="center kork-wait"><div class="big-emoji">🍾</div>
        <h2>${esc(x.text ?? '')}</h2>
        <p class="kw-score"><b>${x.score}</b> ${x.score === 1 ? 'Punkt' : 'Punkte'}</p>
        <p class="muted">${x.shots} Korken · ${x.hits} Treffer · ${x.acc} % Trefferquote</p></div>`));
    };
    render(d);
    return { update: render };
  },
};

function padView(el, d, api) {
  const wrap = h(`<div class="kork-ph">
    <div class="kp-top">
      <span class="kp-score"><b>${d.score}</b> Punkte</span>
      ${d.best != null ? `<span class="kp-best">🏆 ${d.best}</span>` : ''}
      <span class="kp-time"></span>
    </div>
    <div class="timerbar"><div></div></div>
    <div class="kp-pad">
      <canvas></canvas>
      <div class="kp-help"></div>
    </div>
    <div class="kp-load"><div class="kp-load-bar"><div></div></div><span class="kp-load-text"></span></div>
    <div class="kp-status"></div>
  </div>`);
  el.append(wrap);
  const $ = (s) => wrap.querySelector(s);
  const pad = $('.kp-pad');
  const canvas = pad.querySelector('canvas');
  const g = canvas.getContext('2d');
  const help = $('.kp-help');
  const loadBar = $('.kp-load-bar > div');
  const loadText = $('.kp-load-text');
  const status = $('.kp-status');
  const myColor = d.color || getComputedStyle(document.documentElement).getPropertyValue('--me').trim() || '#ffcc33';

  let cur = d;
  let start = null;
  let pos = null;
  let pointer = null;
  let lastSend = 0;
  let lastStep = 0;
  let readyAt = performance.now() + (d.cooldown ?? 0);
  let cdTotal = d.jam ? d.jamMs : d.reloadMs;
  let jam = !!d.jam;
  let queued = null;
  let queueTimer = 0;
  let raf = 0;

  const setHelp = () => {
    help.hidden = !!start;
    help.innerHTML = cur.ready ? 'Gleich geht’s los …<br><small>schon mal zielen!</small>' : 'Irgendwo antippen, <b>nach hinten ziehen</b><br>und loslassen – <b>Plopp!</b>';
  };
  setHelp();

  function size() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = pad.clientWidth * dpr;
    canvas.height = pad.clientHeight * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint();
  }

  /** Ziehweg → Schussrichtung (entgegen der Ziehrichtung, nach oben begrenzt) und Kraft 0..1 */
  function shot() {
    if (!start || !pos) return null;
    const dx = pos[0] - start[0];
    const dy = pos[1] - start[1];
    const maxDrag = Math.min(pad.clientWidth, pad.clientHeight) * 0.42;
    const power = Math.min(1, Math.hypot(dx, dy) / maxDrag);
    return { angle: clampAngle(Math.atan2(-dy, -dx)), power };
  }

  function paint() {
    const w = pad.clientWidth;
    const hh = pad.clientHeight;
    g.clearRect(0, 0, w, hh);
    // Flaschen-Silhouette als Hinweis (unten Mitte), zeigt in Schussrichtung
    const s = shot();
    const ang = s ? s.angle : -Math.PI / 2;
    bottle(g, w / 2, hh - 10, ang, myColor, s ? 1 : 0.6);
    if (!s) return;
    const [sx, sy] = start;
    const col = s.power > 0.85 ? '#ff6b6b' : s.power > 0.5 ? '#ffcc33' : '#7be35a';
    // Kraftring
    g.lineCap = 'round';
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(0,0,0,0.3)';
    g.beginPath();
    g.arc(sx, sy, 44, 0, TAU);
    g.stroke();
    g.strokeStyle = col;
    g.beginPath();
    g.arc(sx, sy, 44, -Math.PI / 2, -Math.PI / 2 + TAU * s.power);
    g.stroke();
    // Gummiband
    const [px, py] = pos;
    const nx = -(py - sy);
    const ny = px - sx;
    const nl = Math.hypot(nx, ny) || 1;
    const o = 10 / nl;
    g.strokeStyle = 'rgba(190, 120, 70, 0.9)';
    g.lineWidth = Math.max(2, 6 - s.power * 4);
    g.beginPath();
    g.moveTo(sx + nx * o, sy + ny * o);
    g.lineTo(px, py);
    g.lineTo(sx - nx * o, sy - ny * o);
    g.stroke();
    g.fillStyle = '#7a4a2a';
    g.beginPath();
    g.arc(px, py, 12, 0, TAU);
    g.fill();
    // Schusspfeil (Punkte), bleibt im Pad
    const cx = Math.cos(s.angle);
    const cy = Math.sin(s.angle);
    const room = (v, lo, hi) => (v > 0 ? hi : v < 0 ? lo : Infinity);
    const maxX = cx ? Math.abs((room(cx, 20, w - 20) - sx) / cx) : Infinity;
    const maxY = cy ? Math.abs((room(cy, 20, hh - 20) - sy) / cy) : Infinity;
    const len = Math.max(30, Math.min(60 + s.power * Math.min(w, hh) * 0.35, maxX, maxY));
    g.fillStyle = col;
    for (let k = 58; k < len - 14; k += 18) {
      const f = k / len;
      g.globalAlpha = 0.4 + 0.6 * f;
      g.beginPath();
      g.arc(sx + cx * k, sy + cy * k, 3 + 3 * f, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
    const ex = sx + cx * len;
    const ey = sy + cy * len;
    g.beginPath();
    g.moveTo(ex + cx * 6, ey + cy * 6);
    g.lineTo(ex + Math.cos(s.angle + 2.5) * 20, ey + Math.sin(s.angle + 2.5) * 20);
    g.lineTo(ex + Math.cos(s.angle - 2.5) * 20, ey + Math.sin(s.angle - 2.5) * 20);
    g.closePath();
    g.fill();
    // Korken am Startpunkt
    cork(g, sx, sy, 1.25);
    // Kraftanzeige oben
    g.font = 'bold 18px system-ui, sans-serif';
    g.fillStyle = '#fff';
    g.textAlign = 'left';
    g.fillText(`${Math.round(s.power * 100)} %`, 14, 28);
  }

  const local = (e) => {
    const r = pad.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  pad.addEventListener('pointerdown', (e) => {
    if (pointer !== null) return;
    e.preventDefault();
    try { pad.setPointerCapture(e.pointerId); } catch { /* egal */ }
    pointer = e.pointerId;
    start = local(e);
    pos = start;
    lastStep = 0;
    setHelp();
    paint();
  });
  pad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointer) return;
    pos = local(e);
    paint();
    const s = shot();
    const step = Math.floor((s?.power ?? 0) * 4);
    if (step !== lastStep) {
      if (step > lastStep) vibrate(step >= 4 ? 20 : 6);
      lastStep = step;
    }
    const now = performance.now();
    if (now - lastSend > 50 && !cur.ready) {
      lastSend = now;
      api.gameVolatile({ action: 'aim', ...s });
    }
  });
  const release = (e, cancel) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    const s = shot();
    start = pos = null;
    setHelp();
    paint();
    if (cancel || !s || s.power < 0.06 || cur.ready) {
      api.gameVolatile({ action: 'aim', angle: 0, power: 0 });
      if (!cancel && !cur.ready && s) flash('Weiter nach hinten ziehen!', null, 900);
      return;
    }
    fire(s);
  };
  pad.addEventListener('pointerup', (e) => release(e, false));
  pad.addEventListener('pointercancel', (e) => release(e, true));
  pad.addEventListener('contextmenu', (e) => e.preventDefault());

  /** Schießen – während des Nachladens wird der Schuss kurz vorgemerkt und automatisch abgefeuert. */
  function fire(s) {
    const wait = readyAt - performance.now();
    if (wait > 40) {
      if (jam) {
        flash('Ladehemmung – warte kurz! 💥', [60]);
        api.gameVolatile({ action: 'aim', angle: 0, power: 0 });
        return;
      }
      queued = s;
      clearTimeout(queueTimer);
      queueTimer = setTimeout(() => {
        const q = queued;
        queued = null;
        if (q) send(q);
      }, wait);
      return;
    }
    send(s);
  }

  function send(s) {
    vibrate(25);
    api.game({ action: 'shoot', angle: s.angle, power: s.power });
    readyAt = performance.now() + cur.reloadMs;
    cdTotal = cur.reloadMs;
    jam = false;
  }

  // Nachlade-Anzeige
  function tick() {
    const left = Math.max(0, readyAt - performance.now());
    const frac = cdTotal ? 1 - left / cdTotal : 1;
    loadBar.style.transform = `scaleX(${Math.max(0, Math.min(1, frac))})`;
    wrap.classList.toggle('loaded', left <= 0);
    wrap.classList.toggle('jammed', jam && left > 0);
    loadText.textContent = left <= 0 ? '🍾 Geladen!' : jam ? '💥 Ladehemmung …' : queued ? 'Korken kommt …' : 'Nachladen …';
    raf = requestAnimationFrame(tick);
  }
  tick();

  let stopTimer = () => {};
  const timer = (x) => {
    stopTimer();
    const bar = $('.timerbar');
    const secs = $('.kp-time');
    stopTimer = countdown(x.ready ? x.total : x.left, x.total, (left, frac) => {
      bar.firstElementChild.style.width = `${frac * 100}%`;
      bar.classList.toggle('low', left < 10000);
      secs.textContent = `${Math.ceil(left / 1000)} s`;
    });
  };
  timer(d);
  api.attention([40]);

  let flashTimer = 0;
  function flash(text, pattern, ms = 1300) {
    if (pattern) vibrate(pattern);
    status.textContent = text;
    status.classList.add('flash');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      status.textContent = '';
      status.classList.remove('flash');
    }, ms);
  }

  const setScore = (v) => {
    const b = $('.kp-score b');
    if (String(v) === b.textContent) return;
    b.textContent = v;
    b.classList.remove('bump');
    void b.offsetWidth;
    b.classList.add('bump');
  };

  const ro = new ResizeObserver(size);
  ro.observe(pad);
  size();

  return {
    update(x) {
      cur = x;
      setScore(x.score);
      timer(x);
      setHelp();
      // Stand vom TV übernehmen (nach Pause/Wiederverbinden)
      readyAt = performance.now() + (x.cooldown ?? 0);
      jam = !!x.jam;
      cdTotal = jam ? x.jamMs : x.reloadMs;
    },
    event(msg) {
      if (msg.event !== 'kork') return;
      if (Number.isFinite(msg.score)) setScore(msg.score);
      if (Number.isFinite(msg.cooldown) && (msg.what === 'shot' || msg.what === 'denied' || msg.what === 'boom')) {
        readyAt = performance.now() + msg.cooldown;
        jam = !!msg.jam;
        cdTotal = jam ? cur.jamMs : cur.reloadMs;
      }
      if (msg.what === 'hit') {
        const big = msg.points >= 3 || msg.combo >= 3;
        vibrate(big ? [20, 30, 40] : 15);
        const combo = msg.combo >= 3 ? ` · Kombo ×${msg.combo} 🔥` : '';
        flash(`${KIND_TEXT[msg.kind] ?? 'Treffer'} +${msg.points}${combo}`, null, 1100);
        return;
      }
      const f = FLASH[msg.what];
      if (f) {
        const [text, pattern] = f(msg);
        flash(text, pattern, 1600);
      }
    },
    paused(on) {
      if (on) {
        clearTimeout(queueTimer);
        queued = null;
        pointer = null;
        start = pos = null;
        paint();
      }
    },
    destroy() {
      stopTimer();
      ro.disconnect();
      cancelAnimationFrame(raf);
      clearTimeout(queueTimer);
      clearTimeout(flashTimer);
    },
  };
}

function cork(g, x, y, s = 1) {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  const c = g.createLinearGradient(-12, 0, 12, 0);
  c.addColorStop(0, '#9a6a3a');
  c.addColorStop(0.4, '#e2b27a');
  c.addColorStop(1, '#8a5a2c');
  g.fillStyle = c;
  g.beginPath();
  g.ellipse(0, -6, 13, 9, 0, Math.PI, 0);
  g.lineTo(13, -4);
  g.lineTo(8, -4);
  g.lineTo(8, 14);
  g.quadraticCurveTo(0, 17, -8, 14);
  g.lineTo(-8, -4);
  g.lineTo(-13, -4);
  g.closePath();
  g.fill();
  g.restore();
}

/** Kleine Flasche unten im Pad, neigt sich in Schussrichtung. */
function bottle(g, x, y, angle, color, alpha) {
  const tilt = Math.max(-0.55, Math.min(0.55, (angle + Math.PI / 2) * 0.6));
  g.save();
  g.globalAlpha = alpha;
  g.translate(x, y);
  g.rotate(tilt);
  g.fillStyle = '#1d5a3a';
  g.beginPath();
  g.moveTo(-20, 0);
  g.lineTo(20, 0);
  g.lineTo(20, -60);
  g.bezierCurveTo(20, -82, 8, -80, 8, -96);
  g.lineTo(8, -114);
  g.lineTo(-8, -114);
  g.lineTo(-8, -96);
  g.bezierCurveTo(-8, -80, -20, -82, -20, -60);
  g.closePath();
  g.fill();
  g.fillStyle = color;
  g.fillRect(-9, -116, 18, 28);
  g.fillStyle = '#f7ecd2';
  g.fillRect(-17, -54, 34, 30);
  g.fillStyle = color;
  g.fillRect(-17, -54, 34, 7);
  g.restore();
}
