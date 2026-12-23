// TV-Bildschirme außerhalb der Spiele im Stil „Bastelparty“: Lobby (Ankommen / Auswählen),
// Ergebnis (Podest aus Pappkartons) und Siegerehrung (Urkunde). Nur transform/opacity animiert;
// Neuaufbau derselben Ehrung spielt nichts erneut ab (.ceremony.replay).
import { badge, lights } from '../shared/art.js';
import { icon, awardIcon } from '../shared/icons.js';
import { MAX_PLAYERS, PLACEMENT_TABLE } from '../core/room.js';
import { GAMES } from '../games/tv-registry.js';
import { esc } from './dom.js';
import { avatarHtml, isDrawn } from './avatar.js';
import { avatarKey } from '../shared/avatar-art.js';
import { standeeHtml } from './standee.js';
import { portNoteText, portNoteShort } from './backup.js';
import { restoreHtml } from './restore-note.js';
import { Confetti } from './fireworks.js';
import { KINDS, gameMinutes } from '../core/game-meta.js';
import { LEAD, closePodium, keptPodium, openPodium, preloadPodium } from './podium/host.js';
import { endAt } from './podium/plan.js';

/** Spielerfarbe als CSS-Variablen: --c (Hex) und --cr („r, g, b“ für rgba() mit eigener Deckkraft). */
function cvars(hex) {
  const v = parseInt(String(hex ?? '#888888').slice(1), 16) || 0;
  return `--c:${hex};--cr:${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}`;
}

const TILTS = [-2, 1.5, -1, 2]; // Namensschilder/Kartons leicht schief, immer gleich je Platz
const plural = (n, one, many) => `${String(n).replace('-', '−')} ${Math.abs(n) === 1 ? one : many}`;
const noEmoji = (s) => String(s ?? '').replace(/\p{Extended_Pictographic}\uFE0F?/gu, '').replace(/\s+/g, ' ').trim();

// ---- Effekte, die über einzelne Renderdurchläufe hinweg leben ---------------------------
let confetti = null;
let timers = [];
let lastCeremony = null; // welche Ehrung zuletzt inszeniert wurde (Neuaufbau spielt sie nicht erneut ab)
let lobbyShown = false; // Lobby schon sichtbar → Neuaufbau ohne Einblend-Animationen

function fxConfetti() {
  if (confetti) return confetti;
  const app = document.getElementById('app');
  if (!app) return null;
  const c = document.createElement('canvas');
  c.id = 'fx-confetti';
  c.width = 1920;
  c.height = 1080;
  app.append(c);
  confetti = new Confetti(c);
  return confetti;
}

function later(ms, fn) {
  timers.push(setTimeout(fn, ms));
}

function resetFx() {
  timers.forEach(clearTimeout);
  timers = [];
}

/** Beim Spielstart: Ehrungs-Effekte beenden, nächste Lobby wieder mit Einblendung. */
export function stopScreenFx() {
  resetFx();
  confetti?.stop();
  leaveStage(); // gibt die 3D-Fläche frei, bevor ein Spiel eine eigene öffnet
  preloadPodium();
  lobbyShown = false;
  entered.clear();
}

/** Sparmodus oder reduzierte Bewegung: Endzustand sofort zeigen. */
const calm = () => !!globalThis.document?.body?.classList.contains('eco') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Zugewinn hochzählen lassen (Abendwertung: „Dazu“). Die Endsumme steht nie in .count-up – sie ist von Anfang an
 * lesbar. Ohne Animation (Neuaufbau, Sparmodus, reduzierte Bewegung) bleibt der Endwert stehen.
 */
function countUps(root, animate) {
  if (!animate || calm()) return;
  for (const el of root.querySelectorAll('.count-up')) {
    const to = Number(el.dataset.to) || 0;
    const from = Number(el.dataset.from) || 0;
    const at = Number(el.dataset.at) || 0;
    const pre = el.dataset.prefix ?? '';
    const dur = Math.min(1400, 500 + Math.abs(to - from) * 60);
    el.textContent = `${pre}${from}`;
    later(at, () => {
      const t0 = performance.now();
      const step = (t) => {
        if (!el.isConnected) return;
        const k = Math.min(1, (t - t0) / dur);
        el.textContent = `${pre}${Math.round(from + (to - from) * (1 - (1 - k) ** 3))}`;
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }
}

/** Konfetti-Kanonen links und rechts plus Regen, wenn der Sieg feststeht. */
function celebrate(colors) {
  const fx = fxConfetti();
  if (!fx) return;
  const pal = [...new Set([...colors, '#FFD23F', '#FFF4DC', '#E8473F'])];
  fx.cannon(120, 1090, 80, 28, 30, pal);
  fx.cannon(1800, 1090, 80, -28, 30, pal);
  later(350, () => fx.rain(70, pal));
}

/**
 * Hinweis, wer gerade am Handy weitermacht (Megafon = Spielleitung). mute: Ton-aus-Zeichen am Ende
 * (Ergebnis, Siegerehrung – dort fehlt die Markenleiste; main.js hält alle .stage-mute aktuell).
 */
const leadLine = (html, cls = '', mute = false, tail = '') => `<div class="status-line ${cls}">${icon('megaphone', { cls: 'sl-ic' })}<span>${html}</span>${mute ? muteMark() : ''}${tail}</div>`;
const muteMark = () => `<span class="stage-mute sl-mute" role="img" aria-label="Ton aus"${globalThis.document?.getElementById('mute-mark')?.hidden === false ? '' : ' hidden'}>${icon('mute')}</span>`;

// ---- Lobby --------------------------------------------------------------------------
/**
 * Zwei Zustände: „Ankommen“ (noch keine Punkte, niemand blättert) – der QR-Zettel ist das größte Element;
 * „Auswählen“ (Spielleitung blättert oder der Abend läuft) – das angesehene Spiel als Plakat.
 *
 * Ankommen in drei Stufen (ui-plan 2A), QR-Zettel bleibt stehen. Rechts unten steht immer die Papp-Bühne mit den Figuren;
 * sie füllt den Platz unter der Ansage, Rampe und Plätze liegen in jeder Stufe an derselben Stelle:
 *   leer  – rechts „Handy ins gleiche WLAN“, darunter genau eine große Adresse, Netzwerkhilfe in eigener Zeile
 *   erste – „★ Anna ist Spielleitung“ wird zur Hauptzeile, Adresse kleiner
 *   voll  – „Anna wählt das erste Spiel“, darunter klein der Weg zurück (gleicher Name, die Adresse in derselben Zeile,
 *           ohne gelbes Schild), die Figuren so groß wie möglich
 * Die Adresse steht in jedem Zustand genau einmal (Ankommen: rechts, Auswählen: im QR-Zettel), ebenso die
 * Scan-Aufforderung (Überschrift des QR-Zettels). Ohne WLAN wird keine Adresse hervorgehoben.
 */
/** Hinweistext mit „QR-Code“ am Stück (nicht am Bindestrich umbrechen). */
const noteHtml = (text) => esc(text).replace('QR-Code', '<span class="nowrap">QR-Code</span>');

// Feste Plätze in der Lobby: Wer geht, hinterlässt eine Lücke – die anderen rücken nicht nach (4 → 3 → 4).
// Nur die Anzeige merkt sich das (Reihenfolge im Raum, Kopfleiste und Rampe im Spiel bleiben unverändert).
const seatOf = new Map(); // Spieler-ID → Platz 0…MAX_PLAYERS-1
function seatRow(players) {
  const ids = new Set(players.map((p) => p.id));
  for (const id of [...seatOf.keys()]) if (!ids.has(id)) seatOf.delete(id);
  const used = new Set(seatOf.values());
  for (const p of players) {
    if (seatOf.has(p.id)) continue;
    let i = 0;
    while (used.has(i)) i++;
    seatOf.set(p.id, i);
    used.add(i);
  }
  const row = Array.from({ length: MAX_PLAYERS }, () => null);
  const extra = [];
  for (const p of players) {
    const i = seatOf.get(p.id);
    if (i < MAX_PLAYERS && !row[i]) row[i] = p;
    else extra.push(p);
  }
  // Sicherheitsnetz (mehr Spieler als Plätze sollte es nicht geben): in freie Lücken, sonst weglassen
  for (const p of extra) {
    const i = row.indexOf(null);
    if (i >= 0) row[i] = p;
  }
  return row;
}

// ---- Figuren auf der Bühne ----------------------------------------------------------------
const FIGURE_W = { empty: 160, first: 232, full: 284, choose: 128 }; // Breite der Pappfiguren je Stufe
const CHEER_MS = 1700; // wer neu ist, springt herein und jubelt so lange
const entered = new Map(); // Spieler-ID → Zeitpunkt des Hereinspringens (ein Neuaufbau mittendrin spielt weiter statt neu)

/** Leerer Platz: gestrichelter Umriss einer Figur mit Platznummer. */
const freePlace = (no, width) => `<div class="photo free" style="width:${width}px"><svg viewBox="0 0 228 261" aria-hidden="true"><path d="M20 256C20 222 38 206 66 200C48 180 38 150 40 122C44 78 74 52 114 52C154 52 184 78 188 122C190 150 180 180 162 200C190 206 208 222 208 256Z"/></svg><span class="slot-no">${no}</span></div>`;

/** Wimpelkette an der Rückwand (volle Bühne: darüber ist sonst viel leere Pappe). */
const FLAGS = ['#FFD23F', '#2ED3E6', '#E8473F', '#3FBF7F', '#FF5FA2', '#FFF4DC'];
const bunting = `<svg class="st-bunting" viewBox="0 0 1000 130" aria-hidden="true"><path d="M0 14Q500 120 1000 14" fill="none" stroke="#1B1630" stroke-width="4"/>${Array.from({ length: 13 }, (_, i) => {
  const t = (i + 1) / 14;
  const x = t * 1000;
  const y = 14 + 212 * t * (1 - t);
  return `<path d="M${(x - 24).toFixed(0)} ${y.toFixed(0)}h48l-24 46Z" transform="rotate(${((1 - 2 * t) * 12).toFixed(1)} ${x.toFixed(0)} ${y.toFixed(0)})" fill="${FLAGS[i % FLAGS.length]}" stroke="#1B1630" stroke-width="4" stroke-linejoin="round"/>`;
}).join('')}</svg>`;

/** Figur an ihrem Platz; wer gerade hereinspringt, trägt die jubelnde Fassung obendrauf. */
function placeArt(p, width, cheer) {
  return standeeHtml(p, width) + (cheer && !isDrawn(p) ? standeeHtml(p, width, { mood: 'jubel', cls: 'sd-cheer' }) : '');
}

/** Jubelnde Fassung nach `ms` wieder abnehmen (darunter steht schon die normale). */
function endCheer(slot, ms) {
  later(ms, () => slot.querySelector('.sd-cheer')?.remove());
}

/**
 * Figur am Handy geändert: nur die betroffenen Bilder tauschen – QR-Code, Plakat und Kacheln bleiben unberührt stehen.
 * @returns {boolean} false, wenn gerade keine Lobby mit diesen Plätzen zu sehen ist (dann normal neu aufbauen)
 */
export function refreshFigures(screen, players) {
  const slots = [...screen.querySelectorAll('.lobby .slot.filled')];
  if (slots.length !== players.length) return false;
  const jobs = [];
  for (const p of players) {
    const slot = slots.find((s) => s.dataset.id === p.id);
    if (!slot) return false;
    if (slot.dataset.art !== avatarKey(p)) jobs.push([p, slot]);
  }
  for (const [p, slot] of jobs) {
    slot.dataset.art = avatarKey(p);
    slot.querySelector('.photo').innerHTML = placeArt(p, Number(slot.dataset.w), p.connected && !p.away);
    restartMove(slot, 'swap');
    endCheer(slot, 1200);
    const small = screen.querySelector(`.standings li[data-id="${p.id}"] .avatar`);
    if (small) small.outerHTML = avatarHtml(p, 44, { festive: false });
  }
  return true;
}

const MOVES = ['swap', 'hop', 'sway'];
function restartMove(slot, move) {
  slot.classList.remove('pop', ...MOVES);
  void slot.offsetWidth; // Animation von vorn
  slot.classList.add(move);
}

/** Ab und zu hüpft oder wippt eine Figur (eine kurze Bewegung, dazwischen steht alles still). */
function idleMoves(screen) {
  later(14_000 + Math.random() * 14_000, () => {
    const list = [...screen.querySelectorAll('.lobby .slot.filled:not(.offline)')];
    if (!list.length) return;
    if (!calm() && !document.hidden && !document.body.classList.contains('dim')) {
      restartMove(list[Math.floor(Math.random() * list.length)], Math.random() < 0.5 ? 'hop' : 'sway');
    }
    idleMoves(screen);
  });
}

/** Netzwerkhilfe – immer in einer eigenen Zeile. */
const NET_HELP = 'Klappt’s nicht? Gäste-WLAN und VPN am Handy ausschalten.';
const NO_NET_HELP = 'In den Einstellungen des Fernsehers das WLAN verbinden – die Adresse erscheint dann hier.';

export function renderLobby(screen, { room, phoneUrl, popSeat, selection, season, newYear = false, wifi = null, played = 0, pick = false, gameOpts = {}, playedGames = {}, portNote = null, restored = null }) {
  resetFx();
  confetti?.stop();
  leaveStage();
  lastCeremony = null;
  const calm = lobbyShown;
  lobbyShown = true;
  const leader = room.leader;
  const lead = leader?.connected && !leader.away ? leader : null; // Hauptzeile nur für eine Leitung, die da ist
  const standings = room.standings();
  const hasPoints = standings.some((s) => s.total > 0);
  const count = room.active().length; // wer aussetzt, zählt für die Spielerzahl nicht mit
  const choose = !!selection || hasPoints || !!restored; // fortgesetzter Abend: Plakat „Abend fortgesetzt“ auch ohne Punkte
  const offline = offlineTv(phoneUrl);
  const full = room.players.length >= MAX_PLAYERS;
  const stage = !lead ? 'empty' : full ? 'full' : 'first';

  const now = performance.now();
  if (popSeat) entered.set(popSeat, now);
  for (const [id, at] of [...entered]) if (now - at > CHEER_MS) entered.delete(id);
  const width = FIGURE_W[choose ? 'choose' : stage];
  const slots = seatRow(room.players).map((p, i) => {
    const tilt = `--tilt:${TILTS[i]}deg`;
    if (!p) return `<div class="slot empty" data-seat="${i + 1}" style="${tilt}">${freePlace(i + 1, width)}<div class="sign"><div class="name">Platz frei</div></div></div>`;
    const isLeader = leader?.id === p.id;
    const sitout = p.connected && !!p.away; // setzt aus: blass wie getrennt, eigenes Zeichen
    const here = p.connected && !sitout;
    const showLead = isLeader && here;
    const since = entered.has(p.id) ? now - entered.get(p.id) : null; // springt gerade herein
    const off = sitout ? `<span class="slot-off slot-sitout">${icon('pause2')} <span>setzt aus</span></span>` : p.connected ? '' : `<span class="slot-off">${icon('offline')} <span>${choose ? 'getrennt' : 'Verbindung weg'}</span></span>`;
    return `<div class="slot filled ${here ? '' : 'offline'} ${sitout ? 'sitout' : ''} ${showLead ? 'leader' : ''} ${since == null ? '' : 'pop'}" data-seat="${i + 1}" data-id="${esc(p.id)}" data-w="${width}" data-art="${esc(avatarKey(p))}" style="${cvars(p.color)};${tilt}${since ? `;--since:-${Math.round(since)}ms` : ''}">
      <div class="photo">${placeArt(p, width, since != null)}</div>
      <div class="sign"><div class="name ${String(p.name).length > 9 ? 'long' : ''}">${esc(p.name)}</div>${choose ? off : ''}
        ${showLead ? `<span class="slot-lead" title="Spielleitung">${icon('star')}<span>Leitung</span></span>` : ''}</div>
      ${choose ? '' : off}
    </div>`;
  }).join('');
  const boards = choose ? `<div class="slots shelf"><i class="plank"></i>${slots}</div>`
    : `<div class="slots stage">${stage === 'full' ? bunting : ''}<i class="st-valance"></i><i class="st-curtain l"></i><i class="st-curtain r"></i><i class="st-floor"></i>${slots}</div>`;

  const sel = pick && GAMES.find((g) => g.id === selection);
  // Spielwahl per Fernbedienung: Position in der Liste der spielbaren Zettel („3 von 10“) und was OK/Zurück tun
  const pickable = sel ? GAMES.filter((g) => !count || (count >= g.minPlayers && count <= g.maxPlayers)) : [];
  const status = sel
    ? `<span class="pick-pos">${pickable.indexOf(sel) + 1} von ${pickable.length}</span> Steuerkreuz wählt · <span class="key">OK</span> startet ${esc(sel.title)} · <span class="key">Zurück</span> zum Menü`
    : choose
      ? leader
        ? selection
          ? `<b>${esc(leader.name)}</b> schaut sich am Handy ein Spiel an …`
          : `<b>${esc(leader.name)}</b> sucht am Handy das nächste Spiel aus …`
        : 'Warte auf Mitspieler …'
      // Ankommen: die Hauptzeile rechts nennt die Leitung schon – hier nur, was als Nächstes passiert
      : stage === 'full' ? 'Alle Plätze sind besetzt – gleich geht’s los.'
        : stage === 'first' ? `<b>${esc(lead.name)}</b> wählt gleich am Handy das erste Spiel.`
          : leader ? 'Warte auf Mitspieler …' : 'Wer zuerst beitritt, leitet das Spiel.';
  // Auswählen: Hinweis zum Wiederkommen in der Statuszeile (beim Ankommen steht er rechts über der Adresse)
  const away = choose && room.players.some((p) => !p.connected) ? '<div class="sub-hint">Verbindung weg? Einfach mit gleichem Namen wieder beitreten.</div>' : '';
  // Notfall-Spielleitung: unauffälliger Hinweis aufs Fernbedienungs-Menü (nur wenn jemand da ist, der spielen kann) –
  // rechtsbündig in der Zeile der Spielleitung, damit er nichts überdeckt
  const remote = count && !pick ? `<span class="remote-tip"><span class="key">OK</span> Fernbedienung: Menü</span>` : '';

  // QR-Zettel: Überschrift = die eine Scan-Aufforderung. Codes nie automatisch wechseln, beide beschriftet.
  const url = addrHtml(shortUrl(phoneUrl) || '…');
  const join = offline
    ? `<div class="qr no-net">${icon('offline', { cls: 'nn-ic' })}<div>${choose ? 'Der Fernseher ist nicht im WLAN.' : 'Kein WLAN'}</div></div>`
    : wifi
      ? `<div class="qr-pair">
          <div><div class="step">1 · WLAN</div><div class="qr" id="qr-wifi"></div><div class="cap ssid">${esc(wifi.ssid)}</div></div>
          <div><div class="step">2 · Spiel</div><div class="qr" id="qr"></div>${choose ? `<div class="cap addr">${url}</div>` : ''}</div>
        </div>`
      : `<div class="qr-frame"><div class="qr" id="qr"></div></div>${choose ? `<div class="url">${url}</div>` : ''}`;

  // Hinweis „anderer Port“ (web/tv/backup.js): beim Ankommen als Zettel unten links, in der Auswahl im QR-Zettel
  const note = portNote;
  const name = lead ? esc(lead.name) : '';
  const title = stage === 'first' ? `<span class="call-star">${icon('star')}</span> ${name} ist Spielleitung`
    : stage === 'full' ? `${name} wählt das erste Spiel`
      : offline ? 'Fernseher ins WLAN bringen'
        : season && newYear ? 'Frohes neues Jahr!' : 'Handy ins gleiche WLAN';
  const step = offline
    ? (stage === 'empty' ? '' : 'Der Fernseher ist nicht im WLAN – neue Handys kommen erst danach dazu.')
    : stage === 'full' ? 'Verbindung weg? Mit gleichem Namen zurück:'
      : stage === 'first' ? 'Wer noch mitspielt: Handy ins gleiche WLAN.'
        : season && newYear ? 'Handy ins gleiche WLAN.' : '';
  // Rechte Spalte: oben die Ansage, darunter füllt die Bühne den Rest (kein leeres Band). Voll besetzt braucht die Ansage
  // nur noch den Weg zurück (gleicher Name + die Adresse, klein und ohne gelbes Schild) – die Bühne wird höher.
  const fullCall = stage === 'full' && !offline;
  const addr = addrHtml(phoneUrl ? String(phoneUrl).replace(/\/$/, '') : '…');
  const help = `<p class="call-help">${offline ? NO_NET_HELP : NET_HELP}</p>`;
  const call = choose ? '' : `<section class="lobby-call call-${stage}${offline ? ' call-offline' : ''}">
      <h1 class="call-title">${title}</h1>
      ${fullCall ? '' : `${step ? `<p class="call-step">${step}</p>` : ''}
      ${offline ? '' : `<div class="call-sub">Oder im Browser öffnen:</div><div class="url-big">${addr}</div>`}
      ${help}`}
      ${fullCall ? `<div class="call-rejoin"><p class="call-step">${step}</p><span class="url-line">${addr}</span></div>${help}` : ''}
      ${boards}
    </section>`;

  const kicker = offline ? 'Mitspielen' : 'Mit dem Handy scannen';
  screen.innerHTML = `
    <div class="lobby ${choose ? 'choose' : 'arrive'} ${calm ? 'calm' : ''} ${pick ? 'remote-pick' : ''} ${note ? 'port-note' : ''} ${offline ? 'no-net' : ''}">
      ${season ? lights(true) : ''}<div class="confetti-bits" aria-hidden="true"></div>
      ${leadLine(status + away, '', false, remote)}
      <section class="join-card paper">
        <span class="tape top"></span>
        <h2 class="join-kicker">${kicker}</h2>
        ${join}
        ${choose ? (note ? `<div id="port-note" class="pn-card" role="status">${noteHtml(portNoteShort(note.preferred, note.actual, note.saved))}</div>`
          : offline ? '' : `<div class="hint hand">${wifi ? 'Erst Code 1, dann Code 2.' : 'Handy ins gleiche WLAN'}</div>`) : ''}
      </section>
      ${call}
      ${note && !choose ? `<div id="port-note" role="status">${noteHtml(portNoteText(note.preferred, note.actual, note.saved))}</div>` : ''}
      ${choose ? boards : ''}
      ${choose ? `${poster(selection, leader, count, gameOpts[selection], playedGames[selection] ?? 0, restored)}
        <div class="game-pills">${GAMES.map((g, i) => {
          const off = count > 0 && (count < g.minPlayers || count > g.maxPlayers);
          return `<div class="gp ${selection === g.id ? 'chosen' : ''} ${pick && selection === g.id ? 'focus' : ''} ${off ? 'off' : ''}" data-id="${esc(g.id)}" style="animation-delay:${0.04 * i}s;--tilt:${((i * 7) % 5) - 2}deg">${pick && selection === g.id ? `<span class="gp-check">${icon('check')}</span>` : ''}${badge(g.id)}<span class="gt">${esc(g.title).replace(/ (…|&amp;)/g, '&nbsp;$1')}</span>${off ? `<span class="gn">ab ${g.minPlayers}</span>` : ''}</div>`;
        }).join('')}</div>
        ${tally(standings, hasPoints, played, count || room.players.length)}` : ''}
    </div>`;
  drawQr(phoneUrl);
  if (wifi && !offline) drawQr(wifiQrText(wifi.ssid, wifi.pass), 'qr-wifi');
  fitPoster(screen.querySelector('.poster:not(.idle)'));
  fitJoin(screen);
  for (const slot of screen.querySelectorAll('.slot.pop')) endCheer(slot, CHEER_MS - (now - entered.get(slot.dataset.id)));
  idleMoves(screen);
}

/**
 * Adresse und WLAN-Name im QR-Zettel einpassen: Wird ein Stück zu breit (die Adresse bricht nur vor dem Port-Doppelpunkt,
 * der WLAN-Name nur an Leerzeichen) oder der WLAN-Name länger als zwei Zeilen, wird die Schrift Schritt für Schritt
 * kleiner (bis 18 px). Das gilt auch für die kleine Adresse unter den Plätzen der vollen Lobby (.url-line), die nie
 * umbricht. Ein WLAN-Name ohne Leerzeichen, der selbst dann nicht passt, darf als Letztes irgendwo umbrechen.
 */
function fitJoin(screen) {
  for (const el of screen.querySelectorAll('.join-card .url, .qr-pair .cap, .lobby-call .url-big, .lobby-call .url-line')) {
    if (!el.clientWidth) continue; // ohne Layout (Tests ohne DOM-Maße) nichts tun
    const ssid = el.classList.contains('ssid');
    let size = parseFloat(getComputedStyle(el).fontSize);
    const over = () => el.scrollWidth > el.clientWidth + 1 || (ssid && el.scrollHeight > size * 1.2 * 2 + 2);
    while (over() && size > 18) {
      size -= 1;
      el.style.fontSize = `${size}px`;
    }
    if (ssid && el.scrollWidth > el.clientWidth + 1) el.classList.add('any');
  }
}

/** Adresse zum Abtippen: umbrechen darf sie höchstens direkt vor dem Port-Doppelpunkt – nie mitten in einer Zahl. */
export function addrHtml(text) {
  const s = String(text ?? '');
  const i = s.lastIndexOf(':');
  if (i <= 0 || !/^:\d+$/.test(s.slice(i))) return `<span class="nowrap">${esc(s)}</span>`;
  return `<span class="nowrap">${esc(s.slice(0, i))}</span><wbr><span class="nowrap">${esc(s.slice(i))}</span>`;
}

/**
 * Plakat auf seine feste Höhe einpassen: zweizeiliger Titel → kleinere Schrift; passt die Beschreibung dann nicht
 * (oder wird sie abgeschnitten), wird sie kleiner und darf vier Zeilen haben – erst ganz zuletzt kommt „…“.
 */
function fitPoster(el) {
  const body = el?.querySelector('.poster-body');
  const h2 = body?.querySelector('h2');
  const p = body?.querySelector('p');
  if (!h2 || !p || !el.clientHeight) return; // ohne Layout (Tests ohne DOM-Maße) nichts tun
  const cs = getComputedStyle(el);
  const room = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  if (h2.offsetHeight > parseFloat(getComputedStyle(h2).fontSize) * 1.5) h2.classList.add('two');
  const clipped = () => p.scrollHeight > p.clientHeight + 2;
  if (body.offsetHeight > room || clipped()) p.classList.add('tight');
  if (body.offsetHeight > room) p.classList.add('short'); // notfalls drei Zeilen in kleiner Schrift
}

/**
 * Plakat des gerade angesehenen Spiels (oder Platzhalter, solange niemand blättert).
 * chosen: am Handy gewählte Optionen (sonst Standard), played: so oft heute schon gespielt.
 */
function poster(selection, leader, count, chosen = null, played = 0, restored = null) {
  const g = GAMES.find((x) => x.id === selection);
  if (!g && restored) {
    return `<section class="poster paper idle restored"><span class="tape tl"></span><span class="tape tr"></span>
      <div class="poster-emblem idle-ic">${icon('refresh')}</div>${restoreHtml(restored, leader?.name)}</section>`;
  }
  if (!g) {
    return `<section class="poster paper idle"><span class="tape tl"></span><span class="tape tr"></span>
      <div class="poster-emblem idle-ic">${icon('party')}</div>
      <div class="poster-body"><span class="stamp">Was spielen wir?</span>
        <h2>Nächste Runde</h2>
        <p>${leader ? `${esc(leader.name)} wählt am Handy ein Spiel aus – hier erscheint es gleich groß.` : 'Wer zuerst beitritt, leitet das Spiel.'}</p></div>
    </section>`;
  }
  const n = g.minPlayers === g.maxPlayers ? `${g.minPlayers} Leute` : `${g.minPlayers}–${g.maxPlayers} Leute`;
  const fits = !count || (count >= g.minPlayers && count <= g.maxPlayers);
  const opts = (g.options ?? []).slice(0, 2).map((o) => {
    const d = o.choices.find((c) => c.value === chosen?.[o.key]) ?? o.choices.find((c) => c.value === o.default) ?? o.choices[0];
    return `<span>${esc(o.label)}: ${esc(noEmoji(d?.label))}</span>`;
  }).join('');
  const min = gameMinutes(g, chosen ?? {}, count || 3);
  const kind = [KINDS[g.kind], min ? `ca. ${min} Min` : ''].filter(Boolean).join(' · ');
  return `<section class="poster paper" style="--g:var(--g-${esc(g.id)}, var(--accent))"><span class="tape tl"></span><span class="tape tr"></span>
    <div class="poster-emblem">${badge(g.id)}</div>
    <div class="poster-body"><span class="stamp">Gerade im Blick</span>
      <h2>${esc(g.title)}</h2>
      <p>${esc(g.blurb ?? '')}</p></div>
    <div class="poster-facts hand"><span class="${fits ? '' : 'nofit'}">${n}</span>${kind ? `<span class="pf-kind">${esc(kind)}</span>` : ''}${opts}${played ? `<span class="pf-played">${icon('check')}${played > 1 ? `heute ${played}× gespielt` : 'heute gespielt'}</span>` : ''}</div>
  </section>`;
}

const GROUP = { 1: 'allein', 2: 'zu zweit', 3: 'zu dritt', 4: 'zu viert' };
/** Kleine Zeile auf dem Abendwertungs-Zettel: wie Abendpunkte vergeben werden (aus PLACEMENT_TABLE in core/room.js). */
function pointsRule(n) {
  const k = Math.min(MAX_PLAYERS, Math.max(1, n || 1));
  const table = PLACEMENT_TABLE[k] ?? [];
  return `<div class="st-rule">Je Spiel ${GROUP[k] ?? ''}: ${table.join(' · ')} Punkte</div>`;
}

/** Abendwertung als Zettel mit Strichen (Balken in Spielerfarbe, nur scaleX). */
function tally(standings, hasPoints, played, count = 0) {
  const best = Math.max(1, ...standings.map((s) => s.total));
  return `<section class="standings paper lined"><span class="pin"></span>
    <h2>Abendwertung</h2>${played ? `<div class="st-sub hand">nach ${plural(played, 'Spiel', 'Spielen')}</div>` : ''}
    ${hasPoints
      ? `<ol>${standings.map((s) => `<li data-id="${esc(s.id)}" style="${cvars(s.color)};--w:${(s.total / best).toFixed(3)}"><span class="place">${s.place}</span>${avatarHtml(s, 44, { festive: false })}<span class="nm">${esc(s.name)}</span><span class="pts">${s.total}</span><span class="bar"></span></li>`).join('')}</ol>`
      : '<p class="st-empty">Noch keine Punkte. Jedes Spiel bringt Abendpunkte nach Platzierung.</p>'}
    ${pointsRule(count)}
  </section>`;
}

/** Inhalt eines WLAN-QR-Codes (von Android- und iPhone-Kameras verstanden). */
export function wifiQrText(ssid, pass) {
  const q = (s) => String(s).replace(/([\\;,:"])/g, '\\$1');
  return pass ? `WIFI:T:WPA;S:${q(ssid)};P:${q(pass)};;` : `WIFI:T:nopass;S:${q(ssid)};;`;
}

/** Adresse ohne „http://“ und Schrägstrich – lässt sich leichter abtippen. */
export function shortUrl(url) {
  return String(url ?? '').replace(/^https?:\/\//, '').replace(/\/$/, '');
}

/** Liefert der TV nur eine Loopback-Adresse, ist er nicht im Netzwerk. */
export function offlineTv(url) {
  return /^https?:\/\/(127\.|localhost|\[::1\])/.test(String(url ?? ''));
}

/** Kleiner QR-Zettel (Ergebnis, Siegerehrung) – für alle, die später dazukommen. */
function cornerJoin(phoneUrl) {
  if (!phoneUrl || offlineTv(phoneUrl)) return '';
  return `<div class="corner-join paper"><div class="qr" id="qr"></div><div><div class="t">Mitspielen</div><div class="u">${addrHtml(shortUrl(phoneUrl))}</div></div></div>`;
}

export function drawQr(url, id = 'qr') {
  const box = document.getElementById(id);
  if (!box || !url || offlineTv(url) || typeof qrcode !== 'function') return;
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  box.innerHTML = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true });
}

// ---- Auszeichnungen ---------------------------------------------------------------------
// Spiele liefern den Namen eines gezeichneten Zeichens (web/shared/icons.js, awardIcon); alte Daten noch ein Emoji.

/** Auszeichnung als Sticker-Etikett (Zeichen, Titel, auf Wunsch Name). */
function awardCard(a, p, delay, withName = false) {
  return `<div class="award-card" style="animation-delay:${delay.toFixed(2)}s;${cvars(p.color)}">
    <span class="ic">${awardIcon(a.icon)}</span>
    <div class="aw-txt"><div class="t">${esc(a.title)}</div>${withName ? `<div class="x">${esc(p.name)}</div>` : ''}</div></div>`;
}

// ---- Ergebnis: Podest aus Pappkartons ------------------------------------------------------
/**
 * „Dieses Spiel“: Platz, Gesicht, Name und Spielpunkte (Stempel auf dem Karton). Abendpunkte stehen nur auf dem
 * Zettel „Gesamt heute“ – so werden Spiel- und Abendpunkte nicht verwechselt (ui-plan 3A).
 * Gleichstand: gleiche Platzzahl → gleich hohe Kartons, gleich große Pappfiguren, jede Person auf Platz 1 mit Krone.
 * Plätze werden von hinten nach vorn enthüllt (zuletzt Platz 1).
 * entries: [{ id, place, name, color, avatar, score? }] · size: Breite der Siegerfigur (flache Fassung), die anderen etwas kleiner
 * @returns {{ html: string, order: object[], winnerAt: number }} winnerAt = ms, wann Platz 1 steht; order bekommt dazu
 *   at (ms) und win – danach richtet sich auch die 3D-Bühne (podium/host.js), die hinter denselben Schildern steht
 */
function podium(entries, { start, gap, size = 250 }) {
  const heights = { 1: 280, 2: 215, 3: 170, 4: 136 }; // Platz 4: Zahl und Stempel übereinander, ohne sich zu berühren
  const sorted = [...entries].sort((a, b) => a.place - b.place);
  const order = sorted.length >= 2 ? [sorted[1], sorted[0], ...sorted.slice(2)] : sorted;
  const last = sorted[sorted.length - 1].place;
  // Reihenfolge der Enthüllung: schlechteste Platzierung zuerst
  const ranks = [...new Set(sorted.map((e) => e.place))].sort((a, b) => b - a);
  const at = (place) => start + ranks.indexOf(place) * gap;
  const winnerAt = at(1);
  const html = `<div class="podium n${entries.length}">${order.map((e, i) => {
    const d = at(e.place);
    const win = e.place === 1;
    // Wer gewinnt, jubelt; der letzte Platz verzieht das Gesicht. Allein gespielt: Jubel nur beim Rekord (renderResults)
    Object.assign(e, { at: d, win, mood: e.mood ?? (win ? 'jubel' : e.place === last ? 'autsch' : 'normal') });
    const h = heights[e.place] ?? heights[4];
    return `<div class="pod p${e.place} ${win ? 'winner' : ''}" style="${cvars(e.color)};--d:${d}ms;--tilt:${TILTS[i] / 2}deg;--col:${i + 1};--h:${h}px">
      <div class="pod-who"><div class="pod-av">${avatarHtml(e, win ? size : Math.round(size * 0.84), { frame: 'cutout', body: true, mood: e.mood, ...(win ? { festive: false, hat: 'krone' } : {}) })}</div></div>
      <div class="name ${String(e.name).length > 9 ? 'long' : ''}">${esc(e.name)}</div>
      <div class="pod-block" style="height:${h}px">
        <span class="pod-num">${e.place}</span>
        ${e.score ? `<div class="award stamp tnum">${esc(e.score)}</div>` : ''}
      </div>
    </div>`;
  }).join('')}</div>`;
  return { html, order, winnerAt };
}

/**
 * „Gesamt heute“ als Zettel: Platz, Gesicht, Name, Spalten „Dazu“ (Abendpunkte aus diesem Spiel) und „Gesamt“.
 * Die Endsumme steht von Anfang an da, nur der Zugewinn zählt hoch; die Zeilen rücken von der alten zur neuen
 * Reihenfolge. Wer nicht mitgespielt hat, bekommt „–“ statt „+0“.
 */
function eveningSheet(room, results, at, played) {
  const rows = room.standings().map((p) => {
    const r = results.find((x) => x.id === p.id);
    return { ...p, gain: r ? r.award || 0 : null };
  });
  for (const r of rows) r.before = r.total - (r.gain ?? 0);
  const old = [...rows].sort((a, b) => b.before - a.before);
  const best = Math.max(1, ...rows.map((r) => r.total));
  const gain = (g) => (g == null ? '<span class="ev-gain none">–</span>'
    : `<span class="ev-gain tnum"><span class="count-up" data-prefix="${g < 0 ? '' : '+'}" data-from="0" data-to="${g}" data-at="${at}">${g < 0 ? '' : '+'}${g}</span></span>`);
  return `<aside class="evening paper lined"><span class="tape top"></span>
    <h2>Gesamt heute</h2>${played ? `<div class="st-sub">nach ${plural(played, 'Spiel', 'Spielen')}</div>` : ''}
    <div class="ev-cols" aria-hidden="true"><span>Dazu</span><span>Gesamt</span></div>
    <ol class="mix-race" style="--at:${at}ms">${rows.map((p, i) => `<li style="${cvars(p.color)};--shift:${old.indexOf(p) - i};--w:${(Math.max(0, p.total) / best).toFixed(3)}">
      <span class="place tnum">${p.place}</span>${avatarHtml(p, 40, { festive: false })}<span class="nm${String(p.name).length > 9 ? ' long' : ''}">${esc(p.name)}</span>
      ${gain(p.gain)}<b class="ev-total tnum">${String(p.total).replace('-', '−')}</b><span class="bar"></span></li>`).join('')}</ol>
    ${pointsRule(results.length)}
  </aside>`;
}

/**
 * Solo-Rekord als Zettel (Texte aus tv/fame.js → soloLines): Überschrift, darunter „Heute“ und der Rekord mit
 * derselben Einheit nebeneinander, ein fremder Halter mit Namen. Ältere Daten ohne Felder: Titel + Zeile.
 */
export function soloNote(solo) {
  if (!solo?.title) return '';
  const win = solo.status === 'new' || solo.status === 'first';
  const cells = solo.today != null
    ? `<div class="sn-cells"><div class="sn-cell today"><span class="sn-k">Heute</span><b class="sn-v tnum">${esc(solo.today)}</b></div>${solo.best
      ? `<div class="sn-cell best"><span class="sn-k">${esc(solo.best.label)}</span><b class="sn-v tnum">${esc(solo.best.value)}</b>${solo.best.by ? `<span class="sn-by">${esc(solo.best.by)}</span>` : ''}</div>` : ''}</div>
      ${solo.note ? `<span class="sn-line">${esc(solo.note)}</span>` : ''}`
    : `<span class="sn-line">${esc(solo.line)}</span>`;
  return `<div class="solo-note paper ${esc(solo.status)}"><span class="tape top"></span>
    ${icon(win ? 'trophy' : 'target', { cls: 'sn-ic' })}<div class="sn-text"><b class="sn-title">${esc(solo.head ?? solo.title)}</b>${cells}</div></div>`;
}

/** Allein gespielt: kein Podest mit leeren Plätzen – Gesicht und Name neben dem Rekord-Zettel. */
function soloStage(e, solo, awards) {
  const note = soloNote(solo) || `<div class="solo-note paper none"><span class="tape top"></span>${icon('target', { cls: 'sn-ic' })}<div class="sn-text"><b class="sn-title">Allein gespielt</b>${e.score
    ? `<div class="sn-cells"><div class="sn-cell today"><span class="sn-k">Heute</span><b class="sn-v tnum">${esc(e.score)}</b></div></div>` : ''}</div></div>`;
  return `<div class="solo-stage" style="${cvars(e.color)};--d:350ms">
    <div class="solo-who">${avatarHtml(e, 250, { frame: 'cutout', body: true, mood: e.mood, festive: false })}<div class="name">${esc(e.name)}</div></div>
    ${note}</div>${awards}`;
}

export function renderResults(screen, { room, gameDef, results, mix = null, highlights = [], phoneUrl = '', played = 0, solo = null }) {
  resetFx();
  lobbyShown = false;
  const fresh = lastCeremony !== results;
  lastCeremony = results;
  const entries = results.map((r) => {
    const p = room.get(r.id);
    return { id: r.id, place: r.place, name: p?.name ?? '?', color: p?.color ?? '#888', avatar: p?.avatar, figure: p?.figure, score: r.scoreLabel ?? '' };
  });
  const alone = entries.length === 1;
  if (alone) entries[0].mood = solo?.status === 'new' || solo?.status === 'first' ? 'jubel' : 'normal';
  // Die 3D-Bühne braucht einen Moment Vorlauf; ohne sie geht es sofort los
  const stage = fresh ? openPodium(results) : keptPodium(results);
  // Auszeichnungen unter der jeweiligen Person (gleiche Spalten wie das Podest), höchstens zwei je Person
  const mine = (id) => (highlights ?? []).filter((a) => a.id === id && room.get(a.id)).slice(0, 2);
  const rows = Math.max(...entries.map((e) => mine(e.id).length)); // je mehr darunter steht, desto kleiner die Figuren
  const { html, order, winnerAt } = podium(entries, { start: stage ? LEAD : 350, gap: 450, size: [250, mix ? 200 : 240, mix ? 150 : 210][rows] });
  const awards = (highlights ?? []).some((a) => room.get(a.id))
    ? `<div class="pod-awards n${order.length}">${order.map((e, i) => `<div class="pa-col">${mine(e.id).map((a, k) => awardCard(a, room.get(a.id), winnerAt / 1000 + 0.6 + (i * 2 + k) * 0.18)).join('')}</div>`).join('')}</div>`
    : '';
  const leader = room.leader;
  const next = mix ? (mix.next ? 'nächstes Spiel' : 'Siegerehrung') : 'zur Spielauswahl';
  screen.innerHTML = `
    <div class="results ${mix ? 'mix-show' : ''} ceremony ${fresh ? '' : 'replay'}">
      <div class="res-head">
        ${badge(gameDef.id)}<span class="stamp res-stamp">Ergebnis</span>
        <h1 class="big">${esc(gameDef.title)}</h1>
      </div>
      <div class="res-stage${alone ? ' alone' : ''}">${alone ? soloStage(entries[0], solo, awards) : `<h2 class="res-col-h">Dieses Spiel</h2>${html}${awards}`}</div>
      <div class="res-side">
        ${eveningSheet(room, results, winnerAt + 650, played)}
        ${mix ? mixTrack(mix) : ''}
        ${cornerJoin(phoneUrl)}
      </div>
      ${mix
        ? `<div class="mix-line"><span class="mix-badge">${icon('party')} Party-Mix · Spiel ${mix.index} von ${mix.total}</span>
            <span>${mix.next ? `Als Nächstes: <b>${esc(mix.next)}</b>` : `Gleich: <b>die große Siegerehrung</b>`}</span>
            ${mix.hold ? `<span class="mix-count">· pausiert</span>`
              : mix.blocked === 'midnight' ? '<span class="mix-count">· nach Mitternacht geht’s weiter</span>'
              : mix.blocked === 'away' ? '<span class="mix-count">· wartet, bis alle zurück sind</span>'
              : mix.waiting?.length ? `<span class="mix-count">· warte auf ${esc(mix.waiting.join(', '))} …</span>`
              : `<span class="mix-count" data-deadline="${mix.deadline}"></span>`}</div>`
        : ''}
      ${leadLine(`Weiter: ${leader ? `<b>${esc(leader.name)}</b> am Handy oder ` : ''}OK auf der Fernbedienung (${next})`, 'remote-hint', true)}
    </div>`;
  stage?.mount(screen.querySelector('.results'), [...screen.querySelectorAll('.pod, .solo-who')], { order, winnerAt, season: isSeason(), solo: alone, top: order.length > 2 && order[0].win ? 244 : 168 });
  drawQr(phoneUrl);
  countUps(screen, fresh);
  if (fresh) {
    const winColors = entries.filter((e) => e.place === 1).map((e) => e.color);
    later(winnerAt + 250, () => (stage && stage.phase !== 'flat') || fxConfetti()?.cannon(560, 1090, 70, 0, 50, [...winColors, '#FFD23F', '#FFF4DC']));
  }
  const count = screen.querySelector('.mix-count[data-deadline]');
  if (count) {
    const tick = () => {
      if (!count.isConnected) return;
      const left = Math.max(0, Math.ceil((Number(count.dataset.deadline) - Date.now()) / 1000));
      count.textContent = left ? `· weiter in ${left} s` : '';
      if (left) setTimeout(tick, 250);
    };
    tick();
  }
  return { winnerAt: fresh ? winnerAt : 0 };
}

/** Fortschrittsleiste des Party-Mix: Embleme in Spielreihenfolge – gespielt (Haken), gerade gespielt, als Nächstes. */
function mixTrack(mix) {
  if (!mix.plan?.length) return '';
  const done = mix.done ?? mix.index;
  return `<div class="mix-track paper" role="img" aria-label="Party-Mix: Spiel ${mix.index} von ${mix.total}">
    <div class="mt-label"><b>Party-Mix</b><span class="mt-pos">${done < mix.total ? `Spiel ${done + 1} von ${mix.total} als Nächstes` : `alle ${mix.total} gespielt`}</span></div><div class="mt-row">${mix.plan.map((id, i) => {
    const cls = i < done - 1 ? 'past' : i === done - 1 ? 'now' : i === done ? 'next' : 'later';
    return `${i ? '<i class="mt-gap"></i>' : ''}<span class="mt-step ${cls}" style="--g:var(--g-${esc(id)}, var(--accent))">${badge(id)}${i < done ? `<span class="mt-done">${icon('check')}</span>` : ''}</span>`;
  }).join('')}<i class="mt-gap"></i><span class="mt-step end ${done >= mix.plan.length ? 'next' : 'later'}">${icon('trophy')}</span></div></div>`;
}

const isSeason = () => document.documentElement.classList.contains('season');

// ---- Siegerehrung: Urkunde ------------------------------------------------------------------
let show = null; // läuft gerade die Podest-Bühne vor der Urkunde? { key, end(why) }

function leaveStage() {
  show = null;
  closePodium();
}

/** Von der Podest-Bühne gleich zur Urkunde. @returns {boolean} ob die Bühne noch lief */
export function skipFinaleShow() {
  if (!show) return false;
  show.end('skip');
  return true;
}

/**
 * Große Siegerehrung am Ende des Abends (bzw. des Party-Mix): Urkunde mit Sieger-Porträt. Kann der Fernseher 3D, kommt
 * davor das Podest groß ins Bild. data-winner-at: ms bis zum Sieger-Moment, data-cert-at: ms bis zur Urkunde (nur mit Bühne).
 * @param {{onCert?:(why:'time'|'skip'|'flat')=>void}} o onCert: Bühne vorbei, die Urkunde ist da ('flat': doch keine Bühne)
 */
export function renderFinale(screen, { room, awards = [], phoneUrl = '', season = false, played = 0, onCert = null }) {
  resetFx();
  lobbyShown = false;
  const st = room.standings();
  const key = `finale:${st.map((s) => `${s.id}=${s.total}`).join(',')}`;
  const fresh = lastCeremony !== key;
  lastCeremony = key;
  const winners = st.filter((x) => x.place === 1);
  const rest = st.filter((x) => x.place !== 1);
  // Erst die anderen (von hinten), dann der Sieger
  const stage = fresh ? openPodium(key, { moving: true }) : (show?.key === key ? keptPodium(key) : null);
  if (!stage) leaveStage();
  const start = stage ? LEAD + 100 : 700;
  const gap = 1100;
  const ranks = [...new Set(rest.map((x) => x.place))].sort((a, b) => b - a);
  const winnerAt = start + ranks.length * gap;
  const certAt = endAt(winnerAt) + 900;
  // Nach der Bühne ist alles verraten: Die Urkunde legt sich hin und füllt sich zügig. Sonst enthüllt sie selbst.
  let when = stage ? (place) => (place === 1 ? 250 : 0) : (place) => (place === 1 ? winnerAt : start + ranks.indexOf(place) * gap);
  const date = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const names = winners.map((w) => w.name);
  // Mehrere Sieger: jeder Name bleibt am Stück (eigene Zeile, wenn es nicht passt), alle gleich groß
  const longest = Math.max(4, ...names.map((n) => n.length));
  const size = names.length > 2 ? 170 : names.length > 1 ? 260 : 360; // drei oder vier Gleichplatzierte: 2 × 2 Porträts
  const many = names.length > 2 ? 'many' : names.length > 1 ? 'duo' : '';
  const shownAwards = awards.filter((a) => room.get(a.id)).slice(-3);
  const medal = { 1: 'gold', 2: 'silver', 3: 'bronze' };
  const all = st.length <= MAX_PLAYERS; // alle passen in die Seitenspalte → „Abendwertung“, sonst nur „Weitere Plätze“
  const big = stage && podium(st.map((s) => ({ ...s, score: plural(s.total, 'Abendpunkt', 'Abendpunkte') })), { start, gap });
  const draw = () => {
    screen.innerHTML = `
    <div class="finale ceremony ${fresh ? '' : 'replay'}${show ? ' showing' : ''}" data-winner-at="${fresh ? winnerAt : 0}" data-cert-at="${fresh && show ? certAt : 0}" style="--win:${when(1)}ms">
      ${show ? `<section class="fin-show"><h1 class="fs-head paper"><span class="tape top"></span>Siegerehrung</h1><div class="res-stage">${big.html}</div></section>` : ''}
      <section class="cert paper">
        <span class="tape tl"></span><span class="tape tr"></span><span class="tape bl"></span><span class="tape br"></span>
        <div class="cert-head"><span class="stamp cert-stamp">Sieg des Abends</span><span class="cert-date hand">${esc(date)}</span></div>
        <div class="cert-main">
          <div class="cert-portrait ${many}">${winners.slice(0, 4).map((w) => `<span class="cp" style="${cvars(w.color)}">${isDrawn(w) ? `<span class="crown">${icon('crown')}</span>` : ''}${avatarHtml(w, size, { hi: true, festive: false, hat: 'krone', mood: 'jubel' })}</span>`).join('')}</div>
          <div class="cert-text">
            <div class="cert-kicker hand">Urkunde für</div>
            <div class="cert-name${names.length > 1 ? ' group' : ''}" style="--nl:${longest}">${names.map((n, i) => `${i ? '<span class="amp">&amp;</span>' : ''}<span class="cn">${esc(n)}</span>`).join('')}</div>
            <div class="finale-winner">${names.length > 1 ? 'teilen sich den Abend!' : 'gewinnt den Abend!'}</div>
            <div class="cert-pts"><span class="sticker gold">${winners[0]?.total ?? 0}</span><span>Abendpunkte</span></div>
          </div>
        </div>
        ${shownAwards.length ? `<div class="awards">${shownAwards.map((a, i) => awardCard(a, room.get(a.id), when(1) / 1000 + 1.4 + i * 0.25, true)).join('')}</div>` : ''}
        <div class="cert-sign hand">gez. ${st.map((s) => `<span style="--c:${esc(s.color)}">${esc(s.name)}</span>`).join(' · ')}</div>
      </section>
      <aside class="finale-side">
        ${rest.length ? `<h2>${all ? 'Abendwertung' : 'Weitere Plätze'}</h2><ol class="others">${(all ? st : rest).map((s) => `<li class="${s.place === 1 ? 'win' : ''}" style="${cvars(s.color)};animation-delay:${when(s.place)}ms">
          <span class="sticker ${medal[s.place] ?? 'paper-st'} tnum">${s.place}</span>${avatarHtml(s, 80, { festive: false })}
          <div><div class="nm">${esc(s.name)}</div><div class="pts tnum">${plural(s.total, 'Abendpunkt', 'Abendpunkte')}</div></div></li>`).join('')}</ol>` : ''}
        ${leadLine(`${room.leader ? `<b>${esc(room.leader.name)}</b> am Handy oder ` : ''}OK: weiterspielen, Punkte bleiben${played ? ` · ${plural(played, 'Spiel', 'Spiele')} heute` : ''}`, '', true)}
        ${cornerJoin(phoneUrl)}
      </aside>
    </div>`;
    drawQr(phoneUrl);
  };
  const party = () => celebrate(winners.map((s) => s.color));
  if (!stage) {
    draw();
    if (fresh) later(winnerAt + 300, party);
    return { winnerAt: fresh ? winnerAt : 0 };
  }
  show = {
    key,
    end(why) {
      show = null;
      resetFx();
      if (why === 'flat') { // die Urkunde übernimmt mitten in der Enthüllung
        const late = stage.elapsed;
        when = (place) => (place === 1 ? winnerAt : start + ranks.indexOf(place) * gap) - late;
        draw();
        later(Math.max(0, winnerAt - late) + 300, party);
      } else {
        screen.querySelector('.finale')?.classList.remove('showing'); // die Bühne bleibt dahinter stehen, bis die Urkunde liegt
        later(300, party);
        later(900, () => {
          closePodium();
          screen.querySelector('.fin-show')?.remove();
        });
      }
      onCert?.(why);
    },
  };
  draw();
  const box = screen.querySelector('.fin-show');
  stage.mount(box, [...box.querySelectorAll('.pod')], { order: big.order, winnerAt, season, top: big.order.length > 2 && big.order[0].win ? 190 : 140, unit: 1.3, onFlat: () => show?.end('flat') });
  later(Math.max(0, certAt - stage.elapsed), () => show?.end('time'));
  return { winnerAt: fresh ? winnerAt : 0 };
}
