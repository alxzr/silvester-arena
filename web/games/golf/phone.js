// Minigolf – Handy-Ansichten (Zielpad: in Schlagrichtung ziehen). Rasen, Ball und Pfeil sehen aus wie auf der Bahn am
// Fernseher, sind aber gemalt (2D). Zustände als Papierkarten/Stempel. Stile: web/games/golf/phone.css (alles unter .golf-ph).
import { esc, h, countdown, vibrate, attention } from '../../phone/ui.js';
import { badge } from '../../shared/art.js';

const HELP = 'Irgendwo antippen und <b>in Schlagrichtung ziehen</b> – je weiter, desto fester. Loslassen = Schlag';
const DEMO_ARROW = 'M64 75 L135 33 L129 27 L163 22 L142 50 L140 42 L67 81 Z';
// Erklärung beim ersten Zug: zeigt genau die echte Geste – Finger setzt den Ball, Ziehrichtung = Schlagrichtung
const DEMO = `<div class="gp-demo"><svg viewBox="0 0 200 116" aria-hidden="true">
    <path class="edge" d="${DEMO_ARROW}"/><path class="arrow" d="${DEMO_ARROW}"/>
    <circle class="ring" cx="52" cy="86" r="18"/><circle class="dot" cx="52" cy="86" r="11"/><path class="band" d="M43 89 L61 83"/>
    <g class="finger"><path class="skin" d="M42 86 a10 10 0 0 1 20 0 v34 h-20 z"/><path class="nail" d="M46 85 a6 6 0 0 1 12 0"/></g>
  </svg><p>Finger auflegen, <b>dorthin ziehen, wohin der Ball soll</b>, loslassen. Je weiter, desto fester.</p></div>`;
// Richtung + Stärke über dem Finger (der Finger verdeckt Pfeilspitze und Ring, die Ecke oben links ist weit weg)
const TIP = '<div class="gp-tip" hidden><i class="gp-dir"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h13M12 6l6 6-6 6"/></svg></i><b>0 %</b></div>';
/** Abstand der Anzeige über dem Finger (Mitte) und Mindestluft zum Padrand, in CSS-px */
export const TIP_LIFT = 74;
const TIP_EDGE = 8;

/**
 * Lage der Anzeige über dem Finger: zentriert über dem Finger; reicht der Platz oben nicht, seitlich
 * daneben (zur Padmitte hin) und trotzdem höher als der Finger. Immer ganz im Pad.
 * @returns {{x:number, y:number, side:boolean}} Mitte der Anzeige
 */
export function tipSpot(fx, fy, w, h, tw, th) {
  const minY = TIP_EDGE + th / 2;
  let x = fx;
  let y = fy - TIP_LIFT;
  let side = false;
  if (y < minY) {
    side = true;
    y = Math.max(minY, fy - th / 2 - 12);
    x = fx + (fx > w / 2 ? -1 : 1) * (tw / 2 + 40);
  }
  x = Math.max(TIP_EDGE + tw / 2, Math.min(w - TIP_EDGE - tw / 2, x));
  y = Math.min(h - TIP_EDGE - th / 2, y);
  return { x, y, side };
}

/** Spielpartie aus dem Vorziel-Schlüssel („Partie:Bahn:Schläge“). */
const matchOf = (key) => String(key ?? '').split(':')[0];
// Partie, in der diese Person schon einmal geschlagen oder vorgezielt hat → keine Erklärung mehr
let taught = null;
const TAU = Math.PI * 2;
const MIN_POWER = 0.04; // weniger ist kein Schlag (und hat noch keine Richtung)
const INK = '#1B1630';

/** Rasen wie am Fernseher (dort feltTexture): eine kleine Kachel, einmal gemalt, dann Hintergrundbild. */
let lawn = null;
function lawnUrl() {
  if (lawn !== null) return lawn;
  const c = document.createElement('canvas');
  const n = (c.width = c.height = 192);
  const g = c.getContext('2d');
  g.fillStyle = '#2A9657';
  g.fillRect(0, 0, n, n);
  let seed = 7; // fester Streuwert: jedes Handy bekommt denselben Rasen
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2600; i++) {
    const [x, y, tilt, len] = [next() * n, next() * n, (next() - 0.5) * 3, 1.5 + next() * 2.5];
    g.strokeStyle = i % 2 ? `rgba(6, 58, 28, ${0.1 + next() * 0.2})` : `rgba(150, 240, 160, ${0.05 + next() * 0.13})`;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + tilt, y - len);
    g.stroke();
  }
  try { lawn = c.toDataURL(); } catch { lawn = ''; }
  return lawn;
}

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
  if (st === 'done') return `<div class="gp-card paper ink tilt-l"><span class="stamp good slam">Eingelocht!</span><p>${x.gift ? `Danke, ${esc(x.gift)}! ` : ''}Warte auf die anderen …</p></div>`;
  if (st === 'picked') return `<div class="gp-card paper ink tilt-l"><span class="stamp neutral">Aufgehoben</span><p>Warte auf die anderen …</p></div>`;
  if (st === 'intro') return `<div class="gp-card paper ink tilt-r">${badge('golf')}<span class="kicker">Gleich geht's los</span><h2>${esc(x.text)}</h2><p>Schau auf den Fernseher.</p></div>`;
  if (st === 'card') return `<div class="gp-card paper ink tilt-r">${badge('golf')}<h2>Zwischenstand</h2><p>Die Zählkarte hängt am Fernseher.</p></div>`;
  if (st === 'rolling') return `<div class="gp-card paper ink tilt-l" style="--c:var(--me)"><span class="ball"></span><h2>Der Ball rollt …</h2><p>Schau auf den Fernseher.</p></div>`;
  const who = x.who ? `<em>${esc(x.who)}</em> ist dran` : esc(x.text);
  return `<div class="gp-card gp-other paper ink tilt-r"${x.color ? ` style="--c:${x.color}"` : ''}><span class="ball"></span><h2>${who}</h2><p>Schau auf den Fernseher.</p></div>`;
}

// Vorzielen: wer wartet, zieht schon mal – der Schlag liegt beim eigenen Zug sofort an. Gilt nur für genau den
// nächsten eigenen Zug dieser Partie (key = d.prep vom TV: Partie, Bahn, Schläge); passt der Schlüssel nicht mehr,
// ist er weg. Bleibt beim Wechsel zwischen den Minigolf-Ansichten erhalten, verfällt beim Verlassen des Spiels.
// { key, angle, power, sx, sy } – sx/sy: Startpunkt als Anteil der Pad-Größe (die Pads sind verschieden groß)
let prepared = null;
let leaving = 0;
const PREP_HELP = '<b>Vorzielen:</b> ziehen und loslassen – bist du dran, tippst du nur noch <b>Schlag!</b>';

/** Der eigene Ball wurde weggestoßen: spürbar machen (iPhones vibrieren nicht, dort Ton und Blitz). */
function onEvent(msg) {
  if (msg.event !== 'golf.push') return;
  if (navigator.vibrate) vibrate([50, 40, 90]);
  else attention();
}
const pushedText = (by) => `<b>${esc(by)}</b> hat deinen Ball weggeschubst`;

/** Vorbereiteter Schlag für diesen Schlüssel – ein alter (anderer Zug, andere Partie) wird dabei verworfen. */
function preparedFor(key) {
  if (prepared && prepared.key !== key) prepared = null;
  return prepared;
}

/** Jede Minigolf-Ansicht meldet sich an und ab: folgt keine Minigolf-Ansicht, ist das Spiel verlassen. */
function enter() {
  clearTimeout(leaving);
}
function leave() {
  clearTimeout(leaving);
  leaving = setTimeout(() => { prepared = null; }, 0);
}

/** Nur für Tests. */
export const _prep = { get: () => prepared, set: (p) => { prepared = p; }, preparedFor, enter, leave, taught: (k) => taught === matchOf(k), forget: () => { taught = null; } };

export const views = {
  'golf.wait': waitView,
  'golf.aim': aimView,
};

function waitView(el, d) {
  enter();
  let pad = null;
  let padMode = false;
  const render = (x) => {
    const want = !!x.preaim;
    if (want && padMode && pad) {
      // Zielen läuft weiter: nur Kopfzeile und Karte tauschen, das Pad bleibt
      const root = el.firstElementChild;
      root.querySelector('.gp-stats').outerHTML = stats(x, false);
      root.querySelector('.gp-card').outerHTML = waitCard(x);
      pad.set(x);
      return;
    }
    pad?.destroy();
    pad = null;
    el.innerHTML = '';
    padMode = want;
    if (!want) {
      el.append(h(`<div class="golf-ph wait">${stats(x, false)}${waitCard(x)}</div>`));
      return;
    }
    const root = h(`<div class="golf-ph wait pre">${stats(x, false)}${waitCard(x)}
      <div class="prepad"><canvas></canvas><span class="gp-mode">Vorzielen</span><div class="gp-power" hidden><span>Stärke</span><b>0 %</b></div>
        ${TIP}<button class="gp-clear" hidden>Verwerfen</button>${DEMO}<div class="help">${PREP_HELP}</div></div></div>`);
    el.append(root);
    pad = prepPad(root.querySelector('.prepad'), x);
  };
  render(d);
  return { update: render, event: onEvent, destroy: () => { pad?.destroy(); leave(); } };
}

/** Pad im Wartezustand: Ziehen speichert den Schlag (nichts geht an den TV). */
function prepPad(padEl, { prep, pushed: by }) {
  let key = prep;
  let pushed = by ?? null;
  const clear = padEl.querySelector('.gp-clear');
  const help = padEl.querySelector('.help');
  const demo = padEl.querySelector('.gp-demo');
  const show = () => {
    const ok = !!preparedFor(key);
    clear.hidden = !ok;
    const teach = !ok && taught !== matchOf(key);
    demo.hidden = !teach;
    help.hidden = teach;
    if (pushed) help.innerHTML = `${pushedText(pushed)}. ${ok ? 'Passt dein Schlag noch? Neu ziehen überschreibt.' : 'Schau, wo er jetzt liegt, und ziel vor.'}`;
    else help.innerHTML = ok ? `Vorgemerkt: <b>${Math.round(prepared.power * 100)} %</b> – bist du dran, nur noch <b>Schlag!</b> tippen. Neu ziehen überschreibt.` : PREP_HELP;
    if (ok) pad.show(prepared);
    else pad.reset();
  };
  const pad = makePad(padEl, {
    onRelease(s, cancel) {
      if (!cancel && s && s.power >= MIN_POWER) {
        prepared = { key, ...s };
        taught = matchOf(key);
        navigator.vibrate?.(15);
      }
      show();
    },
    onStart() {
      help.hidden = true;
      demo.hidden = true;
    },
  });
  clear.addEventListener('click', () => {
    prepared = null;
    show();
  });
  show();
  return {
    set(x) {
      const by = x.pushed ?? null;
      if (x.prep === key && by === pushed) return;
      key = x.prep;
      pushed = by;
      if (!pad.busy()) show(); // sonst nach dem Loslassen
    },
    destroy: () => pad.destroy(),
  };
}

function aimView(el, d, api) {
  enter();
  const root = h(`<div class="golf-ph aim">
    ${stats(d, true)}
    <div class="gp-turn"><span class="ball"></span><b>Du bist dran!</b><div class="time-capsule" style="--p:1"><b>${Math.round((d.turnMs ?? 60000) / 1000)}</b><i></i></div></div>
    <div class="pad"><canvas></canvas><div class="gp-power" hidden><span>Stärke</span><b>0 %</b></div>
      ${TIP}<button class="gp-fire" hidden>Schlag!</button>${DEMO}<div class="help">${HELP}</div></div>
  </div>`);
  el.append(root);
  api.attention();
  let turn = d.turn;
  let key = d.prep;
  let pushed = d.pushed;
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

  const padEl = root.querySelector('.pad');
  const help = padEl.querySelector('.help');
  const fire = padEl.querySelector('.gp-fire');
  const demo = padEl.querySelector('.gp-demo');
  /**
   * Ruhezustand ohne vorbereiteten Schlag: beim ersten Zug der Partie die Erklärung, sonst der Hinweis.
   * Eine Meldung (abgebrochen, zu schwach) geht vor – sonst bliebe sie hinter der Erklärung unsichtbar.
   */
  const idleHelp = (text = pushed ? `${pushedText(pushed)} – ziel von der neuen Stelle` : HELP) => {
    const teach = !done && text === HELP && taught !== matchOf(key);
    demo.hidden = !teach;
    help.hidden = teach;
    help.innerHTML = text;
  };
  let done = false;
  let lastSend = 0;
  let resend = 0;

  const shoot = (s) => {
    done = true;
    prepared = null;
    taught = matchOf(key);
    demo.hidden = true;
    fire.hidden = true;
    navigator.vibrate?.(30);
    api.game({ action: 'shoot', angle: s.angle, power: s.power });
    help.hidden = false;
    help.innerHTML = '<b>Schlag!</b>';
  };

  /** Vorbereiteten Schlag anlegen: Pfeil zeigen und dem TV als Vorschau schicken. */
  const applyPrep = () => {
    const ok = !done && !!preparedFor(key);
    fire.hidden = !ok;
    if (!ok) return false;
    demo.hidden = true;
    pad.show(prepared);
    help.hidden = false;
    help.innerHTML = pushed ? `${pushedText(pushed)}. <b>Schlag!</b> tippen oder neu ziehen` : `Vorgemerkt: <b>${Math.round(prepared.power * 100)} %</b> – <b>Schlag!</b> tippen oder neu ziehen`;
    const p = { action: 'aim', angle: prepared.angle, power: prepared.power };
    api.gameVolatile(p);
    clearTimeout(resend);
    resend = setTimeout(() => { if (!done && prepared) api.gameVolatile(p); }, 400); // falls die erste verloren ging
    return true;
  };

  const pad = makePad(padEl, {
    disabled: () => done,
    onStart() {
      help.hidden = true;
      fire.hidden = true;
      demo.hidden = true;
    },
    onMove(s) {
      const now = performance.now();
      if (now - lastSend > 50) {
        lastSend = now;
        api.gameVolatile({ action: 'aim', ...s });
      }
    },
    onRelease(s, cancel) {
      if (!cancel && s && s.power >= MIN_POWER) return shoot(s);
      // Abgebrochen: liegt noch ein vorbereiteter Schlag an, gilt wieder der
      if (applyPrep()) return;
      pad.reset();
      api.gameVolatile({ action: 'aim', angle: 0, power: 0 });
      idleHelp(cancel ? 'Abgebrochen – nochmal zielen' : 'Zu wenig Kraft – nochmal weiter ziehen');
    },
  });
  fire.addEventListener('click', () => {
    if (!done && prepared && prepared.key === key) shoot(prepared);
  });
  if (!applyPrep()) idleHelp();

  return {
    event: onEvent,
    update(nd) {
      root.firstElementChild.outerHTML = stats(nd, true);
      startTimer(nd);
      key = nd.prep;
      pushed = nd.pushed;
      // Neuer Zug (oder Schlag ging verloren): Pad wieder freigeben
      if (nd.turn !== turn || done) {
        turn = nd.turn;
        done = false;
        pad.reset();
        if (!applyPrep()) idleHelp();
      }
    },
    destroy: () => {
      clearTimeout(resend);
      pad.destroy();
      stopTimer();
      leave();
    },
  };
}

/**
 * Zieh-Pad (Filz): Pfeil, Kraftring, Stärke-Anzeige. Schlagrichtung = Ziehrichtung, Kraft = Ziehweg.
 * opts: onStart(), onMove(shot), onRelease(shot|null, cancel), disabled() → true = keine neuen Gesten.
 * show(prep) zeichnet einen gespeicherten Schlag ({angle, power, sx, sy}), reset() leert das Pad.
 */
function makePad(pad, opts = {}) {
  const canvas = pad.querySelector('canvas');
  const g = canvas.getContext('2d');
  const pw = pad.querySelector('.gp-power');
  const tipEl = pad.querySelector('.gp-tip');
  const tipDir = tipEl?.querySelector('.gp-dir');
  const tipVal = tipEl?.lastElementChild;
  const myColor = getComputedStyle(document.documentElement).getPropertyValue('--me').trim() || '#FF7A3D';
  if (lawnUrl()) pad.style.backgroundImage = `url(${lawnUrl()})`;
  let start = null;
  let cur = null;
  let pointer = null;
  let lastStep = 0;
  let stored = null; // angezeigter gespeicherter Schlag (wird bei Größenänderung neu umgerechnet)

  const maxDrag = () => Math.min(pad.clientWidth, pad.clientHeight) * 0.45;

  function size() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = pad.clientWidth * dpr;
    canvas.height = pad.clientHeight * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (stored) place(stored);
    paint();
  }

  /** Ziehweg → Winkel (Schlagrichtung = Ziehrichtung, wie ein Schlägerschwung) und Kraft 0..1, dazu der Startpunkt relativ */
  function shot() {
    if (!start || !cur) return null;
    const dx = cur[0] - start[0];
    const dy = cur[1] - start[1];
    const power = Math.min(1, Math.hypot(dx, dy) / maxDrag());
    const w = pad.clientWidth || 1;
    const hh = pad.clientHeight || 1;
    return { angle: Math.atan2(dy, dx), power, sx: start[0] / w, sy: start[1] / hh };
  }

  function place(p) {
    const w = pad.clientWidth;
    const hh = pad.clientHeight;
    start = [Math.max(40, Math.min(w - 40, p.sx * w)), Math.max(40, Math.min(hh - 40, p.sy * hh))];
    const len = p.power * maxDrag();
    cur = [start[0] + Math.cos(p.angle) * len, start[1] + Math.sin(p.angle) * len];
  }

  /** Anzeige über dem Finger: nur solange der Finger liegt (bei gespeicherten Schlägen gibt es keinen Finger). */
  function placeTip(s) {
    if (!tipEl) return;
    const live = !!s && pointer !== null;
    tipEl.hidden = !live;
    if (!live) return;
    tipEl.style.setProperty('--pc', powerColor(s.power));
    tipVal.textContent = `${Math.round(s.power * 100)} %`;
    tipDir.hidden = s.power < MIN_POWER; // ohne Kraft keine Richtung
    tipDir.style.transform = `rotate(${s.angle.toFixed(3)}rad)`;
    const tw = tipEl.offsetWidth || 110;
    const th = tipEl.offsetHeight || 44;
    const p = tipSpot(cur[0], cur[1], pad.clientWidth, pad.clientHeight, tw, th);
    tipEl.style.transform = `translate(${Math.round(p.x - tw / 2)}px, ${Math.round(p.y - th / 2)}px)`;
    // liegt die Anzeige auf der Eck-Pille „Stärke“, zeigt nur sie die Werte (dieselben Zahlen)
    const hit = Math.abs(p.x - (pw.offsetLeft + pw.offsetWidth / 2)) * 2 < tw + pw.offsetWidth
      && Math.abs(p.y - (pw.offsetTop + pw.offsetHeight / 2)) * 2 < th + pw.offsetHeight;
    if (hit) pw.hidden = true;
  }

  const powerColor = (p) => (p > 0.85 ? '#E8473F' : p > 0.5 ? '#FFB020' : '#3FBF7F');

  function paint() {
    const w = pad.clientWidth;
    const hgt = pad.clientHeight;
    g.clearRect(0, 0, w, hgt);
    const s = shot();
    pw.hidden = !s;
    placeTip(s);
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

    if (s.power >= MIN_POWER) paintArrow(s, sx, sy, w, hgt);
    paintBall(sx, sy);
  }

  /** Schlagpfeil wie am Fernseher: weiß, Rand in eigener Farbe und Tinte, dahinter Punkte. Bleibt innerhalb des Pads. */
  function paintArrow(s, sx, sy, w, hgt) {
    const cx = Math.cos(s.angle);
    const cy = Math.sin(s.angle);
    const room = (v, at, max) => (v ? Math.abs(((v > 0 ? max - 28 : 28) - at) / v) : Infinity);
    const free = Math.min(room(cx, sx, w), room(cy, sy, hgt));
    const len = Math.max(56, Math.min(80 + s.power * Math.min(w, hgt) * 0.3, free));
    g.save();
    g.translate(sx, sy);
    g.rotate(s.angle);
    g.beginPath();
    g.moveTo(30, -4);
    g.lineTo(len - 18, -6);
    g.lineTo(len - 18, -15);
    g.lineTo(len + 8, 0);
    g.lineTo(len - 18, 15);
    g.lineTo(len - 18, 6);
    g.lineTo(30, 4);
    g.closePath();
    g.lineJoin = 'round';
    for (const [width, color] of [[11, INK], [6, myColor]]) {
      g.lineWidth = width;
      g.strokeStyle = color;
      g.stroke();
    }
    g.fillStyle = '#FFFFFF';
    g.fill();
    for (let k = 0; k < 4 && len + 26 + k * 15 < free + 20; k++) {
      g.fillStyle = `rgba(255, 255, 255, ${0.85 - k * 0.18})`;
      g.beginPath();
      g.arc(len + 26 + k * 15, 0, 3.4, 0, TAU);
      g.fill();
    }
    g.restore();
  }

  /** Ball in eigener Farbe mit weißem Streifen; Licht von links oben, weicher Schatten nach rechts unten. */
  function paintBall(x, y) {
    const R = 23;
    const round = (cx, cy, r0, r1, stops) => {
      const c = g.createRadialGradient(cx, cy, r0, cx, cy, r1);
      stops.forEach(([at, color]) => c.addColorStop(at, color));
      return c;
    };
    const disc = (cx, cy, r, fill) => {
      g.fillStyle = fill;
      g.beginPath();
      g.arc(cx, cy, r, 0, TAU);
      g.fill();
    };
    disc(x + 7, y + 9, R + 8, round(x + 7, y + 9, R * 0.5, R + 8, [[0, 'rgba(0, 18, 10, 0.6)'], [1, 'rgba(0, 18, 10, 0)']]));
    disc(x, y, R + 2.5, INK);
    disc(x, y, R, myColor);
    g.save();
    g.beginPath();
    g.arc(x, y, R, 0, TAU);
    g.clip();
    g.translate(x, y);
    g.rotate(-0.35);
    g.strokeStyle = '#FFFDF4';
    g.lineWidth = 9;
    g.beginPath();
    g.ellipse(0, -5, R * 1.02, 9, 0, 0, Math.PI); // Streifen wölbt sich mit der Kugel
    g.stroke();
    g.restore();
    disc(x, y, R, round(x - 7, y - 9, 4, R * 1.5, [[0, 'rgba(255, 255, 255, 0.35)'], [0.4, 'rgba(255, 255, 255, 0)'], [1, 'rgba(12, 8, 44, 0.55)']]));
    disc(x - 8, y - 10, 6, round(x - 8, y - 10, 0, 6, [[0, 'rgba(255, 255, 255, 0.95)'], [1, 'rgba(255, 255, 255, 0)']]));
  }

  const local = (e) => {
    const r = pad.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const onDown = (e) => {
    if (opts.disabled?.() || pointer !== null) return;
    if (e.target.closest?.('button')) return; // Knöpfe im Pad (Schlag!, Verwerfen) bleiben Knöpfe
    e.preventDefault();
    pad.setPointerCapture?.(e.pointerId);
    pointer = e.pointerId;
    stored = null;
    start = local(e);
    cur = start;
    lastStep = 0;
    opts.onStart?.();
    paint();
  };
  const onMove = (e) => {
    if (e.pointerId !== pointer) return;
    cur = local(e);
    paint();
    const s = shot();
    const step = Math.floor((s?.power ?? 0) * 4);
    if (step !== lastStep) {
      if (step > lastStep) navigator.vibrate?.(step >= 4 ? 25 : 8);
      lastStep = step;
    }
    if (s) opts.onMove?.(s);
  };
  const release = (e, cancel) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    const s = shot();
    start = cur = null;
    paint();
    opts.onRelease?.(s, cancel);
  };
  const onUp = (e) => release(e, false);
  const onCancel = (e) => release(e, true);
  pad.addEventListener('pointerdown', onDown);
  pad.addEventListener('pointermove', onMove);
  pad.addEventListener('pointerup', onUp);
  pad.addEventListener('pointercancel', onCancel);

  const ro = new ResizeObserver(size);
  ro.observe(pad);
  size();

  return {
    show(p) {
      stored = p;
      place(p);
      paint();
    },
    busy: () => pointer !== null,
    reset() {
      stored = null;
      if (pointer === null) start = cur = null;
      paint();
    },
    destroy() {
      ro.disconnect();
      pad.removeEventListener('pointerdown', onDown);
      pad.removeEventListener('pointermove', onMove);
      pad.removeEventListener('pointerup', onUp);
      pad.removeEventListener('pointercancel', onCancel);
    },
  };
}
