// Zeitgefühl – Handy: Stoppuhr starten, sie verschwindet, im richtigen Moment stoppen.
// Gemessen wird nur hier (performance.now), deshalb ist die WLAN-Verzögerung egal.
import { esc, h } from '../../phone/ui.js';
import { liveInput, header, remember } from '../../phone/kit.js';

const fmt = (s) => Math.max(0, s).toFixed(2).replace('.', ',');

export const views = {
  'timing.play'(el, d, api) {
    const down = d.mode === 'down';
    const target = Number(d.target) || 10;
    const visible = Math.max(0, Number(d.visible) || 0);
    const wrap = h(`<div class="kit tm">
      ${header(d)}
      <div class="timerbar"><div></div></div>
      <h2 class="kit-prompt">${down ? `Countdown ab ${target} – tippe genau bei <b class="gold">0</b>!` : `Stoppe bei <b class="gold">${fmt(target)} s</b>`}</h2>
      <div class="tm-clock">${down ? fmt(target) : '0,00'}</div>
      <button class="tm-btn">START</button>
      <p class="muted tm-note">${visible ? `Die Uhr verschwindet nach ${visible} s.` : 'Die Uhr ist unsichtbar – im Kopf zählen!'}</p>
    </div>`);
    const clock = wrap.querySelector('.tm-clock');
    const btn = wrap.querySelector('.tm-btn');
    let t0 = null;
    let raf = 0;
    let done = false;

    const frame = () => {
      const s = (performance.now() - t0) / 1000;
      if (s < visible) clock.textContent = fmt(down ? target - s : s);
      else if (!clock.classList.contains('hidden')) {
        clock.classList.add('hidden');
        clock.textContent = '🙈';
      }
      raf = requestAnimationFrame(frame);
    };

    const note = wrap.querySelector('.tm-note');
    const noteText = note.textContent;
    const MIN_S = 0.5; // Doppeltipp auf START soll nicht sofort stoppen
    const maxS = target * 4 + 5;

    const reset = (msg) => {
      cancelAnimationFrame(raf);
      t0 = null;
      btn.textContent = 'START';
      btn.classList.remove('running');
      clock.classList.remove('hidden');
      clock.textContent = down ? fmt(target) : '0,00';
      note.textContent = msg ?? noteText;
    };

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (done) return;
      if (t0 === null) {
        t0 = performance.now();
        btn.textContent = 'STOPP';
        btn.classList.add('running');
        note.textContent = visible ? noteText : 'Läuft … im Kopf zählen!';
        if (!visible) {
          clock.classList.add('hidden');
          clock.textContent = '🙈';
        }
        raf = requestAnimationFrame(frame);
        api.attention([20]);
        // TV gibt ab jetzt genug Zeit bis zum Rundenende
        api.game({ action: 'started', round: d.round });
        return;
      }
      const s = (performance.now() - t0) / 1000;
      if (s < MIN_S) return;
      if (s > maxS) return reset('Viel zu spät 😅 – nochmal START!');
      done = true;
      cancelAnimationFrame(raf);
      btn.disabled = true;
      btn.classList.remove('running');
      btn.textContent = 'Gestoppt ✓';
      clock.classList.remove('hidden');
      clock.textContent = '⏱️';
      note.textContent = 'Wie genau? Die Auflösung kommt auf dem Fernseher.';
      api.attention([60]);
      remember(d, '⏱️ gestoppt'); // die gemessene Zeit verrät erst der TV
      api.game({ action: 'answer', round: d.round, value: Math.round(s * 1000) / 1000 });
    });
    el.append(wrap);
    api.attention([40]);
    const live = liveInput(wrap, d, { destroy: () => cancelAnimationFrame(raf) });
    return {
      ...live,
      // Der TV fragt nach dieser Runde, obwohl wir gestoppt haben → Antwort ging verloren: neu aufbauen
      update: (next) => (done ? false : live.update(next)),
      // Pause: der TV verwirft Eingaben, die Messung wäre ohnehin wertlos → Uhr zurücksetzen
      paused(on) {
        if (on && t0 !== null && !done) reset('Pause – danach nochmal START.');
      },
    };
  },
};
