// Hand aufs Herz – Handy-Ansicht: geheime Ja/Nein-Antwort + Tipp, wie viele Ja sagen.
import { esc, h } from '../../phone/ui.js';
import { liveInput, header, remember } from '../../phone/kit.js';

export const views = {
  'confess.answer'(el, d, api) {
    const n = Math.max(1, Math.min(8, Number(d.n) || 1));
    let self = null;
    let guess = null;
    const wrap = h(`<div class="kit cf">
      ${header(d, d.double ? ' · <span class="gold">🔥 ×2</span>' : '')}
      <div class="timerbar"><div></div></div>
      <p class="cf-stmt">${esc(d.statement ?? '')}</p>
      <div class="cf-step"><span class="cf-num">1</span>Hand aufs Herz – du?</div>
      <div class="cf-yn">
        <button class="cf-opt" data-self="1"><span class="ic">✋</span>Hab ich schon gemacht</button>
        <button class="cf-opt" data-self="0"><span class="ic">🙅</span>Noch nie</button>
      </div>
      <div class="cf-step"><span class="cf-num">2</span>Wie viele von euch sagen Ja?</div>
      <div class="cf-guess" style="--cols:${n + 1}"></div>
      <button class="kit-send cf-send" disabled>Abschicken</button>
      <p class="cf-secret">🔒 Deine Antwort sieht niemand – nur die Summe.</p>
    </div>`);
    const send = wrap.querySelector('.cf-send');
    const refresh = () => {
      wrap.querySelectorAll('.cf-opt').forEach((b) => b.classList.toggle('on', self !== null && (b.dataset.self === '1') === self));
      wrap.querySelectorAll('.cf-g').forEach((b) => b.classList.toggle('on', Number(b.dataset.g) === guess));
      send.disabled = self === null || guess === null;
    };
    wrap.querySelectorAll('.cf-opt').forEach((b) => {
      b.onclick = () => { self = b.dataset.self === '1'; refresh(); };
    });
    const grid = wrap.querySelector('.cf-guess');
    for (let i = 0; i <= n; i++) {
      const b = h(`<button class="cf-g secondary" data-g="${i}">${i}</button>`);
      b.onclick = () => { guess = i; refresh(); };
      grid.append(b);
    }
    send.onclick = () => {
      if (self === null || guess === null) return;
      wrap.dataset.sent = '1'; // geht die Antwort verloren, baut liveInput die Ansicht neu auf
      wrap.querySelectorAll('button').forEach((x) => { x.disabled = true; });
      send.textContent = 'Abgeschickt ✓';
      remember(d, `Tipp: ${guess}× Ja`); // die eigene Ja/Nein-Antwort bleibt geheim, auch auf dem Warte-Bildschirm
      api.game({ action: 'answer', round: d.round, value: { self, guess } });
    };
    el.append(wrap);
    api.attention([40]);

    return liveInput(wrap, d);
  },
};
