// Debug-Anzeige für den TV: FPS, WebView-Version, verbundene Geräte, Fehlerprotokoll.
// Einschalten: tv/?debug=1 oder auf der Fernbedienung 5× „Hoch“ drücken.
import { esc } from './dom.js';

const errors = [];
let box = null;
let info = () => ({});
let frames = 0;
let fps = 0;

export function logError(err, where = '') {
  const msg = `${new Date().toLocaleTimeString()} ${where} ${err?.stack || err?.message || err}`;
  errors.push(msg);
  if (errors.length > 20) errors.shift();
  console.error(where, err);
  render();
}

export function initDebug(getInfo) {
  info = getInfo;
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
  box.innerHTML = `<b>Debug</b> · ${fps} FPS · WebView/Chrome ${esc(chrome)} · ${innerWidth}×${innerHeight} @${devicePixelRatio}
    <br>${Object.entries(i).map(([k, v]) => `${esc(k)}: ${esc(typeof v === 'string' ? v : JSON.stringify(v))}`).join('<br>')}
    ${errors.length ? `<pre>${errors.map(esc).join('\n')}</pre>` : '<br>keine Fehler'}`;
}
