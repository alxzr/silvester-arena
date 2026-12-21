// Abstimmung über das nächste Spiel – reine Logik ohne DOM/Netzwerk/Uhren (Timer und Anzeige: web/tv/vote.js).
//
// Ablauf: Die Spielleitung tippt „Abstimmen lassen“ → zwei oder drei passende Spiele (Spielerzahl, bevorzugt heute noch
// nicht gespielt) → alle aktiven Plätze wählen VOTE_MS lang (änderbar) → die meisten Stimmen gewinnen, bei Gleichstand
// das Los, ohne Stimmen das Los unter den Spielen zur Wahl → Sieger REVEAL_MS lang zeigen → Spiel starten wie von der Leitung gewählt.
import { shuffle } from '../shared/util.js';

/** So lange dürfen alle wählen. */
export const VOTE_MS = 15_000;
/** So lange zeigt der TV den Sieger, bevor das Spiel startet. */
export const REVEAL_MS = 2_600;
/** So viele Spiele stehen zur Wahl. */
export const VOTE_CHOICES = 3;

/** Passt das Spiel zur Zahl aktiver Plätze? */
export const fitsCount = (g, n) => !!g && n >= g.minPlayers && n <= g.maxPlayers;

/**
 * Gibt es genug passende Spiele für eine Abstimmung (mindestens zwei)?
 * @param {{id:string,minPlayers:number,maxPlayers:number}[]} games
 */
export function canVote(games, activeCount) {
  return activeCount > 0 && games.filter((g) => fitsCount(g, activeCount)).length >= 2;
}

/**
 * Bis zu drei Spiele zur Wahl: nur passende; zuerst heute noch nicht gespielte (zufällig), dann die am wenigsten
 * gespielten (bei gleicher Zahl zufällig). Weniger als zwei passende → [] (dann gibt es keine Abstimmung).
 * Im Party-Mix abgewählte Spiele (`off`) bleiben draußen – außer es blieben dann weniger als zwei passende übrig:
 * dann gelten wieder alle passenden (eine Abstimmung soll nicht an der Mix-Auswahl scheitern).
 * @param {Record<string, number>} [played] so oft heute gespielt (Spiel-ID → Zahl)
 * @param {string[]} [off] im Party-Mix abgewählte Spiel-IDs
 * @returns {string[]} Spiel-IDs
 */
export function pickCandidates(games, activeCount, played = {}, rng = Math.random, n = VOTE_CHOICES, off = []) {
  const all = games.filter((g) => fitsCount(g, activeCount));
  if (all.length < 2) return [];
  const chosen = all.filter((g) => !(off ?? []).includes(g.id));
  const fit = chosen.length >= 2 ? chosen : all;
  // Erst mischen, dann stabil nach „so oft gespielt“ sortieren: gleiche Zahl bleibt zufällig gemischt
  const order = shuffle(fit, rng).map((g, i) => ({ id: g.id, i, k: Math.max(0, Number(played?.[g.id]) || 0) }));
  order.sort((a, b) => a.k - b.k || a.i - b.i);
  return order.slice(0, n).map((x) => x.id);
}

/**
 * Auszählung.
 * - Es zählen nur Stimmen von `voters` (aktive Plätze) für Spiele der Wahl, die noch passen (`fits`).
 * - Die meisten Stimmen gewinnen; Gleichstand → Los unter den Gleichauf liegenden (`tie`); keine gültige Stimme → Los unter den
 *   passenden (`empty`); Stimmen nur für Spiele, die nicht mehr passen → ebenso Los, aber `stale` statt `empty`.
 *   Passt keins mehr → winner null.
 * @param {string[]} candidates Spiel-IDs der Wahl
 * @param {Map<string,string>|Record<string,string>} votes Platz → Spiel-ID
 * @param {Iterable<string>} voters wer gerade mitstimmen darf
 * @param {(id:string)=>boolean} [fits] passt das Spiel (noch) zur Spielerzahl? Standard: alle
 * @returns {{winner:string|null, counts:Record<string,number>, tie:boolean, empty:boolean, stale:boolean, top:string[]}}
 */
export function tally(candidates, votes, voters, fits = () => true, rng = Math.random) {
  const allowed = new Set(voters);
  const counts = Object.fromEntries(candidates.map((id) => [id, 0]));
  const entries = votes instanceof Map ? [...votes] : Object.entries(votes ?? {});
  for (const [seat, id] of entries) if (allowed.has(seat) && id in counts) counts[id]++;
  const open = candidates.filter((id) => fits(id));
  if (!open.length) return { winner: null, counts, tie: false, empty: false, stale: false, top: [] };
  const best = Math.max(...open.map((id) => counts[id]));
  const top = open.filter((id) => counts[id] === best);
  // Stimmen gab es, aber nur für Spiele, die nicht mehr passen → kein „Niemand hat gewählt“, sondern `stale`
  const stale = best === 0 && candidates.some((id) => counts[id] > 0);
  const empty = best === 0 && !stale;
  const tie = best > 0 && top.length > 1;
  const winner = top.length === 1 ? top[0] : top[Math.min(top.length - 1, Math.floor(rng() * top.length))];
  return { winner, counts, tie, empty, stale, top };
}

let seq = 0;

/** Zustand einer laufenden Abstimmung. */
export class Vote {
  /**
   * @param {string[]} candidates Spiel-IDs
   * @param {{now?: number, ms?: number, options?: Record<string, object>}} [o] options: Einstellungen je Spiel (von der Leitung)
   */
  constructor(candidates, { now = Date.now(), ms = VOTE_MS, options = {} } = {}) {
    this.id = `${Math.floor(now).toString(36)}-${++seq}`; // Handy erkennt daran eine neue Abstimmung
    this.candidates = [...candidates];
    this.votes = new Map();
    this.startedAt = now;
    this.deadline = now + ms;
    this.options = options;
    /** 'open' (alle wählen) | 'reveal' (Sieger steht, gleich geht’s los) */
    this.phase = 'open';
    /** Ergebnis der Auszählung (tally) samt `redraw` (Sieger passte nicht mehr, neu gelost) */
    this.result = null;
  }

  /** Stimme abgeben bzw. ändern. @returns {boolean} angenommen */
  choose(seat, id) {
    if (this.phase !== 'open' || !this.candidates.includes(id)) return false;
    if (this.votes.get(seat) === id) return false;
    this.votes.set(seat, id);
    return true;
  }

  /** Stimmen von Plätzen streichen, die nicht mehr aktiv sind. @returns {boolean} ob sich etwas geändert hat */
  prune(activeIds) {
    const keep = new Set(activeIds);
    let changed = false;
    for (const seat of [...this.votes.keys()]) {
      if (!keep.has(seat)) {
        this.votes.delete(seat);
        changed = true;
      }
    }
    return changed;
  }

  /** Haben alle aktiven Plätze gewählt? (Niemand aktiv → false: dann bricht der TV ab) */
  allIn(activeIds) {
    const ids = [...activeIds];
    return ids.length > 0 && ids.every((id) => this.votes.has(id));
  }

  /** Restzeit in ms (nur in der Wahl-Phase sinnvoll). */
  left(now = Date.now()) {
    return Math.max(0, this.deadline - now);
  }

  /**
   * Auszählen und in die Phase „reveal“ wechseln. redraw: Der Sieger passt nicht mehr zur Spielerzahl → neues Los
   * unter den noch passenden (die Stimmen bleiben zur Anzeige stehen, entscheiden aber nicht mehr).
   * Stimmen nur für nicht mehr passende Spiele (`stale`) zählen ebenfalls als neues Los.
   * @returns {string|null} Sieger (null: keins passt)
   */
  close(activeIds, fits, rng = Math.random, { redraw = false } = {}) {
    const res = tally(this.candidates, this.votes, activeIds, fits, rng);
    if (redraw && res.winner) {
      const lot = tally(this.candidates, new Map(), activeIds, fits, rng);
      Object.assign(res, { winner: lot.winner, top: lot.top, tie: false, empty: false, stale: false });
    }
    // Gewählt wurde nur, was nicht mehr passt: wie ein neues Los anzeigen („Auswahl passt nicht mehr – neu gelost“)
    this.result = { ...res, redraw: redraw || res.stale };
    this.phase = res.winner ? 'reveal' : 'open';
    return res.winner;
  }
}
