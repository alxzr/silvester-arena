// Bleigießen – Stimmzettel und Wertung (ohne DOM, testbar).
//
// Jede Figur gehört einer Person. Alle deuten sie am Handy („Was bedeutet das für Annas Jahr?“),
// das Orakel mischt eine eigene Deutung darunter. Dann wird anonym abgestimmt (nie für sich selbst):
// jede Stimme bringt der Autorin 2 Punkte, die Stimme der Figur-Besitzerin zählt 3 („Königsstimme“).
// Wer dieselbe Deutung wählt wie die Besitzerin (sie selbst ausgenommen), bekommt +1 („Volltreffer“) –
// ehrlich abstimmen lohnt sich, taktisches Wählen der schwächsten Deutung nicht. Auch das Orakel zählt
// als Treffer, wenn die Besitzerin darauf hereinfällt. Die eigene Deutung bleibt unwählbar: Hat die
// Besitzerin sie gewählt, bekommt ihre Autorin schon die 3 Punkte der Königsstimme.
import { shuffle, normalizeGuess, hasOwn } from '../../shared/util.js';

export const ORACLE = 'orakel';
export const VOTE_POINTS = 2;
export const OWNER_POINTS = 3;
export const MATCH_POINTS = 1;
export const MAX_LEN = 90;

/** Deutscher Genitiv für Namen: „Annas“, aber „Max’“, „Hans’“, „Fritz’“. */
export function genitive(name) {
  return /[sßxz]$/i.test(name) ? `${name}’` : `${name}s`;
}

/** Eingabe aufräumen; leer/zu kurz → null. */
export function cleanText(value) {
  if (typeof value !== 'string') return null;
  const t = value.replace(/\s+/g, ' ').trim().slice(0, MAX_LEN);
  return t.length >= 3 ? t : null;
}

/** Vergleichsschlüssel; Emoji-/nicht-lateinische Texte würden normalisiert leer → dann der Text selbst. */
const keyOf = (text) => {
  const n = normalizeGuess(text);
  return n.length >= 3 ? n : `#${text.toLowerCase().replace(/\s+/g, '')}`;
};

/**
 * Stimmzettel: alle Deutungen (gleiche Texte zusammengelegt) plus die des Orakels, gemischt,
 * mit Buchstaben als Schlüssel – so verrät der Schlüssel nicht, von wem eine Deutung stammt.
 * @param {Record<string,string>} texts  id → Deutung
 * @returns {{key:string, text:string, authors:string[]}[]}  authors leer = Orakel
 */
export function buildBallot(texts, oracleText, rng = Math.random) {
  const byNorm = new Map();
  for (const [id, text] of Object.entries(texts)) {
    const n = keyOf(text);
    if (byNorm.has(n)) byNorm.get(n).authors.push(id);
    else byNorm.set(n, { text, authors: [id] });
  }
  const options = [...byNorm.values()];
  if (oracleText && !byNorm.has(keyOf(oracleText))) options.push({ text: oracleText, authors: [] });
  return shuffle(options, rng).map((o, i) => ({ key: String.fromCharCode(65 + i), ...o }));
}

/** Welche Optionen darf jemand wählen? (nicht die eigene) */
export function choicesFor(ballot, id) {
  return ballot.filter((o) => !o.authors.includes(id));
}

/**
 * @param {ReturnType<typeof buildBallot>} ballot
 * @param {Record<string,string>} votes  Wähler-id → Schlüssel
 * @param {string} owner  wem die Figur gehört
 * @returns {{ gains: Record<string,number>, counts: Record<string,number>, voters: Record<string,string[]>, fooled: string[], top: string[],
 *   optionPts: Record<string,number>, match: string[], ownerKey: string|null }}
 *   top: Schlüssel mit den meisten Stimmen (≥1); optionPts: Stimmpunkte je Deutung (für jede Autorin);
 *   match: wer wie die Besitzerin gewählt hat (+MATCH_POINTS); ownerKey: ihre gültige Wahl
 */
export function scoreBallot(ballot, votes, owner) {
  const byKey = Object.fromEntries(ballot.map((o) => [o.key, o]));
  const counts = Object.fromEntries(ballot.map((o) => [o.key, 0]));
  const voters = Object.fromEntries(ballot.map((o) => [o.key, []]));
  const optionPts = Object.fromEntries(ballot.map((o) => [o.key, 0]));
  const gains = {};
  const fooled = [];
  const valid = {}; // Wähler-id → gültig gewählter Schlüssel
  for (const [voter, key] of Object.entries(votes)) {
    const opt = hasOwn(byKey, key) ? byKey[key] : null;
    if (!opt || opt.authors.includes(voter)) continue;
    valid[voter] = key;
    counts[key]++;
    voters[key].push(voter);
    // „Reingefallen“ nur, wer auch etwas anderes hätte wählen können
    if (!opt.authors.length && choicesFor(ballot, voter).length >= 2) fooled.push(voter);
    const pts = voter === owner ? OWNER_POINTS : VOTE_POINTS;
    if (opt.authors.length) optionPts[key] += pts;
    for (const a of opt.authors) gains[a] = (gains[a] ?? 0) + pts;
  }
  const ownerKey = valid[owner] ?? null;
  const match = ownerKey == null ? [] : Object.keys(valid).filter((v) => v !== owner && valid[v] === ownerKey);
  for (const v of match) gains[v] = (gains[v] ?? 0) + MATCH_POINTS;
  const max = Math.max(0, ...Object.values(counts));
  const top = max > 0 ? Object.keys(counts).filter((k) => counts[k] === max) : [];
  return { gains, counts, voters, fooled, top, optionPts, match, ownerKey };
}

/** Reihenfolge der Figuren: jede Person kommt gleich oft dran, nie zweimal direkt hintereinander. */
export function planFigures(playerIds, perPlayer, rng = Math.random) {
  const out = [];
  for (let k = 0; k < perPlayer; k++) {
    let round = shuffle(playerIds, rng);
    if (out.length && round.length > 1 && round[0] === out[out.length - 1]) round = [...round.slice(1), round[0]];
    out.push(...round);
  }
  return out;
}
