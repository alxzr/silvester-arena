// Allgemeine Handy-Ansichten für Rundenspiele (siehe web/games/kit/rounds.js).
//   kit.wait    { emoji, title, text, score }
//   kit.choice  { prompt, choices: [{value,label,color?}], remaining, total }
//   kit.number  { prompt, unit, remaining, total }
//   kit.text    { prompt, placeholder, multi, remaining, total }   (multi: mehrere Versuche, Feedback-Events)
//   kit.result  { gained, text, score }
import { esc, h, countdown } from './ui.js';

function header(d, extra = '') {
  return `<div class="kit-head"><span>${d.label ? esc(d.label) : `Runde ${d.round + 1}/${d.rounds}`}${extra}</span><span>Punkte: <b class="gold kit-score">${d.score}</b></span></div>`;
}

function timer(wrap, d) {
  const bar = wrap.querySelector('.timerbar');
  if (!bar || !d.total) return () => {};
  return countdown(d.remaining, d.total, (left, frac) => {
    bar.firstElementChild.style.width = `${Math.min(1, frac) * 100}%`;
    bar.classList.toggle('low', left < 5000);
  });
}

/**
 * Lebenszyklus einer Eingabe-Ansicht: Kommt dieselbe Ansicht für dieselbe Runde erneut
 * (Sync nach Pause, Reconnect eines anderen Spielers …), bleibt die Eingabe erhalten –
 * nur Timer und Punkte werden aufgefrischt. update() → false heißt: neu aufbauen.
 */
export { header };

export function liveInput(wrap, d, extra = {}) {
  let stop = timer(wrap, d);
  return {
    ...extra,
    destroy() {
      stop();
      extra.destroy?.();
    },
    update(next) {
      if (next.round !== d.round) return false;
      // abgeschickt, aber der TV fragt weiter → Antwort ging verloren: frisch aufbauen
      if (wrap.dataset.sent) return false;
      stop();
      stop = timer(wrap, next);
      const sc = wrap.querySelector('.kit-score');
      if (sc) sc.textContent = next.score;
      return true;
    },
  };
}

/** Antwort senden; Knöpfe sperren, bis der TV die nächste Ansicht schickt. */
function submit(api, d, value, wrap) {
  wrap.dataset.sent = '1';
  wrap.querySelectorAll('button, input').forEach((x) => { x.disabled = true; });
  api.game({ action: 'answer', round: d.round, value });
}

export const views = {
  'kit.wait'(el, d) {
    el.append(h(`<div class="center">${header(d)}<div class="big-emoji pulse">${d.emoji ?? '⏳'}</div>
      <h1>${esc(d.title ?? '')}</h1><p class="muted">${esc(d.text ?? '')}</p></div>`));
  },

  'kit.choice'(el, d, api) {
    const wrap = h(`<div class="kit">${header(d)}<div class="timerbar"><div></div></div>
      <h2 class="kit-prompt">${esc(d.prompt ?? '')}</h2><div class="kit-choices"></div></div>`);
    const box = wrap.querySelector('.kit-choices');
    if ((d.choices?.length ?? 0) > 4) box.classList.add('many');
    for (const c of d.choices ?? []) {
      const b = h(`<button class="kit-choice">${c.color ? `<span class="dot" style="background:${c.color}"></span>` : ''}${esc(c.label)}</button>`);
      b.onclick = () => {
        b.classList.add('picked');
        submit(api, d, c.value, wrap);
      };
      box.append(b);
    }
    el.append(wrap);
    api.attention([40]);
    return liveInput(wrap, d);
  },

  'kit.number'(el, d, api) {
    let text = '';
    const wrap = h(`<div class="kit">${header(d)}<div class="timerbar"><div></div></div>
      <h2 class="kit-prompt">${esc(d.prompt ?? '')}</h2>
      <div class="kit-display"><span class="num">0</span><span class="unit">${esc(d.unit ?? '')}</span></div>
      <div class="kit-keys"></div></div>`);
    const num = wrap.querySelector('.num');
    const show = () => {
      if (!text) { num.textContent = '0'; num.classList.add('empty'); return; }
      num.classList.remove('empty');
      const [int, dec] = text.split(',');
      num.textContent = (d.decimals === false ? int : Number(int || 0).toLocaleString('de-DE')) + (dec !== undefined ? `,${dec}` : '');
    };
    const keys = wrap.querySelector('.kit-keys');
    const send = h('<button class="kit-send">Abschicken</button>');
    for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', '⌫']) {
      const b = h(`<button class="secondary">${k}</button>`);
      b.onclick = () => {
        if (k === '⌫') text = text.slice(0, -1);
        else if (k === ',') { if (d.decimals !== false && !text.includes(',')) text = (text || '0') + ','; }
        else if (text.replace(',', '').length < 12) text = text === '0' ? k : text + k;
        show();
      };
      keys.append(b);
    }
    send.onclick = () => {
      if (!text) return;
      const value = Number(text.replace(',', '.'));
      if (!Number.isFinite(value)) return;
      submit(api, d, value, wrap);
    };
    wrap.append(send);
    show();
    el.append(wrap);
    api.attention([40]);
    return liveInput(wrap, d);
  },

  'kit.text'(el, d, api) {
    const wrap = h(`<div class="kit">${header(d)}<div class="timerbar"><div></div></div>
      <h2 class="kit-prompt">${esc(d.prompt ?? '')}</h2>
      <div class="row"><input type="text" id="t" maxlength="${d.maxLength ?? 40}" placeholder="${esc(d.placeholder ?? 'Deine Antwort')}" autocomplete="off" autocorrect="off" enterkeyhint="send"><button id="s">➤</button></div>
      <div class="feedback" id="fb"></div></div>`);
    const input = wrap.querySelector('#t');
    const fb = wrap.querySelector('#fb');
    const pending = new Map(); // seq → Zeile, damit Rückmeldungen zum richtigen Versuch passen
    let seq = 0;
    const go = () => {
      if (document.body.classList.contains('is-paused')) return;
      const value = input.value.trim();
      if (!value) return input.focus();
      if (d.multi) {
        seq++;
        api.game({ action: 'answer', round: d.round, value, seq });
        input.value = '';
        const line = h(`<div class="wrong">${esc(value)} …</div>`);
        line.dataset.v = value;
        pending.set(seq, line);
        fb.prepend(line);
      } else submit(api, d, value, wrap);
    };
    wrap.querySelector('#s').onclick = go;
    input.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    el.append(wrap);
    api.attention([40]);
    setTimeout(() => input.focus(), 50);
    return liveInput(wrap, d, {
      event(msg) {
        if (msg.kind !== 'feedback') return;
        const line = pending.get(msg.seq);
        pending.delete(msg.seq);
        if (line) line.textContent = `${line.dataset.v} – ${msg.text}`;
        else fb.prepend(h(`<div class="wrong">${esc(msg.text)}</div>`));
        input.classList.remove('shake');
        void input.offsetWidth;
        input.classList.add('shake');
      },
    });
  },

  'kit.result'(el, d) {
    el.append(h(`<div class="center">${header(d)}
      <div class="big-emoji">${d.gained > 0 ? '🎉' : '🙃'}</div>
      <h1>${d.gained > 0 ? `<span class="gold">+${d.gained}</span> ${d.gained === 1 ? 'Punkt' : 'Punkte'}` : 'Keine Punkte'}</h1>
      ${d.text ? `<p class="muted" style="font-size:18px">${esc(d.text)}</p>` : ''}
      <p class="muted">Schau auf den Fernseher.</p></div>`));
  },
};
