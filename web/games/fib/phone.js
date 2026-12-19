// Flunkerfakten – Handy: WAHR oder GELOGEN tippen, Einsatz wählen, abgeben; danach persönliches Ergebnis.
import { esc, h } from '../../phone/ui.js';
import { liveInput, header, remember } from '../../phone/kit.js';

const BET = {
  safe: { icon: '🛡️', label: 'vorsichtig', pts: 'richtig +1 · falsch 0' },
  sure: { icon: '🔥', label: 'sicher', pts: 'richtig +3 · falsch −1' },
};
const word = (t) => (t ? 'WAHR' : 'GELOGEN');

export const views = {
  'fib.answer'(el, d, api) {
    let pick = null;
    let bet = 'safe';
    const wrap = h(`<div class="kit fib">
      ${header(d)}
      <div class="timerbar"><div></div></div>
      ${d.cat ? `<div class="fib-pcat">${esc(d.cat)}</div>` : ''}
      <p class="fib-stmt">${esc(d.statement ?? '')}</p>
      <div class="fib-picks">
        <button class="fib-btn w" data-pick="1"><span class="ic">✅</span>WAHR</button>
        <button class="fib-btn l" data-pick="0"><span class="ic">🤥</span>GELOGEN</button>
      </div>
      <div class="fib-bets" role="radiogroup" aria-label="Einsatz">
        ${Object.entries(BET).map(([k, b]) => `<button class="fib-bet-opt ${k}" data-bet="${k}" role="radio"><b>${b.icon} ${b.label}</b><small>${b.pts}</small></button>`).join('')}
      </div>
      <button class="kit-send fib-send" disabled>Tipp abgeben</button>
    </div>`);
    const send = wrap.querySelector('.fib-send');
    const refresh = () => {
      wrap.querySelectorAll('.fib-btn').forEach((b) => b.classList.toggle('on', pick !== null && (b.dataset.pick === '1') === pick));
      wrap.querySelectorAll('.fib-bet-opt').forEach((b) => {
        b.classList.toggle('on', b.dataset.bet === bet);
        b.setAttribute('aria-checked', String(b.dataset.bet === bet));
      });
      send.disabled = pick === null;
      send.textContent = pick === null ? 'Erst WAHR oder GELOGEN wählen' : 'Tipp abgeben';
    };
    wrap.querySelectorAll('.fib-btn').forEach((b) => {
      b.onclick = () => {
        pick = b.dataset.pick === '1';
        api.attention?.([15]);
        refresh();
      };
    });
    wrap.querySelectorAll('.fib-bet-opt').forEach((b) => {
      b.onclick = () => { bet = b.dataset.bet; refresh(); };
    });
    send.onclick = () => {
      if (pick === null || wrap.dataset.sent) return;
      wrap.dataset.sent = '1'; // geht die Antwort verloren, baut liveInput die Ansicht neu auf
      wrap.classList.add('sent');
      wrap.querySelectorAll('button').forEach((x) => { x.disabled = true; });
      send.textContent = 'Abgegeben ✓';
      remember(d, `${word(pick)} · ${BET[bet].icon} ${BET[bet].label}`);
      api.game({ action: 'answer', round: d.round, value: { pick, bet } });
    };
    refresh();
    el.append(wrap);
    api.attention([40]);
    return liveInput(wrap, d);
  },

  'fib.result'(el, d) {
    const tip = d.tip;
    const g = Number(d.gained) || 0;
    const head = !tip ? 'Kein Tipp abgegeben' : tip.ok ? 'Richtig!' : 'Reingefallen!';
    const pts = g > 0 ? `+${g}` : g < 0 ? `−${-g}` : '±0';
    const mine = tip ? `Dein Tipp: <b>${word(tip.pick)}</b> · ${BET[tip.bet]?.icon ?? ''} ${BET[tip.bet]?.label ?? ''}` : 'Die Zeit ist abgelaufen.';
    el.append(h(`<div class="center fib-res ${!tip ? 'none' : tip.ok ? 'ok' : 'bad'}">${header(d)}
      <div class="fib-rstamp ${d.truth ? 'w' : 'l'}"><span>${word(d.truth)}</span></div>
      <h1 class="fib-rhead">${head}</h1>
      <p class="fib-rmine">${mine}</p>
      <div class="fib-rpts ${g > 0 ? 'plus' : g < 0 ? 'minus' : 'zero'}">${pts} <small>${Math.abs(g) === 1 ? 'Punkt' : 'Punkte'}</small></div>
      ${tip?.fast ? '<p class="fib-rfast">⚡ Am schnellsten richtig: +1 Tempo-Bonus</p>' : ''}
      ${d.text ? `<p class="kr-text">${d.truth ? '💡' : '🔎'} ${esc(d.text)}</p>` : ''}
      <div class="kr-total">Gesamt <b>${d.score}</b></div>
    </div>`));
  },
};
