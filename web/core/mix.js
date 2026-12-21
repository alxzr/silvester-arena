// Party-Mix: mehrere Spiele in kurzer Fassung hintereinander, am Ende die Siegerehrung.
import { shuffle } from '../shared/util.js';

/** Kurze Einstellungen je Spiel, damit ein Mix-Spiel ca. 5–8 Minuten dauert. */
export const MIX_OPTIONS = {
  golf: { holes: 3 },
  draw: { rounds: 1, time: 60, words: 'mixed' },
  estimate: { rounds: 5, time: 40 },
  emoji: { rounds: 6, cat: 'all' },
  confess: { rounds: 6, spice: 'spicy' },
  whowould: { rounds: 6, spice: 'spicy' },
  timing: { rounds: 5 },
  blei: { per: 1 },
  tiel: { time: 60 },
  kork: { time: 60 },
  fib: { rounds: 8, time: 15 },
  slk: { rounds: 2, time: 45 },
};

/**
 * Mix-Länge „Kurz“: weniger Runden je Spiel (die Spiele nehmen diese Rundenzahlen auch unterhalb ihrer Auswahl an).
 * Spiele ohne Eintrag laufen schon in der kürzesten Fassung (Minigolf 3 Bahnen, Malen 1 Runde, Action-Spiele 60 s).
 */
export const MIX_SHORT = {
  estimate: { rounds: 3 },
  emoji: { rounds: 4 },
  confess: { rounds: 4 },
  whowould: { rounds: 4 },
  timing: { rounds: 3 },
  fib: { rounds: 5 },
  slk: { rounds: 1 },
};

/** Spiele mit Schärfe-Option: der Mix-Schalter „Harmlos / Frech“ setzt sie (Standard: frech). */
export const MIX_SPICY = ['confess', 'whowould'];

/** Einstellungen des Party-Mix: Ton ('mild' | 'spicy') und Länge ('short' | 'normal'); Unbekanntes → Standard. */
export function mixSettings(s) {
  return { tone: s?.tone === 'mild' ? 'mild' : 'spicy', length: s?.length === 'short' ? 'short' : 'normal' };
}

/** Optionen eines Mix-Spiels zu den Einstellungen (Standard = wie bisher: frech, normal lang). */
export function mixOptions(id, settings = null) {
  const { tone, length } = mixSettings(settings);
  const opts = { ...(MIX_OPTIONS[id] ?? {}), ...(length === 'short' ? MIX_SHORT[id] ?? {} : {}) };
  if (MIX_SPICY.includes(id)) opts.spice = tone;
  return opts;
}

/** Kurznamen für die Auswahl-Chips am Handy (sonst der Spieltitel). */
export const MIX_LABELS = {
  golf: 'Minigolf',
  tiel: 'Hauben',
  kork: 'Korken',
  draw: 'Malen',
  estimate: 'Schätzen',
  emoji: 'Emoji',
  fib: 'Flunkern',
  confess: 'Herz',
  whowould: 'Wer von uns',
  timing: 'Zeitgefühl',
  blei: 'Blei',
  slk: 'Stadt-Land',
};

/** Mindestens so viele Spiele müssen für den Mix ausgewählt bleiben. */
export const MIX_MIN_PICK = 2;

/**
 * Bereinigt eine Abwahl-Liste: nur bekannte Spiel-IDs, ohne Doppelte, und es bleiben immer
 * mindestens MIX_MIN_PICK Spiele ausgewählt (sonst wird nichts abgewählt).
 * @returns {string[]} abgewählte IDs
 */
export function cleanMixOff(games, off) {
  const ids = new Set(games.map((g) => g.id));
  const list = [...new Set(Array.isArray(off) ? off : [])].filter((id) => ids.has(id));
  return games.length - list.length >= Math.min(MIX_MIN_PICK, games.length) ? list : [];
}

/**
 * Stellt die Spielfolge zusammen: nur Spiele, die zur Spielerzahl passen, keine Wiederholung
 * solange es noch andere gibt, und nicht zweimal dasselbe direkt hintereinander.
 * `pick` (optional): nur diese Spiel-IDs kommen in Frage (Auswahl der Spielleitung).
 * `settings` (optional): Ton und Länge (mixSettings) – ändern nur die Optionen, nicht die Reihenfolge.
 * @param {{id:string,minPlayers:number,maxPlayers:number}[]} games
 * @param {Iterable<string>|null} [pick]
 */
export function planMix(games, playerCount, count, rng = Math.random, pick = null, settings = null) {
  const allowed = pick ? new Set(pick) : null;
  const fit = games.filter((g) => playerCount >= g.minPlayers && playerCount <= g.maxPlayers && (!allowed || allowed.has(g.id)));
  if (!fit.length) return [];
  const plan = [];
  while (plan.length < count) {
    let bag = shuffle([...fit], rng);
    if (plan.length && bag.length > 1 && bag[0].id === plan[plan.length - 1]) bag.push(bag.shift());
    for (const g of bag) if (plan.length < count) plan.push(g.id);
  }
  return plan.map((id) => ({ game: id, options: mixOptions(id, settings) }));
}

export class Mix {
  /**
   * @param {Iterable<string>|null} [pick] Auswahl der Spielleitung – gilt auch für Ersatzspiele
   * @param {{tone?:string,length?:string}|null} [settings] Ton und Länge – gelten auch für Ersatzspiele
   */
  constructor(plan, pick = null, settings = null) {
    this.plan = plan;
    this.pick = pick ? [...pick] : null;
    this.settings = mixSettings(settings);
    this.index = -1;
    /** Zuletzt angezeigte Vorschau { key, plan } (siehe preview) */
    this.previewed = null;
  }

  get total() {
    return this.plan.length;
  }

  /** nächster Eintrag oder null, wenn der Mix vorbei ist */
  next() {
    this.index++;
    return this.plan[this.index] ?? null;
  }

  peek() {
    return this.plan[this.index + 1] ?? null;
  }

  get done() {
    return this.index >= this.plan.length - 1;
  }

  /**
   * Hat sich die Spielerzahl geändert, werden kommende Spiele, die nicht mehr passen, durch passende
   * ersetzt (bzw. gestrichen, wenn gar keins passt). Bereits gespielte bleiben unverändert.
   */
  adapt(games, playerCount, rng = Math.random) {
    // Niemand aktiv (alle setzen aus, alle Handys gesperrt): nichts streichen – der Mix wartet, bis jemand zurück ist
    if (!(playerCount > 0)) return false;
    // Eine Vorschau für genau diesen Stand gab es schon: dieselben Ersatzspiele nehmen, die am TV angekündigt waren
    const shown = this.previewed?.key === this.previewKey(playerCount) ? this.previewed.plan : null;
    this.previewed = null;
    if (shown) {
      const changed = shown.length !== this.plan.length || shown.some((e, i) => e !== this.plan[i]);
      this.plan = shown;
      return changed;
    }
    const fits = (id) => {
      const g = games.find((x) => x.id === id);
      return g && playerCount >= g.minPlayers && playerCount <= g.maxPlayers;
    };
    const rest = this.plan.slice(this.index + 1);
    if (rest.every((e) => fits(e.game))) return false;
    const pool = planMix(games, playerCount, rest.length, rng, this.pick, this.settings);
    let k = 0;
    const next = rest.map((e) => (fits(e.game) ? e : pool[k++] ?? null)).filter(Boolean);
    this.plan = [...this.plan.slice(0, this.index + 1), ...next];
    return true;
  }

  previewKey(playerCount) {
    return `${this.index}|${playerCount}|${this.plan.map((e) => e.game).join(',')}`;
  }

  /**
   * Plan, wie er mit dieser Spielerzahl aussähe – ohne den Mix zu verändern (Anzeige am TV und am Handy).
   * Das Ergebnis wird gemerkt: Bleibt es bei der Spielerzahl, übernimmt adapt() genau diese Ersatzspiele.
   */
  preview(games, playerCount, rng = Math.random) {
    if (!(playerCount > 0)) return this.plan;
    const key = this.previewKey(playerCount);
    if (this.previewed?.key !== key) {
      const copy = new Mix(this.plan, this.pick, this.settings);
      copy.index = this.index;
      copy.adapt(games, playerCount, rng);
      this.previewed = { key, plan: copy.plan };
    }
    return this.previewed.plan;
  }
}

/**
 * Sieger eines Party-Mix: wer im Mix die meisten Abendpunkte geholt hat (Stand jetzt minus Stand bei Mix-Start),
 * nur unter den Mitspielern des Mix. Gleichstand → mehrere Sieger; niemand mit Punkten → [].
 */
export function mixWinners(players, startTotals, mixPlayers) {
  const gains = players.filter((p) => mixPlayers?.has(p.id)).map((p) => ({ id: p.id, gain: p.total - (startTotals?.get(p.id) ?? 0) }));
  const best = Math.max(0, ...gains.map((g) => g.gain));
  return best > 0 ? gains.filter((g) => g.gain === best).map((g) => g.id) : [];
}
