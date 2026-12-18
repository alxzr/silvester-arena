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
    // Gummiband
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 3;
    g.setLineDash([6, 8]);
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(cur[0], cur[1]);
    g.stroke();
    g.setLineDash([]);
    // Ball am Startpunkt
    g.fillStyle = myColor;
    g.beginPath();
    g.arc(sx, sy, 16, 0, Math.PI * 2);
    g.fill();
    // Schlagpfeil
    // Pfeil zeigt in Schlagrichtung, bleibt aber innerhalb des Pads
    let len = 24 + s.power * Math.min(w, hgt) * 0.3;
    const room = (v, lo, hi) => (v > 0 ? hi : v < 0 ? lo : Infinity);
    const cx = Math.cos(s.angle);
    const cy = Math.sin(s.angle);
    const maxX = cx ? Math.abs((room(cx, 24, w - 24) - sx) / cx) : Infinity;
    const maxY = cy ? Math.abs((room(cy, 60, hgt - 24) - sy) / cy) : Infinity;
    len = Math.max(10, Math.min(len, maxX, maxY));
    const ex = sx + cx * len;
    const ey = sy + cy * len;
    const col = s.power > 0.85 ? '#ff6b6b' : s.power > 0.5 ? '#ffcc33' : '#7be35a';
    g.strokeStyle = col;
    g.lineWidth = 8;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(ex, ey);
    g.stroke();
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(ex + Math.cos(s.angle) * 18, ey + Math.sin(s.angle) * 18);
    g.lineTo(ex + Math.cos(s.angle + 2.4) * 18, ey + Math.sin(s.angle + 2.4) * 18);
    g.lineTo(ex + Math.cos(s.angle - 2.4) * 18, ey + Math.sin(s.angle - 2.4) * 18);
    g.fill();
    // Kraftanzeige
    g.fillStyle = 'rgba(255,255,255,0.15)';
    g.fillRect(16, 16, w - 32, 14);
    g.fillStyle = col;
    g.fillRect(16, 16, (w - 32) * s.power, 14);
    g.font = 'bold 16px system-ui, sans-serif';
    g.fillStyle = '#fff';
    g.fillText(`${Math.round(s.power * 100)} %`, 16, 50);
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
    help.hidden = true;
    paint();
  });
  pad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointer) return;
    cur = local(e);
    paint();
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
