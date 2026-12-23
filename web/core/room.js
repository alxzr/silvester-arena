// Sitzplätze und Abendwertung – reine Logik ohne DOM/Netzwerk.
//
// Ein Sitzplatz (`id`, z. B. "s3") bleibt den ganzen Abend gleich; das Gerät (`device`)
// dahinter kann wechseln: Handy neu geladen, Akku leer → anderes Handy übernimmt den Platz.
// Spiele arbeiten ausschließlich mit Sitzplatz-IDs.
import { defaultFigure, sanitizeFigure } from '../shared/figures.js';
import { rankBy } from '../shared/util.js';

export const MAX_PLAYERS = 4;
/** So lange muss ein Platz ohne Punkte getrennt sein, bevor er bei vollem Raum für Neue weichen darf. */
export const SPARE_MIN_OFFLINE_MS = 60_000;
/** Gespeicherter Raum älter als das → neuer Abend (Testlauf vom Vortag blockiert keine Plätze). */
export const STALE_ROOM_MS = 8 * 3600_000;
/** So lange gilt das Angebot „Platz übernehmen“ (nameTaken) für ein Gerät. */
export const OFFER_MS = 5 * 60_000;
/** So lange darf die Spielleitung einer Bitte „Leitung übernehmen?“ widersprechen – danach geht die Leitung über. */
export const LEADER_ASK_MS = 15_000;
// Spieler 1–4 (Bastelparty) – nie gleich Akzent-Gelb oder Status-Grün; siehe --p1…--p4 in web/shared/theme.css
export const PLAYER_COLORS = ['#ff7a3d', '#2ed3e6', '#ff5fa2', '#b38cff'];
// Farben vor dem Bastelparty-Umbau (gespeicherte Räume nach einem Update auf denselben Platz abbilden)
const OLD_PLAYER_COLORS = ['#ffcc33', '#33d6e0', '#ff5fa2', '#7be35a'];
const playerColor = (c) => (PLAYER_COLORS.includes(c) ? c : PLAYER_COLORS[OLD_PLAYER_COLORS.indexOf(c)] ?? PLAYER_COLORS[0]);

/** Abendpunkte je Platz, abhängig von der Spielerzahl (Solo bringt wenig, volle Runde viel). */
export const PLACEMENT_TABLE = {
  1: [3],
  2: [6, 2],
  3: [8, 4, 1],
  4: [10, 6, 3, 1],
};

export class Room {
  constructor() {
    /**
     * away: Platz „setzt aus“ (Handy verbunden, spielt aber gerade nicht mit) – zählt wie getrennt, siehe isActive.
     * avatar: selbst gemacht (siehe sanitizeAvatar) oder null. figure: Standardfigur für alle ohne eigenen Avatar – einmal
     * vergeben und dann fest: Sie wechselt weder beim Umbenennen noch wenn jemand dazukommt oder geht.
     * @type {{id:string, device:string|null, name:string, color:string, connected:boolean, away:boolean, total:number, avatar:any, figure:object}[]}
     */
    this.players = [];
    this.seatCounter = 0;
    /** Feste Spielleitung (Sitzplatz-ID) – wandert nicht, nur weil ihr Handy kurz schläft. */
    this.leaderId = null;
    this.now = () => Date.now();
    /** Darf ein getrennter Platz ohne Punkte für Neue weichen? (Die TV-Seite erlaubt es nur in der Lobby.) */
    this.canEvict = () => false;
    /** Sitzt dieser Platz im laufenden Spiel? (setzt der TV) */
    this.isBusy = () => false;
    /** Gerät → angebotener verbundener Platz (nach nameTaken); nur dieser darf per force übernommen werden. */
    this.offers = new Map();
    /** Letzte Änderung daran, wer verbunden ist (für „neuer Abend“, siehe isStale). */
    this.activeAt = this.now();
    /** Offene Bitte eines Gasts um die Spielleitung: { from, to, at } oder null (siehe askLeader). */
    this.leaderAsk = null;
    /** Wer vertritt, solange die feste Leitung aussetzt (per Bitte bestimmt, siehe askLeader); null = erster aktiver Platz. */
    this.standInId = null;
  }

  /** Sitzplatz per ID */
  get(id) {
    return this.players.find((p) => p.id === id);
  }

  byDevice(device) {
    return this.players.find((p) => p.device === device);
  }

  /**
   * Gerät meldet sich mit Namen.
   * 1. bekanntes Gerät → Wiedereinstieg
   * 2. getrennter Platz mit gleichem Namen → Platz übernehmen
   * 3. freier Platz → neuer Spieler
   */
  join(device, rawName, { asNew = false } = {}) {
    const name = cleanName(rawName);
    for (const [d, o] of this.offers) if (this.now() - o.at > OFFER_MS) this.offers.delete(d); // abgelaufene Angebote
    const existing = this.byDevice(device);
    if (existing) {
      // Wiedereinstieg behält den Namen (sonst springt z. B. „Anna 2“ zurück auf „Anna“) – umbenennen nur über rename()
      this.setConnected(existing.id, true);
      return { ok: true, player: existing, rejoined: true };
    }
    const orphan = name && this.players.find((p) => !p.connected && p.name.toLowerCase() === name.toLowerCase());
    if (orphan) return this.claim(device, orphan.id);
    // Gleicher Name ist noch verbunden: evtl. Handywechsel (altes Handy hängt noch) → nachfragen
    const twin = !asNew && name && this.players.find((p) => p.connected && p.name.toLowerCase() === name.toLowerCase());
    if (twin) {
      this.offers.set(device, { seat: twin.id, at: this.now() });
      return { ok: false, reason: 'nameTaken', seat: { id: twin.id, name: twin.name, color: twin.color, fig: shownFigure(twin) } };
    }
    if (this.players.length >= MAX_PLAYERS) {
      // Voll – aber ein getrennter Platz ohne Punkte darf für Neue weichen
      const spare = this.players.filter((p) => !p.connected && p.total <= 0 && this.canEvict(p) && this.now() - (p.offlineSince ?? 0) >= SPARE_MIN_OFFLINE_MS).sort((a, b) => (a.offlineSince ?? 0) - (b.offlineSince ?? 0))[0];
      if (!spare) return { ok: false, reason: 'full', claimable: this.claimable() };
      this.remove(spare.id);
    }
    const used = new Set(this.players.map((p) => p.color));
    const color = PLAYER_COLORS.find((c) => !used.has(c));
    const id = `s${++this.seatCounter}`;
    const player = {
      id,
      device,
      name: this.uniqueName(name || `Spieler ${this.players.length + 1}`, id),
      color,
      connected: true,
      away: false,
      total: 0,
      avatar: null,
      figure: null,
      offlineSince: null,
    };
    player.figure = this.freeFigure(player);
    this.players.push(player);
    if (!this.get(this.leaderId)) this.leaderId = id;
    return { ok: true, player, rejoined: false };
  }

  /** Standardfigur aus dem Namen, die am Tisch noch niemand hat. */
  freeFigure(p) {
    const taken = this.players.filter((x) => x !== p).flatMap((x) => [x.figure?.id, x.avatar?.fig?.id]);
    return defaultFigure(p.name, p.color, taken);
  }

  /** Getrennten Platz von einem anderen Gerät übernehmen. */
  claim(device, seatId, { force = false } = {}) {
    // Verbundenen Platz übernehmen nur, wenn er diesem Gerät gerade per nameTaken angeboten wurde –
    // sonst könnte jedes Gerät mit einer Platz-ID aus der Lobby z. B. die Spielleitung an sich reißen.
    const offer = this.offers.get(device);
    const seat = this.get(seatId);
    if (force && offer?.seat === seatId && this.now() - offer.at > OFFER_MS && seat?.connected && seat.device !== device) {
      // Angebot abgelaufen (Dialog lange offen): nicht „Alle Plätze belegt“, sondern frisch nachfragen
      this.offers.set(device, { seat: seat.id, at: this.now() });
      return { ok: false, reason: 'nameTaken', seat: { id: seat.id, name: seat.name, color: seat.color, fig: shownFigure(seat) } };
    }
    if (force && !(offer?.seat === seatId && this.now() - offer.at <= OFFER_MS)) force = false;
    if (!seat || (seat.connected && !force && seat.device !== device)) return { ok: false, reason: 'taken', claimable: this.claimable() };
    const previous = this.byDevice(device);
    if (previous && previous !== seat) {
      // Bisheriger Platz mit Punkten oder im laufenden Spiel bleibt (getrennt) erhalten, sonst freigeben
      if (previous.total > 0 || this.isBusy(previous.id)) {
        previous.device = null;
        this.setConnected(previous.id, false);
      } else this.remove(previous.id);
    }
    // Bisheriges Gerät erfährt es (auch wenn es gerade als getrennt gilt – z. B. gleicher Vorname übernimmt)
    const replaced = seat.device && seat.device !== device ? seat.device : null;
    this.offers.delete(device);
    seat.device = device;
    this.setConnected(seat.id, true);
    return { ok: true, player: seat, rejoined: true, claimed: true, replaced };
  }

  /** Namen ändern; liefert den alten Namen (oder null, wenn sich nichts geändert hat). */
  rename(id, rawName) {
    const p = this.get(id);
    const name = cleanName(rawName);
    if (!p || !name || name === p.name) return null;
    const old = p.name;
    p.name = this.uniqueName(name, id);
    return p.name === old ? null : old;
  }

  claimable() {
    return this.players.filter((p) => !p.connected).map((p) => ({ id: p.id, name: p.name, color: p.color, fig: shownFigure(p) }));
  }

  uniqueName(name, id) {
    const taken = new Set(this.players.filter((p) => p.id !== id).map((p) => p.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let n = 2; ; n++) {
      const candidate = `${name.slice(0, 10)} ${n}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }

  setConnected(id, connected) {
    const p = this.get(id);
    if (!p) return;
    if (p.connected && !connected) p.offlineSince = this.now();
    if (connected) p.offlineSince = null;
    p.connected = connected;
    this.activeAt = this.now();
  }

  /**
   * Neuer Abend, ohne dass der TV neu geladen wurde (App lief im Standby weiter): niemand verbunden und
   * seit STALE_ROOM_MS hat sich niemand an- oder abgemeldet.
   */
  isStale(now = this.now()) {
    return this.players.length > 0 && !this.connected().length && now - this.activeAt >= STALE_ROOM_MS;
  }

  /** Alle Plätze freigeben (neuer Abend). */
  clear() {
    this.players = [];
    this.leaderId = null;
    this.leaderAsk = null;
    this.standInId = null;
    this.offers.clear();
    this.activeAt = this.now();
  }

  remove(id) {
    // Geht die gefragte Leitung, bekommt der Bittende die Leitung (statt dass die Bitte still verfällt);
    // geht die aussetzende Leitung, bleibt sie bei der Vertretung
    const heir = this.successor(id);
    this.players = this.players.filter((p) => p.id !== id);
    if (this.standInId === id) this.standInId = null;
    if (heir) this.setLeader(heir);
    else if (this.leaderId === id) this.leaderId = this.active()[0]?.id ?? this.connected()[0]?.id ?? this.players[0]?.id ?? null;
    if (this.leaderAsk && (this.leaderAsk.from === id || this.leaderAsk.to === id)) this.leaderAsk = null;
    return heir;
  }

  /** Offene Bitte an genau diese (gehende) Leitung → Platz des Bittenden, sonst null. */
  askHeir(id) {
    const a = this.pendingAsk();
    return a && a.to === id && a.from !== id ? a.from : null;
  }

  /**
   * Wer leitet weiter, wenn dieser Platz den Abend verlässt? Bittender einer offenen Bitte an ihn, sonst – setzt
   * die feste Leitung gerade aus – die laufende Vertretung. null: niemand Bestimmtes (dann der erste aktive Platz).
   */
  successor(id) {
    const heir = this.askHeir(id);
    if (heir) return heir;
    const p = this.get(id);
    if (!p?.away || this.leaderId !== id) return null;
    const sub = this.leader;
    return sub && sub.id !== id ? sub.id : null;
  }

  /**
   * Was passiert bei einer Bitte um die Leitung? 'standIn': die feste Leitung setzt aus → Vertretung;
   * 'now': sie ist weg (getrennt) → Leitung geht sofort über; 'ask': sie wird gefragt.
   */
  askKind() {
    const fixed = this.get(this.leaderId);
    if (fixed?.away) return 'standIn';
    if (!fixed || !this.isActive(fixed.id)) return 'now';
    return 'ask';
  }

  /** Spielleitung an einen anderen Platz übergeben (eine offene Bitte um die Leitung ist damit erledigt). */
  setLeader(id) {
    if (!this.get(id)) return false;
    this.leaderId = id;
    this.leaderAsk = null;
    this.standInId = null;
    return true;
  }

  /** Leitet dieser Platz gerade nur vertretungsweise (das Handy der festen Leitung ist weg)? */
  isStandIn(id) {
    return this.leader?.id === id && this.leaderId !== id;
  }

  /**
   * Gast bittet um die Spielleitung.
   * - Setzt die feste Leitung aus (Handy verbunden oder nicht), vertritt der Bittende sofort → 'standIn': Kommt
   *   die Leitung zurück („Bin wieder da“), hat sie das Menü wieder – außer die Vertretung wählt „Leitung behalten“
   *   (setLeader). Verlässt sie den Abend, bleibt die Leitung bei der Vertretung (successor).
   * - Ist die feste Leitung getrennt (ohne auszusetzen), geht sie sofort über → 'now'.
   * - Sonst wird die Leitung gefragt → 'ask' (ohne Antwort geht sie nach LEADER_ASK_MS über, siehe settleAsk).
   * - null: geht nicht (leitet schon, nicht verbunden, oder jemand anderes fragt gerade).
   */
  askLeader(id) {
    if (!this.isActive(id) || this.leader?.id === id) return null;
    const kind = this.askKind();
    if (kind === 'standIn') {
      this.standInId = id;
      this.leaderAsk = null;
      return 'standIn';
    }
    if (kind === 'now') {
      this.setLeader(id);
      return 'now';
    }
    const fixed = this.get(this.leaderId);
    const open = this.pendingAsk();
    if (open && open.from !== id) return null;
    if (!open) this.leaderAsk = { from: id, to: fixed.id, at: this.now() };
    return 'ask';
  }

  /** Offene Bitte, solange sie noch passt (Bittende verbunden, Gefragte noch Leitung) – sonst verfällt sie. */
  pendingAsk() {
    const a = this.leaderAsk;
    if (!a) return null;
    if (!this.isActive(a.from) || this.leaderId !== a.to) {
      this.leaderAsk = null;
      return null;
    }
    return a;
  }

  /** Restzeit der offenen Bitte in ms (0 ohne Bitte). */
  askLeft(now = this.now()) {
    const a = this.pendingAsk();
    return a ? Math.max(0, LEADER_ASK_MS - (now - a.at)) : 0;
  }

  /**
   * Antwort der Leitung: give = abgeben (true) oder behalten (false).
   * @returns {{from:string, to:string, given:boolean}|null} was entschieden wurde (null: keine offene Bitte)
   */
  answerAsk(give) {
    const a = this.pendingAsk();
    if (!a) return null;
    this.leaderAsk = null;
    if (give) this.setLeader(a.from);
    return { from: a.from, to: a.to, given: !!give };
  }

  /**
   * Zeit abgelaufen oder Leitung inzwischen getrennt → Leitung geht über; setzt die Leitung inzwischen aus, wird der
   * Bittende nur Vertretung (standIn: true, wie bei einer Bitte nach dem Aussetzen). Sonst null.
   */
  settleAsk(now = this.now()) {
    const a = this.pendingAsk();
    if (!a) return null;
    if (this.get(a.to)?.away) {
      this.leaderAsk = null;
      this.standInId = a.from;
      return { from: a.from, to: a.to, given: true, standIn: true };
    }
    const gone = !this.isActive(a.to);
    if (!gone && now - a.at < LEADER_ASK_MS) return null;
    return this.answerAsk(true);
  }

  connected() {
    return this.players.filter((p) => p.connected);
  }

  // ---- Aussetzen und Gehen ----
  // „Aktiv“ = verbunden und setzt nicht aus. Nur aktive Plätze spielen mit: Spielstart, Spielerzahl, Rundenspiele
  // (warten nicht auf Inaktive), Spielleitung. „Verbunden“ bleibt die Frage, ob das Handy erreichbar ist.

  /** Spielt dieser Platz gerade mit (verbunden und setzt nicht aus)? */
  isActive(id) {
    const p = this.get(id);
    return !!p && p.connected && !p.away;
  }

  active() {
    return this.players.filter((p) => p.connected && !p.away);
  }

  /**
   * Platz setzt aus (on) bzw. ist wieder da. Liefert, ob sich dadurch „aktiv“ geändert hat
   * (nur dann muss ein laufendes Spiel davon erfahren).
   */
  setAway(id, on) {
    const p = this.get(id);
    if (!p || !!p.away === !!on) return false;
    const before = this.isActive(id);
    p.away = !!on;
    if (!on && id === this.leaderId) this.standInId = null; // Leitung ist zurück: Vertretung endet
    return before !== this.isActive(id);
  }

  /**
   * Gast verlässt den Abend („Abend verlassen“). Wie beim Handywechsel (claim): Ein Platz mit Abendpunkten oder im laufenden Spiel bleibt
   * getrennt stehen (Punkte bleiben am Namen – wer mit gleichem Namen beitritt, bekommt ihn zurück; die Spielleitung kann
   * ihn wie jeden getrennten Platz freigeben), sonst wird er sofort frei.
   * @returns {{kept:boolean}|null} null: unbekannter Platz
   */
  leave(id) {
    const p = this.get(id);
    if (!p) return null;
    if (p.total > 0 || this.isBusy(id)) {
      // Gefragte Leitung geht → Bittender übernimmt sofort; aussetzende Leitung geht → Vertretung behält die Leitung
      const heir = this.successor(id);
      p.device = null;
      p.away = false; // kommt jemand mit dem Namen zurück, spielt er wieder mit
      this.setConnected(id, false);
      if (this.standInId === id) this.standInId = null;
      if (heir) this.setLeader(heir);
      if (this.leaderAsk && (this.leaderAsk.from === id || this.leaderAsk.to === id)) this.leaderAsk = null;
      return { kept: true, heir };
    }
    return { kept: false, heir: this.remove(id) };
  }

  /**
   * Spielleitung = fester Platz `leaderId`. Ist dessen Handy gerade weg (oder setzt sie aus), springt vertretungsweise
   * der erste aktive Platz ein – kommt die Spielleitung zurück, hat sie das Menü sofort wieder.
   */
  get leader() {
    const fixed = this.get(this.leaderId);
    if (fixed && this.isActive(fixed.id)) return fixed;
    if (this.standInId && this.isActive(this.standInId)) return this.get(this.standInId); // per Bitte bestimmte Vertretung
    // Setzt die Leitung aus, leitet vertretungsweise der erste aktive Platz; setzen alle aus, bleibt es bei der
    // festen Leitung (bzw. dem ersten verbundenen Platz), damit jemand „Bin wieder da“ sieht und weitermachen kann.
    return this.active()[0] || (fixed?.connected ? fixed : this.connected()[0]) || null;
  }

  /**
   * Verteilt Abendpunkte nach Platzierung.
   * @param {{id:string, place:number}[]} ranking
   */
  awardPlacements(ranking) {
    const table = PLACEMENT_TABLE[Math.min(MAX_PLAYERS, ranking.length)] ?? [];
    return ranking.map((r) => {
      const award = table[r.place - 1] ?? 0;
      const p = this.get(r.id);
      if (p) p.total += award;
      return { ...r, award };
    });
  }

  standings() {
    return rankBy(
      this.players.map((p) => ({ id: p.id, name: p.name, color: p.color, total: p.total, avatar: p.avatar, figure: p.figure })),
      (a, b) => b.total - a.total,
    );
  }

  resetTotals() {
    for (const p of this.players) p.total = 0;
  }

  // ---- Speichern (TV-Neustart überleben) ----
  toJSON() {
    return {
      v: 1,
      savedAt: this.now(),
      seatCounter: this.seatCounter,
      leaderId: this.leaderId,
      standInId: this.standInId,
      players: this.players.map(({ id, device, name, color, total, avatar, figure, away }) => ({ id, device, name, color, total, avatar, figure, away: !!away })),
    };
  }

  /** @param {{now?: number}} [opts]  Ist der Stand älter als STALE_ROOM_MS (oder undatiert), gibt es einen neuen Raum. */
  static fromJSON(data, { now = Date.now() } = {}) {
    const room = new Room();
    if (!data || data.v !== 1 || !Array.isArray(data.players)) return room;
    if (!(now - Number(data.savedAt) < STALE_ROOM_MS)) return room;
    room.seatCounter = Number(data.seatCounter) || 0;
    room.players = data.players.slice(0, MAX_PLAYERS).map((p) => ({
      id: String(p.id),
      device: p.device ? String(p.device) : null,
      name: cleanName(p.name) || 'Spieler',
      color: playerColor(p.color),
      connected: false, // Handys melden sich nach dem Neustart wieder
      away: p.away === true, // wer aussetzte, setzt nach dem TV-Neustart weiter aus
      total: Number(p.total) || 0,
      avatar: sanitizeAvatar(p.avatar), // gespeicherter Stand: wie neu gemalt prüfen
      figure: sanitizeFigure(p.figure),
      offlineSince: now,
    }));
    for (const p of room.players) if (!p.figure) p.figure = room.freeFigure(p); // Stand von früher: noch ohne Standardfigur
    room.leaderId = room.get(data.leaderId) ? String(data.leaderId) : room.players[0]?.id ?? null;
    room.standInId = data.standInId != null && room.get(String(data.standInId)) && String(data.standInId) !== room.leaderId ? String(data.standInId) : null;
    room.activeAt = Number(data.savedAt);
    return room;
  }
}

export function cleanName(raw) {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 12);
}

/** Figur, die das Handy selbst zeichnen kann; null bei gemalten oder bemalten Avataren (dafür schickt die Lobby ein Bild). */
export const shownFigure = (p) => (p.avatar ? (p.avatar.strokes ? null : p.avatar.fig) : p.figure);

/** Striche auf gültige Farben, Breiten und Mengen begrenzen. */
function sanitizeStrokes(strokes) {
  if (!Array.isArray(strokes)) return [];
  const out = [];
  let points = 0;
  for (const s of strokes.slice(0, 80)) {
    if (!s || !Array.isArray(s.p)) continue;
    const p = s.p.slice(0, 1200).map((v) => Math.round(Math.min(1, Math.max(0, Number(v) || 0)) * 1000) / 1000);
    points += p.length;
    if (points > 12000) break;
    out.push({ c: /^#[0-9a-f]{6}$/i.test(s.c) ? s.c : '#1d1d24', w: Math.min(0.08, Math.max(0.004, Number(s.w) || 0.02)), p });
  }
  return out;
}

/**
 * Avatar vom Handy (oder aus dem Speicher) prüfen: { strokes, bg?, hat? } = auf ein leeres Blatt gemalt,
 * { fig, strokes? } = Figur, auf Wunsch bemalt. null: nichts Brauchbares → Standardfigur.
 */
export function sanitizeAvatar(raw) {
  const strokes = sanitizeStrokes(raw?.strokes);
  const fig = sanitizeFigure(raw?.fig);
  if (fig) return strokes.length ? { fig, strokes } : { fig };
  if (!strokes.length) return null;
  const av = /^#[0-9a-f]{6}$/i.test(raw.bg) ? { strokes, bg: raw.bg.toLowerCase() } : { strokes };
  if (raw.hat === true) av.hat = true;
  return av;
}
