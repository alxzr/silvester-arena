// Allgemeine Handy-Ansichten für Rundenspiele (siehe web/games/kit/rounds.js).
import { puzzleArt } from '../games/emoji/art.js';
//   kit.wait    { emoji, title, text, score }
//   kit.choice  { prompt, choices: [{value,label,color?}], remaining, total }
//   kit.number  { prompt, unit, remaining, total }
//   kit.text    { prompt, placeholder, multi, remaining, total }   (multi: mehrere Versuche, Feedback-Events)
//   kit.result  { gained, text, score }
import { esc, h, countdown } from './ui.js';

function header(d, extra = '') {
  return `<div class="kit-head"><span>${d.label ? esc(d.label) : `Runde ${d.round + 1}/${d.rounds}`}${extra}</span><span class="kit-secs"></span><span>Punkte: <b class="gold kit-score">${d.score}</b></span></div>`;
}

function timer(wrap, d) {
  const bar = wrap.querySelector('.timerbar');
  const secs = wrap.querySelector('.kit-secs');
  if (!bar || !d.total) return () => {};
  return countdown(d.remaining, d.total, (left, frac) => {
    bar.firstElementChild.style.transform = `scaleX(${Math.max(0, Math.min(1, frac))})`;
    bar.classList.toggle('low', left < 5000);
    if (secs) {
      secs.textContent = `⏱ ${Math.ceil(left / 1000)} s`;
      secs.classList.toggle('low', left < 5000);
    }
  });
}

/** Zuletzt abgeschickte Antwort – die Warteansicht zeigt sie als Bestätigung. */
let lastSent = null;
// Rundennummern wiederholen sich von Spiel zu Spiel (Party-Mix) → Spiel (theme) und Rundenzahl gehören zum Schlüssel
const sentKey = (d) => `${d.theme ?? ''}|${d.round}/${d.rounds}`;
export function remember(d, label) {
  lastSent = { key: sentKey(d), label: String(label ?? '') };
}

const CONFETTI = ['#ffcc33', '#ff5fa2', '#5ab0ff', '#7be35a', '#ff8a3d'];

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
function submit(api, d, value, wrap, label = value) {
  wrap.dataset.sent = '1';
  wrap.classList.add('sent');
  remember(d, label);
  wrap.querySelectorAll('button, input').forEach((x) => { x.disabled = true; });
  api.game({ action: 'answer', round: d.round, value });
}

export const views = {
  'kit.wait'(el, d) {
    const kind = d.kind ?? '';
    if (kind === 'intro') lastSent = null; // neue Runde: alte Antwort gilt nicht mehr
    const mine = kind === 'sent' && lastSent?.key === sentKey(d) ? lastSent.label : '';
    const icon = kind === 'sent'
      ? '<div class="kw-check"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="23"/><path d="M15 27.5l7.5 7.5 15-16"/></svg></div>'
      : `<div class="big-emoji ${kind === 'reveal' ? 'kw-drum' : 'pulse'}">${d.emoji ?? '⏳'}</div>`;
    const box = h(`<div class="center kw ${kind ? `kw-${kind}` : ''}">${header(d)}${icon}
      <h1>${esc(d.title ?? '')}</h1>
      ${mine ? `<div class="kw-mine"><span>Deine Antwort</span><b>${esc(mine)}</b></div>` : ''}
      <p class="muted">${esc(d.text ?? '')}</p></div>`);
    el.append(box);
    // Gleiche Warteansicht nochmal (Sync-Welle) → nur Punkte auffrischen, Animation nicht neu starten
    return {
      update(next) {
        if (next.round !== d.round || next.title !== d.title || next.kind !== d.kind) return false;
        const sc = box.querySelector('.kit-score');
        if (sc) sc.textContent = next.score;
        return true;
      },
    };
  },

  'kit.choice'(el, d, api) {
    const wrap = h(`<div class="kit">${header(d)}<div class="timerbar"><div></div></div>
      <h2 class="kit-prompt">${esc(d.prompt ?? '')}</h2><div class="kit-choices"></div></div>`);
    const box = wrap.querySelector('.kit-choices');
    if ((d.choices?.length ?? 0) > 4) box.classList.add('many');
    for (const c of d.choices ?? []) {
      const initial = esc(String(c.label ?? '?').trim()[0]?.toUpperCase() ?? '?');
      const b = h(`<button class="kit-choice ${c.color ? 'has-av' : ''}">${c.color ? `<span class="kc-av" style="background:${c.color}">${initial}</span>` : ''}<span class="kc-l">${esc(c.label)}</span></button>`);
      b.onclick = () => {
        b.classList.add('picked');
        submit(api, d, c.value, wrap, c.label);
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
      <div class="kit-display"><span class="num">0</span><span class="caret"></span><span class="unit">${esc(d.unit ?? '')}</span></div>
      <div class="kit-keys"></div></div>`);
    const num = wrap.querySelector('.num');
    let send;
    const show = () => {
      if (send && !wrap.dataset.sent) send.disabled = !text;
      if (!text) { num.textContent = '0'; num.classList.add('empty'); return; }
      num.classList.remove('empty');
      const [int, dec] = text.split(',');
      num.textContent = (d.decimals === false ? int : Number(int || 0).toLocaleString('de-DE')) + (dec !== undefined ? `,${dec}` : '');
    };
    const keys = wrap.querySelector('.kit-keys');
    send = h('<button class="kit-send">Abschicken</button>');
    for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', '⌫']) {
      const b = h(`<button class="secondary">${k}</button>`);
      b.onclick = () => {
        if (k === '⌫') text = text.slice(0, -1);
        else if (k === ',') { if (d.decimals !== false && !text.includes(',')) text = (text || '0') + ','; }
        else if (text.replace(',', '').length < 12) text = text === '0' ? k : text + k;
        show();
        num.classList.remove('tap');
        void num.offsetWidth;
        num.classList.add('tap');
      };
      keys.append(b);
    }
    send.onclick = () => {
      if (!text) return;
      const value = Number(text.replace(',', '.'));
      if (!Number.isFinite(value)) return;
      submit(api, d, value, wrap, `${num.textContent}${d.unit ? ` ${d.unit}` : ''}`);
      send.textContent = 'Abgeschickt ✓';
    };
    wrap.append(send);
    show();
    el.append(wrap);
    api.attention([40]);
    return liveInput(wrap, d);
  },

  'kit.text'(el, d, api) {
    const wrap = h(`<div class="kit">${header(d)}<div class="timerbar"><div></div></div>
      <h2 class="kit-prompt">${d.puzzle ? (puzzleArt(d.puzzle) || esc(d.puzzle)) + ' · ' : ''}${esc(d.prompt ?? '')}</h2>
      <div class="row kit-input"><input type="text" id="t" maxlength="${d.maxLength ?? 40}" placeholder="${esc(d.placeholder ?? 'Deine Antwort')}" autocomplete="off" autocorrect="off" enterkeyhint="send"><button id="s" aria-label="Abschicken">➤</button></div>
      <div class="feedback" id="fb"></div></div>`);
    const input = wrap.querySelector('#t');
    const fb = wrap.querySelector('#fb');
    const pending = new Map(); // seq → Zeile, damit Rückmeldungen zum richtigen Versuch passen
    let seq = 0;
    const go = () => {
      if (document.body.classList.contains('is-paused')) return;
      const value = input.value.trim();
      if (!value) return input.focus();
      remember(d, value);
      if (d.multi) {
        seq++;
        api.game({ action: 'answer', round: d.round, value, seq });
        input.value = '';
        const line = h(`<div class="wrong pending">${esc(value)} …</div>`);
        line.dataset.v = value;
        pending.set(seq, line);
        fb.prepend(line);
      } else submit(api, d, value, wrap);
    };
    wrap.querySelector('#s').onclick = go;
    input.addEventListener('animationend', () => input.classList.remove('shake'));
    input.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    el.append(wrap);
    api.attention([40]);
    setTimeout(() => input.focus(), 50);
    return liveInput(wrap, d, {
      event(msg) {
        if (msg.kind !== 'feedback') return;
        const line = pending.get(msg.seq);
        pending.delete(msg.seq);
        const near = /nah|dran/i.test(msg.text ?? '');
        if (line) {
          line.textContent = `${line.dataset.v} – ${msg.text}`;
          line.classList.remove('pending');
          line.classList.toggle('near', near);
        } else fb.prepend(h(`<div class="wrong ${near ? 'near' : ''}">${esc(msg.text)}</div>`));
        input.classList.remove('shake');
        void input.offsetWidth;
        input.classList.add('shake');
      },
    });
  },

  'kit.result'(el, d) {
    const win = d.gained > 0;
    const confetti = win
      ? `<div class="kr-confetti">${Array.from({ length: 14 }, (_, i) => `<i style="--a:${i * (360 / 14)}deg;--c:${CONFETTI[i % CONFETTI.length]};--r:${70 + (i % 3) * 22}px"></i>`).join('')}</div>`
      : '';
    el.append(h(`<div class="center kr ${win ? 'win' : 'zero'}">${header(d)}
      <div class="kr-badge">${confetti}<span class="kr-emoji">${win ? '🎉' : '🙃'}</span></div>
      <h1 class="kr-title">${win ? `<span class="gold kr-pts">+${d.gained}</span> ${d.gained === 1 ? 'Punkt' : 'Punkte'}` : 'Keine Punkte'}</h1>
      ${d.text ? `<p class="kr-text">${esc(d.text)}</p>` : ''}
      <div class="kr-total">Gesamt <b>${d.score}</b></div>
      <p class="muted">Schau auf den Fernseher.</p></div>`));
  },
};
