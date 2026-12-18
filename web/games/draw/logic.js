// Malen & Raten – reine Spiellogik (Zeit wird von außen als `now` übergeben).
import { normalizeGuess, levenshtein, shuffle, makeRng, rankBy } from '../../shared/util.js';

export const DEFAULTS = { rounds: 2, drawTimeMs: 80_000, chooseTimeMs: 15_000, options: 3 };

/**
 * Phasen: 'choose' → 'draw' → 'reveal' → (nächster Zug) … → 'done'
 */
export class DrawGame {
  /**
   * @param {object} o
   * @param {{id:string,name:string}[]} o.players  Reihenfolge = Zeichenreihenfolge
   * @param {{word:string, author?:string|null}[]} o.words  Wortpool
   */
  constructor({ players, words, fallback = [], rounds = DEFAULTS.rounds, drawTimeMs = DEFAULTS.drawTimeMs, rng = makeRng() }) {
    if (players.length < 2) throw new Error('Malen & Raten braucht mindestens 2 Spieler');
    this.players = players.map((p) => ({ id: p.id, name: p.name }));
    this.rng = rng;
    this.drawTimeMs = drawTimeMs;
    this.pool = shuffle(dedupe(words), rng);
    this.fallback = shuffle(dedupe(fallback), rng);
    this.used = new Set();
    this.turns = [];
    for (let r = 0; r < rounds; r++) for (const p of this.players) this.turns.push(p.id);
    this.turnIndex = -1;
    this.scores = Object.fromEntries(this.players.map((p) => [p.id, 0]));
    /** wie oft die Zeichnung von jemandem erraten wurde (für „Picasso des Abends“) */
    this.drawerHits = {};
    this.phase = 'idle';
    this.skipped = new Set();
  }

  get drawer() {
    return this.turns[this.turnIndex];
  }

  get guessers() {
    return this.players.map((p) => p.id).filter((id) => id !== this.drawer && !this.skipped.has(id));
  }

  /** Startet den nächsten Zug (Wortwahl). Gibt false zurück, wenn das Spiel vorbei ist. */
  nextTurn() {
    do this.turnIndex++;
    while (this.turnIndex < this.turns.length && this.skipped.has(this.turns[this.turnIndex]));
    if (this.turnIndex >= this.turns.length) {
      this.phase = 'done';
      return false;
    }
    this.phase = 'choose';
    this.word = null;
    this.correct = []; // [{id, points}]
    this.options = this.pickOptions(DEFAULTS.options);
    return true;
  }

  /**
   * Eigene Begriffe eines anderen Mitspielers würden diesem die Lösung verraten:
   * erlaubt sind Begriffe ohne Autor, vom Zeichner selbst oder von Abwesenden.
   */
  pickOptions(n) {
    const names = new Set(this.players.map((p) => p.name.toLowerCase()));
    const drawerName = this.players.find((p) => p.id === this.drawer).name.toLowerCase();
    const allowed = (w) => {
      if (!w.author) return true;
      const a = w.author.toLowerCase();
      return a === drawerName || !names.has(a);
    };
    let fresh = this.pool.filter((w) => !this.used.has(w.word) && allowed(w));
    if (fresh.length < n) {
      // Pool erschöpft: wieder von vorn, aber weiterhin ohne verratene Begriffe.
      this.used.clear();
      fresh = shuffle(this.pool.filter(allowed), this.rng);
    }
    const picks = fresh.slice(0, n).map((w) => w.word);
    // Zu wenig erlaubte Begriffe (z. B. „Nur eigene“ und alle stammen von Mitspielenden) → mit Reserve auffüllen
    for (const w of this.fallback) {
      if (picks.length >= n) break;
      if (!picks.includes(w.word) && !this.used.has(w.word)) picks.push(w.word);
    }
    picks.forEach((w) => this.used.add(w));
    return picks;
  }

  /** Zeichner wählt (oder Zeit abgelaufen → index fehlt → Zufall). */
  choose(playerId, index, now) {
    if (this.phase !== 'choose' || playerId !== this.drawer || !this.options.length) return false;
    const i = Number.isInteger(index) && index >= 0 && index < this.options.length
      ? index
      : Math.floor(this.rng() * this.options.length);
    this.word = this.options[i];
    this.phase = 'draw';
    this.drawStart = now;
    this.deadline = now + this.drawTimeMs;
    return true;
  }

  /** @returns {'correct'|'close'|'wrong'|'ignored'} */
  guess(playerId, text, now) {
    if (this.phase !== 'draw' || playerId === this.drawer) return 'ignored';
    if (this.correct.some((c) => c.id === playerId)) return 'ignored';
    if (!this.scores.hasOwnProperty(playerId)) return 'ignored';
    const g = normalizeGuess(text);
    const target = normalizeGuess(this.word);
    if (!g) return 'ignored';
    if (g === target) {
      const remaining = Math.max(0, this.deadline - now) / this.drawTimeMs;
      const first = this.correct.length === 0 ? 50 : 0;
      const points = 50 + Math.round(250 * remaining) + first;
      this.correct.push({ id: playerId, points });
      this.scores[playerId] += points;
      this.scores[this.drawer] += 80;
      this.drawerHits[this.drawer] = (this.drawerHits[this.drawer] ?? 0) + 1;
      if (this.allGuessed()) this.reveal();
      return 'correct';
    }
    // „Knapp“ wird nicht im Verlauf gezeigt – also auch alles, was die Lösung enthält („die Maus“, „Mäuse“)
    if (target.length >= 3 && g.includes(target)) return 'close';
    if (g.length >= 4 && target.includes(g)) return 'close';
    const tolerance = target.length >= 8 ? 2 : target.length >= 4 ? 1 : 0;
    if (tolerance && levenshtein(g, target) <= tolerance) return 'close';
    // Umlaut-Plural („Mäuse“ → mause ~ maus)
    const flat = (x) => x.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u');
    if (target.length >= 4 && levenshtein(flat(g), flat(target)) <= Math.max(1, tolerance)) return 'close';
    return 'wrong';
  }

  allGuessed() {
    const open = this.guessers.filter((id) => !this.correct.some((c) => c.id === id));
    return open.length === 0;
  }

  /** Zeit abgelaufen? Dann aufdecken. */
  tick(now) {
    if (this.phase === 'draw' && now >= this.deadline) this.reveal();
  }

  reveal() {
    this.phase = 'reveal';
  }

  /**
   * Hinweis „_ _ R _ _“: ab der Hälfte der Zeit werden schrittweise Buchstaben
   * aufgedeckt (max. ein Drittel des Wortes). Leerzeichen/Bindestriche bleiben sichtbar.
   */
  hint(now) {
    if (!this.word) return '';
    const chars = [...this.word];
    const letterIdx = chars.map((c, i) => (/[\p{L}\p{N}]/u.test(c) ? i : -1)).filter((i) => i >= 0);
    let show = 0;
    if (this.phase === 'reveal' || this.phase === 'done') show = letterIdx.length;
    else if (this.phase === 'draw') {
      const progress = (now - this.drawStart) / this.drawTimeMs;
      const maxShow = Math.floor(letterIdx.length / 3);
      show = progress < 0.5 ? 0 : Math.min(maxShow, Math.floor(((progress - 0.5) / 0.5) * (maxShow + 1)));
    }
    // feste, vom Wort abhängige Reihenfolge, damit der Hinweis nicht springt
    const order = shuffle(letterIdx, makeRng(hash(this.word)));
    const visible = new Set(order.slice(0, show));
    return chars.map((c, i) => (letterIdx.includes(i) && !visible.has(i) ? '_' : c)).join(' ');
  }

  /** Spieler weg: als Zeichner wird sein Zug beendet, als Rater zählt er nicht mehr. */
  dropPlayer(id) {
    this.skipped.add(id);
    // Ohne verbleibende Ratende nicht „niemand hat’s erraten“ aufdecken – das Spiel pausiert ohnehin
    if (this.phase === 'draw' && (this.correct.length > 0 || this.guessers.length > 0) && this.allGuessed()) this.reveal();
    if ((this.phase === 'choose' || this.phase === 'draw') && id === this.drawer) this.reveal();
  }

  restorePlayer(id) {
    this.skipped.delete(id);
  }

  ranking() {
    return rankBy(
      this.players.map((p) => ({ id: p.id, score: this.scores[p.id] })),
      (a, b) => b.score - a.score,
    );
  }
}

function dedupe(words) {
  const seen = new Set();
  const out = [];
  for (const w of words) {
    const key = normalizeGuess(w.word);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ word: w.word.trim(), author: w.author ?? null });
  }
  return out;
}

function hash(s) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return h >>> 0;
}
