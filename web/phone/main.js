import { badge } from '../shared/art.js';
import { icon, awardIcon } from '../shared/icons.js';
// Handy-Controller: zeigt, was der TV vorgibt (Nachrichten {type:'view', view, …}).
import { PlayerConnection } from '../shared/net.js';
import { PHONE_VIEWS } from '../games/phone-registry.js';
import { COLORS, drawStroke } from '../games/draw/shared.js';
import { esc, h, store, modal, confirmModal, unlockAudio, attention, vibrate, countdown, face, rememberPeople, setPeople, setSelfFace } from './ui.js';
import { gameTitles, setMyName, confetti, plain } from './kit.js';
import { backCloses } from './backnav.js';
import { Sketch } from './sketch.js';
import { avatarHtml, avatarThumb, BAR_FACE } from '../tv/avatar.js';
import { AVATAR_BGS, DEFAULT_BG, STICKERS, resolveBg, stickerStrokes } from '../shared/avatar-art.js';
import { keepAwake } from './awake.js';
import { ReactionBar } from './reactions.js';
import { errorReporter } from './report.js';
import { gameFacts } from '../core/game-meta.js';
import { keepsakes } from './keepsakes.js';
import { voteView, voteButton } from './vote.js';
import { soloCard } from './solo.js';
import { rulesListHtml } from '../games/kit/howto.js';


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

// Verbindung: je Zustand genau eine Aussage und höchstens eine Handlung (#conn[data-state]):
//   retry  – schmale Leiste unter der Kopfzeile „Verbindung wird wiederhergestellt …“ (Ansicht bleibt bedienbar)
//   failed – nach 15 s ohne Erfolg ein Blatt von unten mit konkreter Hilfe und „Nochmal versuchen“
//            (verbindet neu, ohne die Seite neu zu laden – Getipptes bleibt stehen)
//   tab    – die Arena ist in einem anderen Tab offen („Hier weiterspielen“ lädt neu)
//   full   – zu viele Geräte; es geht von selbst weiter, keine Handlung
// Wieder verbunden → Blatt bzw. Leiste zu; die Ansicht wird aktualisiert statt neu aufgebaut (show → update).
// Das Blatt fängt keine Tipps ab – nur sein Knopf.
const connEl = document.getElementById('conn');
let connTimer = null;
const CONN_FAIL_MS = 15_000;
const connSheet = (art, title, text, steps, btn) => `<div class="conn-sheet" role="alertdialog" aria-labelledby="conn-h"><i class="grip" aria-hidden="true"></i>
  <div class="conn-art">${icon(art, { size: 64 })}<span>${icon('cross', { size: 30 })}</span></div>
  <h2 id="conn-h">${title}</h2><p class="muted">${text}</p>
  ${steps.length ? `<ol class="conn-steps">${steps.map((x) => `<li>${x}</li>`).join('')}</ol>` : ''}
  ${btn ? `<button class="pbtn" id="reconnect">${btn}</button>` : ''}</div>`;
const reportError = errorReporter((m) => net.send(m)); // Fehler → TV-Debug-Overlay (PROTOCOL.md: clientError)
reportError.install();
function connShow(kind, html, state, onAct) {
  connEl.hidden = false;
  connEl.className = kind;
  connEl.dataset.state = state;
  connEl.innerHTML = html;
  document.body.classList.toggle('is-offline', kind !== 'off');
  const btn = connEl.querySelector('#reconnect');
  if (btn) btn.onclick = onAct;
}
/** Neuer Versuch: Leiste zeigen und erst nach weiteren 15 s ohne Erfolg die Hilfe. */
function connRetry() {
  clearTimeout(connTimer);
  connShow('strip', '<span class="conn-spin" aria-hidden="true"></span><b role="status">Verbindung wird wiederhergestellt …</b>', 'retry');
  connTimer = setTimeout(() => {
    connShow('sheet', connSheet('tv', 'Fernseher nicht erreichbar', 'Deine Punkte sind sicher. Prüf kurz:',
      ['Läuft die Arena-App am Fernseher noch?', 'Ist dein Handy im selben WLAN wie der Fernseher?'], `${icon('refresh')} Nochmal versuchen`), 'failed', () => {
      connRetry();
      net.reconnect();
    });
  }, CONN_FAIL_MS);
}
let wasOffline = false; // für keeps.resume() nach einer Neuverbindung
const net = new PlayerConnection(deviceId, onMessage, (online, code) => {
  if (code === 4000) {
    // Dasselbe Handy hat die Arena in einem anderen Tab geöffnet – dieser Tab ist abgemeldet
    clearTimeout(connTimer);
    connShow('sheet', connSheet('phone', 'Die Arena ist in einem anderen Tab offen', 'Hier ruht dein Platz gerade.', [], `${icon('refresh')} Hier weiterspielen`), 'tab', () => location.reload());
    return;
  }
  if (code === 4003) {
    // Server-Grenze erreicht (PROTOCOL.md) – net.js versucht es selbst in 10 s wieder
    clearTimeout(connTimer);
    connShow('sheet', connSheet('people', 'Zu viele Geräte verbunden', 'Schließ die Arena auf Handys, die nicht mitspielen – es geht gleich von selbst weiter.', [], ''), 'full');
    return;
  }
  const down = !online;
  if (!down) {
    if (wasOffline) setTimeout(() => keeps.resume(), 0); // Andenken-Blatt offen? Verlorene Anfragen neu stellen
    wasOffline = false;
    clearTimeout(connTimer);
    connEl.hidden = true;
    connEl.className = '';
    delete connEl.dataset.state;
    connEl.innerHTML = '';
    document.body.classList.remove('is-offline');
    return;
  }
  wasOffline = true;
  if (!connEl.hidden) return; // Leiste oder Blatt steht schon – nicht bei jedem Fehlversuch neu anfangen
  connRetry();
}, { beforeFlush: join });

const keeps = keepsakes((m) => net.send(m)); // Andenken: Bilder und Sprüche des Abends (web/phone/keepsakes.js)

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
  if (current?.name !== 'join') show({ view: 'join', claimable: [], local: true }); // freie Plätze kommen gleich vom TV
  // Jede Nachricht eines Geräts ohne Platz beantwortet der TV mit der Beitrittsseite samt freien Plätzen
  net.sendRaw({ type: 'hello' });
}

function onMessage(msg) {
  if (msg.type === 'hb') return;
  if (msg.season !== undefined) setSeason(msg.season);
  if (msg.people) setPeople(msg.people); // vor setMe: Die Kopfzeile zeigt das eigene Gesicht
  if (msg.me !== undefined) setMe(msg.me, msg.ctl);
  // Aussetzen: kein Pausenschleier über der eigenen Karte („Bin wieder da“ bleibt antippbar)
  if (msg.paused !== undefined) setPaused(msg.me?.away ? null : msg.paused, pauseReason(msg));
  if (msg.react !== undefined) reactBar.setEnabled(msg.react);
  if (msg.ask !== undefined) setAsk(msg.ask);
  if (msg.askKind !== undefined) askState = { kind: msg.askKind, fixed: String(msg.fixedName ?? '') };
  if (msg.type === 'rejoin') return join();
  if (keeps.onMessage(msg)) return;
  if (msg.type === 'event' && msg.event === 'leaderAsk') return; // trägt nur `ask` (oben)
  if (msg.type === 'event' && msg.event === 'rules') return showRulesSheet(msg);
  if (msg.type === 'view') return show(msg);
  if (msg.type === 'event' && msg.event === 'toast') return phoneToast(String(msg.text ?? ''));
  if (msg.type === 'event' && msg.event === 'reactCool') return reactBar.cool(Number(msg.ms));
  if (msg.type === 'event') current?.inst?.event?.(msg);
}

let portrait = '';
let evening = null; // eigene Abendpunkte (Lobby, Ergebnis, Finale) – Pille in der Kopfzeile
let leaderName = ''; // wer leitet (aus der Lobby) – „Anna hat pausiert“, „Anna startet gleich“
/** Was „Spielleitung übernehmen?“ gerade bewirkt (vom TV, Room.askKind): ask | standIn | now – und wer fest leitet. */
let askState = { kind: 'ask', fixed: '' };
let meHtml = null; // zuletzt gezeichnete Kopfzeile – nur bei Änderung neu bauen (Knöpfe nicht unter dem Finger tauschen)

/**
 * Gemalter Avatar aus dem Speicher – nur in gültiger Form: Kaputter Speicher (falsches Format, null-Einträge) darf das
 * Handy nicht lahmlegen. Liefert { strokes, bg? } (strokes evtl. leer) oder null.
 */
function readSavedAvatar() {
  const saved = parseJson(store.get('avatar'));
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null;
  const strokes = Array.isArray(saved.strokes) ? saved.strokes.filter((x) => x && typeof x === 'object' && Array.isArray(x.p)) : [];
  return { ...saved, strokes };
}

/** Eigenes Gesicht in gutem Format: gemalter Avatar aus dem Speicher (falls der TV ihn hat), sonst Lobby-Bild. */
function ownAvatar() {
  if (!me?.hasAvatar) return null;
  const saved = readSavedAvatar();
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

/**
 * Avatar vom letzten Abend: Kennt der TV für diesen Platz keinen Avatar (neuer Abend, neuer Raum), aber das Handy hat
 * noch die Striche, schickt es sie einmal von selbst mit – außer man hat zuletzt bewusst die Figur gewählt.
 * Größe und Format prüft der TV wie bei einem frisch gemalten Avatar (sanitizeAvatar).
 */
let avatarOffered = false;
function restoreAvatar() {
  if (me?.hasAvatar) avatarOffered = false; // angekommen – bei einem neuen Raum später erneut anbieten
  if (avatarOffered || !me || me.hasAvatar || store.get('avatarOff') === '1') return;
  const saved = readSavedAvatar();
  if (!saved?.strokes?.length) return;
  avatarOffered = true; // nur einmal – lehnt der TV ab, nicht in einer Schleife nachschicken
  const av = savedAvatar(saved, me.color);
  net.send({ type: 'avatar', ...av });
}

/** Gespeicherte Striche → Avatar wie aus dem Editor (Radierer und Hintergrund in der aktuellen Spielerfarbe). */
function savedAvatar(saved, pc) {
  const bg = 'bg' in saved ? saved.bg : DEFAULT_BG;
  const strokes = saved.strokes.map((x) => ({ c: x.e ? resolveBg(bg, pc) : x.c, w: x.w, p: x.p }));
  const av = bg === DEFAULT_BG ? { strokes } : { strokes, bg: resolveBg(bg, pc) };
  if (saved.strokes.some((x) => x.h)) av.hat = true;
  return av;
}

function setMe(m, c) {
  if (!m || m.color !== me?.color) portrait = '';
  const wasLead = !!me?.leader;
  me = m;
  try {
    restoreAvatar();
  } catch (err) {
    reportError(err, 'Avatar vom letzten Abend'); // nie die Ansicht blockieren
  }
  ctl = c ?? null;
  setMyName(m?.name);
  reactBar.setSeated(!!m);
  // Den Namen merken, den der TV vergeben hat (z. B. „Anna 2“) – sonst landet ein Wiedereinstieg per Name am falschen Platz
  if (m?.name && store.get('name') !== m.name) store.set('name', m.name);
  // … und getrennt davon, auf welchem Platz dieses Handy zuletzt saß (bleibt nach „Abend verlassen“ für „Als Ben zurück“)
  if (m?.name && store.get('lastName') !== m.name) store.set('lastName', m.name);
  if (m) document.documentElement.style.setProperty('--me', m.color);
  document.body.classList.toggle('seated', !!m);
  const html = !m
    ? `<span class="brand-dot" aria-hidden="true">${icon('party')}</span><span class="name">${brand()}</span>`
    : `<span class="me-face">${meFace(36)}${m.leader ? `<span class="badge lead-star" role="img" aria-label="Spielleitung" title="Spielleitung">${icon('star')}</span>` : ''}</span><span class="name">${esc(m.name)}</span>`;
  if (html !== meHtml) {
    meHtml = html;
    meEl.innerHTML = html;
  }
  renderBar();
  // Leitung kommt oder geht: Lobby sofort umbauen (Startknopf weg bzw. da), nicht erst mit der nächsten Lobby-Ansicht
  if (wasLead !== !!m?.leader && current?.name === 'lobby') current.inst?.role?.();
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
 * Warum steht das Spiel? Der TV schickt neben `paused` (Anzeigetext) das Feld `pauseReason`:
 * 'players' | 'background' | 'plan' | 'rules' | 'leader' | 'newYear' | null (PROTOCOL.md).
 */
const PAUSE_REASONS = ['players', 'background', 'plan', 'rules', 'leader', 'newYear'];
function pauseReason(msg) {
  return PAUSE_REASONS.includes(msg.pauseReason) ? msg.pauseReason : null;
}
let pauseWhy = null; // zuletzt gemeldeter Grund (Leitungs-Menü: „Spielplan überspringen“)

/**
 * Text je Grund: Überschrift, Hinweis (wer „Weiter“ drücken darf bzw. wer nichts tun muss), Zeichen.
 * 'players' nimmt den TV-Text („Warte auf Ben …“), weil er die Namen kennt.
 */
function pauseCopy(reason, text, mine) {
  const who = leaderName || 'Die Spielleitung';
  switch (reason) {
    case 'players':
      return { kicker: 'Pause', title: text, hint: 'Du musst nichts tun – es geht von selbst weiter, sobald alle wieder da sind.' };
    case 'background':
      return { kicker: 'Pause', title: 'Der Fernseher zeigt gerade was anderes', hint: 'Du musst nichts tun – es geht weiter, sobald die Arena wieder auf dem Fernseher ist.' };
    case 'rules':
      return { kicker: 'Pause', title: 'Regeln am Fernseher', ic: 'tv',
        hint: mine ? 'Alle lesen am Fernseher mit – tipp auf „Weiter“, wenn ihr so weit seid.' : 'Lies mit – das Spiel geht an derselben Stelle weiter.' };
    case 'newYear':
      return { kicker: 'Mitternacht', title: 'Frohes Neues!', ic: 'party',
        hint: mine ? 'Erst mal anstoßen – tipp auf „Weiter“, wenn alle wieder da sind.' : `Erst mal anstoßen – ${who} macht weiter, wenn alle wieder da sind.` };
    case 'leader':
      return { kicker: 'Pause', title: mine ? 'Du hast pausiert' : `${who} hat pausiert`,
        hint: mine ? 'Alle warten auf dich – tipp auf „Weiter“, wenn ihr so weit seid.' : 'Du musst nichts tun – es geht gleich weiter. Schau auf den Fernseher.' };
    default:
      return { kicker: 'Pause', title: text, hint: 'Du musst nichts tun – es geht von selbst weiter.' };
  }
}

/**
 * Pause: Schleier über der Ansicht (Kopfzeile und Reaktionen bleiben bedienbar) mit großem Zeichen,
 * warum es steht und was zu tun ist. Hält die Spielleitung an (Pause, Regeln, Frohes Neues), bekommt sie „Weiter“.
 */
function setPaused(value, reason = null) {
  const text = typeof value === 'string' && value ? value : null;
  pauseWhy = text ? reason : null;
  let bar = document.getElementById('pausebar');
  // Während der Pause verwirft der TV Eingaben – also gar nicht erst annehmen
  const was = document.body.classList.contains('is-paused');
  document.body.classList.toggle('is-paused', !!text);
  // Fokussierte Eingabe schließen – Enter würde sonst trotz Pause abschicken (der TV verwirft es)
  if (text && document.activeElement?.matches?.('input, textarea')) document.activeElement.blur();
  if (was !== !!text) current?.inst?.paused?.(!!text);
  if (!text) return bar?.remove();
  const key = `${!!ctl?.paused}|${reason}|${text}|${leaderName}`;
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
  bar.dataset.reason = reason ?? '';
  if (reason === 'plan') {
    // Spielplan nach dem Mix-Start: keine Pause, sondern der Auftakt – ohne Pausenzeichen und ohne „Weiter“
    bar.innerHTML = `<div class="pause-card plan-card"><span class="pause-ic">${icon('party', { size: 72 })}</span>
      <p class="kicker">Party-Mix</p><h2>Gleich geht’s los</h2><p class="muted">Der Spielplan steht am Fernseher – du musst nichts tun.</p></div>`;
    return;
  }
  // „Weiter“ nur, wenn die Spielleitung selbst angehalten hat (ctl.paused) – auf Mitspieler oder den TV wartet sie mit
  const mine = !!ctl?.paused && ['leader', 'rules', 'newYear'].includes(reason);
  const c = pauseCopy(reason, text, mine);
  bar.innerHTML = `<div class="pause-card"><span class="pause-ic">${icon(c.ic ?? 'pause', { size: 72 })}</span>
    <p class="kicker">${esc(c.kicker)}</p><h2>${esc(c.title)}</h2><p class="muted">${esc(c.hint)}</p></div>`;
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

/**
 * Rückfrage an die Spielleitung: „Ben möchte die Leitung übernehmen“ – behalten oder abgeben.
 * Ohne Antwort gibt der TV die Leitung nach Ablauf ab; das Blatt schließt, sobald der TV kein `ask` mehr schickt.
 */
let askEl = null;
let askStop = () => {};
function setAsk(ask) {
  if (!ask || !me?.leader) {
    askStop();
    askEl?.remove();
    askEl = null;
    return;
  }
  const key = `${ask.name}|${ask.color}`;
  if (askEl?.dataset.key === key) return; // läuft schon – Restzeit zählt am Handy weiter
  askStop();
  askEl?.remove();
  askEl = h(`<div class="modal-back ask-back"><div class="modal card ask-sheet" role="alertdialog" aria-modal="true" aria-labelledby="ask-title">
    <i class="grip" aria-hidden="true"></i>
    <div class="ask-top">${face({ name: ask.name, color: ask.color }, 56)}<h2 id="ask-title"><b class="pname" style="--pc:${esc(ask.color)}">${esc(ask.name)}</b> möchte die Spielleitung übernehmen</h2></div>
    <p class="muted ask-note">Ohne Antwort geht die Spielleitung in <b class="tnum ask-left"></b> an ${esc(ask.name)}.</p>
    <div class="ask-bar" aria-hidden="true"><i></i></div>
    <div class="modal-buttons"><button class="secondary" data-give="0">Behalten</button><button class="pbtn" data-give="1">Abgeben</button></div>
  </div></div>`);
  askEl.dataset.key = key;
  const total = Math.max(1, Number(ask.left) || 0);
  const bar = askEl.querySelector('.ask-bar i');
  const left = askEl.querySelector('.ask-left');
  for (const b of askEl.querySelectorAll('[data-give]')) {
    b.onclick = () => {
      for (const x of askEl.querySelectorAll('[data-give]')) x.disabled = true;
      net.send({ type: 'answerAsk', give: b.dataset.give === '1' });
    };
  }
  // Die Frist läuft am TV auch während einer Pause weiter – die Anzeige also auch
  askStop = countdown(total, total, (ms, k) => {
    left.textContent = `${Math.ceil(ms / 1000)} s`;
    bar.style.transform = `scaleX(${k.toFixed(3)})`;
  }, { pausable: false });
  document.body.append(askEl);
  backCloses(askEl, () => false); // Frage braucht eine Antwort (oder die Frist) – Zurück verlässt die Seite nicht, schließt aber auch nicht
  vibrate([80, 60, 80]);
  attention();
}

/**
 * „?“ in der Kopfzeile: Regeln des laufenden Spiels als Blatt von oben. Das Spiel läuft weiter; ein Tipp irgendwohin
 * schließt das Blatt, und eine neue Spielansicht (z. B. „Du bist dran“) schließt es von selbst – es verdeckt nie eine
 * Eingabe, die gerade erst erscheint.
 */
let rulesEl = null;
function closeRulesSheet() {
  rulesEl?.remove();
  rulesEl = null;
}
function showRulesSheet(d) {
  closeRulesSheet();
  if (!inGameView() || !Array.isArray(d.rules)) return;
  rulesEl = h(`<div class="rules-sheet-back" role="dialog" aria-label="Regeln"><div class="paper ink rules-card rules-sheet" style="--ga:var(--g-${esc(d.gameId ?? 'none')}, var(--accent))">
    <span class="tape top"></span>
    <div class="rules-top">${badge(d.gameId)}<div><p class="kicker">Spielregeln</p><h2>${esc(d.game)}</h2></div></div>
    ${rulesListHtml(d.rules)}
    <p class="rules-close">Tippen zum Schließen – das Spiel läuft weiter.</p>
  </div></div>`);
  rulesEl.dataset.view = current?.name ?? '';
  // Schließen erst beim Loslassen, damit der Tipp nicht auf dem Knopf darunter landet
  rulesEl.addEventListener('click', (e) => { e.stopPropagation(); closeRulesSheet(); });
  document.body.append(rulesEl);
  backCloses(rulesEl, closeRulesSheet);
}
/** Läuft gerade ein Spiel (Spielansicht oder Zuschauen)? Dann gibt es das „?“ in der Kopfzeile. */
const inGameView = () => !!current && (current.name.includes('.') || current.name === 'spectate');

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
  keeps.onView(name, data);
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
    reportError(err, `Ansicht ${name}`);
    root.innerHTML = `<div class="center"><h2>Hoppla</h2><p class="muted">${esc(err.message)}</p></div>`;
  }
  current = { name, inst };
  if (rulesEl && rulesEl.dataset.view !== name) closeRulesSheet(); // neue Ansicht → Eingabe frei
  renders++;
  reactBar.setView(name, inst);
  if (document.body.classList.contains('is-paused')) inst.paused?.(true);
  renderBar();
}

/** Kopfzeile rechts: „?“ (Regeln, für alle im Spiel) und das Menü der Spielleitung (Pause, Überspringen, Beenden, Ton …). */
let closeLeaderMenu = null; // offenes Menü der Spielleitung schließen (Leitung weg)
function renderBar() {
  // Die Knöpfe lesen ctl erst beim Antippen – also nur tauschen, wenn sie kommen oder gehen müssen
  const wantMenu = !!(me?.leader && ctl);
  if (!wantMenu) closeLeaderMenu?.();
  const wantHelp = !!me && inGameView();
  const wantSelf = !!me && !wantMenu; // Gäste: eigenes Menü (Aussetzen, Abend verlassen)
  // Im Spiel: „?“ kommt dazu, die Abendpunkte-Pille geht (das Spiel zeigt seine eigenen Punkte) – der Name bleibt lesbar
  document.body.classList.toggle('in-game', wantHelp);
  if (!wantHelp) closeRulesSheet();
  if (wantMenu === !!barRight.querySelector('#menu-btn') && wantHelp === !!barRight.querySelector('#help-btn') && wantSelf === !!barRight.querySelector('#self-btn')) return;
  barRight.innerHTML = '';
  if (wantHelp) {
    const help = h('<button id="help-btn" class="icon-btn help-btn" aria-label="Regeln">?</button>');
    help.onclick = () => (rulesEl ? closeRulesSheet() : net.send({ type: 'rules' }));
    barRight.append(help);
  }
  if (wantSelf) {
    const self = h(`<button id="self-btn" class="icon-btn" aria-label="Mein Menü">${icon('menu')}<span class="sr">Mein Menü</span></button>`);
    self.onclick = openSelfMenu;
    barRight.append(self);
  }
  if (!wantMenu) return;
  const btn = h(`<button id="menu-btn" class="icon-btn" aria-label="Menü">${icon('menu')}<span class="sr">Menü</span></button>`);
  btn.onclick = openLeaderMenu;
  barRight.append(btn);
}

async function openLeaderMenu() {
  const inGame = current?.name?.includes('.') || current?.name === 'spectate' || current?.name === 'rules';
  const planSkip = pauseWhy === 'plan'; // Beschriftung „Spielplan überspringen“ steht beim Öffnen fest – das Ziel auch
  const buttons = [];
  if (inGame) {
    // Während des Mix-Spielplans wirkt „Pause“ nicht (der Plan wartet ohnehin) – dann nur „Spielplan überspringen“
    if (!planSkip || ctl.paused) buttons.push({ label: ctl.paused ? 'Weiter' : 'Pause', icon: ctl.paused ? 'play2' : 'pause2', value: ctl.paused ? 'resume' : 'pause', tile: true });
    // „Zug“ nur in Spielen mit Zügen (Minigolf, Malen & Raten); Rundenspiele überspringen die Runde
    if (ctl.canSkip) buttons.push({ label: planSkip ? 'Spielplan überspringen' : current?.name === 'rules' ? 'Regeln überspringen' : /^(golf|draw)\./.test(current?.name ?? '') ? 'Zug überspringen' : 'Überspringen', icon: 'skip', value: 'skip', tile: true });
    if (ctl.rules && !ctl.paused) buttons.push({ label: 'Regeln am TV zeigen', icon: 'tv', value: 'showRules', tile: true });
  }
  buttons.push({ label: ctl.muted ? 'Ton am TV an' : 'Ton am TV aus', icon: ctl.muted ? 'soundLine' : 'muteLine', value: 'mute', tile: true });
  if (current?.name === 'lobby' && lobbyData) buttons.push({ label: 'Einstellungen', icon: 'gear', value: 'settings', tile: true });
  // Zeilen in getrennten Gruppen (ui-plan 6B): Leitung · Spiel bzw. Abend · Ich selbst
  const lead = [];
  // Vertretung (Handy der festen Leitung ist weg): sich selbst festsetzen, damit die Leitung nicht zurückspringt
  if (ctl.standIn) lead.push({ label: 'Leitung behalten', icon: 'star', value: 'keep', kind: 'secondary' });
  if (ctl.others?.length) lead.push({ label: 'Spielleitung abgeben', icon: 'people', value: 'handoff', kind: 'secondary' });
  if (lead.length) buttons.push({ group: 'Leitung' }, ...lead);
  // „Spiel beenden“ (nur diese Partie) und „Abend beenden“ (Siegerehrung) stehen nie zusammen
  if (inGame) buttons.push({ group: 'Dieses Spiel' }, { label: 'Spiel beenden', icon: 'close', value: 'abort', kind: 'danger' });
  // Abend beenden: gut auffindbar in Lobby und Ergebnis (nur, wenn es schon Abendpunkte gibt)
  else if (ctl.points && (current?.name === 'lobby' || current?.name === 'results')) buttons.push({ group: 'Abend' }, { label: 'Abend beenden → Siegerehrung', icon: 'trophy', value: 'endEvening', kind: 'secondary' });
  buttons.push({ group: 'Ich' }, ...selfButtons()); // Aussetzen / Abend verlassen – auch die Leitung (die Vertretung übernimmt)
  // Im Spiel: Musik und Effekte direkt im Menü (dieselben Stufen wie im Einstellungsblatt der Lobby)
  const extra = inGame && ctl.audio ? soundControls(ctl.audio) : null;
  // Geht die Leitung weg, während das Menü offen ist (feste Leitung zurück), schließt renderBar() es
  const choice = await menuModal('Spielleitung', buttons, extra, (close) => { closeLeaderMenu = close; });
  closeLeaderMenu = null;
  if (!choice || !ctl) return;
  if (choice === 'settings') return openSettings();
  if (choice === 'sitout' || choice === 'back' || choice === 'leave') return selfChoice(choice);
  if (choice === 'keep') return ctl.standIn && net.send({ type: 'setLeader', seat: ctl.id });
  if (choice === 'handoff') return handOff(ctl?.others ?? []);
  if (choice === 'endEvening') {
    if (await confirmModal('Abend beenden?', 'Jetzt kommt die große Siegerehrung. Danach könnt ihr mit denselben Punkten weiterspielen oder eine neue Wertung starten.', 'Zur Siegerehrung')) net.send({ type: 'finale' });
    return;
  }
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
  // „Spielplan überspringen“ trägt sein Ziel: Ist der Plan inzwischen zu, verwirft der TV es (statt die Regelkarte zu treffen)
  if (choice === 'skip' && planSkip) return net.send({ type: 'skip', what: 'plan' });
  net.send({ type: choice });
}

// ---- Aussetzen und Gehen (eigenes Menü) -------------------------------------------------------------
/** Zeilen fürs eigene Menü: „Ich setze aus“ bzw. „Bin wieder da“, „Abend verlassen“. */
function selfButtons() {
  return [
    me?.away
      ? { label: 'Bin wieder da', icon: 'play2', value: 'back', kind: 'secondary' }
      : { label: 'Ich setze aus', icon: 'pause2', value: 'sitout', kind: 'secondary' },
    { label: 'Abend verlassen', icon: 'arrow', value: 'leave', kind: 'danger' },
  ];
}

/** Menü für Gäste (die Leitung hat dieselben Zeilen in ihrem Menü). */
async function openSelfMenu() {
  const choice = await menuModal(me?.name ?? 'Menü', selfButtons());
  if (choice) selfChoice(choice);
}

async function selfChoice(choice) {
  if (choice === 'sitout') return net.send({ type: 'away', on: true });
  if (choice === 'back') return net.send({ type: 'away', on: false });
  if (choice !== 'leave') return;
  const pts = Number(evening) || 0;
  const name = me?.name ?? '';
  const text = pts > 0
    ? `Dein Platz wird frei. Deine ${pts} ${pts === 1 ? 'Abendpunkt bleibt' : 'Abendpunkte bleiben'} unter „${name}“ stehen – trittst du mit dem Namen wieder bei, hast du ${pts === 1 ? 'ihn' : 'sie'} zurück.`
    : 'Dein Platz wird frei. Mitspielen kannst du jederzeit wieder.';
  if (!(await confirmModal('Abend verlassen?', `${text} Nur kurz weg? Dann lieber „Ich setze aus“.`, 'Verlassen'))) return;
  store.set('name', ''); // nicht von selbst wieder beitreten
  net.send({ type: 'leave' });
}

/** Musik-Stufen und Effekte-Schalter fürs Spiel-Menü (wirken sofort, das Menü bleibt offen). */
function soundControls(levels) {
  const box = h(`<div class="menu-sound"><div class="set-item"><div class="set-txt"><b>Musik</b></div><div data-slot="music"></div></div>
    <button class="set-item set-switch" data-k="fx"><span class="set-txt"><b>Effekte</b><small>Klicks, Jubel und Signale</small></span><span class="switch"><span class="sw-state"></span></span></button></div>`);
  const music = segment('Musik', MUSIC_LEVELS, levels.music ?? 'quiet', (v) => net.send({ type: 'audio', kind: 'music', value: v }));
  box.querySelector('[data-slot="music"]').replaceWith(music);
  const fx = box.querySelector('[data-k="fx"]');
  setSwitch(fx, (levels.fx ?? 'normal') !== 'off');
  fx.onclick = () => {
    const on = fx.getAttribute('aria-pressed') !== 'true';
    setSwitch(fx, on);
    net.send({ type: 'audio', kind: 'fx', value: on ? 'normal' : 'off' });
  };
  return box;
}

/**
 * Blatt von unten: Kacheln (tile) in einer Reihe, darunter extra (z. B. Ton-Regler) und Zeilen; Schließen über ✕ oder
 * Tippen daneben. onOpen(close) bekommt eine Funktion, die das Blatt von außen schließt (Ergebnis null).
 */
function menuModal(title, buttons, extra = null, onOpen = null) {
  return new Promise((resolve) => {
    const back = h(`<div class="modal-back"><div class="modal card menu-sheet" role="dialog" aria-modal="true"><i class="grip" aria-hidden="true"></i>
      <div class="sheet-head"><h2>${esc(title)}</h2><button class="icon-btn sheet-close" aria-label="Schließen">${icon('close')}</button></div>
      <div class="sheet"><div class="tiles"></div></div></div></div>`);
    const done = (v) => { back.remove(); resolve(v); };
    const tiles = back.querySelector('.tiles');
    for (const b of buttons) {
      if (b.group) { back.querySelector('.sheet').append(h(`<p class="sheet-group">${esc(b.group)}</p>`)); continue; }
      const el = h(`<button class="${b.tile ? 'tile' : `row-btn ${b.kind ?? 'secondary'}`} ${b.cls ?? ''}">${b.html ?? `${b.icon ? icon(b.icon) : ''}${esc(b.label)}`}</button>`);
      for (const [k, v] of Object.entries(b.data ?? {})) el.dataset[k] = v;
      el.onclick = () => done(b.value);
      (b.tile ? tiles : back.querySelector('.sheet')).append(el);
    }
    if (!tiles.children.length) tiles.remove();
    if (extra && tiles.parentNode) tiles.after(extra);
    else if (extra) back.querySelector('.sheet').prepend(extra);
    back.querySelector('.sheet-close').onclick = () => done(null);
    back.addEventListener('click', (e) => { if (e.target === back) done(null); });
    document.body.append(back);
    backCloses(back, () => done(null));
    onOpen?.(() => { if (back.isConnected) done(null); });
  });
}

// ---- Allgemeine Ansichten ----------------------------------------------------------
/** Name so vergleichen, wie der TV ihn vergleicht (room.js cleanName, ohne Groß/klein). */
const sameName = (a, b) => String(a ?? '').replace(/\s+/g, ' ').trim().toLowerCase() === String(b ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Freien Platz zurückholen (Handywechsel, nach „Abend verlassen“). */
function claimSeat(c) {
  unlockAudio();
  store.set('name', c.name);
  net.send({ type: 'claim', seat: c.id });
}

/**
 * Freie Plätze: Den Platz, auf dem dieses Handy zuletzt saß (lastName), zeigt die Beitrittsseite als eigene Karte
 * „Als Ben zurück“; alle anderen stehen hier als „Ich bin …“ – sprachlich „Platz zurückholen“, nicht „übernehmen“
 * (das heißt bei der Spielleitung so) und getrennt vom Neubeitritt.
 */
function claimButtons(list, skip = null) {
  const rest = (list ?? []).filter((c) => c !== skip);
  if (!rest.length) return null;
  const box = h(`<div class="claim-list"><p class="claim-h">Schon mitgespielt? Hol dir deinen Platz zurück:</p></div>`);
  for (const c of rest) {
    const b = h(`<button class="secondary claim">${face(c, 36)}<span>Ich bin <b style="color:${esc(c.color)}">${esc(c.name)}</b></span></button>`);
    b.onclick = () => claimSeat(c);
    box.append(b);
  }
  return box;
}

/** Platz dieses Handys unter den freien Plätzen (zuletzt hier gespielter Name) – sonst null. */
const ownSeat = (list) => (list ?? []).find((c) => store.get('lastName') && sameName(c.name, store.get('lastName'))) ?? null;

/** Eigene Karte „Als Ben zurück“ mit Gesicht – getrennt vom Feld für neue Gäste. */
function backCard(c) {
  if (!c) return null;
  const card = h(`<div class="card join-back"><button class="claim-me" id="claim-me">${face(c, 56)}<span class="cm-t"><b>Als <span style="color:${esc(c.color)}">${esc(c.name)}</span> zurück</b><small>Dein Platz wartet noch auf dich</small></span>${icon('chevron')}</button></div>`);
  card.querySelector('button').onclick = () => claimSeat(c);
  return card;
}

/**
 * Wenig Höhe (offene Tastatur, Querformat): Konfetti und großes Schild weichen zuerst, damit Name, Fehler und
 * „Mitspielen“ zusammen sichtbar bleiben. Gemessen an der sichtbaren Höhe (visualViewport), nicht am Fenster.
 */
function fitToKeyboard(wrap, field) {
  const vv = window.visualViewport;
  const fit = () => {
    if (!wrap.isConnected) return stop();
    const hgt = vv?.height ?? innerHeight;
    // mit Karte „Als … zurück“ braucht die Seite mehr Platz – das Schild weicht dann schon früher
    wrap.classList.toggle('tight', hgt < (wrap.querySelector('.join-back') ? 700 : 620));
    wrap.classList.toggle('tiny', hgt < 440);
    if (document.activeElement === field.querySelector('input')) field.scrollIntoView({ block: 'nearest' });
  };
  const stop = () => { vv?.removeEventListener('resize', fit); removeEventListener('resize', fit); };
  vv?.addEventListener('resize', fit);
  addEventListener('resize', fit);
  fit();
  return { stop, fit };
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
  return check; // Inhalt umgeschaltet (z. B. Mix ↔ Einzelspiel): neu prüfen
}

/** „Warte auf Anna“ – Fußleiste für Gäste, wenn die Spielleitung drücken muss. */
function waitPill(text) {
  const lead = lobbyData?.players?.find((p) => p.id === lobbyData.leaderId) ?? (leaderName ? { name: leaderName } : null);
  return `<p class="foot-note">${esc(text)}</p><div class="wait-pill">${lead?.color ? face(lead, 30) : ''}<span>Warte auf ${esc(lead?.name || 'die Spielleitung')}</span><i class="dots" aria-hidden="true"><i></i><i></i><i></i></i></div>`;
}

/**
 * Rangliste des Abends (Ergebnis, Finale): Platz, Gesicht, Name, gesamt; eigene Zeile hervorgehoben.
 * plus (Ergebnis): wie am TV „Gesamt heute“ mit den Spalten „Dazu“ (Abendpunkte aus diesem Spiel) und „Gesamt“.
 */
function boardCard(board, { plus = false } = {}) {
  if (!board?.length) return '';
  const rows = board.map((p) => {
    const mine = p.name === me?.name;
    // „(du)“ nur bei kurzen Namen – lange Namen sollen ganz passen; die eigene Zeile ist ohnehin markiert
    return `<div class="board-row ${mine ? 'mine' : ''}" style="--pc:${esc(p.color)}"><span class="br-pl tnum">${p.place}</span>${face(p, 28, { self: mine })}
      <span class="br-n">${esc(p.name)}${mine && String(p.name).length <= 9 ? ' <small>(du)</small>' : ''}</span>${plus ? `<span class="br-plus tnum">${p.award ? `+${p.award}` : ''}</span>` : ''}<b class="br-t tnum">${p.total}</b></div>`;
  }).join('');
  const head = plus
    ? '<span>Gesamt heute</span><span class="bh-c plus">Dazu</span><span class="bh-c">Gesamt</span>'
    : '<span>Abendwertung</span><span class="bh-c">Punkte</span>';
  return `<div class="card rank-board${plus ? ' with-plus' : ''}"><div class="board-h">${head}</div>${rows}</div>`;
}

/** Auszeichnungen als Karten mit Sticker. */
const awardCards = (list) => (list ?? []).map((x, i) => `<div class="award-pill card" style="--i:${i}"><span class="sticker paper-st aw-st">${awardIcon(x?.icon)}</span>
  <span class="aw-t"><small class="kicker">Auszeichnung</small><b>${esc(plain(x?.title ?? x))}</b></span></div>`).join('');

const CORE_VIEWS = {
  join(el, d) {
    let claim = null;
    let back = null;
    let list = d.claimable ?? [];
    // Liste der freien Plätze ist nur eine Momentaufnahme (wer beim Öffnen noch verbunden war, fehlt). Vor jedem
    // Beitritt frisch beim TV fragen; erst mit seiner Antwort prüfen, ob der Name einen freien Platz trifft
    let fresh = false;
    let waiting = 0;
    const wrap = page('join-page', `
      <div class="center join-hero">
        <div class="hero-mark"><div class="confetti-bits" aria-hidden="true"></div>
          <div class="paper ink sign"><span class="tape top"></span><span class="hero-pre">Die große</span><b class="hero-kicker">${brand()}</b></div></div>
        <h1>Willkommen!</h1>
        <div class="join-slot"></div>
        <div class="join-new">
          <p class="join-or" aria-hidden="true">Oder neu mitspielen</p>
          <label class="join-label" for="name">Wie heißt du?</label>
          <span class="field name-field"><input type="text" id="name" maxlength="12" placeholder="Dein Name" autocomplete="off" enterkeyhint="go" aria-describedby="join-err"><span class="count tnum" aria-hidden="true">0/12</span></span>
          <div class="join-err" id="join-err" role="alert" hidden></div>
        </div>
        <p class="join-note">Gleich bekommst du deine Farbe – und malst dir dein Gesicht.</p>
      </div>`, '<button id="go" class="pbtn">Mitspielen</button>');
    el.append(wrap);
    const hero = wrap.querySelector('.join-hero');
    const slot = wrap.querySelector('.join-slot');
    const field = wrap.querySelector('.join-new');
    const input = el.querySelector('#name');
    const count = el.querySelector('.count');
    const err = el.querySelector('#join-err');
    const seats = () => {
      claim?.remove();
      back?.remove();
      const own = ownSeat(list);
      back = backCard(own);
      if (back) slot.append(back);
      // Mit eigener Karte heißt das Feld darunter ausdrücklich „neu“
      field.classList.toggle('as-new', !!back);
      claim = claimButtons(list, own);
      if (claim) hero.append(claim);
    };
    seats();
    const goBtn = el.querySelector('#go');
    // Fehler (leerer Name, Name vergeben): rot mit ✕. Rückfrage (ask): gold mit „?“ – und solange sie offen ist, ist
    // „Mitspielen“ aus, damit nur die beiden Antworten bleiben
    const say = (html, { ask = false } = {}) => {
      err.hidden = !html;
      err.classList.toggle('asking', ask);
      err.innerHTML = html ? `<p>${icon(ask ? 'question' : 'cross')}<span>${html}</span></p>` : '';
      err.setAttribute('role', ask ? 'status' : 'alert');
      const box = field.querySelector('.field');
      box.classList.toggle('bad', !!html && !ask);
      box.classList.toggle('ask', ask);
      goBtn.disabled = ask;
      if (html) err.scrollIntoView({ block: 'nearest' });
    };
    const sync = () => { count.textContent = `${input.value.length}/12`; };
    input.value = store.get('name') || '';
    sync();
    input.addEventListener('input', () => { sync(); if (!err.hidden) say(''); });
    const go = () => {
      const name = input.value.trim();
      if (!name) {
        say('Tipp erst deinen Namen ein.');
        return input.focus();
      }
      if (!fresh) {
        // Ohne Antwort kein Beitritt: Der TV gäbe einen inzwischen getrennten Platz gleichen Namens ungefragt her
        if (!waiting) {
          waiting = setTimeout(() => { waiting = 0; say('Der Fernseher antwortet gerade nicht. Versuch’s gleich nochmal.'); }, 2500);
          net.sendRaw({ type: 'hello' });
        }
        return;
      }
      fresh = false; // nächster Versuch fragt wieder
      // Gleicher Name wie ein freier Platz: Der TV würde ihn sofort zurückgeben – ungefragt nur, wenn es der eigene ist
      const seat = list.find((c) => sameName(c.name, name));
      if (seat && seat !== ownSeat(list)) {
        say(`<b>${esc(seat.name)}</b> hat hier schon einen Platz. Bist du das?`, { ask: true });
        const ask = h(`<div class="join-ask"><button class="secondary small" id="ask-yes">Ja, Platz zurückholen</button><button class="secondary small" id="ask-no">Anderer Name</button></div>`);
        ask.querySelector('#ask-yes').onclick = () => claimSeat(seat);
        ask.querySelector('#ask-no').onclick = () => { say(''); input.value = ''; sync(); input.focus(); };
        err.append(ask);
        // beide Antworten ins Bild (say() scrollt, bevor die Knöpfe da sind)
        requestAnimationFrame(() => err.scrollIntoView({ block: 'nearest' }));
        return;
      }
      say('');
      unlockAudio();
      store.set('name', name);
      net.send({ type: 'join', name });
    };
    goBtn.onclick = go;
    input.onkeydown = (e) => { if (e.key === 'Enter' && !goBtn.disabled) go(); };
    const fitter = fitToKeyboard(wrap, field);
    input.addEventListener('focus', () => setTimeout(() => field.scrollIntoView({ block: 'nearest' }), 300));
    // Erneut (Reconnect, Antwort des TV) → nur die freien Plätze auffrischen, getippter Name bleibt
    return {
      update(nd) {
        const next = nd.claimable ?? [];
        if (waiting && !nd.local) { clearTimeout(waiting); waiting = 0; fresh = true; list = next; seats(); fitter.fit(); go(); return true; }
        if (JSON.stringify(next) === JSON.stringify(list)) return true;
        list = next;
        seats();
        fitter.fit();
        return true;
      },
      destroy() { fitter.stop(); clearTimeout(waiting); },
    };
  },

  /** Platz setzt aus: ruhige Karte, was gerade läuft, „Bin wieder da“. */
  away(el, d) {
    const now = d.where === 'game' && d.game ? `Gerade läuft <b>${esc(plain(d.game))}</b> – du bist ab der nächsten Runde wieder dabei, sobald du zurück bist.`
      : d.where === 'results' ? 'Die anderen schauen gerade aufs Ergebnis.'
        : d.where === 'finale' ? 'Gerade läuft die Siegerehrung.'
          : `${d.leaderName ? esc(d.leaderName) : 'Die Spielleitung'} sucht das nächste Spiel aus – ohne dich, bis du zurück bist.`;
    const wrap = page('away-page', `<div class="center away-hero"><div class="hero-ic">${icon('pause2', { size: 72 })}</div><p class="kicker">Auszeit</p><h1>Du setzt aus</h1>
      <p class="muted">${now} Niemand wartet auf dich, deine Punkte bleiben.</p></div>`,
    '<button class="pbtn" id="back">Bin wieder da</button><button class="secondary small" id="leave-room">Abend verlassen</button>');
    el.append(wrap);
    once(wrap.querySelector('#back'), () => net.send({ type: 'away', on: false }));
    wrap.querySelector('#leave-room').onclick = () => selfChoice('leave');
    if (d.where !== 'game') wrap.querySelector('.page-body').append(keeps.row(d.keepsakes) ?? '');
    // Gleicher Stand erneut → stehen lassen (Knopf nicht unter dem Finger tauschen)
    return { update: (nd) => nd.where === d.where && nd.game === d.game && nd.leaderName === d.leaderName && JSON.stringify(nd.keepsakes) === JSON.stringify(d.keepsakes) };
  },

  full(el, d) {
    const wrap = page('full-page', `<div class="center"><div class="hero-ic">${icon('people', { size: 72 })}</div><h1>Alle Plätze belegt</h1>
      <p class="muted">Vier spielen gleichzeitig. Wechselt euch ab – sobald ein Platz frei ist, tipp auf „Nochmal versuchen“.</p></div>`, '<button class="pbtn" id="retry">Nochmal versuchen</button><button class="secondary" id="other">Anderer Name</button>');
    el.append(wrap);
    const own = ownSeat(d.claimable);
    const back = backCard(own);
    if (back) wrap.querySelector('.center').append(back);
    const claim = claimButtons(d.claimable, own);
    if (claim) wrap.querySelector('.center').append(claim);
    wrap.querySelector('#retry').onclick = join;
    wrap.querySelector('#other').onclick = () => { store.set('name', ''); show({ view: 'join', claimable: d.claimable }); };
  },

  nameTaken(el, d) {
    const s = d.seat;
    const wrap = page('taken-page', `<div class="center">${face(s, 96)}<h1><span style="color:${esc(s.color)}">${esc(s.name)}</span> spielt schon mit</h1>
      <p class="muted">Bist du das – mit neuem Handy? Dann hol dir deinen Platz samt Punkten zurück.</p></div>`,
    '<button class="pbtn" id="take">Ja, Platz zurückholen</button><button class="secondary" id="fresh">Nein, ich bin jemand anderes</button>');
    wrap.querySelector('#take').onclick = () => { unlockAudio(); net.send({ type: 'claim', seat: s.id, force: true }); };
    wrap.querySelector('#fresh').onclick = () => { unlockAudio(); net.send({ type: 'join', name: store.get('name') || s.name, asNew: true }); };
    el.append(wrap);
  },

  replaced(el) {
    // anderes Handy hat den Platz übernommen → nicht automatisch neu beitreten
    store.set('name', '');
    const wrap = page('replaced-page', `<div class="center"><div class="hero-ic">${icon('phone', { size: 72 })}</div><h1>Platz übernommen</h1>
      <p class="muted">Auf deinem Platz spielt jetzt ein anderes Handy.</p></div>`, '<button class="secondary" id="again">Neu mitspielen</button>');
    wrap.querySelector('#again').onclick = () => { show({ view: 'join', claimable: [], local: true }); net.sendRaw({ type: 'hello' }); };
    el.append(wrap);
  },

  lobby: lobbyView,
  vote: voteView, // Abstimmung über das nächste Spiel (web/phone/vote.js)

  spectate(el, d) {
    el.append(h(`<div class="center spectate"><div class="hero-ic">${icon('tv', { size: 80 })}</div><p class="kicker">Läuft gerade</p><h1>${esc(d.game)}</h1>
      <p class="muted">${d.next ? `Als Nächstes im Party-Mix: <b>${esc(plain(d.next))}</b> – da bist du dabei.` : d.mix ? 'Danach kommt die Siegerehrung.' : 'Nach diesem Spiel bist du in der Lobby mit dabei.'} Bis dahin: zuschauen und reagieren.</p></div>`));
  },

  rules(el, d) {
    const leader = !!me?.leader;
    if (d.gameId && d.game) gameTitles.set(d.gameId, d.game);
    el.append(h(`<div class="page rules-phone" style="--ga:var(--g-${esc(d.gameId ?? 'none')}, var(--accent))">
      <div class="scroll page-body"><div class="paper ink rules-card"><span class="tape top"></span>
        <div class="rules-top">${badge(d.gameId)}<div><p class="kicker">Spielregeln</p><h1>${esc(d.game)}</h1></div></div>
        ${rulesListHtml(d.rules)}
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
    // Kompakte Kopfzeile (Gesicht, Platz, Abendpunkte), danach die ganze Tabelle, erst dann Auszeichnungen und
    // Aktionen (ui-plan 3A). Allein gespielt: keine Tabelle mit einer Zeile, dafür „gesamt“ in der Kopfzeile.
    const alone = (d.board?.length ?? 0) <= 1;
    const solo = d.place != null && d.solo?.title ? d.solo : null; // Solo-Zettel zeigt „Heute“ schon selbst
    const body = `
      <div class="res-top">
        <div class="res-face">${meFace(64)}${place && !solo ? `<span class="sticker ${['', 'gold', 'silver', 'bronze'][place] ?? 'paper-st'} res-place tnum">${place}</span>` : ''}</div>
        <div class="res-head">${title || mix ? `<p class="kicker">${esc(title)}${mix ? ` · <span class="nobr">Spiel ${mix.index} von ${mix.total}</span>` : ''}</p>` : ''}
          <h1>${solo ? 'Solo-Partie' : place ? `Platz ${place}` : 'Spiel beendet'}</h1>
          <p class="pts-line"><b class="gold tnum">+${d.award}</b> ${d.award === 1 ? 'Abendpunkt' : 'Abendpunkte'}${alone ? ` · <span class="nobr">gesamt <b class="tnum">${d.total}</b></span>` : ''}${d.scoreLabel && !solo ? ` · <span class="nobr res-score">im Spiel: ${esc(d.scoreLabel)}</span>` : ''}</p></div>
      </div>
      ${soloCard(solo)}
      ${alone ? '' : boardCard(d.board, { plus: true })}
      ${awardCards(d.highlights)}`;
    const lead = !!me?.leader;
    // Beschriftung nach dem tatsächlichen Ziel (TV: continueFromResults → Lobby, nächstes Mix-Spiel oder Siegerehrung)
    const target = mix ? (mix.next ? 'Nächstes Spiel' : 'Zur Siegerehrung') : 'Zur Spielauswahl';
    const guestWait = mix ? (mix.next ? 'startet gleich das nächste Spiel' : 'zeigt gleich die Siegerehrung') : 'geht gleich zur Spielauswahl';
    const foot = `${mix ? `<p class="foot-note mix-next">${mix.next ? `Als Nächstes: <b>${esc(plain(mix.next))}</b>` : 'Gleich: <b>Siegerehrung</b>'} · <span id="mixcount"></span></p>` : ''}
      ${lead ? `<button id="next" class="pbtn">${icon('skip')} ${target}</button>` : waitPill(`${leaderName || 'Die Spielleitung'} ${guestWait}`)}
      ${lead && mix ? `<div class="foot-row"><button id="hold" class="secondary small">${mix.hold ? `${icon('play2')} Automatisch weiter` : `${icon('pause2')} Pausieren`}</button>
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
          if (await confirmModal(`Platz von ${p.name} freigeben?`, `Die Abendpunkte von ${p.name} gehen verloren. Kommt ${p.name} zurück, gibt es einen neuen Platz.`, 'Platz freigeben')) net.send({ type: 'kick', seat: p.id });
        };
        box.append(row);
      }
      wrap.querySelector('.page-body').append(box);
    }
    if (lead) wrap.querySelector('.foot')?.append(voteButton(d, (m) => net.send(m)) ?? '');
    if (lead) {
      const sit = sitOutCard(d.sitOut ?? []);
      if (sit) wrap.querySelector('.page-body').append(sit);
    }
    if (!lead && me) wrap.querySelector('.page-body').append(askLeaderRow(leaderName));
    wrap.querySelector('.page-body').append(keeps.row(d.keepsakes) ?? '');
    const mc = el.querySelector('#mixcount');
    let stop = () => {};
    if (mc && mix) {
      if (mix.hold) mc.textContent = 'pausiert';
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
    // Kopf in einer Zeile (Pokal bzw. Gesicht links, Text rechts), damit die ganze Abendwertung darunter Platz hat
    const hero = win
      ? `<div class="trophy">${icon('trophy')}<span class="trophy-face">${meFace(84)}</span><span class="trophy-plate tnum">${new Date().getFullYear()}</span></div>`
      : `<div class="res-face">${meFace(64)}${place ? `<span class="sticker ${['', 'gold', 'silver', 'bronze'][place] ?? 'paper-st'} res-place tnum">${place}</span>` : ''}</div>`;
    const wrap = page(`result-phone finale-phone place-${place}${win ? ' win' : ''}`, `
      <div class="fin-hero">${win ? `<div class="confetti-bits always" aria-hidden="true"></div>${confetti(18)}` : ''}
        ${hero}
        <div class="fin-txt"><p class="kicker">${win ? 'Abendsieg' : 'Siegerehrung'}</p>
          <h1>${esc(text)}</h1>
          ${co.length ? `<div class="co-win">${co.map((p) => face(p, 24)).join('')}<span>mit ${co.map((p) => esc(p.name)).join(' und ')}</span></div>` : ''}
          <p class="pts-line"><b class="gold tnum">${d.total}</b> ${d.total === 1 ? 'Abendpunkt' : 'Abendpunkte'}</p></div>
      </div>
      ${boardCard(d.board)}
      <div class="awards">${(d.awards ?? []).map((x, i) => `<div class="award-pill card orden" style="--i:${i}"><small class="kicker">Orden</small><b>${esc(plain(x?.title ?? x))}</b></div>`).join('')}</div>
      <div class="fin-keeps"></div>
      <p class="muted kw-text">${icon('tv')}Schau auf den Fernseher!</p>`,
    // Zwei getrennte Wege: Weiterspielen (Hauptaktion) – und abgesetzt darunter die neue Wertung mit ihren Folgen
    me?.leader
      ? `<button id="next" class="pbtn">${icon('play2')} Weiterspielen <small class="btn-sub">Punkte bleiben</small></button>
         <div class="fresh-block"><button id="fresh" class="secondary small">${icon('refresh')} Neue Wertung starten</button>
           <p class="foot-note fresh-note">Alle auf 0, Bilder und Sprüche weg – Plätze bleiben.</p></div>`
      : waitPill(`${leaderName || 'Die Spielleitung'} entscheidet: weiterspielen oder neue Wertung`));
    el.append(wrap);
    wrap.querySelector('.fin-keeps').append(keeps.row(d.keepsakes) ?? ''); // Andenken holen, bevor eine neue Wertung sie löscht
    once(el.querySelector('#next'), () => net.send({ type: 'continue', from: 'finale' }));
    el.querySelector('#fresh')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (!(await confirmModal('Neue Wertung starten?', 'Alle Abendpunkte gehen auf 0, Auszeichnungen, Bilder und Sprüche werden geleert. Die Plätze bleiben.', 'Neu starten'))) return;
      btn.disabled = true;
      net.send({ type: 'continue', from: 'finale', reset: true });
    });
    if (win && celebrateOnce(`finale-${d.total}`)) { vibrate([100, 60, 100, 60, 400]); attention(); }
  },

  midnight(el, d) {
    const render = (x) => {
      el.innerHTML = '';
      // Probelauf: deutlich als Probe beschriftet, die Spielleitung kann ihn beenden
      const probe = x.rehearsal ? `<p class="probe-tag"><span class="stamp">Probe</span></p>` : '';
      const stop = x.rehearsal && me?.leader ? `<button class="secondary probe-stop">${icon('close')}Probe beenden</button>` : '';
      if (x.happy) {
        el.append(h(`<div class="center midnight-phone happy"><div class="confetti-bits always" aria-hidden="true"></div>
          ${probe}<div class="hero-ic pulse">${icon('party', { size: 72 })}</div><h1>Frohes neues Jahr!</h1>
          <p class="ny-year tnum">${x.happy}</p>
          <button id="rocket" aria-label="Meine Rakete starten">${icon('rocket')}<span class="rk-l">Meine Rakete starten</span><span class="rk-sent">Unterwegs …</span></button>
          <p class="muted">So oft du willst – deine Rakete fliegt am Fernseher in deiner Farbe. Schau einfach hin.</p>${stop}</div>`));
        const launch = el.querySelector('#rocket');
        launch.onclick = () => {
          net.send({ type:'rocket' });
          launch.disabled = true;
          vibrate(60);
          rocketSent(launch);
          setTimeout(() => { launch.disabled = false; launch.classList.remove('sent'); }, 1250);
        };
        if (celebrateOnce(`${x.rehearsal ? 'probe' : 'happy'}-${x.happy}`)) { // Probe verbraucht die echte Feier nicht
          vibrate([200, 100, 200, 100, 600]);
          attention();
        }
      } else {
        el.append(h(`<div class="center midnight-phone">${probe}<div class="hero-ic pulse">${icon('clock', { size: 72 })}</div><h1>${x.rehearsal ? 'Mitternachts-Probe' : 'Gleich ist Mitternacht!'}</h1>
          <div class="big-count tnum" id="count"></div>
          <p class="muted">Schau auf den Fernseher und zähl laut mit!</p>${stop}</div>`));
      }
      const stopBtn = el.querySelector('.probe-stop');
      if (stopBtn) stopBtn.onclick = () => { stopBtn.disabled = true; net.send({ type: 'rehearse', stop: true }); };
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

/**
 * Rakete abgeschickt (ui-plan 6A): Eine kleine Rakete in der eigenen Farbe, mit dem eigenen Gesicht, steigt aus der
 * Taste – nur „unterwegs“, kein bestätigter Treffer am Fernseher. Bei reduzierter Bewegung sagt es die Taste selbst.
 */
function rocketSent(btn) {
  btn.classList.add('sent');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const fly = h(`<span class="rk-fly" aria-hidden="true">${icon('rocket')}${meFace(26)}</span>`);
  fly.addEventListener('animationend', () => fly.remove());
  btn.append(fly);
}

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
let subBack = 0; // Scrollstelle der Lobby beim Öffnen von „Eigene Begriffe“ (Rückkehr an dieselbe Stelle)
let lobbyData = null; // letzte Lobby-Ansicht (für das Einstellungsblatt)
let tvSkew = 0; // TV-Uhr − Handy-Uhr (ms), aus der letzten Lobby-Ansicht – für „Seine Uhr zeigt gerade …“
const noteTvClock = (d) => { if (typeof d?.tvNow === 'number') tvSkew = d.tvNow - Date.now(); };
let settings = null; // offenes Einstellungsblatt { update(d), close() }

const MUSIC_LEVELS = [['off', 'Aus'], ['quiet', 'Leise'], ['normal', 'Normal']];
const SEASON_MODES = [['auto', 'Automatisch'], ['on', 'An'], ['off', 'Aus']];
const SEASON_NOTE = {
  auto: 'Vom 26. Dezember bis Neujahr im Silvester-Look mit Countdown und Mitternachts-Feuerwerk zum Jahreswechsel – sonst als Party-Arena.',
  on: 'Silvester-Look das ganze Jahr: Lichterkette, Partyhüte, Silvester-Fragen. Countdown und Feuerwerk gibt es nur zum echten Jahreswechsel – ausprobieren könnt ihr sie mit „Mitternacht proben“.',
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
  const pass = await modal({ title: 'WLAN-Passwort', text: 'Steht dann im QR-Code auf dem Fernseher und bleibt dort gespeichert – bis du unter „WLAN für Gäste“ den Namen leer lässt. Leer lassen bei offenem WLAN.', input: { maxLength: 63, plain: true }, buttons: [{ label: 'Abbrechen', value: null, kind: 'secondary' }, { label: 'Anzeigen', value: 'ok' }] });
  if (pass === null) return;
  net.send({ type: 'setWifi', ssid, pass });
}

// Wer die Leitung bekommen kann: verbunden und nicht gerade am Aussetzen (Abwesende nie als verfügbar zeigen)
const otherPlayers = (d) => d.players.filter((p) => p.connected && !p.away && p.id !== d.myId);

/** Spielleitung an einen der verbundenen anderen Plätze abgeben (Liste aus Lobby oder `ctl.others`). */
async function handOff(others) {
  if (!others.length) return;
  const to = await menuModal('Spielleitung abgeben', others.map((p) => ({
    value: p.id, kind: 'secondary', cls: 'hand-to', data: { name: p.name },
    html: `${face(p, 40)}<span class="ht-t">An <b class="pname" style="--pc:${esc(p.color ?? 'var(--text)')}">${esc(p.name)}</b> übergeben</span>`,
  })), h('<p class="muted hand-note">Geht sofort über. Du spielst normal weiter.</p>'));
  if (to) net.send({ type: 'setLeader', seat: to });
}

/** Untertitel zu „Spielleitung übernehmen?“ – sagt, was wirklich passiert (gefragt wird nur eine anwesende Leitung). */
function askLeaderHint(leaderLabel, st = askState) {
  if (st.kind === 'standIn') return `${st.fixed ? esc(st.fixed) : 'Die Spielleitung'} setzt aus – du vertrittst sofort`;
  if (st.kind === 'now') return 'Geht sofort an dich – die Spielleitung ist gerade weg';
  return leaderLabel ? `${esc(leaderLabel)} wird kurz gefragt` : 'Die Spielleitung wird kurz gefragt';
}

/** Gast: „Leitung übernehmen?“ – Zeile für Lobby und Ergebnis (der TV fragt die Leitung bzw. übergibt sofort). */
function askLeaderRow(leaderLabel) {
  const row = rowBtn('ask-lead', 'megaphone', 'Spielleitung übernehmen?', askLeaderHint(leaderLabel));
  row.onclick = () => {
    row.disabled = true;
    net.send({ type: 'askLeader' });
    setTimeout(() => { row.disabled = false; }, 3000);
  };
  return row;
}

/** Geschlossene Einstellungszeile: Name links, aktueller Wert rechts (ui-plan 6B), klappt die Auswahl auf. */
const pickRow = (k, label) => `<button class="set-item set-pick" data-k="${k}" aria-expanded="false"><span class="set-txt"><b>${esc(label)}</b></span><span class="set-val"></span>${icon('chevronDown')}</button>`;

/**
 * Einstellungsblatt der Spielleitung, gruppiert: Spielen · Ton und Anzeige · Verbindung · Abend (Löschen ganz unten). Der Zustand kommt live vom TV
 * (Lobby-Ansicht: audio, display, seasonMode) und wird im offenen Blatt nachgeführt, ohne es neu aufzubauen.
 */
function openSettings() {
  if (settings) return;
  if (!lobbyData || !me?.leader) return;
  const back = h(`<div class="modal-back sheet-back"><div class="modal card settings-sheet" role="dialog" aria-modal="true" aria-labelledby="set-title">
    <i class="grip" aria-hidden="true"></i><div class="set-head"><h2 id="set-title">Einstellungen</h2><button class="icon-btn set-close" aria-label="Einstellungen schließen">${icon('close')}</button></div>
    <div class="settings-body">
      <section class="set-sec" data-g="play"><h3 class="opt-label">Spielen</h3>
        ${pickRow('season', 'Silvester-Modus')}
        <div class="set-open" data-for="season" hidden><div data-slot="season"></div><p class="set-note"></p></div>
        <button class="set-item set-switch" data-k="react"><span class="set-txt"><b>Reaktionen am Fernseher</b><small>Lacher, Applaus und Co. vom Handy steigen am Fernseher auf</small></span><span class="switch"><span class="sw-state"></span></span></button>
        <button class="secondary set-act" data-a="rehearse">${icon('clock')}<span>Mitternacht proben</span><small>20 Sekunden Countdown, dann Feuerwerk – als Probe, sonst ändert sich nichts</small></button>
        <p class="set-tvclock"></p>
      </section>
      <section class="set-sec" data-g="sound"><h3 class="opt-label">Ton und Anzeige</h3>
        <button class="set-item set-muted" hidden><span class="set-txt"><b>${icon('muteLine')} Ton am Fernseher ist aus</b><small>Antippen, um den Ton wieder einzuschalten</small></span></button>
        ${pickRow('music', 'Musik')}
        <div class="set-open" data-for="music" hidden><div data-slot="music"></div></div>
        <button class="set-item set-switch" data-k="fx"><span class="set-txt"><b>Soundeffekte</b><small>Klicks, Jubel und Signale im Spiel</small></span><span class="switch"><span class="sw-state"></span></span></button>
        <button class="set-item set-switch" data-k="eco"><span class="set-txt"><b>Effekte reduzieren</b><small>Weniger Feuerwerk und Glitzer – für langsame Fernseher</small></span><span class="switch"><span class="sw-state"></span></span></button>
        <button class="set-item set-switch" data-k="oled"><span class="set-txt"><b>Fernseher dimmen, wenn nichts passiert</b><small>Dunkelt nach einer Weile ohne Eingabe ab – schont OLED-Bildschirme</small></span><span class="switch"><span class="sw-state"></span></span></button>
      </section>
      <section class="set-sec" data-g="net"><h3 class="opt-label">Verbindung</h3>
        <button class="secondary set-act" data-a="wifi">${icon('wifi')}<span>WLAN für Gäste</span><small></small></button>
        <p class="set-conn">${icon('tv')}<span>Verbunden mit dem Fernseher · Silvester-Arena ${esc(net.version ?? '')}</span></p>
      </section>
      <section class="set-sec" data-g="evening"><h3 class="opt-label">Abend</h3>
        <button class="secondary set-act set-lead" data-a="leader">${icon('people')}<span>Spielleitung abgeben</span><small></small></button>
        <p class="set-danger-h">Löschen – fragt vorher nach</p>
        <button class="danger set-act" data-a="reset">${icon('trash')}<span>Abendwertung zurücksetzen</span><small>Punkte auf 0, Auszeichnungen, Bilder und Sprüche weg, Regelkarten kommen wieder</small></button>
        <button class="danger set-act" data-a="evening">${icon('refresh')}<span>Neuer Abend</span><small>Alle Plätze frei, Punkte weg – alle melden sich neu an</small></button>
        <button class="danger set-act" data-a="fame">${icon('trash')}<span>Ruhmeshalle zurücksetzen</span><small>Siege, Orden und Rekorde aller Abende löschen</small></button>
      </section>
      <p class="set-version">Silvester-Arena ${esc(net.version ?? '')} · <a href="/licenses.html" target="_blank" rel="noopener">Lizenzen</a> · MIT</p>
    </div>
  </div></div>`);
  const d0 = lobbyData;
  const music = segment('Musik', MUSIC_LEVELS, d0.audio?.music ?? 'quiet', (v) => {
    pickValue('music', MUSIC_LEVELS, v);
    net.send({ type: 'audio', kind: 'music', value: v });
  });
  back.querySelector('[data-slot="music"]').replaceWith(music);
  const season = segment('Silvester-Modus', SEASON_MODES, d0.seasonMode ?? 'auto', (v) => {
    back.querySelector('.set-note').textContent = SEASON_NOTE[v];
    pickValue('season', SEASON_MODES, v);
    net.send({ type: 'season', mode: v });
  });
  back.querySelector('[data-slot="season"]').replaceWith(season);
  // Geschlossene Zeile mit aktuellem Wert; Antippen klappt die Auswahl darunter auf bzw. zu
  const pickValue = (k, list, v) => { back.querySelector(`.set-pick[data-k="${k}"] .set-val`).textContent = (list.find(([x]) => x === v) ?? list[0])[1]; };
  for (const row of back.querySelectorAll('.set-pick')) {
    row.onclick = () => {
      const open = row.getAttribute('aria-expanded') !== 'true';
      row.setAttribute('aria-expanded', String(open));
      back.querySelector(`.set-open[data-for="${row.dataset.k}"]`).hidden = !open;
    };
  }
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
  act('rehearse').onclick = () => net.send({ type: 'rehearse' });
  // Uhr des Fernsehers (inkl. Abgleich mit den Handys): Auf diese Zeit zählt er bis 0:00
  const tvClock = back.querySelector('.set-tvclock');
  const showTvClock = () => {
    const t = new Date(Date.now() + tvSkew);
    tvClock.textContent = `Der Fernseher zählt bis 0:00. Seine Uhr zeigt gerade ${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}.`;
  };
  showTvClock();
  const tvClockTimer = setInterval(showTvClock, 5000);
  act('leader').onclick = () => handOff(otherPlayers(lobbyData));
  act('reset').onclick = async () => {
    if (await confirmModal('Abendwertung zurücksetzen?', 'Alle Abendpunkte gehen auf 0, Auszeichnungen sowie die Bilder und Sprüche des Abends werden gelöscht, und die Regelkarten erscheinen wieder. Die Plätze bleiben.', 'Zurücksetzen')) net.send({ type: 'resetTotals' });
  };
  act('evening').onclick = async () => {
    if (await confirmModal('Neuer Abend?', 'Alle Plätze werden frei und alle Punkte gelöscht. Die Handys melden sich gleich neu an – du bleibst Spielleitung. Die Ruhmeshalle bleibt.', 'Neuer Abend')) net.send({ type: 'newEvening' });
  };
  act('fame').onclick = async () => {
    if (await confirmModal('Ruhmeshalle zurücksetzen?', 'Alle Siege, Orden und Rekorde aller bisherigen Abende sind dann weg – und zwar endgültig.', 'Alles löschen')) net.send({ type: 'fameReset' });
  };

  const update = (d) => {
    mutedRow.hidden = !d.muted;
    setSegment(music, d.audio?.music ?? 'quiet');
    pickValue('music', MUSIC_LEVELS, d.audio?.music ?? 'quiet');
    setSwitch(sw('fx'), (d.audio?.fx ?? 'normal') !== 'off');
    setSwitch(sw('eco'), !!d.display?.eco);
    setSwitch(sw('oled'), !!d.display?.oled);
    setSwitch(sw('react'), d.display?.react !== false);
    const mode = SEASON_NOTE[d.seasonMode] ? d.seasonMode : 'auto';
    setSegment(season, mode);
    pickValue('season', SEASON_MODES, mode);
    back.querySelector('.set-note').textContent = SEASON_NOTE[mode];
    act('wifi').querySelector('small').textContent = d.wifiSsid ? `Am Fernseher: „${d.wifiSsid}“ – ändern oder ausblenden` : 'QR-Code am Fernseher, damit Gäste ins WLAN kommen';
    const others = otherPlayers(d);
    act('leader').disabled = !others.length;
    act('leader').querySelector('small').textContent = others.length ? `An ${others.map((p) => p.name).join(', ')}` : 'Noch niemand sonst verbunden';
  };
  update(d0);

  const close = () => {
    back.remove();
    clearInterval(tvClockTimer);
    removeEventListener('keydown', onKey);
    settings = null;
  };
  const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.modal-back:not(.sheet-back)')) close(); };
  addEventListener('keydown', onKey);
  back.querySelector('.set-close').onclick = close;
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  document.body.append(back);
  backCloses(back, close);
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

/**
 * Party-Mix der Leitung: erst „3 / 5 / 7“, dann eine Zeile mit dem, was gerade gilt (Ton, Länge, Spiele – echte Werte,
 * keine geschätzte Dauer). „Mix anpassen“ klappt die vorhandenen Schalter und Spiele an Ort und Stelle auf.
 * more: aufgeklappt? onMore(open) merkt es sich über Neuaufbauten der Lobby hinweg.
 */
function mixCard(d, onCount, { more = false, onMore } = {}) {
  let count = Number(store.get('mixCount')) || 5;
  // Einträge werden beim Antippen direkt geändert: bestätigt der TV, gibt es nichts neu aufzubauen;
  // lehnt er ab, unterscheidet sich seine Antwort und die Lobby zeigt wieder den echten Stand
  const games = d.mix ?? [];
  const players = d.players.filter((p) => p.connected).length;
  const card = h(`<div class="card game-card mix-card">
    <div><div class="opt-label">Anzahl Spiele</div><div class="seg mix-count" role="group" aria-label="Anzahl Spiele"></div></div>
    <div class="mix-sum"><p class="mix-sum-t"></p><button class="secondary small mix-adjust" aria-expanded="false" aria-controls="mix-more">${icon('chevronDown')}<span>Mix anpassen</span></button></div>
    <p class="mix-note"></p>
    <div class="mix-more" id="mix-more" hidden>
      <div class="mix-sets"><div><div class="opt-label">Ton</div><div data-slot="tone"></div></div><div><div class="opt-label">Länge</div><div data-slot="length"></div></div></div>
      <p class="mix-set-note"></p>
      <div><div class="opt-label mix-label"></div><div class="mix-chips"></div></div>
    </div>
  </div>`);
  // Ton: Schärfe von „Hand aufs Herz“ und „Wer von uns“ (Standard frech); Länge: weniger Runden je Spiel
  let tone = store.get('mixTone') === 'mild' ? 'mild' : 'spicy';
  let length = store.get('mixLength') === 'short' ? 'short' : 'normal';
  const setNote = card.querySelector('.mix-set-note');
  const sum = card.querySelector('.mix-sum-t');
  const syncSum = () => {
    const picked = games.filter((g) => g.on).length;
    // Umbruch nur an den Trennpunkten, nie mitten in „12 von 12 Spielen“; der Punkt gehört zur folgenden Angabe und
    // wird am Zeilenanfang weggeschnitten (phone.css) – so hängt nie ein „·“ am Zeilenende oder -anfang
    const parts = [`<b>${tone === 'mild' ? 'Harmlos' : 'Frech'}</b>`, length === 'short' ? 'kurze Spiele' : 'normale Länge', `${picked} von ${games.length} Spielen`];
    sum.innerHTML = `<span class="ms-in">${parts.map((x, i) => `<span class="ms">${i ? '<span class="ms-dot"> · </span>' : ''}${x}</span>`).join('')}</span>`;
  };
  const syncSetNote = () => {
    setNote.textContent = `${tone === 'mild' ? 'Harmlose Fragen bei Hand aufs Herz und Wer von uns' : 'Frech: auch pikante Fragen bei Hand aufs Herz und Wer von uns'}${length === 'short' ? ' · weniger Runden je Spiel' : ''}.`;
    syncSum();
  };
  card.querySelector('[data-slot="tone"]').replaceWith(segment('Ton', [['mild', 'Harmlos'], ['spicy', 'Frech']], tone, (v) => { tone = v; store.set('mixTone', v); syncSetNote(); }));
  card.querySelector('[data-slot="length"]').replaceWith(segment('Länge', [['short', 'Kurz'], ['normal', 'Normal']], length, (v) => { length = v; store.set('mixLength', v); syncSetNote(); }));
  syncSetNote();
  const adjust = card.querySelector('.mix-adjust');
  const moreBox = card.querySelector('.mix-more');
  const setMore = (open) => {
    moreBox.hidden = !open;
    adjust.setAttribute('aria-expanded', String(open));
    adjust.querySelector('span').textContent = open ? 'Fertig' : 'Mix anpassen';
    card.classList.toggle('more', open);
  };
  setMore(more);
  adjust.onclick = () => {
    const open = moreBox.hidden;
    setMore(open);
    onMore?.(open);
    if (open) requestAnimationFrame(() => reveal(moreBox));
  };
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
    // der Hinweis auf ausgegraute Spiele gehört zu den Spielen – zugeklappt nur, wenn gar nichts passt
    note.hidden = !note.textContent || (!!ready.length && moreBox.hidden);
    for (const b of chips.children) {
      const g = games.find((x) => x.id === b.dataset.id);
      b.classList.toggle('on', g.on);
      b.setAttribute('aria-pressed', String(g.on));
    }
    syncSum();
    onCount?.(count, ready.length);
  };
  adjust.addEventListener('click', refresh);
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
  return { card, refresh, count: () => count, ready: () => ready.length, settings: () => ({ tone, length }) };
}

/** Ist ein Platz erst kurz getrennt (Handy gesperrt?), vor dem Start nachfragen – sonst schaut er das ganze Spiel nur zu. */
async function okToStart(d) {
  const away = d.players.filter((p) => !p.connected && p.recent).map((p) => p.name);
  if (!away.length) return true;
  const who = away.length === 1 ? away[0] : `${away.slice(0, -1).join(', ')} und ${away[away.length - 1]}`;
  return confirmModal(`Bei ${who} ist die Verbindung weg – trotzdem starten?`, 'Wer keine Verbindung hat, schaut bei diesem Spiel nur zu.', 'Trotzdem starten');
}

/**
 * Gast in der Lobby: kleine Karte „Anna wählt das Spiel“ statt eines zweiten großen Selbstporträts. Hat die Leitung
 * schon ein Spiel offen (selection, kommt mit der Lobby), steht es darunter als Vorschau.
 */
function waitCard(d) {
  const game = d.selection ? d.games.find((g) => g.id === d.selection) : null;
  // Gilt die Lobby noch für mich als Leitung (Wechsel unterwegs), keinen eigenen Namen als „wählt“ zeigen
  const leader = d.leaderId !== d.myId ? d.players.find((p) => p.id === d.leaderId) : null;
  const who = leader ? `<b class="pname" style="--pc:${esc(leader.color)}">${esc(leader.name)}</b>` : 'Die Spielleitung';
  return h(`<div class="card wait-card ${game ? 'picking' : ''}" style="${game ? `--ga:var(--g-${esc(game.id)})` : ''}">
    <div class="wait-lead">${leader ? face(leader, 40) : `<span class="wl-ic">${icon('star')}</span>`}<span class="wl-t"><span class="wl-who">${who} wählt das Spiel</span><small>${game ? 'Schaut sich gerade an:' : 'Du musst nichts tun – gleich geht’s am Fernseher los.'}</small></span>${game ? '<span class="live">Live</span>' : ''}</div>
    ${game ? `<div class="wait-main"><div class="wait-pick">${badge(game.id)}</div><div class="wait-txt"><h2>${esc(game.title)}</h2><p class="muted wait-blurb">${esc(game.blurb)}</p></div></div>` : ''}
  </div>`);
}

/** Listenzeile mit Zeichen und Pfeil (Nebenwege: Avatar, Begriffe, Name). */
const rowBtn = (cls, ic, title, sub = '') => h(`<button class="list-row ${cls}"><span class="lr-ic">${icon(ic)}</span><span class="lr-t"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>${icon('chevron')}</button>`);

/**
 * Spielleitung (Lobby, Ergebnis): verbundene Plätze auf „setzt aus“ stellen – z. B. das Tablet in der Küche.
 * Nur in diese Richtung; zurück kommt jede Person selbst über „Bin wieder da“.
 */
function sitOutCard(list) {
  if (!list.length) return null;
  const card = h(`<div class="card away-card sitout-card"><div class="opt-label">Gerade nicht am Handy?</div></div>`);
  for (const p of list) {
    const row = h(`<div class="row">${face(p, 32)}<span style="flex:1">${esc(p.name)}</span>${p.away
      ? `<span class="sitout-tag">${icon('pause2')} setzt aus</span>`
      : '<button class="small secondary">Aussetzen lassen</button>'}</div>`);
    row.querySelector('button')?.addEventListener('click', (e) => {
      e.currentTarget.disabled = true;
      net.send({ type: 'away', seat: p.id, on: true });
    });
    card.append(row);
  }
  return card;
}

/** Merkt, welche Einstellung die Leitung selbst angetippt hat (`optionsSet`, siehe web/phone/vote.js savedOptions). */
function markOptionSet(gameId, key) {
  let set = {};
  try { set = JSON.parse(store.get('optionsSet') || '{}') || {}; } catch { /* neu anlegen */ }
  if (!set[gameId] || typeof set[gameId] !== 'object') set[gameId] = {};
  set[gameId][key] = true;
  store.set('optionsSet', JSON.stringify(set));
}

function lobbyView(el, data) {
  const optState = JSON.parse(store.get('options') || '{}');
  let d = data;
  let selected = data.selection;
  let sketch = null;
  let footSync = () => {}; // Fußknopf der Spielleitung an die offene Karte anpassen
  // Auswahl der Leitung über Neuaufbauten hinweg (neue Gäste, Spielerzahl, Leitungswechsel): Mix oder Einzelspiel
  // ('mix' | 'single'), „Mix anpassen“ offen, Scrollstand je Weg
  // Der zuletzt gewählte Weg bleibt (auch nach Spiel, Ergebnis und Neuladen); beim allerersten Besuch der Mix.
  // Eine offene Spielvorschau vom TV geht vor. Die Karte selbst wird nicht gemerkt: ohne Auswahl bleibt die Taste aus.
  let lobbyMode = store.get('startWay') === 'single' ? 'single' : 'mix';
  let mixMore = false;
  const modeScroll = { mix: 0, single: 0 };
  lobbyData = data;
  noteTvClock(data);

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
    const online = d.players.filter((p) => p.connected && !p.away).length; // wer aussetzt, zählt nicht mit
    // Lange Namen passen nicht unter vier Bilder nebeneinander: dann zwei Spalten, Bild links, Name daneben (ganz, ohne „…“)
    const roomy = d.players.some((p) => [...p.name].length > 7);
    const players = d.players.map((p) => {
      const mine = p.id === d.myId;
      return `<span class="pchip ${p.connected && !p.away ? '' : 'off'} ${p.connected && p.away ? 'sitout' : ''} ${mine ? 'me' : ''}" style="--pc:${esc(p.color)}">${face(p, roomy ? 40 : 52, { self: mine })}${p.id === d.leaderId ? `<span class="lead" title="Spielleitung">${icon('star')}</span>` : ''}${p.connected && p.away ? `<span class="sit" title="setzt aus">${icon('pause2')}</span>` : ''}<span class="pn${[...p.name].length > 10 ? ' long' : ''}">${esc(p.name)}${mine ? ' <small>(du)</small>' : ''}</span></span>`;
    }).join('');
    const pg = h('<div class="page lobby-page"><div class="scroll lobby-phone"></div><div class="foot"></div></div>');
    const wrap = pg.querySelector('.lobby-phone');
    const foot = pg.querySelector('.foot');
    const hint = scrollHint(wrap);
    wrap.append(h(`<div class="card lobby-card"><div class="lobby-top"><div class="opt-label">Dabei · ${online} von 4</div>
      ${online === d.players.length && online > 1 ? '<span class="all-in">Alle da</span>' : ''}</div><div class="players${roomy ? ' roomy' : ''}">${players}</div></div>`));

    // Leitung nur, wenn Kopfzeile (me) und Lobby übereinstimmen: Beim Wechsel sieht ein Gast nie den alten Startknopf
    const lead = !!me?.leader && d.leaderId === d.myId;
    const syncHint = hint;
    if (lead) {
      // „Was spielen wir?“ – Party-Mix oder Einzelspiel, beide gleich gewichtet; der Mix ist voreingestellt
      if (selected) lobbyMode = 'single';
      const pick = h(`<section class="lobby-pick" aria-labelledby="pick-title"><h2 id="pick-title" class="pick-title">Was spielen wir?</h2>
        <div class="mode-tiles">
          <button class="mode-tile" id="mode-mix" data-mode="mix"><span class="mt-ic">${icon('party')}</span><span class="mt-t"><b>Party-Mix</b><small>3 bis 7 Spiele</small></span><span class="mt-tick" aria-hidden="true">${icon('check')}</span></button>
          <button class="mode-tile" id="mode-single" data-mode="single"><span class="mt-ic">${icon('target')}</span><span class="mt-t"><b>Einzelspiel</b><small>${d.games.length} zur Wahl</small></span><span class="mt-tick" aria-hidden="true">${icon('check')}</span></button>
        </div></section>`);
      wrap.append(pick);
      const vote = voteButton(d, (m) => net.send(m), { flat: true }); // „Gruppe abstimmen lassen“ (web/phone/vote.js)
      if (vote) pick.append(vote);

      // Eine Haupttaste: startet, was oben gewählt ist – im Einzelspiel ohne Auswahl bleibt sie aus (kein Mix aus Versehen)
      const start = h(`<button class="pbtn mix-start" id="party-start">Party-Mix starten</button>`);
      const note = h('<p class="foot-note"></p>');
      let mixState = { count: Number(store.get('mixCount')) || 5, ready: 0 };
      const ready = online === 1 ? 'du bist bereit' : `alle ${online} bereit`;
      const syncFoot = () => {
        if (lobbyMode === 'single') {
          const g = selected ? d.games.find((x) => x.id === selected) : null;
          if (!g) {
            start.textContent = 'Erst ein Spiel antippen';
            start.disabled = true;
            note.innerHTML = '<b>Einzelspiel</b> · such dir unten eins aus';
            return;
          }
          start.textContent = g.playable ? `${g.title} starten` : `${g.title}: ${g.reason}`;
          start.disabled = !g.playable;
          note.innerHTML = `<b>Einzelspiel</b> · ${ready}`;
          return;
        }
        start.textContent = `${mixState.count} Spiele starten`;
        start.disabled = !mixState.ready;
        note.innerHTML = mixState.ready ? `<b>Party-Mix</b> · ${mixState.count} Spiele · ${ready}` : 'Kein passendes Spiel im Mix';
      };
      const mix = mixCard(d, (count, n = mix?.ready?.() ?? 0) => {
        mixState = { count, ready: n };
        syncFoot();
      }, { more: mixMore, onMore: (open) => { mixMore = open; syncHint(); } });
      wrap.append(mix.card);
      const grid = h('<div class="catalog" role="list" aria-label="Einzelspiele"></div>');
      wrap.append(grid);
      const setMode = (m, { send = true } = {}) => {
        const sc = wrap;
        if (m !== lobbyMode) modeScroll[lobbyMode] = sc.scrollTop;
        const was = lobbyMode;
        lobbyMode = m;
        store.set('startWay', m);
        for (const t of pick.querySelectorAll('.mode-tile')) {
          const on = t.dataset.mode === m;
          t.classList.toggle('on', on);
          t.setAttribute('aria-pressed', String(on));
        }
        mix.card.hidden = m !== 'mix';
        grid.hidden = m !== 'single';
        // Zurück zum Mix: offene Spielkarte schließen, damit TV-Plakat und Startknopf zum Mix passen
        if (m === 'mix' && selected) {
          selected = null;
          for (const item of grid.children) {
            item.classList.remove('open');
            item.querySelector('.head').setAttribute('aria-expanded', 'false');
          }
          if (send) net.send({ type: 'previewGame', game: null });
        }
        syncFoot();
        if (was !== m) sc.scrollTop = modeScroll[m] ?? 0;
        syncHint();
      };
      for (const t of pick.querySelectorAll('.mode-tile')) t.onclick = () => setMode(t.dataset.mode);
      start.onclick = async () => {
        if (!me?.leader) return;
        const g = selected ? d.games.find((x) => x.id === selected) : null;
        if (lobbyMode === 'single' && !g) return; // ohne Auswahl nie den Mix starten
        if (!(await okToStart(d))) return;
        if (g) net.send({ type: 'startGame', game: g.id, options: optState[g.id] || {} });
        else net.send({ type: 'startMix', count: mix.count(), ...mix.settings() });
      };
      foot.append(note, start);
      footSync = syncFoot;
      for (const g of d.games) {
        const opts = optState[g.id] || (optState[g.id] = {});
        // Der TV merkt sich die heute gewählten Optionen (auch über einen Leitungswechsel) – die gelten
        if (g.chosen) Object.assign(opts, g.chosen);
        const card = h(`<div class="card game-card ${g.playable ? '' : 'locked'}" role="listitem" style="--ga:var(--g-${esc(g.id)})">
          <button class="head secondary" aria-expanded="${selected === g.id}">${badge(g.id)}<span class="gc-title"><span>${esc(g.title)}</span><small class="gc-facts"><span class="gcf-full"></span><span class="gcf-min"></span></small>${g.played ? `<small class="played-tag" title="heute gespielt">${icon('check')}<span>${g.played > 1 ? `heute ${g.played}× gespielt` : 'heute gespielt'}</span></small>` : ''}</span>${g.playable ? '' : `<small class="lock-tag">${icon('lock')}${esc(g.reason)}</small>`}</button>
          <div class="blurb">${esc(g.blurb)}</div>
        </div>`);
        // „1–4 Leute · Quiz · ca. 8 Min“ – die Dauer folgt den gewählten Optionen und der Spielerzahl
        const syncFacts = () => {
          const full = g.minPlayers ? gameFacts(g, opts, online || 3) : '';
          card.querySelector('.gcf-full').textContent = full;
          // geschlossene Kachel: Spielerzahl (gesperrt steht der Grund schon darunter) und Dauer
          const parts = full.split(' · ');
          card.querySelector('.gcf-min').innerHTML = [g.playable ? parts[0] : '', parts.find((x) => x.startsWith('ca.'))].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('');
        };
        syncFacts();
        for (const o of g.options) {
          if (!o.choices.some((c) => c.value === opts[o.key])) opts[o.key] = o.default;
          const seg = h(`<div><div class="opt-label">${esc(o.label)}</div><div class="seg" role="group" aria-label="${esc(o.label)}"></div></div>`);
          for (const c of o.choices) {
            const b = h(`<button class="${opts[o.key] === c.value ? 'on' : ''}" aria-pressed="${opts[o.key] === c.value}">${esc(c.label)}</button>`);
            b.onclick = () => {
              opts[o.key] = c.value;
              store.set('options', JSON.stringify(optState));
              markOptionSet(g.id, o.key); // selbst gewählt (Abstimmung: verdeckt den Mix-Schalter, Standardwerte nicht)
              seg.querySelectorAll('button').forEach((x) => { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); });
              b.classList.add('on');
              b.setAttribute('aria-pressed', 'true');
              syncFacts();
              // Plakat am TV zeigt die gewählten Optionen (und der TV merkt sie sich für den Abend)
              if (selected === g.id) net.send({ type: 'previewGame', game: g.id, options: { ...opts } });
            };
            seg.lastElementChild.append(b);
          }
          card.append(seg);
        }
        // Kein eigener Startknopf in der Karte: der Fußknopf folgt der offenen Karte („Schätzeisen starten“)
        card.classList.toggle('open', selected === g.id);
        card.querySelector('.head').onclick = () => {
          selected = selected === g.id ? null : g.id;
          footSync();
          net.send({ type: 'previewGame', game: selected, options: selected ? { ...opts } : undefined });
          if (d.page != null) net.send({ type:'gallery',page:null });
          for (const item of grid.children) {
            const active = item === card && !!selected;
            item.classList.toggle('open', active);
            item.querySelector('.head').setAttribute('aria-expanded', String(active));
          }
          if (selected) requestAnimationFrame(() => reveal(card));
          syncHint();
        };
        grid.append(card);
      }
      setMode(lobbyMode, { send: false });
      mix.refresh();

      // Siegerehrung, sobald es Abendpunkte gibt – unter der Auswahl, damit sie in beiden Startwegen ohne Umschalten da ist
      if (d.hasPoints) {
        const fin = h(`<button class="secondary fin-now">${icon('trophy')} Siegerehrung jetzt zeigen</button>`);
        fin.onclick = () => net.send({ type: 'finale' });
        wrap.append(fin);
      }

      // Werkzeuge unter der Auswahl: Einstellungen (auch im Menü), Ruhmeshalle, Galerie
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
      if (tools.children.length > 2) tools.classList.add('wrap');
      wrap.append(tools);

      const away = d.players.filter((p) => !p.connected);
      if (away.length) {
        const card = h(`<div class="card away-card"><div class="opt-label">Verbindung weg</div></div>`);
        for (const p of away) {
          const row = h(`<div class="row">${face(p, 32)}<span style="flex:1">${esc(p.name)}</span><button class="small danger">Platz freigeben</button></div>`);
          row.querySelector('button').onclick = async () => {
            if (await confirmModal(`Platz von ${p.name} freigeben?`, `Die Abendpunkte von ${p.name} gehen verloren. Kommt ${p.name} zurück, gibt es einen neuen Platz.`, 'Platz freigeben')) net.send({ type: 'kick', seat: p.id });
          };
          card.append(row);
        }
        wrap.append(card);
      }
      const sit = sitOutCard(d.players.filter((p) => p.connected && p.id !== d.myId));
      if (sit) wrap.append(sit);
    } else {
      wrap.append(waitCard(d));
    }

    // Persönliches: Avatar, Aussetzen (Gäste), Andenken, eigene Begriffe, Leitung übernehmen, Name
    const mine = h('<div class="me-tools"></div>');
    if (!me?.hasAvatar) {
      const nudge = h(`<button class="avatar-nudge"><span class="nudge-ic">${icon('pencil')}</span><span><b>Mal dir einen Avatar!</b><small>Erscheint auf dem Fernseher</small></span>${icon('chevron')}</button>`);
      nudge.onclick = () => { sub = 'avatar'; render(); };
      mine.append(nudge);
    } else {
      const av = rowBtn('av-btn', 'pencil', 'Avatar bearbeiten');
      av.onclick = () => { sub = 'avatar'; render(); };
      mine.append(av);
    }
    if (!lead && me && !me.away) {
      // dasselbe wie „Ich setze aus“ im eigenen Menü – hier ohne Umweg sichtbar
      const sitBtn = rowBtn('sitout-btn', 'pause2', 'Ich setze aus', 'Du schaust zu – zurück jederzeit');
      sitBtn.onclick = () => { sitBtn.disabled = true; net.send({ type: 'away', on: true }); };
      mine.append(sitBtn);
    }
    mine.append(keeps.row(d.keepsakes) ?? '');
    const wordsBtn = rowBtn('words-btn', 'image', 'Eigene Begriffe', `${d.myWords.length} für Malen &amp; Raten`);
    wordsBtn.onclick = () => { subBack = el.querySelector('.lobby-phone')?.scrollTop ?? 0; sub = 'words'; render(); };
    mine.append(wordsBtn);
    if (!lead && d.players.length > 1) mine.append(askLeaderRow(d.leaderName));
    const rename = rowBtn('rename-btn', 'pencil', 'Namen ändern');
    rename.onclick = async () => {
      const n = await modal({ title: 'Neuer Name', input: { value: store.get('name') || '', maxLength: 12 }, buttons: [{ label: 'Abbrechen', value: null, kind: 'secondary' }, { label: 'Speichern', value: 'ok' }] });
      if (n) { store.set('name', n.slice(0, 12)); net.send({ type: 'rename', name: n }); }
    };
    mine.append(rename);
    wrap.append(mine);
    if (!lead) {
      pg.classList.add('guest');
      foot.remove(); // die Karte oben sagt schon, wer wählt – keine zweite „Warte auf …“-Leiste
    }
    el.append(pg);
  }

  function renderWords() {
    const wrap = page('words-page', `
      <div class="card">
        <h2>Eigene Begriffe</h2>
        <p class="muted small-text">Bleiben auf dem Fernseher gespeichert. Deine eigenen Begriffe bekommst du nur zum Malen, nie zum Raten. Mehrere mit Komma trennen.</p>
        <div class="row field"><input type="text" id="w" maxlength="200" placeholder="z. B. Omas Eierlikör" autocomplete="off" enterkeyhint="send"><button id="add" aria-label="Hinzufügen">+</button></div>
      </div>
      <div class="card"><div class="opt-label">Deine Begriffe (${d.myWords.length})</div><div class="wordlist" id="list"></div></div>
      <p class="muted small-text words-min">Insgesamt ${d.customCount} ${d.customCount === 1 ? 'eigener Begriff' : 'eigene Begriffe'} von allen.
        ${d.minCustom ? (d.customCount >= d.minCustom ? `Genug für „Nur eigene“ bei Malen &amp; Raten.` : `Für „Nur eigene“ braucht ihr mindestens ${d.minCustom} – sonst kommen Standardbegriffe dazu.`) : ''}</p>`,
    '<button class="pbtn" id="back">Fertig – zurück zur Lobby</button>');
    const list = wrap.querySelector('#list');
    if (!d.myWords.length) list.innerHTML = '<span class="muted words-empty">Noch keine eigenen Begriffe. Tipp oben einen ein und dann auf „+“.</span>';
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
    // Zurück an dieselbe Stelle der Lobby, Fokus wieder auf „Eigene Begriffe“
    wrap.querySelector('#back').onclick = () => {
      sub = null;
      render();
      const sc = el.querySelector('.lobby-phone');
      if (sc) sc.scrollTop = subBack;
      el.querySelector('.words-btn')?.focus({ preventScroll: true });
    };
    if (me?.leader && d.allWords) wrap.querySelector('.page-body').append(allWordsCard(d.allWords));
    el.append(wrap);
  }

  /** Spielleitung: alle eigenen Begriffe mit Autor – einzeln oder alle löschen. */
  function allWordsCard(list) {
    const card = h(`<div class="card all-words"><div class="opt-label">Alle Begriffe am Fernseher (${list.length})</div><div class="aw-groups"></div></div>`);
    const groups = card.querySelector('.aw-groups');
    if (!list.length) groups.innerHTML = '<span class="muted">Noch keine.</span>';
    const authors = [...new Set(list.map((w) => w.author))];
    for (const a of authors) {
      const g = h(`<div class="aw-group"><div class="aw-author">${esc(a || 'ohne Namen')}</div><div class="wordlist"></div></div>`);
      for (const w of list.filter((x) => x.author === a)) {
        const item = h(`<span class="w">${esc(w.word)}<button aria-label="${esc(w.word)} löschen">${icon('close')}</button></span>`);
        item.querySelector('button').onclick = () => { item.remove(); net.send({ type: 'dropWord', word: w.word }); };
        g.lastElementChild.append(item);
      }
      groups.append(g);
    }
    if (list.length) {
      const all = h(`<button class="danger small aw-clear">${icon('trash')} Alle ${list.length} löschen</button>`);
      all.onclick = async () => {
        if (await confirmModal('Alle eigenen Begriffe löschen?', 'Die Begriffe aller Gäste sind dann weg – auch für künftige Abende.', 'Alle löschen')) net.send({ type: 'clearWords' });
      };
      card.append(all);
    }
    return card;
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
      noteTvClock(nd);
      if (settings) me?.leader ? settings.update(nd) : settings.close();
      // Nichts Sichtbares geändert (z. B. Bestätigung der eigenen Vorschau-Wahl) → nicht neu aufbauen,
      // sonst springt die Liste bzw. bricht das sanfte Scrollen zur geöffneten Kachel ab
      const plain = ({ selection: _s, page, tvNow: _t, ...rest }) => `${page ?? null}|${JSON.stringify(rest)}`;
      const same = plain(prev) === plain(nd);
      const sel = nd.selection ?? null;
      if (same && sel === (selected ?? null) && sub !== 'words') return;
      selected = sel; // Der TV kennt die Vorschau (z. B. nach Wechsel der Spielleitung)
      if (sub === 'avatar') return; // nicht beim Malen stören
      if (sub === 'words') {
        // Nur neu aufbauen, wenn sich an den Begriffen etwas geändert hat (sonst schließt iOS die Tastatur)
        if (JSON.stringify(prev.myWords) === JSON.stringify(nd.myWords) && prev.customCount === nd.customCount && JSON.stringify(prev.allWords) === JSON.stringify(nd.allWords)) return;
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
    role() {
      if (sub) return; // Malen bzw. Begriffe: dort ändert sich nichts Wesentliches
      const top = el.querySelector('.scroll')?.scrollTop ?? 0;
      render();
      const sc = el.querySelector('.scroll');
      if (sc) sc.scrollTop = top;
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

/**
 * Avatar malen: Zeichnen (Farbe, Pinsel, Radierer), Sticker, Hintergrund; Rückgängig und Löschen stehen getrennt
 * unter der Fläche, „Fertig“ fest in der Fußleiste. Vorschau in Spielerleistengröße. Gibt die Zeichenfläche zurück.
 * Größenwechsel (Tastatur zu, Drehen) malt die Fläche aus den Strichen neu (Sketch.resize) – nichts geht verloren.
 */
function avatarEditor(el, { done }) {
  let color = COLORS[0];
  let size = AV_SIZES[1];
  let erasing = false;
  let sticker = null;
  const saved = readSavedAvatar(); // immer laden – auch den Avatar vom letzten Abend
  let bg = saved && 'bg' in saved ? saved.bg : DEFAULT_BG;
  const pc = me?.color ?? '#FF7A3D';
  const wrap = h(`<div class="page av-page"><div class="scroll av-editor">
    <div class="av-top"><h2>Mal dich selbst!</h2><div class="av-preview" title="So groß erscheinst du in der Spielerleiste am Fernseher"><div class="av-preview-shots"></div><small>${icon('tv')}so am TV</small></div></div>
    <div class="av-stage">
      <button class="secondary av-edit" id="undo" aria-label="Rückgängig">${icon('undo')}</button>
      <div class="avatar-board"><canvas></canvas><div class="av-hint" hidden></div></div>
      <button class="secondary av-edit danger-ic" id="clear" aria-label="Alles löschen">${icon('trash')}</button></div>
    <div class="seg av-tabs" role="tablist" aria-label="Werkzeuge">
      <button data-tab="pen" role="tab">Stift</button><button data-tab="st" role="tab">Sticker</button><button data-tab="bg" role="tab">Hintergrund</button></div>
    <div class="av-pane" data-pane="pen">
      <div class="palette"></div>
      <div class="tools" role="group" aria-label="Zeichnen">
        ${AV_SIZES.map((s, i) => `<button class="secondary" data-size="${i}" aria-label="Pinselgröße ${i + 1}"><span class="size" style="width:${5 + i * 6}px;height:${5 + i * 6}px"></span></button>`).join('')}
        <button class="secondary" id="erase" aria-label="Radierer">${icon('eraser')}</button>
      </div>
    </div>
    <div class="av-pane av-section" data-pane="st" hidden><p class="muted av-tip">Antippen, dann auf dein Bild tippen</p><div class="av-stickers"></div></div>
    <div class="av-pane av-section" data-pane="bg" hidden><div class="av-bgs"></div></div>
  </div>
  <div class="foot foot-split"><button class="secondary" id="cancel">Abbrechen</button><button class="pbtn" id="save">Fertig</button></div></div>`);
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
      const p = { name: me?.name ?? '?', color: pc, figure: me?.figure, avatar: sketch.strokes.length ? data() : null };
      // genau so groß wie in der Spielerleiste am TV (dort ohne Partyhut)
      preview.innerHTML = avatarHtml(p, BAR_FACE, { festive: false });
      wrap.querySelector('#save').textContent = sketch.strokes.length || !me?.hasAvatar ? 'Fertig' : 'Figur statt Bild';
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
    store.set('avatarOff', '');
    store.set('avatar', JSON.stringify({ strokes: sketch.strokes.map(({ c, w, p, e, h: hat }) => ({ c, w, p, ...(e ? { e } : {}), ...(hat ? { h: 1 } : {}) })), bg }));
  };
  wrap.querySelector('#save').onclick = () => {
    if (sketch.strokes.length) save();
    else if (me?.hasAvatar) {
      net.send({ type: 'avatar', strokes: [] }); // zurück zur gezeichneten Standard-Figur
      store.set('avatarOff', '1'); // nicht beim nächsten Mal von selbst das alte Bild zurückholen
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
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  unlockAudio();
  keeps.resume(); // zurück aus dem Hintergrund: offene Andenken-Anfragen gingen evtl. verloren
});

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

window.__arenaBooted = true; // Start-Check in phone/index.html wartet darauf
