// Bleigießen – Handy: Figur ansehen und deuten.
import { esc, h, personOf } from '../../phone/ui.js';
import { liveInput, header, remember, promptHtml } from '../../phone/kit.js';
import { icon } from '../../shared/icons.js';
import { shapeSvg } from './shape.js';
import { genitive } from './logic.js';

const IDEAS = [
  'Ein Hirsch mit Rückenschmerzen – mehr Sport!',
  'Ein Schwan im Lockdown – endlich Urlaub',
  'Ein Dackel auf Diät – weniger Chips',
  'Ein Drache mit Schluckauf – Beförderung',
];

export const views = {
  'blei.write'(el, d, api) {
    const idea = IDEAS[Math.floor((d.round ?? 0) / 2) % IDEAS.length];
    // Name der Person, deren Figur es ist, in ihrer Spielerfarbe (unterstrichen – auf Papier lesbar)
    const owner = personOf({ name: String(d.owner ?? '') });
    const ask = d.mine ? 'Deine Figur! Was bedeutet sie für <b>dein</b> Jahr?'
      : `Was bedeutet die Figur für <b class="blei-owner" style="--pc:${esc(owner.color ?? 'var(--ga)')}">${esc(genitive(String(d.owner ?? '')))}</b> Jahr?`;
    const wrap = h(`<div class="kit blei-phone">${header(d)}<div class="timerbar"><div></div></div>
      <div class="blei-top"><div class="blei-phone-fig"><span class="blei-turn">${icon('refresh')}drehen</span>${shapeSvg(d.seed, { size: 220 })}</div>
      ${promptHtml('', { html: ask })}</div>
      ${d.duo ? `<p class="blei-tip">${icon('star')}<span>Zu zweit: Schreib so, dass man dich fürs Orakel hält – dann kriegst du die Punkte.</span></p>` : ''}
      <label class="blei-note"><span class="sr">Deine Deutung</span><textarea id="t" rows="3" maxlength="${d.maxLength ?? 90}" placeholder="z. B. ${esc(idea)}"></textarea>
        <span class="blei-count"><span id="n">0</span>/${d.maxLength ?? 90}</span></label>
      <p class="blei-err" role="alert" hidden>${icon('cross')}<span>Schreib erst eine Deutung – mindestens 3 Zeichen.</span></p>
      <button id="s" class="kit-send">Deutung abgeben</button></div>`);
    const figure = wrap.querySelector('.blei-phone-fig');
    const metal = figure.querySelector('.blei-svg');
    let angle = 0;
    let start;
    figure.style.touchAction = 'pan-y';
    figure.onpointerdown = e => {
      start = e.clientX - angle;
      figure.setPointerCapture(e.pointerId);
    };
    figure.onpointermove = e => {
      if (!figure.hasPointerCapture(e.pointerId)) return;
      angle = e.clientX - start;
      metal.style.transform = `rotate(${angle}deg)`;
    };
    const input = wrap.querySelector('#t');
    const n = wrap.querySelector('#n');
    const btn = wrap.querySelector('#s');
    const err = wrap.querySelector('.blei-err');
    // Entwurf: übersteht Neuladen und zählt auch, wenn die Zeit abläuft
    const key = `blei-draft-${d.seed}`;
    try { input.value = sessionStorage.getItem(key) ?? ''; } catch { /* egal */ }
    n.textContent = String(input.value.length);
    let draftTimer = 0;
    let lastDraft = 0;
    let sentValue = null;
    const sendDraft = () => {
      clearTimeout(draftTimer);
      draftTimer = 0;
      if (input.value === sentValue) return;
      sentValue = input.value;
      lastDraft = Date.now();
      api.game({ action: 'draft', round: d.round, value: input.value });
    };
    if (input.value) sendDraft();
    // Tastatur offen: Figur rückt neben die Frage (CSS :focus-within), Feld und Zähler über den Abgabeknopf holen
    const reveal = () => { if (document.activeElement === input) wrap.scrollTop = wrap.scrollHeight; };
    input.addEventListener('focus', () => setTimeout(reveal, 60));
    const vv = window.visualViewport;
    vv?.addEventListener('resize', reveal);
    input.addEventListener('input', () => {
      n.textContent = String(input.value.length);
      err.hidden = true;
      input.classList.remove('shake');
      try { sessionStorage.setItem(key, input.value); } catch { /* egal */ }
      // gedrosselt statt entprellt: auch wer bis zum Schluss durchtippt, hat einen frischen Entwurf beim TV
      if (!draftTimer) draftTimer = setTimeout(sendDraft, Math.max(0, 500 - (Date.now() - lastDraft)));
    });
    let sent = false;
    btn.onclick = () => {
      const value = input.value.replace(/\s+/g, ' ').trim();
      if (value.length < 3) {
        input.classList.remove('shake');
        void input.offsetWidth;
        input.classList.add('shake');
        err.hidden = false;
        return input.focus();
      }
      clearTimeout(draftTimer);
      draftTimer = 0;
      sent = true;
      remember(d, value);
      wrap.querySelectorAll('button, textarea').forEach((x) => { x.disabled = true; });
      btn.innerHTML = `${icon('check')} Abgeschickt`;
      api.game({ action: 'answer', round: d.round, value });
    };
    el.append(wrap);
    api.attention([40]);
    const live = liveInput(wrap, d, { destroy: () => { if (!sent) sendDraft(); clearTimeout(draftTimer); vv?.removeEventListener('resize', reveal); } });
    return {
      ...live,
      update(next) {
        if (!live.update(next)) return false;
        // TV fragt erneut nach dieser Runde, obwohl abgeschickt → ging verloren (Pause/Funkloch): wieder freigeben
        if (sent) {
          sent = false;
          wrap.querySelectorAll('button, textarea').forEach((x) => { x.disabled = false; });
          btn.textContent = 'Deutung abgeben';
        }
        return true;
      },
    };
  },
};
