// Debug-Anzeige für den TV: FPS, WebView-Version, verbundene Geräte, Fehlerprotokoll.
// Einschalten: tv/?debug=1 oder auf der Fernbedienung 5× „Hoch“ drücken.
import { esc } from './dom.js';

// Eigene Fehler des TV und Meldungen der Handys getrennt: Ein Handy kann die TV-Fehler so nie hinausschieben
const errors = [];
const phoneErrors = [];
const MAX_TV = 20;
const MAX_PHONE = 20;
let box = null;
let info = () => ({});
let frames = 0;
let fps = 0;
let version = '…';

export function logError(err, where = '') {
  errors.push(`${new Date().toLocaleTimeString()} ${where} ${err?.stack || err?.message || err}`);
  if (errors.length > MAX_TV) errors.shift();
  console.error(where, err);
  render();
}

/** Zeile fürs Fehlerprotokoll aus einer clientError-Nachricht eines Handys (reiner Text, wird beim Anzeigen escapt). */
export function clientErrorLine(name, msg) {
  const text = String(msg?.message ?? '');
  const where = msg?.where ? ` ${String(msg.where).slice(0, 40)}` : '';
  return `Handy ${String(name).slice(0, 24)} (${String(msg?.browser || '?').slice(0, 60)})${where}: ${text.length > 300 ? `${text.slice(0, 300)}…` : text}`;
}

const lastBySender = new Map(); // Absender → Zeit der letzten angenommenen Meldung
/**
 * Fehler von einem Handy (PROTOCOL.md: clientError) – Handys drosseln selbst, der TV nimmt höchstens eine je Sekunde
 * und Absender (Gerät; ohne Angabe der Name). Eigene Liste: TV-Fehler werden nie verdrängt, ein fleißiges Gerät sperrt
 * die anderen nicht aus.
 */
export function logClientError(name, msg, sender = name, now = Date.now()) {
  const key = String(sender);
  if (now - (lastBySender.get(key) ?? -Infinity) < 1000) return false;
  if (lastBySender.size > 200) {
    for (const [k, t] of lastBySender) if (now - t >= 1000) lastBySender.delete(k);
  }
  lastBySender.set(key, now);
  phoneErrors.push(`${new Date(now).toLocaleTimeString()} ${clientErrorLine(name, msg)}`);
  if (phoneErrors.length > MAX_PHONE) phoneErrors.shift();
  console.warn(clientErrorLine(name, msg)); // Fehler des Handys, nicht des TV: nur Warnung in der Konsole
  render();
  return true;
}

/** Fehlerprotokoll (Kopie) – für Tests und die Anzeige. */
export const errorLog = () => ({ tv: [...errors], phones: [...phoneErrors] });

export function initDebug(getInfo) {
  info = getInfo;
  // Fehler, die der Start-Check (tv/index.html) vor dem Laden der Module eingesammelt hat
  for (const e of window.__arenaErrors ?? []) logError(e, 'Start');
  fetch('/api/info').then((r) => r.json()).then((i) => {
    version = i.version ? `${i.version} (Build ${i.build})` : i.build ?? '?';
    render();
  }).catch(() => {});
  addEventListener('error', (e) => logError(e.error || e.message, 'window'));
  addEventListener('unhandledrejection', (e) => logError(e.reason, 'promise'));
  if (new URLSearchParams(location.search).has('debug')) toggle(true);

  // 5× Pfeil hoch auf der Fernbedienung
  let ups = [];
  addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp') return;
    const now = Date.now();
    ups = ups.filter((t) => now - t < 2500);
    ups.push(now);
    if (ups.length >= 5) {
      ups = [];
      toggle();
    }
  });

  const count = () => {
    frames++;
    requestAnimationFrame(count);
  };
  requestAnimationFrame(count);
  setInterval(() => {
    fps = frames;
    frames = 0;
    render();
  }, 1000);
}

function toggle(force) {
  const on = force ?? !box;
  if (!on) {
    box?.remove();
    box = null;
    return;
  }
  if (box) return;
  box = document.createElement('div');
  box.id = 'debug';
  document.getElementById('app').append(box);
  render();
}

function render() {
  if (!box) return;
  const i = info();
  const chrome = navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1] ?? '?';
  box.innerHTML = `<b>Diagnose</b> 5× Hoch blendet aus · Version ${esc(version)} · ${fps} FPS · WebView/Chrome ${esc(chrome)} · ${innerWidth}×${innerHeight} @${devicePixelRatio}
    <br>${Object.entries(i).map(([k, v]) => `${esc(k)}: ${esc(typeof v === 'string' ? v : JSON.stringify(v))}`).join('<br>')}
    ${errors.length ? `<pre>${errors.map(esc).join('\n')}</pre>` : '<br>keine Fehler'}
    ${phoneErrors.length ? `<br>Handys:<pre>${phoneErrors.map(esc).join('\n')}</pre>` : ''}`;
}
