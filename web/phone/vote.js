// Abstimmung über das nächste Spiel – Handy-Seite: Knopf „Abstimmen lassen“ (Spielleitung in Lobby und Ergebnis)
// und die Ansicht `vote` (zwei oder drei Karten antippen, Countdown, wer schon gewählt hat, Sieger). Logik: web/tv/vote.js.
import { badge } from '../shared/art.js';
import { icon } from '../shared/icons.js';
import { esc, h, store, countdown, face, vibrate } from './ui.js';

function readJson(key) {
  try {
    const o = JSON.parse(store.get(key) || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}

/**
 * Am Handy gemerkte Spiel-Einstellungen der Leitung (wie beim Start eines Einzelspiels, siehe lobbyView). Die Lobby
 * speichert auch Standardwerte mit – die Schärfe (`spice`) geht darum nur mit, wenn die Leitung sie selbst angetippt
 * hat (`optionsSet`); sonst entscheidet der Mix-Schalter Harmlos/Frech.
 */
export function savedOptions(all = readJson('options'), set = readJson('optionsSet')) {
  const out = {};
  for (const [id, opts] of Object.entries(all)) {
    if (!opts || typeof opts !== 'object') continue;
    const mine = set[id] && typeof set[id] === 'object' ? set[id] : {};
    const keep = {};
    for (const k of Object.keys(opts)) if (k !== 'spice' || mine[k]) keep[k] = opts[k];
    out[id] = keep;
  }
  return out;
}

/**
 * Knopf „Abstimmen lassen“ für die Spielleitung – nur, wenn der TV es anbietet (`canVote`: mindestens zwei Spiele
 * passen zur Spielerzahl, kein Party-Mix). Sonst null.
 */
export function voteButton(d, send, { flat = false } = {}) {
  if (!d?.canVote) return null;
  // flat: flache Zeile direkt unter „Party-Mix | Einzelspiel“ in der Lobby (gleiche Wirkung, weniger Gewicht)
  const btn = h(flat
    ? `<button class="list-row vote-row" id="vote-start"><span class="lr-ic">${icon('dice')}</span>
    <span class="lr-t"><b>Gruppe abstimmen lassen</b><small>Ihr wählt das nächste Spiel</small></span>${icon('chevron')}</button>`
    : `<button class="secondary vote-offer" id="vote-start"><span class="vo-ic">${icon('dice')}</span>
    <span class="vo-t"><b>Abstimmen lassen</b><small>Ihr wählt das nächste Spiel – die meisten Stimmen gewinnen</small></span>${icon('chevron')}</button>`);
  btn.onclick = () => {
    if (btn.disabled) return;
    btn.disabled = true; // Doppeltipp startet nur eine Abstimmung; die nächste Ansicht baut den Knopf neu
    const tone = store.get('mixTone'); // Mix-Schalter Harmlos/Frech – gilt für die Schärfe, wenn nichts anderes gewählt ist
    send({ type: 'vote', action: 'start', options: savedOptions(), ...(tone === 'mild' || tone === 'spicy' ? { tone } : {}) });
    setTimeout(() => { btn.disabled = false; }, 2500); // abgelehnt (z. B. jemand ging gerade)? Dann wieder antippbar
  };
  return btn;
}

/** Ansicht `vote` (siehe PROTOCOL.md). */
export function voteView(el, d, api) {
  let data = d;
  let stop = () => {};
  const lead = () => !!api.me()?.leader;

  const choiceHtml = (c) => {
    const res = data.result;
    const mine = data.mine === c.id;
    const tied = !!res && res.winner !== c.id && outcome(res, data.choices).top.includes(c.id);
    const state = res ? (res.winner === c.id ? 'win' : 'lose') : '';
    // Haken + „Deine Wahl“ stehen immer im Markup und werden per Klasse `mine` gezeigt: so wechselt die Auswahl
    // beim Antippen sofort (ohne Neuaufbau), und die Karte springt nicht.
    const side = res
      ? `<span class="vc-count tnum">${c.count ?? 0}<small>${c.count === 1 ? 'Stimme' : 'Stimmen'}</small></span>`
      : `<span class="vc-pick"><span class="vc-tick">${icon('check')}</span><span class="vc-mine">Deine Wahl</span></span>`;
    const tags = (res && mine ? `<span class="vc-tag">${icon('check')} Deine Wahl</span>` : '') + (tied ? '<span class="vc-tag tie">Gleichauf</span>' : '');
    return `<button class="vote-choice ${state} ${mine ? 'mine' : ''} ${tied ? 'tied' : ''} ${c.fits ? '' : 'unfit'}" data-id="${esc(c.id)}" style="--ga:var(--g-${esc(c.id)}, var(--accent))"
        aria-pressed="${mine}" ${res || !c.fits ? 'disabled' : ''}>
      <span class="vc-art">${badge(c.id)}</span>
      <span class="vc-t"><b>${esc(c.title)}</b><small>${c.fits ? esc(c.facts) : `${icon('lock')} passt gerade nicht`}</small>${tags ? `<span class="vc-tags">${tags}</span>` : ''}</span>
      ${side}
    </button>`;
  };

  const headHtml = () => {
    const res = data.result;
    if (!res) {
      return `<p class="kicker">Abstimmung</p><h1>Was spielen wir als Nächstes?</h1>
        <p class="vote-rule">Die meisten Stimmen gewinnen · umentscheiden geht bis zum Schluss</p>`;
    }
    const win = data.choices.find((c) => c.id === res.winner);
    const o = outcome(res, data.choices, data.voters.length);
    return `<p class="kicker">${esc(o.kicker)}</p><h1>${esc(win?.title ?? '')}</h1>
      <p class="vote-why">${o.lot ? icon('dice') : ''}${esc(o.line)}</p>
      <p class="vote-go">${icon('tv')}Gleich geht’s los – schau auf den Fernseher!</p>`;
  };

  // Kompakte Statuszeile statt Karte: kleine Gesichter mit Haken/Uhr und „2 von 4 gewählt“ – passt in eine Zeile
  // neben die Restzeit, auch bei knapper Höhe (Namen für Vorleser im Label).
  const whoHtml = () => {
    const done = data.voters.filter((p) => p.done).length;
    const label = data.voters.map((p) => `${p.name}: ${p.done ? 'gewählt' : 'wählt noch'}`).join(', ');
    return `<span class="vw-faces" role="img" aria-label="${esc(label)}">${data.voters.map((p) => `<span class="vote-voter ${p.done ? 'done' : ''}">${face(p, 26)}<span class="vv-m">${icon(p.done ? 'check' : 'clock')}</span></span>`).join('')}</span>
      <span class="vw-n"><b class="tnum">${done} von ${data.voters.length}</b> gewählt</span>`;
  };

  // Fuß nur, wo es etwas zu tun gibt: Gäste haben keinen (die Regel steht oben), die Leitung nur „Abbrechen“.
  const footHtml = () => {
    if (data.result) return '<p class="foot-note">Die Einstellungen sind die vom Abend – wie beim Start durch die Spielleitung.</p>';
    if (lead()) return `<button class="secondary" id="vote-cancel">${icon('close')} Abstimmung abbrechen</button>`;
    return '';
  };

  const wrap = h(`<div class="page vote-page ${d.result ? 'reveal' : 'open'}"><div class="scroll page-body">
      <div class="vote-top"></div>
      <div class="vote-status"><p class="vote-left"><span class="vl-ic">${icon('clock')}</span><span>noch <b class="tnum" id="vote-secs"></b> s</span></p><div class="vote-who"></div></div>
      <div class="vote-list"></div>
    </div><div class="foot"></div></div>`);
  el.append(wrap);
  const top = wrap.querySelector('.vote-top');
  const list = wrap.querySelector('.vote-list');
  const status = wrap.querySelector('.vote-status');
  const who = wrap.querySelector('.vote-who');
  const foot = wrap.querySelector('.foot');

  // Nur tauschen, was sich geändert hat (Knöpfe nicht unter dem Finger neu bauen, wenn jemand anderes wählt)
  const put = (box, html) => {
    if (box.dataset.v === html) return;
    box.dataset.v = html;
    box.innerHTML = html;
  };
  const paint = () => {
    put(top, headHtml());
    put(list, data.choices.map(choiceHtml).join(''));
    put(who, whoHtml());
    status.hidden = !!data.result;
    const fh = footHtml();
    put(foot, fh);
    foot.hidden = !fh;
    stop();
    stop = () => {};
    const secs = status.querySelector('#vote-secs');
    if (secs && !data.result) stop = countdown(data.left, data.total, (left) => { secs.textContent = String(Math.ceil(left / 1000)); }, { pausable: false });
  };
  paint();

  list.addEventListener('click', (e) => {
    const btn = e.target.closest('.vote-choice');
    if (!btn || btn.disabled || data.result) return;
    // Sofort zeigen (der TV bestätigt mit der nächsten Ansicht); erneut auf dieselbe Wahl tippen ändert nichts
    if (data.mine !== btn.dataset.id) {
      data = { ...data, mine: btn.dataset.id };
      for (const b of list.children) {
        const on = b === btn;
        b.classList.toggle('mine', on);
        b.setAttribute('aria-pressed', String(on));
      }
      list.dataset.v = data.choices.map(choiceHtml).join(''); // Bestätigung des TV baut dann nichts neu
      vibrate(30);
      api.send({ type: 'vote', action: 'pick', game: btn.dataset.id, id: data.id });
    }
  });
  foot.addEventListener('click', (e) => {
    const btn = e.target.closest('#vote-cancel');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    api.send({ type: 'vote', action: 'cancel', id: data.id });
  });

  return {
    // Gleiche Abstimmung: nur nachziehen (Knöpfe bleiben unter dem Finger); neue Abstimmung oder Sieger → neu aufbauen
    update(nd) {
      if (nd.id !== data.id || nd.phase !== data.phase) return false;
      data = nd;
      paint();
      return true;
    },
    destroy: () => stop(),
  };
}

/**
 * Ausgang der Wahl für die Handy-Ansicht: Gleichstand, keine Stimme (alle enthalten) und ungültig gewordene Auswahl
 * (neu gelost) getrennt von „meiste Stimmen“. `top` = gleichauf liegende, noch passende Spiele (aus den Zählungen).
 * @param {{winner:string, tie:boolean, empty:boolean, redraw:boolean}} res
 * @param {{id:string,title:string,fits:boolean,count:number|null}[]} choices
 * @param {number} [voters] aktive Plätze
 */
export function outcome(res, choices, voters = 0) {
  const open = choices.filter((c) => c.fits);
  const best = Math.max(0, ...open.map((c) => c.count ?? 0));
  const top = res.tie ? open.filter((c) => (c.count ?? 0) === best).map((c) => c.id) : [];
  const stimmen = (k) => `${k} ${k === 1 ? 'Stimme' : 'Stimmen'}`;
  if (res.redraw) return { kind: 'redraw', lot: true, top, kicker: 'Neu gelost', line: 'Die Auswahl passt nicht mehr zur Spielerzahl – das Los hat neu entschieden' };
  if (res.empty) return { kind: 'empty', lot: true, top, kicker: 'Das Los entscheidet', line: 'Niemand hat gewählt – gezogen wurde unter den Spielen zur Wahl' };
  if (res.tie) return { kind: 'tie', lot: true, top, kicker: 'Gleichstand', line: `Je ${stimmen(best)} – das Los hat entschieden` };
  const k = choices.find((c) => c.id === res.winner)?.count ?? 0;
  return { kind: 'most', lot: false, top, kicker: 'Die meisten Stimmen', line: voters ? `${k} von ${voters} ${voters === 1 ? 'Stimme' : 'Stimmen'}` : stimmen(k) };
}
