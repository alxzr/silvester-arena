// Malen & Raten – reine Spiellogik (Zeit wird von außen als `now` übergeben).
import { normalizeGuess, shuffle, makeRng, rankBy, hasOwn } from '../../shared/util.js';
import { difficulty, LEVELS } from './levels.js';
import { DEFAULT_WORDS, ADULT } from './words.js';

export const DEFAULTS = { rounds: 2, drawTimeMs: 80_000, chooseTimeMs: 15_000, options: 3 };

// ---- Tipp-Vergleich ----

const ARTICLES = /^(der|die|das|den|dem|des|ein|eine|einen|einem|einer|eines)\s+/i;
/** Vergleichsform ohne Artikel: klein, Umlaute ausgeschrieben, ohne Leer- und Bindestriche. */
const norm = (text) => normalizeGuess(String(text ?? '').trim().replace(ARTICLES, ''));
/** Zusätzlich Umlaute „flach“ (ae → a …), für Eingaben ohne Pünktchen („Schildkrote“). */
const flat = (x) => x.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u').replace(/ss/g, 's');
const PLURAL = ['e', 'n', 'en', 's', 'er', 'nen'];
/** Vergleichsform für die Liste bekannter Begriffe. */
export const wordKey = (w) => flat(norm(w));
let builtin = null;
/** Alle mitgelieferten Begriffe (Vergleichsform) – „Toast“ ist nicht die Mehrzahl von „Toaster“. */
const builtinKeys = () => (builtin ?? (builtin = new Set([...DEFAULT_WORDS, ...ADULT].map(wordKey))));

/** Ein- und Mehrzahl desselben Begriffs (Hund/Hunde, Maus/Mäuse, Kerze/Kerzen, Auto/Autos). */
function pluralOf(a, b) {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length < 4) return false;
  return PLURAL.some((suf) => long === short + suf);
}

/** Tippfehler-Abstand (Levenshtein mit Vertauschung zweier Nachbarbuchstaben als 1 Fehler). */
export function typoDistance(a, b) {
  const m = a.length;
  const n = b.length;
  let prev2 = null;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
    }
    prev2 = prev;
    prev = cur;
  }
  return prev[n];
}

/** Erlaubte Tippfehler je nach Wortlänge. */
export const typoTolerance = (len) => (len >= 9 ? 2 : len >= 4 ? 1 : 0);

/**
 * Vergleicht einen Tipp mit dem gesuchten Begriff.
 * - 'correct': gleich bis auf Groß/Klein, Umlaute/ß-Schreibung, Leer-/Bindestriche, Artikel,
 *   Ein-/Mehrzahl.
 * - 'close': knapp daneben (Tippfehler, enthält den Begriff, Teil eines langen Begriffs) –
 *   das erfährt nur, wer getippt hat.
 * - 'wrong' sonst, 'empty' bei leerer Eingabe.
 */
export function judgeGuess(guess, word, known = builtinKeys()) {
  const g = norm(guess);
  const t = norm(word);
  if (!g) return 'empty';
  if (g === t) return 'correct';
  const fg = flat(g);
  const ft = flat(t);
  if (fg === ft) return 'correct';
  // Ein- und Mehrzahl – aber nicht, wenn der Tipp selbst ein anderer bekannter Begriff ist (Burg/Burger)
  if (pluralOf(fg, ft) && !known.has(fg)) return 'correct';
  const tol = typoTolerance(t.length);
  if (tol && Math.min(typoDistance(g, t), typoDistance(fg, ft)) <= tol) return 'close';
  // Plural mit Tippfehler („Hundn“ → hund)
  if (ft.length >= 4 && PLURAL.some((suf) => fg.endsWith(suf) && typoDistance(fg.slice(0, -suf.length), ft) <= 1)) return 'close';
  if (ft.length >= 3 && fg.includes(ft)) return 'close';
  if (fg.length >= 4 && ft.includes(fg) && fg.length >= ft.length * 0.4) return 'close';
  return 'wrong';
}

// ---- Wertung ----

/** Bonus für die ersten Treffer eines Zugs. */
export const ORDER_BONUS = [50, 20];
const round5 = (x) => Math.round(x / 5) * 5;

/**
 * Punkte fürs Erraten: 50 + bis zu 250 nach Restzeit, +50 für den Ersten (+20 für den Zweiten),
 * mal Schwierigkeit (leicht ×1, mittel ×1,25, schwer ×1,5).
 * Mit nur einem Ratenden (zu zweit) gibt es kein Rennen und keinen Erster-Bonus – sonst läge der
 * Maler bei jedem erkannten Bild hinter dem Rater (bei 70 % Restzeit 235 zu 275, ohne Bonus 235 zu 225).
 * @param {number} rest  Anteil der verbleibenden Zeit (0..1)
 * @param {number} order 0 = erster Treffer
 * @param {number} [raters]  wie viele mitraten (ohne Zeichner); unter zwei kein Reihenfolge-Bonus
 */
export function guessPoints(rest, order, level = 2, raters = DRAWER_BASE_RATERS) {
  const r = Math.max(0, Math.min(1, rest));
  const bonus = raters >= 2 ? ORDER_BONUS[order] ?? 0 : 0;
  return round5((50 + 250 * r + bonus) * LEVELS[level].mult);
}

/** Auf so viele Ratende ist die Maler-Wertung geeicht (zu viert: drei Ratende, Gewicht 1). */
export const DRAWER_BASE_RATERS = 3;

/**
 * Punkte für den Zeichner je Treffer: 25 + bis zu 75 nach Restzeit, mal Schwierigkeit,
 * mal 3 / Anzahl Ratende (zu viert ×1, zu dritt ×1,5, zu zweit ×3). So bringt ein Bild, das alle
 * erkennen, bei jeder Spielerzahl gleich viel – zu zweit verschenkte gutes Malen sonst Punkte
 * (Rater 275, Maler 78 bei 70 % Restzeit).
 * @param {number} raters  wie viele zu Zugbeginn mitraten (ohne Zeichner)
 */
export function drawerPoints(rest, level = 2, raters = DRAWER_BASE_RATERS) {
  const r = Math.max(0, Math.min(1, rest));
  const weight = DRAWER_BASE_RATERS / Math.max(1, Math.min(DRAWER_BASE_RATERS, raters || DRAWER_BASE_RATERS));
  return round5((25 + 75 * r) * LEVELS[level].mult * weight);
}

// ---- Hinweise ----

const isLetter = (c) => /[\p{L}\p{N}]/u.test(c);

/** Wie viele Buchstaben bei Fortschritt `progress` (0..1) aufgedeckt sind. */
export function hintCount(letters, progress) {
  const max = letters <= 3 ? 1 : Math.max(1, Math.floor(letters * 0.35));
  const from = 0.35;
  const to = 0.85;
  if (progress < from) return 0;
  // gleichmäßig verteilt: der erste bei 35 %, der letzte bei 85 % der Zeit
  const step = max > 1 ? (to - from) / (max - 1) : 1;
  return Math.min(max, 1 + Math.floor((progress - from) / step + 1e-9));
}

/**
 * Hinweis „_ _ R _ _“ (Zeichen durch Leerzeichen getrennt). Leer- und Satzzeichen sind sichtbar.
 * Die Reihenfolge der aufgedeckten Buchstaben hängt nur vom Wort ab (springt nicht).
 */
export function hintFor(word, progress) {
  const chars = [...word];
  const letterIdx = chars.map((c, i) => (isLetter(c) ? i : -1)).filter((i) => i >= 0);
  const show = progress >= 1 ? letterIdx.length : hintCount(letterIdx.length, progress);
  const order = shuffle(letterIdx, makeRng(hash(word)));
  const visible = new Set(order.slice(0, show));
  return chars.map((c, i) => (isLetter(c) && !visible.has(i) ? '_' : c)).join(' ');
}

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
    /** bekannte Begriffe (mitgelieferte und eigene) – für den Plural-Vergleich */
    this.known = new Set([...builtinKeys(), ...[...this.pool, ...this.fallback].map((w) => wordKey(w.word))]);
    this.used = new Set();
    this.turns = [];
    for (let r = 0; r < rounds; r++) for (const p of this.players) this.turns.push(p.id);
    this.turnIndex = -1;
    this.scores = Object.fromEntries(this.players.map((p) => [p.id, 0]));
    /** Verlauf aller Züge – für Auszeichnungen */
    this.history = [];
    this.phase = 'idle';
    this.skipped = new Set();
    this.awayLeft = null;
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
    this.level = 2;
    this.correct = []; // [{id, points, ms}]
    this.guesses = {}; // id → Anzahl Tipps
    this.awayLeft = null;
    this.options = this.pickOptions(DEFAULTS.options);
    return true;
  }

  /**
   * Drei Vorschläge, möglichst je einer leicht, mittel und schwer (sortiert).
   * Eigene Begriffe eines anderen Mitspielers würden diesem die Lösung verraten:
   * erlaubt sind Begriffe ohne Autor, vom Zeichner selbst oder von Abwesenden.
   * Ist ein erlaubter eigener Begriff übrig, ist (mindestens) einer davon dabei.
   * @returns {{word:string, level:number, own:boolean}[]}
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
    const picks = [];
    const take = (w) => {
      if (w && !picks.some((p) => p.word === w.word)) picks.push({ word: w.word, level: difficulty(w.word), own: !!w.author });
    };
    take(fresh.find((w) => w.author));
    for (const level of [1, 2, 3]) {
      if (picks.length >= n) break;
      if (picks.some((p) => p.level === level)) continue;
      take(fresh.find((w) => difficulty(w.word) === level && !picks.some((p) => p.word === w.word)));
    }
    for (const w of fresh) {
      if (picks.length >= n) break;
      take(w);
    }
    // Zu wenig erlaubte Begriffe (z. B. „Nur eigene“ und alle stammen von Mitspielenden) → mit Reserve auffüllen
    for (const w of this.fallback) {
      if (picks.length >= n) break;
      if (!this.used.has(w.word)) take({ word: w.word });
    }
    picks.forEach((w) => this.used.add(w.word));
    return picks.sort((a, b) => a.level - b.level);
  }

  /** Zeichner wählt (oder Zeit abgelaufen → index fehlt → Zufall). */
  choose(playerId, index, now) {
    if (this.phase !== 'choose' || playerId !== this.drawer || !this.options.length) return false;
    const i = Number.isInteger(index) && index >= 0 && index < this.options.length
      ? index
      : Math.floor(this.rng() * this.options.length);
    this.word = this.options[i].word;
    this.level = this.options[i].level;
    this.phase = 'draw';
    this.raters = this.guessers.length; // Gewicht der Maler-Punkte (drawerPoints) – sinkt im Zug nicht, steigt nur mit Rückkehrern (guess)
    this.drawStart = now;
    this.deadline = now + this.drawTimeMs;
    this.awayLeft = null;
    return true;
  }

  /** Verbleibende Zeichenzeit (steht still, solange der Zeichner weg ist). */
  remaining(now) {
    if (this.phase !== 'draw') return 0;
    return Math.max(0, this.awayLeft ?? this.deadline - now);
  }

  /** Anteil verbleibender Zeit (0..1). */
  rest(now) {
    return this.remaining(now) / this.drawTimeMs;
  }

  /**
   * @returns {'correct'|'close'|'wrong'|'ignored'}
   */
  guess(playerId, text, now) {
    if (this.phase !== 'draw' || playerId === this.drawer || this.awayLeft !== null) return 'ignored';
    if (this.correct.some((c) => c.id === playerId)) return 'ignored';
    if (!hasOwn(this.scores, playerId)) return 'ignored';
    const res = judgeGuess(text, this.word, this.known);
    if (res === 'empty') return 'ignored';
    this.guesses[playerId] = (this.guesses[playerId] ?? 0) + 1;
    if (res !== 'correct') return res;
    const rest = this.rest(now);
    // Wer bei der Wortwahl fehlte und im Zug zurückkam, rät wieder mit: Das Gewicht richtet sich dann nach
    // max(Ratende zu Zugbeginn, Ratende jetzt), und die Maler-Punkte des Zugs werden damit neu gerechnet –
    // sonst bekäme der Maler für den Rückkehrer das doppelte Gewicht (zu dritt 470 statt 230).
    // Wer im Zug geht, senkt das Gewicht nicht (max hält das vom Zugbeginn).
    this.raters = Math.max(this.raters ?? 0, this.guessers.length);
    const points = guessPoints(rest, this.correct.length, this.level, this.raters);
    const ms = this.drawTimeMs - this.remaining(now);
    this.correct.push({ id: playerId, points, ms, rest });
    this.scores[playerId] += points;
    const gain = this.correct.reduce((sum, c) => sum + drawerPoints(c.rest, this.level, this.raters), 0);
    this.scores[this.drawer] += gain - (this.drawerGain ?? 0);
    this.drawerGain = gain;
    if (this.allGuessed()) this.reveal();
    return 'correct';
  }

  allGuessed() {
    const open = this.guessers.filter((id) => !this.correct.some((c) => c.id === id));
    return open.length === 0;
  }

  /** Zeit abgelaufen? Dann aufdecken. */
  tick(now) {
    if (this.phase === 'draw' && this.awayLeft === null && now >= this.deadline) this.reveal();
  }

  reveal() {
    if (this.phase === 'reveal' || this.phase === 'done') return;
    if (this.phase === 'draw' || this.phase === 'choose') {
      this.history.push({
        drawer: this.drawer,
        word: this.word,
        level: this.level,
        correct: [...(this.correct ?? [])],
        guessers: this.guessers.length,
        guesses: { ...this.guesses },
      });
    }
    this.phase = 'reveal';
    this.drawerGain = 0;
  }

  /** Der Zeichner ist (vorerst) weg: Uhr anhalten, Tipps ruhen lassen. */
  drawerAway(now) {
    if (this.phase === 'draw' && this.awayLeft === null) this.awayLeft = Math.max(0, this.deadline - now);
  }

  /** Zeichner wieder da: Uhr läuft weiter (mindestens 10 s, damit noch etwas geht). */
  drawerBack(now) {
    if (this.phase === 'draw' && this.awayLeft !== null) {
      this.deadline = now + Math.max(10_000, this.awayLeft);
      this.drawStart = this.deadline - this.drawTimeMs;
      this.awayLeft = null;
    }
  }

  get away() {
    return this.awayLeft !== null;
  }

  /**
   * Hinweis „_ _ R _ _“: ab gut einem Drittel der Zeit werden nach und nach Buchstaben
   * aufgedeckt (gut ein Drittel des Wortes). Leerzeichen/Bindestriche bleiben sichtbar.
   */
  hint(now) {
    if (!this.word) return '';
    if (this.phase === 'reveal' || this.phase === 'done') return hintFor(this.word, 1.01);
    if (this.phase !== 'draw') return hintFor(this.word, 0);
    return hintFor(this.word, Math.min(0.999, 1 - this.rest(now)));
  }

  /** Spieler weg: als Zeichner wird sein Zug beendet, als Rater zählt er nicht mehr. */
  dropPlayer(id) {
    this.skipped.add(id);
    if ((this.phase === 'choose' || this.phase === 'draw') && id === this.drawer) {
      this.awayLeft = null;
      this.reveal();
      return;
    }
    // Ohne verbleibende Ratende nicht „niemand hat’s erraten“ aufdecken – das Spiel pausiert ohnehin
    if (this.phase === 'draw' && (this.correct.length > 0 || this.guessers.length > 0) && this.allGuessed()) this.reveal();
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

  /**
   * Auszeichnungen aus dem Verlauf:
   * - picasso: Zeichner, dessen Bilder im Schnitt am schnellsten erraten wurden (ms bis zum 1. Treffer)
   * - seer: schnellster Einzeltreffer {id, ms, word}
   * - abstract: Zeichner → Anzahl Bilder, die niemand erriet (bei mindestens einem Ratenden;
   *   leere Leinwand zählt nicht – dafür setzt der TV `drawn` im Verlauf)
   * - chatter: id → Anzahl Tipps
   */
  stats() {
    const firstHit = {};
    const abstract = {};
    const chatter = {};
    let seer = null;
    for (const t of this.history) {
      if (!t.word) continue;
      for (const [id, n] of Object.entries(t.guesses)) chatter[id] = (chatter[id] ?? 0) + n;
      if (!t.correct.length) {
        if (t.guessers > 0 && t.drawn !== false) abstract[t.drawer] = (abstract[t.drawer] ?? 0) + 1;
        continue;
      }
      (firstHit[t.drawer] ?? (firstHit[t.drawer] = [])).push(t.correct[0].ms);
      for (const c of t.correct) if (!seer || c.ms < seer.ms) seer = { id: c.id, ms: c.ms, word: t.word };
    }
    const picasso = Object.fromEntries(Object.entries(firstHit).map(([id, list]) => [id, list.reduce((a, b) => a + b, 0) / list.length]));
    return { picasso, seer, abstract, chatter };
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
