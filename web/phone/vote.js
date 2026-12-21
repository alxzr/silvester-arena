// Abstimmung über das nächste Spiel – Handy-Seite: Knopf „Abstimmen lassen“ (Spielleitung in Lobby und Ergebnis)
// und die Ansicht `vote` (drei Zettel antippen, Countdown, wer schon gewählt hat, Sieger). Logik: web/tv/vote.js.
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
    <span class="lr-t"><b>Gruppe abstimmen lassen</b><small>Alle wählen aus drei Spielen</small></span>${icon('chevron')}</button>`
    : `<button class="secondary vote-offer" id="vote-start"><span class="vo-ic">${icon('dice')}</span>
    <span class="vo-t"><b>Abstimmen lassen</b><small>Alle wählen aus drei Spielen – die Mehrheit gewinnt</small></span>${icon('chevron')}</button>`);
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
    const state = res ? (res.winner === c.id ? 'win' : 'lose') : mine ? 'mine' : '';
    return `<button class="vote-choice ${state} ${c.fits ? '' : 'unfit'}" data-id="${esc(c.id)}" style="--ga:var(--g-${esc(c.id)}, var(--accent))"
        aria-pressed="${mine}" ${res || !c.fits ? 'disabled' : ''}>
      <span class="vc-art">${badge(c.id)}</span>
      <span class="vc-t"><b>${esc(c.title)}</b><small>${c.fits ? esc(c.facts) : `${icon('lock')} passt gerade nicht`}</small></span>
      ${res ? `<span class="vc-count tnum">${c.count ?? 0}<small>${c.count === 1 ? 'Stimme' : 'Stimmen'}</small></span>` : `<span class="vc-tick">${icon('check')}</span>`}
    </button>`;
  };

  const headHtml = () => {
    const res = data.result;
    if (!res) {
      return `<p class="kicker">Abstimmung</p><h1>Was spielen wir als Nächstes?</h1>
        <p class="vote-left"><span class="vl-ic">${icon('clock')}</span><span>noch <b class="tnum" id="vote-secs"></b> s</span></p>`;
    }
    const win = data.choices.find((c) => c.id === res.winner);
    const why = res.redraw ? 'Passt nicht mehr – das Los entscheidet neu' : res.empty ? 'Keiner hat gewählt – das Los entscheidet'
      : res.tie ? 'Gleichstand – das Los entscheidet' : 'Die Mehrheit hat entschieden';
    return `<p class="kicker">${esc(why)}</p><h1>${esc(win?.title ?? '')}</h1><p class="vote-go">${icon('tv')} Gleich geht’s los – schau auf den Fernseher!</p>`;
  };

  const whoHtml = () => {
    const done = data.voters.filter((p) => p.done).length;
    return `<div class="opt-label">Schon gewählt · ${done} von ${data.voters.length}</div>
      <div class="vote-who-list">${data.voters.map((p) => `<span class="vote-voter ${p.done ? 'done' : ''}">${face(p, 30)}<span class="vv-n">${esc(p.name)}</span><span class="vv-m">${icon(p.done ? 'check' : 'clock')}</span></span>`).join('')}</div>`;
  };

  const footHtml = () => {
    if (data.result) return '<p class="foot-note">Die Einstellungen sind die vom Abend – wie beim Start durch die Spielleitung.</p>';
    if (lead()) return `<p class="foot-note">Du stimmst mit ab. Umentscheiden geht bis zum Schluss.</p><button class="secondary" id="vote-cancel">${icon('close')} Abstimmung abbrechen</button>`;
    return '<p class="foot-note">Tipp auf dein Lieblingsspiel – umentscheiden geht bis zum Schluss.</p>';
  };

  const wrap = h(`<div class="page vote-page ${d.result ? 'reveal' : 'open'}"><div class="scroll page-body">
      <div class="vote-top"></div><div class="vote-list"></div><div class="card vote-who"></div>
    </div><div class="foot"></div></div>`);
  el.append(wrap);
  const top = wrap.querySelector('.vote-top');
  const list = wrap.querySelector('.vote-list');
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
    who.hidden = !!data.result;
    put(foot, footHtml());
    stop();
    stop = () => {};
    const secs = top.querySelector('#vote-secs');
    if (secs) stop = countdown(data.left, data.total, (left) => { secs.textContent = String(Math.ceil(left / 1000)); }, { pausable: false });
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
