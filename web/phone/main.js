import { badge } from '../shared/art.js';
import { icon, medalIcon, awardIcon } from '../shared/icons.js';
// Handy-Controller: zeigt, was der TV vorgibt (Nachrichten {type:'view', view, …}).
import { PlayerConnection } from '../shared/net.js';
import { PHONE_VIEWS } from '../games/phone-registry.js';
import { COLORS, drawStroke } from '../games/draw/shared.js';
import { esc, h, store, modal, confirmModal, unlockAudio, attention, vibrate, countdown, face, rememberPeople, setSelfFace, personOf } from './ui.js';
import { gameTitles, setMyName, confetti, plain } from './kit.js';
import { Sketch } from './sketch.js';
import { avatarHtml, avatarThumb } from '../tv/avatar.js';
import { AVATAR_BGS, DEFAULT_BG, STICKERS, resolveBg, stickerStrokes } from '../shared/avatar-art.js';
import { keepAwake } from './awake.js';
import { ReactionBar } from './reactions.js';


keepAwake();

const deviceId = store.get('deviceId') || (() => {
  const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  store.set('deviceId', id);
  return id;
})();

const root = document.getElementById('view');
const meEl = document.getElementById('me');
const barRight = document.getElementById('bar-right');
let me = null;
let ctl = null;
let current = null; // { name, inst }
// Silvester-Optik am TV an? (Silvester-Modus „Aus“ bzw. außerhalb der Saison: „Party-Arena“)
let season = store.get('season') !== '0';
const brand = () => (season ? 'Silvester-Arena' : 'Party-Arena');
function setSeason(on) {
  on = !!on;
  document.documentElement.classList.toggle('season', on); // Silvester-Schicht (web/shared/theme.css)
  if (on === season) return;
  season = on;
  store.set('season', on ? '1' : '0');
  document.title = brand();
  if (!me) meHtml = null; // Kopfzeile ohne Platz zeigt die Marke
  setMe(me, ctl);
  // Beitrittsseite zeigt die Marke groß – neu aufbauen (getippter Name bleibt über store/Eingabe erhalten)
  const kicker = root.querySelector('.hero-kicker');
  if (kicker) kicker.textContent = brand();
}
document.documentElement.classList.toggle('season', season);
document.title = brand();
if (!season) meEl.querySelector('.name').textContent = brand();

// Verbindungsbanner: erst „wird wiederhergestellt“, nach 15 s konkrete Hilfe
// Zwei Stufen: zuerst eine schmale Leiste unter der Kopfzeile („Verbinde neu …“), nach 15 s ein Blatt von unten,
// das sagt, was los ist und was zu tun ist. Das Blatt fängt keine Tipps ab – nur sein Knopf.
const connEl = document.getElementById('conn');
let connTimer = null;
const connSheet = (title, text, steps, btn) => `<div class="conn-sheet"><i class="grip" aria-hidden="true"></i>
  <div class="conn-art">${icon('tv', { size: 64 })}<span>${icon('cross', { size: 30 })}</span></div>
  <h2>${title}</h2><p class="muted">${text}</p>
  ${steps.length ? `<ol class="conn-steps">${steps.map((x) => `<li>${x}</li>`).join('')}</ol>` : ''}
  ${btn ? `<button class="pbtn" id="reconnect">${btn}</button>` : ''}</div>`;
function connShow(kind, html) {
  connEl.hidden = false;
  connEl.className = kind;
  connEl.innerHTML = html;
  document.body.classList.toggle('is-offline', kind !== 'off');
  connEl.querySelector('#reconnect')?.addEventListener('click', () => location.reload());
}
const net = new PlayerConnection(deviceId, onMessage, (online, code) => {
  if (code === 4000) {
    // Dasselbe Handy hat die Arena in einem anderen Tab geöffnet – dieser Tab ist abgemeldet
    clearTimeout(connTimer);
    connShow('sheet', connSheet('Die Arena ist in einem anderen Tab offen', 'Hier ruht dein Platz gerade. Willst du hier weiterspielen?', [], `${icon('refresh')} Hier weiterspielen`));
    return;
  }
  if (code === 4003) {
    // Server-Grenze erreicht (PROTOCOL.md) – net.js versucht es selbst in 10 s wieder
    connShow('sheet', connSheet('Zu viele Geräte verbunden', 'Schließ die Arena auf Handys, die nicht mitspielen – es geht gleich automatisch weiter.', [], ''));
    return;
  }
  const down = !online;
  if (!down) {
    clearTimeout(connTimer);
    connEl.hidden = true;
    connEl.className = '';
    document.body.classList.remove('is-offline');
    return;
  }
  if (!connEl.hidden) return;
  connShow('strip', '<span class="conn-spin" aria-hidden="true"></span><b>Verbindung wird wiederhergestellt …</b>');
  connTimer = setTimeout(() => {
    connShow('sheet', connSheet('Fernseher nicht erreichbar', 'Keine Verbindung zum Fernseher. Deine Punkte sind sicher – wir versuchen es weiter.',
      ['Läuft die Arena-App am TV noch?', 'Ist dein Handy im selben WLAN?'], `${icon('refresh')} Neu verbinden`));
  }, 15_000);
}, { beforeFlush: join });

// Reaktionsleiste (😂 👏 …) unter der Ansicht – flüchtig gesendet, alte Reaktionen werden nicht nachgeschickt
const reactBar = new ReactionBar({ root, send: (data) => net.sendVolatile(data) });

/** Kurze Meldung oben auf dem Handy (z. B. „Noch 10 Minuten bis Mitternacht“). */
function phoneToast(text) {
  const t = h(`<div class="phone-toast">${esc(text)}</div>`);
  document.body.append(t);
  vibrate([60, 40, 60]);
  setTimeout(() => t.remove(), 4500);
}

const api = {
  send: (data) => net.send(data),
  /** Spielaktion, wird bei kurzer Trennung nachgeschickt */
  game: (data) => net.send({ type: 'game', ...data }),
  /** flüchtige Spielaktion (z. B. Ziel-Vorschau) */
  gameVolatile: (data) => net.sendVolatile({ type: 'game', ...data }),
  me: () => me,
  attention,
};

function join() {
  const name = store.get('name');
  if (name) return net.sendRaw({ type: 'join', name });
  // Beitrittsseite schon offen → stehen lassen (halb getippter Name, Fokus); sonst leer zeigen
  if (current?.name !== 'join') show({ view: 'join', claimable: [] });
  // Jede Nachricht eines Geräts ohne Platz beantwortet der TV mit der Beitrittsseite samt freien Plätzen
  net.sendRaw({ type: 'hello' });
}

function onMessage(msg) {
  if (msg.type === 'hb') return;
  if (msg.season !== undefined) setSeason(msg.season);
  if (msg.me !== undefined) setMe(msg.me, msg.ctl);
  if (msg.paused !== undefined) setPaused(msg.paused);
  if (msg.react !== undefined) reactBar.setEnabled(msg.react);
  if (msg.type === 'rejoin') return join();
  if (msg.type === 'view') return show(msg);
  if (msg.type === 'event' && msg.event === 'toast') return phoneToast(String(msg.text ?? ''));
  if (msg.type === 'event' && msg.event === 'reactCool') return reactBar.cool(Number(msg.ms));
  if (msg.type === 'event') current?.inst?.event?.(msg);
}

let portrait = '';
let evening = null; // eigene Abendpunkte (Lobby, Ergebnis, Finale) – Pille in der Kopfzeile
let leaderName = ''; // wer leitet (aus der Lobby) – „Anna hat pausiert“, „Anna startet gleich“
let meHtml = null; // zuletzt gezeichnete Kopfzeile – nur bei Änderung neu bauen (Knöpfe nicht unter dem Finger tauschen)

/** Eigenes Gesicht in gutem Format: gemalter Avatar aus dem Speicher (falls der TV ihn hat), sonst Lobby-Bild. */
function ownAvatar() {
  if (!me?.hasAvatar) return null;
  const saved = parseJson(store.get('avatar'));
  if (!saved?.strokes?.length) return null;
  const pc = me.color;
  const strokes = saved.strokes.map((x) => ({ c: x.e ? resolveBg(saved.bg ?? DEFAULT_BG, pc) : x.c, w: x.w, p: x.p }));
  return saved.bg === undefined || saved.bg === DEFAULT_BG ? { strokes } : { strokes, bg: resolveBg(saved.bg, pc) };
}
setSelfFace((size) => {
  if (!me) return null;
  const av = ownAvatar();
  if (av) return avatarThumb({ name: me.name, color: me.color, avatar: av }, size > 64 ? 192 : 96);
  return portrait || null;
});
const meFace = (size) => (me ? face({ name: me.name, color: me.color, thumb: portrait || undefined }, size, { self: true }) : '');

function setMe(m, c) {
  if (!m || m.color !== me?.color) portrait = '';
  me = m;
  ctl = c ?? null;
  setMyName(m?.name);
  reactBar.setSeated(!!m);
  // Den Namen merken, den der TV vergeben hat (z. B. „Anna 2“) – sonst landet ein Wiedereinstieg per Name am falschen Platz
  if (m?.name && store.get('name') !== m.name) store.set('name', m.name);
  if (m) document.documentElement.style.setProperty('--me', m.color);
  document.body.classList.toggle('seated', !!m);
  const html = !m
    ? `<span class="brand-dot" aria-hidden="true">${icon('party')}</span><span class="name">${brand()}</span>`
    : `${meFace(36)}<span class="name">${esc(m.name)}</span>${m.leader ? `<span class="badge">${icon('star')}<span>Leitung</span></span>` : ''}`;
  if (html !== meHtml) {
    meHtml = html;
    meEl.innerHTML = html;
  }
  renderBar();
}

/** Abendpunkte in der Kopfzeile (Stern + Zahl). */
function setEvening(total) {
  if (total == null || !Number.isFinite(Number(total))) return;
  evening = Number(total);
  let pill = document.getElementById('pts');
  if (!pill) {
    pill = h(`<span id="pts" class="pts-pill" aria-label="Deine Abendpunkte">${icon('star')}<b class="tnum"></b></span>`);
    barRight.before(pill);
  }
  pill.querySelector('b').textContent = String(evening);
}

/**
 * Pause: Schleier über der Ansicht (Kopfzeile und Reaktionen bleiben bedienbar) mit großem Pausenzeichen,
 * wer pausiert hat und was zu tun ist. Die Spielleitung bekommt „Weiter“ als Primärknopf.
 */
function setPaused(text) {
  let bar = document.getElementById('pausebar');
  // Während der Pause verwirft der TV Eingaben – also gar nicht erst annehmen
  const was = document.body.classList.contains('is-paused');
  document.body.classList.toggle('is-paused', !!text);
  // Fokussierte Eingabe schließen – Enter würde sonst trotz Pause abschicken (der TV verwirft es)
  if (text && document.activeElement?.matches?.('input, textarea')) document.activeElement.blur();
  if (was !== !!text) current?.inst?.paused?.(!!text);
  if (!text) return bar?.remove();
  const key = `${!!ctl?.paused}|${text}`;
  if (bar?.dataset.key === key) {
    // Gleicher Stand: Schleier stehen lassen. Blieb „Weiter“ ohne Wirkung (TV pausiert weiter), wieder freigeben.
    const go = bar.querySelector('button');
    if (go?.disabled && Date.now() - Number(go.dataset.at) > 1500) go.disabled = false;
    return;
  }
  if (!bar) {
    bar = h('<div id="pausebar" role="status"></div>');
    document.body.append(bar);
  }
  bar.dataset.key = key;
  const mine = !!ctl?.paused;
  const plain = text === 'Pause';
  const title = plain ? (mine ? 'Du hast pausiert' : `${leaderName || 'Die Spielleitung'} hat pausiert`) : text;
  const hint = mine ? 'Alle warten auf dich – tipp auf „Weiter“, wenn ihr so weit seid.'
    : plain ? 'Du musst nichts tun – es geht gleich weiter. Schau auf den Fernseher.' : 'Du musst nichts tun – es geht von selbst weiter.';
  bar.innerHTML = `<div class="pause-card"><span class="pause-ic">${icon('pause', { size: 72 })}</span>
    <p class="kicker">Pause</p><h2>${esc(title)}</h2><p class="muted">${esc(hint)}</p></div>`;
  if (mine) {
    const go = h(`<button class="pbtn">${icon('play2')} Weiter</button>`);
    go.onclick = () => {
      go.disabled = true;
      go.dataset.at = String(Date.now());
      net.send({ type: 'pause', on: false });
    };
    bar.querySelector('.pause-card').append(go);
  }
}

let lastView = null; // zuletzt empfangene Ansicht (nur für den Test-Haken)
let renders = 0; // wie oft eine Ansicht neu aufgebaut wurde (Test-Haken)
function show(data) {
  const name = data.view;
  lastView = data;
  // Spielthema (Farben/Motive passend zur TV-Kulisse) – Lobby & Co. ohne Thema
  if (data.theme && /^[a-z]+$/.test(data.theme)) document.body.dataset.theme = data.theme;
  else delete document.body.dataset.theme;
  if (data.game && /^[a-z]+$/.test(data.theme ?? '')) gameTitles.set(data.theme, data.game);
  if (data.total != null && ['lobby', 'results', 'finale'].includes(name)) setEvening(data.total);
  if (data.board) rememberPeople(data.board);
  // Gleiche Ansicht erneut → aktualisieren statt neu aufbauen (Eingaben bleiben erhalten).
  // update() darf false liefern, wenn doch neu aufgebaut werden soll.
  if (current?.name === name && current.inst?.update && current.inst.update(data) !== false) return;
  current?.inst?.destroy?.();
  root.innerHTML = '';
  reactBar.prepare(name);
  const factory = CORE_VIEWS[name] || PHONE_VIEWS[name];
  let inst = {};
  try {
    inst = factory ? factory(root, data, api) || {} : {};
  } catch (err) {
    root.innerHTML = `<div class="center"><h2>Hoppla</h2><p class="muted">${esc(err.message)}</p></div>`;
  }
  current = { name, inst };
  renders++;
  reactBar.setView(name, inst);
  if (document.body.classList.contains('is-paused')) inst.paused?.(true);
  renderBar();
}

/** Spielleitung: Menü mit Pause, Überspringen, Beenden, Ton. */
function renderBar() {
  // Der Knopf liest ctl erst beim Antippen – also nur tauschen, wenn er kommen oder gehen muss
  const want = !!(me?.leader && ctl);
  if (want === !!barRight.querySelector('button')) return;
  barRight.innerHTML = '';
  if (!want) return;
  const btn = h(`<button id="menu-btn" class="icon-btn" aria-label="Menü">${icon('menu')}<span class="sr">Menü</span></button>`);
  btn.onclick = openLeaderMenu;
  barRight.append(btn);
}

async function openLeaderMenu() {
  const inGame = current?.name?.includes('.') || current?.name === 'spectate' || current?.name === 'rules';
  const buttons = [];
  if (inGame) {
    buttons.push({ label: ctl.paused ? 'Weiter' : 'Pause', icon: ctl.paused ? 'play2' : 'pause2', value: ctl.paused ? 'resume' : 'pause', tile: true });
    // „Zug“ nur in Spielen mit Zügen (Minigolf, Malen & Raten); Rundenspiele überspringen die Runde
    if (ctl.canSkip) buttons.push({ label: current?.name === 'rules' ? 'Regeln überspringen' : /^(golf|draw)\./.test(current?.name ?? '') ? 'Zug überspringen' : 'Überspringen', icon: 'skip', value: 'skip', tile: true });
  }
  buttons.push({ label: ctl.muted ? 'Ton am TV an' : 'Ton am TV aus', icon: ctl.muted ? 'soundLine' : 'muteLine', value: 'mute', tile: true });
  if (current?.name === 'lobby' && lobbyData) buttons.push({ label: 'Einstellungen', icon: 'gear', value: 'settings', tile: true });
  if (inGame) buttons.push({ label: 'Spiel beenden', icon: 'close', value: 'abort', kind: 'danger' });
  const choice = await menuModal('Spielleitung', buttons);
  if (!choice) return;
  if (choice === 'settings') return openSettings();
  if (choice === 'abort') {
    if (ctl?.mix) {
      // Party-Mix: nur dieses Spiel auslassen oder den ganzen Mix beenden (dann gleich die Siegerehrung)
      const then = await menuModal('Spiel beenden?', [
        { label: 'Nur dieses Spiel überspringen', icon: 'skip', value: 'next', kind: 'secondary' },
        { label: 'Party-Mix beenden → Siegerehrung', icon: 'trophy', value: 'finale', kind: 'danger' },
      ]);
      if (then) net.send({ type: 'abortGame', then });
      return;
    }
    if (await confirmModal('Spiel beenden?', 'Für dieses Spiel gibt es dann keine Abendpunkte.', 'Beenden')) net.send({ type: 'abortGame' });
    return;
  }
  if (choice === 'pause' || choice === 'resume') return net.send({ type: 'pause', on: choice === 'pause' });
  if (choice === 'mute') return net.send({ type: 'mute', on: !ctl?.muted });
  net.send({ type: choice });
}

/** Blatt von unten: Kacheln (tile) in einer Reihe, darunter Zeilen; Schließen über ✕ oder Tippen daneben. */
function menuModal(title, buttons) {
  return new Promise((resolve) => {
    const back = h(`<div class="modal-back"><div class="modal card menu-sheet" role="dialog" aria-modal="true"><i class="grip" aria-hidden="true"></i>
      <div class="sheet-head"><h2>${esc(title)}</h2><button class="icon-btn sheet-close" aria-label="Schließen">${icon('close')}</button></div>
      <div class="sheet"><div class="tiles"></div></div></div></div>`);
    const done = (v) => { back.remove(); resolve(v); };
    const tiles = back.querySelector('.tiles');
    for (const b of buttons) {
      const el = h(`<button class="${b.tile ? 'tile' : `row-btn ${b.kind ?? 'secondary'}`}">${b.icon ? icon(b.icon) : ''}${esc(b.label)}</button>`);
      el.onclick = () => done(b.value);
      (b.tile ? tiles : back.querySelector('.sheet')).append(el);
    }
    if (!tiles.children.length) tiles.remove();
    back.querySelector('.sheet-close').onclick = () => done(null);
    back.addEventListener('click', (e) => { if (e.target === back) done(null); });
    document.body.append(back);
  });
}

// ---- Allgemeine Ansichten ----------------------------------------------------------
function claimButtons(list) {
  if (!list?.length) return null;
  const box = h(`<div class="claim-list"><p class="muted">Oder einen freien Platz übernehmen (z. B. nach Handywechsel):</p></div>`);
  for (const c of list) {
    const b = h(`<button class="secondary claim">${face(c, 36)}<span>Ich bin <b style="color:${esc(c.color)}">${esc(c.name)}</b></span></button>`);
    b.onclick = () => {
      unlockAudio();
      store.set('name', c.name);
      net.send({ type: 'claim', seat: c.id });
    };
    box.append(b);
  }
  return box;
}


/** Seite mit scrollendem Inhalt und fester Fußleiste (Primärknopf immer an derselben Stelle). */
function page(cls, body, foot = '') {
  const wrap = h(`<div class="page ${cls}"><div class="scroll page-body">${body}</div>${foot ? `<div class="foot">${foot}</div>` : ''}</div>`);
  scrollHint(wrap.querySelector('.scroll'));
  return wrap;
}

/** Geht der Inhalt unten weiter, zeigt ein Zettelchen „Weiter unten“ zwischen Inhalt und Fußleiste (Tipp scrollt
 *  weiter). Es steht im Fluss statt über dem Inhalt zu kleben – so verdeckt es weder Text noch Knöpfe. */
function scrollHint(box) {
  const hint = h(`<button class="more-hint" hidden aria-label="Weiter nach unten">${icon('chevron')}<span>Weiter unten</span></button>`);
  let ro = null;
  let placed = false;
  const check = () => {
    if (!box.isConnected) return void (placed && ro?.disconnect()); // Seite ersetzt: nicht mehr beobachten
    if (hint.previousElementSibling !== box) box.after(hint);
    placed = true;
    // gemessen am letzten Inhalt statt an scrollHeight: fehlen nur Rand und Innenabstand, braucht es keinen Hinweis
    const last = box.lastElementChild;
    const hidden = last ? last.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom : 0;
    hint.hidden = hidden < 32;
  };
  box.addEventListener('scroll', check, { passive: true });
  hint.onclick = () => box.scrollBy({ top: box.clientHeight * 0.7, behavior: 'smooth' });
  // nach dem Einhängen, nachdem Einblend-Animationen die Höhe gesetzt haben, und wenn sich die Höhe ändert
  requestAnimationFrame(check);
  setTimeout(check, 700);
  if (typeof ResizeObserver === 'function') (ro = new ResizeObserver(check)).observe(box);
}

/** „Warte auf Anna“ – Fußleiste für Gäste, wenn die Spielleitung drücken muss. */
function waitPill(text) {
  const lead = lobbyData?.players?.find((p) => p.id === lobbyData.leaderId) ?? (leaderName ? { name: leaderName } : null);
  return `<p class="foot-note">${esc(text)}</p><div class="wait-pill">${lead?.color ? face(lead, 30) : ''}<span>Warte auf ${esc(lead?.name || 'die Spielleitung')}</span><i class="dots" aria-hidden="true"><i></i><i></i><i></i></i></div>`;
}

/** Rangliste des Abends (Ergebnis, Finale): Platz, Gesicht, Name, +Punkte, gesamt; eigene Zeile hervorgehoben. */
function boardCard(board, { plus = false } = {}) {
  if (!board?.length) return '';
  const rows = board.map((p) => {
    const mine = p.name === me?.name;
    // „(du)“ nur bei kurzen Namen – lange Namen sollen ganz passen; die eigene Zeile ist ohnehin markiert
    return `<div class="board-row ${mine ? 'mine' : ''}" style="--pc:${esc(p.color)}"><span class="br-pl tnum">${p.place}</span>${face(p, 32, { self: mine })}
      <span class="br-n">${esc(p.name)}${mine && String(p.name).length <= 9 ? ' <small>(du)</small>' : ''}</span>${plus && p.award ? `<span class="br-plus tnum">+${p.award}</span>` : ''}<b class="br-t tnum">${p.total}</b></div>`;
  }).join('');
  return `<div class="card rank-board"><div class="board-h"><span>Abendwertung</span><span>Punkte</span></div>${rows}</div>`;
}

/** Auszeichnungen als Karten mit Sticker. */
const awardCards = (list) => (list ?? []).map((x, i) => `<div class="award-pill card" style="--i:${i}"><span class="sticker paper-st aw-st">${awardIcon(x?.icon)}</span>
  <span class="aw-t"><small class="kicker">Auszeichnung</small><b>${esc(plain(x?.title ?? x))}</b></span></div>`).join('');

const CORE_VIEWS = {
  join(el, d) {
    let claim = null;
    const wrap = page('join-page', `
      <div class="center join-hero">
        <div class="hero-mark"><div class="confetti-bits" aria-hidden="true"></div>
          <div class="paper ink sign"><span class="tape top"></span><span class="hero-pre">Die große</span><b class="hero-kicker">${brand()}</b></div></div>
        <h1>Willkommen!</h1>
        <p class="muted">Wie heißt du?</p>
        <label class="field name-field"><input type="text" id="name" maxlength="12" placeholder="Dein Name" autocomplete="off" enterkeyhint="go"><span class="count tnum">0/12</span></label>
        <p class="join-note">Gleich bekommst du deine Farbe – und malst dir dein Gesicht.</p>
      </div>`, '<button id="go" class="pbtn">Mitspielen</button>');
    el.append(wrap);
    const hero = wrap.querySelector('.join-hero');
    claim = claimButtons(d.claimable);
    if (claim) hero.append(claim);
    const input = el.querySelector('#name');
    const count = el.querySelector('.count');
    const sync = () => { count.textContent = `${input.value.length}/12`; };
    input.value = store.get('name') || '';
    sync();
    input.addEventListener('input', sync);
    const go = () => {
      const name = input.value.trim();
      if (!name) return input.focus();
      unlockAudio();
      store.set('name', name);
      net.send({ type: 'join', name });
    };
    el.querySelector('#go').onclick = go;
    input.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    // Erneut (Reconnect, Antwort des TV) → nur die freien Plätze auffrischen, getippter Name bleibt
    return {
      update(nd) {
        claim?.remove();
        claim = claimButtons(nd.claimable);
        if (claim) hero.append(claim);
        return true;
      },
    };
  },

  full(el, d) {
    const wrap = page('full-page', `<div class="center"><div class="hero-ic">${icon('people', { size: 72 })}</div><h1>Alle Plätze belegt</h1>
      <p class="muted">Mehr als vier passen leider nicht rein.</p></div>`, '<button class="pbtn" id="retry">Nochmal versuchen</button><button class="secondary" id="other">Anderer Name</button>');
    el.append(wrap);
    const claim = claimButtons(d.claimable);
    if (claim) wrap.querySelector('.center').append(claim);
    wrap.querySelector('#retry').onclick = join;
    wrap.querySelector('#other').onclick = () => { store.set('name', ''); show({ view: 'join', claimable: d.claimable }); };
  },

  nameTaken(el, d) {
    const s = d.seat;
    const wrap = page('taken-page', `<div class="center">${face(s, 96)}<h1><span style="color:${esc(s.color)}">${esc(s.name)}</span> spielt schon mit</h1>
      <p class="muted">Bist du das – mit neuem Handy? Dann übernimm deinen Platz samt Punkten.</p></div>`,
    '<button class="pbtn" id="take">Ja, Platz übernehmen</button><button class="secondary" id="fresh">Nein, ich bin jemand anderes</button>');
    wrap.querySelector('#take').onclick = () => { unlockAudio(); net.send({ type: 'claim', seat: s.id, force: true }); };
    wrap.querySelector('#fresh').onclick = () => { unlockAudio(); net.send({ type: 'join', name: store.get('name') || s.name, asNew: true }); };
    el.append(wrap);
  },

  replaced(el) {
    // anderes Handy hat den Platz übernommen → nicht automatisch neu beitreten
    store.set('name', '');
    const wrap = page('replaced-page', `<div class="center"><div class="hero-ic">${icon('phone', { size: 72 })}</div><h1>Platz übernommen</h1>
      <p class="muted">Auf deinem Platz spielt jetzt ein anderes Handy.</p></div>`, '<button class="secondary" id="again">Neu mitspielen</button>');
    wrap.querySelector('#again').onclick = () => show({ view: 'join', claimable: [] });
    el.append(wrap);
  },

  lobby: lobbyView,

  spectate(el, d) {
    el.append(h(`<div class="center spectate"><div class="hero-ic">${icon('tv', { size: 80 })}</div><p class="kicker">Läuft gerade</p><h1>${esc(d.game)}</h1>
      <p class="muted">Beim nächsten Spiel bist du dabei! Bis dahin: zuschauen und reagieren.</p></div>`));
  },

  rules(el, d) {
    const leader = !!me?.leader;
    if (d.gameId && d.game) gameTitles.set(d.gameId, d.game);
    el.append(h(`<div class="page rules-phone" style="--ga:var(--g-${esc(d.gameId ?? 'none')}, var(--accent))">
      <div class="scroll page-body"><div class="paper ink rules-card"><span class="tape top"></span>
        <div class="rules-top">${badge(d.gameId)}<div><p class="kicker">So geht’s</p><h1>${esc(d.game)}</h1></div></div>
        <ol>${(d.rules ?? []).map((r) => `<li>${esc(r)}</li>`).join('')}</ol>
      </div></div>
      <div class="foot">${leader ? '<button id="go" class="pbtn">Los geht’s!</button>' : waitPill(`${leaderName || 'Die Spielleitung'} startet gleich – du musst nichts tun`)}</div>
    </div>`));
    el.querySelector('#go')?.addEventListener('click', (e) => {
      if (e.currentTarget.disabled) return;
      const btn = e.currentTarget;
      btn.disabled = true; // Doppeltipp schickt nur ein „Los“
      net.send({ type: 'skip' });
      setTimeout(() => { btn.disabled = false; }, 1500); // vom TV verworfen (Pause)? Dann wieder antippbar
    });
    // Sync-Welle mit derselben Regelkarte → stehen lassen (Knopf nicht unter dem Finger tauschen)
    return { update: (nd) => nd.gameId === d.gameId && nd.game === d.game && !!me?.leader === leader };
  },

  results(el, d) {
    const place = d.place ?? 0;
    const mix = d.mix;
    const title = d.game ? plain(d.game) : '';
    const body = `
      <div class="res-top">
        <div class="res-face">${meFace(96)}${place ? `<span class="sticker ${['', 'gold', 'silver', 'bronze'][place] ?? 'paper-st'} res-place tnum">${place}</span>` : ''}</div>
        <div class="res-head">${title || mix ? `<p class="kicker">${esc(title)}${mix ? ` · <span class="nobr">Spiel ${mix.index} von ${mix.total}</span>` : ''}</p>` : ''}
          <h1>${place ? `Platz ${place}` : 'Spiel beendet'}</h1>
          <p class="pts-line"><b class="gold">+${d.award}</b> ${d.award === 1 ? 'Abendpunkt' : 'Abendpunkte'} · gesamt <b>${d.total}</b></p>
          ${d.scoreLabel ? `<p class="muted res-score">Im Spiel: ${esc(d.scoreLabel)}</p>` : ''}</div>
      </div>
      ${awardCards(d.highlights)}
      ${boardCard(d.board, { plus: true })}`;
    const lead = !!me?.leader;
    const foot = `${mix ? `<p class="foot-note mix-next">${mix.next ? `Als Nächstes: <b>${esc(plain(mix.next))}</b>` : 'Gleich: <b>Siegerehrung</b>'} · <span id="mixcount"></span></p>` : ''}
      ${lead ? `<button id="next" class="pbtn">${icon('skip')} ${mix ? (mix.next ? 'Nächstes Spiel' : 'Zur Siegerehrung') : 'Weiter'}</button>` : waitPill(`${leaderName || 'Die Spielleitung'} macht gleich weiter`)}
      ${lead && mix ? `<div class="foot-row"><button id="hold" class="secondary small">${mix.hold ? `${icon('play2')} Automatisch weiter` : `${icon('pause2')} Kurz anhalten`}</button>
        ${mix.next ? `<button id="endmix" class="secondary small">${icon('trophy')} Mix beenden</button>` : ''}</div>` : ''}`;
    const wrap = page(`result-phone place-${place}`, body, foot);
    el.append(wrap);
    once(el.querySelector('#next'), () => net.send({ type: 'continue', from: 'results' }));
    el.querySelector('#endmix')?.addEventListener('click', async () => {
      if (await confirmModal('Party-Mix beenden?', 'Die übrigen Spiele fallen weg – es geht direkt zur Siegerehrung.', 'Zur Siegerehrung')) net.send({ type: 'finale' });
    });
    el.querySelector('#hold')?.addEventListener('click', () => net.send({ type: 'pause', on: !d.mix.hold }));
    if (lead && d.away?.length) {
      const box = h(`<div class="card away-card"><div class="opt-label">Nicht mehr da?</div></div>`);
      for (const p of d.away) {
        const row = h(`<div class="row"><span style="flex:1">${esc(p.name)}</span><button class="small danger">Platz freigeben</button></div>`);
        row.querySelector('button').onclick = async () => {
          if (await confirmModal(`${p.name} entfernen?`, 'Die Abendpunkte dieses Platzes gehen verloren.', 'Entfernen')) net.send({ type: 'kick', seat: p.id });
        };
        box.append(row);
      }
      wrap.querySelector('.page-body').append(box);
    }
    const mc = el.querySelector('#mixcount');
    let stop = () => {};
    if (mc && mix) {
      if (mix.hold) mc.textContent = 'angehalten';
      else if (mix.blocked === 'midnight') mc.textContent = 'nach Mitternacht geht’s weiter';
      else if (mix.blocked === 'away') mc.textContent = 'wartet, bis alle zurück sind';
      else if (mix.waiting?.length) mc.textContent = `warte auf ${mix.waiting.join(', ')} …`;
      else if (mix.remaining) stop = countdown(mix.remaining, 0, (left) => { mc.textContent = left ? `weiter in ${Math.ceil(left / 1000)} s` : ''; });
      else if (mix.next) mc.textContent = `Spiel ${Math.min(mix.index + 1, mix.total)} von ${mix.total}`; // nach dem letzten: kein „6 von 5“
    }
    if (d.place === 1 && celebrateOnce(`results-${d.game ?? ''}-${d.total}`)) vibrate([80, 60, 80]);
    return { destroy: () => stop() };
  },

  finale(el, d) {
    const place = d.place ?? 0;
    const win = place === 1;
    const text = win ? (d.winners > 1 ? 'Ihr teilt euch den Sieg!' : 'Du gewinnst den Abend!') : place ? `Platz ${place} von ${d.count}` : 'Siegerehrung';
    const co = win && d.winners > 1 ? (d.board ?? []).filter((p) => p.place === 1 && p.name !== me?.name) : [];
    const hero = win
      ? `<div class="trophy">${icon('trophy')}<span class="trophy-face">${meFace(84)}</span><span class="trophy-plate tnum">${new Date().getFullYear()}</span></div>
         ${co.length ? `<div class="co-win">${co.map((p) => face(p, 44)).join('')}<span>mit ${co.map((p) => esc(p.name)).join(' und ')}</span></div>` : ''}`
      : `<div class="res-face big">${meFace(120)}${place ? `<span class="sticker ${['', 'gold', 'silver', 'bronze'][place] ?? 'paper-st'} res-place tnum">${place}</span>` : ''}</div>`;
    const wrap = page(`result-phone finale-phone place-${place}${win ? ' win' : ''}`, `
      <div class="fin-hero">${win ? `<div class="confetti-bits always" aria-hidden="true"></div>${confetti(18)}` : ''}
        <p class="kicker">${win ? 'Abendsieg' : 'Siegerehrung'}</p>
        ${hero}
        <h1>${esc(text)}</h1>
        <p class="pts-line"><b class="gold">${d.total}</b> ${d.total === 1 ? 'Abendpunkt' : 'Abendpunkte'}</p>
      </div>
      ${boardCard(d.board)}
      <div class="awards">${(d.awards ?? []).map((x, i) => `<div class="award-pill card orden" style="--i:${i}"><small class="kicker">Orden</small><b>${esc(plain(x?.title ?? x))}</b></div>`).join('')}</div>
      <p class="muted kw-text">${icon('tv')}Schau auf den Fernseher!</p>`,
    me?.leader ? '<button id="next" class="pbtn">Zurück zur Lobby</button>' : waitPill(`${leaderName || 'Die Spielleitung'} bringt euch zurück in die Lobby`));
    el.append(wrap);
    once(el.querySelector('#next'), () => net.send({ type: 'continue', from: 'finale' }));
    if (win && celebrateOnce(`finale-${d.total}`)) { vibrate([100, 60, 100, 60, 400]); attention(); }
  },

  midnight(el, d) {
    const render = (x) => {
      el.innerHTML = '';
      if (x.happy) {
        el.append(h(`<div class="center midnight-phone happy"><div class="confetti-bits always" aria-hidden="true"></div>
          <div class="hero-ic pulse">${icon('party', { size: 72 })}</div><h1>Frohes neues Jahr!</h1>
          <p class="ny-year tnum">${x.happy}</p>
          <button id="rocket" aria-label="Meine Rakete starten">${icon('rocket')}<span>Meine Rakete starten</span></button>
          <p class="muted">So oft du willst – deine Rakete fliegt am Fernseher in deiner Farbe.</p></div>`));
        const launch = el.querySelector('#rocket');
        launch.onclick = () => {
          net.send({ type:'rocket' });
          launch.disabled = true;
          vibrate(60);
          setTimeout(() => { launch.disabled = false; }, 1250);
        };
        if (celebrateOnce(`happy-${x.happy}`)) {
          vibrate([200, 100, 200, 100, 600]);
          attention();
        }
      } else {
        el.append(h(`<div class="center midnight-phone"><div class="hero-ic pulse">${icon('clock', { size: 72 })}</div><h1>Gleich ist Mitternacht!</h1>
          <div class="big-count tnum" id="count"></div>
          <p class="muted">Schau auf den Fernseher und zähl laut mit!</p></div>`));
      }
    };
    render(d);
    return {
      update: render,
      event(msg) {
        if (msg.event !== 'countdown') return;
        const c = el.querySelector('#count');
        if (c) {
          c.textContent = msg.s;
          c.classList.remove('tick');
          void c.offsetWidth; // Animation neu starten
          c.classList.add('tick');
        }
        vibrate(msg.s <= 3 ? 120 : 40);
      },
    };
  },
};

/** Knopf nach dem ersten Tipp sperren (Doppeltipp, Nachschicken nach Funkloch); die nächste Ansicht baut ihn neu. */
function once(btn, fn) {
  btn?.addEventListener('click', () => {
    if (btn.disabled) return;
    btn.disabled = true;
    fn();
  });
}

/** Jubel (Vibration, Ton) nur einmal je Anlass – nicht bei jeder Neusynchronisation wieder. */
const celebrated = new Set();
function celebrateOnce(key) {
  if (celebrated.has(key)) return false;
  celebrated.add(key);
  return true;
}

// ---- Lobby ----------------------------------------------------------------------------
let sub = null; // 'words' | 'avatar' | null
let lobbyData = null; // letzte Lobby-Ansicht (für das Einstellungsblatt)
let settings = null; // offenes Einstellungsblatt { update(d), close() }

const MUSIC_LEVELS = [['off', 'Aus'], ['quiet', 'Leise'], ['normal', 'Normal']];
const SEASON_MODES = [['auto', 'Automatisch'], ['on', 'An'], ['off', 'Aus']];
const SEASON_NOTE = {
  auto: 'Vom 26. Dezember bis Neujahr im Silvester-Look mit Countdown und Mitternachts-Feuerwerk zum Jahreswechsel – sonst als Party-Arena.',
  on: 'Silvester-Look das ganze Jahr: Lichterkette, Partyhüte, Silvester-Fragen. Countdown und Feuerwerk gibt es nur zum echten Jahreswechsel.',
  off: 'Ganzjährige Party-Arena ohne Countdown, Mitternachts-Feuerwerk, Silvester-Deko und Silvester-Fragen.',
};

/** Segment-Auswahl (eine Option aktiv) mit aria-pressed; onPick(value) beim Antippen. */
function segment(label, choices, value, onPick) {
  const seg = h(`<div class="seg" role="group" aria-label="${esc(label)}"></div>`);
  for (const [v, text] of choices) {
    const b = h(`<button data-v="${esc(v)}">${esc(text)}</button>`);
    b.onclick = () => { setSegment(seg, v); onPick(v); };
    seg.append(b);
  }
  setSegment(seg, value);
  return seg;
}
function setSegment(seg, value) {
  for (const b of seg.children) {
    const on = b.dataset.v === value;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
}
/** Schalter An/Aus (aria-pressed) */
function setSwitch(btn, on) {
  btn.setAttribute('aria-pressed', String(on));
  btn.querySelector('.sw-state').textContent = on ? 'An' : 'Aus';
}

async function askWifi(d) {
  const ssid = await modal({ title: 'WLAN für Gäste', text: 'Name des WLANs – der Fernseher zeigt dazu einen QR-Code, mit dem Gäste direkt ins WLAN kommen. Leer lassen zum Ausblenden.', input: { value: d.wifiSsid, maxLength: 32, plain: true, placeholder: 'z. B. FritzBox 7590' }, buttons: [{ label: 'Abbrechen', value: null, kind: 'secondary' }, { label: 'Weiter', value: 'ok' }] });
  if (ssid === null) return;
  if (!ssid) return net.send({ type: 'setWifi', ssid: '' });
  const pass = await modal({ title: 'WLAN-Passwort', text: 'Steht dann im QR-Code auf dem Fernseher. Leer lassen bei offenem WLAN.', input: { maxLength: 63, plain: true }, buttons: [{ label: 'Abbrechen', value: null, kind: 'secondary' }, { label: 'Anzeigen', value: 'ok' }] });
  if (pass === null) return;
  net.send({ type: 'setWifi', ssid, pass });
}

const otherPlayers = (d) => d.players.filter((p) => p.connected && p.id !== d.myId);

async function handOff(d) {
  const others = otherPlayers(d);
  if (!others.length) return;
  const to = await menuModal('Spielleitung abgeben an …', others.map((p) => ({ label: p.name, value: p.id, kind: 'secondary' })));
  if (to) net.send({ type: 'setLeader', seat: to });
}

/**
 * Einstellungsblatt der Spielleitung (Ton, Anzeige, Modus, Abend). Der Zustand kommt live vom TV
 * (Lobby-Ansicht: audio, display, seasonMode) und wird im offenen Blatt nachgeführt, ohne es neu aufzubauen.
 */
function openSettings() {
  if (settings) return;
  if (!lobbyData || !me?.leader) return;
  const back = h(`<div class="modal-back sheet-back"><div class="modal card settings-sheet" role="dialog" aria-modal="true" aria-labelledby="set-title">
    <i class="grip" aria-hidden="true"></i><div class="set-head"><h2 id="set-title">Einstellungen</h2><button class="icon-btn set-close" aria-label="Einstellungen schließen">${icon('close')}</button></div>
    <div class="settings-body">
      <section class="set-sec"><h3 class="opt-label">Ton am Fernseher</h3>
        <button class="set-item set-muted" hidden><span class="set-txt"><b>${icon('muteLine')} Ton am TV ist aus</b><small>Antippen, um den Ton wieder einzuschalten</small></span></button>
        <div class="set-item"><div class="set-txt"><b>Musik</b></div><div data-slot="music"></div></div>
        <button class="set-item set-switch" data-k="fx"><span class="set-txt"><b>Soundeffekte</b><small>Klicks, Jubel und Signale im Spiel</small></span><span class="switch"><span class="sw-state"></span></span></button>
      </section>
      <section class="set-sec"><h3 class="opt-label">Anzeige</h3>
        <button class="set-item set-switch" data-k="eco"><span class="set-txt"><b>Effekte reduzieren</b><small>Weniger Feuerwerk und Glitzer – für langsame Fernseher</small></span><span class="switch"><span class="sw-state"></span></span></button>
        <button class="set-item set-switch" data-k="oled"><span class="set-txt"><b>TV dimmen, wenn nichts passiert</b><small>Dunkelt nach einer Weile ohne Eingabe ab – schont OLED-Bildschirme</small></span><span class="switch"><span class="sw-state"></span></span></button>
        <button class="set-item set-switch" data-k="react"><span class="set-txt"><b>Reaktionen am TV</b><small>Lacher, Applaus und Co. vom Handy steigen am Fernseher auf</small></span><span class="switch"><span class="sw-state"></span></span></button>
      </section>
      <section class="set-sec"><h3 class="opt-label">Modus</h3>
        <div class="set-item set-col"><div class="set-txt"><b>Silvester-Modus</b></div><div data-slot="season"></div><p class="set-note"></p></div>
      </section>
      <section class="set-sec"><h3 class="opt-label">Abend</h3>
        <button class="secondary set-act" data-a="wifi">${icon('wifi')}<span>WLAN für Gäste</span><small></small></button>
        <button class="secondary set-act" data-a="leader">${icon('people')}<span>Spielleitung abgeben</span><small></small></button>
      </section>
      <section class="set-sec"><h3 class="opt-label">Zurücksetzen</h3>
        <button class="danger set-act" data-a="reset">${icon('trash')}<span>Abendwertung zurücksetzen</span><small>Alle Punkte auf 0, Galerie leeren</small></button>
        <button class="danger set-act" data-a="fame">${icon('trash')}<span>Ruhmeshalle zurücksetzen</span><small>Siege, Orden und Rekorde aller Abende löschen</small></button>
      </section>
    </div>
  </div></div>`);
  const d0 = lobbyData;
  const music = segment('Musik', MUSIC_LEVELS, d0.audio?.music ?? 'quiet', (v) => net.send({ type: 'audio', kind: 'music', value: v }));
  back.querySelector('[data-slot="music"]').replaceWith(music);
  const season = segment('Silvester-Modus', SEASON_MODES, d0.seasonMode ?? 'auto', (v) => {
    back.querySelector('.set-note').textContent = SEASON_NOTE[v];
    net.send({ type: 'season', mode: v });
  });
  back.querySelector('[data-slot="season"]').replaceWith(season);
  const sw = (k) => back.querySelector(`.set-switch[data-k="${k}"]`);
  const mutedRow = back.querySelector('.set-muted');
  mutedRow.onclick = () => net.send({ type: 'mute', on: false });
  sw('fx').onclick = () => {
    const on = sw('fx').getAttribute('aria-pressed') !== 'true';
    setSwitch(sw('fx'), on);
    net.send({ type: 'audio', kind: 'fx', value: on ? 'normal' : 'off' });
  };
  for (const k of ['eco', 'oled', 'react']) {
    sw(k).onclick = () => {
      const on = sw(k).getAttribute('aria-pressed') !== 'true';
      setSwitch(sw(k), on);
      net.send({ type: 'display', option: k, on });
    };
  }
  const act = (a) => back.querySelector(`[data-a="${a}"]`);
  act('wifi').onclick = () => askWifi(lobbyData);
  act('leader').onclick = () => handOff(lobbyData);
  act('reset').onclick = async () => {
    if (await confirmModal('Abendwertung zurücksetzen?', 'Alle Abendpunkte gehen auf 0, und die Galerie wird geleert.', 'Zurücksetzen')) net.send({ type: 'resetTotals' });
  };
  act('fame').onclick = async () => {
    if (await confirmModal('Ruhmeshalle zurücksetzen?', 'Alle Siege, Orden und Rekorde aller bisherigen Abende sind dann weg – und zwar endgültig.', 'Alles löschen')) net.send({ type: 'fameReset' });
  };

  const update = (d) => {
    mutedRow.hidden = !d.muted;
    setSegment(music, d.audio?.music ?? 'quiet');
    setSwitch(sw('fx'), (d.audio?.fx ?? 'normal') !== 'off');
    setSwitch(sw('eco'), !!d.display?.eco);
    setSwitch(sw('oled'), !!d.display?.oled);
    setSwitch(sw('react'), d.display?.react !== false);
    const mode = SEASON_NOTE[d.seasonMode] ? d.seasonMode : 'auto';
    setSegment(season, mode);
    back.querySelector('.set-note').textContent = SEASON_NOTE[mode];
    act('wifi').querySelector('small').textContent = d.wifiSsid ? `Am Fernseher: „${d.wifiSsid}“ – ändern oder ausblenden` : 'QR-Code am Fernseher, damit Gäste ins WLAN kommen';
    const others = otherPlayers(d);
    act('leader').disabled = !others.length;
    act('leader').querySelector('small').textContent = others.length ? `An ${others.map((p) => p.name).join(', ')}` : 'Noch niemand sonst verbunden';
  };
  update(d0);

  const close = () => {
    back.remove();
    removeEventListener('keydown', onKey);
    settings = null;
  };
  const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.modal-back:not(.sheet-back)')) close(); };
  addEventListener('keydown', onKey);
  back.querySelector('.set-close').onclick = close;
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  document.body.append(back);
  back.querySelector('.set-close').focus({ preventScroll: true });
  settings = { update, close };
}

/** Bringt ein Element in der Lobby-Liste ganz ins Bild (bei sehr hohen Karten: Kopf oben). */
function reveal(el) {
  const sc = el.closest('.scroll');
  if (!sc) return;
  const r = el.getBoundingClientRect();
  const s = sc.getBoundingClientRect();
  const pad = 10;
  let top = null;
  if (r.height > s.height - 2 * pad || r.top < s.top + pad) top = sc.scrollTop + r.top - s.top - pad;
  else if (r.bottom > s.bottom - pad) top = sc.scrollTop + r.bottom - s.bottom + pad;
  if (top !== null) sc.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function mixCard(d, onCount) {
  let count = Number(store.get('mixCount')) || 5;
  // Einträge werden beim Antippen direkt geändert: bestätigt der TV, gibt es nichts neu aufzubauen;
  // lehnt er ab, unterscheidet sich seine Antwort und die Lobby zeigt wieder den echten Stand
  const games = d.mix ?? [];
  const players = d.players.filter((p) => p.connected).length;
  const card = h(`<div class="card game-card mix-card">
    <div class="head"><span class="mix-ic">${icon('party')}</span><div><h2>Party-Mix</h2>
    <div class="blurb">Kurze Runden am Stück – am Ende die große Siegerehrung.</div></div></div>
    <div><div class="opt-label">Anzahl Spiele</div><div class="seg mix-count" role="group" aria-label="Anzahl Spiele"></div></div>
    <div><div class="opt-label mix-label"></div><div class="mix-chips"></div><div class="mix-note"></div></div>
  </div>`);
  const seg = card.querySelector('.mix-count');
  for (const n of [3, 5, 7]) {
    const b = h(`<button data-v="${n}">${n}</button>`);
    b.onclick = () => {
      count = n;
      store.set('mixCount', String(n));
      setSegment(seg, String(n));
      onCount?.(count);
    };
    seg.append(b);
  }
  setSegment(seg, String(count));
  const chips = card.querySelector('.mix-chips');
  const note = card.querySelector('.mix-note');
  let ready = [];
  const refresh = () => {
    const picked = games.filter((g) => g.on);
    ready = picked.filter((g) => g.fits);
    card.querySelector('.mix-label').textContent = `Im Mix · ${picked.length} von ${games.length}`;
    note.textContent = !ready.length
      ? `Keins der gewählten Spiele passt zu ${players} ${players === 1 ? 'Person' : 'Leuten'}.`
      : games.some((g) => !g.fits) ? `Ausgegraut: passt nicht zu ${players} ${players === 1 ? 'Person' : 'Leuten'}.` : '';
    for (const b of chips.children) {
      const g = games.find((x) => x.id === b.dataset.id);
      b.classList.toggle('on', g.on);
      b.setAttribute('aria-pressed', String(g.on));
    }
    onCount?.(count, ready.length);
  };
  for (const g of games) {
    const b = h(`<button class="mix-chip ${g.fits ? '' : 'unfit'}" data-id="${esc(g.id)}" title="${esc(g.title)}" aria-label="${esc(g.title)}${g.fits ? '' : ' (passt gerade nicht)'}"><span class="ic" aria-hidden="true">${badge(g.id)}</span><span class="lb">${esc(g.label)}</span><span class="tick" aria-hidden="true">${icon('check')}</span></button>`);
    b.onclick = () => {
      if (g.on && games.filter((x) => x.on).length <= 2) {
        b.classList.remove('nope');
        void b.offsetWidth;
        b.classList.add('nope');
        vibrate(40);
        return phoneToast('Mindestens zwei Spiele bleiben im Mix');
      }
      g.on = !g.on;
      refresh();
      net.send({ type: 'mixPick', game: g.id, on: g.on });
    };
    chips.append(b);
  }
  if (d.hasPoints) {
    const fin = h(`<button class="secondary fin-now">${icon('trophy')} Siegerehrung jetzt zeigen</button>`);
    fin.onclick = () => net.send({ type: 'finale' });
    card.append(fin);
  }
  return { card, refresh, count: () => count, ready: () => ready.length };
}

/** Ist ein Platz erst kurz getrennt (Handy gesperrt?), vor dem Start nachfragen – sonst schaut er das ganze Spiel nur zu. */
async function okToStart(d) {
  const away = d.players.filter((p) => !p.connected && p.recent).map((p) => p.name);
  if (!away.length) return true;
  const who = away.length === 1 ? `${away[0]} ist` : `${away.slice(0, -1).join(', ')} und ${away[away.length - 1]} sind`;
  return confirmModal(`${who} gerade nicht verbunden – trotzdem starten?`, 'Wer nicht verbunden ist, schaut bei diesem Spiel nur zu.', 'Trotzdem starten');
}

/** Warteansicht für Mitspieler: wer leitet, was gerade ausgewählt wird (live). */
function waitCard(d) {
  const game = d.selection ? d.games.find((g) => g.id === d.selection) : null;
  const leader = d.players.find((p) => p.id === d.leaderId);
  const who = leader ? `<b class="pname" style="--pc:${esc(leader.color)}">${esc(leader.name)}</b>` : esc(d.leaderName || 'Die Spielleitung');
  return h(`<div class="card wait-card ${game ? 'picking' : ''}" style="${game ? `--ga:var(--g-${esc(game.id)})` : ''}">
    <div class="wait-lead">${leader ? face(leader, 30) : ''}<span>${game ? `${who} schaut sich gerade an` : `${who} sucht ein Spiel aus`}</span>${game ? '<span class="live">Live</span>' : ''}</div>
    <div class="wait-main">
      ${game ? `<div class="wait-pick">${badge(game.id)}</div>` : `<div class="wait-pick idle">${meFace(96)}</div>`}
      <h2>${game ? esc(game.title) : `Du bist dabei, ${esc(me?.name ?? '')}!`}</h2>
      <p class="muted wait-blurb">${game ? esc(game.blurb) : 'Schau auf den Fernseher – gleich geht’s los!'}</p>
    </div>
  </div>`);
}

/** Listenzeile mit Zeichen und Pfeil (Nebenwege: Avatar, Begriffe, Name). */
const rowBtn = (cls, ic, title, sub = '') => h(`<button class="list-row ${cls}"><span class="lr-ic">${icon(ic)}</span><span class="lr-t"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>${icon('chevron')}</button>`);

function lobbyView(el, data) {
  const optState = JSON.parse(store.get('options') || '{}');
  let d = data;
  let selected = data.selection;
  let sketch = null;
  lobbyData = data;

  function render() {
    sketch?.destroy();
    sketch = null;
    el.innerHTML = '';
    rememberPeople(d.players);
    leaderName = d.leaderName || '';
    for (const g of d.games ?? []) gameTitles.set(g.id, g.title);
    const thumb = d.players.find(p => p.id === d.myId)?.thumb;
    portrait = thumb?.startsWith('data:image/') ? thumb : '';
    meHtml = null; // Bild kann neu sein
    setMe(me, ctl);
    setEvening(d.total);
    if (sub === 'words') return renderWords();
    if (sub === 'avatar') return renderAvatar();
    const online = d.players.filter((p) => p.connected).length;
    const players = d.players.map((p) => {
      const mine = p.id === d.myId;
      return `<span class="pchip ${p.connected ? '' : 'off'} ${mine ? 'me' : ''}" style="--pc:${esc(p.color)}">${face(p, 52, { self: mine })}${p.id === d.leaderId ? `<span class="lead" title="Spielleitung">${icon('star')}</span>` : ''}<span class="pn">${esc(p.name)}${mine ? ' <small>(du)</small>' : ''}</span></span>`;
    }).join('');
    const pg = h('<div class="page lobby-page"><div class="scroll lobby-phone"></div><div class="foot"></div></div>');
    const wrap = pg.querySelector('.lobby-phone');
    const foot = pg.querySelector('.foot');
    scrollHint(wrap);
    wrap.append(h(`<div class="card lobby-card"><div class="lobby-top"><div class="opt-label">Dabei · ${online} von 4</div>
      ${online === d.players.length && online > 1 ? '<span class="all-in">Alle da</span>' : ''}</div><div class="players">${players}</div></div>`));

    if (!me?.hasAvatar) {
      const nudge = h(`<button class="avatar-nudge"><span class="nudge-ic">${icon('pencil')}</span><span><b>Mal dir einen Avatar!</b><small>Erscheint auf dem Fernseher</small></span>${icon('chevron')}</button>`);
      nudge.onclick = () => { sub = 'avatar'; render(); };
      wrap.append(nudge);
    }

    if (me?.leader) {
      const tools = h('<div class="lead-tools"></div>');
      // Ruhmeshalle offen: Einstellungen nur als Zeichen, damit „Ruhmeshalle schließen“ einzeilig bleibt
      const setBtn = h(d.fame && d.page == null
        ? `<button class="secondary icon-only" id="settings-open" aria-label="Einstellungen">${icon('gear')}</button>`
        : `<button class="secondary" id="settings-open">${icon('gear')}Einstellungen</button>`);
      setBtn.onclick = openSettings;
      tools.append(setBtn);
      // Ruhmeshalle am TV öffnen/schließen (nicht gleichzeitig mit der Galerie)
      if (d.page == null) {
        const fameBtn = h(`<button class="secondary" id="fame-open">${icon('trophy')}${d.fame ? 'Ruhmeshalle schließen' : 'Ruhmeshalle'}</button>`);
        fameBtn.onclick = () => net.send({ type: 'fame', open: !d.fame });
        tools.append(fameBtn);
      }
      if (d.pages && !d.fame) {
        const galleryButton = (label, page, aria, ic = '') => {
          const btn = h(`<button class="secondary" ${aria ? `aria-label="${aria}"` : ''}>${ic}${label}</button>`);
          btn.onclick = () => net.send({ type: 'gallery', page });
          tools.append(btn);
        };
        if (d.page == null) galleryButton('Galerie des Abends', 0, '', icon('image'));
        else {
          tools.classList.add('gallery-open');
          if (d.page > 0) galleryButton('', d.page - 1, 'Vorige Seite', `<span class="flip">${icon('chevron')}</span>`);
          galleryButton('Galerie schließen', null);
          if (d.page + 1 < d.pages) galleryButton('', d.page + 1, 'Nächste Seite', icon('chevron'));
        }
      }
      wrap.append(tools);
      const start = h(`<button class="pbtn mix-start" id="party-start">Party starten!</button>`);
      const note = h('<p class="foot-note"></p>');
      const mix = mixCard(d, (count, ready = mix?.ready?.() ?? 0) => {
        start.disabled = !ready;
        note.innerHTML = ready ? `<b>Party-Mix</b> · ${count} Spiele · ${online === 1 ? 'du bist bereit' : `alle ${online} bereit`}` : 'Kein passendes Spiel im Mix';
      });
      wrap.append(mix.card);
      mix.refresh();
      start.onclick = async () => { if (await okToStart(d)) net.send({ type: 'startMix', count: mix.count() }); };
      foot.append(note, start);
      wrap.append(h(`<div class="sec-title"><span>Oder ein einzelnes Spiel</span><small>${d.games.length} Spiele</small></div>`));
      const grid = h('<div class="catalog"></div>');
      wrap.append(grid);
      for (const g of d.games) {
        const opts = optState[g.id] || (optState[g.id] = {});
        const card = h(`<div class="card game-card ${g.playable ? '' : 'locked'}" style="--ga:var(--g-${esc(g.id)})">
          <button class="head secondary" aria-expanded="${selected === g.id}">${badge(g.id)}<span>${esc(g.title)}</span>${g.playable ? '' : `<small class="lock-tag">${icon('lock')}${esc(g.reason)}</small>`}</button>
          <div class="blurb">${esc(g.blurb)}</div>
        </div>`);
        for (const o of g.options) {
          if (!o.choices.some((c) => c.value === opts[o.key])) opts[o.key] = o.default;
          const seg = h(`<div><div class="opt-label">${esc(o.label)}</div><div class="seg" role="group" aria-label="${esc(o.label)}"></div></div>`);
          for (const c of o.choices) {
            const b = h(`<button class="${opts[o.key] === c.value ? 'on' : ''}" aria-pressed="${opts[o.key] === c.value}">${esc(c.label)}</button>`);
            b.onclick = () => {
              opts[o.key] = c.value;
              store.set('options', JSON.stringify(optState));
              seg.querySelectorAll('button').forEach((x) => { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); });
              b.classList.add('on');
              b.setAttribute('aria-pressed', 'true');
            };
            seg.lastElementChild.append(b);
          }
          card.append(seg);
        }
        const go = h(`<button class="pbtn game-go" ${g.playable ? '' : 'disabled'}>${g.playable ? 'Los geht’s!' : `${icon('lock')} Spielbar ${esc(g.reason)}`}</button>`);
        go.onclick = async () => { if (await okToStart(d)) net.send({ type: 'startGame', game: g.id, options: opts }); };
        card.append(go);
        card.classList.toggle('open', selected === g.id);
        card.querySelector('.head').onclick = () => {
          selected = selected === g.id ? null : g.id;
          net.send({ type: 'previewGame', game: selected });
          if (d.page != null) net.send({ type:'gallery',page:null });
          for (const item of grid.children) {
            const active = item === card && !!selected;
            item.classList.toggle('open', active);
            item.querySelector('.head').setAttribute('aria-expanded', String(active));
          }
          if (selected) requestAnimationFrame(() => reveal(card));
        };
        grid.append(card);
      }
      const away = d.players.filter((p) => !p.connected);
      if (away.length) {
        const card = h(`<div class="card away-card"><div class="opt-label">Getrennte Plätze</div></div>`);
        for (const p of away) {
          const row = h(`<div class="row">${face(p, 32)}<span style="flex:1">${esc(p.name)}</span><button class="small danger">Platz freigeben</button></div>`);
          row.querySelector('button').onclick = async () => {
            if (await confirmModal(`${p.name} entfernen?`, 'Die Abendpunkte dieses Platzes gehen verloren.', 'Entfernen')) net.send({ type: 'kick', seat: p.id });
          };
          card.append(row);
        }
        wrap.append(card);
      }
    } else {
      wrap.append(waitCard(d));
      foot.innerHTML = waitPill(`${d.leaderName || 'Die Spielleitung'} startet das Spiel – du musst nichts tun`);
    }

    // Persönliches: Avatar, eigene Begriffe, Name
    const mine = h('<div class="me-tools"></div>');
    if (me?.hasAvatar) {
      const av = rowBtn('av-btn', 'pencil', 'Avatar bearbeiten');
      av.onclick = () => { sub = 'avatar'; render(); };
      mine.append(av);
    }
    const wordsBtn = rowBtn('words-btn', 'image', 'Eigene Begriffe', `${d.myWords.length} für Malen &amp; Raten`);
    wordsBtn.onclick = () => { sub = 'words'; render(); };
    mine.append(wordsBtn);
    const rename = rowBtn('rename-btn', 'pencil', 'Namen ändern');
    rename.onclick = async () => {
      const n = await modal({ title: 'Neuer Name', input: { value: store.get('name') || '', maxLength: 12 }, buttons: [{ label: 'Abbrechen', value: null, kind: 'secondary' }, { label: 'Speichern', value: 'ok' }] });
      if (n) { store.set('name', n.slice(0, 12)); net.send({ type: 'rename', name: n }); }
    };
    mine.append(rename);
    wrap.append(mine);
    el.append(pg);
  }

  function renderWords() {
    const wrap = page('words-page', `
      <div class="card">
        <h2>Eigene Begriffe</h2>
        <p class="muted small-text">Bleiben auf dem Fernseher gespeichert. Deine eigenen Begriffe bekommst du nur zum Malen, nie zum Raten. Mehrere mit Komma trennen.</p>
        <div class="row field"><input type="text" id="w" maxlength="200" placeholder="z. B. Onkel Herberts Toupet" autocomplete="off" enterkeyhint="send"><button id="add" aria-label="Hinzufügen">+</button></div>
      </div>
      <div class="card"><div class="opt-label">Deine Begriffe (${d.myWords.length})</div><div class="wordlist" id="list"></div></div>
      <p class="muted small-text" style="text-align:center">Insgesamt ${d.customCount} ${d.customCount === 1 ? 'eigener Begriff' : 'eigene Begriffe'} von allen</p>`,
    '<button class="pbtn" id="back">Fertig</button>');
    const list = wrap.querySelector('#list');
    if (!d.myWords.length) list.innerHTML = '<span class="muted">Noch keine.</span>';
    for (const w of d.myWords) {
      const item = h(`<span class="w">${esc(w)}<button aria-label="löschen">${icon('close')}</button></span>`);
      item.querySelector('button').onclick = () => net.send({ type: 'removeWord', word: w });
      list.append(item);
    }
    const input = wrap.querySelector('#w');
    const add = () => {
      const v = input.value.trim();
      if (!v) return;
      net.send({ type: 'addWords', words: [v] });
      input.value = '';
      input.focus();
    };
    wrap.querySelector('#add').onclick = add;
    input.onkeydown = (e) => { if (e.key === 'Enter') add(); };
    wrap.querySelector('#back').onclick = () => { sub = null; render(); };
    el.append(wrap);
  }

  function renderAvatar() {
    sketch = avatarEditor(el, {
      done: () => { sub = null; render(); },
    });
  }

  render();
  return {
    update(nd) {
      const prev = d;
      d = nd;
      lobbyData = nd;
      if (settings) me?.leader ? settings.update(nd) : settings.close();
      // Nichts Sichtbares geändert (z. B. Bestätigung der eigenen Vorschau-Wahl) → nicht neu aufbauen,
      // sonst springt die Liste bzw. bricht das sanfte Scrollen zur geöffneten Kachel ab
      const plain = ({ selection: _s, page, ...rest }) => `${page ?? null}|${JSON.stringify(rest)}`;
      const same = plain(prev) === plain(nd);
      const sel = nd.selection ?? null;
      if (same && sel === (selected ?? null) && sub !== 'words') return;
      selected = sel; // Der TV kennt die Vorschau (z. B. nach Wechsel der Spielleitung)
      if (sub === 'avatar') return; // nicht beim Malen stören
      if (sub === 'words') {
        // Nur neu aufbauen, wenn sich an den Begriffen etwas geändert hat (sonst schließt iOS die Tastatur)
        if (JSON.stringify(prev.myWords) === JSON.stringify(nd.myWords) && prev.customCount === nd.customCount) return;
        const input = el.querySelector('#w');
        const value = input?.value ?? '';
        const focused = document.activeElement === input;
        render();
        const ni = el.querySelector('#w');
        if (ni) { ni.value = value; if (focused) ni.focus(); }
      } else {
        // Scrollposition halten, wenn z. B. Gäste dazukommen, während die Spielleitung die Liste durchsieht
        const top = el.querySelector('.scroll')?.scrollTop ?? 0;
        render();
        const sc = el.querySelector('.scroll');
        if (sc) sc.scrollTop = top;
      }
    },
    destroy() {
      // Ansicht wechselt mitten im Malen (Spielstart, Mitternacht) → Avatar nicht wegwerfen, sondern speichern
      if (sub === 'avatar' && me) sketch?.keep?.(); // ohne Platz (übernommen) nichts mehr schicken
      sketch?.destroy();
      settings?.close();
      lobbyData = null;
      sub = null; // nach dem Spiel wieder in der normalen Lobby landen
    },
  };
}

// ---- Avatar-Editor ----------------------------------------------------------------------
const AV_SIZES = [0.01, 0.022, 0.045, 0.075];
const AV_MAX_STROKES = 80; // so viele nimmt der TV an

/** Avatar malen: Pinsel, Radierer, Sticker, Hintergrund, Live-Vorschau im TV-Rahmen. Gibt die Zeichenfläche zurück. */
function avatarEditor(el, { done }) {
  let color = COLORS[0];
  let size = AV_SIZES[1];
  let erasing = false;
  let sticker = null;
  const saved = me?.hasAvatar ? parseJson(store.get('avatar')) : null;
  let bg = saved && 'bg' in saved ? saved.bg : DEFAULT_BG;
  const pc = me?.color ?? '#FF7A3D';
  const wrap = h(`<div class="page av-page"><div class="scroll av-editor">
    <div class="av-top"><h2>Mal dich selbst!</h2><div class="av-preview" title="So erscheinst du auf dem Fernseher">${icon('tv')}<div class="av-preview-shots"></div></div></div>
    <div class="avatar-board"><canvas></canvas><div class="av-hint" hidden></div></div>
    <div class="seg av-tabs" role="tablist" aria-label="Werkzeuge">
      <button data-tab="pen" role="tab">Stift</button><button data-tab="st" role="tab">Sticker</button><button data-tab="bg" role="tab">Hintergrund</button></div>
    <div class="av-pane" data-pane="pen">
      <div class="palette"></div>
      <div class="tools">
        ${AV_SIZES.map((s, i) => `<button class="secondary" data-size="${i}" aria-label="Pinselgröße ${i + 1}"><span class="size" style="width:${5 + i * 6}px;height:${5 + i * 6}px"></span></button>`).join('')}
        <button class="secondary" id="erase" aria-label="Radierer">${icon('eraser')}</button>
        <button class="secondary" id="undo" aria-label="Rückgängig">${icon('undo')}</button>
        <button class="secondary danger-ic" id="clear" aria-label="Alles löschen">${icon('trash')}</button>
      </div>
    </div>
    <div class="av-pane av-section" data-pane="st" hidden><p class="muted av-tip">Antippen, dann auf dein Bild tippen</p><div class="av-stickers"></div></div>
    <div class="av-pane av-section" data-pane="bg" hidden><div class="av-bgs"></div></div>
  </div>
  <div class="foot foot-split"><button class="secondary" id="cancel">Abbrechen</button><button class="pbtn" id="save">Speichern</button></div></div>`);
  el.append(wrap);
  const hint = wrap.querySelector('.av-hint');
  const preview = wrap.querySelector('.av-preview-shots');
  // Reiter: je Reiter nur ein Inhalt – passt ohne Scrollen auf 390×780
  const tabs = wrap.querySelector('.av-tabs');
  const pickTab = (t) => {
    setSegment(tabs, t);
    for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.tab === t));
    wrap.querySelectorAll('.av-pane').forEach((p) => { p.hidden = p.dataset.pane !== t; });
  };
  for (const b of tabs.children) { b.dataset.v = b.dataset.tab; b.onclick = () => pickTab(b.dataset.tab); }
  pickTab('pen');
  let previewTimer = 0;
  const data = () => {
    const strokes = sketch.strokes.map((x) => ({ c: x.e ? resolveBg(bg, pc) : x.c, w: x.w, p: x.p }));
    const av = bg === DEFAULT_BG ? { strokes } : { strokes, bg: resolveBg(bg, pc) };
    if (sketch.strokes.some((x) => x.h)) av.hat = true;
    return av;
  };
  const updatePreview = () => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      const p = { name: me?.name ?? '?', color: pc, avatar: sketch.strokes.length ? data() : null };
      preview.innerHTML = avatarHtml(p, 26, { festive: false }) + avatarHtml(p, 36, { festive: false }) + avatarHtml(p, 48, { festive: season });
      wrap.querySelector('#save').textContent = sketch.strokes.length || !me?.hasAvatar ? 'Speichern' : 'Figur statt Bild';
    }, 120);
  };
  let dirty = false; // seit dem Öffnen etwas geändert?
  let loaded = false;
  const sketch = new Sketch(wrap.querySelector('canvas'), {
    color: () => (erasing ? resolveBg(bg, pc) : color),
    size: () => (erasing ? Math.min(0.08, size * 1.6) : size),
    background: resolveBg(bg, pc),
    canStart: () => {
      if (sketch.strokes.length < AV_MAX_STROKES) return true;
      phoneToast('Dein Avatar ist voll – nimm etwas zurück');
      return false;
    },
    tap: (pt) => {
      if (!sticker) return null;
      const list = stickerStrokes(sticker, pt[0], pt[1], { color: pc });
      if (sketch.strokes.length + list.length > AV_MAX_STROKES) {
        phoneToast('Kein Platz mehr für diesen Sticker');
        return [];
      }
      if (sticker === 'hat' && list.length) list[0].h = 1; // eigener Partyhut → TV setzt keinen zweiten auf
      pickSticker(null);
      return list;
    },
    onStart: (s) => { if (erasing) s.e = 1; },
    onChange: () => { dirty = loaded; updatePreview(); },
  });
  if (saved?.strokes?.length) sketch.load(saved.strokes);
  loaded = true;

  // Farben (+ Radierer als eigener Knopf)
  const pal = wrap.querySelector('.palette');
  const eraseBtn = wrap.querySelector('#erase');
  const markColor = () => {
    pal.querySelectorAll('.c').forEach((x) => x.classList.toggle('on', !erasing && x.dataset.c === color));
    eraseBtn.classList.toggle('on', erasing);
  };
  for (const c of COLORS) {
    const b = h(`<button class="c" data-c="${c}" style="background:${c}" aria-label="Farbe"></button>`);
    b.onclick = () => { color = c; erasing = false; pickSticker(null); markColor(); };
    pal.append(b);
  }
  eraseBtn.onclick = () => { erasing = !erasing; pickSticker(null); markColor(); };
  markColor();

  // Pinselgrößen
  const sizeBtns = wrap.querySelectorAll('[data-size]');
  const markSize = () => sizeBtns.forEach((b) => b.classList.toggle('on', AV_SIZES[b.dataset.size] === size));
  sizeBtns.forEach((b) => { b.onclick = () => { size = AV_SIZES[b.dataset.size]; pickSticker(null); markSize(); }; });
  markSize();

  // Sticker: Vorschau-Symbole werden aus denselben Strichen gemalt, die später im Avatar landen
  const stBox = wrap.querySelector('.av-stickers');
  function pickSticker(id) {
    sticker = id;
    stBox.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.st === id));
    hint.hidden = !id;
    if (id) hint.textContent = `Tippe, wo ${STICKERS.find((x) => x.id === id).label} hin soll`;
  }
  for (const st of STICKERS) {
    const b = h(`<button class="secondary" data-st="${st.id}" aria-label="${esc(st.label)}"><canvas width="96" height="96"></canvas></button>`);
    const g = b.querySelector('canvas').getContext('2d');
    for (const s of stickerStrokes(st.id, 0.5, 0.5, { color: pc, scale: 2.2 })) drawStroke(g, s, 96, 96);
    b.onclick = () => pickSticker(sticker === st.id ? null : st.id);
    stBox.append(b);
  }

  // Hintergründe (null = helle Spielerfarbe)
  const bgBox = wrap.querySelector('.av-bgs');
  const markBg = () => bgBox.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', AVATAR_BGS[i] === bg));
  for (const c of AVATAR_BGS) {
    const b = h(`<button class="c" style="background:${resolveBg(c, pc)}" aria-label="${c === null ? 'Hintergrund in deiner Farbe' : 'Hintergrund'}"></button>`);
    b.onclick = () => {
      bg = c;
      for (const x of sketch.strokes) if (x.e) x.c = resolveBg(bg, pc); // Radierer-Striche wandern mit
      sketch.setBackground(resolveBg(bg, pc));
      dirty = true;
      markBg();
      updatePreview();
    };
    bgBox.append(b);
  }
  markBg();
  updatePreview();

  wrap.querySelector('#undo').onclick = () => sketch.undo();
  wrap.querySelector('#clear').onclick = () => sketch.clear();
  wrap.querySelector('#cancel').onclick = done;
  const save = () => {
    const av = data();
    net.send({ type: 'avatar', ...av });
    store.set('avatar', JSON.stringify({ strokes: sketch.strokes.map(({ c, w, p, e, h: hat }) => ({ c, w, p, ...(e ? { e } : {}), ...(hat ? { h: 1 } : {}) })), bg }));
  };
  wrap.querySelector('#save').onclick = () => {
    if (sketch.strokes.length) save();
    else if (me?.hasAvatar) {
      net.send({ type: 'avatar', strokes: [] }); // zurück zur gezeichneten Standard-Figur
    }
    done();
  };
  // Beim erzwungenen Verlassen (Ansichtswechsel) Ungespeichertes behalten – nur wenn wirklich gemalt wurde
  sketch.keep = () => { if (dirty && sketch.strokes.length) save(); };
  return sketch;
}

function parseJson(s) {
  try { return JSON.parse(s); } catch { return null; }
}

// Erstes Tippen entsperrt Ton (für „Du bist dran“-Signal auf dem iPhone)
// iOS legt den Ton beim Sperren schlafen → bei jedem Tippen und beim Zurückkehren wieder wecken
// pointerdown zählt auf Touch-Geräten nicht als Nutzeraktion (Safari weckt den Ton dort nicht) → auch beim Loslassen
for (const t of ['pointerdown', 'pointerup', 'touchend', 'click']) addEventListener(t, unlockAudio, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') unlockAudio(); });

// Test-Haken (nur mit ?debug=1): aktuelle Ansicht lesen und Spielaktionen schicken (Störungstests, e2e/chaos-kit.mjs)
if (new URLSearchParams(location.search).has('debug')) {
  window.__phone = {
    get view() { return current?.name ?? null; },
    get data() { return lastView; },
    get renders() { return renders; },
    get me() { return me; },
    get ctl() { return ctl; },
    get paused() { return document.body.classList.contains('is-paused'); },
    get online() { return net.open; },
    game: (data) => api.game(data),
    send: (data) => net.send(data),
  };
}
