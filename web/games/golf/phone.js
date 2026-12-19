// Neujahrs-Minigolf – Handy-Ansichten (Zielpad „Steinschleuder“).
import { esc, h, countdown } from '../../phone/ui.js';

function stats(d) {
  return `<div class="stats">
    <div class="s"><b>${d.hole}/${d.holes}</b><span>Bahn</span></div>
    <div class="s"><b>${d.par ?? '–'}</b><span>Par</span></div>
    <div class="s"><b>${d.strokes}</b><span>Schläge</span></div>
    <div class="s"><b>${d.total}</b><span>Gesamt</span></div>
  </div>`;
}

export const views = {
  'golf.wait'(el, d) {
    const render = (x) => {
      el.innerHTML = '';
      el.append(h(stats(x)));
      el.append(h(`<div class="center"><div class="big-emoji">⛳</div>
        <h2 ${x.color ? `style="color:${x.color}"` : ''}>${esc(x.text)}</h2>
        <p class="muted">Schau auf den Fernseher.</p></div>`));
    };
    render(d);
    return { update: render };
  },

  'golf.aim': aimView,
};

function aimView(el, d, api) {
  el.append(h(stats(d)));
  const pad = h(`<div class="pad"><canvas></canvas>
    <div class="help">Irgendwo antippen, <b>nach hinten ziehen</b><br>wie eine Steinschleuder – loslassen zum Schlagen</div></div>`);
  el.append(pad);
  const title = h(`<div><h2 style="text-align:center">Du bist dran! <span class="muted" id="secs"></span></h2><div class="timerbar" style="margin-top:8px"><div></div></div></div>`);
  el.insertBefore(title, pad);
  api.attention();
  let turn = d.turn;
  let stopTimer = () => {};
  const startTimer = (x) => {
    stopTimer();
    const bar = title.querySelector('.timerbar');
    const secs = title.querySelector('#secs');
    stopTimer = countdown(x.remaining ?? 0, x.turnMs ?? 60000, (left, frac) => {
      bar.firstElementChild.style.width = `${frac * 100}%`;
      bar.classList.toggle('low', frac < 0.25);
      secs.textContent = left < 20000 ? `${Math.ceil(left / 1000)} s` : '';
    });
  };
  startTimer(d);

  const canvas = pad.querySelector('canvas');
  const g = canvas.getContext('2d');
  const help = pad.querySelector('.help');
  const myColor = getComputedStyle(document.documentElement).getPropertyValue('--me').trim() || '#ffcc33';
  let start = null;
  let cur = null;
  let pointer = null;
  let lastSend = 0;
  let done = false;
  let lastStep = 0;

  function size() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = pad.clientWidth * dpr;
    canvas.height = pad.clientHeight * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint();
  }

  /** Ziehweg → Winkel (Schlagrichtung = entgegen der Ziehrichtung) und Kraft 0..1 */
  function shot() {
    if (!start || !cur) return null;
    const dx = cur[0] - start[0];
    const dy = cur[1] - start[1];
    const maxDrag = Math.min(pad.clientWidth, pad.clientHeight) * 0.45;
    const power = Math.min(1, Math.hypot(dx, dy) / maxDrag);
    return { angle: Math.atan2(-dy, -dx), power };
  }

  function paint() {
    const w = pad.clientWidth;
    const hgt = pad.clientHeight;
    g.clearRect(0, 0, w, hgt);
    const s = shot();
    if (!s) return;
    const [sx, sy] = start;
    const col = s.power > 0.85 ? '#ff6b6b' : s.power > 0.5 ? '#ffcc33' : '#7be35a';
    const TAU = Math.PI * 2;

    // Kraftring um den Ball (füllt sich im Uhrzeigersinn)
    g.lineCap = 'round';
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.beginPath();
    g.arc(sx, sy, 46, 0, TAU);
    g.stroke();
    g.strokeStyle = col;
    g.beginPath();
    g.arc(sx, sy, 46, -Math.PI / 2, -Math.PI / 2 + TAU * s.power);
    g.stroke();
    // Rasterstriche bei 25/50/75 %
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = 2;
    for (const q of [0.25, 0.5, 0.75]) {
      const a = -Math.PI / 2 + TAU * q;
      g.beginPath();
      g.moveTo(sx + Math.cos(a) * 39, sy + Math.sin(a) * 39);
      g.lineTo(sx + Math.cos(a) * 53, sy + Math.sin(a) * 53);
      g.stroke();
    }

    // Gummiband: zwei Stränge vom Ball zum Finger, dünner je stärker gespannt
    const [px, py] = cur;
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
    // Fingerpunkt (Lederschlaufe)
    g.fillStyle = '#7a4a2a';
    g.beginPath();
    g.arc(px, py, 12, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 2;
    g.stroke();

    // Schlagpfeil – zeigt in Schlagrichtung, bleibt innerhalb des Pads; Punkte statt Linie
    let len = 60 + s.power * Math.min(w, hgt) * 0.3;
    const room = (v, lo, hi) => (v > 0 ? hi : v < 0 ? lo : Infinity);
    const cx = Math.cos(s.angle);
    const cy = Math.sin(s.angle);
    const maxX = cx ? Math.abs((room(cx, 24, w - 24) - sx) / cx) : Infinity;
    const maxY = cy ? Math.abs((room(cy, 70, hgt - 24) - sy) / cy) : Infinity;
    len = Math.max(30, Math.min(len, maxX, maxY));
    g.fillStyle = col;
    for (let d = 62; d < len - 14; d += 18) {
      const f = d / len;
      g.globalAlpha = 0.4 + 0.6 * f;
      g.beginPath();
      g.arc(sx + cx * d, sy + cy * d, 3 + 3 * f, 0, TAU);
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

    // Ball am Startpunkt: Schatten, Farbverlauf, Glanzpunkt
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath();
    g.ellipse(sx + 4, sy + 6, 19, 14, 0.4, 0, TAU);
    g.fill();
    const body = g.createRadialGradient(sx - 7, sy - 8, 2, sx, sy, 20);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.35, myColor);
    body.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = myColor;
    g.beginPath();
    g.arc(sx, sy, 20, 0, TAU);
    g.fill();
    g.fillStyle = body;
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.ellipse(sx - 7, sy - 8, 5, 3.5, -0.6, 0, TAU);
    g.fill();

    // Kraftanzeige oben (Segmente)
    const segs = 20;
    const bw = (w - 32 - (segs - 1) * 3) / segs;
    for (let i = 0; i < segs; i++) {
      const on = (i + 1) / segs <= s.power + 1e-9;
      const f = i / (segs - 1);
      g.fillStyle = on ? (f > 0.85 ? '#ff6b6b' : f > 0.5 ? '#ffcc33' : '#7be35a') : 'rgba(255,255,255,0.13)';
      g.fillRect(16 + i * (bw + 3), 16, bw, 14);
    }
    g.font = 'bold 18px system-ui, sans-serif';
    g.fillStyle = '#fff';
    g.textAlign = 'left';
    g.fillText(`${Math.round(s.power * 100)} %`, 16, 52);
  }

  const local = (e) => {
    const r = pad.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  pad.addEventListener('pointerdown', (e) => {
    if (done || pointer !== null) return;
    e.preventDefault();
    pad.setPointerCapture(e.pointerId);
    pointer = e.pointerId;
    start = local(e);
    cur = start;
    lastStep = 0;
    help.hidden = true;
    paint();
  });
  pad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointer) return;
    cur = local(e);
    paint();
    const step = Math.floor((shot()?.power ?? 0) * 4);
    if (step !== lastStep) {
      if (step > lastStep) navigator.vibrate?.(step >= 4 ? 25 : 8);
      lastStep = step;
    }
    const now = performance.now();
    if (now - lastSend > 50) {
      lastSend = now;
      api.gameVolatile({ action: 'aim', ...shot() });
    }
  });
  const release = (e, cancel) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    const s = shot();
    start = cur = null;
    paint();
    if (!cancel && s && s.power >= 0.04) {
      done = true;
      navigator.vibrate?.(30);
      api.game({ action: 'shoot', ...s });
      help.hidden = false;
      help.innerHTML = '<b>Schlag!</b>';
    } else {
      api.gameVolatile({ action: 'aim', angle: 0, power: 0 });
      help.hidden = false;
      help.innerHTML = cancel ? 'Abgebrochen – nochmal zielen' : 'Zu wenig Kraft – nochmal weiter nach hinten ziehen';
    }
  };
  pad.addEventListener('pointerup', (e) => release(e, false));
  pad.addEventListener('pointercancel', (e) => release(e, true));

  const ro = new ResizeObserver(size);
  ro.observe(pad);
  size();

  return {
    update(nd) {
      el.firstElementChild.outerHTML = stats(nd);
      startTimer(nd);
      // Neuer Zug (oder Schlag ging verloren): Pad wieder freigeben
      if (nd.turn !== turn || done) {
        turn = nd.turn;
        done = false;
        help.hidden = false;
        help.innerHTML = 'Irgendwo antippen, <b>nach hinten ziehen</b><br>wie eine Steinschleuder – loslassen zum Schlagen';
      }
    },
    destroy: () => {
      ro.disconnect();
      stopTimer();
    },
  };
}
