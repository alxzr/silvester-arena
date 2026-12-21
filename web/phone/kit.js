// Allgemeine Handy-Ansichten für Rundenspiele (siehe web/games/kit/rounds.js) und der Handy-Baukasten,
// den auch die spieleigenen Ansichten nutzen: header() = Statusleiste, liveInput() = Timer/Punkte,
// .kit-send = der eine Primärknopf (CSS hält ihn unten in der Ansicht), remember() = „Deine Antwort“.
//   kit.wait    { kind: intro|sent|reveal|idle, title, text, score, who?: [{id,name,color,done}] }
//   kit.choice  { prompt, choices: [{value,label,color?}], remaining, total }
//   kit.number  { prompt, unit, decimals?, remaining, total }
//   kit.text    { prompt, placeholder, multi, remaining, total }   (multi: mehrere Versuche, Feedback-Events)
//   kit.result  { gained, text: {rows, notes} oder Text, score }   (Aufbau: web/games/kit/result-lines.js)
import { badge, EMBLEM_IDS } from '../shared/art.js';
import { icon } from '../shared/icons.js';
import { esc, h, countdown, face, personOf } from './ui.js';

/** Spieltitel je ID – kommt aus Lobby, Regelkarte und den Spielansichten (d.game). */
export const gameTitles = new Map();

/** Wer bin ich (Name) – für „(du)“ und um sich in Listen zu finden. Setzt main.js. */
let myName = null;
export function setMyName(n) { myName = n ?? null; }

const roundText = (d) => (d.label ? String(d.label).replace(/\s*\/\s*/, '/') : `Runde ${(d.round ?? 0) + 1}/${d.rounds ?? '?'}`);

// Emoji-Orakel: die Twemoji-Grafiken (vendor/puzzle-art.js, ~740 KB) lädt das Handy erst, wenn das Spiel läuft –
// nicht bei jedem Öffnen der Seite. Bis sie da sind (oder wenn das Laden scheitert) stehen die System-Emoji da.
let puzzleArt = null;
let puzzleArtLoad = null;
export function loadPuzzleArt() {
  if (!puzzleArtLoad) {
    puzzleArtLoad = import('../games/emoji/art.js').then((m) => {
      puzzleArt = m.puzzleArt;
      return puzzleArt;
    }, (err) => {
      // nächstes Rätsel versucht es noch einmal (aktuelles Chromium holt ein fehlgeschlagenes Modul dabei neu –
      // geprüft; ob sehr alte WebViews das auch tun, steht in docs/geraete-test.md)
      puzzleArtLoad = null;
      throw err;
    });
  }
  return puzzleArtLoad;
}

/** Rätsel-Emoji: als Grafik, sobald geladen; sonst erst die System-Emoji, dann austauschen. */
function puzzleHtml(text) {
  return (puzzleArt && puzzleArt(text)) || esc(text);
}
function upgradePuzzle(box, text) {
  if (!box || puzzleArt) return;
  box.classList.add('loading');
  loadPuzzleArt().then((art) => {
    const html = art(text);
    if (html && box.isConnected) box.innerHTML = html;
  }).catch(() => { /* System-Emoji bleiben stehen */ }).finally(() => box.classList.remove('loading'));
}

/** Statusleiste im Spiel: Emblem · Spiel + Runde · Zeit-Kapsel · Punkte. Farbe des Spiels über --ga (phone.css). */
function header(d, extra = '') {
  const id = EMBLEM_IDS.includes(d.theme) ? d.theme : null;
  if (id === 'emoji') loadPuzzleArt().catch(() => {}); // schon vorab, damit das erste Rätsel gleich als Grafik kommt
  if (id && d.game) gameTitles.set(id, d.game);
  const title = d.game || (id && gameTitles.get(id)) || '';
  return `<div class="kit-head">${id ? `<span class="kh-em">${badge(id)}</span>` : ''}
    <span class="kh-round">${title ? `<small>${esc(title)}</small>` : ''}<b>${esc(roundText(d))}${extra}</b></span>
    <span class="kit-secs time-capsule" hidden><b></b><i></i></span>
    <span class="kh-pts"><small>Punkte</small><b class="kit-score tnum">${Number(d.score) || 0}</b></span></div>`;
}

function timer(wrap, d) {
  const bar = wrap.querySelector('.timerbar');
  const secs = wrap.querySelector('.kit-secs');
  if (!bar || !d.total) return () => {};
  if (secs) secs.hidden = false;
  return countdown(d.remaining, d.total, (left, frac) => {
    const f = Math.max(0, Math.min(1, frac));
    bar.firstElementChild.style.transform = `scaleX(${f})`;
    bar.classList.toggle('low', left < 5000);
    if (secs) {
      secs.firstElementChild.textContent = String(Math.ceil(left / 1000)); // wie die Kapsel am TV: nur die Zahl
      secs.style.setProperty('--p', String(f));
      secs.classList.toggle('warn', left < 10500 && left >= 5000);
      secs.classList.toggle('hot', left < 5000 && left > 0);
      secs.classList.toggle('low', left < 5000);
    }
  });
}

/** Zuletzt abgeschickte Antwort – die Warteansicht zeigt sie als Bestätigung. */
let lastSent = null;
// Rundennummern wiederholen sich von Spiel zu Spiel (Party-Mix) → Spiel (theme) und Rundenzahl gehören zum Schlüssel
const sentKey = (d) => `${d.theme ?? ''}|${d.round}/${d.rounds}`;
/**
 * Antwort merken (für „Deine Antwort“) und den Primärknopf der offenen Ansicht auf „gesendet“ stellen.
 * Alle Spiele rufen das beim endgültigen Abschicken auf.
 */
export function remember(d, label) {
  lastSent = { key: sentKey(d), label: String(label ?? '') };
  globalThis.document?.querySelector('#view .kit')?.classList.add('sent');
}

const CONFETTI = ['#FFD23F', '#FF5FA2', '#2ED3E6', '#B38CFF', '#FF7A3D'];
const confetti = (n = 14) => `<div class="kr-confetti" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i style="--a:${i * (360 / n)}deg;--c:${CONFETTI[i % CONFETTI.length]};--r:${70 + (i % 3) * 22}px"></i>`).join('')}</div>`;
export { header, confetti };

// ---------- Kleine Zeichnungen für Rundenspiele (Bastel-Stil: Papierfläche, Tintenrand, kein Verlauf) ----------
const INK = '#1B1630';
const PAPER = '#FFF4DC';
const IW = `stroke="${INK}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"`;
const svg = (name, body) => `<svg class="ico art-${name}" viewBox="0 0 64 64" aria-hidden="true">${body}</svg>`;
const THUMB = `<path d="M10 30h10v24H10z" fill="${PAPER}" ${IW}/><path d="M20 31l9-15c2-4 9-3 8 3l-2 9h14c4 0 7 3 6 7l-4 15c-1 3-3 5-7 5H20z" fill="currentColor" ${IW}/>`;
export const ART = {
  thumbUp: svg('thumbUp', THUMB),
  thumbDown: svg('thumbDown', `<g transform="rotate(180 32 34)">${THUMB}</g>`),
  lol: svg('lol', `<circle cx="32" cy="32" r="24" fill="#FFD23F" ${IW}/><path d="M19 26q4-5 8 0M37 26q4-5 8 0" fill="none" ${IW}/><path d="M20 36h24q-2 12-12 12t-12-12z" fill="${INK}" ${IW}/><path d="M12 30q-5 8 0 12q5-4 0-12zM52 30q-5 8 0 12q5-4 0-12z" fill="#2ED3E6" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`),
  flame: svg('flame', `<path d="M32 6c4 10 16 16 16 32a16 16 0 0 1-32 0c0-8 4-12 7-16 1 6 3 8 6 9-2-9 0-18 3-25z" fill="#FF7A3D" ${IW}/><path d="M32 34c3 4 7 6 7 11a7 7 0 0 1-14 0c0-4 4-6 7-11z" fill="#FFD23F" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`),
  shield: svg('shield', `<path d="M32 6l20 7v15c0 14-9 24-20 30C21 52 12 42 12 28V13z" fill="#2ED3E6" ${IW}/><path d="M23 32l6 6 12-13" fill="none" ${IW}/>`),
  cracker: svg('cracker', `<path d="M14 40l22-22 10 10-22 22z" fill="#E8473F" ${IW}/><path d="M22 32l10 10M28 26l10 10" stroke="${PAPER}" stroke-width="3"/><path d="M41 23c4-6 8-8 12-7" fill="none" ${IW}/><path d="M55 6l2 6 6 1-5 4 2 6-5-4-5 3 2-6-5-4h6z" fill="#FFD23F" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>`),
  bang: svg('bang', `<path d="M32 4l6 14 14-6-5 14 15 5-14 6 7 14-15-3-3 15-8-13-11 10 1-15-15-2 12-9-9-12 15 1z" fill="#FFD23F" ${IW}/><path d="M32 18l3 8 8-2-4 8 7 4-8 2 2 8-8-4-6 6-1-8-8-1 6-6-4-7 8 1z" fill="#E8473F"/>`),
  lock: icon('lock'),
};

// Texte vom TV enthalten keine Emoji als Grafik mehr (Zeichen kommen als SVG). Was jetzt noch an Emoji darin steht,
// haben Spieler getippt – das ist Inhalt und bleibt stehen.
/** Nur Text, Leerraum zusammengefasst (zum Anzeigen immer noch durch esc()). */
export const plain = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

/**
 * Frage als Papierkarte mit Klebestreifen in Spielfarbe. html = schon fertiges Markup (sonst wird text escaped).
 * „Wer von uns würde am ehesten …“ wird zur Zeile darüber, die eigentliche Frage groß.
 */
export function promptHtml(text, { html = null, kicker = '', cls = '' } = {}) {
  let k = kicker;
  let t = String(text ?? '');
  const m = /^(Wer von uns würde am ehesten)\s+(.+)$/s.exec(t);
  if (!k && !html && m) { k = `${m[1]}\u00a0…`; t = `…\u00a0${m[2]}`; }
  return `<div class="kit-q ${cls}"><i class="kq-tape" aria-hidden="true"></i>${k ? `<span class="kq-k">${esc(k)}</span>` : ''}<h2 class="kit-prompt">${html ?? esc(t)}</h2></div>`;
}

/**
 * Rundenergebnis vom TV (web/games/kit/result-lines.js): { rows: [[Bezeichnung, Wert]], notes: [Notiz] },
 * Notiz = Text oder Liste aus Text und { name, color }. Ein schlichter Text (älteres Spiel) wird ganz als Absatz
 * gezeigt – nichts wird an „:“ oder „·“ zerlegt, nichts geraten: gefärbt werden nur ausdrücklich markierte Namen.
 */
export function resultParts(text) {
  if (text && typeof text === 'object' && !Array.isArray(text)) {
    return { rows: (Array.isArray(text.rows) ? text.rows : []).filter((r) => Array.isArray(r) && r.length === 2), notes: Array.isArray(text.notes) ? text.notes : [] };
  }
  const t = plain(text);
  return { rows: [], notes: t ? [t] : [] };
}

/** Ein Teil einer Notiz: Text (Leerraum bleibt an den Rändern, damit „von “ + Name stimmt) oder markierter Name. */
const partHtml = (part) => (part && typeof part === 'object'
  ? `<b class="kr-name" style="--pc:${esc(part.color ?? 'var(--ink)')}">${esc(plain(part.name))}</b>`
  : esc(String(part ?? '').replace(/\s+/g, ' ')));
const partsHtml = (v) => (Array.isArray(v) ? v.map(partHtml).join('') : partHtml(v)).trim();

/** Papierkarte mit den Einzelheiten des Rundenergebnisses. */
export function resultCard(text, extra = '') {
  const { rows, notes } = resultParts(text);
  if (!rows.length && !notes.length && !extra) return '';
  // kurze Zurufe („am nächsten!“) als Randnotiz in Handschrift, alles andere als Absatz
  const short = (n) => typeof n === 'string' && n.length <= 24 && !/[.:]\s/.test(n);
  return `<div class="kr-card"><i class="kq-tape" aria-hidden="true"></i>
    ${rows.length ? `<dl class="kr-rows">${rows.map(([k, v]) => `<div><dt>${partsHtml(k)}</dt><dd>${partsHtml(v)}</dd></div>`).join('')}</dl>` : ''}
    ${notes.map((n) => (short(n) ? `<p class="kr-note hand">${partsHtml(n)}</p>` : `<p class="kr-text">${partsHtml(n)}</p>`)).join('')}
    ${extra}</div>`;
}

/** Rundenergebnis am Handy: großes Requisit (Sticker/Stempel), Urteil, Punkte, Einzelheiten, Gesamtstand. */
export function resultHtml(d, { cls = '', hero = '', title = '', titleCls = '', pts = '', text = '', extra = '' } = {}) {
  return `<div class="kit-page kr ${cls}">${header(d)}
    <div class="center kr-body">
      <div class="kr-hero">${hero}</div>
      ${title ? `<h1 class="kr-title ${titleCls}">${title}</h1>` : ''}
      ${pts}
      ${resultCard(text, extra)}
      <div class="kr-total">Gesamt <b class="tnum">${Number(d.score) || 0}</b></div>
    </div></div>`;
}

/**
 * Lebenszyklus einer Eingabe-Ansicht: Kommt dieselbe Ansicht für dieselbe Runde erneut
 * (Sync nach Pause, Reconnect eines anderen Spielers …), bleibt die Eingabe erhalten –
 * nur Timer und Punkte werden aufgefrischt. update() → false heißt: neu aufbauen.
 */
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
      // Spiele ohne data-sent (Bleigießen) geben ihre Eingabe selbst wieder frei → Knopf nicht mehr „gesendet“
      wrap.classList.remove('sent');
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
  remember(d, label);
  wrap.classList.add('sent');
  wrap.querySelectorAll('button, input').forEach((x) => { x.disabled = true; });
  api.game({ action: 'answer', round: d.round, value });
}

/** Wer hat abgegeben, wer überlegt noch – Avatar-Reihe der Warte-Karte (dieselben Wörter wie die Rampe am TV). */
function whoBlock(who = []) {
  if (!who.length) return '';
  const open = who.filter((p) => !p.done);
  const names = open.map((p) => `<b class="pname" style="--pc:${esc(personOf(p).color ?? 'var(--ink)')}">${esc(p.name)}</b>`);
  const line = !open.length ? 'Alle haben abgegeben!'
    : `Wir warten noch auf ${names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}` : names[0]}`;
  return `<div class="kw-who"><p>${line}</p><div class="kw-faces">${who.map((p) => `
    <span class="kw-p ${p.done ? 'done' : 'open'}">${face(p, 52)}${p.done ? `<span class="kw-tick">${icon('check')}</span>` : ''}
      <span class="kw-n">${esc(p.name)}</span><small>${p.done ? 'abgegeben' : 'überlegt …'}</small></span>`).join('')}</div></div>`;
}

export const views = {
  'kit.wait'(el, d) {
    const kind = d.kind ?? '';
    if (kind === 'intro') lastSent = null; // neue Runde: alte Antwort gilt nicht mehr
    const mine = kind === 'sent' && lastSent?.key === sentKey(d) ? lastSent.label : '';
    const emblem = EMBLEM_IDS.includes(d.theme) ? d.theme : null;
    const art = kind === 'sent'
      ? '<div class="kw-check"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="23"/><path d="M15 27.5l7.5 7.5 15-16"/></svg></div>'
      : kind === 'reveal'
        ? `<div class="kw-art kw-drum">${icon('drum')}</div>`
        : emblem
          ? `<div class="kw-emblem pulse">${badge(emblem)}</div>`
          : `<div class="kw-art pulse">${icon('clock')}</div>`;
    const box = h(`<div class="kit-page kw ${kind ? `kw-${kind}` : ''}">${header(d)}
      <div class="center kw-body">${art}
        <h1>${esc(d.title ?? '')}</h1>
        ${mine ? `<div class="kw-mine"><i class="kq-tape" aria-hidden="true"></i><span>Deine Antwort</span><b>${esc(mine)}</b></div>` : ''}
        <div class="kw-who-slot">${kind === 'sent' ? whoBlock(d.who) : ''}</div>
        <p class="muted kw-text">${kind === 'sent' || kind === 'reveal' ? icon('tv') : ''}${esc(d.text ?? '')}</p>
      </div></div>`);
    el.append(box);
    // Gleiche Warteansicht nochmal (Sync-Welle, jemand ist fertig geworden) → nur Punkte und Avatar-Reihe auffrischen
    return {
      update(next) {
        if (next.round !== d.round || next.title !== d.title || next.kind !== d.kind) return false;
        const sc = box.querySelector('.kit-score');
        if (sc) sc.textContent = next.score;
        if (next.kind === 'sent' && JSON.stringify(next.who ?? []) !== JSON.stringify(d.who ?? [])) {
          d = next;
          box.querySelector('.kw-who-slot').innerHTML = whoBlock(next.who);
        }
        return true;
      },
    };
  },

  'kit.choice'(el, d, api) {
    const list = d.choices ?? [];
    const people = list.length > 0 && list.length <= 4 && list.every((c) => c.color);
    const wrap = h(`<div class="kit kit-c">${header(d)}<div class="timerbar"><div></div></div>
      ${promptHtml(d.prompt)}<div class="kit-choices"></div>
      <p class="kit-hint muted">${people ? 'Geheim – ein Tipp genügt.' : 'Ein Tipp genügt – sofort abgeschickt.'}</p></div>`);
    const box = wrap.querySelector('.kit-choices');
    if (people) box.classList.add('faces', `n${list.length}`);
    else if (list.length > 4) box.classList.add('many');
    for (const c of list) {
      // Personen (Wer von uns): gemaltes Gesicht in ihrer Farbe statt Anfangsbuchstabe
      const label = String(c.label ?? '');
      const self = / \((ich|du)\)$/.exec(label);
      const name = self ? label.slice(0, self.index) : label;
      const pic = c.color ? `<span class="kc-photo">${face({ id: c.value, name, color: c.color }, people ? 76 : 44)}</span>` : '';
      // Personen: Name in ihrer Farbe, „(ich)“ klein; Deutungen „A: …“: Buchstabe als Marke
      const key = !c.color && /^([A-Z]):\s+(.+)$/s.exec(label);
      const text = c.color ? `${esc(name)}${self ? `<small> (${self[1]})</small>` : ''}` : key ? esc(key[2]) : esc(label);
      const b = h(`<button class="kit-choice ${c.color ? 'has-av' : ''} ${key ? 'has-key' : ''}" style="${c.color ? `--pc:${esc(c.color)}` : ''}">${pic}${key ? `<span class="kc-key">${key[1]}</span>` : ''}<span class="kc-l">${text}</span><span class="kc-check">${icon('check')}</span></button>`);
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
    const decimals = d.decimals !== false;
    const wrap = h(`<div class="kit kit-n">${header(d)}<div class="timerbar"><div></div></div>
      ${promptHtml(d.prompt)}
      <div class="kit-display"><span class="num">0</span><span class="caret"></span><span class="unit">${esc(d.unit ?? '')}</span></div>
      <div class="kit-keys"></div></div>`);
    const num = wrap.querySelector('.num');
    let send;
    const label = () => {
      if (wrap.dataset.sent) return;
      send.disabled = !text;
      send.innerHTML = text ? 'Abschicken' : `${icon('lock')} Erst eine Zahl tippen`;
    };
    const show = () => {
      if (send) label();
      if (!text) { num.textContent = '0'; num.classList.add('empty'); return; }
      num.classList.remove('empty');
      const [int, dec] = text.split(',');
      num.textContent = (d.decimals === false ? int : Number(int || 0).toLocaleString('de-DE')) + (dec !== undefined ? `,${dec}` : '');
      // lange Zahlen (bis 12 Ziffern + Tausenderpunkte) kleiner setzen statt umbrechen
      const n = num.textContent.length;
      num.classList.toggle('long', n > 9 && n <= 12);
      num.classList.toggle('xlong', n > 12);
    };
    const keys = wrap.querySelector('.kit-keys');
    send = h('<button class="kit-send"></button>');
    for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', '⌫']) {
      const b = k === '⌫'
        ? h(`<button class="key key-del" aria-label="Löschen">${icon('backspace')}</button>`)
        : h(`<button class="key${k === ',' && !decimals ? ' key-off' : ''}"${k === ',' && !decimals ? ' disabled aria-label="Komma (hier nur ganze Zahlen)"' : ''}>${k}</button>`);
      b.onclick = () => {
        if (k === '⌫') text = text.slice(0, -1);
        else if (k === ',') { if (decimals && !text.includes(',')) text = (text || '0') + ','; }
        else if (text.replace(',', '').length < 12) text = text === '0' ? k : text + k;
        show();
        num.classList.remove('tap');
        void num.offsetWidth;
        num.classList.add('tap');
      };
      keys.append(b);
    }
    // Lange auf ⌫ drücken = alles löschen
    const del = keys.querySelector('.key-del');
    let hold = 0;
    del.addEventListener('pointerdown', () => { hold = setTimeout(() => { text = ''; show(); }, 600); });
    for (const t of ['pointerup', 'pointerleave', 'pointercancel']) del.addEventListener(t, () => clearTimeout(hold));
    send.onclick = () => {
      if (!text) return;
      const value = Number(text.replace(',', '.'));
      if (!Number.isFinite(value)) return;
      submit(api, d, value, wrap, `${num.textContent}${d.unit ? ` ${d.unit}` : ''}`);
      send.innerHTML = `${icon('check')} Abgeschickt`;
    };
    wrap.append(send);
    show();
    el.append(wrap);
    api.attention([40]);
    return liveInput(wrap, d);
  },

  'kit.text'(el, d, api) {
    const max = d.maxLength ?? 40;
    const wrap = h(`<div class="kit kit-t">${header(d)}<div class="timerbar"><div></div></div>
      ${d.puzzle ? `<div class="kit-puzzle"><i class="kq-tape" aria-hidden="true"></i>${d.prompt ? `<span class="kp-cat">${esc(plain(d.prompt))}</span>` : ''}<div class="kit-pz">${puzzleHtml(d.puzzle)}</div></div>` : promptHtml(d.prompt)}
      <div class="row kit-input field"><input type="text" id="t" maxlength="${max}" placeholder="${esc(d.placeholder ?? 'Deine Antwort')}" autocomplete="off" autocorrect="off" enterkeyhint="send"><button id="s" aria-label="Abschicken" disabled>${icon('send')}</button></div>
      <div class="feedback" id="fb"></div></div>`);
    const input = wrap.querySelector('#t');
    const btn = wrap.querySelector('#s');
    const fb = wrap.querySelector('#fb');
    if (d.puzzle) upgradePuzzle(wrap.querySelector('.kit-pz'), d.puzzle);
    const pending = new Map(); // seq → Zeile, damit Rückmeldungen zum richtigen Versuch passen
    let seq = 0;
    const sync = () => { if (!wrap.dataset.sent) btn.disabled = !input.value.trim(); };
    input.addEventListener('input', sync);
    // Fehlerrahmen nach „Daneben“ gilt nur bis zur nächsten Bearbeitung
    input.addEventListener('input', () => input.parentElement.classList.remove('shake'));
    const go = () => {
      if (document.body.classList.contains('is-paused')) return;
      const value = input.value.trim();
      if (!value) return input.focus();
      if (d.multi) {
        lastSent = { key: sentKey(d), label: value }; // Versuch, noch nicht endgültig → Knopf bleibt bereit
        seq++;
        api.game({ action: 'answer', round: d.round, value, seq });
        input.value = '';
        sync();
        // Versuch und Antwort getrennt auszeichnen (Spiele können „– Leider nicht.“ z. B. kürzer darstellen); Text bleibt gleich
        const line = h(`<div class="wrong pending"><span class="kf-v">${esc(value)}</span><span class="kf-m"> …</span></div>`);
        line.dataset.v = value;
        pending.set(seq, line);
        fb.prepend(line);
      } else submit(api, d, value, wrap);
    };
    btn.onclick = go;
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
          line.querySelector('.kf-m').textContent = ` – ${msg.text}`;
          line.classList.remove('pending');
          line.classList.toggle('near', near);
        } else fb.prepend(h(`<div class="wrong ${near ? 'near' : ''}"><span class="kf-m">${esc(msg.text)}</span></div>`));
        const field = input.parentElement;
        field.classList.remove('shake');
        void field.offsetWidth;
        field.classList.add('shake');
      },
    });
  },

  'kit.result'(el, d) {
    const g = Number(d.gained) || 0;
    const win = g > 0;
    const hero = win
      ? `${confetti()}<span class="sticker gold pop kr-st"><b>+${g}</b><small>${g === 1 ? 'Punkt' : 'Punkte'}</small></span>`
      : '<span class="stamp neutral on-dark slam kr-stamp">Nix</span>';
    el.append(h(resultHtml(d, { cls: win ? 'win' : 'zero', hero, title: win ? '' : 'Diesmal keine Punkte', text: d.text })));
  },
};

export const isMe = (name) => !!myName && name === myName;
