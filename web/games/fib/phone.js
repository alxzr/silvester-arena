// Flunkerfakten – Handy: WAHR oder GELOGEN tippen, Einsatz wählen, abgeben; danach persönliches Ergebnis.
import { esc, h } from '../../phone/ui.js';
import { liveInput, header, remember, ART, plain, resultHtml } from '../../phone/kit.js';
import { icon } from '../../shared/icons.js';
import { BETS, FAST_BONUS } from './logic.js';

const art = { safe: ART.shield, sure: ART.flame };
const points = (n) => n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0';
const word = (t) => (t ? 'WAHR' : 'GELOGEN');

export const views = {
  'fib.answer'(el, d, api) {
    let pick = null;
    let bet = 'safe';
    const wrap = h(`<div class="kit fib">
      ${header(d)}
      <div class="timerbar"><div></div></div>
      <div class="fib-note ${String(d.statement ?? '').length > 100 ? 'long' : ''}"><i class="kq-tape" aria-hidden="true"></i>
        ${d.cat ? `<span class="fib-pcat">${esc(plain(d.cat))}</span>` : ''}
        <p class="fib-stmt">${esc(d.statement ?? '')}</p>
      </div>
      <div class="kit-step"><i>1</i>Wahr oder gelogen?</div>
      <div class="fib-picks">
        <button class="fib-btn w" data-pick="1"><span class="stamp good">${icon('check')}WAHR</span></button>
        <button class="fib-btn l" data-pick="0"><span class="stamp">${icon('cross')}GELOGEN</span></button>
      </div>
      <div class="kit-step"><i>2</i>Wie sicher bist du?</div>
      <div class="fib-bets" role="radiogroup" aria-label="Einsatz">
        ${Object.entries(BETS).map(([k, b]) => `<button class="fib-bet-opt ${k}" data-bet="${k}" role="radio">${art[k]}<b>${b.label}</b>
          <span class="fb-pts"><span><em>${points(b.right)}</em>richtig</span><span><em>${points(b.wrong)}</em>falsch</span></span></button>`).join('')}
      </div>
      <div class="fib-risk" aria-live="polite"></div>
      <button class="kit-send fib-send" disabled>Tipp abgeben</button>
    </div>`);
    const send = wrap.querySelector('.fib-send');
    const refresh = () => {
      wrap.querySelectorAll('.fib-btn').forEach((b) => {
        const selected = pick !== null && (b.dataset.pick === '1') === pick;
        b.classList.toggle('on', selected);
        b.setAttribute('aria-pressed', String(selected));
      });
      wrap.querySelectorAll('.fib-bet-opt').forEach((b) => {
        b.classList.toggle('on', b.dataset.bet === bet);
        b.setAttribute('aria-checked', String(b.dataset.bet === bet));
      });
      const { right, wrong, label } = BETS[bet];
      wrap.querySelector('.fib-risk').textContent = `${label} · richtig ${points(right)} · falsch ${points(wrong)}`;
      send.disabled = pick === null;
      send.innerHTML = pick === null ? `${icon('lock')} Erst WAHR oder GELOGEN` : 'Tipp abgeben';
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
      send.innerHTML = `${icon('check')} Abgegeben`;
      remember(d, `${word(pick)} · ${BETS[bet].label}`);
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
    const state = !tip ? 'none' : tip.ok ? 'ok' : 'bad';
    const head = !tip ? 'Kein Tipp abgegeben' : tip.ok ? 'Richtig!' : 'Reingefallen!';
    const summary = `<div class="fib-summary">
      <div>Dein Tipp<b>${tip ? word(tip.pick) : '–'}</b></div>
      <div>Richtig<b class="fib-rstamp">${word(d.truth)}</b></div>
      <div>Punkte<b class="fib-rpts">${g ? points(g) : '±0'}</b></div>
    </div>`;
    const text = tip ? { rows: [['Einsatz', BETS[tip.bet]?.label ?? '']] } : 'Die Zeit ist abgelaufen.';
    const extra = `${tip?.fast ? `<p class="fib-rfast">${icon('bolt')} Am schnellsten richtig: +${FAST_BONUS} Tempo-Bonus</p>` : ''}${d.text ? `<p class="kr-text fib-x">${esc(plain(d.text))}</p>` : ''}`;
    el.append(h(resultHtml(d, {
      cls: `fib-res ${state}`,
      title: head,
      titleCls: 'fib-rhead',
      pts: summary,
      text,
      extra,
    })));
  },
};
