// Hand aufs Herz – Handy-Ansicht: geheime Ja/Nein-Antwort + Tipp, wie viele Ja sagen.
import { esc, h } from '../../phone/ui.js';
import { liveInput, header, remember } from '../../phone/kit.js';
import { icon } from '../../shared/icons.js';

export const views = {
  'confess.answer'(el, d, api) {
    const n = Math.max(1, Math.min(8, Number(d.n) || 1));
    let self = null;
    let guess = null;
    const wrap = h(`<div class="kit cf">
      ${header(d)}
      <div class="timerbar"><div></div></div>
      <div class="kit-q cf-q ${String(d.statement ?? '').length > 100 ? 'long' : ''}${d.double ? ' x2' : ''}"><i class="kq-tape" aria-hidden="true"></i>${d.double ? '<span class="cf-x2" title="doppelte Punkte">×2</span>' : ''}<p class="kit-prompt cf-stmt">${esc(d.statement ?? '')}</p></div>
      <section class="cf-step">
        <div class="kit-step"><i>1</i>Deine Antwort</div>
        <p class="cf-secret">${icon('lock')} Geheim – nur die Summe wird gezeigt.</p>
        <div class="cf-yn">
          <button class="cf-opt" data-self="1">${icon('handYes')}<span><b>Ja</b>Hab ich schon gemacht</span></button>
          <button class="cf-opt" data-self="0">${icon('handNo')}<span><b>Nein</b>Noch nie</span></button>
        </div>
      </section>
      <section class="cf-step">
        <div class="kit-step"><i>2</i>Deine Schätzung</div>
        <p>Wie viele von uns sagen Ja?</p>
        <div class="cf-guess" style="--cols:${n + 1}"></div>
      </section>
      <button class="kit-send cf-send" disabled></button>
    </div>`);
    const send = wrap.querySelector('.cf-send');
    const refresh = () => {
      wrap.querySelectorAll('.cf-opt').forEach((b) => b.classList.toggle('on', self !== null && (b.dataset.self === '1') === self));
      wrap.querySelectorAll('.cf-g').forEach((b) => b.classList.toggle('on', Number(b.dataset.g) === guess));
      send.disabled = self === null || guess === null;
      send.innerHTML = self === null ? `${icon('lock')} Erst Schritt 1` : guess === null ? `${icon('lock')} Erst Schritt 2` : 'Abschicken';
    };
    wrap.querySelectorAll('.cf-opt').forEach((b) => {
      b.onclick = () => { self = b.dataset.self === '1'; refresh(); };
    });
    const grid = wrap.querySelector('.cf-guess');
    for (let i = 0; i <= n; i++) {
      const b = h(`<button class="cf-g" data-g="${i}">${i}</button>`);
      b.onclick = () => { guess = i; refresh(); };
      grid.append(b);
    }
    send.onclick = () => {
      if (self === null || guess === null) return;
      wrap.dataset.sent = '1'; // geht die Antwort verloren, baut liveInput die Ansicht neu auf
      wrap.querySelectorAll('.cf-step').forEach((step) => step.remove());
      send.disabled = true;
      send.innerHTML = `${icon('check')} Abgeschickt`;
      remember(d, `Tipp: ${guess}× Ja`); // die eigene Ja/Nein-Antwort bleibt geheim, auch auf dem Warte-Bildschirm
      api.game({ action: 'answer', round: d.round, value: { self, guess } });
    };
    refresh();
    el.append(wrap);
    api.attention([40]);

    return liveInput(wrap, d);
  },
};
