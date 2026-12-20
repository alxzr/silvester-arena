import { gallery, showGallery } from './gallery.js';
import { badge } from '../shared/art.js';
import { icon } from '../shared/icons.js';
// TV-Seite: Sitzplätze, Lobby, Spielablauf, Abendwertung, Mitternacht.
import { HostConnection } from '../shared/net.js';
import { Room, STALE_ROOM_MS, sanitizeAvatar } from '../core/room.js';
import { GameShell } from '../core/shell.js';
import { GAMES, gameById } from '../games/tv-registry.js';
import { WordStore } from './words-store.js';
import { CELEBRATE_MS, MidnightClock, formatLeft, clockCorrection, isSilvesterSeason, setSeasonMode, addOffsetSample, deviceOffset } from './midnight.js';
import { Fireworks } from './fireworks.js';
import { sound, setMusicHook } from './sound.js';
import { audio } from './audio.js';
import { MusicDirector, GAME_MOODS, MOODS } from './music.js';
import { esc } from './dom.js';
import { renderLobby, renderResults, renderFinale, stopScreenFx, drawQr, shortUrl, offlineTv } from './screens.js';
import { Mix, planMix, cleanMixOff, MIX_LABELS, mixWinners } from '../core/mix.js';
import { collect, dropUniversal } from '../core/highlights.js';
import { initDebug, logError } from './debug.js';
import { perf, showPerfBadge } from './perf.js';
import { setAvatarFestive, avatarThumb, avatarHtml } from './avatar.js';
import { ReactionHub } from './reactions.js';
import { FameHall } from './fame-page.js';
import { optionsKey } from './fame.js';
import { REACT_GAP_MS } from '../core/reactions.js';


const ROOM_KEY = 'silvester-arena.room';
const AWARDS_KEY = 'silvester-arena.awards';
const MIX_KEY = 'silvester-arena.mix';
const WIFI_KEY = 'silvester-arena.wifi';
const RULES_KEY = 'silvester-arena.rules'; // Spiele, deren Regeln heute Abend schon gezeigt wurden
const MIX_OFF_KEY = 'silvester-arena.mixOff'; // für den Party-Mix abgewählte Spiele
const RULES_MS = 12000;
const GRACE_MS = 6000; // so lange darf ein Handy weg sein, bevor es als getrennt gilt
const ZOMBIE_MS = 12000; // kein Herzschlag mehr → getrennt
const MIX_NEXT_MS = 20000; // Party-Mix: nach so langer Ergebnisanzeige geht es automatisch weiter
const MIX_WAIT_MAX_MS = 45000; // so lange wartet der Mix höchstens auf Fehlende, dann geht es ohne sie weiter
const SKIP_GAP_MS = 600; // „Überspringen“ höchstens alle 0,6 s, auch nicht direkt nach Spielbeginn (Doppeltipp)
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

// Silvester-Modus: 'auto' (26.12.–1.1.), 'on' oder 'off' – wählbar von der Spielleitung
let seasonMode = 'auto';
try {
  const saved = localStorage.getItem('arena.season');
  if (['auto', 'on', 'off'].includes(saved)) seasonMode = saved;
} catch { /* Standardwert */ }
setSeasonMode(seasonMode); // auch die Spiele (Silvester-Inhalte) richten sich danach
const seasonNow = (now) => isSilvesterSeason(now, undefined, seasonMode);
let dimTimer;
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
// Ergebnis, Ruhmeshalle und Galerie haben viel Text direkt auf dem Tisch (Titel, Stempel, Namen) – dort
// liefe es durch die Schrift; Lobby und Siegerehrung tragen ihren Text auf Papier, das das Feuerwerk verdeckt.
function syncBgFireworks() {
  const busy = state.mode === 'results' || (state.mode === 'lobby' && (state.fame || (state.page != null && gallery.length > 0)));
  if (perf.eco || !state.season || busy) bgFireworks.stop();
  else bgFireworks.start();
}
// Automatische Grafik-Stufe (web/tv/perf.js) ab Stufe 1: wie „Effekte reduzieren“
perf.onChange(() => {
  document.body.classList.toggle('eco', perf.eco);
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
  season: seasonNow(Date.now()),
  wifi: loadWifi(), // { ssid, pass } fürs Gäste-WLAN-QR oder null
};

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
  for (const el of document.querySelectorAll('.stage-left')) {
    if (el.hidden !== !left) el.hidden = !left;
    if (el.lastChild.textContent !== left) el.lastChild.textContent = left;
  }
}
audio.onLevels(showMute);
showMute();
// Reaktionen (😂 👏 …) vom Handy – laufen neben der Spiel-Shell, auch während Pause/Regelkarte
const reactions = new ReactionHub(app, { sound, eco: () => perf.eco });
const fame = new FameHall(); // Ruhmeshalle über alle Abende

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
    return loaded;
  } catch {
    return new Room();
  }
}

function persist() {
  try { localStorage.setItem(ROOM_KEY, JSON.stringify(room)); } catch { /* voll/gesperrt */ }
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
  room.setConnected(seatId, false);
  if (state.mode === 'game' && state.shell?.hasPlayer(seatId)) {
    state.shell.playerLeft(seatId);
    if (!state.midnight) toast(`${icon('phone')} ${esc(p.name)} ist weg – Handy entsperren, dann geht’s weiter`);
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

/** Ruhmeshalle bzw. Galerie am TV schließen (zurück zur Lobby mit QR-Code). */
function closePages() {
  state.fame = false;
  state.page = null;
  render();
  syncAll();
}

/** Neuer Abend: Plätze, Punkte, Galerie, Auszeichnungen und „Regeln schon gesehen“ zurücksetzen, Ton wieder an. */
function newEvening() {
  room.clear();
  gallery.length = 0;
  state.page = null;
  state.fame = false;
  state.selection = null;
  state.awards = [];
  saveAwards();
  sound.setMuted(false);
  try { localStorage.removeItem(RULES_KEY); localStorage.removeItem(MIX_KEY); } catch { /* egal */ }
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
    // Als getrennt markiert (Handy schwieg > 12 s), aber der Socket lebt noch und es meldet sich wieder:
    // neu anmelden lassen – sonst bleibt der Platz „weg“, während das Handy weiterspielt.
    const seat = room.byDevice(device);
    if (seat && !seat.connected) net.send(device, { type: 'rejoin' });
    return;
  }
  wakeDisplay();
  if (msg.type === 'join') return onJoin(device, msg.name, !!msg.asNew);
  if (msg.type === 'claim') return onClaim(device, msg.seat, !!msg.force);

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
      return syncPlayer(seat);
    }
    case 'removeWord':
      words.remove(msg.word, player.name);
      return syncPlayer(seat);
    case 'avatar':
      player.avatar = sanitizeAvatar(msg.strokes, msg.bg, msg.hat);
      persist();
      render();
      return syncPlayer(seat);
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
      if (state.mode === 'game' && !state.midnight) state.shell?.message(seat, msg);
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
        state.page = Number.isInteger(msg.page) && msg.page >= 0 && msg.page*6 < gallery.length ? msg.page : null;
        render();
        syncAll();
      }
      return;
    case 'previewGame':
      if (state.mode === 'lobby') {
        state.page = null;
        state.fame = false;
        state.selection = gameById(msg.game)?.id;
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
      if (state.mode === 'lobby') startGame(msg.game, msg.options || {});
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
      if (state.mode === 'lobby') startMix(msg.count);
      return;
    case 'finale':
      if (state.mode === 'lobby' && room.players.some((x) => x.total > 0)) showFinale();
      // Party-Mix vorzeitig beenden (Zwischenstand) → gleich zur Siegerehrung
      else if (state.mode === 'results' && state.mix) showFinale();
      return;
    case 'abortGame':
      if (state.mode !== 'game') return;
      // Im Party-Mix: nur dieses Spiel überspringen (then = 'next') oder den Mix beenden (then = 'finale')
      if (state.mix && msg.then === 'next') {
        killShell();
        toast(`${icon('skip')} Spiel übersprungen – weiter mit dem nächsten!`);
        return advanceMix();
      }
      if (state.mix && msg.then === 'finale') {
        killShell();
        return room.players.some((x) => x.total > 0) ? showFinale() : endGame(null, 'Spiel abgebrochen');
      }
      endGame(null, 'Spiel abgebrochen');
      return;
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
      if (want === state.shell.pauseReasons.has('leader')) return syncPlayer(seat);
      if (state.shell.pauseReasons.has('leader')) state.shell.resume('leader');
      else if (!state.shell.pauseReasons.size) state.shell.pause('leader');
      return syncAll();
    }
    case 'skip': {
      if (state.mode !== 'game') return;
      // Doppeltipp (Regelkarte „Los geht’s!“ oder zweimal schnell „Zug überspringen“): nur ein Schritt –
      // sonst verliert beim Minigolf auch der Nächste seinen Zug, bei Malen & Raten fällt die Auflösung weg.
      const t = Date.now();
      if (t - (state.lastSkipAt ?? 0) < SKIP_GAP_MS) return;
      if (!state.shell.inIntro && t - (state.begunAt ?? 0) < SKIP_GAP_MS) return;
      state.lastSkipAt = t;
      state.shell.skip();
      return;
    }
    case 'continue':
      // An den Bildschirm gebunden, von dem aus getippt wurde: ein Doppeltipp oder nachgeschicktes „Weiter“
      // (Funkloch) überspringt sonst die Siegerehrung, die gerade erst erschienen ist.
      if (msg.from != null && msg.from !== state.mode) return syncPlayer(seat);
      if (state.mode === 'results') continueFromResults();
      else if (state.mode === 'finale') {
        if (Date.now() < (state.finaleReadyAt ?? 0)) return syncPlayer(seat);
        toLobby();
      }
      return;
    case 'resetTotals':
      if (state.mode === 'lobby') {
        gallery.length = 0;
        state.page = null;
        room.resetTotals();
        state.awards = [];
        saveAwards();
        try { localStorage.removeItem(RULES_KEY); } catch { /* egal */ } // Regelkarten gibt es dann wieder
        persist();
        render();
        syncAll();
      }
      return;
    case 'setLeader': {
      // Abgeben kann, wer gerade leitet (die feste Leitung oder – wenn deren Handy weg ist – die Vertretung,
      // die sich dann auch selbst festsetzen darf). Nicht während eines Spiels.
      const fixed = room.get(room.leaderId);
      const allowed = room.leaderId === seat || !fixed?.connected;
      if (state.mode === 'game' || !allowed) return;
      if ((msg.seat !== seat || room.leaderId !== seat) && room.get(msg.seat)?.connected && room.setLeader(msg.seat)) {
        toast(`${icon('megaphone')} ${esc(room.get(msg.seat).name)} hat jetzt die Spielleitung`);
        render();
        syncAll();
      }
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
  if (state.mode === 'game' && state.shell?.hasPlayer(seat)) state.shell.playerReturned(seat);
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
  const me = { name: p.name, color: p.color, leader, hasAvatar: !!p.avatar };
  const ctl = leader && state.mode === 'game'
    ? { paused: state.shell?.pauseReasons.has('leader') ?? false, canSkip: state.shell?.canSkip ?? false, muted: sound.muted, mix: !!state.mix }
    : leader ? { muted: sound.muted } : null;
  // season: Silvester-Optik an (Handy zeigt „Silvester-Arena“ 🎆, sonst „Party-Arena“)
  net.send(p.device, { ...data, me, ctl, paused: pauseText(), react: reactOn(), season: state.season });
}

// ---- Handys synchronisieren ----------------------------------------------------
function syncAll() {
  persist();
  for (const p of room.players) if (p.connected) syncPlayer(p.id);
}

function syncPlayer(seat) {
  const p = room.get(seat);
  if (!p) return;
  if (state.midnight) return send(seat, { type: 'view', view: 'midnight', happy: state.midnight === 'celebrate' ? state.year : null });
  if (state.mode === 'game') {
    if (state.shell.hasPlayer(seat)) return state.shell.syncPlayer(seat);
    return send(seat, { type: 'view', view: 'spectate', game: state.gameDef.title });
  }
  if (state.mode === 'results') {
    const r = state.results.find((x) => x.id === seat);
    const mix = mixInfo();
    return send(seat, {
      type: 'view', view: 'results', game: state.gameDef.title, place: r?.place ?? null, award: r?.award ?? 0, scoreLabel: r?.scoreLabel ?? '', total: p.total,
      mix: mix && { index: mix.index, total: mix.total, next: mix.next, remaining: mix.deadline ? Math.max(0, mix.deadline - Date.now()) : 0, hold: mix.hold, blocked: mix.blocked, waiting: mix.waiting },
      highlights: state.highlights.filter((x) => x.id === seat).map((x) => ({ title: x.title, icon: x.icon })),
      away: room.players.filter((x) => !x.connected).map((x) => ({ id: x.id, name: x.name })),
      gameId: state.gameDef.id, board: room.standings().map((x) => ({ id: x.id, name: x.name, color: x.color, total: x.total, place: x.place, award: state.results.find((r) => r.id === x.id)?.award ?? 0 })), // Handy: Rangliste
    });
  }
  if (state.mode === 'finale') {
    const standings = room.standings();
    const st = standings.find((x) => x.id === seat);
    return send(seat, {
      type: 'view', view: 'finale', place: st?.place ?? null, total: p.total, count: room.players.length,
      winners: standings.filter((x) => x.place === 1).length, // > 1: geteilter Sieg
      awards: state.awards.filter((x) => x.id === seat).map((x) => ({ title: x.title, icon: x.icon })),
      board: standings.map((x) => ({ id: x.id, name: x.name, color: x.color, total: x.total, place: x.place })), // Handy: Rangliste
    });
  }
  const count = room.connected().length;
  const now = Date.now();
  send(seat, {
    type: 'view',
    view: 'lobby', pages: Math.ceil(gallery.length/6), page: state.page, fame: !!state.fame, display, seasonMode, audio: audio.levels, muted: sound.muted, selection: state.selection,
    leaderName: room.leader?.name ?? '',
    leaderId: room.leader?.id ?? null,
    myId: seat,
    // recent: erst kurz getrennt (Handy gesperrt?) → Rückfrage beim Spielstart
    players: room.players.map((x) => ({ id: x.id, name: x.name, color: x.color, connected: x.connected, recent: !x.connected && now - (x.offlineSince ?? 0) < AWAY_RECENT_MS, thumb: avatarThumb(x) })),
    games: GAMES.map((g) => ({
      id: g.id,
      title: g.title,
      blurb: g.blurb,
      options: g.options,
      playable: count >= g.minPlayers && count <= g.maxPlayers,
      reason: count < g.minPlayers ? `ab ${g.minPlayers} Spielern` : count > g.maxPlayers ? `bis ${g.maxPlayers} Spieler` : '',
    })),
    mix: GAMES.map((g) => ({
      id: g.id, label: MIX_LABELS[g.id] ?? g.title, title: g.title,
      on: !mixOff.includes(g.id), fits: count >= g.minPlayers && count <= g.maxPlayers,
    })),
    hasPoints: room.players.some((x) => x.total > 0),
    wifiSsid: state.wifi?.ssid ?? '',
    myWords: words.byAuthor(p.name),
    customCount: words.all().length,
    total: p.total,
  });
}

// ---- Spielablauf ----------------------------------------------------------------
function startGame(gameId, options) {
  const def = gameById(gameId);
  if (!def) return false;
  const players = room.connected().map((p) => ({ id: p.id, name: p.name, color: p.color, avatar: p.avatar }));
  if (players.length < def.minPlayers || players.length > def.maxPlayers) return false;
  clearMixTimer();
  const intro = rulesIntro(def);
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
      send,
      sound,
      toast,
      customWords: () => words.all(),
      isConnected: (id) => !!room.get(id)?.connected,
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
        document.body.classList.toggle('game-paused', !!reasons?.size);
        renderPause();
        syncMusic();
        syncAll();
      },
      onBegin: () => {
        state.begunAt = Date.now();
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
  const dead = state.shell;
  state.shell = null;
  dead?.destroy();
  document.body.classList.remove('game-paused');
  renderPause();
}

/** Regelkarte – nur beim ersten Mal pro Spiel und Abend. */
function rulesIntro(def) {
  if (!def.rules?.length) return null;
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
    html: rulesHtml(def),
    view: { type: 'view', view: 'rules', gameId: def.id, game: def.title, rules: def.rules },
  };
}

/** Zeichen je Regelschritt (die Regeln sind Text – ein grober Blick auf den Inhalt reicht). */
function ruleIcon(text, i) {
  const t = String(text);
  if (/schnell|zuerst|Tempo|Kombo|KNALL/i.test(t)) return 'bolt';
  if (/stimm/i.test(t)) return 'handYes';
  if (i === 0 || /Handy|tipp|zieh/i.test(t)) return 'phone';
  if (/Sekunden|Uhr|Zeit/i.test(t)) return 'clock';
  if (/Punkt|\+\d/.test(t)) return 'star';
  return 'party';
}

/** Regelkarte: links Emblem und Titel, rechts die Schritte als Zettel, unten Start-Hinweis mit Fortschritt. */
function rulesHtml(def) {
  const leader = room.leader;
  return `<div class="rules-inner">
      <div class="rules-side">
        <div class="rules-icon">${badge(def.id)}</div>
        <h1>${esc(def.title)}</h1>
        <div class="rules-label stamp">So geht’s</div>
      </div>
      <ol class="rules-steps">${def.rules.map((r, i) => `<li style="animation-delay:${0.3 + i * 0.45}s"><span class="rn">${i + 1}</span><span class="ri">${icon(ruleIcon(r, i))}</span><span class="rt">${esc(r)}</span></li>`).join('')}</ol>
      <div class="rules-foot">
        <span class="rf-ic">${icon('megaphone')}</span>
        <div class="rf-txt"><b>${leader ? `${esc(leader.name)} startet am Handy` : 'Gleich geht’s los'}</b>
          <span class="rules-hint">„Los geht’s“ am Handy oder OK drücken – sonst startet das Spiel von selbst.</span></div>
        <div class="rules-bar"><div style="animation-duration:${RULES_MS}ms"></div></div>
      </div>
    </div>`;
}

// ---- Party-Mix -------------------------------------------------------------------
function startMix(count) {
  const n = [3, 5, 7].includes(count) ? count : 5;
  const pick = mixPick();
  const plan = planMix(GAMES, room.connected().length, n, Math.random, pick);
  if (!plan.length) return toast('Von den ausgewählten Spielen passt gerade keins zur Spielerzahl.');
  state.mix = new Mix(plan, pick);
  state.mixPlayers = new Set(); // wer im Mix mitgespielt hat (Ruhmeshalle: allein ist kein Mix-Sieg)
  state.mixStart = new Map(room.players.map((p) => [p.id, p.total])); // Abendpunkte vor dem Mix
  try { localStorage.setItem(MIX_KEY, '1'); } catch { /* egal */ }
  toast(`${icon('party')} Party-Mix: ${plan.length} Spiele – los geht’s!`);
  advanceMix();
}

/** Nächstes Mix-Spiel starten; passt eins nicht mehr (Spielerzahl geändert), wird es übersprungen. */
function advanceMix() {
  const mix = state.mix;
  if (!mix) return toLobby();
  mix.adapt(GAMES, room.connected().length);
  for (let e = mix.next(); e; e = mix.next()) {
    if (startGame(e.game, e.options)) return;
    if (state.mix !== mix) return; // Start fehlgeschlagen → Mix wurde beendet
  }
  showFinale();
}

function continueFromResults() {
  // Party-Mix, aber kein Handy verbunden (alle gesperrt, z. B. nach Mitternacht): nicht den Rest des
  // Mix verwerfen und zur Siegerehrung springen – warten, bis jemand zurück ist.
  if (state.mix && room.connected().length === 0) {
    toast(`${icon('phone')} Erst ein Handy entsperren – dann geht der Party-Mix weiter`);
    return;
  }
  clearMixTimer();
  state.mixHold = false;
  if (!state.mix) return toLobby();
  state.mix.adapt(GAMES, room.connected().length);
  if (state.mix.done) return showFinale();
  advanceMix();
}

function clearMixTimer() {
  clearTimeout(state.mixTimer);
  state.mixTimer = null;
  state.mixDeadline = 0;
  state.mixBlocked = null;
}

/** Wer vom letzten Spiel gerade fehlt (dann wartet der Mix kurz). */
function mixWaitingFor() {
  return state.lastPlayers.map((id) => room.get(id)).filter((p) => p && !p.connected).map((p) => p.name);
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
    const blocked = !!state.midnight || nearMidnight || room.connected().length === 0;
    state.mixBlocked = blocked ? (room.connected().length === 0 ? 'away' : 'midnight') : null;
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
  // Vorschau mit allen Plätzen (wer kurz weg ist, kommt meist wieder – darauf wartet der Mix)
  if (state.mode === 'results') mix.adapt(GAMES, room.players.length);
  const next = mix.peek();
  const def = next && gameById(next.game);
  return {
    index: mix.index + 1,
    total: mix.total,
    next: def ? def.title : null,
    deadline: state.mixHold || state.mixBlocked ? 0 : state.mixDeadline,
    hold: state.mixHold,
    blocked: state.mixBlocked, // 'midnight' | 'away' | null

    waiting: mixWaitingFor(),
  };
}

function clearFinaleTimers() {
  for (const t of state.finaleTimers ?? []) clearTimeout(t);
  state.finaleTimers = [];
}

function showFinale() {
  clearMixTimer();
  clearFinaleTimers();
  const afterMix = !!state.mix;
  state.mix = null;
  try { localStorage.removeItem(MIX_KEY); } catch { /* egal */ }
  state.mode = 'finale';
  state.finaleWinner = false;
  wakeDisplay();
  state.results = null;
  // Erst ruhig (Podest baut sich auf), dann zum Sieg die große Salve
  bgFireworks.intensity = 0.5;
  render();
  syncAll();
  const winnerAt = Number(screen.querySelector('.finale')?.dataset.winnerAt) || 0;
  state.finaleReadyAt = Date.now() + winnerAt + FINALE_LOCK_MS; // vorher kein „Zurück zur Lobby“ (Doppeltipp)
  const timers = state.finaleTimers;
  if (afterMix && (state.mixPlayers?.size ?? 0) >= 2) {
    // Mix-Sieg: wer im Mix die meisten Abendpunkte geholt hat – nur Mitspieler des Mix
    const ids = mixWinners(room.players, state.mixStart, state.mixPlayers);
    const news = fame.recordMixWin(ids.map((id) => room.get(id)?.name).filter(Boolean));
    if (news.length) timers.push(setTimeout(() => { if (state.mode === 'finale') toast(newsToast(news)); }, winnerAt + 2500));
  }
  timers.push(setTimeout(() => {
    if (state.mode !== 'finale') return;
    state.finaleWinner = true;
    syncMusic();
    if (!audio.musicAudible) sound.fanfare(); // sonst spielt die Musik die Siegerfanfare
    bgFireworks.intensity = 2.4;
    for (let i = 0; i < 7; i++) timers.push(setTimeout(() => bgFireworks.launch(1920 * (0.12 + (i / 6) * 0.76), null, i % 2 ? 'willow' : null), i * 160));
    if (state.season && !perf.eco) timers.push(setTimeout(() => sound.boom(), 500)); // Knall nur, wenn auch Feuerwerk steigt
  }, winnerAt));
}

/** ranking: [{id, place, scoreLabel}] oder null (abgebrochen) */
function endGame(ranking, message, highlights = []) {
  const shell = state.shell;
  state.shell = null;
  shell?.destroy();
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
  if (state.mix) for (const r of ranking) state.mixPlayers?.add(r.id);
  const valid = (highlights ?? []).filter((x) => room.get(x?.id)).map((x) => ({ ...x, name: room.get(x.id).name }));
  state.highlights = collect([], dropUniversal(valid, ranking.length));
  state.awards = collect(state.awards, state.highlights);
  saveAwards();
  recordFame(ranking, valid);
  state.mode = 'results';
  wakeDisplay();
  state.mixHold = false;
  state.mixWaitSince = 0;
  if (state.mix) armMixTimer(MIX_NEXT_MS);
  bgFireworks.intensity = 1.2;
  if (!audio.musicAudible) sound.fanfare(); // sonst spielt die Musik den Ergebnis-Tusch
  persist();
  render();
  syncAll();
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
  try {
    if (state.mode === 'lobby' && state.page != null && gallery.length) return showGallery(screen, state.page);
    if (state.mode === 'lobby' && state.fame) return fame.render(screen, { room, games: GAMES });
    if (state.mode === 'lobby') renderLobby(screen, { room, phoneUrl: state.phoneUrl, popSeat, selection: state.selection, season: state.season, newYear: state.newYearsDay, wifi: state.wifi, played: state.booked ?? 0 });
    else if (state.mode === 'results') renderResults(screen, { room, gameDef: state.gameDef, results: state.results, mix: mixInfo(), highlights: state.highlights, phoneUrl: state.phoneUrl, played: state.booked ?? 0 });
    else if (state.mode === 'finale') renderFinale(screen, { room, awards: state.awards, phoneUrl: state.phoneUrl, season: state.season, played: state.booked ?? 0 });
  } catch (err) {
    logError(err, 'render');
  }
  popSeat = null;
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
    const missing = state.shell.playerIds.map((id) => room.get(id)).filter((p) => p && !p.connected).map((p) => p.name);
    return missing.length ? `Warte auf ${missing.join(', ')} …` : 'Warte auf Mitspieler …';
  }
  if (reasons.has('background')) return 'Pause – der Fernseher zeigt gerade etwas anderes';
  if (reasons.has('leader')) return state.newYearHold ? 'Frohes Neues!' : 'Pause';
  return null;
}

/** Pause als großes Papierschild: Zeichen, Grund, wer fehlt und was zu tun ist. */
function renderPause() {
  const text = pauseText();
  pauseEl.hidden = !text;
  if (!text) {
    delete pauseEl.dataset.v; // nächste Pause fliegt wieder ein
    return;
  }
  const reasons = state.shell.pauseReasons;
  // Wer fehlt, steht auch auf dem Schild, wenn die Spielleitung angehalten hat
  const missing = state.shell.playerIds.map((id) => room.get(id)).filter((p) => p && !p.connected);
  const leader = room.leader;
  const names = missing.map((p) => esc(p.name)).join(' und ');
  const why = reasons.has('leader') && !reasons.has('players') && !reasons.has('background')
    ? (state.newYearHold ? 'Erst mal anstoßen!' : `Die Spielleitung hat angehalten${missing.length ? ` – ${names} ${missing.length > 1 ? 'sind' : 'ist'} gerade weg` : ''}.`)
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
      ${qr ? `<div class="pb-qr"><div class="qr" id="qr-pause"></div><div class="u">${esc(shortUrl(state.phoneUrl))}</div></div>` : ''}</div>
    ${missing.length && leader?.connected && reasons.has('players') ? `<div class="pb-foot">${icon('megaphone')} <span>Lieber nicht warten? <b>${esc(leader.name)}</b> kann das Spiel übers Menü am Handy ${state.mix ? 'überspringen oder beenden' : 'beenden'}.</span></div>` : ''}
  </div>`;
  // Nur neu aufbauen, wenn sich etwas geändert hat (sonst läuft die Einflug-Animation erneut, der QR-Code wird neu gemalt)
  if (pauseEl.dataset.v === html) return;
  pauseEl.dataset.v = html;
  pauseEl.innerHTML = html;
  if (qr) drawQr(state.phoneUrl, 'qr-pause');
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

/** Beendetes Spiel in die Ruhmeshalle; Meilensteine und Rekorde kurz als Toast. */
function recordFame(ranking, highlights) {
  try {
    const def = state.gameDef;
    const opts = state.gameOptions ?? {};
    // Rekorde nur unter gleichen Bedingungen vergleichen (z. B. gleiche Rundenzahl)
    const players = ranking.map((r) => room.get(r.id)).filter(Boolean).map((p) => ({ id: p.id, name: p.name }));
    const news = fame.recordGame({ game: def.id, optionsKey: optionsKey(def, opts), players, ranking, highlights }).slice(0, 2);
    if (news.length) setTimeout(() => { if (state.mode === 'results') toast(newsToast(news)); }, 2500);
  } catch (err) {
    logError(err, 'ruhmeshalle');
  }
}

let toastTimer;
/** Ruhmeshallen-Neuigkeiten als Toast: Pokal-Zeichen statt der Emoji am Zeilenanfang (fame.js liefert Text fürs Handy). */
function newsToast(news) {
  return `${icon('trophy')} ${esc(news.join(' · '))}`;
}

function toast(html) {
  if (!html) return;
  const t = document.getElementById('toast');
  // Zeichen vorn, Text als ein Block daneben (bricht als Ganzes um, nicht Wort für Wort neben dem Zeichen)
  const m = /^\s*(<svg[\s\S]*?<\/svg>)\s*/.exec(html);
  t.innerHTML = m ? `${m[1]}<span>${html.slice(m[0].length)}</span>` : `<span>${html}</span>`;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
}

// ---- Uhr & Mitternacht ----------------------------------------------------------------
const midnightEl = document.getElementById('midnight');
const midnightText = document.getElementById('midnight-text');
const midnightFw = new Fireworks(document.getElementById('midnight-fireworks'), { intensity: 0, withSound: true, maxSparks: 1100 });
const lastRocket = new Map();
const city = skyline();
midnightEl.insertBefore(city, midnightText);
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
  onPhase(phase, { year, left }) {
    state.year = year;
    if (phase === 'final' || phase === 'celebrate') {
      wakeDisplay();
      state.midnight = phase;
      reactions.clear();
      state.shell?.pause('midnight');
      midnightEl.hidden = false;
      midnightFw.start();
      if (phase === 'celebrate') {
        const names = room.connected().map((p) => esc(p.name));
        const digits = [...String(year)].map((c, i) => `<span style="animation-delay:${0.35 + i * 0.12}s">${c}</span>`).join('');
        midnightEl.classList.add('celebrate');
        midnightText.innerHTML = `<div class="flash"></div><div class="happy">Frohes neues Jahr!</div><div class="year">${digits}</div>
          ${names.length ? `<div class="names">${names.join(' · ')}</div>` : ''}`;
        midnightFw.intensity = perf.eco ? 1.5 : 4.5;
        const remaining = CELEBRATE_MS + left;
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
    } else if (state.midnight) {
      state.midnight = false;
      midnightEl.hidden = true;
      midnightEl.classList.remove('celebrate');
      midnightFw.stop();
      lastRocket.clear();
      city.querySelectorAll('i').forEach(el => el.remove());
      midnightFw.intensity = 0;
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
  onTick({ now, left, year, phase }) {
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
    if (phase === 'final') {
      const s = Math.ceil(left / 1000);
      if (s !== lastSecond) {
        lastSecond = s;
        midnightText.innerHTML = s > 10
          ? `<div class="label">Countdown bis ${year}</div><div class="count small">${formatLeft(left)}</div>`
          : `<div class="final-count ${s <= 3 ? 'hot' : ''}"><svg class="ring" viewBox="0 0 200 200"><circle cx="100" cy="100" r="92"/></svg><div class="wave"></div><div class="count beat">${s}</div></div>
            <div class="label">bis ${year}</div>`;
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
  // Android: Zurück-Nachfrage („Arena beenden?“) offen → laufendes Spiel anhalten
  globalThis.__arenaPause = () => {
    if (state.mode !== 'game' || !state.shell || state.midnight || state.shell.pauseReasons.has('leader')) return;
    state.shell.pause('leader');
    syncAll();
  };
  document.addEventListener('visibilitychange', () => setBackground(document.visibilityState === 'hidden'));
  setBackground(document.visibilityState === 'hidden'); // Seite lädt evtl. schon im Hintergrund neu
}

// ---- Fernbedienung: OK = weiter bzw. Pause, Play/Pause = Pause, Menü-Taste = Ton ----
let lastRemoteAction = 0;
addEventListener('keydown', (e) => {
  sound.unlock();
  if (e.repeat) return;
  const ok = e.key === 'Enter' || e.key === ' ' || e.keyCode === 23;
  const playPause = ['MediaPlayPause', 'MediaPlay', 'MediaPause'].includes(e.key);
  if (e.key === 'ContextMenu' || e.key === 'm' || e.key === 'M') {
    sound.setMuted(!sound.muted);
    toast(sound.muted ? `${icon('mute')} Ton aus` : `${icon('sound')} Ton an`);
    return syncAll();
  }
  if (state.midnight || !(ok || playPause)) return;
  // Doppeldruck abfangen (sonst startet OK das nächste Spiel und pausiert es gleich wieder)
  const now = Date.now();
  if (now - lastRemoteAction < 1200) return;
  lastRemoteAction = now;
  if (state.mode === 'lobby' && ok && (state.fame || state.page != null)) closePages();
  else if (state.mode === 'results' && ok) continueFromResults();
  else if (state.mode === 'finale' && ok) { if (now >= (state.finaleReadyAt ?? 0)) toLobby(); }
  else if (state.mode === 'game' && state.shell?.inIntro && ok && !state.shell.pauseReasons.size) state.shell.skip();
  else if (state.mode === 'game' && state.shell) {
    const reasons = state.shell.pauseReasons;
    if (reasons.has('leader')) state.shell.resume('leader');
    else if (reasons.size) return toast(`${icon('pause')} Das Spiel wartet auf Mitspieler – Handy entsperren`);
    else state.shell.pause('leader');
    syncAll();
  }
});
addEventListener('pointerdown', () => sound.unlock());

applySeason();
render();

// Test-Haken (nur mit ?debug=1): laufendes Spiel sofort mit Sitz-Reihenfolge als Platzierung beenden.
if (new URLSearchParams(location.search).has('debug')) {
  showPerfBadge(app); // kleine FPS-/Stufen-Anzeige in der Ecke (auch in der Lobby)
  window.__perf = perf;
  window.__arena = {
    // places (optional): Platz je Sitz, z. B. [1, 1, 3, 4] für einen Gleichstand; award: eigene Auszeichnung
    finishGame(places, award) {
      if (state.mode !== 'game') return false;
      const ids = state.shell.playerIds;
      // award: eine Auszeichnung (Felder überschreiben den Testsieger) oder eine Liste [{id, icon, title, text}]
      const list = Array.isArray(award) ? award : [{ id: ids[0], icon: 'star', title: 'Testsieger', text: 'hat den Test gewonnen', ...award }];
      endGame(ids.map((id, i) => ({ id, place: places?.[i] ?? i + 1, scoreLabel: 'Test' })), undefined, list);
      return true;
    },
    get mode() { return state.mode; },
    get music() { return music.info; },
    get mixHold() { return state.mixHold; },
    get finaleReady() { return state.mode === 'finale' && Date.now() >= (state.finaleReadyAt ?? 0); }, // „Zurück zur Lobby“ wirkt
    get mixPlan() { return state.mix?.plan.map((e) => e.game) ?? null; },
    get bubbles() { return reactions.count; },
    // Störungstests (e2e/chaos-kit.mjs)
    get booked() { return state.booked ?? 0; },
    get game() { return state.mode === 'game' ? state.gameDef?.id ?? null : null; },
    get pause() { return state.shell ? [...state.shell.pauseReasons] : []; },
    get intro() { return !!state.shell?.inIntro; },
    get clock() { return state.shell?.clock.now() ?? null; },
    get pauseStart() { return state.shell?.clock.pauseStart ?? null; }, // gleich geblieben = durchgehend pausiert
    get shellPlayers() { return state.shell?.playerIds ?? []; },
    get midnight() { return state.midnight; },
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
    localStorage.removeItem(MIX_KEY);
    localStorage.removeItem(RULES_KEY);
    saveAwards();
    setTimeout(() => toast(`${icon('star')} Neuer Abend – die Plätze vom letzten Mal sind frei.`), 1500);
  } else if (localStorage.getItem(MIX_KEY)) {
    localStorage.removeItem(MIX_KEY);
    setTimeout(() => toast('Der Party-Mix ist durch einen Neustart abgebrochen – eure Abendpunkte sind aber gespeichert.'), 1500);
  }
} catch { /* egal */ }
