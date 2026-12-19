// Reaktionen (😂 👏 …), die Spieler jederzeit vom Handy an den TV schicken – reine Logik ohne DOM.
// Handy und TV nutzen dieselbe Drossel: der TV entscheidet verbindlich, das Handy zeigt die
// Abklingzeit sofort an (ohne auf eine Antwort zu warten).

/** Feste Auswahl – Reihenfolge = Reihenfolge der Leiste am Handy. */
export const REACTIONS = [
  { id: 'laugh', emoji: '😂', label: 'Lachen' },
  { id: 'clap', emoji: '👏', label: 'Applaus' },
  { id: 'shock', emoji: '😱', label: 'Schock' },
  { id: 'fire', emoji: '🔥', label: 'Feuer' },
  { id: 'poo', emoji: '💩', label: 'Mist' },
  { id: 'cheers', emoji: '🥂', label: 'Prost' },
];
export const reactionById = (id) => REACTIONS.find((r) => r.id === id) ?? null;

/** Mindestabstand zweier Reaktionen eines Spielers. */
export const REACT_GAP_MS = 700;
/** Wer mehr als BURST_MAX Reaktionen in BURST_WINDOW_MS schickt, muss COOLDOWN_MS pausieren. */
export const BURST_MAX = 10;
export const BURST_WINDOW_MS = 10_000;
export const COOLDOWN_MS = 5000;

/**
 * Drossel je Absender (Sitzplatz am TV, ein Eintrag am Handy).
 * hit(key, now) → { ok: true } oder { ok: false, until } (bis dahin wird alles verworfen).
 * Eine Reaktion, die die Abklingzeit auslöst, geht selbst noch durch – erst die nächsten werden verworfen.
 */
export class ReactLimiter {
  constructor({ gap = REACT_GAP_MS, burst = BURST_MAX, window = BURST_WINDOW_MS, cooldown = COOLDOWN_MS } = {}) {
    Object.assign(this, { gap, burst, window, cooldown });
    /** key → { times: number[], until: number } */
    this.state = new Map();
  }

  hit(key, now) {
    let s = this.state.get(key);
    if (!s) this.state.set(key, (s = { times: [], until: 0 }));
    if (now < s.until) return { ok: false, until: s.until };
    const last = s.times[s.times.length - 1];
    if (last !== undefined && now - last < this.gap) return { ok: false, until: last + this.gap };
    s.times = s.times.filter((t) => now - t < this.window);
    s.times.push(now);
    if (s.times.length >= this.burst) {
      s.until = now + this.cooldown;
      s.times = [];
      return { ok: true, until: s.until };
    }
    return { ok: true, until: now + this.gap };
  }

  /** Abklingzeit des Absenders (0 = frei). */
  blockedUntil(key, now) {
    const s = this.state.get(key);
    if (!s) return 0;
    const last = s.times[s.times.length - 1];
    const until = Math.max(s.until, last !== undefined ? last + this.gap : 0);
    return until > now ? until : 0;
  }

  forget(key) {
    this.state.delete(key);
  }
}
