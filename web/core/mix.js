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
};

/**
 * Stellt die Spielfolge zusammen: nur Spiele, die zur Spielerzahl passen, keine Wiederholung
 * solange es noch andere gibt, und nicht zweimal dasselbe direkt hintereinander.
 * @param {{id:string,minPlayers:number,maxPlayers:number}[]} games
 */
export function planMix(games, playerCount, count, rng = Math.random) {
  const fit = games.filter((g) => playerCount >= g.minPlayers && playerCount <= g.maxPlayers);
  if (!fit.length) return [];
  const plan = [];
  while (plan.length < count) {
    let bag = shuffle([...fit], rng);
    if (plan.length && bag.length > 1 && bag[0].id === plan[plan.length - 1]) bag.push(bag.shift());
    for (const g of bag) if (plan.length < count) plan.push(g.id);
  }
  return plan.map((id) => ({ game: id, options: { ...(MIX_OPTIONS[id] ?? {}) } }));
}

export class Mix {
  constructor(plan) {
    this.plan = plan;
    this.index = -1;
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
    const fits = (id) => {
      const g = games.find((x) => x.id === id);
      return g && playerCount >= g.minPlayers && playerCount <= g.maxPlayers;
    };
    const rest = this.plan.slice(this.index + 1);
    if (rest.every((e) => fits(e.game))) return false;
    const pool = planMix(games, playerCount, rest.length, rng);
    let k = 0;
    const next = rest.map((e) => (fits(e.game) ? e : pool[k++] ?? null)).filter(Boolean);
    this.plan = [...this.plan.slice(0, this.index + 1), ...next];
    return true;
  }
}
