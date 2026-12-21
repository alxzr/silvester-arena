// Korkenknall – Handy: Schleuder-Pad (zurückziehen = Richtung + Kraft, loslassen = Schuss),
// Punktestand, Nachlade-Anzeige und Vibration bei Treffern.
import { esc, h, countdown, vibrate } from '../../phone/ui.js';
import { icon } from '../../shared/icons.js';
import { badge } from '../../shared/art.js';
import { clampAngle } from './logic.js';

const TAU = Math.PI * 2;
const INK = '#1B1630';
const FONT = '"Bricolage Grotesque", system-ui, sans-serif';

const FLASH = {
  pyramid: (m) => [`Pyramide abgeräumt! +${m.points}`, [30, 30, 30, 30, 60], 'good'],
  boom: (m) => [m.lost ? `BUMM! −${m.lost} · Ladehemmung` : 'BUMM! Ladehemmung', [220], 'bad'],
};
const KIND_TEXT = { balloon: 'Ballon', goldBalloon: 'Goldballon', star: 'Stern', glass: 'Sektglas', clover: 'Kleeblatt – doppelte Punkte!', pig: 'Glücksschwein' };
const pts = (n) => (n === 1 ? 'Punkt' : 'Punkte');
/** Ladezeile: Bereit / Lädt – Zustand auch über Haken bzw. Warnzeichen, nicht nur über Farbe. */
const STATUS = {
  ready: `${icon('check')}Bereit`,
  load: 'Lädt …',
  queued: 'Lädt · Korken kommt …',
  jam: `${icon('cross')}Ladehemmung`,
};

export const views = {
  'kork.pad': padView,
  'kork.wait'(el, d) {
    const render = (x) => {
      el.innerHTML = '';
      el.append(h(`<div class="kork-wait paper ink tilt-l">${badge('kork')}
        <h2>${esc(x.text ?? '')}</h2>
        <p class="kw-score"><b>${x.score}</b> ${pts(x.score)}</p>
        <p class="kw-stats"><span><b>${x.shots}</b> Korken</span><span><b>${x.hits}</b> Treffer</span><span><b>${x.acc} %</b> Quote</span></p></div>`));
    };
    render(d);
    return { update: render };
  },
};

function padView(el, d, api) {
  const wrap = h(`<div class="kork-ph">
    <div class="kp-top">
      <span class="kp-score"><b>${d.score}</b> <i>${pts(d.score)}</i></span>
      ${d.best != null ? `<span class="kp-best">${icon('trophy')}<b>${d.best}</b></span>` : ''}
      <div class="time-capsule kp-time"><b>–</b><i></i></div>
    </div>
    <div class="kp-pad">
      <canvas></canvas>
      <div class="kp-help"></div>
    </div>
    <div class="kp-load"><div class="kp-load-bar"><div></div></div><span class="kp-status"></span></div>
  </div>`);
  el.append(wrap);
  const $ = (s) => wrap.querySelector(s);
  const pad = $('.kp-pad');
  const canvas = pad.querySelector('canvas');
  const g = canvas.getContext('2d');
  const help = $('.kp-help');
  const loadBar = $('.kp-load-bar > div');
  const status = $('.kp-status');
  const myColor = d.color || getComputedStyle(document.documentElement).getPropertyValue('--me').trim() || '#FF7A3D';
  let flashing = false;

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
    help.innerHTML = cur.ready ? 'Gleich geht’s los – <b>schon mal zielen!</b>' : 'Irgendwo antippen, <b>nach hinten ziehen</b> und loslassen – <b>Plopp!</b>';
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
    const col = s.power > 0.85 ? '#E8473F' : s.power > 0.5 ? '#FFB020' : '#3FBF7F';
    // Kraftring
    g.lineCap = 'round';
    g.lineWidth = 18;
    g.strokeStyle = INK;
    g.beginPath();
    g.arc(sx, sy, 44, 0, TAU);
    g.stroke();
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(255, 244, 220, 0.18)';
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
    const band = Math.max(3, 7 - s.power * 4);
    for (const [c, lw] of [[INK, band + 4], ['#E8473F', band]]) {
      g.strokeStyle = c;
      g.lineWidth = lw;
      g.beginPath();
      g.moveTo(sx + nx * o, sy + ny * o);
      g.lineTo(px, py);
      g.lineTo(sx - nx * o, sy - ny * o);
      g.stroke();
    }
    g.fillStyle = '#C98B4E';
    g.strokeStyle = INK;
    g.lineWidth = 3;
    g.beginPath();
    g.arc(px, py, 13, 0, TAU);
    g.fill();
    g.stroke();
    // Schusspfeil (Punkte), bleibt im Pad und unter der Stärke-Pille
    const cx = Math.cos(s.angle);
    const cy = Math.sin(s.angle);
    const room = (v, lo, hi) => (v > 0 ? hi : v < 0 ? lo : Infinity);
    const maxX = cx ? Math.abs((room(cx, 20, w - 20) - sx) / cx) : Infinity;
    const maxY = cy ? Math.abs((room(cy, 62, hh - 20) - sy) / cy) : Infinity;
    const len = Math.max(30, Math.min(60 + s.power * Math.min(w, hh) * 0.35, maxX, maxY));
    g.fillStyle = col;
    g.strokeStyle = INK;
    g.lineWidth = 2.5;
    for (let k = 58; k < len - 14; k += 18) {
      const f = k / len;
      g.beginPath();
      g.arc(sx + cx * k, sy + cy * k, 3.5 + 3 * f, 0, TAU);
      g.fill();
      g.stroke();
    }
    const ex = sx + cx * len;
    const ey = sy + cy * len;
    g.beginPath();
    g.moveTo(ex + cx * 6, ey + cy * 6);
    g.lineTo(ex + Math.cos(s.angle + 2.5) * 20, ey + Math.sin(s.angle + 2.5) * 20);
    g.lineTo(ex + Math.cos(s.angle - 2.5) * 20, ey + Math.sin(s.angle - 2.5) * 20);
    g.closePath();
    g.lineWidth = 3;
    g.lineJoin = 'round';
    g.fill();
    g.stroke();
    // Korken am Startpunkt
    cork(g, sx, sy, 1.35);
    strength(w, s, col, ex);
  }

  /**
   * Tinten-Pille oben: Pfeil in Flugrichtung, „Stärke“ und Prozent – oben, wo beim Zurückziehen kein Finger
   * liegt, und auf der Seite, zu der der Schusspfeil nicht zeigt. So bleiben Richtung und Stärke sichtbar,
   * auch wenn der Daumen Startpunkt und Pfeil verdeckt.
   */
  function strength(w, s, col, tipX) {
    const num = `${Math.round(s.power * 100)} %`;
    g.font = `800 15px ${FONT}`;
    const lw = g.measureText('Stärke').width;
    g.font = `800 22px ${FONT}`;
    const nw = g.measureText(num).width;
    const pw = 12 + 26 + 8 + lw + 8 + nw + 14;
    const x = tipX > w / 2 ? 10 : w - 10 - pw;
    const y = 10;
    g.fillStyle = INK;
    g.beginPath();
    g.roundRect ? g.roundRect(x, y, pw, 40, 20) : g.rect(x, y, pw, 40);
    g.fill();
    // Richtungspfeil im Kreis
    const cx = x + 12 + 13;
    const cy = y + 20;
    g.fillStyle = '#FFF4DC';
    g.beginPath();
    g.arc(cx, cy, 13, 0, TAU);
    g.fill();
    const ux = Math.cos(s.angle);
    const uy = Math.sin(s.angle);
    g.strokeStyle = INK;
    g.lineWidth = 3;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx - ux * 7, cy - uy * 7);
    g.lineTo(cx + ux * 5, cy + uy * 5);
    g.stroke();
    g.fillStyle = INK;
    g.beginPath();
    g.moveTo(cx + ux * 10, cy + uy * 10);
    g.lineTo(cx + Math.cos(s.angle + 2.4) * 7 + ux * 3, cy + Math.sin(s.angle + 2.4) * 7 + uy * 3);
    g.lineTo(cx + Math.cos(s.angle - 2.4) * 7 + ux * 3, cy + Math.sin(s.angle - 2.4) * 7 + uy * 3);
    g.closePath();
    g.fill();
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.font = `800 15px ${FONT}`;
    g.fillStyle = '#FFF4DC';
    g.fillText('Stärke', x + 12 + 26 + 8, y + 21);
    g.font = `800 22px ${FONT}`;
    g.fillStyle = col;
    g.fillText(num, x + 12 + 26 + 8 + lw + 8, y + 21);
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
        flash('Ladehemmung – warte kurz!', [60], 1500, 'bad');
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
    if (!flashing) {
      // „Bereit“ mit ruhendem Haken (kein Dauereffekt) – sonst ausgeschrieben, warum es noch nicht geht
      const t = left <= 0 ? 'ready' : jam ? 'jam' : queued ? 'queued' : 'load';
      if (status.dataset.state !== t) {
        status.dataset.state = t;
        status.innerHTML = STATUS[t];
      }
    }
    raf = requestAnimationFrame(tick);
  }
  tick();

  let stopTimer = () => {};
  const timer = (x) => {
    stopTimer();
    const cap = $('.kp-time');
    const secs = cap.firstElementChild;
    stopTimer = countdown(x.ready ? x.total : x.left, x.total, (left, frac) => {
      cap.style.setProperty('--p', frac.toFixed(3));
      cap.classList.toggle('warn', left < 10000 && left >= 5000);
      cap.classList.toggle('hot', left < 5000);
      secs.textContent = Math.ceil(left / 1000);
    });
  };
  timer(d);
  api.attention([40]);

  let flashTimer = 0;
  /** Kurzmeldung ersetzt für einen Moment den Ladetext (eine Statuszeile). */
  function flash(text, pattern, ms = 1500, tone = '') {
    if (pattern) vibrate(pattern);
    flashing = true;
    status.textContent = text;
    status.className = `kp-status flash ${tone}`.trim();
    status.parentNode.classList.add('flashing');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      flashing = false;
      status.className = 'kp-status';
      delete status.dataset.state; // Ladezeile neu schreiben
      status.parentNode.classList.remove('flashing');
    }, ms);
  }

  const setScore = (v) => {
    const b = $('.kp-score b');
    if (String(v) === b.textContent) return;
    b.textContent = v;
    $('.kp-score i').textContent = pts(v);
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
        const combo = msg.combo >= 3 ? ` · Kombo ×${msg.combo}` : '';
        flash(`${KIND_TEXT[msg.kind] ?? 'Treffer'} +${msg.points}${combo}`, null, 1300, 'good');
        return;
      }
      const f = FLASH[msg.what];
      if (f) {
        const [text, pattern, tone] = f(msg);
        flash(text, pattern, 1600, tone);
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
  g.beginPath();
  g.ellipse(0, -6, 13, 9, 0, Math.PI, 0);
  g.lineTo(13, -4);
  g.lineTo(8, -4);
  g.lineTo(8, 14);
  g.quadraticCurveTo(0, 17, -8, 14);
  g.lineTo(-8, -4);
  g.lineTo(-13, -4);
  g.closePath();
  g.fillStyle = '#D9A86A';
  g.fill();
  g.lineJoin = 'round';
  g.lineWidth = 2.5;
  g.strokeStyle = INK;
  g.stroke();
  g.fillStyle = '#B07B42';
  g.fillRect(-5, 0, 3, 10);
  g.fillRect(2, 2, 3, 8);
  g.restore();
}

/** Kleine Flasche unten im Pad (flach, mit Tintenrand), neigt sich in Schussrichtung. */
function bottle(g, x, y, angle, color, alpha) {
  const tilt = Math.max(-0.55, Math.min(0.55, (angle + Math.PI / 2) * 0.6));
  g.save();
  g.globalAlpha = alpha;
  g.translate(x, y);
  g.rotate(tilt);
  g.lineJoin = 'round';
  g.lineWidth = 3.5;
  g.strokeStyle = INK;
  g.fillStyle = '#1F6B4A';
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
  g.stroke();
  g.fillStyle = color;
  g.fillRect(-9, -118, 18, 30);
  g.strokeRect(-9, -118, 18, 30);
  g.fillStyle = '#FFF4DC';
  g.fillRect(-17, -54, 34, 30);
  g.strokeRect(-17, -54, 34, 30);
  g.fillStyle = color;
  g.fillRect(-15.5, -52.5, 31, 7);
  g.restore();
}
