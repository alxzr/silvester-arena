// Minigolf – Handy-Ansichten (Zielpad: in Schlagrichtung ziehen). Bastel-Optik: Filz-Pad im Holzrahmen,
// Zustände als Papierkarten/Stempel. Stile: web/games/golf/phone.css (alles unter .golf-ph).
import { esc, h, countdown } from '../../phone/ui.js';
import { badge } from '../../shared/art.js';

const HELP = 'Irgendwo antippen und <b>in Schlagrichtung ziehen</b> – je weiter, desto fester. Loslassen = Schlag';
const TAU = Math.PI * 2;
const INK = '#1B1630';

/** Kopfzeile des Spiels: Bahn, Par, Schlag, Gesamt (mit Stand zu Par). */
function stats(d, aiming) {
  const stroke = aiming ? (d.strokes ?? 0) + 1 : d.strokes ?? 0;
  return `<div class="gp-stats">
    <div class="s"><b>${d.hole}/${d.holes}</b><span>Bahn</span></div>
    <div class="s"><b>${d.par ?? '–'}</b><span>Par</span></div>
    <div class="s now"><b>${stroke}</b><span>${aiming ? 'Schlag' : 'Schläge'}</span></div>
    <div class="s"><b>${d.total}${d.rel ? `<i>${esc(d.rel)}</i>` : ''}</b><span>Gesamt</span></div>
  </div>`;
}

function waitCard(x) {
  const st = x.state ?? 'other';
  if (st === 'done') return `<div class="gp-card paper ink tilt-l"><span class="stamp good slam">Eingelocht!</span><p>Warte auf die anderen …</p></div>`;
  if (st === 'picked') return `<div class="gp-card paper ink tilt-l"><span class="stamp neutral">Aufgehoben</span><p>Warte auf die anderen …</p></div>`;
  if (st === 'intro') return `<div class="gp-card paper ink tilt-r">${badge('golf')}<span class="kicker">Gleich geht's los</span><h2>${esc(x.text)}</h2><p>Schau auf den Fernseher.</p></div>`;
  if (st === 'card') return `<div class="gp-card paper ink tilt-r">${badge('golf')}<h2>Zwischenstand</h2><p>Die Zählkarte hängt am Fernseher.</p></div>`;
  if (st === 'rolling') return `<div class="gp-card paper ink tilt-l" style="--c:var(--me)"><span class="ball"></span><h2>Der Ball rollt …</h2><p>Schau auf den Fernseher.</p></div>`;
  const who = x.who ? `<em>${esc(x.who)}</em> ist dran` : esc(x.text);
  return `<div class="gp-card gp-other paper ink tilt-r"${x.color ? ` style="--c:${x.color}"` : ''}><span class="ball"></span><h2>${who}</h2><p>Schau auf den Fernseher.</p></div>`;
}

export const views = {
  'golf.wait'(el, d) {
    const render = (x) => {
      el.innerHTML = '';
      el.append(h(`<div class="golf-ph wait">${stats(x, false)}${waitCard(x)}</div>`));
    };
    render(d);
    return { update: render };
  },

  'golf.aim': aimView,
};

function aimView(el, d, api) {
  const root = h(`<div class="golf-ph aim">
    ${stats(d, true)}
    <div class="gp-turn"><span class="ball"></span><b>Du bist dran!</b><div class="time-capsule" style="--p:1"><b>60</b><i></i></div></div>
    <div class="pad"><canvas></canvas><div class="gp-power" hidden><span>Stärke</span><b>0 %</b></div><div class="help">${HELP}</div></div>
  </div>`);
  el.append(root);
  api.attention();
  let turn = d.turn;
  let stopTimer = () => {};
  const cap = root.querySelector('.time-capsule');
  let shown = null;
  const startTimer = (x) => {
    stopTimer();
    shown = null;
    stopTimer = countdown(x.remaining ?? 0, x.turnMs ?? 60000, (left, frac) => {
      const secs = Math.ceil(left / 1000);
      if (secs === shown) return;
      shown = secs;
      cap.firstElementChild.textContent = String(secs);
      cap.style.setProperty('--p', frac.toFixed(3));
      cap.classList.toggle('warn', secs <= 10 && secs > 5);
      cap.classList.toggle('hot', secs <= 5);
    });
  };
  startTimer(d);

  const pad = root.querySelector('.pad');
  const canvas = pad.querySelector('canvas');
  const g = canvas.getContext('2d');
  const help = pad.querySelector('.help');
  const pw = pad.querySelector('.gp-power');
  const myColor = getComputedStyle(document.documentElement).getPropertyValue('--me').trim() || '#FF7A3D';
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

  /** Ziehweg → Winkel (Schlagrichtung = Ziehrichtung, wie ein Schlägerschwung) und Kraft 0..1 */
  function shot() {
    if (!start || !cur) return null;
    const dx = cur[0] - start[0];
    const dy = cur[1] - start[1];
    const maxDrag = Math.min(pad.clientWidth, pad.clientHeight) * 0.45;
    const power = Math.min(1, Math.hypot(dx, dy) / maxDrag);
    return { angle: Math.atan2(dy, dx), power };
  }

  const powerColor = (p) => (p > 0.85 ? '#E8473F' : p > 0.5 ? '#FFB020' : '#3FBF7F');

  function paint() {
    const w = pad.clientWidth;
    const hgt = pad.clientHeight;
    g.clearRect(0, 0, w, hgt);
    const s = shot();
    pw.hidden = !s;
    if (!s) return;
    const [sx, sy] = start;
    const col = powerColor(s.power);
    pw.style.setProperty('--pc', col);
    pw.lastElementChild.textContent = `${Math.round(s.power * 100)} %`;

    // Kraftring um den Ball (füllt sich im Uhrzeigersinn), Tintenrand
    g.lineCap = 'round';
    g.lineWidth = 16;
    g.strokeStyle = INK;
    g.beginPath();
    g.arc(sx, sy, 58, 0, TAU);
    g.stroke();
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(255, 244, 220, 0.18)';
    g.stroke();
    if (s.power > 0.005) {
      g.strokeStyle = myColor;
      g.beginPath();
      g.arc(sx, sy, 58, -Math.PI / 2, -Math.PI / 2 + TAU * s.power);
      g.stroke();
    }

    // Schlagpfeil – zeigt in Schlagrichtung, bleibt innerhalb des Pads
    let len = 80 + s.power * Math.min(w, hgt) * 0.3;
    const room = (v, lo, hi) => (v > 0 ? hi : v < 0 ? lo : Infinity);
    const cx = Math.cos(s.angle);
    const cy = Math.sin(s.angle);
    const maxX = cx ? Math.abs((room(cx, 28, w - 28) - sx) / cx) : Infinity;
    const maxY = cy ? Math.abs((room(cy, 28, hgt - 28) - sy) / cy) : Infinity;
    len = Math.max(40, Math.min(len, maxX, maxY));
    g.fillStyle = '#FFF4DC';
    g.beginPath();
    for (let dd = 76; dd < len - 18; dd += 20) {
      const r = 3.5 + 2.5 * (dd / len);
      g.moveTo(sx + cx * dd + r, sy + cy * dd);
      g.arc(sx + cx * dd, sy + cy * dd, r, 0, TAU);
    }
    g.fill();
    const ex = sx + cx * len;
    const ey = sy + cy * len;
    g.beginPath();
    g.moveTo(ex + cx * 8, ey + cy * 8);
    g.lineTo(ex + Math.cos(s.angle + 2.5) * 22, ey + Math.sin(s.angle + 2.5) * 22);
    g.lineTo(ex + Math.cos(s.angle - 2.5) * 22, ey + Math.sin(s.angle - 2.5) * 22);
    g.closePath();
    g.lineJoin = 'round';
    g.lineWidth = 6;
    g.strokeStyle = INK;
    g.stroke();
    g.fillStyle = '#FFF4DC';
    g.fill();

    // Ball am Startpunkt: harter Schatten, Tintenrand, Ring in Spielerfarbe
    g.fillStyle = 'rgba(12, 10, 32, 0.5)';
    g.beginPath();
    g.arc(sx + 4, sy + 6, 26, 0, TAU);
    g.fill();
    for (const [r, c] of [[26, INK], [23, myColor], [18, INK], [16, '#FFFDF5']]) {
      g.fillStyle = c;
      g.beginPath();
      g.arc(sx, sy, r, 0, TAU);
      g.fill();
    }
    g.fillStyle = '#FFFFFF';
    g.beginPath();
    g.ellipse(sx - 5, sy - 6, 4.5, 3, -0.6, 0, TAU);
    g.fill();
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
      help.innerHTML = cancel ? 'Abgebrochen – nochmal zielen' : 'Zu wenig Kraft – nochmal weiter ziehen';
    }
  };
  pad.addEventListener('pointerup', (e) => release(e, false));
  pad.addEventListener('pointercancel', (e) => release(e, true));

  const ro = new ResizeObserver(size);
  ro.observe(pad);
  size();

  return {
    update(nd) {
      root.firstElementChild.outerHTML = stats(nd, true);
      startTimer(nd);
      // Neuer Zug (oder Schlag ging verloren): Pad wieder freigeben
      if (nd.turn !== turn || done) {
        turn = nd.turn;
        done = false;
        help.hidden = false;
        help.innerHTML = HELP;
      }
    },
    destroy: () => {
      ro.disconnect();
      stopTimer();
    },
  };
}
