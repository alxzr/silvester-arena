// Muss zuerst laden: stellt den gesicherten Speicher wieder her, bevor andere Module ihn lesen (App-Brücke).
import { backup, backupHooks, portNote } from './backup.js';
import { galleryPages, showGallery, clearKeepsakes, keepsakeCounts, answerKeepsakes } from './keepsakes.js';
import { badge } from '../shared/art.js';
import { icon } from '../shared/icons.js';
// TV-Seite: Sitzplätze, Lobby, Spielablauf, Abendwertung, Mitternacht.
import { HostConnection } from '../shared/net.js';
import { Room, STALE_ROOM_MS, LEADER_ASK_MS, sanitizeAvatar, shownFigure } from '../core/room.js';
import { GameShell } from '../core/shell.js';
import { GAMES, gameById } from '../games/tv-registry.js';
import { WordStore } from './words-store.js';
import { MIN_CUSTOM } from '../games/draw/tv.js';
import { remoteBtn, remoteKeys } from './remote-ui.js';
import { restoreInfo } from './restore-note.js';
import { MIDNIGHT_CALM, countdownHtml, celebrateHtml } from './midnight-view.js';
import { MidnightCrew } from './midnight-crew.js';
import { MidnightClock, formatLeft, clockCorrection, isSilvesterSeason, setSeasonMode, addOffsetSample, deviceOffset } from './midnight.js';
import { Fireworks } from './fireworks.js';
import { sound, setMusicHook } from './sound.js';
import { audio } from './audio.js';
import { MusicDirector, GAME_MOODS, MOODS } from './music.js';
import { esc } from './dom.js';
import { renderLobby, refreshFigures, renderResults, skipResultsShow, renderFinale, skipFinaleShow, stopScreenFx, drawQr, shortUrl, addrHtml, offlineTv } from './screens.js';
import { DONE, HOP, LAND } from './podium/plan.js';
import { markSitout, fitHead } from './stage.js';
import { Mix, planMix, cleanMixOff, MIX_LABELS, mixWinners, mixSettings } from '../core/mix.js';
import { collect, dropUniversal } from '../core/highlights.js';
import { initDebug, logError, logClientError } from './debug.js';
import { perf, showPerfBadge } from './perf.js';
import { setAvatarFestive, avatarThumb, avatarHtml } from './avatar.js';
import { ReactionHub } from './reactions.js';
import { FameHall } from './fame-page.js';
import { optionsKey } from './fame.js';
import { REACT_GAP_MS } from '../core/reactions.js';
import { cleanOptions } from '../core/game-meta.js';
import { VoteHost } from './vote.js';
import { hasRules, howtoOf, rulesLines } from '../games/kit/howto.js';
import { rulesCardHtml } from './rules-card.js';


const ROOM_KEY = 'silvester-arena.room';
const AWARDS_KEY = 'silvester-arena.awards';
const MIX_KEY = 'silvester-arena.mix';
const WIFI_KEY = 'silvester-arena.wifi';
const RULES_KEY = 'silvester-arena.rules'; // Spiele, deren Regeln heute Abend schon gezeigt wurden
const MIX_OFF_KEY = 'silvester-arena.mixOff'; // für den Party-Mix abgewählte Spiele
const MIX_SET_KEY = 'silvester-arena.mixSettings'; // zuletzt gestarteter Party-Mix: Anzahl, Ton, Länge (Start per Fernbedienung)
const MIX_PLAN_MS = 5000; // so lange zeigt der TV nach dem Mix-Start den Spielplan
const EVENING_KEY = 'silvester-arena.evening'; // heute gewählte Optionen je Spiel und gespielte Spiele des Abends
const RULES_MS = 30000; // Regelkarte: so lange, bis das Spiel von selbst startet (Leitung/OK startet sofort)
const RULES_PAUSE_TEXT = 'Regeln am Fernseher'; // Pausentext, solange die Leitung die Regeln am TV zeigt
const PLAN_PAUSE_TEXT = 'Gleich geht’s los'; // Text während des Mix-Spielplans (keine Pause: pauseReason 'plan')
const GRACE_MS = 6000; // so lange darf ein Handy weg sein, bevor es als getrennt gilt
const ZOMBIE_MS = 12000; // kein Herzschlag mehr → getrennt
const MIX_NEXT_MS = 20000; // Party-Mix: nach so langer Ergebnisanzeige geht es automatisch weiter
const MIX_WAIT_MAX_MS = 45000; // so lange wartet der Mix höchstens auf Fehlende, dann geht es ohne sie weiter
const SKIP_GAP_MS = 600; // „Überspringen“ höchstens alle 0,6 s, auch nicht direkt nach Spielbeginn (Doppeltipp)
const PLAN_GRACE_MS = 600; // so lange nach dem Schließen des Spielplans verwirft der TV Tipp und OK (galten dem Plan)
const TUSCH_LEAD_MS = LAND - 2100; // Der Tusch (music-pieces.js) erreicht seinen Schlussakkord nach zwei Sekunden; dazu der Vorlauf
const SKIP_GUARD_MS = 700; // Ehrung abgekürzt: so lange überspringt ein weiterer Tipp nicht gleich das Endbild
const FINALE_LOCK_MS = 1500; // Siegerehrung: so lange nach dem Sieger-Moment kein „Zurück zur Lobby“
const PAGE_OPEN_MS = 120_000; // Ruhmeshalle/Galerie am TV schließen sich nach 2 Minuten ohne Bedienung
const AWAY_RECENT_MS = 10 * 60_000; // „gerade nicht verbunden“ (Rückfrage beim Spielstart)

// ---- Bildschirm auf 1920×1080 skalieren ----------------------------------------
const app = document.getElementById('app');
// Android-TV-WebViews melden je nach Gerät 960×540, 1280×720, 1920×1080 … CSS-Pixel – immer ganz einpassen.
function fit() {
  const w = document.documentElement.clientWidth || innerWidth;
  const h = document.documentElement.clientHeight || innerHeight;
  if (!w || !h) return;
  const s = Math.min(w / 1920, h / 1080);
  app.style.transform = `translate(${(w - 1920 * s) / 2}px, ${(h - 1080 * s) / 2}px) scale(${s})`;
}
addEventListener('resize', fit);
addEventListener('load', fit);
fit();

const screen = document.getElementById('screen');
const pauseEl = document.getElementById('pause');
let freshEvening = false;
let restored = null; // wiederhergestellter Abend (restore-note.js) – weg, sobald ein Spiel startet oder ein neuer Abend beginnt
const room = loadRoom();
room.canEvict = () => state.mode === 'lobby';
room.isBusy = (id) => state.mode === 'game' && !!state.shell?.hasPlayer(id);
const words = new WordStore();
const display = { eco: false, oled: false, react: true };
try {
  const saved = JSON.parse(localStorage.getItem('arena.display'));
  display.eco = !!saved?.eco;
  display.oled = !!saved?.oled;
  display.react = saved?.react !== false; // Reaktionen am TV (Standard an)
} catch { /* Standardwerte */ }
// Party-Mix: abgewählte Spiele (neue Spiele sind automatisch dabei)
let mixOff = [];
try { mixOff = cleanMixOff(GAMES, JSON.parse(localStorage.getItem(MIX_OFF_KEY) || '[]')); } catch { /* alles dabei */ }
const mixPick = () => GAMES.map((g) => g.id).filter((id) => !mixOff.includes(id));
// Zuletzt gestarteter Party-Mix (Anzahl, Ton, Länge) – so startet ihn auch die Fernbedienung
let mixLast = { count: 5, ...mixSettings(null) };
try {
  const saved = JSON.parse(localStorage.getItem(MIX_SET_KEY) || 'null');
  if (saved) mixLast = { count: [3, 5, 7].includes(saved.count) ? saved.count : 5, ...mixSettings(saved) };
} catch { /* Standard */ }

// Silvester-Modus: 'auto' (26.12.–1.1.), 'on' oder 'off' – wählbar von der Spielleitung
let seasonMode = 'auto';
try {
  const saved = localStorage.getItem('arena.season');
  if (['auto', 'on', 'off'].includes(saved)) seasonMode = saved;
} catch { /* Standardwert */ }
setSeasonMode(seasonMode); // auch die Spiele (Silvester-Inhalte) richten sich danach
const seasonNow = (now) => isSilvesterSeason(now, undefined, seasonMode);
let dimTimer;
let remoteTimer = null; // Fernbedienungs-Menü der Lobby schließt sich von selbst (siehe touchRemote)
let lastPick = null; // zuletzt in der Spielwahl angesehenes Spiel – öffnet die Spielwahl wieder dort
/** Ablage fürs Fernbedienungs-Menü der Lobby (über dem Bildschirm, unter dem Toast). */
function remoteBox() {
  let el = document.getElementById('remote-menu');
  if (!el) {
    el = document.createElement('div');
    el.id = 'remote-menu';
    el.hidden = true;
    app.insertBefore(el, document.getElementById('toast'));
  }
  return el;
}
function wakeDisplay() {
  clearTimeout(dimTimer);
  document.body.classList.remove('dim');
  if (display.oled) dimTimer = setTimeout(function dim() {
    if (['lobby','results','finale'].includes(state.mode) && !state.midnight) document.body.classList.add('dim');
    else dimTimer = setTimeout(dim, 120000); // im Spiel oder um Mitternacht: später erneut prüfen
  }, 120000);
}
function saveDisplay() {
  perf.manualEco = display.eco; // „Effekte reduzieren“ übersteuert die automatische Grafik-Stufe
  document.body.classList.toggle('eco', perf.eco);
  wakeDisplay();
  try { localStorage.setItem('arena.display', JSON.stringify(display)); } catch { /* nur Sitzung */ }
}
saveDisplay();
window.addEventListener('keydown', wakeDisplay);
const bgFireworks = new Fireworks(document.getElementById('bg-fireworks'), { intensity: 0.35 });
// Hintergrund-Feuerwerk nur in der Silvester-Saison und nicht im Sparmodus (Ganzjahr: ruhiger Tisch).
// Ergebnis, Ruhmeshalle, Galerie und Abstimmung haben viel Text direkt auf dem Tisch (Titel, Stempel, Namen) – dort
// liefe es durch die Schrift; Lobby und Siegerehrung tragen ihren Text auf Papier, das das Feuerwerk verdeckt.
function syncBgFireworks() {
  const busy = state.mode === 'results' || (state.mode === 'finale' && state.finaleStage) // davor steht die Podest-Bühne
    || (state.mode === 'lobby' && (state.fame || votes.active || (state.page != null && galleryPages() > 0)));
  if (perf.eco || !state.season || busy) bgFireworks.stop();
  else bgFireworks.start();
}
// Automatische Grafik-Stufe (web/tv/perf.js) ab Stufe 1: wie „Effekte reduzieren“
perf.onChange(() => {
  document.body.classList.toggle('eco', perf.eco);
  if (perf.eco) leaveResultsShow();
  syncBgFireworks();
});

const state = {
  mode: 'lobby', // 'lobby' | 'game' | 'results' | 'finale'
  mix: null, // laufender Party-Mix
  highlights: [], // Auszeichnungen des letzten Spiels
  awards: loadAwards(), // gesammelte Auszeichnungen des Abends
  mixTimer: null,
  mixDeadline: 0,
  mixHold: false, // Spielleitung hat das automatische Weiter angehalten
  mixWaitSince: 0, // seit wann der Mix auf Fehlende wartet
  lastPlayers: [], // Teilnehmer des letzten Spiels (für „warte auf …“)
  shell: null,
  gameDef: null,
  results: null,
  phoneUrl: '',
  midnight: false,
  rehearsal: false, // Mitternacht wird gerade nur geprobt
  season: seasonNow(Date.now()),
  wifi: loadWifi(), // { ssid, pass } fürs Gäste-WLAN-QR oder null
  ...loadEvening(), // gameOpts: zuletzt gewählte Optionen je Spiel, playedGames: wie oft heute gespielt
};

backupHooks.busy = () => state.mode === 'game'; // Sicherung im laufenden Spiel nur gedrosselt
backupHooks.portNote = () => { if (state.mode === 'lobby') render(); }; // Hinweis „anderer Port“ kam von der App

const music = new MusicDirector(); // Hintergrundmusik je TV-Zustand (siehe syncMusic)
// Ton-aus-Zeichen neben der Uhr, solange der Ton am TV aus ist
const showMute = () => {
  document.getElementById('mute-mark').hidden = !sound.muted;
  syncStageClock();
};
/** Uhr, Ton-aus-Zeichen und Saison-Countdown in jede Spiel-Kopfleiste (web/tv/stage.js) spiegeln. */
function syncStageClock() {
  const hm = document.getElementById('clock-time').textContent;
  const left = document.getElementById('clock-left').dataset.short ?? '';
  for (const el of document.querySelectorAll('.stage-mute')) if (el.hidden !== !sound.muted) el.hidden = !sound.muted;
  for (const el of document.querySelectorAll('.stage-clock')) if (el.textContent !== hm) el.textContent = hm;
  let changed = false;
  for (const el of document.querySelectorAll('.stage-left')) {
    if (el.hidden !== !left) { el.hidden = !left; changed = true; }
    if (el.lastChild.textContent !== left) { el.lastChild.textContent = left; changed = true; }
  }
  // Countdown kam dazu oder wurde breiter: Titelbereich neu einpassen (Countdown/Uhr weichen zuerst)
  if (changed) for (const head of document.querySelectorAll('.stage-head')) fitHead(head);
}
audio.onLevels(showMute);
showMute();
// Reaktionen (😂 👏 …) vom Handy – laufen neben der Spiel-Shell, auch während Pause/Regelkarte
// In der Lobby steigt nichts über den QR-Zettel (der soll scannbar bleiben)
const reactions = new ReactionHub(app, { sound, eco: () => perf.eco, avoid: () => (state.mode === 'lobby' ? screen.querySelectorAll('.join-card') : []) });
const fame = new FameHall(); // Ruhmeshalle über alle Abende
// Abstimmung über das nächste Spiel (web/tv/vote.js) – liegt über der Lobby
const votes = new VoteHost({
  room, games: GAMES, state, sound, toast, syncAll, syncPlayer, toLobby, closeRemote, redraw: render,
  mixOff: () => mixOff, mixTone: () => mixLast.tone, // Abstimmung beachtet die Mix-Auswahl und den Ton (PROTOCOL.md)
  start: (id, options) => { rememberOptions(gameById(id), options); return startGame(id, options); }, // wie `startGame` der Leitung
});

/** Verlauf des Abends: Optionen je Spiel (überleben einen Leitungswechsel) und gespielte Spiele (Marke „heute gespielt“). */
function loadEvening() {
  try {
    const saved = JSON.parse(localStorage.getItem(EVENING_KEY) || 'null');
    // nur „heute Abend“: nach langer Pause (neuer Abend) wieder leer
    if (saved && Date.now() - (saved.at ?? 0) < STALE_ROOM_MS) {
      const gameOpts = {};
      for (const g of GAMES) if (saved.opts?.[g.id]) gameOpts[g.id] = cleanOptions(g, saved.opts[g.id]);
      const playedGames = {};
      for (const g of GAMES) if (Number.isInteger(saved.played?.[g.id]) && saved.played[g.id] > 0) playedGames[g.id] = saved.played[g.id];
      return { gameOpts, playedGames };
    }
  } catch { /* leer */ }
  return { gameOpts: {}, playedGames: {} };
}

function saveEvening() {
  try { localStorage.setItem(EVENING_KEY, JSON.stringify({ at: Date.now(), opts: state.gameOpts, played: state.playedGames })); } catch { /* nur Sitzung */ }
}

/** Optionen, die die Spielleitung für ein Spiel gewählt hat, für den Abend merken. */
function rememberOptions(def, options) {
  const clean = cleanOptions(def, options);
  if (!Object.keys(clean).length) return;
  state.gameOpts[def.id] = clean;
  saveEvening();
}

function loadWifi() {
  try {
    const w = JSON.parse(localStorage.getItem(WIFI_KEY) || 'null');
    return w?.ssid ? { ssid: String(w.ssid).slice(0, 32), pass: String(w.pass ?? '').slice(0, 63) } : null;
  } catch {
    return null;
  }
}

// ---- Speichern ------------------------------------------------------------------
function loadAwards() {
  try {
    const list = JSON.parse(localStorage.getItem(AWARDS_KEY) || '[]');
    // nur Auszeichnungen, deren Platz noch dieselbe Person hat (Raum könnte neu angelegt sein)
    return Array.isArray(list) ? collect([], list.filter((a) => a?.name && room.get(a.id)?.name === a.name)) : [];
  } catch {
    return [];
  }
}

function saveAwards() {
  try { localStorage.setItem(AWARDS_KEY, JSON.stringify(state.awards)); } catch { /* egal */ }
}

function loadRoom() {
  try {
    const data = JSON.parse(localStorage.getItem(ROOM_KEY) || 'null');
    const loaded = Room.fromJSON(data);
    // Gespeicherter Stand war zu alt (z. B. Testlauf vom Vortag) → neuer Abend
    if (data?.players?.length && !loaded.players.length) freshEvening = true;
    restored = restoreInfo(data, loaded); // Plakat „Abend fortgesetzt“, bis das erste Spiel startet
    return loaded;
  } catch {
    return new Room();
  }
}

// Raum nur schreiben, wenn sich mehr als der Zeitstempel geändert hat (oder der Zeitstempel 10 min alt ist): Sonst zählt
// jedes syncAll als Schreiben und die Sicherung müsste jedes Mal den ganzen Speicher vergleichen (web/tv/backup.js).
const ROOM_STAMP_MS = 10 * 60_000;
let roomSaved = { same: null, at: -Infinity };
function persist() {
  try {
    const data = room.toJSON();
    const same = JSON.stringify({ ...data, savedAt: 0 });
    const t = Date.now();
    if (same !== roomSaved.same || t - roomSaved.at >= ROOM_STAMP_MS) {
      localStorage.setItem(ROOM_KEY, JSON.stringify(data));
      roomSaved = { same, at: t };
    }
  } catch { /* voll/gesperrt */ }
  // App-Sicherung: außerhalb eines Spiels sofort (Spielende, Ergebnis, Lobby), im Spiel gedrosselt (web/tv/backup.js)
  if (state.mode !== 'game') backup?.flush(true);
}

// ---- Netzwerk -----------------------------------------------------------------
const net = new HostConnection(onNetEvent, (online) => {
  document.getElementById('offline').hidden = online;
  if (online) net.broadcast({ type: 'rejoin' });
});

const lastSeen = new Map(); // device → Zeitpunkt
const clockOffsets = new Map(); // device → letzte Werte (Handyzeit − TV-Zeit), siehe deviceOffset
const leaveTimers = new Map(); // seat → Timer

function onNetEvent(ev) {
  if (ev.type === 'open') {
    lastSeen.set(ev.id, Date.now());
    return; // Handy meldet sich mit 'join'
  }
  if (ev.type === 'close') {
    lastSeen.delete(ev.id);
    clockOffsets.delete(ev.id);
    const seat = room.byDevice(ev.id);
    if (seat) scheduleLeave(seat.id, GRACE_MS);
    return;
  }
  if (ev.type === 'msg') {
    lastSeen.set(ev.from, Date.now());
    try {
      onMessage(ev.from, ev.data || {});
    } catch (err) {
      logError(err, `msg ${ev.data?.type}`);
    }
  }
}

function scheduleLeave(seatId, ms) {
  clearTimeout(leaveTimers.get(seatId));
  leaveTimers.set(seatId, setTimeout(() => markOffline(seatId), ms));
}

function markOffline(seatId) {
  leaveTimers.delete(seatId);
  const p = room.get(seatId);
  if (!p || !p.connected) return;
  const wasActive = room.isActive(seatId); // wer aussetzt, ist für das Spiel schon weg
  room.setConnected(seatId, false);
  settleLeaderAsk(true); // Gefragte Leitung ist weg → Bitte gilt sofort; Bittende weg → Bitte verfällt
  if (state.mode === 'game' && state.shell?.hasPlayer(seatId) && wasActive) {
    state.shell.playerLeft(seatId);
    if (!state.midnight) toast(`${icon('phone')} Bei ${esc(p.name)} ist die Verbindung weg – Handy entsperren, dann geht’s weiter`);
  }
  render();
  syncAll();
}

// „Zombie“-Verbindungen: Socket offen, aber das Handy schweigt (Display aus, Tab im Hintergrund)
setInterval(() => {
  const now = Date.now();
  for (const p of room.connected()) {
    const seen = lastSeen.get(p.device) ?? 0;
    if (now - seen > ZOMBIE_MS && !leaveTimers.has(p.id)) markOffline(p.id);
  }
  // Kein Zeit-Aufräumen der Lobby mehr (Plätze samt Avatar und Spielleitung bleiben; bei vollem Raum
  // weicht ein länger getrennter Platz ohne Punkte für Neue, siehe Room.join).
  // TV lief im Standby durch (kein Neuladen): niemand da und lange nichts passiert → neuer Abend
  if (state.mode === 'lobby' && !state.midnight && room.isStale(now)) newEvening();
  // Ruhmeshalle/Galerie nicht ewig über dem QR-Code stehen lassen
  if (state.mode === 'lobby' && (state.fame || state.page != null) && (!room.connected().length || now - (state.pageAt ?? 0) > PAGE_OPEN_MS)) closePages();
}, 2000);

// Regelkarte: Restzeit als Zahl (läuft mit der Spieluhr, steht also in der Pause)
setInterval(() => {
  const el = state.shell?.inIntro ? screen.querySelector('.rules-left') : null;
  if (!el) return;
  const s = String(Math.ceil(state.shell.introLeft / 1000));
  if (el.textContent !== s) el.textContent = s;
}, 250);

/** Ruhmeshalle bzw. Galerie am TV schließen (zurück zur Lobby mit QR-Code). */
function closePages() {
  state.fame = false;
  state.page = null;
  render();
  syncAll();
}

/** Neuer Abend: Plätze, Punkte, Galerie, Auszeichnungen und „Regeln schon gesehen“ zurücksetzen, Ton wieder an. */
function newEvening() {
  restored = null;
  room.clear();
  clearKeepsakes();
  state.page = null;
  state.fame = false;
  state.selection = null;
  state.awards = [];
  state.booked = 0;
  state.gameOpts = {};
  state.playedGames = {};
  saveAwards();
  sound.setMuted(false);
  try { localStorage.removeItem(RULES_KEY); localStorage.removeItem(MIX_KEY); localStorage.removeItem(EVENING_KEY); } catch { /* egal */ }
  persist();
  render();
  toast(`${icon('star')} Neuer Abend – die Plätze vom letzten Mal sind frei.`);
}

function onMessage(device, msg) {
  if (msg.type === 'hb') {
    if (Number.isFinite(msg.t)) {
      // Je Gerät die letzten Herzschläge merken: Verzögerung macht den Abstand nur kleiner → Maximum zählt
      clockOffsets.set(device, addOffsetSample(clockOffsets.get(device), msg.t - Date.now()));
    }
    net.send(device, { type: 'hb' });
    if (state.revealAt && !secretLeft()) reveal(); // gedrosselter Tab: der Timer schläft, Nachrichten kommen an
    // Als getrennt markiert (Handy schwieg > 12 s), aber der Socket lebt noch und es meldet sich wieder:
    // neu anmelden lassen – sonst bleibt der Platz „weg“, während das Handy weiterspielt.
    const seat = room.byDevice(device);
    if (seat && !seat.connected) net.send(device, { type: 'rejoin' });
    return;
  }
  wakeDisplay();
  if (msg.type === 'join') return onJoin(device, msg.name, !!msg.asNew);
  if (msg.type === 'claim') return onClaim(device, msg.seat, !!msg.force);
  if (msg.type === 'clientError') return logClientError(room.byDevice(device)?.name ?? 'ohne Platz', msg, device); // Grenze je Gerät

  const player = room.byDevice(device);
  // Bekanntes Gerät, nur als getrennt markiert (schwieg > 12 s): neu anmelden lassen statt Beitrittsseite zu zeigen
  if (player && !player.connected) return net.send(device, { type: 'rejoin' });
  if (!player) return sendJoinView(device);
  const seat = player.id;
  const isLeader = room.leader?.id === seat;

  switch (msg.type) {
    case 'rocket': {
      if (state.midnight !== 'celebrate') return;
      const now = performance.now();
      if (now - (lastRocket.get(seat) ?? -Infinity) < 1200) return;
      lastRocket.set(seat,now);
      midnightFw.launch(240 + room.players.indexOf(player)*480, player.color, 'chrysanthemum');
      return;
    }
    case 'react':
      return onReact(player, msg.r);
    case 'addWords': {
      const added = words.add(msg.words, player.name);
      if (added) toast(`${esc(player.name)} hat ${added} eigene${added === 1 ? 'n' : ''} Begriff${added === 1 ? '' : 'e'} hinzugefügt`);
      return syncWords(seat);
    }
    case 'removeWord':
      words.remove(msg.word, player.name);
      return syncWords(seat);
    case 'avatar':
      player.avatar = sanitizeAvatar(msg);
      persist();
      if (state.mode !== 'lobby' || state.midnight || !refreshFigures(screen, room.players)) render(); // Lobby: nur die Figur tauschen
      return syncAll(); // alle Handys zeigen das neue Gesicht
    case 'rename': {
      // nur in der Lobby: laufende Spiele haben die Namen schon übernommen
      if (state.mode !== 'lobby') return syncPlayer(seat);
      const old = room.rename(seat, msg.name);
      if (old) {
        words.renameAuthor(old, player.name);
        for (const a of state.awards) if (a.id === seat) a.name = player.name;
        saveAwards();
      }
      persist();
      render();
      return syncAll();
    }
    case 'game':
      // nur aktive Plätze: wer aussetzt, ist für das Spiel abgemeldet (auch Nachgeschicktes aus dem 8-s-Puffer)
      if (state.mode === 'game' && !state.midnight && room.isActive(seat)) state.shell?.message(seat, msg);
      return;
    case 'askLeader':
      return onAskLeader(player);
    case 'away': // „Ich setze aus“ / „Bin wieder da“ (Leitung auch für andere – prüft onAway)
      return onAway(player, msg);
    case 'leave':
      return onLeave(device, player);
    case 'keepsakes': case 'keepsakePic': // Andenken aufs Handy (alle mit Platz; nicht im Spiel, nicht um Mitternacht)
      return answerKeepsakes(device, msg, (data) => net.send(device, data), state.mode !== 'game' && !state.midnight);
    case 'vote': // Abstimmung: starten/abbrechen (Leitung), wählen (alle aktiven) – prüft web/tv/vote.js
      return votes.onMessage(player, msg);
    case 'rules':
      // „?“ am Handy: Regeln des laufenden Spiels als Blatt (auch für Zuschauer und später Dazugekommene)
      if (state.mode === 'game' && hasRules(state.gameDef)) send(seat, { type: 'event', event: 'rules', gameId: state.gameDef.id, game: state.gameDef.title, rules: rulesOf(state.gameDef) });
      return;
  }

  if (!isLeader) return;
  switch (msg.type) {
    case 'fame':
      // Ruhmeshalle öffnen/schließen (wie die Galerie, nur in der Lobby)
      if (state.mode === 'lobby') {
        state.fame = msg.open === true;
        state.pageAt = Date.now();
        if (state.fame) state.page = null;
        render();
        syncAll();
      }
      return;
    case 'fameReset':
      if (state.mode === 'lobby') {
        fame.reset();
        toast(`${icon('trophy')} Die Ruhmeshalle ist wieder leer`);
        render();
        syncAll();
      }
      return;
    case 'gallery':
      if (state.mode === 'lobby') {
        state.fame = false;
        state.pageAt = Date.now();
        state.page = Number.isInteger(msg.page) && msg.page >= 0 && msg.page < galleryPages() ? msg.page : null;
        render();
        syncAll();
      }
      return;
    case 'previewGame':
      if (state.mode === 'lobby') {
        closeRemote(); // die Spielleitung blättert selbst – Spielwahl der Fernbedienung endet
        state.page = null;
        state.fame = false;
        state.selection = gameById(msg.game)?.id;
        // Gewählte Optionen kommen mit: das Plakat zeigt sie, der TV merkt sie sich für den Abend
        if (state.selection && msg.options) rememberOptions(gameById(msg.game), msg.options);
        render();
        syncAll(); // Spielleitung auf denselben Stand bringen, Mitspieler sehen, was gerade ausgewählt wird
      }
      return;
    case 'display':
      if (state.mode === 'lobby' && ['oled','eco','react'].includes(msg.option) && typeof msg.on === 'boolean') {
        display[msg.option] = msg.on;
        saveDisplay();
        syncBgFireworks();
        syncAll();
      }
      return;
    case 'rehearse':
      // Einstellungen → „Mitternacht proben“: nur in der Lobby, in jedem Silvester-Modus; stop beendet sie
      if (msg.stop) clock.stopRehearsal();
      else if (state.mode === 'lobby' && !state.midnight) {
        closeRemote();
        clock.rehearse();
      }
      return;
    case 'season':
      if (state.mode === 'lobby' && ['auto', 'on', 'off'].includes(msg.mode)) {
        seasonMode = msg.mode;
        setSeasonMode(seasonMode);
        try { localStorage.setItem('arena.season', seasonMode); } catch { /* nur Sitzung */ }
        refreshSeason();
        syncAll();
      }
      return;
    case 'audio':
      // Lautstärke-Stufen: Musik aus/leise/normal, Effekte aus/normal (im TV gespeichert)
      if (audio.setLevel(msg.kind, msg.value)) syncAll();
      return;
    case 'startGame':
      if (state.mode === 'lobby' && gameById(msg.game)) {
        rememberOptions(gameById(msg.game), msg.options);
        startGame(msg.game, msg.options || {});
      }
      return;
    case 'mixPick':
      // Party-Mix: ein Spiel ab- bzw. wieder anwählen (mindestens zwei bleiben)
      if (state.mode === 'lobby' && gameById(msg.game) && typeof msg.on === 'boolean') {
        const next = msg.on ? mixOff.filter((id) => id !== msg.game) : [...mixOff, msg.game];
        const clean = cleanMixOff(GAMES, next);
        if (clean.length !== next.length) return syncPlayer(seat); // abgelehnt → Handy zurücksetzen
        mixOff = clean;
        try { localStorage.setItem(MIX_OFF_KEY, JSON.stringify(mixOff)); } catch { /* nur Sitzung */ }
        syncAll();
      }
      return;
    case 'startMix':
      if (state.mode === 'lobby') startMix(msg.count, { tone: msg.tone, length: msg.length });
      return;
    case 'finale':
      // „Abend beenden → Siegerehrung“ (Lobby oder Ergebnis, nur mit Abendpunkten); im Party-Mix-Zwischenstand
      // beendet es den Mix vorzeitig
      if ((state.mode === 'lobby' || state.mode === 'results') && room.players.some((x) => x.total > 0)) showFinale();
      else if (state.mode === 'results' && state.mix) showFinale();
      return;
    case 'newEvening':
      // Einstellungen → „Neuer Abend“: alle Plätze frei, Punkte weg. Wer es ausgelöst hat, sitzt sofort wieder
      // (und leitet); alle anderen Handys melden sich neu an.
      if (state.mode === 'lobby') {
        newEvening();
        const res = room.join(device, player.name);
        if (res.ok) afterSeatTaken(res);
        net.broadcast({ type: 'rejoin' });
      }
      return;
    case 'abortGame':
      return abortGame(msg.then);
    case 'pause': {
      // `on` = gewünschter Zustand: ein Doppeltipp oder nachgeschicktes „Weiter“ ändert dann nichts mehr
      // (ohne `on` wie früher umschalten). Das Handy bekommt seine Ansicht neu, damit der Knopf wieder geht.
      const want = typeof msg.on === 'boolean' ? msg.on : null;
      if (state.mode === 'results' && state.mix) {
        if (want === state.mixHold) return syncPlayer(seat);
        state.mixHold = !state.mixHold;
        if (state.mixHold) clearMixTimer();
        else armMixTimer(MIX_NEXT_MS);
        render();
        return syncAll();
      }
      if (state.mode !== 'game') return;
      // „Regeln am TV zeigen“ zählt wie eine Pause der Spielleitung: „Weiter“ blendet die Karte aus
      const held = leaderHeld();
      if (want === held) return syncPlayer(seat);
      if (held) resumeLeader();
      else if (!state.shell.pauseReasons.size) state.shell.pause('leader');
      return syncAll();
    }
    case 'showRules':
      // Leitungs-Menü „Regeln am TV zeigen“: Spiel anhalten, Regelkarte einblenden; „Weiter“ setzt fort
      if (state.mode !== 'game' || !state.shell || state.shell.inIntro || state.midnight || !hasRules(state.gameDef)) return syncPlayer(seat);
      if (!state.shell.pauseReasons.has('rules')) showRulesCard();
      return syncAll();
    case 'skip':
      skipStep(msg.what === 'plan' ? 'plan' : null);
      return;
    case 'continue':
      // An den Bildschirm gebunden, von dem aus getippt wurde: ein Doppeltipp oder nachgeschicktes „Weiter“
      // (Funkloch) überspringt sonst die Siegerehrung, die gerade erst erschienen ist.
      if (msg.from != null && msg.from !== state.mode) return syncPlayer(seat);
      if (state.mode === 'results') {
        // Mitten in der Ehrung führt „Weiter“ erst zum Endbild, das nächste geht weiter
        if (leaveResultsShow()) return syncPlayer(seat);
        if (Date.now() - (state.skippedAt ?? 0) < SKIP_GUARD_MS) return syncPlayer(seat); // Doppeltipp: Das zweite „Weiter“ galt noch der Show
        continueFromResults();
      } else if (state.mode === 'finale') {
        if (finaleLocked()) return syncPlayer(seat);
        // Siegerehrung: „Weiterspielen“ (Wertung bleibt) oder „Neue Wertung starten“ (reset: true)
        if (msg.reset === true) {
          resetScores();
          toast(`${icon('star')} Neue Wertung – alle starten wieder bei 0`);
        }
        toLobby();
      }
      return;
    case 'dropWord': {
      // Spielleitung löscht einen eigenen Begriff (egal von wem) bzw. alle – nur in der Lobby (wie PROTOCOL.md)
      if (state.mode !== 'lobby') return syncPlayer(seat);
      const n = words.removeAny(msg.word);
      if (n) toast(`${icon('trash')} Ein eigener Begriff wurde gelöscht`);
      return syncAll();
    }
    case 'clearWords': {
      if (state.mode !== 'lobby') return syncPlayer(seat);
      const n = words.clear();
      if (n) toast(`${icon('trash')} Alle ${n} eigenen Begriffe gelöscht`);
      return syncAll();
    }
    case 'resetTotals':
      if (state.mode === 'lobby') {
        resetScores();
        persist();
        render();
        syncAll();
      }
      return;
    case 'setLeader': {
      // Abgeben kann, wer gerade leitet (die feste Leitung oder – wenn deren Handy weg ist – die Vertretung,
      // die sich dann auch selbst festsetzen darf: „Leitung behalten“). Auch mitten im Spiel: Die Spiele kennen
      // die Spielleitung nicht; Pause, Überspringen und Menü prüft der TV bei jeder Nachricht neu, und das
      // Handy der neuen Leitung bekommt mit dem nächsten Sync Menü und „Weiter“-Knopf.
      const fixed = room.get(room.leaderId);
      const allowed = room.leaderId === seat || !fixed || !room.isActive(fixed.id);
      if (!allowed || state.midnight) return;
      if ((msg.seat !== seat || room.leaderId !== seat) && room.isActive(msg.seat) && room.setLeader(msg.seat)) {
        clearTimeout(askTimer);
        toast(msg.seat === seat
          ? `${icon('megaphone')} ${esc(player.name)} behält die Spielleitung`
          : `${icon('megaphone')} ${esc(room.get(msg.seat).name)} hat jetzt die Spielleitung`);
        render();
        syncAll();
      }
      return;
    }
    case 'answerAsk': {
      // Rückfrage „Ben möchte die Leitung übernehmen“: behalten (give: false) oder abgeben (give: true)
      if (room.pendingAsk()?.to !== seat) return syncPlayer(seat);
      clearTimeout(askTimer);
      afterAsk(room.answerAsk(msg.give === true));
      return;
    }
    case 'kick':
      if ((state.mode === 'lobby' || state.mode === 'results') && room.get(msg.seat) && !room.get(msg.seat).connected) {
        room.remove(msg.seat);
        state.awards = state.awards.filter((a) => a.id !== msg.seat);
        saveAwards();
        persist();
        render();
        syncAll();
      }
      return;
    case 'mute':
      // `on` = gewünschter Zustand (Doppeltipp/Nachschicken ändert nichts); ohne `on` umschalten
      sound.setMuted(typeof msg.on === 'boolean' ? msg.on : !sound.muted);
      return syncAll();
    case 'setWifi': {
      if (state.mode !== 'lobby') return syncPlayer(seat);
      const ssid = String(msg.ssid ?? '').trim().slice(0, 32);
      state.wifi = ssid ? { ssid, pass: String(msg.pass ?? '').slice(0, 63) } : null;
      try {
        if (state.wifi) localStorage.setItem(WIFI_KEY, JSON.stringify(state.wifi));
        else localStorage.removeItem(WIFI_KEY);
      } catch { /* egal */ }
      toast(state.wifi ? `${icon('qr')} WLAN-Code für „${esc(ssid)}“ wird angezeigt` : `${icon('qr')} WLAN-Code ausgeblendet`);
      render();
      return syncAll();
    }
  }
}

/**
 * Laufendes Spiel ohne Wertung beenden (Spielleitung oder Fernbedienung). Im Party-Mix: then = 'next' überspringt
 * nur dieses Spiel, then = 'finale' beendet den Mix (Siegerehrung, ohne Abendpunkte Lobby); sonst endet alles in der Lobby.
 */
function abortGame(then) {
  if (state.mode !== 'game') return;
  // Spiel ist schon aus und hat etwas angesagt, das erst beim Ende gespeichert wird (Korkenknall: „Neuer Rekord!“)
  if (state.shell?.game?.finishNow?.()) return;
  if (state.mix && then === 'next') {
    // Niemand aktiv: nicht den Rest des Mix verwerfen (wie continueFromResults) – das Spiel wartet weiter
    if (!room.active().length) return toast(noActiveText());
    killShell();
    toast(`${icon('skip')} Spiel übersprungen – weiter mit dem nächsten!`);
    return advanceMix();
  }
  if (state.mix && then === 'finale') {
    killShell();
    return room.players.some((x) => x.total > 0) ? showFinale() : endGame(null, 'Spiel abgebrochen');
  }
  endGame(null, 'Spiel abgebrochen');
}

/** Gerade erst den Spielplan geschlossen? Dann galt ein Tipp oder OK noch dem Plan (nicht Regelkarte/erstem Schritt). */
const planJustEnded = (t = Date.now()) => t - (state.planEndedAt ?? 0) < PLAN_GRACE_MS;

/**
 * Zug, Runde bzw. Regelkarte überspringen. what = 'plan': „Spielplan überspringen“ – wirkt nur, solange der Plan steht.
 * @returns {boolean} ob es gewirkt hat
 */
function skipStep(what = null) {
  if (state.mode !== 'game' || !state.shell) return false;
  if (what === 'plan' && !state.shell.pauseReasons.has('plan')) return false; // Plan schon zu: nichts anderes treffen
  if (!state.shell.pauseReasons.has('plan') && planJustEnded()) return false;
  // Doppeltipp (Regelkarte „Los geht’s!“ oder zweimal schnell „Zug überspringen“): nur ein Schritt –
  // sonst verliert beim Minigolf auch der Nächste seinen Zug, bei Malen & Raten fällt die Auflösung weg.
  const t = Date.now();
  if (t - (state.lastSkipAt ?? 0) < SKIP_GAP_MS) return false;
  // Spielplan des Mix: „Überspringen/Weiter“ der Spielleitung schließt den Plan (wie OK am TV); die Regelkarte
  // kommt danach normal. Die Spieluhr steht währenddessen – shell.skip() würde den Druck sonst verschlucken.
  if (state.shell.pauseReasons.has('plan')) {
    state.lastSkipAt = t;
    endMixPlan();
    return true;
  }
  if (!state.shell.inIntro && t - (state.begunAt ?? 0) < SKIP_GAP_MS) return false;
  state.lastSkipAt = t;
  state.shell.skip();
  return true;
}

/** Abendwertung neu: Punkte auf 0, Andenken (Bilder, Sprüche) und Auszeichnungen leer, Regelkarten kommen wieder. */
function resetScores() {
  clearKeepsakes();
  state.page = null;
  room.resetTotals();
  state.awards = [];
  state.booked = 0;
  state.playedGames = {}; // Marke „heute gespielt“ zählt neu (die gewählten Optionen bleiben)
  saveEvening();
  saveAwards();
  try { localStorage.removeItem(RULES_KEY); } catch { /* egal */ } // Regelkarten gibt es dann wieder
}

/** Eigene Begriffe geändert: Autor und Spielleitung (sieht alle Begriffe) auf den neuen Stand bringen. */
function syncWords(seat) {
  syncPlayer(seat);
  const lead = room.leader;
  if (lead && lead.id !== seat && lead.connected) syncPlayer(lead.id);
}

function onJoin(device, name, asNew) {
  const res = room.join(device, name, { asNew });
  if (!res.ok) return sendJoinView(device, res);
  afterSeatTaken(res);
}

function onClaim(device, seatId, force) {
  const res = room.claim(device, seatId, { force });
  if (!res.ok) return sendJoinView(device, res);
  afterSeatTaken(res);
}

// ---- Aussetzen und Gehen -----------------------------------------------------------------------------
// Wer aussetzt, bleibt verbunden, spielt aber nicht mit: Für Spielstart, Spielerzahl und das laufende Spiel ist der
// Platz wie getrennt (room.isActive). Das Handy zeigt eine ruhige Karte mit „Bin wieder da“ (Ansicht 'away').

/**
 * { type:'away', on, seat? } – ohne seat (oder eigener Platz): „Ich setze aus“ / „Bin wieder da“, jederzeit.
 * Mit fremdem seat: Die Spielleitung stellt einen verbundenen Platz auf „setzt aus“ – nur in Lobby und Ergebnis
 * und nur in diese Richtung (zurück kommt jede Person selbst, entfernt wird so niemand).
 */
function onAway(player, msg) {
  const target = msg.seat == null || msg.seat === player.id ? player : room.get(msg.seat);
  const on = msg.on === true;
  if (!target) return syncPlayer(player.id);
  if (target !== player) {
    const may = room.leader?.id === player.id && on && target.connected && ['lobby', 'results'].includes(state.mode) && !state.midnight;
    if (!may) return syncPlayer(player.id);
  }
  if (!!target.away === on) return syncPlayer(player.id); // Doppeltipp / nachgeschickt
  const changed = room.setAway(target.id, on); // „aktiv“ hat sich geändert (bei getrenntem Handy nicht)
  if (changed && state.mode === 'game' && state.shell?.hasPlayer(target.id)) {
    if (on) state.shell.playerLeft(target.id);
    else state.shell.playerReturned(target.id);
  }
  if (state.mode === 'game') markSitout(screen, (id) => !!room.get(id)?.away);
  settleLeaderAsk(true); // Leitung setzt aus → offene Bitte gilt sofort; Bittende setzt aus → verfällt
  if (!state.midnight) {
    toast(on
      ? `${icon('pause2')} ${esc(target.name)} setzt aus${target === player ? '' : ' – sagt die Spielleitung'}`
      : `${icon('play2')} ${esc(target.name)} ist wieder dabei`);
  }
  persist();
  render();
  syncAll();
}

/** { type:'leave' } – Gast verlässt den Abend („Abend verlassen“, Rückfrage am Handy). Platz und Punkte: siehe Room.leave. */
function onLeave(device, player) {
  const wasActive = room.isActive(player.id);
  const res = room.leave(player.id);
  if (!res) return sendJoinView(device);
  clearTimeout(leaveTimers.get(player.id));
  leaveTimers.delete(player.id);
  if (!res.kept) {
    state.awards = state.awards.filter((a) => a.id !== player.id);
    saveAwards();
  }
  if (wasActive && state.mode === 'game' && state.shell?.hasPlayer(player.id)) state.shell.playerLeft(player.id);
  const heir = res.heir ? room.get(res.heir) : null;
  if (heir) {
    // Die gefragte Leitung ist gegangen → wer gefragt hat, leitet jetzt (Room.leave hat übergeben)
    clearTimeout(askTimer);
    send(heir.id, { type: 'event', event: 'toast', text: `${player.name} ist gegangen – du hast jetzt die Spielleitung.` });
  }
  settleLeaderAsk(true);
  if (!state.midnight) {
    toast(heir
      ? `${icon('megaphone')} ${esc(player.name)} hat den Abend verlassen – ${esc(heir.name)} hat jetzt die Spielleitung`
      : `${icon('arrow')} ${esc(player.name)} hat den Abend verlassen${res.kept ? ' – die Punkte bleiben stehen' : ''}`);
  }
  sendJoinView(device);
  persist();
  render();
  syncAll();
}

/** Ruhige Karte fürs Handy, solange der Platz aussetzt: was gerade läuft, „Bin wieder da“. */
function awayView() {
  const game = state.mode === 'game' ? state.gameDef?.title ?? null : null;
  const where = state.mode === 'game' ? 'game' : state.mode; // lobby | results | finale | game
  return { type: 'view', view: 'away', where, game, leaderName: room.leader?.name ?? '', keepsakes: keepsakeCounts() };
}

/** Für die Zeile „Spielleitung übernehmen?“ am Handy: was beim Tippen passiert (Room.askKind) und wer die feste Leitung ist. */
function askInfo() {
  return { askKind: room.askKind(), fixedName: room.get(room.leaderId)?.name ?? '' };
}

// ---- Spielleitung übernehmen (Gast fragt, Leitung hat LEADER_ASK_MS zum Widersprechen) ----------------
let askTimer = null;
/** In diesen Bildschirmen dürfen Gäste um die Leitung bitten (nicht mitten im Spiel, nicht um Mitternacht). */
const askAllowed = () => ['lobby', 'results', 'finale'].includes(state.mode) && !state.midnight;

function onAskLeader(player) {
  const tell = (text) => send(player.id, { type: 'event', event: 'toast', text });
  if (!askAllowed()) return tell('Geht gerade nicht – erst nach dem Spiel.');
  const before = room.pendingAsk();
  const prev = room.leader; // leitet gerade (evtl. selbst nur vertretungsweise)
  const res = room.askLeader(player.id);
  if (res === 'standIn') {
    // Leitung setzt aus: sofort, aber als Vertretung – bei „Bin wieder da“ hat sie das Menü wieder
    clearTimeout(askTimer);
    const fixed = room.get(room.leaderId);
    tell(`Du vertrittst die Spielleitung, solange ${fixed?.name ?? 'sie'} aussetzt. Für immer? Im Menü „Leitung behalten“.`);
    // Wer bisher vertreten hat, erfährt es (sonst ist das Menü einfach weg)
    if (prev && prev.id !== player.id && prev.id !== room.leaderId) send(prev.id, { type: 'event', event: 'toast', text: `${player.name} vertritt jetzt die Spielleitung.` });
    toast(`${icon('megaphone')} ${esc(player.name)} vertritt die Spielleitung, solange ${esc(fixed?.name ?? 'sie')} aussetzt`);
    persist();
    render();
    return syncAll();
  }
  if (res === 'now') {
    clearTimeout(askTimer);
    toast(`${icon('megaphone')} ${esc(player.name)} hat jetzt die Spielleitung`);
    render();
    return syncAll();
  }
  if (res !== 'ask') {
    const other = room.pendingAsk();
    return tell(other ? `${room.get(other.from)?.name ?? 'Jemand'} fragt gerade schon.` : 'Geht gerade nicht.');
  }
  if (before) return; // nochmal getippt – die Uhr läuft schon
  const leader = room.get(room.pendingAsk().to);
  tell(`${leader.name} wird gefragt – ohne Antwort bist du in ${Math.round(LEADER_ASK_MS / 1000)} s dran.`);
  send(leader.id, { type: 'event', event: 'leaderAsk' }); // trägt die Rückfrage (ask) zum Handy der Leitung
  clearTimeout(askTimer);
  askTimer = setTimeout(() => settleLeaderAsk(), room.askLeft() + 50);
}

/** Offene Bitte prüfen: abgelaufen oder Leitung weg → übergeben. quiet: nur aus markOffline (rendert selbst). */
function settleLeaderAsk(quiet = false) {
  const open = room.leaderAsk;
  if (!open) return;
  const res = room.settleAsk();
  if (res) {
    clearTimeout(askTimer);
    return afterAsk(res, quiet);
  }
  if (room.pendingAsk() && !quiet) {
    clearTimeout(askTimer); // Timer kam einen Hauch zu früh
    askTimer = setTimeout(() => settleLeaderAsk(), room.askLeft() + 50);
  } else if (!room.pendingAsk()) {
    // verfallen (Bittende weg): Rückfrage am Handy der Leitung schließen
    clearTimeout(askTimer);
    const to = room.get(open.to);
    if (to?.connected && !quiet) send(to.id, { type: 'event', event: 'leaderAsk' }); // quiet: markOffline synct ohnehin alle
  }
}

/** Nach einer Entscheidung über die Bitte: Toast am TV, Bescheid an beide Handys. */
function afterAsk(res, quiet = false) {
  if (!res) return;
  const from = room.get(res.from);
  const to = room.get(res.to);
  if (res.standIn) {
    // Leitung hat inzwischen ausgesetzt: Bittender vertritt nur (wie bei einer Bitte nach dem Aussetzen)
    toast(`${icon('megaphone')} ${esc(from?.name ?? '')} vertritt die Spielleitung, solange ${esc(to?.name ?? 'sie')} aussetzt`);
    if (from?.connected) send(from.id, { type: 'event', event: 'toast', text: `Du vertrittst die Spielleitung, solange ${to?.name ?? 'sie'} aussetzt. Für immer? Im Menü „Leitung behalten“.` });
  } else if (res.given) toast(`${icon('megaphone')} ${esc(from?.name ?? '')} hat jetzt die Spielleitung`);
  else if (from?.connected) send(from.id, { type: 'event', event: 'toast', text: `${to?.name ?? 'Die Spielleitung'} behält die Spielleitung.` });
  if (!res.given && to?.connected) send(to.id, { type: 'event', event: 'leaderAsk' }); // Rückfrage schließen
  if (quiet || !res.given) return;
  persist();
  render();
  syncAll();
}

/** Spielstart: Eine offene Bitte verfällt (die Rückfrage soll nicht über dem Spiel liegen). */
function dropLeaderAsk() {
  const open = room.pendingAsk();
  if (!open) return;
  room.leaderAsk = null;
  clearTimeout(askTimer);
  send(open.from, { type: 'event', event: 'toast', text: 'Das Spiel hat angefangen – frag nach dem Spiel nochmal.' });
}

function afterSeatTaken(res) {
  const seat = res.player.id;
  if (res.replaced) {
    // Voriges Gerät dieses Platzes erfährt es (Handywechsel oder gleicher Vorname)
    lastSeen.delete(res.replaced);
    clockOffsets.delete(res.replaced);
    net.send(res.replaced, { type: 'view', view: 'replaced', me: null, season: state.season });
  }
  clearTimeout(leaveTimers.get(seat));
  leaveTimers.delete(seat);
  if (!res.rejoined) {
    sound.join();
    popSeat = seat;
  }
  if (state.mode === 'game' && state.shell?.hasPlayer(seat) && room.isActive(seat)) state.shell.playerReturned(seat);
  persist();
  render();
  syncAll();
}

function sendJoinView(device, res = null) {
  if (res?.reason === 'nameTaken') return net.send(device, { type: 'view', view: 'nameTaken', seat: res.seat, me: null, season: state.season });
  net.send(device, {
    type: 'view',
    view: res?.reason === 'full' || res?.reason === 'taken' ? 'full' : 'join',
    claimable: res?.claimable ?? room.claimable(),
    me: null,
    season: state.season,
  });
}

/** Nachricht an einen Sitzplatz – ergänzt um Spielerinfo und Steuerungsstatus. */
function send(seatId, data) {
  const p = room.get(seatId);
  if (!p?.device) return;
  const leader = room.leader?.id === seatId;
  const me = { name: p.name, color: p.color, leader, hasAvatar: !!p.avatar, figure: p.figure, away: !!p.away };
  // Für das Leitungs-Menü überall: an wen abgeben (verbundene andere Plätze), ob nur vertretungsweise geleitet wird
  const lead = leader ? {
    id: seatId,
    muted: sound.muted,
    audio: audio.levels, // Musik/Effekte – auch im Spiel-Menü einstellbar
    points: room.players.some((x) => x.total > 0), // „Abend beenden → Siegerehrung“ möglich
    others: room.active().filter((x) => x.id !== seatId).map((x) => ({ id: x.id, name: x.name, color: x.color })),
    standIn: room.isStandIn(seatId),
  } : null;
  const ctl = leader && state.mode === 'game'
    ? { ...lead, paused: leaderHeld(), canSkip: !!(state.shell?.canSkip || state.shell?.pauseReasons.has('plan')), mix: !!state.mix,
      rules: hasRules(state.gameDef) && !state.shell?.inIntro } // rules: „Regeln am TV zeigen“ möglich; Spielplan lässt sich immer überspringen
    : lead;
  // ask: offene Bitte eines Gasts um die Leitung (nur an die gefragte Leitung) – { name, color, left }
  const open = leader && room.pendingAsk();
  const asker = open && open.to === seatId ? room.get(open.from) : null;
  const ask = asker ? { name: asker.name, color: asker.color, left: room.askLeft() } : null;
  // season: Silvester-Optik an (Handy zeigt „Silvester-Arena“ 🎆, sonst „Party-Arena“)
  // pauseReason: warum das Spiel steht – das Handy wählt danach Überschrift und Zeichen (Spielplan ist keine „Pause“)
  // Wer aussetzt, sieht seine Aussetz-Karte ohne Pausenschleier – „Bin wieder da“ muss antippbar bleiben
  const held = p.away ? null : pauseText();
  // people: wer am Tisch sitzt, samt Figur zum Selbstzeichnen – auch mitten im Spiel nach dem Neuladen des Handys
  const people = room.players.map((x) => ({ id: x.id, name: x.name, color: x.color, fig: shownFigure(x) }));
  net.send(p.device, { ...data, me, people, ctl, ask, paused: held, pauseReason: held ? pauseReason() : null, react: reactOn(), season: state.season });
}

// ---- Handys synchronisieren ----------------------------------------------------
// Solange die Ehrung am Fernseher läuft, bekommen die Handys nur „Schau auf den Fernseher!“ (wait). Maßgeblich ist die Uhr, nicht
// der Timer: Wer zwischendurch neu verbindet oder wessen Timer verschlafen wurde, bekommt immer den passenden Stand.
let revealTimer;
/** ms, bis die Handys das Ergebnis zeigen dürfen (0 = dürfen). */
const secretLeft = () => (state.revealAt ? Math.max(0, state.revealAt - performance.now()) : 0);

/** Ergebnis so lange zurückhalten; 0: gleich zeigen. Verschickt selbst nichts. */
function keepSecret(ms) {
  clearTimeout(revealTimer);
  state.revealAt = ms > 0 ? performance.now() + ms : 0;
  if (ms > 0) revealTimer = setTimeout(reveal, ms);
}

/** Der Sieger steht (oder die Show ist abgekürzt): jetzt dürfen es alle Handys wissen. */
function reveal() {
  if (!state.revealAt) return;
  keepSecret(0);
  if ((state.mode === 'results' || state.mode === 'finale') && !state.midnight) syncAll(); // sonst kommt es mit der nächsten Ansicht
}

function syncAll() {
  votes.check(); // Abstimmung: Stimmen Inaktiver streichen, ggf. Ende/Abbruch
  persist();
  for (const p of room.players) if (p.connected) syncPlayer(p.id);
}

function syncPlayer(seat) {
  const p = room.get(seat);
  if (!p) return;
  if (state.midnight) return send(seat, { type: 'view', view: 'midnight', happy: state.midnight === 'celebrate' ? state.year : null, rehearsal: !!state.rehearsal });
  if (p.away) return send(seat, awayView());
  if (state.mode === 'game') {
    if (state.shell.hasPlayer(seat)) return state.shell.syncPlayer(seat);
    // Ehrlich sagen, wann es losgeht: im Party-Mix mit dem nächsten Spiel, sonst nach diesem Spiel in der Lobby.
    // Nächstes Spiel wie es mit der neuen Spielerzahl wirklich kommt (dieselbe Vorschau wie im Ergebnis, siehe mixInfo)
    const nextDef = state.mix ? gameById(state.mix.preview(GAMES, room.players.filter((x) => !x.away).length)[state.mix.index + 1]?.game) : null;
    return send(seat, { type: 'view', view: 'spectate', game: state.gameDef.title, mix: !!state.mix, next: nextDef?.title ?? null });
  }
  if (state.mode === 'results') {
    const r = state.results.find((x) => x.id === seat);
    const info = mixInfo();
    const mix = info && { index: info.index, total: info.total, next: info.next, remaining: info.deadline ? Math.max(0, info.deadline - Date.now()) : 0, hold: info.hold, blocked: info.blocked, waiting: info.waiting };
    // Der Fernseher macht es noch spannend: nichts mitschicken, was Platz oder Punkte verrät (auch `total` nicht)
    if (secretLeft()) return send(seat, { type: 'view', view: 'results', wait: true, alone: state.results.length === 1, game: state.gameDef.title, gameId: state.gameDef.id, mix, canVote: votes.offer(), keepsakes: keepsakeCounts(), ...askInfo() });
    return send(seat, {
      type: 'view', view: 'results', game: state.gameDef.title, place: r?.place ?? null, award: r?.award ?? 0, scoreLabel: r?.scoreLabel ?? '', total: p.total, ...askInfo(), keepsakes: keepsakeCounts(), canVote: votes.offer(),
      solo: fame.soloFor(seat, state.results), // Solo-Rekord ({status, title, line}) nur für den, der allein gespielt hat, sonst null
      mix,
      highlights: state.highlights.filter((x) => x.id === seat).map((x) => ({ title: x.title, icon: x.icon })),
      away: room.players.filter((x) => !x.connected).map((x) => ({ id: x.id, name: x.name })),
      sitOut: room.connected().filter((x) => x.id !== seat).map((x) => ({ id: x.id, name: x.name, color: x.color, away: !!x.away })), // Leitung: „setzt aus“
      gameId: state.gameDef.id, board: room.standings().map((x) => ({ id: x.id, name: x.name, color: x.color, total: x.total, place: x.place, award: state.results.find((r) => r.id === x.id)?.award ?? 0 })), // Handy: Rangliste
    });
  }
  if (state.mode === 'finale') {
    if (secretLeft()) return send(seat, { type: 'view', view: 'finale', wait: true, canSkip: !!state.finaleStage, keepsakes: keepsakeCounts() });
    const standings = room.standings();
    const st = standings.find((x) => x.id === seat);
    return send(seat, {
      type: 'view', view: 'finale', place: st?.place ?? null, total: p.total, count: room.players.length,
      winners: standings.filter((x) => x.place === 1).length, // > 1: geteilter Sieg
      awards: state.awards.filter((x) => x.id === seat).map((x) => ({ title: x.title, icon: x.icon })),
      board: standings.map((x) => ({ id: x.id, name: x.name, color: x.color, total: x.total, place: x.place })), // Handy: Rangliste
      keepsakes: keepsakeCounts(), // Einstieg „Andenken“ – vor „Neue Wertung starten“, das sie löscht
    });
  }
  if (votes.active) return send(seat, votes.view(seat));
  const count = room.active().length; // wer aussetzt, zählt für die Spielerzahl nicht mit
  const now = Date.now();
  send(seat, {
    type: 'view',
    view: 'lobby', pages: galleryPages(), keepsakes: keepsakeCounts(), page: state.page, fame: !!state.fame, display, seasonMode, tvNow: clock.now(), audio: audio.levels, muted: sound.muted, selection: state.selection,
    leaderName: room.leader?.name ?? '',
    leaderId: room.leader?.id ?? null,
    ...askInfo(),
    myId: seat,
    // recent: erst kurz getrennt (Handy gesperrt?) → Rückfrage beim Spielstart
    players: room.players.map((x) => ({ id: x.id, name: x.name, color: x.color, connected: x.connected, away: !!x.away, recent: !x.connected && now - (x.offlineSince ?? 0) < AWAY_RECENT_MS,
      // gemalt oder bemalt: Bild mitschicken – eine bemalte Figur samt Ring (ring), damit der Kopf am Handy herausragt
      ...(shownFigure(x) ? {} : x.avatar?.fig ? { ring: true, thumb: avatarThumb(x, 160, { frame: 'ring' }) } : { thumb: avatarThumb(x) }) })),
    games: GAMES.map((g) => ({
      id: g.id,
      title: g.title,
      blurb: g.blurb,
      options: g.options,
      minPlayers: g.minPlayers,
      maxPlayers: g.maxPlayers,
      kind: g.kind, // Spielart, Dauer-Angabe: Karte rechnet „ca. 8 Min“ selbst aus (web/core/game-meta.js)
      duration: g.duration,
      chosen: state.gameOpts[g.id] ?? null, // heute gewählte Optionen (überleben einen Leitungswechsel)
      played: state.playedGames[g.id] ?? 0, // so oft heute gespielt

      playable: count >= g.minPlayers && count <= g.maxPlayers,
      reason: count < g.minPlayers ? `ab ${g.minPlayers} Spielern` : count > g.maxPlayers ? `bis ${g.maxPlayers} Spieler` : '',
    })),
    mix: GAMES.map((g) => ({
      id: g.id, label: MIX_LABELS[g.id] ?? g.title, title: g.title,
      on: !mixOff.includes(g.id), fits: count >= g.minPlayers && count <= g.maxPlayers,
    })),
    hasPoints: room.players.some((x) => x.total > 0),
    canVote: votes.offer(), // Knopf „Abstimmen lassen“ (nur die Leitung zeigt ihn)
    wifiSsid: state.wifi?.ssid ?? '',
    myWords: words.byAuthor(p.name),
    customCount: words.all().length,
    minCustom: MIN_CUSTOM, // so viele braucht „Nur eigene“ bei Malen & Raten
    // Spielleitung sieht alle Begriffe mit Autor (zum Aufräumen)
    allWords: room.leader?.id === seat ? words.all().map((w) => ({ word: w.word, author: w.author ?? '' })) : undefined,
    total: p.total,
  });
}

// ---- Spielablauf ----------------------------------------------------------------
function startGame(gameId, options) {
  const def = gameById(gameId);
  if (!def) return false;
  const players = room.active().map((p) => ({ id: p.id, name: p.name, color: p.color, avatar: p.avatar, figure: p.figure }));
  if (players.length < def.minPlayers || players.length > def.maxPlayers) return false;
  restored = null; // „Abend fortgesetzt“ hat sich erledigt
  clearMixTimer();
  dropLeaderAsk();
  hideRulesCard();
  closeRemote({ keepSelection: true });
  state.pauseConfirm = false;
  state.pauseFocus = 0;
  const intro = rulesIntro(def, players.length);
  state.mode = 'game';
  state.gameDef = def;
  state.gameOptions = options;
  state.musicMood = MOODS.includes(def.mood) ? def.mood : GAME_MOODS[def.id] ?? 'think';
  state.musicTension = false;
  state.lastPlayers = players.map((p) => p.id);
  bgFireworks.intensity = 0;
  stopScreenFx();
  screen.innerHTML = '';
  document.body.classList.remove('has-stage'); // Rest des vorigen Spiels (z. B. nach Absturz im Party-Mix): Regelkarte mit Markenleiste
  markMode();
  const shell = new GameShell(def, {
    players,
    stage: screen,
    options,
    intro,
    perf,
    season: seasonNow(clock.now()),
    seasonMode,
    host: {
      send: (id, data) => (room.get(id)?.away ? undefined : send(id, data)), // wer aussetzt, behält seine ruhige Karte
      sound,
      toast,
      customWords: () => words.all(),
      isConnected: (id) => room.isActive(id), // „spielt mit“: verbunden und setzt nicht aus
      isAway: (id) => !!room.get(id)?.away,
      finish: (ranking, highlights) => endGame(ranking, undefined, highlights),
      onError: (err) => {
        logError(err, `Spiel ${def.id}`);
        if (state.mix) {
          // Im Party-Mix nicht alles abbrechen – einfach mit dem nächsten Spiel weitermachen
          killShell();
          toast('Hoppla – das Spiel ist abgestürzt. Weiter mit dem nächsten!');
          return advanceMix();
        }
        endGame(null, 'Hoppla – das Spiel ist abgestürzt. Zurück zur Lobby, die Abendwertung bleibt erhalten.');
      },
      onPauseChange: (reasons) => {
        if (!reasons?.has('leader')) state.newYearHold = false;
        if (!reasons?.has('rules')) hideRulesCard();
        document.body.classList.toggle('game-paused', !!reasons?.size);
        renderPause();
        syncMusic();
        syncAll();
      },
      onBegin: () => {
        state.begunAt = Date.now();
        markSitout(screen, (id) => !!room.get(id)?.away); // Kopfleiste steht erst jetzt
        syncMusic();
      },
    },
  });
  // Schon beim Erstellen abgestürzt? Dann hat onError übernommen (Lobby bzw. nächstes Mix-Spiel).
  if (shell.dead) return true;
  state.shell = shell;
  try {
    if (state.midnight) state.shell.pause('midnight');
    if (state.background) state.shell.pause('background');
    state.shell.start();
  } catch (err) {
    logError(err, `Start ${def.id}`);
    endGame(null, 'Das Spiel konnte nicht starten.');
    return false;
  }
  syncMusic();
  syncAll();
  return true;
}

/** Laufendes Spiel ohne Wertung wegräumen (Absturz oder Überspringen im Party-Mix). */
function killShell() {
  endMixPlan();
  const dead = state.shell;
  state.shell = null;
  dead?.destroy();
  hideRulesCard();
  document.body.classList.remove('game-paused');
  renderPause();
}

/** Hält die Spielleitung das Spiel an (Pause oder Regelkarte auf Wunsch)? */
function leaderHeld() {
  const r = state.shell?.pauseReasons;
  return !!r && (r.has('leader') || r.has('rules'));
}

/** Pause der Spielleitung bzw. gezeigte Regeln aufheben. */
function resumeLeader() {
  if (state.shell?.pauseReasons.has('rules')) state.shell.resume('rules');
  if (state.shell?.pauseReasons.has('leader')) state.shell.resume('leader');
}

/** Regelkarte mitten im Spiel einblenden (Spiel steht, bis die Spielleitung oder OK weitermacht). */
function showRulesCard() {
  state.rulesEl?.remove();
  const el = document.createElement('div');
  el.className = 'rules-card again';
  el.innerHTML = rulesHtml(state.gameDef, { again: true });
  screen.append(el);
  state.rulesEl = el;
  state.shell.pause('rules');
}

/** Regelkarte auf Wunsch wieder weg (bei „Weiter“ oder wenn das Spiel endet). */
function hideRulesCard() {
  state.rulesEl?.remove();
  state.rulesEl = null;
}

/**
 * Regeln für die Spielerzahl der Partie, gegliedert in Ziel, So geht’s, Punkte, Sonderfälle (games/kit/howto.js):
 * Jedes Spiel liefert sie über howto(n) – zu zweit oder allein nur die passenden Varianten. Ohne n gilt die Zahl
 * der laufenden Partie.
 */
function howtoNow(def, n = state.lastPlayers?.length ?? 0) {
  return howtoOf(def, n);
}

/** Dieselben Regeln als Textliste fürs Handy (`rules`, PROTOCOL.md: jede Zeile mit ihrem Abschnitt vorneweg). */
function rulesOf(def, n) {
  return rulesLines(howtoNow(def, n));
}

/** Regelkarte – nur beim ersten Mal pro Spiel und Abend. */
function rulesIntro(def, n) {
  if (!hasRules(def)) return null;
  let seen = [];
  try {
    const saved = JSON.parse(localStorage.getItem(RULES_KEY) || 'null');
    // nur „heute Abend“: nach langer Pause (neuer Abend) gibt es die Regeln wieder
    if (saved && Array.isArray(saved.ids) && Date.now() - (saved.at ?? 0) < STALE_ROOM_MS) seen = saved.ids;
  } catch { /* egal */ }
  if (seen.includes(def.id)) return null;
  return {
    ms: RULES_MS,
    // Erst als gesehen merken, wenn die Karte wirklich gezeigt wurde (nicht bei Abbruch währenddessen)
    onBegin: () => {
      try { localStorage.setItem(RULES_KEY, JSON.stringify({ at: Date.now(), ids: [...seen, def.id] })); } catch { /* egal */ }
    },
    html: rulesHtml(def, { n }),
    view: { type: 'view', view: 'rules', gameId: def.id, game: def.title, rules: rulesOf(def, n) },
  };
}

/** Regelkarte für diese Partie (web/tv/rules-card.js). again: mitten im Spiel auf Wunsch der Spielleitung. */
function rulesHtml(def, { again = false, n = state.lastPlayers?.length ?? 0 } = {}) {
  return rulesCardHtml(def, { n, again, leader: room.leader, ms: RULES_MS });
}

// ---- Party-Mix -------------------------------------------------------------------
/** Party-Mix starten. settings: Ton ('mild' | 'spicy') und Länge ('short' | 'normal') – ohne Angabe wie bisher. */
function startMix(count, settings = null) {
  const n = [3, 5, 7].includes(count) ? count : 5;
  const set = mixSettings(settings);
  const pick = mixPick();
  const plan = planMix(GAMES, room.active().length, n, Math.random, pick, set);
  if (!plan.length) return toast('Von den ausgewählten Spielen passt gerade keins zur Spielerzahl.');
  mixLast = { count: n, ...set };
  try { localStorage.setItem(MIX_SET_KEY, JSON.stringify(mixLast)); } catch { /* nur Sitzung */ }
  state.mix = new Mix(plan, pick, set);
  state.mixPlayers = new Set(); // wer im Mix mitgespielt hat (Ruhmeshalle: allein ist kein Mix-Sieg)
  state.mixStart = new Map(room.players.map((p) => [p.id, p.total])); // Abendpunkte vor dem Mix
  try { localStorage.setItem(MIX_KEY, '1'); } catch { /* egal */ }
  toast(`${icon('party')} Party-Mix: ${plan.length} Spiele – los geht’s!`);
  advanceMix();
  // Spielplan einige Sekunden über dem ersten Spiel (das so lange angehalten ist)
  if (state.mode === 'game' && state.shell && state.mix) showMixPlan();
}

/** Spielplan des Party-Mix als Zettelreihe; das erste Spiel wartet (Pausengrund 'plan'), OK schließt sofort. */
function showMixPlan() {
  const mix = state.mix;
  let el = document.getElementById('mix-plan');
  if (!el) {
    el = document.createElement('div');
    el.id = 'mix-plan';
    app.insertBefore(el, document.getElementById('pause'));
  }
  const set = mix.settings ?? {};
  const notes = [set.length === 'short' ? 'kurze Runden' : '', set.tone === 'mild' ? 'harmlos' : ''].filter(Boolean);
  el.innerHTML = `<div class="mp-box">
    <div class="mp-head"><span class="stamp mp-stamp">Party-Mix</span><h1>Der Spielplan</h1>
      <span class="mp-sub hand">${mix.total} Spiele${notes.length ? ` · ${notes.join(' · ')}` : ''} – am Ende die Siegerehrung</span></div>
    <ol class="mp-list n${mix.total}">${mix.plan.map((e, i) => {
      const def = gameById(e.game);
      // Das erste Spiel als großes Plakat mit „Spiel 1 von 5“, die kommenden kleiner (ui-plan 6B)
      return `<li class="${i ? 'later' : 'now'}" style="--g:var(--g-${esc(e.game)}, var(--accent));--tilt:${((i * 5) % 5) - 2}deg;animation-delay:${0.15 + i * 0.12}s"><span class="mp-n">${i + 1}</span>${i ? '' : `<span class="mp-pos">Spiel 1 von ${mix.total}</span>`}${badge(e.game)}<span class="mp-t">${esc(def?.title ?? e.game)}</span></li>`;
    }).join('')}<li class="mp-end" style="animation-delay:${0.15 + mix.total * 0.12}s">${icon('trophy')}<span class="mp-t">Sieger&shy;ehrung</span></li></ol>
    <div class="mp-foot">${icon('play')} Gleich geht’s los mit <b>${esc(gameById(mix.plan[0]?.game)?.title ?? '')}</b></div>
  </div>`;
  el.hidden = false;
  clearTimeout(state.planTimer);
  state.shell.pause('plan');
  state.planTimer = setTimeout(endMixPlan, MIX_PLAN_MS);
}

/** Spielplan ausblenden, erstes Spiel läuft weiter. */
function endMixPlan() {
  clearTimeout(state.planTimer);
  state.planTimer = null;
  const el = document.getElementById('mix-plan');
  if (el) el.hidden = true;
  if (state.shell?.pauseReasons.has('plan')) {
    state.planEndedAt = Date.now();
    state.shell.resume('plan');
    syncAll();
  }
}

/** Nächstes Mix-Spiel starten; passt eins nicht mehr (Spielerzahl geändert), wird es übersprungen. */
function advanceMix() {
  const mix = state.mix;
  if (!mix) return toLobby();
  mix.adapt(GAMES, room.active().length);
  for (let e = mix.next(); e; e = mix.next()) {
    if (startGame(e.game, e.options)) return;
    if (state.mix !== mix) return; // Start fehlgeschlagen → Mix wurde beendet
  }
  showFinale();
}

function continueFromResults() {
  // Party-Mix, aber kein Handy verbunden (alle gesperrt, z. B. nach Mitternacht): nicht den Rest des
  // Mix verwerfen und zur Siegerehrung springen – warten, bis jemand zurück ist.
  if (state.mix && room.active().length === 0) {
    toast(noActiveText());
    return;
  }
  clearMixTimer();
  state.mixHold = false;
  if (!state.mix) return toLobby();
  state.mix.adapt(GAMES, room.active().length);
  if (state.mix.done) return showFinale();
  advanceMix();
}

/** Toast, wenn der Party-Mix auf jemanden wartet: alle setzen aus bzw. alle Handys sind weg. */
function noActiveText() {
  return room.connected().length
    ? `${icon('pause2')} Gerade setzen alle aus – tippt „Bin wieder da“, dann geht der Party-Mix weiter`
    : `${icon('phone')} Erst ein Handy entsperren – dann geht der Party-Mix weiter`;
}

function clearMixTimer() {
  clearTimeout(state.mixTimer);
  state.mixTimer = null;
  state.mixDeadline = 0;
  state.mixBlocked = null;
}

/** Wer vom letzten Spiel gerade fehlt (dann wartet der Mix kurz). */
function mixWaitingFor() {
  // Wer den Abend verlassen hat (Platz ohne Gerät), kommt nicht von selbst wieder – auf den wird nicht gewartet
  return state.lastPlayers.map((id) => room.get(id)).filter((p) => p && !p.connected && p.device).map((p) => p.name);
}

/**
 * Automatisches Weiter im Party-Mix. Während Mitternacht oder solange jemand aus der letzten Runde
 * fehlt, wird neu angesetzt statt loszulegen.
 */
function armMixTimer(ms) {
  clearMixTimer();
  if (!state.mix || state.mixHold) return;
  state.mixDeadline = Date.now() + ms;
  state.mixTimer = setTimeout(() => {
    state.mixTimer = null;
    if (state.mode !== 'results' || !state.mix) return;
    // Kurz vor Mitternacht kein neues Spiel mehr anfangen – es würde gleich unterbrochen
    const nearMidnight = state.season && state.leftToMidnight > 0 && state.leftToMidnight < 5 * 60_000;
    // Niemand verbunden (alle Handys gesperrt): warten statt den Mix bis zur Siegerehrung „durchzuspulen“
    const blocked = !!state.midnight || nearMidnight || room.active().length === 0;
    state.mixBlocked = blocked ? (room.active().length === 0 ? 'away' : 'midnight') : null;
    const missing = mixWaitingFor().length > 0;
    // Die 45-s-Wartezeit auf Fehlende läuft erst, wenn Mitternacht vorbei ist
    if (!missing || blocked) state.mixWaitSince = 0;
    else if (!state.mixWaitSince) state.mixWaitSince = Date.now();
    const waiting = missing && !blocked && Date.now() - state.mixWaitSince < MIX_WAIT_MAX_MS;
    if (blocked || waiting) {
      const why = state.mixBlocked;
      armMixTimer(8000);
      state.mixBlocked = why; // armMixTimer setzt zurück
      render();
      return syncAll();
    }
    continueFromResults();
  }, ms);
}

function mixInfo() {
  const mix = state.mix;
  if (!mix) return null;
  // Vorschau mit allen Plätzen (wer kurz weg ist, kommt meist wieder – darauf wartet der Mix). Nur eine Vorschau:
  // Das Zeichnen verändert den Plan nicht (setzen alle aus, bliebe sonst vom Mix nichts übrig, siehe Mix.preview).
  const plan = state.mode === 'results' ? mix.preview(GAMES, room.players.filter((p) => !p.away).length) : mix.plan;
  const next = plan[mix.index + 1] ?? null;
  const def = next && gameById(next.game);
  return {
    index: mix.index + 1,
    total: plan.length,
    next: def ? def.title : null,
    deadline: state.mixHold || state.mixBlocked ? 0 : state.mixDeadline,
    hold: state.mixHold,
    blocked: state.mixBlocked, // 'midnight' | 'away' | null

    waiting: mixWaitingFor(),
    plan: plan.map((e) => e.game), // Fortschrittsleiste mit Emblemen
    done: mix.index + 1, // so viele Mix-Spiele sind gespielt (bzw. übersprungen)
  };
}

function clearFinaleTimers() {
  for (const t of state.finaleTimers ?? []) clearTimeout(t);
  state.finaleTimers = [];
}

function showFinale() {
  clearMixTimer();
  clearFinaleTimers();
  closeRemote(); // Fernbedienungs-Menü der Lobby nicht über die Siegerehrung hinweg offen lassen
  const afterMix = !!state.mix;
  state.mix = null;
  try { localStorage.removeItem(MIX_KEY); } catch { /* egal */ }
  state.mode = 'finale';
  state.finaleWinner = false;
  state.finaleStage = false;
  wakeDisplay();
  state.results = null;
  // Erst ruhig (Podest baut sich auf), dann zum Sieg die große Salve
  bgFireworks.intensity = 0.5;
  render();
  const { winnerAt: w, certAt: c } = screen.querySelector('.finale')?.dataset ?? {};
  const winnerAt = Number(w) || 0;
  const certAt = Number(c) || 0; // > 0: erst kommt das Podest groß ins Bild (screens.js), dann die Urkunde
  state.finaleStage = certAt > 0;
  keepSecret(winnerAt && winnerAt + HOP);
  syncAll();
  syncBgFireworks();
  state.finaleSkipAt = Date.now() + FINALE_LOCK_MS; // vorher bleibt auch die Bühne (Doppeltipp)
  state.finaleFlatAt = Date.now() + winnerAt + FINALE_LOCK_MS;
  state.finaleReadyAt = Math.max(state.finaleFlatAt, certAt && Date.now() + certAt + FINALE_LOCK_MS); // vorher kein „Zurück zur Lobby“ (Doppeltipp)
  const timers = state.finaleTimers;
  if (afterMix && (state.mixPlayers?.size ?? 0) >= 2) {
    // Mix-Sieg: wer im Mix die meisten Abendpunkte geholt hat – nur Mitspieler des Mix
    const ids = mixWinners(room.players, state.mixStart, state.mixPlayers);
    const news = fame.recordMixWin(ids.map((id) => room.get(id)?.name).filter(Boolean));
    if (news.length) timers.push(setTimeout(() => { if (state.mode === 'finale') toast(newsToast(news)); }, (certAt || winnerAt) + 2500));
  }
  timers.push(setTimeout(finaleMoment, winnerAt));
}

/** Der Sieg steht fest: Fanfare und Salve. */
function finaleMoment() {
  if (state.mode !== 'finale' || state.finaleWinner) return;
  state.finaleWinner = true;
  syncMusic();
  if (!audio.musicAudible) sound.fanfare(); // sonst spielt die Musik die Siegerfanfare
  if (!state.finaleStage) finaleSalvo();
  if (state.season && !perf.eco) state.finaleTimers.push(setTimeout(() => sound.boom(), 500)); // Knall nur, wenn auch Feuerwerk steigt
}

function finaleSalvo() {
  bgFireworks.intensity = 2.4;
  for (let i = 0; i < 7; i++) state.finaleTimers.push(setTimeout(() => bgFireworks.launch(1920 * (0.12 + (i / 6) * 0.76), null, i % 2 ? 'willow' : null), i * 160));
}

/** Die Podest-Bühne ist vorbei (Zeit um oder übersprungen) oder fiel aus ('flat'): ab jetzt gilt die Urkunde. */
function onCert(why) {
  if (state.mode !== 'finale' || !state.finaleStage) return;
  state.finaleStage = false;
  syncBgFireworks();
  if (why === 'flat') {
    state.finaleReadyAt = state.finaleFlatAt;
    return syncAll(); // die Leitung kann nichts mehr abkürzen
  }
  reveal();
  state.finaleReadyAt = Date.now() + FINALE_LOCK_MS;
  if (state.finaleWinner) finaleSalvo();
  else finaleMoment();
}

/** „Weiter“ in der Siegerehrung noch gesperrt? Läuft davor die Podest-Bühne, geht es damit gleich zur Urkunde. */
function finaleLocked() {
  if (Date.now() >= (state.finaleReadyAt ?? 0)) return false;
  if (Date.now() >= (state.finaleSkipAt ?? 0)) skipFinaleShow();
  return true;
}

/** ranking: [{id, place, scoreLabel}] oder null (abgebrochen) */
function endGame(ranking, message, highlights = []) {
  endMixPlan();
  const shell = state.shell;
  state.shell = null;
  shell?.destroy();
  hideRulesCard();
  document.body.classList.remove('game-paused');
  renderPause();
  if (!ranking) {
    if (state.mix) {
      state.mix = null;
      message = `${message ?? 'Spiel abgebrochen'} – Party-Mix beendet`;
    }
    if (message) toast(message);
    return toLobby();
  }
  state.results = room.awardPlacements(ranking);
  state.booked = (state.booked ?? 0) + 1;
  if (state.gameDef) {
    state.playedGames[state.gameDef.id] = (state.playedGames[state.gameDef.id] ?? 0) + 1;
    saveEvening();
  }
  if (state.mix) for (const r of ranking) state.mixPlayers?.add(r.id);
  const valid = (highlights ?? []).filter((x) => room.get(x?.id)).map((x) => ({ ...x, name: room.get(x.id).name }));
  state.highlights = collect([], dropUniversal(valid, ranking.length));
  state.awards = collect(state.awards, state.highlights);
  saveAwards();
  const news = recordFame(ranking, valid);
  state.mode = 'results';
  keepSecret(0);
  wakeDisplay();
  state.mixHold = false;
  state.mixWaitSince = 0;
  if (state.mix) armMixTimer(MIX_NEXT_MS);
  bgFireworks.intensity = 1.2;
  persist();
  clearTimeout(state.tuschTimer);
  state.tuschTimer = setTimeout(() => playTusch(), 0); // render() soll das Stück noch nicht starten
  render();
  const winnerAt = Number(screen.querySelector('.results')?.dataset.winnerAt) || 0; // 0: gleich das Endbild
  keepSecret(winnerAt && winnerAt + HOP);
  // Meldungen zu Rekorden erst, wenn die Ehrung steht (sie lägen über dem Zettel)
  if (news.length) setTimeout(() => { if (state.mode === 'results') toast(newsToast(news)); }, winnerAt ? winnerAt + DONE + 300 : 2500);
  const wait = winnerAt && winnerAt + TUSCH_LEAD_MS;
  clearTimeout(state.tuschTimer);
  if (wait > 0) state.tuschTimer = setTimeout(() => playTusch(), wait);
  else playTusch();
  syncAll();
}

/** Ergebnis-Tusch: Sein Schlussakkord fällt mit dem Karton des Siegers. Ohne Musik kommt die Fanfare als Effekt. */
function playTusch(now = false) {
  clearTimeout(state.tuschTimer);
  state.tuschTimer = null;
  if (state.mode !== 'results') return;
  syncMusic();
  clearTimeout(state.fanfareTimer);
  if (!audio.musicAudible) state.fanfareTimer = setTimeout(() => { if (state.mode === 'results') sound.fanfare(); }, now ? 0 : 1300); // endet mit der Krone
}

/** Läuft die Ehrung noch, gleich zu ihrem Endbild. @returns {boolean} ob sie noch lief */
function leaveResultsShow() {
  if (state.mode !== 'results' || !skipResultsShow()) return false;
  if (state.tuschTimer) playTusch(true);
  state.skippedAt = Date.now();
  reveal();
  return true;
}

function toLobby() {
  clearMixTimer();
  clearFinaleTimers();
  state.mix = null;
  state.mixHold = false;
  try { localStorage.removeItem(MIX_KEY); } catch { /* egal */ }
  state.page = null;
  state.fame = false;
  state.selection = null;
  state.mode = 'lobby';
  wakeDisplay();
  state.results = null;
  bgFireworks.intensity = 0.35;
  render();
  syncAll();
}

// ---- Darstellung -------------------------------------------------------------------
let popSeat = null;

/** Zustand an <body> (data-mode): die Hülle blendet im Spiel die Markenleiste aus (tv.css). */
function markMode() {
  document.body.dataset.mode = state.mode;
  // has-stage setzt StageHead (web/tv/stage.js); außerhalb eines Spiels gilt wieder die Markenleiste
  if (state.mode !== 'game') document.body.classList.remove('has-stage');
  syncBgFireworks();
}

function render() {
  markMode();
  if (state.midnight) crew.show(room.players); // jemand kam dazu, ging oder hat eine neue Figur
  // Abstimmung, Galerie und Ruhmeshalle liegen über der Lobby: kein Fernbedienungs-Menü, aber die Musik zieht nach
  // (sonst läuft nach einer Abstimmung vom Ergebnis aus bis zum Spielstart noch der Ergebnis-Tusch)
  const lobby = state.mode === 'lobby';
  const over = lobby && (votes.active || (state.page != null && galleryPages() > 0) || !!state.fame);
  try {
    if (lobby && votes.active) votes.draw(screen);
    else if (lobby && state.page != null && galleryPages()) showGallery(screen, state.page);
    else if (lobby && state.fame) fame.render(screen, { room, games: GAMES });
    else {
      if (lobby) renderLobby(screen, { room, phoneUrl: state.phoneUrl, popSeat, selection: state.selection, season: state.season, newYear: state.newYearsDay, wifi: state.wifi, played: state.booked ?? 0, pick: !!state.pick, gameOpts: state.gameOpts, playedGames: state.playedGames, portNote, restored: state.mode === 'lobby' ? restored : null });
      else if (state.mode === 'results') renderResults(screen, { room, gameDef: state.gameDef, results: state.results, mix: mixInfo(), highlights: state.highlights, phoneUrl: state.phoneUrl, played: state.booked ?? 0, solo: fame.soloResult });
      else if (state.mode === 'finale') renderFinale(screen, { room, awards: state.awards, phoneUrl: state.phoneUrl, season: state.season, played: state.booked ?? 0, onCert });
      renderRemote();
    }
  } catch (err) {
    logError(err, 'render');
  }
  if (!over) popSeat = null; // Platz-Animation erst, wenn die Lobby wirklich zu sehen ist
  syncMusic();
}

// ---- Musik ---------------------------------------------------------------------------------
/** TV-Zustand → Musikstück (schaltet nur bei echtem Wechsel). */
function syncMusic() {
  try {
    music.update({
      mode: state.mode,
      midnight: state.midnight,
      intro: !!state.shell?.inIntro,
      mood: state.musicMood,
      tension: !!state.musicTension,
      winner: state.mode === 'finale' && !!state.finaleWinner,
      hold: state.mode === 'results' && !!state.tuschTimer,
      paused: !!state.shell?.pauseReasons.size,
    });
  } catch (err) {
    logError(err, 'musik');
  }
}
// Spiele dürfen über ctx.sound.mood()/tension() die Stimmung wählen
setMusicHook((kind, value) => {
  if (state.mode !== 'game') return;
  if (kind === 'mood' && (MOODS.includes(value) || value == null)) state.musicMood = value ?? GAME_MOODS[state.gameDef?.id] ?? 'think';
  if (kind === 'tension') state.musicTension = value;
  syncMusic();
});

function pauseText() {
  const reasons = state.shell?.pauseReasons;
  if (!reasons || reasons.size === 0 || state.midnight) return null;
  if (reasons.has('players')) {
    const missing = state.shell.playerIds.map((id) => room.get(id)).filter((p) => p && !room.isActive(p.id)).map((p) => (p.away && p.connected ? `${p.name} (setzt aus)` : p.name));
    return missing.length ? `Warte auf ${missing.join(', ')} …` : 'Warte auf Mitspieler …';
  }
  if (reasons.has('background')) return 'Pause – der Fernseher zeigt gerade etwas anderes';
  if (reasons.has('plan')) return PLAN_PAUSE_TEXT;
  if (reasons.has('rules')) return RULES_PAUSE_TEXT;
  if (reasons.has('leader')) return state.newYearHold ? 'Frohes Neues!' : 'Pause';
  return null;
}

/** Grund zu pauseText(): 'players' | 'background' | 'plan' | 'rules' | 'leader' | 'newYear' | null. */
function pauseReason() {
  const reasons = state.shell?.pauseReasons;
  if (!reasons || reasons.size === 0 || state.midnight) return null;
  for (const r of ['players', 'background', 'plan', 'rules']) if (reasons.has(r)) return r;
  if (reasons.has('leader')) return state.newYearHold ? 'newYear' : 'leader';
  return null;
}

/** Pause als großes Papierschild: Zeichen, Grund, wer fehlt und was zu tun ist. */
function renderPause() {
  // Regeln auf Wunsch: die Regelkarte selbst sagt, wie es weitergeht – kein Pausenschild darüber
  const text = ['rules', 'plan'].includes(pauseReason()) ? null : pauseText();
  pauseEl.hidden = !text;
  if (!text) {
    delete pauseEl.dataset.v; // nächste Pause fliegt wieder ein
    state.pauseFocus = 0; // nächste Pause: Fokus wieder auf „Weiter“
    state.pauseConfirm = false;
    return;
  }
  const reasons = state.shell.pauseReasons;
  // Wer fehlt, steht auch auf dem Schild, wenn die Spielleitung angehalten hat
  const missing = state.shell.playerIds.map((id) => room.get(id)).filter((p) => p && !p.connected);
  const leader = room.leader;
  const names = missing.map((p) => esc(p.name)).join(' und ');
  const why = reasons.has('leader') && !reasons.has('players') && !reasons.has('background')
    ? (state.newYearHold ? 'Erst mal anstoßen!' : `Die Spielleitung hat pausiert${missing.length ? ` – bei ${names} ist die Verbindung weg` : ''}.`)
    : esc(text);
  const back = missing.length
    ? [`<b>${names}:</b> Handy entsperren oder die Seite neu öffnen – mit gleichem Namen geht’s zurück auf den alten Platz.`]
    : [];
  const steps = reasons.has('players')
    ? [...back, `${missing.length > 1 ? 'Sind alle wieder da' : `Ist ${names || 'jemand'} zurück`}, geht’s an derselben Stelle weiter.`]
    : state.newYearHold ? ['Erst anstoßen, dann weiter, wenn alle zurück sind.', 'Spielleitung am Handy oder OK auf der Fernbedienung.']
      : reasons.has('background') ? ['Zurück zur Arena wechseln – dann geht’s mit der Spielleitung oder OK weiter.']
        : [...back, 'Weiter mit dem Handy der Spielleitung oder OK auf der Fernbedienung.'];
  const qr = missing.length && state.phoneUrl && !offlineTv(state.phoneUrl);
  const html = `<div class="pause-box ${missing.length ? 'away' : ''}">
    <span class="tape tl"></span><span class="tape tr"></span>
    <div class="pb-head">${icon('pause', { cls: 'pb-ic' })}
      <div class="pb-title"><div class="pb-big">${state.newYearHold ? 'Frohes Neues!' : 'Pause'}</div><div class="pb-why">${why}</div></div>
      ${missing.length ? `<div class="pb-who">${missing.slice(0, 2).map((p) => `<span class="pb-av">${avatarHtml(p, 132, { festive: false })}<span class="pb-off">${icon('offline')}</span></span>`).join('')}</div>` : ''}</div>
    <div class="pb-body">${steps.length > 1 ? `<ol class="small">${steps.map((t) => `<li>${t}</li>`).join('')}</ol>` : `<p class="pb-one">${steps[0]}</p>`}
      ${qr ? `<div class="pb-qr"><div class="qr" id="qr-pause"></div><div class="u">${addrHtml(shortUrl(state.phoneUrl))}</div></div>` : ''}</div>
    ${missing.length && leader?.connected && reasons.has('players') ? `<div class="pb-foot">${icon('megaphone')} <span>Lieber nicht warten? <b>${esc(leader.name)}</b> kann das Spiel übers Menü am Handy ${state.mix ? 'überspringen oder beenden' : 'beenden'} – oder ihr hier mit der Fernbedienung.</span></div>` : ''}
    <div class="pb-remote"></div>
  </div>`;
  // Nur neu aufbauen, wenn sich etwas geändert hat (sonst läuft die Einflug-Animation erneut, der QR-Code wird neu gemalt)
  if (pauseEl.dataset.v !== html) {
    pauseEl.dataset.v = html;
    pauseEl.innerHTML = html;
    if (qr) drawQr(state.phoneUrl, 'qr-pause');
  }
  renderPauseMenu(); // Fernbedienungs-Knöpfe (Fokus ändert nur diese Reihe)
}

// ---- Reaktionen & Ruhmeshalle -----------------------------------------------------------------
/** Reaktionen erlaubt? (Schalter der Spielleitung; während Mitternacht nie) */
function reactOn() {
  return display.react && !state.midnight;
}

/** Reaktion vom Handy: Blase am TV, Drossel je Platz, grobe Zählung für die Ruhmeshalle. */
function onReact(player, id) {
  if (!reactOn()) return;
  const res = reactions.react(player.id, id, player);
  const left = res.until ? Math.round(res.until - performance.now()) : 0;
  // Abgelehnt oder Abklingzeit ausgelöst → das Handy zeigt die Sperre als Füllbalken
  if (!res.ok || left > REACT_GAP_MS) send(player.id, { type: 'event', event: 'reactCool', ms: Math.max(0, left) });
  if (!res.ok) return;
  // „Erhalten“ nur, wenn eindeutig ist, wem sie gilt: Ergebnis eines Spiels mit genau einem Sieger
  let to = null;
  if (state.mode === 'results' && (id === 'laugh' || id === 'clap')) {
    const winners = state.results?.filter((r) => r.place === 1) ?? [];
    if (winners.length === 1 && winners[0].id !== player.id) to = room.get(winners[0].id)?.name ?? null;
  }
  fame.recordReaction(player.name, to);
}

/** Beendetes Spiel in die Ruhmeshalle. @returns {object[]} Meilensteine und Rekorde für den Toast */
function recordFame(ranking, highlights) {
  try {
    const def = state.gameDef;
    const opts = state.gameOptions ?? {};
    // Rekorde nur unter gleichen Bedingungen vergleichen (z. B. gleiche Rundenzahl)
    const players = ranking.map((r) => room.get(r.id)).filter(Boolean).map((p) => ({ id: p.id, name: p.name }));
    const news = fame.recordGame({ game: def.id, optionsKey: optionsKey(def, opts), players, ranking, highlights }).slice(0, 2);
    return news;
  } catch (err) {
    logError(err, 'ruhmeshalle');
    return [];
  }
}

let toastTimer;
/** Ruhmeshallen-Neuigkeiten als Toast: Pokal-Zeichen statt der Emoji am Zeilenanfang (fame.js liefert Text fürs Handy). */
function newsToast(news) {
  return `${icon('trophy')} ${esc(news.join(' · '))}`;
}

/**
 * Lobby: Zettel genau in die Lücke zwischen Titelschild und Uhr legen (beide ändern ihre Breite: Saison-Name,
 * Countdown, Ton-aus-Zeichen) und so klein halten, dass er über dem QR-Zettel samt Klebeband und der Ansage endet –
 * Umbruch statt „…“, notfalls etwas kleinere Schrift. Andere Ansichten: Werte aus tv.css.
 */
function fitLobbyToast(t) {
  t.style.left = t.style.maxWidth = t.style.fontSize = '';
  if (state.mode !== 'lobby') return;
  const app = document.getElementById('app').getBoundingClientRect();
  const k = app.width / 1920 || 1;
  const box = (el) => {
    const r = el?.getBoundingClientRect();
    return r && r.width ? { left: (r.left - app.left) / k, right: (r.right - app.left) / k, top: (r.top - app.top) / k } : null;
  };
  const brand = box(document.querySelector('#topbar .brand'));
  const clock = box(document.getElementById('clock'));
  if (!brand || !clock) return;
  const left = Math.round(brand.right + 24);
  const width = Math.round(clock.left - 24 - left);
  t.style.left = `${left}px`;
  t.style.maxWidth = `${width}px`;
  // Unterkante: über allem, was darunter in denselben Spalten liegt (QR-Zettel, Klebeband, Ansage beim Ankommen)
  let floor = Infinity;
  for (const el of document.querySelectorAll('#screen .join-card, #screen .join-card .tape, #screen .lobby-call')) {
    const b = box(el);
    if (b && b.left < left + width && b.right > left) floor = Math.min(floor, b.top - 6);
  }
  const top = parseFloat(getComputedStyle(t).top) || 0;
  let size = parseFloat(getComputedStyle(t).fontSize);
  while (top + t.offsetHeight > floor && size > 24) {
    size -= 1;
    t.style.fontSize = `${size}px`;
  }
}

function toast(html) {
  if (!html) return;
  const t = document.getElementById('toast');
  // Zeichen vorn, Text als ein Block daneben (bricht als Ganzes um, nicht Wort für Wort neben dem Zeichen)
  const m = /^\s*(<svg[\s\S]*?<\/svg>)\s*/.exec(html);
  t.innerHTML = m ? `${m[1]}<span>${html.slice(m[0].length)}</span>` : `<span>${html}</span>`;
  fitLobbyToast(t);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
}

// ---- Uhr & Mitternacht ----------------------------------------------------------------
const midnightEl = document.getElementById('midnight');
const midnightText = document.getElementById('midnight-text');
const midnightFw = new Fireworks(document.getElementById('midnight-fireworks'), { intensity: 0, withSound: true, maxSparks: 1100 });
midnightFw.calm = MIDNIGHT_CALM; // Schrift in der Mitte bleibt frei, Hauptblüten seitlich und oben
const lastRocket = new Map();
const city = skyline();
midnightEl.insertBefore(city, midnightText);
// Probelauf (Einstellungen → „Mitternacht proben“): deutlich als Probe beschriftet
const probeEl = document.createElement('div');
probeEl.className = 'mn-probe';
probeEl.hidden = true;
probeEl.innerHTML = `<span class="stamp">Probe</span><span class="mn-probe-txt">Nur zum Testen – die echte Mitternacht kommt noch<small><span class="key">Zurück</span> beendet die Probe</small></span>`;
midnightEl.append(probeEl);
const crew = new MidnightCrew(midnightEl, midnightText, (err) => logError(err, 'mitternachtsfiguren'));
midnightFw.onBurst = (x,y,color) => {
  // Höchstens sechs Lichtscheine gleichzeitig – jeder ist eine eigene große Ebene
  if (perf.eco || !state.midnight || city.getElementsByTagName('i').length >= 6) return;
  const glow = document.createElement('i');
  glow.style.cssText = `left:${x}px;top:${y}px;--burst-y:${y}px;--light:${color}`;
  glow.onanimationend = () => glow.remove();
  city.append(glow);
};

/** Dunkle Stadtsilhouette am unteren Rand – die Raketen steigen dahinter auf. */
function skyline() {
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let x = 0;
  let d = '';
  let lights = '';
  while (x < 1920) {
    const w = 50 + r() * 110;
    const h = 50 + r() * (r() < 0.15 ? 210 : 120);
    d += `M${x.toFixed(0)} 1080V${(1080 - h).toFixed(0)}H${(x + w).toFixed(0)}V1080Z`;
    if (r() < 0.25) d += `M${(x + w / 2 - 3).toFixed(0)} ${(1080 - h).toFixed(0)}v-${(20 + r() * 40).toFixed(0)}h6V${(1080 - h).toFixed(0)}Z`; // Antenne
    for (let wy = 1080 - h + 16; wy < 1060; wy += 26) {
      for (let wx = x + 12; wx < x + w - 16; wx += 22) if (r() < 0.32) lights += `<rect x="${wx.toFixed(0)}" y="${wy.toFixed(0)}" width="9" height="12"/>`;
    }
    x += w + (r() < 0.3 ? r() * 20 : 0);
  }
  const box = document.createElement('div');
  box.className = 'skyline';
  box.innerHTML = `<svg viewBox="0 0 1920 1080" preserveAspectRatio="none"><defs><g id="riverfront"><path d="${d}" fill="#070a1c"/><g fill="#ffd68a" opacity=".8">${lights}</g></g></defs>
    <use href="#riverfront" y="-120"/>
    <rect y="960" width="1920" height="120" fill="#12172f"/>
    <use href="#riverfront" transform="translate(0 1500) scale(1 -.5)" opacity=".42"/>
    ${Array.from({length:220},()=>`<rect x="${r()*1920}" y="${960+r()*120}" width="${12+r()*68}" height="2" fill="#a5d6ff" opacity=".15"/>`).join('')}</svg>`;
  return box;
}
let lastSecond = null;
const warned = new Set();

const clock = new MidnightClock({
  enabled: state.season, // Countdown und Feuerwerk nur im Silvester-Modus
  onPhase(phase, { year, left, rehearsal, celebrateMs }) {
    state.year = year;
    const wasRehearsal = state.rehearsal;
    state.rehearsal = rehearsal;
    probeEl.hidden = !rehearsal;
    midnightEl.classList.toggle('probe', rehearsal);
    if (phase === 'final' || phase === 'celebrate') {
      wakeDisplay();
      if (wasRehearsal && !rehearsal) { midnightEl.classList.remove('celebrate'); lastSecond = null; midnightFw.intensity = 0; } // echte Mitternacht löst die Probe ab
      state.midnight = phase;
      reactions.clear();
      state.shell?.pause('midnight');
      midnightEl.hidden = false;
      midnightFw.start();
      if (phase === 'celebrate') {
        midnightEl.classList.add('celebrate');
        midnightText.innerHTML = celebrateHtml(year, room.connected().map((p) => p.name));
        midnightFw.intensity = perf.eco ? 1.5 : 4.5;
        const remaining = celebrateMs + left;
        if (remaining > 6500) setTimeout(() => {
          if (state.midnight !== 'celebrate') return;
          midnightFw.intensity = 0;
          for (let i=0;i<7;i++) midnightFw.launch(180+260*i, i%2 ? '#ffca55' : '#ffebbe', i%2 ? 'ring' : 'willow');
        }, remaining-5000);
        // Eröffnungssalve: Fächer über die ganze Breite, danach Zufall
        for (let i = 0; i < 9; i++) setTimeout(() => midnightFw.launch(1920 * (0.08 + (i / 8) * 0.84), null, ['peony', 'chrysanthemum', 'ring', 'willow', 'crossette', 'willow', 'ring', 'chrysanthemum', 'peony'][i]), i * 110);
        setTimeout(() => { for (let i = 0; i < 4; i++) setTimeout(() => midnightFw.launch(null, '#ffc46b', 'palm'), i * 200); }, 1800);
      }
      syncMusic();
      syncAll();
      crew.show(room.players); // zuletzt und ohne Folgen für alles davor; auch wessen Handy gerade schläft, feiert mit
    } else if (state.midnight) {
      state.midnight = false;
      midnightEl.hidden = true;
      crew.hide();
      midnightEl.classList.remove('celebrate');
      midnightFw.stop();
      lastRocket.clear();
      city.querySelectorAll('i').forEach(el => el.remove());
      midnightFw.intensity = 0;
      lastSecond = null;
      if (wasRehearsal) {
        // Probe vorbei: alles wie vorher, kein „Frohes Neues“-Halt und kein Nachfeuerwerk. Ein Spiel, das trotzdem
        // während der Probe gestartet wurde (verspätete Nachricht), stünde sonst für immer im Pausengrund 'midnight'.
        if (state.shell?.pauseReasons.has('midnight')) state.shell.resume('midnight');
        render();
        syncAll();
        return;
      }
      if (state.shell) {
        // Nicht von selbst weiterspielen – alle sind noch draußen beim Anstoßen
        state.newYearHold = true;
        state.shell.pause('leader');
        state.shell.resume('midnight');
      }
      // Party-Mix auf dem Ergebnis: nicht von selbst losspielen, alle sind noch draußen
      if (state.mode === 'results' && state.mix) {
        state.mixHold = true;
        clearMixTimer();
      }
      // Noch eine Weile sanftes Feuerwerk im Hintergrund
      if (state.mode !== 'game') bgFireworks.intensity = 1.4;
      setTimeout(() => { if (state.mode === 'lobby') bgFireworks.intensity = 0.35; }, 10 * 60_000);
      render();
      syncAll();
    }
  },
  onTick({ now, left, year, phase, show }) {
    const d = new Date(now);
    state.leftToMidnight = left;
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    document.getElementById('clock-time').textContent = hm;
    const newYearsDay = d.getMonth() === 0 && d.getDate() === 1 && phase === 'normal';
    if (newYearsDay !== state.newYearsDay) {
      state.newYearsDay = newYearsDay;
      if (state.mode === 'lobby') render();
    }
    // Saison gerade zu Ende (2. Januar 0:00 im Modus „Automatisch“)? Nicht bis zur nächsten Minute warten.
    const seasonOn = state.season && seasonNow(now);
    if (seasonOn !== state.season) setTimeout(refreshSeason, 0);
    const cl = document.getElementById('clock-left');
    cl.textContent = !seasonOn ? ''
      : newYearsDay ? `Frohes ${d.getFullYear()}!`
      : left > 0 ? `noch ${formatLeft(left)} bis ${year}` : '';
    // Kurzform für die Spiel-Kopfleiste (dort ist weniger Platz): Rakete + „11 Tage“ bzw. „20:34“
    cl.dataset.short = !seasonOn || newYearsDay ? '' : left > 0 ? formatLeft(left) : '';
    syncStageClock();
    // Vorwarnungen vor Mitternacht
    if (seasonOn && left > 0) {
      for (const [min, text] of [[10, 'Noch 10 Minuten bis Mitternacht!'], [3, 'Noch 3 Minuten – Sekt bereitstellen!']]) {
        const key = `${year}-${min}`;
        if (left <= min * 60_000 && left > (min * 60_000 - 5000) && !warned.has(key)) {
          warned.add(key);
          toast(`${icon('clock')} ${text}`);
          net.broadcast({ type: 'event', event: 'toast', text });
        }
      }
    }
    if (show.phase === 'final') {
      const s = Math.ceil(show.left / 1000);
      if (s !== lastSecond) {
        lastSecond = s;
        midnightText.innerHTML = countdownHtml(s, show.left, { year, rehearsal: show.rehearsal });
        // Funkenregen zur Einstimmung in den letzten Sekunden
        if (s <= 5 && s > 0) midnightFw.launch(1920 * (s % 2 ? 0.2 : 0.8), '#ffc46b', s <= 2 ? 'willow' : 'crackle');
        if (s <= 10) {
          sound.bigTick();
          net.broadcast({ type: 'event', event: 'countdown', s });
        } else sound.tick();
      }
    }
  },
});


// Uhr des TV mit den Handys abgleichen (TV-Uhren gehen manchmal falsch)
setInterval(() => {
  const active = room.connected().map((p) => deviceOffset(clockOffsets.get(p.device))).filter((o) => o !== undefined);
  // Weniger als zwei Handys (z. B. alle gesperrt um 23:59) oder uneinig: letzte Korrektur behalten statt
  // zurückspringen. Während Countdown und Feier nie verstellen (sonst springt die Phase zurück).
  if (clock.phase !== 'normal') return;
  clock.setCorrection(clockCorrection(active, clock.correction ?? 0));
}, 5000);

// Saison neu prüfen (App läuft evtl. tagelang)
function refreshSeason() {
  const season = seasonNow(clock.now());
  clock.enabled = season;
  if (season !== state.season) {
    state.season = season;
    applySeason();
    render();
  }
  clock.tick();
}
setInterval(refreshSeason, 60_000);

function applySeason() {
  setAvatarFestive(state.season);
  document.documentElement.classList.toggle('season', state.season); // Silvester-Schicht (web/shared/theme.css)
  syncBgFireworks();
  document.getElementById('brand-name').textContent = state.season ? 'Silvester-Arena' : 'Party-Arena';
  document.title = state.season ? 'Silvester-Arena' : 'Party-Arena';
}

// ---- Start ----------------------------------------------------------------------------------
initDebug(() => ({
  modus: state.mode,
  grafik: perf.describe(),
  raster: `${Math.round(innerWidth * devicePixelRatio)}×${Math.round(innerHeight * devicePixelRatio)} Gerätepixel`,
  spiel: state.gameDef?.id ?? '-',
  pause: state.shell ? [...state.shell.pauseReasons].join(',') || '-' : '-',
  musik: (({ want, playing, voices, ctx }) => `${playing ?? '–'} (soll ${want ?? 'Stille'}) · ${voices} Stimmen · ${ctx}`)(music.info),
  plätze: room.players.map((p) => `${p.name}${p.connected ? '' : '(weg)'}`).join(', '),
  uhrkorrektur: `${clock.correction ?? 0} ms`,
  url: state.phoneUrl,
}));

function refreshInfo() {
  fetch('/api/info')
    .then((r) => r.json())
    .then((info) => {
      perf.setBuild(info.build); // App-Update → gemerkte Grafik-Stufe verfällt
      if (info.phoneUrl !== state.phoneUrl) {
        state.phoneUrl = info.phoneUrl;
        render();
      }
    })
    .catch(() => {
      if (!state.phoneUrl) {
        state.phoneUrl = `${location.protocol}//${location.host}/`;
        render();
      }
    });
}
refreshInfo();
setInterval(refreshInfo, 30_000); // IP kann sich ändern (DHCP)
for (const ev of ['online', 'arena-network']) addEventListener(ev, refreshInfo); // 'arena-network': App meldet WLAN-/IP-Wechsel

// ---- App im Hintergrund (Home-Taste, anderer Eingang) ----------------------------------------
// Bilder stehen dann, die Spieluhr liefe aber weiter (Zeitlimits, Züge) → Spiel anhalten. Zurück am TV
// geht es nicht von selbst weiter, sondern in die normale Pause (Spielleitung oder OK setzt fort).
// Party-Mix auf der Ergebnisseite: kein neues Spiel im Hintergrund starten.
function setBackground(on) {
  on = !!on;
  if (on === !!state.background) return;
  state.background = on;
  const shell = state.shell;
  if (on) {
    shell?.pause('background');
    if (state.mode === 'results' && state.mix && !state.mixHold) {
      state.mixHold = true;
      clearMixTimer();
      render();
      syncAll();
    }
  } else if (shell?.pauseReasons.has('background')) {
    shell.pause('leader');
    shell.resume('background');
  }
}
{
  const audioBackground = globalThis.__arenaBackground; // audio.js: AudioContext anhalten
  globalThis.__arenaBackground = (on) => {
    audioBackground?.(on);
    setBackground(on);
  };
  // Android: Zurück-Nachfrage („Arena schließen?“) offen → laufendes Spiel anhalten
  globalThis.__arenaPause = () => {
    if (state.mode !== 'game' || !state.shell || state.midnight || leaderHeld()) return;
    state.shell.pause('leader');
    syncAll();
  };
  document.addEventListener('visibilitychange', () => setBackground(document.visibilityState === 'hidden'));
  setBackground(document.visibilityState === 'hidden'); // Seite lädt evtl. schon im Hintergrund neu
}

// ---- Fernbedienung: OK = weiter bzw. Pause/Menü, Play/Pause = Pause, Menü-Taste = Ton ----
// Notfall-Spielleitung: In der Lobby öffnet OK ein kleines Menü (Party-Mix starten / Spiel wählen), im Spiel
// trägt das Pausenschild „Weiter · Überspringen · Spiel beenden“ – beides mit dem Steuerkreuz wählbar.
// Jeder mit der Fernbedienung darf das (ist ein Wohnzimmer); die Handys bekommen den Stand wie bei der Spielleitung.
const REMOTE_IDLE_MS = 30_000; // Lobby-Menü bzw. Spielwahl schließt sich ohne Tastendruck von selbst
const KEY_DIRS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', 21: 'left', 22: 'right', 19: 'up', 20: 'down' };

/** Spiele, die mit der aktuellen Spielerzahl gehen (für „Spiel wählen“). */
function playableGames() {
  const n = room.active().length; // wer aussetzt, zählt nicht mit (wie am Handy)
  return GAMES.filter((g) => n >= g.minPlayers && n <= g.maxPlayers);
}

/** Einträge des Lobby-Menüs (off = gerade nicht möglich, sub = kleine Erklärung). */
function lobbyMenuItems() {
  const n = room.active().length; // nur aktive Plätze – wer aussetzt, blockiert nichts
  const mixOk = n > 0 && planMix(GAMES, n, 1, Math.random, mixPick()).length > 0;
  const nobody = room.connected().length ? 'Gerade setzen alle aus' : 'Erst mit dem Handy beitreten';
  return [
    { id: 'mix', icon: 'party', label: 'Party-Mix starten', sub: !n ? nobody : mixOk ? `${remoteMixCount()} kurze Spiele, dann Siegerehrung` : 'Kein Mix-Spiel passt zur Spielerzahl', off: !mixOk },
    { id: 'pick', icon: 'dice', label: 'Spiel wählen', sub: !n ? nobody : 'Mit dem Steuerkreuz, OK startet', off: !playableGames().length },
  ];
}

/** So viele Spiele startet der Party-Mix von der Fernbedienung (wie zuletzt am Handy gewählt, sonst 5). */
function remoteMixCount() {
  return mixLast.count;
}

/** Fernbedienungs-Zustand der Lobby zurücksetzen (Menü zu, Spielwahl beendet). @returns {boolean} war etwas offen */
function closeRemote({ keepSelection = false } = {}) {
  const was = !!(state.remote || state.pick);
  clearTimeout(remoteTimer);
  state.remote = null;
  if (state.pick && !keepSelection) {
    lastPick = state.selection;
    state.selection = null;
  }
  state.pick = false;
  renderRemote();
  return was;
}

/** Ohne Tastendruck schließt sich Menü bzw. Spielwahl nach einer Weile (niemand bleibt im Menü hängen). */
function touchRemote() {
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(() => {
    if (!(state.remote || state.pick)) return;
    closeRemote(); // auch außerhalb der Lobby aufräumen – sonst stünde das Menü bei der Rückkehr ohne Zeitlimit da
    if (state.mode !== 'lobby') return;
    render();
    syncAll();
  }, REMOTE_IDLE_MS);
}

/** Kleines Papiermenü über der Lobby (nur sichtbar, solange es offen ist). */
function renderRemote() {
  const remoteEl = remoteBox();
  const open = state.mode === 'lobby' && !!state.remote;
  remoteEl.hidden = !open;
  if (!open) {
    remoteEl.innerHTML = '';
    return;
  }
  const items = lobbyMenuItems();
  remoteEl.innerHTML = `<div class="rm-box paper"><span class="tape top"></span>
    <div class="rm-head">${icon('tv', { cls: 'rm-ic' })}<div><div class="rm-title">Fernbedienung</div><div class="rm-sub">Was soll losgehen?</div></div></div>
    <div class="rm-items col">${items.map((it, i) => remoteBtn(it, i === state.remote.focus)).join('')}</div>
    ${remoteKeys(items[state.remote.focus]?.off ? '' : items[state.remote.focus]?.label, 'Menü schließen')}
  </div>`;
}

/** Spielwahl per Steuerkreuz: nächster spielbarer Zettel in Richtung dir (links/rechts der Reihe nach). */
function movePick(dir) {
  const ids = playableGames().map((g) => g.id);
  if (!ids.length) return;
  let next = null;
  const i = ids.indexOf(state.selection);
  if (dir === 'left' || dir === 'right') next = ids[(i + (dir === 'right' ? 1 : -1) + ids.length) % ids.length];
  else {
    // hoch/runter: nächster Zettel in der Reihe darüber bzw. darunter (nach Lage am Bildschirm)
    const pills = [...screen.querySelectorAll('.game-pills .gp[data-id]')].filter((el) => ids.includes(el.dataset.id));
    const cur = pills.find((el) => el.dataset.id === state.selection)?.getBoundingClientRect();
    if (cur) {
      const cx = cur.left + cur.width / 2;
      const cy = cur.top + cur.height / 2;
      let best = Infinity;
      for (const el of pills) {
        const r = el.getBoundingClientRect();
        const dy = r.top + r.height / 2 - cy;
        if (dir === 'down' ? dy < cur.height / 2 : dy > -cur.height / 2) continue;
        const score = Math.abs(dy) + 2 * Math.abs(r.left + r.width / 2 - cx);
        if (score < best) { best = score; next = el.dataset.id; }
      }
    }
  }
  if (!next || next === state.selection) return;
  state.selection = next;
  render();
  syncAll(); // Handys sehen die Auswahl wie bei der Spielleitung
}

/** OK im Lobby-Menü. */
function activateLobbyMenu() {
  const it = lobbyMenuItems()[state.remote.focus];
  if (!it || it.off) return toast(`${icon('phone')} ${esc(it?.sub ?? 'Geht gerade nicht')}`);
  if (it.id === 'mix') {
    closeRemote();
    startMix(mixLast.count, mixLast);
    if (state.mode === 'lobby') { render(); syncAll(); }
    return;
  }
  // Spiel wählen: Auswahl-Ansicht mit dem gerade bzw. zuletzt angesehenen Spiel, sofern es noch passt, sonst dem ersten
  const ids = playableGames().map((g) => g.id);
  state.remote = null;
  state.pick = true;
  state.page = null;
  state.fame = false;
  if (!ids.includes(state.selection)) state.selection = ids.includes(lastPick) ? lastPick : ids[0];
  touchRemote();
  renderRemote();
  render();
  syncAll();
}

/** OK in der Spielwahl: das angesehene Spiel mit den Einstellungen des Abends (sonst Standard) starten. */
function startPicked() {
  const def = gameById(state.selection);
  if (!def || !playableGames().includes(def)) return toast(`${icon('lock')} Das Spiel passt gerade nicht zur Spielerzahl`);
  closeRemote({ keepSelection: true });
  if (!startGame(def.id, remoteOptions(def.id))) { render(); syncAll(); }
}

/** Einstellungen, mit denen die Fernbedienung ein Spiel startet: heute gewählte, sonst Standard. */
function remoteOptions(id) {
  return { ...(state.gameOpts[id] ?? {}) };
}

/** Einträge auf dem Pausenschild. */
function pauseItems() {
  const shell = state.shell;
  if (state.pauseConfirm) {
    return [
      { id: 'yes', icon: 'stop', label: state.mix ? 'Ja, Mix beenden' : 'Ja, beenden', sub: state.mix ? (room.players.some((x) => x.total > 0) ? 'weiter zur Siegerehrung' : 'zurück zur Lobby') : 'ohne Wertung zur Lobby', danger: true },
      { id: 'no', icon: 'close', label: 'Nein', sub: 'zurück zur Pause' },
    ];
  }
  const r = shell.pauseReasons;
  const waiting = r.has('players') || r.has('background');
  return [
    { id: 'resume', icon: 'play', label: 'Weiter', sub: r.has('players') ? 'wartet auf Mitspieler' : '', off: waiting || !(r.has('leader') || r.has('rules')) },
    state.mix
      ? { id: 'skip', icon: 'skip', label: 'Überspringen', sub: room.active().length ? 'nächstes Mix-Spiel' : 'erst jemand zurück', off: !room.active().length }
      : { id: 'skip', icon: 'skip', label: 'Überspringen', sub: shell.inIntro ? 'gleich los' : 'Runde oder Zug', off: waiting || !shell.canSkip },
    { id: 'end', icon: 'stop', label: state.mix ? 'Mix beenden' : 'Spiel beenden', sub: 'fragt noch mal nach', danger: true },
  ];
}

/** Pausenschild-Menü neu zeichnen (nur die Knopfreihe – das Schild selbst bleibt stehen). */
function renderPauseMenu() {
  const box = pauseEl.querySelector('.pb-remote');
  if (!box || !state.shell) return;
  const items = pauseItems();
  state.pauseFocus = Math.min(state.pauseFocus ?? 0, items.length - 1);
  const html = `${state.pauseConfirm ? `<div class="rm-ask">${state.mix ? 'Party-Mix wirklich beenden?' : 'Spiel wirklich beenden?'}</div>` : `<div class="rm-ask small">${icon('tv', { cls: 'rb-ic' })} Fernbedienung</div>`}
    <div class="rm-items row">${items.map((it, i) => remoteBtn(it, i === state.pauseFocus)).join('')}</div>
    ${remoteKeys(items[state.pauseFocus]?.off ? '' : items[state.pauseFocus]?.label, state.pauseConfirm ? 'zurück zur Pause' : '')}`;
  if (box.dataset.v !== html) {
    box.dataset.v = html;
    box.innerHTML = html;
  }
}

/** OK auf dem Pausenschild. */
function activatePause() {
  const shell = state.shell;
  const it = pauseItems()[state.pauseFocus ?? 0];
  if (!shell || !it) return;
  if (it.off) {
    if (it.id === 'skip' && state.mix) return toast(noActiveText());
    if (shell.pauseReasons.has('players')) return toast(`${icon('pause')} Das Spiel wartet auf Mitspieler – Handy entsperren`);
    return toast(`${icon('lock')} Geht gerade nicht`);
  }
  if (it.id === 'resume') {
    resumeLeader();
    return syncAll();
  }
  if (it.id === 'end') {
    state.pauseConfirm = true;
    state.pauseFocus = 1; // „Nein“ – ein versehentliches OK beendet nichts
    return renderPauseMenu();
  }
  if (it.id === 'no') {
    state.pauseConfirm = false;
    state.pauseFocus = 2;
    return renderPauseMenu();
  }
  if (it.id === 'yes') {
    state.pauseConfirm = false;
    toast(`${icon('stop')} Per Fernbedienung beendet`);
    return abortGame(state.mix ? 'finale' : undefined);
  }
  if (it.id === 'skip') {
    if (state.mix) return abortGame('next');
    // Einzelspiel: Pause aufheben und Runde bzw. Zug überspringen
    resumeLeader();
    state.lastSkipAt = 0;
    if (skipStep()) toast(`${icon('skip')} Übersprungen`);
    return syncAll();
  }
}

let lastRemoteAction = 0;
addEventListener('keydown', (e) => {
  sound.unlock();
  if (e.repeat) return;
  const ok = e.key === 'Enter' || e.key === ' ' || e.keyCode === 23;
  const playPause = ['MediaPlayPause', 'MediaPlay', 'MediaPause'].includes(e.key);
  const back = ['Escape', 'Backspace', 'GoBack', 'BrowserBack'].includes(e.key);
  const dir = KEY_DIRS[e.key] ?? KEY_DIRS[e.keyCode];
  if (e.key === 'ContextMenu' || e.key === 'm' || e.key === 'M') {
    sound.setMuted(!sound.muted);
    toast(sound.muted ? `${icon('mute')} Ton aus` : `${icon('sound')} Ton an`);
    return syncAll();
  }
  if (back) {
    if (pageBack()) e.preventDefault();
    return;
  }
  if (state.midnight) return;
  if (votes.active) { if (ok) toast(`${icon('tv')} Zurück auf der Fernbedienung bricht die Abstimmung ab`); return; }
  if (dir) return remoteMove(dir, e);
  if (!(ok || playPause)) return;
  // Doppeldruck abfangen (sonst startet OK das nächste Spiel und pausiert es gleich wieder)
  const now = Date.now();
  if (now - lastRemoteAction < 1200) return;
  lastRemoteAction = now;
  if (state.mode === 'lobby' && ok && (state.fame || state.page != null)) closePages();
  else if (state.mode === 'lobby' && ok) {
    if (state.remote) activateLobbyMenu();
    else if (state.pick) startPicked();
    else {
      state.remote = { focus: 0 };
      touchRemote();
      renderRemote();
    }
  }
  else if (state.mode === 'results' && ok) { if (!leaveResultsShow()) continueFromResults(); }
  else if (state.mode === 'finale' && ok) { if (!finaleLocked()) toLobby(); }
  else if (state.mode === 'game' && ok && !state.shell?.pauseReasons.has('plan') && planJustEnded(now)) return; // OK galt noch dem Spielplan
  else if (state.mode === 'game' && state.shell?.inIntro && ok && !state.shell.pauseReasons.size) state.shell.skip();
  else if (state.mode === 'game' && state.shell) {
    const reasons = state.shell.pauseReasons;
    // Pausenschild mit Menü sichtbar: OK wählt den Knopf im Fokus (am Anfang „Weiter“)
    if (ok && !pauseEl.hidden) return activatePause();
    if (reasons.has('plan')) return endMixPlan(); // Spielplan des Mix: OK legt sofort los
    if (reasons.has('leader') || reasons.has('rules')) resumeLeader();
    else if (reasons.size) return toast(`${icon('pause')} Das Spiel wartet auf Mitspieler – Handy entsperren`);
    else state.shell.pause('leader');
    syncAll();
  }
});

/** Steuerkreuz: Fokus im Lobby-Menü, in der Spielwahl bzw. auf dem Pausenschild bewegen (ohne Doppeldruck-Sperre). */
function remoteMove(dir, e) {
  // Ruhmeshalle offen: ◀ ▶ blättert zwischen „Gemeinsam“ und „Allein-Rekorde“ (hält die Seite offen)
  if (state.mode === 'lobby' && state.fame && (dir === 'left' || dir === 'right')) {
    if (fame.flip(dir === 'left' ? -1 : 1)) state.pageAt = Date.now();
    e?.preventDefault?.();
    return;
  }
  if (state.mode === 'lobby' && state.remote) {
    const n = lobbyMenuItems().length;
    if (dir === 'up' || dir === 'left') state.remote.focus = (state.remote.focus + n - 1) % n;
    else state.remote.focus = (state.remote.focus + 1) % n;
    touchRemote();
    renderRemote();
  } else if (state.mode === 'lobby' && state.pick) {
    touchRemote();
    movePick(dir);
  } else if (state.mode === 'game' && state.shell && !pauseEl.hidden) {
    const n = pauseItems().length;
    if (dir === 'left' || dir === 'up') state.pauseFocus = ((state.pauseFocus ?? 0) + n - 1) % n;
    else state.pauseFocus = ((state.pauseFocus ?? 0) + 1) % n;
    renderPauseMenu();
  } else return;
  e?.preventDefault();
}

/** Zurück: Rückfrage, Menü, Spielwahl, Spielplan bzw. Regelkarte schließen. @returns {boolean} ob etwas geschlossen wurde */
function remoteBack() {
  if (votes.active) { votes.cancel('remote'); return true; } // Abstimmung abbrechen (zurück zur Lobby)
  if (state.mode === 'game' && state.pauseConfirm && !pauseEl.hidden) {
    state.pauseConfirm = false;
    state.pauseFocus = 2;
    renderPauseMenu();
    return true;
  }
  if (state.mode === 'game' && state.shell) {
    const reasons = state.shell.pauseReasons;
    // Spielplan des Mix: weg damit, das erste Spiel legt los (wie OK)
    if (reasons.has('plan')) {
      endMixPlan();
      return true;
    }
    // Regeln am TV (auf Wunsch der Leitung): Karte zu, weiter geht’s – sonst bliebe nur „Arena schließen?“
    if (reasons.has('rules') && pauseEl.hidden) {
      resumeLeader();
      syncAll();
      return true;
    }
  }
  // Spielwahl: Zurück führt ins Menü, Fokus wieder auf „Spiel wählen“ (Position bleibt erhalten)
  if (state.mode === 'lobby' && state.pick) {
    closeRemote();
    state.remote = { focus: 1 };
    touchRemote();
    renderRemote();
    render();
    syncAll();
    return true;
  }
  if (state.mode === 'lobby' && closeRemote()) {
    render();
    syncAll();
    return true;
  }
  return false;
}

// Ein Druck auf Zurück kann zweimal ankommen (keydown in der Seite und __arenaBack der App) – nur einmal schließen,
// und beide Wege bekommen dieselbe Antwort (sonst fragt die App nach dem Schließen noch „Arena schließen?“).
const BACK_ECHO_MS = 400;
let lastBack = { at: -Infinity, done: false };
/** Zurück-Taste für die Seite. @returns {boolean} ob sie hier verbraucht wurde */
function pageBack() {
  const now = performance.now();
  if (now - lastBack.at < BACK_ECHO_MS) return lastBack.done;
  let done;
  if (state.midnight) {
    // Probe: Zurück beendet sie (die echte Mitternacht lässt sich nicht wegdrücken)
    done = !!state.rehearsal;
    if (done) clock.stopRehearsal();
  } else done = remoteBack();
  lastBack = { at: now, done };
  return done;
}
// Android-App: Zurück-Taste fragt erst die Seite (true = hier verbraucht, keine „Arena schließen?“-Nachfrage).
// deadline (Uhrzeit in ms): Kommt der Aufruf später an (Seite hing), hat die App schon selbst „Arena schließen?“ gezeigt –
// dann nichts mehr schließen (sonst schließt zusätzlich ein Menü bzw. endet die Probe).
globalThis.__arenaBack = (deadline) => {
  if (Number(deadline) > 0 && Date.now() > Number(deadline)) return performance.now() - lastBack.at < BACK_ECHO_MS ? lastBack.done : false;
  return pageBack();
};
addEventListener('pointerdown', () => sound.unlock());

applySeason();
render();

// Test-Haken (nur mit ?debug=1): laufendes Spiel sofort mit Sitz-Reihenfolge als Platzierung beenden.
if (new URLSearchParams(location.search).has('debug')) {
  showPerfBadge(app); // kleine FPS-/Stufen-Anzeige in der Ecke (auch in der Lobby)
  window.__perf = perf;
  window.__arena = {
    // places (optional): Platz je Sitz, z. B. [1, 1, 3, 4] für einen Gleichstand; award: eigene Auszeichnung
    finishGame(places, award, labels) {
      if (state.mode !== 'game') return false;
      const ids = state.shell.playerIds;
      // award: eine Auszeichnung (Felder überschreiben den Testsieger) oder eine Liste [{id, icon, title, text}]
      const list = Array.isArray(award) ? award : [{ id: ids[0], icon: 'star', title: 'Testsieger', text: 'hat den Test gewonnen', ...award }];
      endGame(ids.map((id, i) => ({ id, place: places?.[i] ?? i + 1, scoreLabel: labels?.[i] ?? 'Test' })), undefined, list);
      return true;
    },
    get mode() { return state.mode; },
    get ceremony() { return state.mode === 'results' && !document.querySelector('.results')?.classList.contains('replay'); }, // Ehrung läuft noch
    get secret() { return secretLeft() > 0; }, // die Handys verraten noch nichts
    get music() { return music.info; },
    get mixHold() { return state.mixHold; },
    get finaleReady() { return state.mode === 'finale' && Date.now() >= (state.finaleReadyAt ?? 0); }, // „Zurück zur Lobby“ wirkt
    get mixPlan() { return state.mix?.plan.map((e) => e.game) ?? null; },
    get mixEntries() { return state.mix?.plan ?? null; }, // mit Optionen (Ton, Länge)
    get bubbles() { return reactions.count; },
    // Störungstests (e2e/chaos-kit.mjs)
    get booked() { return state.booked ?? 0; },
    get game() { return state.mode === 'game' ? state.gameDef?.id ?? null : null; },
    get gameOptions() { return state.mode === 'game' ? state.gameOptions ?? null : null; },
    get pause() { return state.shell ? [...state.shell.pauseReasons] : []; },
    get intro() { return !!state.shell?.inIntro; },
    get clock() { return state.shell?.clock.now() ?? null; },
    get pauseStart() { return state.shell?.clock.pauseStart ?? null; }, // gleich geblieben = durchgehend pausiert
    get shellPlayers() { return state.shell?.playerIds ?? []; },
    get midnight() { return state.midnight; },
    get rehearsal() { return state.rehearsal; },
    get remote() { return !!(state.remote || state.pick); }, // Fernbedienungs-Menü bzw. Spielwahl offen
    get fwIntensity() { return midnightFw.intensity; }, // Mitternachts-Feuerwerk
    get leaderAsk() { return room.leaderAsk; },
    get players() { return room.players.map((p) => ({ id: p.id, name: p.name, total: p.total, connected: p.connected, leader: room.leader?.id === p.id })); },
    get results() { return state.results; },
    get instance() { return state.shell?.game ?? null; }, // laufende Spielinstanz (Bots zielen z. B. beim Minigolf)
    /** Welche Ansicht bekäme dieser Platz jetzt? (fängt die Sendung ab, ohne sie zu schicken) */
    peek(name) {
      const p = room.players.find((x) => x.name === name);
      if (!p?.connected) return null;
      let out = null;
      net.send = (to, data) => { if (data?.type === 'view') out = { view: data.view, round: data.round ?? null, kind: data.kind ?? null }; };
      try { syncPlayer(p.id); } finally { delete net.send; }
      return out;
    },
  };
}

// Wurde der TV mitten im Party-Mix neu gestartet? Kurz Bescheid geben (Punkte sind gespeichert).
try {
  if (freshEvening) {
    clearKeepsakes();
    localStorage.removeItem(MIX_KEY);
    localStorage.removeItem(RULES_KEY);
    localStorage.removeItem(EVENING_KEY);
    state.gameOpts = {};
    state.playedGames = {};
    saveAwards();
    setTimeout(() => toast(`${icon('star')} Neuer Abend – die Plätze vom letzten Mal sind frei.`), 1500);
  } else if (localStorage.getItem(MIX_KEY)) {
    localStorage.removeItem(MIX_KEY);
    setTimeout(() => toast('Der Party-Mix ist durch einen Neustart abgebrochen – eure Abendpunkte sind aber gespeichert.'), 1500);
  }
} catch { /* egal */ }

window.__arenaBooted = true; // Start-Check in tv/index.html wartet darauf
