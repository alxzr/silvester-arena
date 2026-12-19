import { gallery, showGallery } from './gallery.js';
import { badge } from '../shared/art.js';
// TV-Seite: Sitzplätze, Lobby, Spielablauf, Abendwertung, Mitternacht.
import { HostConnection } from '../shared/net.js';
import { Room, LOBBY_KEEP_MS, STALE_ROOM_MS } from '../core/room.js';
import { GameShell } from '../core/shell.js';
import { GAMES, gameById } from '../games/tv-registry.js';
import { WordStore } from './words-store.js';
import { CELEBRATE_MS, MidnightClock, formatLeft, clockCorrection, isSilvesterSeason } from './midnight.js';
import { Fireworks } from './fireworks.js';
import { sound } from './sound.js';
import { esc } from './dom.js';
import { renderLobby, renderResults, renderFinale, stopScreenFx } from './screens.js';
import { Mix, planMix } from '../core/mix.js';
import { collect, dropUniversal } from '../core/highlights.js';
import { initDebug, logError } from './debug.js';
import { setAvatarFestive, avatarThumb } from './avatar.js';

const ROOM_KEY = 'silvester-arena.room';
const AWARDS_KEY = 'silvester-arena.awards';
const MIX_KEY = 'silvester-arena.mix';
const WIFI_KEY = 'silvester-arena.wifi';
const RULES_KEY = 'silvester-arena.rules'; // Spiele, deren Regeln heute Abend schon gezeigt wurden
const RULES_MS = 12000;
const GRACE_MS = 6000; // so lange darf ein Handy weg sein, bevor es als getrennt gilt
const ZOMBIE_MS = 12000; // kein Herzschlag mehr → getrennt
const MIX_NEXT_MS = 20000; // Party-Mix: nach so langer Ergebnisanzeige geht es automatisch weiter
const MIX_WAIT_MAX_MS = 45000; // so lange wartet der Mix höchstens auf Fehlende, dann geht es ohne sie weiter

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
const display = { eco: false, oled: false };
try {
  const saved = JSON.parse(localStorage.getItem('arena.display'));
  display.eco = !!saved?.eco;
  display.oled = !!saved?.oled;
} catch { /* Standardwerte */ }
let dimTimer;
function wakeDisplay() {
  clearTimeout(dimTimer);
  document.body.classList.remove('dim');
  if (display.oled) dimTimer = setTimeout(() => {
    if (['lobby','results','finale'].includes(state.mode) && !state.midnight) document.body.classList.add('dim');
  }, 120000);
}
function saveDisplay() {
  document.body.classList.toggle('eco', display.eco);
  wakeDisplay();
  try { localStorage.setItem('arena.display', JSON.stringify(display)); } catch { /* nur Sitzung */ }
}
saveDisplay();
window.addEventListener('keydown', wakeDisplay);
const bgFireworks = new Fireworks(document.getElementById('bg-fireworks'), { intensity: 0.35 });
if (!display.eco) bgFireworks.start();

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
  season: isSilvesterSeason(Date.now()),
  wifi: loadWifi(), // { ssid, pass } fürs Gäste-WLAN-QR oder null
};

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
const clockOffsets = new Map(); // device → Handyzeit − TV-Zeit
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
    if (!state.midnight) toast(`📱 ${esc(p.name)} ist weg – Handy entsperren, dann geht’s weiter`);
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
  // Lobby: lange getrennte Plätze ohne Punkte freigeben
  if (state.mode === 'lobby' && room.removeDisconnected(LOBBY_KEEP_MS)) {
    render();
    syncAll();
  }
}, 2000);

function onMessage(device, msg) {
  if (msg.type === 'hb') {
    if (Number.isFinite(msg.t)) clockOffsets.set(device, msg.t - Date.now());
    net.send(device, { type: 'hb' });
    return;
  }
  wakeDisplay();
  if (msg.type === 'join') return onJoin(device, msg.name, !!msg.asNew);
  if (msg.type === 'claim') return onClaim(device, msg.seat, !!msg.force);

  const player = room.byDevice(device);
  if (!player || !player.connected) return sendJoinView(device);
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
    case 'gallery':
      if (state.mode === 'lobby') {
        state.page = Number.isInteger(msg.page) && msg.page >= 0 && msg.page*6 < gallery.length ? msg.page : null;
        render();
        syncAll();
      }
      return;
    case 'previewGame':
      if (state.mode === 'lobby') {
        state.page = null;
        state.selection = gameById(msg.game)?.id;
        render();
      }
      return;
    case 'display':
      if (state.mode === 'lobby' && ['oled','eco'].includes(msg.option) && typeof msg.on === 'boolean') {
        display[msg.option] = msg.on;
        if (display.eco) bgFireworks.stop();
        else bgFireworks.start();
        saveDisplay();
        syncAll();
      }
      return;
    case 'startGame':
      if (state.mode === 'lobby') startGame(msg.game, msg.options || {});
      return;
    case 'startMix':
      if (state.mode === 'lobby') startMix(msg.count);
      return;
    case 'finale':
      if (state.mode === 'lobby' && room.players.some((x) => x.total > 0)) showFinale();
      return;
    case 'abortGame':
      if (state.mode === 'game') endGame(null, 'Spiel abgebrochen');
      return;
    case 'pause':
      if (state.mode === 'results' && state.mix) {
        state.mixHold = !state.mixHold;
        if (state.mixHold) clearMixTimer();
        else armMixTimer(MIX_NEXT_MS);
        render();
        return syncAll();
      }
      if (state.mode !== 'game') return;
      if (state.shell.pauseReasons.has('leader')) state.shell.resume('leader');
      else if (!state.shell.pauseReasons.size) state.shell.pause('leader');
      return syncAll();
    case 'skip':
      if (state.mode === 'game') state.shell.skip();
      return;
    case 'continue':
      if (state.mode === 'results') continueFromResults();
      else if (state.mode === 'finale') toLobby();
      return;
    case 'resetTotals':
      if (state.mode === 'lobby') {
        gallery.length = 0;
        state.page = null;
        room.resetTotals();
        state.awards = [];
        saveAwards();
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
        toast(`👑 ${esc(room.get(msg.seat).name)} hat jetzt die Spielleitung`);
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
      sound.setMuted(!sound.muted);
      return syncAll();
    case 'setWifi': {
      const ssid = String(msg.ssid ?? '').trim().slice(0, 32);
      state.wifi = ssid ? { ssid, pass: String(msg.pass ?? '').slice(0, 63) } : null;
      try {
        if (state.wifi) localStorage.setItem(WIFI_KEY, JSON.stringify(state.wifi));
        else localStorage.removeItem(WIFI_KEY);
      } catch { /* egal */ }
      toast(state.wifi ? `📶 WLAN-Code für „${esc(ssid)}“ wird angezeigt` : '📶 WLAN-Code ausgeblendet');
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
  if (res.replaced) {
    lastSeen.delete(res.replaced);
    net.send(res.replaced, { type: 'view', view: 'replaced', me: null });
  }
  afterSeatTaken(res);
}

function afterSeatTaken(res) {
  const seat = res.player.id;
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
  if (res?.reason === 'nameTaken') return net.send(device, { type: 'view', view: 'nameTaken', seat: res.seat, me: null });
  net.send(device, {
    type: 'view',
    view: res?.reason === 'full' || res?.reason === 'taken' ? 'full' : 'join',
    claimable: res?.claimable ?? room.claimable(),
    me: null,
  });
}

/** Nachricht an einen Sitzplatz – ergänzt um Spielerinfo und Steuerungsstatus. */
function send(seatId, data) {
  const p = room.get(seatId);
  if (!p?.device) return;
  const leader = room.leader?.id === seatId;
  const me = { name: p.name, color: p.color, leader, hasAvatar: !!p.avatar };
  const ctl = leader && state.mode === 'game'
    ? { paused: state.shell?.pauseReasons.has('leader') ?? false, canSkip: state.shell?.canSkip ?? false, muted: sound.muted }
    : leader ? { muted: sound.muted } : null;
  net.send(p.device, { ...data, me, ctl, paused: pauseText() });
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
      highlights: state.highlights.filter((x) => x.id === seat).map((x) => `${x.icon} ${x.title}`),
      away: room.players.filter((x) => !x.connected).map((x) => ({ id: x.id, name: x.name })),
    });
  }
  if (state.mode === 'finale') {
    const st = room.standings().find((x) => x.id === seat);
    return send(seat, {
      type: 'view', view: 'finale', place: st?.place ?? null, total: p.total, count: room.players.length,
      awards: state.awards.filter((x) => x.id === seat).map((x) => `${x.icon} ${x.title}`),
    });
  }
  const count = room.connected().length;
  send(seat, {
    type: 'view',
    view: 'lobby', pages: Math.ceil(gallery.length/6), page: state.page, display, selection: state.selection,
    leaderName: room.leader?.name ?? '',
    leaderId: room.leader?.id ?? null,
    myId: seat,
    players: room.players.map((x) => ({ id: x.id, name: x.name, color: x.color, connected: x.connected, thumb: avatarThumb(x) })),
    games: GAMES.map((g) => ({
      id: g.id,
      title: g.title,
      icon: g.icon,
      blurb: g.blurb,
      options: g.options,
      playable: count >= g.minPlayers && count <= g.maxPlayers,
      reason: count < g.minPlayers ? `ab ${g.minPlayers} Spielern` : count > g.maxPlayers ? `bis ${g.maxPlayers} Spieler` : '',
    })),
    mixGames: GAMES.filter((g) => count >= g.minPlayers && count <= g.maxPlayers).map((g) => g.icon).join(' '),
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
  state.lastPlayers = players.map((p) => p.id);
  bgFireworks.intensity = 0;
  stopScreenFx();
  screen.innerHTML = '';
  const shell = new GameShell(def, {
    players,
    stage: screen,
    options,
    intro,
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
          const dead = state.shell;
          state.shell = null;
          dead?.destroy();
          document.body.classList.remove('game-paused');
          renderPause();
          toast('Hoppla – das Spiel ist abgestürzt. Weiter mit dem nächsten!');
          return advanceMix();
        }
        endGame(null, 'Hoppla – das Spiel ist abgestürzt. Zurück zur Lobby, die Abendwertung bleibt erhalten.');
      },
      onPauseChange: (reasons) => {
        if (!reasons?.has('leader')) state.newYearHold = false;
        document.body.classList.toggle('game-paused', !!reasons?.size);
        renderPause();
        syncAll();
      },
    },
  });
  // Schon beim Erstellen abgestürzt? Dann hat onError übernommen (Lobby bzw. nächstes Mix-Spiel).
  if (shell.dead) return true;
  state.shell = shell;
  try {
    if (state.midnight) state.shell.pause('midnight');
    state.shell.start();
  } catch (err) {
    logError(err, `Start ${def.id}`);
    endGame(null, 'Das Spiel konnte nicht starten.');
    return false;
  }
  syncAll();
  return true;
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
    html: `<div class="rules-inner">
      <div class="rules-icon">${badge(def.id)}</div>
      <h1>${esc(def.title)}</h1>
      <div class="rules-label">So geht’s</div>
      <ol>${def.rules.map((r, i) => `<li style="animation-delay:${0.3 + i * 0.5}s">${esc(r)}</li>`).join('')}</ol>
      <div class="rules-bar"><div style="animation-duration:${RULES_MS}ms"></div></div>
      <div class="rules-hint">Los geht’s gleich von selbst – oder Spielleitung am Handy / OK auf der Fernbedienung</div>
    </div>`,
    view: { type: 'view', view: 'rules', gameId: def.id, game: def.title, icon: def.icon, rules: def.rules },
  };
}

// ---- Party-Mix -------------------------------------------------------------------
function startMix(count) {
  const n = [3, 5, 7].includes(count) ? count : 5;
  const plan = planMix(GAMES, room.connected().length, n);
  if (!plan.length) return toast('Für diese Spielerzahl passt gerade kein Spiel.');
  state.mix = new Mix(plan);
  try { localStorage.setItem(MIX_KEY, '1'); } catch { /* egal */ }
  toast(`🎉 Party-Mix: ${plan.length} Spiele – los geht’s!`);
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
    next: def ? `${def.icon} ${def.title}` : null,
    deadline: state.mixHold || state.mixBlocked ? 0 : state.mixDeadline,
    hold: state.mixHold,
    blocked: state.mixBlocked, // 'midnight' | 'away' | null

    waiting: mixWaitingFor(),
  };
}

function showFinale() {
  clearMixTimer();
  state.mix = null;
  try { localStorage.removeItem(MIX_KEY); } catch { /* egal */ }
  state.mode = 'finale';
  wakeDisplay();
  state.results = null;
  // Erst ruhig (Podest baut sich auf), dann zum Sieg die große Salve
  bgFireworks.intensity = 0.5;
  render();
  syncAll();
  const winnerAt = Number(screen.querySelector('.finale')?.dataset.winnerAt) || 0;
  setTimeout(() => {
    if (state.mode !== 'finale') return;
    sound.fanfare();
    bgFireworks.intensity = 2.4;
    for (let i = 0; i < 7; i++) setTimeout(() => bgFireworks.launch(1920 * (0.12 + (i / 6) * 0.76), null, i % 2 ? 'willow' : null), i * 160);
    setTimeout(() => sound.boom(), 500);
  }, winnerAt);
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
  const valid = (highlights ?? []).filter((x) => room.get(x?.id)).map((x) => ({ ...x, name: room.get(x.id).name }));
  state.highlights = collect([], dropUniversal(valid, ranking.length));
  state.awards = collect(state.awards, state.highlights);
  saveAwards();
  state.mode = 'results';
  wakeDisplay();
  state.mixHold = false;
  state.mixWaitSince = 0;
  if (state.mix) armMixTimer(MIX_NEXT_MS);
  bgFireworks.intensity = 1.2;
  sound.fanfare();
  persist();
  render();
  syncAll();
}

function toLobby() {
  clearMixTimer();
  state.mix = null;
  state.mixHold = false;
  try { localStorage.removeItem(MIX_KEY); } catch { /* egal */ }
  state.page = null;
  state.selection = null;
  state.mode = 'lobby';
  wakeDisplay();
  state.results = null;
  bgFireworks.intensity = 0.35;
  room.removeDisconnected(LOBBY_KEEP_MS);
  render();
  syncAll();
}

// ---- Darstellung -------------------------------------------------------------------
let popSeat = null;

function render() {
  try {
    if (state.mode === 'lobby' && state.page != null && gallery.length) return showGallery(screen, state.page);
    if (state.mode === 'lobby') renderLobby(screen, { room, phoneUrl: state.phoneUrl, popSeat, selection: state.selection, season: state.season, newYear: state.newYearsDay, wifi: state.wifi });
    else if (state.mode === 'results') renderResults(screen, { room, gameDef: state.gameDef, results: state.results, mix: mixInfo(), highlights: state.highlights, phoneUrl: state.phoneUrl });
    else if (state.mode === 'finale') renderFinale(screen, { room, awards: state.awards, phoneUrl: state.phoneUrl });
  } catch (err) {
    logError(err, 'render');
  }
  popSeat = null;
}

function pauseText() {
  const reasons = state.shell?.pauseReasons;
  if (!reasons || reasons.size === 0 || state.midnight) return null;
  if (reasons.has('players')) {
    const missing = state.shell.playerIds.map((id) => room.get(id)).filter((p) => p && !p.connected).map((p) => p.name);
    return missing.length ? `Warte auf ${missing.join(', ')} …` : 'Warte auf Mitspieler …';
  }
  if (reasons.has('leader')) return state.newYearHold ? 'Frohes Neues! 🥂' : 'Pause';
  return null;
}

function renderPause() {
  const text = pauseText();
  pauseEl.hidden = !text;
  if (text) pauseEl.innerHTML = `<div class="pause-box">⏸️ ${esc(text)}<div class="small">${
    state.shell?.pauseReasons.has('players') ? 'Handy entsperren oder neu öffnen – mit gleichem Namen landet man wieder auf seinem Platz.'
      : state.newYearHold ? 'Weiter, wenn alle zurück sind – Spielleitung am Handy oder OK auf der Fernbedienung.'
      : 'Weiter mit dem Handy der Spielleitung oder OK auf der Fernbedienung.'}</div></div>`;
}

let toastTimer;
function toast(html) {
  if (!html) return;
  const t = document.getElementById('toast');
  t.innerHTML = html;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
}

function sanitizeAvatar(strokes, bg, hat) {
  if (!Array.isArray(strokes) || !strokes.length) return null;
  const out = [];
  let points = 0;
  for (const s of strokes.slice(0, 80)) {
    if (!s || !Array.isArray(s.p)) continue;
    const p = s.p.slice(0, 1200).map((v) => Math.round(Math.min(1, Math.max(0, Number(v) || 0)) * 1000) / 1000);
    points += p.length;
    if (points > 12000) break;
    out.push({ c: /^#[0-9a-f]{6}$/i.test(s.c) ? s.c : '#1d1d24', w: Math.min(0.08, Math.max(0.004, Number(s.w) || 0.02)), p });
  }
  if (!out.length) return null;
  const av = /^#[0-9a-f]{6}$/i.test(bg) ? { strokes: out, bg: bg.toLowerCase() } : { strokes: out };
  if (hat === true) av.hat = true;
  return av;
}

// ---- Uhr & Mitternacht ----------------------------------------------------------------
const midnightEl = document.getElementById('midnight');
const midnightText = document.getElementById('midnight-text');
const midnightFw = new Fireworks(document.getElementById('midnight-fireworks'), { intensity: 0, withSound: true, maxSparks: 1100 });
const lastRocket = new Map();
const city = skyline();
midnightEl.insertBefore(city, midnightText);
midnightFw.onBurst = (x,y,color) => {
  if (display.eco || !state.midnight) return;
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
  onPhase(phase, { year, left }) {
    state.year = year;
    if (phase === 'final' || phase === 'celebrate') {
      wakeDisplay();
      state.midnight = phase;
      state.shell?.pause('midnight');
      midnightEl.hidden = false;
      midnightFw.start();
      if (phase === 'celebrate') {
        const names = room.connected().map((p) => esc(p.name));
        const digits = [...String(year)].map((c, i) => `<span style="animation-delay:${0.35 + i * 0.12}s">${c}</span>`).join('');
        midnightEl.classList.add('celebrate');
        midnightText.innerHTML = `<div class="flash"></div><div class="happy">Frohes neues Jahr!</div><div class="year">${digits}</div>
          ${names.length ? `<div class="names">🥂 ${names.join(' · ')}</div>` : ''}`;
        midnightFw.intensity = display.eco ? 1.5 : 4.5;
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
    document.getElementById('clock-time').textContent =
      `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const newYearsDay = d.getMonth() === 0 && d.getDate() === 1 && phase === 'normal';
    if (newYearsDay !== state.newYearsDay) {
      state.newYearsDay = newYearsDay;
      if (state.mode === 'lobby') render();
    }
    document.getElementById('clock-left').textContent = !state.season ? ''
      : newYearsDay ? `Frohes ${d.getFullYear()}! 🥂`
      : left > 0 ? `noch ${formatLeft(left)} bis ${year}` : '';
    // Vorwarnungen vor Mitternacht
    if (state.season && left > 0) {
      for (const [min, text] of [[10, '⏰ Noch 10 Minuten bis Mitternacht!'], [3, '🥂 Noch 3 Minuten – Sekt bereitstellen!']]) {
        const key = `${year}-${min}`;
        if (left <= min * 60_000 && left > (min * 60_000 - 5000) && !warned.has(key)) {
          warned.add(key);
          toast(text);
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
  const active = room.connected().map((p) => clockOffsets.get(p.device)).filter((o) => o !== undefined);
  // Weniger als zwei Handys (z. B. alle gesperrt um 23:59): letzte Korrektur behalten statt zurückspringen
  if (active.length >= 2) clock.setCorrection(clockCorrection(active));
}, 5000);

// Saison neu prüfen (App läuft evtl. tagelang)
setInterval(() => {
  const season = isSilvesterSeason(clock.now());
  if (season !== state.season) {
    state.season = season;
    applySeason();
    render();
  }
}, 60_000);

function applySeason() {
  setAvatarFestive(state.season);
  document.getElementById('brand-name').textContent = state.season ? 'Silvester-Arena' : 'Party-Arena';
  document.title = state.season ? 'Silvester-Arena' : 'Party-Arena';
}

// ---- Start ----------------------------------------------------------------------------------
initDebug(() => ({
  modus: state.mode,
  spiel: state.gameDef?.id ?? '-',
  pause: state.shell ? [...state.shell.pauseReasons].join(',') || '-' : '-',
  plätze: room.players.map((p) => `${p.name}${p.connected ? '' : '(weg)'}`).join(', '),
  uhrkorrektur: `${clock.correction ?? 0} ms`,
  url: state.phoneUrl,
}));

function refreshInfo() {
  fetch('/api/info')
    .then((r) => r.json())
    .then((info) => {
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

// ---- Fernbedienung: OK = weiter bzw. Pause, Play/Pause = Pause, Menü-Taste = Ton ----
let lastRemoteAction = 0;
addEventListener('keydown', (e) => {
  sound.unlock();
  if (e.repeat) return;
  const ok = e.key === 'Enter' || e.key === ' ' || e.keyCode === 23;
  const playPause = ['MediaPlayPause', 'MediaPlay', 'MediaPause'].includes(e.key);
  if (e.key === 'ContextMenu' || e.key === 'm' || e.key === 'M') {
    sound.setMuted(!sound.muted);
    toast(sound.muted ? '🔇 Ton aus' : '🔊 Ton an');
    return syncAll();
  }
  if (state.midnight || !(ok || playPause)) return;
  // Doppeldruck abfangen (sonst startet OK das nächste Spiel und pausiert es gleich wieder)
  const now = Date.now();
  if (now - lastRemoteAction < 1200) return;
  lastRemoteAction = now;
  if (state.mode === 'results' && ok) continueFromResults();
  else if (state.mode === 'finale' && ok) toLobby();
  else if (state.mode === 'game' && state.shell?.inIntro && ok && !state.shell.pauseReasons.size) state.shell.skip();
  else if (state.mode === 'game' && state.shell) {
    const reasons = state.shell.pauseReasons;
    if (reasons.has('leader')) state.shell.resume('leader');
    else if (reasons.size) return toast('⏸️ Das Spiel wartet auf Mitspieler – Handy entsperren');
    else state.shell.pause('leader');
    syncAll();
  }
});
addEventListener('pointerdown', () => sound.unlock());

applySeason();
render();

// Test-Haken (nur mit ?debug=1): laufendes Spiel sofort mit Sitz-Reihenfolge als Platzierung beenden.
if (new URLSearchParams(location.search).has('debug')) {
  window.__arena = {
    finishGame() {
      if (state.mode !== 'game') return false;
      const ids = state.shell.playerIds;
      endGame(ids.map((id, i) => ({ id, place: i + 1, scoreLabel: 'Test' })), undefined, [{ id: ids[0], icon: '🧪', title: 'Testsieger', text: 'hat den Test gewonnen' }]);
      return true;
    },
    get mode() { return state.mode; },
    get mixHold() { return state.mixHold; },
  };
}

// Wurde der TV mitten im Party-Mix neu gestartet? Kurz Bescheid geben (Punkte sind gespeichert).
try {
  if (freshEvening) {
    localStorage.removeItem(MIX_KEY);
    localStorage.removeItem(RULES_KEY);
    saveAwards();
    setTimeout(() => toast('✨ Neuer Abend – die Plätze vom letzten Mal sind frei.'), 1500);
  } else if (localStorage.getItem(MIX_KEY)) {
    localStorage.removeItem(MIX_KEY);
    setTimeout(() => toast('Der Party-Mix wurde durch einen Neustart unterbrochen – die Abendpunkte sind gespeichert.'), 1500);
  }
} catch { /* egal */ }
