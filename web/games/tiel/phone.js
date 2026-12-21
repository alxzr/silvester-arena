// Haubenalarm – Handy: Steuerkreuz (◀ ▶ + HÜPF) und Pfeif-Tasten fürs Finale.
import { esc, h, countdown, vibrate, beep } from '../../phone/ui.js';
import { plural, pluralWord } from '../kit/plural.js';
import { badge } from '../../shared/art.js';
import { icon } from '../../shared/icons.js';
import { NOTE_COLORS, noteSvg } from './notes.js';

const ARROW = (dir) => `<svg class="tp-arrow" viewBox="0 0 64 64" aria-hidden="true"><path d="${dir === 'l' ? 'M44 10L14 32l30 22z' : 'M20 10l30 22-30 22z'}"/></svg>`;
const NOTE_FREQ = [988, 1175, 1397, 1661];
const LISTEN_LEAD = 600; // TV pfeift den ersten Ton 600 ms nach Beginn der Hörphase

// [Text, Vibration, Dauer, Ton] – Ton: good | bad | warn
const FLASH = {
  gold: ['Goldhirse!', [30, 40, 30], 1300, 'good'],
  stomp: ['Kopfsprung!', [25], 1300, 'good'],
  stunned: ['Autsch – jemand sitzt auf dir!', [140], 1300, 'bad'],
  boom: ['BUMM! Betäubt', [220], 1300, 'bad'],
  vac: ['Staubsauger! Ab nach oben!', [200, 90, 200, 90, 320], 2800, 'warn'],
  sucked: ['Eingesaugt! −2 Körner', [260], 1300, 'bad'],
  splash: ['Platsch – nass!', [90, 40, 90], 1300, 'bad'],
  cob: ['Riesenkolben – knabber, knabber!', [30, 30, 30, 30, 30], 1300, 'good'],
  bell: ['Glöckchen: doppelte Körner!', [40, 60, 40], 1300, 'good'],
  feather: ['Feder: dreimal flattern!', [40, 60, 40], 1300, 'good'],
};

export const views = {
  'tiel.pad': padView,
  'tiel.wait'(el, d) {
    const render = (x) => {
      el.innerHTML = '';
      el.append(h(`<div class="tiel-wait paper ink tilt-r">${badge('tiel')}
        <h2>${esc(x.text ?? '')}</h2>
        <p class="tw-score"><b>${x.score}</b> ${pluralWord(x.score, 'Korn', 'Körner')}${x.bonus ? ` <span class="plus">+${x.bonus} Pfeif-Bonus</span>` : ''}</p></div>`));
    };
    render(d);
    return { update: render };
  },
  'tiel.whistle': whistleView,
};

/** Finger festhalten, auch wenn er die Taste verlässt (wirft, wenn der Zeiger schon weg ist). */
function capture(el, id) {
  try {
    el.setPointerCapture(id);
  } catch { /* egal */ }
}

function padView(el, d, api) {
  const wrap = h(`<div class="tiel-ph">
    <div class="tp-top"><span class="tp-score"><b>${d.score}</b> <span class="tp-unit">${pluralWord(d.score, 'Korn', 'Körner')}</span></span>${d.arena ? `<span class="tp-arena">${esc(d.arena)}</span>` : ''}<div class="time-capsule tp-time"><b>–</b><i></i></div></div>
    <div class="tp-status">${d.ready ? 'Gleich geht’s los …' : 'Laufen mit den Pfeilen · HÜPF springt'}</div>
    <div class="tp-ctrl">
      <div class="tp-dirs"><div class="tp-btn tp-l">${ARROW('l')}</div><div class="tp-btn tp-r">${ARROW('r')}</div></div>
      <div class="tp-btn tp-j"><small class="tp-hint">in der Luft: flattern</small><span class="tp-jl">HÜPF</span></div>
    </div>
  </div>`);
  el.append(wrap);
  const $ = (s) => wrap.querySelector(s);
  const state = { l: false, r: false, j: false };
  const keys = new Set(); // Tastatur (zum Testen am Rechner)
  const dirPointers = new Map(); // pointerId → 'l' | 'r' | null
  const jumpPointers = new Set();

  const send = (force = false) => {
    const next = {
      l: [...dirPointers.values()].includes('l') || keys.has('l'),
      r: [...dirPointers.values()].includes('r') || keys.has('r'),
      j: jumpPointers.size > 0 || keys.has('j'),
    };
    if (!force && next.l === state.l && next.r === state.r && next.j === state.j) return;
    if (next.j && !state.j) vibrate(8);
    Object.assign(state, next);
    $('.tp-l').classList.toggle('on', state.l);
    $('.tp-r').classList.toggle('on', state.r);
    $('.tp-j').classList.toggle('on', state.j);
    api.game({ action: 'in', ...state });
  };

  // Richtungsfeld: Finger darf zwischen ◀ und ▶ rutschen
  const dirs = $('.tp-dirs');
  const side = (e) => {
    const r = dirs.getBoundingClientRect();
    if (e.clientY < r.top - 40 || e.clientY > r.bottom + 40) return null;
    return e.clientX < r.left + r.width / 2 ? 'l' : 'r';
  };
  dirs.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    capture(dirs, e.pointerId);
    dirPointers.set(e.pointerId, side(e));
    send();
  });
  dirs.addEventListener('pointermove', (e) => {
    if (!dirPointers.has(e.pointerId)) return;
    dirPointers.set(e.pointerId, side(e));
    send();
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    dirs.addEventListener(ev, (e) => {
      dirPointers.delete(e.pointerId);
      send();
    });
  }
  const jump = $('.tp-j');
  jump.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    capture(jump, e.pointerId);
    jumpPointers.add(e.pointerId);
    send();
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    jump.addEventListener(ev, (e) => {
      jumpPointers.delete(e.pointerId);
      send();
    });
  }
  const keyMap = { ArrowLeft: 'l', a: 'l', ArrowRight: 'r', d: 'r', ' ': 'j', ArrowUp: 'j', w: 'j' };
  const onKey = (down) => (e) => {
    const k = keyMap[e.key];
    if (!k) return;
    e.preventDefault();
    if (down) keys.add(k); else keys.delete(k);
    send();
  };
  const kd = onKey(true);
  const ku = onKey(false);
  addEventListener('keydown', kd);
  addEventListener('keyup', ku);
  // App im Hintergrund → nichts „klemmt“
  const releaseAll = () => {
    dirPointers.clear();
    jumpPointers.clear();
    keys.clear();
    send();
  };
  addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', releaseAll);
  wrap.addEventListener('contextmenu', (e) => e.preventDefault());

  let stopTimer = () => {};
  const timer = (x) => {
    stopTimer();
    const cap = $('.tp-time');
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
  const status = $('.tp-status');
  const baseText = () => 'Laufen mit den Pfeilen · HÜPF springt';
  const setScore = (n) => {
    $('.tp-score b').textContent = n;
    $('.tp-score .tp-unit').textContent = pluralWord(n, 'Korn', 'Körner');
  };
  return {
    update(x) {
      setScore(x.score);
      status.textContent = x.ready ? 'Gleich geht’s los …' : baseText();
      timer(x);
      send(true); // TV hat Eingaben evtl. verworfen (Pause, kurz weg) → aktuellen Stand neu melden
    },
    event(msg) {
      if (msg.event !== 'tiel') return;
      if (Number.isFinite(msg.score)) setScore(msg.score);
      const f = FLASH[msg.what];
      if (msg.what === 'eat') vibrate(12);
      if (!f) return;
      vibrate(f[1]);
      status.textContent = f[0];
      status.className = `tp-status flash ${f[3] ?? ''}`.trim();
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        status.textContent = baseText();
        status.className = 'tp-status';
      }, f[2] ?? 1300);
    },
    paused(on) {
      if (on) releaseAll();
      else send(true);
    },
    destroy() {
      stopTimer();
      clearTimeout(flashTimer);
      removeEventListener('keydown', kd);
      removeEventListener('keyup', ku);
      removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', releaseAll);
    },
  };
}

function whistleView(el, d, api) {
  let cur = null;
  let key = '';
  let entered = [];
  let sent = false;
  let stopTimer = () => {};
  let timers = [];
  const clearTimers = () => {
    timers.forEach(clearTimeout);
    timers = [];
  };

  function render(x) {
    cur = x;
    const k = `${x.round}|${x.phase}|${x.status}`;
    if (k === key) {
      // Antwort ging verloren (z. B. Pause genau beim letzten Ton) → nochmal schicken, der TV zählt sie nur einmal
      if (sent && x.phase === 'repeat' && x.status === 'in') api.game({ action: 'whistle', round: x.round, notes: entered });
      if (x.phase === 'listen') scheduleLights(x);
      return startTimer(x);
    }
    key = k;
    clearTimers();
    if (x.phase !== 'repeat' || x.status !== 'in') {
      entered = [];
      sent = false;
    }
    el.innerHTML = '';
    const canPlay = x.phase === 'repeat' && x.status === 'in' && !sent;
    const msg = {
      out: 'Du bist raus – schau, wer am längsten durchhält',
      ok: 'Richtig gepfiffen!',
      bad: 'Verpfiffen!',
    }[x.status] ?? (x.phase === 'listen' ? 'Hör gut zu …' : x.phase === 'repeat' ? 'Jetzt nachtippen!' : '');
    const wrap = h(`<div class="kit tiel-wh ${x.status}" data-melody="${Array.isArray(x.melody) ? x.melody.join(',') : ''}">
      <div class="tw-head"><span class="tw-round">Melodie ${x.round + 1}/${x.rounds}</span><span>${plural(x.score + x.bonus, 'Korn', 'Körner')}</span></div>
      <div class="timerbar" ${x.phase === 'repeat' ? '' : 'style="visibility:hidden"'}><div></div></div>
      <h2 class="tw-msg">${x.status === 'ok' ? icon('check') : x.status === 'bad' ? icon('cross') : ''}${msg}</h2>
      <div class="tw-dots">${Array.from({ length: x.len }, (_, i) => `<i class="${i < entered.length || x.status === 'ok' ? 'on' : ''}"></i>`).join('')}</div>
      <div class="tw-pads">${NOTE_COLORS.map((c, i) => `<button class="tw-pad" data-n="${i}" style="--c:${c}" aria-label="Ton ${i + 1}" ${canPlay ? '' : 'disabled'}>${noteSvg(i)}</button>`).join('')}</div>
    </div>`);
    el.append(wrap);
    pads = [...wrap.querySelectorAll('.tw-pad')];
    if (x.phase === 'listen') scheduleLights(x);
    if (x.phase === 'repeat' && x.status === 'in') api.attention([40]);
    for (const p of pads) {
      p.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (p.disabled || sent || cur.phase !== 'repeat') return;
        const n = Number(p.dataset.n);
        beep(NOTE_FREQ[n], 0.2, 0.18);
        vibrate(10);
        light(n, 180);
        entered.push(n);
        const dots = wrap.querySelectorAll('.tw-dots i');
        dots[entered.length - 1]?.classList.add('on');
        const melody = cur.melody ?? [];
        const wrong = melody.length && melody[entered.length - 1] !== n;
        if (wrong || entered.length >= cur.len) {
          sent = true;
          pads.forEach((b) => { b.disabled = true; });
          wrap.querySelector('.tw-msg').textContent = wrong ? 'Verpfiffen!' : 'Geschafft – mal sehen …';
          if (wrong) vibrate([120]);
          api.game({ action: 'whistle', round: cur.round, notes: entered });
        }
      });
    }
    startTimer(x);
  }

  let pads = [];
  function light(n, ms = 300) {
    const p = pads[n];
    if (!p) return;
    p.classList.add('lit');
    timers.push(setTimeout(() => p.classList.remove('lit'), ms));
  }

  /** Hörphase: Tasten leuchten im Takt des Fernsehers mit (nach Pause/Resync neu ab x.since). */
  function scheduleLights(x) {
    clearTimers();
    pads.forEach((p) => p.classList.remove('lit'));
    if (!Array.isArray(x.melody)) return;
    x.melody.forEach((n, i) => {
      const at = LISTEN_LEAD + i * x.step - (x.since ?? 0);
      if (at >= 0) timers.push(setTimeout(() => light(n, 360), at));
    });
  }

  function startTimer(x) {
    stopTimer();
    const bar = el.querySelector('.timerbar');
    if (!bar || x.phase !== 'repeat') return;
    stopTimer = countdown(x.remaining ?? 0, x.total ?? 8000, (left, frac) => {
      bar.firstElementChild.style.width = `${frac * 100}%`;
      bar.classList.toggle('low', frac < 0.3);
    });
  }

  render(d);
  return {
    update: render,
    paused(on) {
      if (on) clearTimers(); // nach „Weiter“ schickt der TV die Ansicht mit neuem Stand
    },
    destroy() {
      stopTimer();
      clearTimers();
    },
  };
}
