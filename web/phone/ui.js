// Kleine Helfer für die Handy-Seite.

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** HTML-String → Element */
export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

/** localStorage mit Fallback (privater Modus, gesperrter Speicher). */
const mem = {};
export const store = {
  get(k) {
    try { return localStorage.getItem(`sa.${k}`); } catch { return mem[k] ?? null; }
  },
  set(k, v) {
    try { localStorage.setItem(`sa.${k}`, v); } catch { mem[k] = v; }
  },
};

/** Countdown-Anzeige aus „verbleibenden ms“ (Uhren von TV und Handy können abweichen). */
export function countdown(remainingMs, totalMs, onFrame) {
  let end = Date.now() + remainingMs;
  let last = Date.now();
  let raf;
  const loop = () => {
    const now = Date.now();
    // In der Pause steht die Spieluhr – die Anzeige auch (nach „Weiter“ schickt der TV die Restzeit neu)
    if (globalThis.document?.body?.classList.contains('is-paused')) end += now - last;
    last = now;
    const left = Math.max(0, end - now);
    onFrame(left, totalMs ? left / totalMs : 0);
    if (left > 0) raf = setTimeout(loop, 200);
  };
  loop();
  return () => clearTimeout(raf);
}

/**
 * Eigenes Dialogfenster statt confirm()/prompt() (die in manchen In-App-Browsern blockiert sind).
 * input.plain: keine Autokorrektur/Großschreibung (WLAN-Name, Passwort)
 * @returns {Promise<string|null>} Wert des gedrückten Knopfs bzw. eingegebener Text, null bei Abbruch
 */
export function modal({ title, text = '', input = null, buttons = [{ label: 'OK', value: 'ok' }] }) {
  return new Promise((resolve) => {
    const back = h(`<div class="modal-back"><div class="modal card">
      <h2>${esc(title)}</h2>
      ${text ? `<p class="muted">${esc(text)}</p>` : ''}
      ${input ? `<input type="text" maxlength="${input.maxLength ?? 40}" placeholder="${esc(input.placeholder ?? '')}" autocomplete="off"${input.plain ? ' autocapitalize="off" autocorrect="off" spellcheck="false"' : ''}>` : ''}
      <div class="modal-buttons"></div>
    </div></div>`);
    const field = back.querySelector('input');
    if (field) field.value = input.value ?? '';
    const done = (v) => {
      back.remove();
      resolve(v);
    };
    for (const b of buttons) {
      const btn = h(`<button class="${b.kind ?? ''}">${esc(b.label)}</button>`);
      btn.onclick = () => done(b.value === null ? null : field ? field.value.trim() : b.value);
      back.querySelector('.modal-buttons').append(btn);
    }
    back.addEventListener('click', (e) => { if (e.target === back) done(null); });
    document.body.append(back);
    if (field) {
      field.focus();
      field.onkeydown = (e) => { if (e.key === 'Enter') done(field.value.trim()); };
    }
  });
}

export const confirmModal = (title, text, yes = 'Ja') =>
  modal({ title, text, buttons: [{ label: 'Abbrechen', value: null, kind: 'secondary' }, { label: yes, value: 'yes', kind: 'danger-solid' }] })
    .then((v) => v === 'yes');

// ---- Aufmerksamkeit: „Du bist dran!“ ----
let audio = null;
let unlocked = false;

/** Muss einmal durch eine Nutzeraktion (Tippen) entsperrt werden – sonst bleibt iOS stumm. */
export function unlockAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audio = audio || new AC();
    // läuft schon und war einmal entsperrt → nichts zu tun (wird bei jedem Tippen mehrfach aufgerufen)
    if (audio.state === 'running' && unlocked) return;
    if (audio.state === 'suspended') audio.resume();
    unlocked = audio.state === 'running';
    // stummer Ton entsperrt Safari
    const o = audio.createOscillator();
    const g = audio.createGain();
    g.gain.value = 0;
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + 0.01);
  } catch { /* kein Audio */ }
}

/** Kurzer, dezenter Ton: weicher Einsatz (kein Knacksen), rundes Ausklingen, Knoten danach freigeben. */
export function beep(freq = 880, dur = 0.12, vol = 0.12) {
  try {
    if (!audio || audio.state !== 'running') return;
    const t = audio.currentTime;
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(audio.destination);
    o.onended = () => { o.disconnect(); g.disconnect(); };
    o.start(t);
    o.stop(t + dur + 0.02);
  } catch { /* egal */ }
}

/** Vibration nur nach erster Berührung (sonst meckert Chrome). */
export function vibrate(pattern) {
  if (navigator.vibrate && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate(pattern);
}

/** Vibration (Android), sonst Bildschirm-Blitz + kurzer Ton (iPhone). */
export function attention(pattern = [60, 40, 60]) {
  vibrate(pattern);
  beep(880);
  setTimeout(() => beep(1320), 120);
  document.body.classList.remove('flash');
  void document.body.offsetWidth;
  document.body.classList.add('flash');
}
