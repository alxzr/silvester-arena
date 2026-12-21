// Stadt, Land, Knall – Normalisierung, Gültigkeit, Abstimmung, Punkte und Auswahl (ohne DOM, testbar).
//
// Ablauf je Kategorie: Antworten, die leer sind oder nicht mit dem Buchstaben beginnen, sind automatisch
// ungültig (der Buchstabe darf vor oder nach einem Artikel stehen: „Den Haag“ bei D geht zur Abstimmung).
// Gleiche Antworten (normalisiert) werden zu einem Eintrag zusammengelegt; über jeden Eintrag stimmen
// alle ab, die ihn nicht selbst geschrieben haben (👍 gilt / 👎 gilt nicht). Jeder weitere Mitautor
// eines zusammengelegten Eintrags zählt als stilles 👍 (zwei, die unabhängig dasselbe schreiben, kippt
// nicht eine einzelne Gegenstimme). Mehr 👎 als 👍 → gilt nicht; Gleichstand oder keine Stimme → gilt
// (im Zweifel für die Antwort). Zu zweit entscheidet so bei einer Einzelantwort die eine Gegenstimme.
//
// Punkte: gültig und einzigartig 10, gültig aber doppelt 5, als Einziger überhaupt gültig 20.
// In Party-Kategorien vergibt jeder ein 😂 an die witzigste fremde Antwort: +5 für deren Autoren.
import { normalizeGuess, shuffle, hasOwn } from '../../shared/util.js';

export const MAX_LEN = 40;
export const SLOTS = 3; // Kategorien je Runde
export const POINTS = { unique: 10, double: 5, solo: 20, lol: 5 };
/** Buchstaben der Trommel: ohne seltene (Q, X, Y, C) und ohne Umlaute. */
export const LETTERS = 'ABDEFGHIJKLMNOPRSTUVWZ'.split('');
export const KNALL_MS = 10_000;
/** Zu zweit: so viele „gilt nicht“ hat jeder je Runde (über alle drei Kategorien). */
export const DUO_VETOS = 1;

const ARTICLE = /^(der|die|das|den|dem|des|ein|eine|einen|einem|einer|eines)\s+/i;
const ARTICLE_ONLY = /^(der|die|das|den|dem|des|ein|eine|einen|einem|einer|eines)[.!?…]*$/i;

/** Eingabe aufräumen: Steuerzeichen raus, Leerraum zusammenfassen, auf MAX_LEN kürzen. */
export function cleanAnswer(value) {
  if (typeof value !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return [...value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\ufeff]/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, MAX_LEN).join('').trim();
}

/** Führenden Artikel („der Hund“, „eine Ausrede“) weglassen – aber nur, wenn danach noch etwas kommt. */
export function stripArticle(text) {
  const t = cleanAnswer(text);
  const s = t.replace(ARTICLE, '');
  return s || t;
}

/** Vergleichsschlüssel: ohne Groß/Klein, Artikel, Satzzeichen; Umlaute ausgeschrieben. */
export function normKey(text) {
  const t = stripArticle(text);
  const n = normalizeGuess(t);
  if (n) return n;
  return t ? `#${t.toLowerCase().replace(/\s+/g, '')}` : '';
}

/**
 * Beginnt die Antwort mit dem Buchstaben – ohne Artikel („der Bus“ bei B) oder mit („Den Haag“, „Die Ärzte“
 * bei D; ob das gilt, entscheidet dann die Abstimmung)? Ä/Ö/Ü zählen als A/O/U.
 */
export function startsWithLetter(text, letter) {
  const l = String(letter).toLowerCase();
  return [stripArticle(text), cleanAnswer(text)].some((t) => normalizeGuess(t)[0] === l);
}

/** Automatische Prüfung: 'empty' | 'article' (nur „Der“) | 'letter' (falscher Anfangsbuchstabe) | null (zur Abstimmung). */
export function autoCheck(text, letter) {
  const t = cleanAnswer(text);
  if (!t) return 'empty';
  if (ARTICLE_ONLY.test(t)) return 'article';
  if (!startsWithLetter(t, letter)) return 'letter';
  return null;
}

/** Drei Antworten vom Handy → genau drei bereinigte Strings, sonst null. */
export function cleanTexts(value) {
  if (!Array.isArray(value) || value.length > SLOTS) return null;
  const out = [];
  for (let i = 0; i < SLOTS; i++) {
    const v = value[i];
    if (v != null && typeof v !== 'string') return null;
    out.push(cleanAnswer(v ?? ''));
  }
  return out;
}

/** Alle drei ausgefüllt? */
export const allFilled = (texts) => Array.isArray(texts) && texts.length === SLOTS && texts.every((t) => cleanAnswer(t));

/**
 * Stimmzettel einer Kategorie.
 * @param {Record<string,string>} texts  Spieler-id → Antwort
 * @param {string} letter
 * @returns {{ items: {key:string, norm:string, text:string, authors:string[]}[], invalid: Record<string,'empty'|'article'|'letter'>, itemOf: Record<string,string> }}
 *   items: zur Abstimmung (gleiche zusammengelegt); invalid: automatisch ungültig; itemOf: id → item-key
 */
export function buildBallot(texts, letter) {
  const items = [];
  const byNorm = new Map();
  const invalid = {};
  const itemOf = {};
  for (const [id, raw] of Object.entries(texts ?? {})) {
    const reason = autoCheck(raw, letter);
    if (reason) {
      invalid[id] = reason;
      continue;
    }
    const norm = normKey(raw);
    let item = byNorm.get(norm);
    if (!item) {
      item = { key: String(items.length), norm, text: cleanAnswer(raw), authors: [] };
      byNorm.set(norm, item);
      items.push(item);
    }
    item.authors.push(id);
    itemOf[id] = item.key;
  }
  return { items, invalid, itemOf };
}

/** Worüber darf jemand abstimmen? Alle Einträge außer dem eigenen. */
export function choicesFor(items, id) {
  return items.filter((it) => !it.authors.includes(id));
}

/** Stimmzettel vom Handy prüfen → { votes: {key: bool}, lol: key|null } (nur erlaubte Schlüssel). */
export function cleanVote(value, items, id, funny) {
  if (!value || typeof value !== 'object') return null;
  const allowed = new Set(choicesFor(items, id).map((it) => it.key));
  const votes = {};
  if (value.votes && typeof value.votes === 'object') {
    for (const [k, v] of Object.entries(value.votes)) if (allowed.has(k) && typeof v === 'boolean') votes[k] = v;
  }
  const lol = funny && typeof value.lol === 'string' && allowed.has(value.lol) ? value.lol : null;
  return { votes, lol };
}

/**
 * Kategorie auswerten.
 * @param {ReturnType<typeof buildBallot>} ballot
 * @param {Record<string,{votes:Record<string,boolean>, lol:string|null}>} votes  Wähler-id → Stimmzettel
 * @param {boolean} funny  Party-Kategorie (😂 zählt)
 * @returns {{
 *   gains: Record<string,number>,
 *   items: {key, text, authors, valid:boolean, ups:string[], downs:string[], lols:string[], kind:'solo'|'unique'|'double'|null, pts:number, lolPts:number}[],
 *   solo: string|null
 * }}
 */
export function judge(ballot, votes, funny) {
  const items = ballot.items.map((it) => ({ ...it, ups: [], downs: [], lols: [] }));
  const byKey = Object.fromEntries(items.map((it) => [it.key, it]));
  for (const [voter, v] of Object.entries(votes ?? {})) {
    if (!v) continue;
    for (const [key, ok] of Object.entries(v.votes ?? {})) {
      const it = hasOwn(byKey, key) ? byKey[key] : null;
      if (!it || it.authors.includes(voter) || typeof ok !== 'boolean') continue;
      (ok ? it.ups : it.downs).push(voter);
    }
    if (funny && v.lol != null && hasOwn(byKey, v.lol) && !byKey[v.lol].authors.includes(voter)) byKey[v.lol].lols.push(voter);
  }
  // Mitautoren zählen als stilles 👍 (einer davon ist die Antwort selbst)
  for (const it of items) it.valid = it.downs.length <= upCount(it);
  // Solo-Bonus nur, wenn diese Antwort als einzige überhaupt zur Abstimmung kam (die anderen waren leer
  // oder hatten den falschen Buchstaben) – weggestimmte Antworten machen niemanden zum Einzigen
  const alone = items.length === 1;
  const gains = {};
  const add = (id, pts) => { gains[id] = (gains[id] ?? 0) + pts; };
  let solo = null;
  for (const it of items) {
    it.kind = null;
    it.pts = 0;
    if (it.valid) {
      if (alone && it.authors.length === 1) {
        it.kind = 'solo';
        solo = it.authors[0];
      } else it.kind = it.authors.length === 1 ? 'unique' : 'double';
      it.pts = POINTS[it.kind];
    }
    it.lolPts = it.lols.length * POINTS.lol;
    for (const a of it.authors) {
      if (it.pts) add(a, it.pts);
      if (it.lolPts) add(a, it.lolPts);
    }
  }
  return { gains, items, solo };
}

/** Anzahl „gilt nicht“ auf einem Stimmzettel. */
export const downsOf = (vote) => Object.values(vote?.votes ?? {}).filter((v) => v === false).length;

/**
 * Veto-Grenze (zu zweit): höchstens `left` „gilt nicht“ zählen – die überzähligen fallen weg (keine Stimme,
 * also im Zweifel gültig). left = null → keine Grenze.
 * order: Schlüssel in der Reihenfolge, in der die „gilt nicht“ gesetzt wurden – dann fallen die zuletzt gesetzten weg
 * (ohne order bzw. für Schlüssel, die dort fehlen: Reihenfolge im Stimmzettel).
 */
export function limitDowns(vote, left, order = null) {
  if (!vote || left == null) return vote;
  const downs = Object.keys(vote.votes ?? {}).filter((k) => vote.votes[k] === false);
  const seq = order ? [...downs.filter((k) => !order.includes(k)), ...order.filter((k) => downs.includes(k))] : downs;
  const keep = new Set(seq.slice(0, Math.max(0, left)));
  const votes = {};
  for (const [k, v] of Object.entries(vote.votes ?? {})) if (v !== false || keep.has(k)) votes[k] = v;
  return { ...vote, votes };
}

/**
 * Buchstaben für eine Partie: zufällig, ohne Wiederholung (bei mehr Runden als Buchstaben von vorn).
 * @returns {string[]}
 */
export function pickLetters(count, rng = Math.random) {
  const out = [];
  while (out.length < count) out.push(...shuffle(LETTERS, rng));
  return out.slice(0, count);
}

/**
 * Kategorien je Runde: eine klassische, zwei Party-Kategorien, nichts doppelt.
 * @param {string[]} classic  (schon um heute Gespieltes bereinigt, s. used-store)
 * @param {string[]} funny
 * @param {string|null} fixed  Party-Kategorie, die sicher genau einmal vorkommt (Silvester-Saison)
 * @returns {{label:string, funny:boolean}[][]}
 */
export function pickCategories(count, classic, funny, rng = Math.random, fixed = null) {
  const c = shuffle(classic, rng);
  const f = shuffle(funny.filter((x) => x !== fixed), rng);
  if (fixed && count > 0) {
    // an eine zufällige Party-Stelle einer zufälligen Runde
    const at = 2 * Math.floor(rng() * count) + (rng() < 0.5 ? 0 : 1);
    f.splice(Math.min(at, f.length), 0, fixed);
  }
  const rounds = [];
  for (let i = 0; i < count; i++) {
    const cl = c[i % c.length];
    const f1 = f[(2 * i) % f.length];
    const f2 = f[(2 * i + 1) % f.length];
    // Die klassische Kategorie steht nicht immer vorn
    const slots = [{ label: cl, funny: false }, { label: f1, funny: true }, { label: f2, funny: true }];
    const at = Math.floor(rng() * SLOTS);
    [slots[0], slots[at]] = [slots[at], slots[0]];
    rounds.push(slots);
  }
  return rounds;
}

/** Trommel-Streifen: viele zufällige Buchstaben, am Ende der gezogene (für die Animation). */
export function drumStrip(letter, length = 18, rng = Math.random) {
  const out = [];
  while (out.length < length - 1) {
    const l = LETTERS[Math.floor(rng() * LETTERS.length)];
    if (l !== out[out.length - 1] && l !== letter) out.push(l);
  }
  out.push(letter);
  return out;
}

/** Sichtbare 👍 einer Antwort: echte Stimmen plus Mitautoren (wer dasselbe schrieb, hält es für gültig). */
export const upCount = (item) => item.ups.length + Math.max(0, item.authors.length - 1);
