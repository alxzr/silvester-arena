// Sitzplätze und Abendwertung – reine Logik ohne DOM/Netzwerk.
//
// Ein Sitzplatz (`id`, z. B. "s3") bleibt den ganzen Abend gleich; das Gerät (`device`)
// dahinter kann wechseln: Handy neu geladen, Akku leer → anderes Handy übernimmt den Platz.
// Spiele arbeiten ausschließlich mit Sitzplatz-IDs.
import { rankBy } from '../shared/util.js';

export const MAX_PLAYERS = 4;
/** So lange muss ein Platz ohne Punkte getrennt sein, bevor er bei vollem Raum für Neue weichen darf. */
export const SPARE_MIN_OFFLINE_MS = 60_000;
/** Gespeicherter Raum älter als das → neuer Abend (Testlauf vom Vortag blockiert keine Plätze). */
export const STALE_ROOM_MS = 8 * 3600_000;
/** So lange gilt das Angebot „Platz übernehmen“ (nameTaken) für ein Gerät. */
export const OFFER_MS = 5 * 60_000;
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
    /** @type {{id:string, device:string|null, name:string, color:string, connected:boolean, total:number, avatar:any}[]} */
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
      return { ok: false, reason: 'nameTaken', seat: { id: twin.id, name: twin.name, color: twin.color } };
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
      total: 0,
      avatar: null,
      offlineSince: null,
    };
    this.players.push(player);
    if (!this.get(this.leaderId)) this.leaderId = id;
    return { ok: true, player, rejoined: false };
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
      return { ok: false, reason: 'nameTaken', seat: { id: seat.id, name: seat.name, color: seat.color } };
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
    return this.players.filter((p) => !p.connected).map((p) => ({ id: p.id, name: p.name, color: p.color }));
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
    this.offers.clear();
    this.activeAt = this.now();
  }

  remove(id) {
    this.players = this.players.filter((p) => p.id !== id);
    if (this.leaderId === id) this.leaderId = this.connected()[0]?.id ?? this.players[0]?.id ?? null;
  }

  /** Spielleitung an einen anderen Platz übergeben. */
  setLeader(id) {
    if (!this.get(id)) return false;
    this.leaderId = id;
    return true;
  }

  connected() {
    return this.players.filter((p) => p.connected);
  }

  /**
   * Spielleitung = fester Platz `leaderId`. Ist dessen Handy gerade weg, springt vertretungsweise der
   * erste verbundene Platz ein – kommt die Spielleitung zurück, hat sie das Menü sofort wieder.
   */
  get leader() {
    const fixed = this.get(this.leaderId);
    if (fixed?.connected) return fixed;
    return this.connected()[0] || null;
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
      this.players.map((p) => ({ id: p.id, name: p.name, color: p.color, total: p.total, avatar: p.avatar })),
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
      players: this.players.map(({ id, device, name, color, total, avatar }) => ({ id, device, name, color, total, avatar })),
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
      total: Number(p.total) || 0,
      avatar: p.avatar ? sanitizeAvatar(p.avatar.strokes, p.avatar.bg, p.avatar.hat) : null, // gespeicherter Stand: wie neu gemalt prüfen
      offlineSince: now,
    }));
    room.leaderId = room.get(data.leaderId) ? String(data.leaderId) : room.players[0]?.id ?? null;
    room.activeAt = Number(data.savedAt);
    return room;
  }
}

export function cleanName(raw) {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 12);
}

/** Gemalten Avatar vom Handy (oder aus dem Speicher) auf gültige Striche, Farben und Größen begrenzen. */
export function sanitizeAvatar(strokes, bg, hat) {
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
