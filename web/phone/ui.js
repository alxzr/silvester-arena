// Kleine Helfer für die Handy-Seite.
import { avatarHtml } from '../tv/avatar.js';
import { icon } from '../shared/icons.js';
import { backCloses } from './backnav.js';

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

/**
 * Countdown-Anzeige aus „verbleibenden ms“ (Uhren von TV und Handy können abweichen).
 * pausable: false für Fristen, die am TV auch in der Pause weiterlaufen (z. B. Rückfrage zur Spielleitung).
 */
export function countdown(remainingMs, totalMs, onFrame, { pausable = true } = {}) {
  let end = Date.now() + remainingMs;
  let last = Date.now();
  let raf;
  const loop = () => {
    const now = Date.now();
    // In der Pause steht die Spieluhr – die Anzeige auch (nach „Weiter“ schickt der TV die Restzeit neu)
    if (pausable && globalThis.document?.body?.classList.contains('is-paused')) end += now - last;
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
    const back = h(`<div class="modal-back"><div class="modal card" role="dialog" aria-modal="true">
      <i class="grip" aria-hidden="true"></i>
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
      const btn = h(`<button class="${b.kind ?? 'pbtn'}">${esc(b.label)}</button>`);
      btn.onclick = () => done(b.value === null ? null : field ? field.value.trim() : b.value);
      back.querySelector('.modal-buttons').append(btn);
    }
    back.addEventListener('click', (e) => { if (e.target === back) done(null); });
    document.body.append(back);
    backCloses(back, () => done(null));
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
  // Blitz nur als Ersatz, wo das Handy nicht vibrieren kann – sonst läge bei jeder neuen Ansicht ein Farbrahmen im Bild
  if (navigator.vibrate) return;
  document.body.classList.remove('flash');
  void document.body.offsetWidth;
  document.body.classList.add('flash');
}

// ---- Leute am Tisch: Name, Farbe, Avatar-Bild ----
// Jede Ansicht bringt mit, wer am Tisch sitzt (people: id, Name, Farbe, Figur) – die Figur zeichnet das Handy selbst.
// Gemalte Gesichter (fig: null) kommen als Vorschaubild mit der Lobby; das Handy merkt sie sich fürs Spiel.
// ring: Das Bild ist eine bemalte Figur samt Ring (Kopf ragt heraus) statt eines runden Bilds.
export const people = new Map(); // id → { id, name, color, fig, thumb, ring }

/** Alle am Tisch: Wer nicht mehr dabei ist, wird vergessen. */
export function setPeople(list = []) {
  for (const id of people.keys()) if (!list.some((p) => p.id === id)) people.delete(id);
  rememberPeople(list);
}

/** Plätze aus Lobby/Ergebnis merken (fig und thumb nur, wenn mitgeschickt). */
export function rememberPeople(list = []) {
  for (const p of list) {
    if (!p?.id) continue;
    const old = people.get(p.id) ?? {};
    const pic = p.thumb?.startsWith?.('data:image/') ? { thumb: p.thumb, ring: !!p.ring } : {};
    people.set(p.id, { ...old, ...pic, id: p.id, name: p.name ?? old.name, color: p.color ?? old.color, fig: p.fig === undefined ? old.fig : p.fig });
  }
}

/** Person (id und/oder Name) mit allem, was das Handy über sie weiß. */
export function personOf(p = {}) {
  const hit = (p.id && people.get(p.id)) || [...people.values()].find((x) => x.name === p.name);
  return { ...hit, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v != null)), thumb: p.thumb ?? hit?.thumb };
}

/** Eigenes, großes Bild { src, ring } (z. B. Ergebnis, Finale) – setzt main.js aus dem gespeicherten Avatar. */
let selfFace = null;
export function setSelfFace(fn) { selfFace = fn; }

/**
 * Gesicht einer Person: ihre Figur im Ring (auch bemalt; der Kopf ragt oben heraus) oder ihr gemaltes Bild, rund mit Ring in ihrer Farbe.
 * @param {{id?:string,name?:string,color?:string,thumb?:string}} p
 * @param {number} size Kantenlänge in px
 * @param {{self?:boolean, cls?:string}} [o] self = das eigene Gesicht (schärferes Bild, falls vorhanden)
 */
export function face(p, size = 36, o = {}) {
  const q = personOf(p);
  const color = q.color || 'var(--me)';
  const pic = q.fig ? null : (o.self && selfFace?.(size)) || (q.thumb ? { src: q.thumb, ring: q.ring } : null);
  const src = pic?.src || '';
  if (!src && q.name && q.color) {
    try {
      const figure = avatarHtml({ name: q.name, color: q.color, figure: q.fig ?? undefined }, size, { festive: false });
      return `<span class="face fig ${o.cls ?? ''}" style="--pc:${esc(color)};--fs:${size}px" aria-hidden="true">${figure}</span>`;
    } catch { /* ohne Bild: Anfangsbuchstabe */ }
  }
  if (src && pic.ring) return `<span class="face fig ${o.cls ?? ''}" style="--pc:${esc(color)};--fs:${size}px" aria-hidden="true"><img class="ring" src="${esc(src)}" alt=""></span>`;
  const inner = src ? `<img src="${esc(src)}" alt="">` : `<i>${esc(String(q.name ?? '?').trim()[0]?.toUpperCase() ?? '?')}</i>`;
  return `<span class="face ${o.cls ?? ''}" style="--pc:${esc(color)};--fs:${size}px" aria-hidden="true">${inner}</span>`;
}

/** Name in der Farbe der Person (z. B. „Anna ist dran“). */
export const nameTag = (p) => {
  const q = personOf(p);
  return `<b class="who" style="--pc:${esc(q.color || 'var(--text)')}">${esc(q.name ?? '')}</b>`;
};

/** Knopf-Inhalt mit Bedienzeichen: ico('lock') + Text */
export const ico = (name) => icon(name);
