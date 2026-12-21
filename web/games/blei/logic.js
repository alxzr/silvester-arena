// Bleigießen – Stimmzettel und Wertung (ohne DOM, testbar).
//
// Jede Figur gehört einer Person. Alle deuten sie am Handy („Was bedeutet das für Annas Jahr?“),
// das Orakel mischt eine eigene Deutung darunter. Dann wird anonym abgestimmt (nie für sich selbst):
// jede Stimme bringt der Autorin 2 Punkte, die Stimme der Figur-Besitzerin zählt 3 („Königsstimme“).
// Wer dieselbe Deutung wählt wie die Besitzerin (sie selbst ausgenommen), bekommt +1 („Volltreffer“) –
// ehrlich abstimmen lohnt sich, taktisches Wählen der schwächsten Deutung nicht. Auch das Orakel zählt
// als Treffer, wenn die Besitzerin darauf hereinfällt. Die eigene Deutung bleibt unwählbar: Hat die
// Besitzerin sie gewählt, bekommt ihre Autorin schon die 3 Punkte der Königsstimme.
//
// Zu zweit („Duo“) wäre das sinnlos: Jede Stimme für die Deutung des Gegners schenkt ihm Punkte, und den
// Volltreffer gäbe es nur, wenn beide das Orakel wählen. Darum mischt das Orakel zu zweit zwei Deutungen
// unter, und abgestimmt wird „Welche ist echt?“: Wer die Deutung des Mitspielers findet, bekommt die
// Punkte selbst (2, als Besitzer 3); wer aufs Orakel hereinfällt, schenkt sie dem Mitspieler (gut getarnt).
// Jede Stimme geht so an genau einen von beiden – auch die, die nicht abgegeben wird:
//   - Wer etwas zu finden hatte und nicht abstimmt, zählt wie reingefallen (Punkte ans Gegenüber).
//     Sonst lohnte sich Nicht-Abstimmen, sobald man unsicher ist (bei p < 50 % Trefferchance).
//   - Wer nichts zu finden hat, weil das Gegenüber nichts geschrieben hat, bekommt die Fundpunkte geschenkt.
//     Sonst lohnte sich Nicht-Schreiben, sobald das Gegenüber eigene Texte oft erkennt.
//   - Wer bei der Auflösung nicht dabei ist (getrennt, setzt aus), bekommt und verschenkt nichts.
//   - Haben beide dasselbe geschrieben, gibt es nichts zu finden und keine Punkte.
// Damit gilt für jede Stimme: Mir bringt sie p × P, dem Gegenüber (1 − p) × P – Tippen auf die
// wahrscheinlichste Deutung ist am besten, Nicht-Abstimmen (Gegenüber P) nie besser. Und eine eigene
// Deutung bringt mir (1 − p) × P und dem Gegenüber p × P, statt dem Gegenüber P zu schenken.
// Ein Volltreffer-Bonus entfällt zu zweit. Ob zu zweit gewertet wird, entscheidet sich je Figur
// (zwei Aktive, wenn die Deutungen eingesammelt werden – auch, wenn eine größere Runde geschrumpft ist).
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

/** Zu zweit mischt das Orakel so viele Deutungen unter (ab drei: eine). */
export const DUO_ORACLES = 2;

/**
 * Stimmzettel: alle Deutungen (gleiche Texte zusammengelegt) plus die des Orakels (zu zweit zwei), gemischt,
 * mit Buchstaben als Schlüssel – so verrät der Schlüssel nicht, von wem eine Deutung stammt.
 * @param {Record<string,string>} texts  id → Deutung
 * @param {string|string[]} oracleText  Deutung(en) des Orakels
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
  for (const t of Array.isArray(oracleText) ? oracleText : [oracleText]) {
    if (!t || byNorm.has(keyOf(t))) continue;
    byNorm.set(keyOf(t), null); // zwei gleiche Orakel-Texte nur einmal
    options.push({ text: t, authors: [] });
  }
  return shuffle(options, rng).map((o, i) => ({ key: String.fromCharCode(65 + i), ...o }));
}

/** Welche Optionen darf jemand wählen? (nicht die eigene) */
export function choicesFor(ballot, id) {
  return ballot.filter((o) => !o.authors.includes(id));
}

/** Zu zweit: Gibt es für diese Person etwas zu finden (eine fremde Deutung unter ihren Wahlmöglichkeiten)? */
export function duoHasTarget(ballot, id) {
  return choicesFor(ballot, id).some((o) => o.authors.length > 0);
}

/**
 * @param {ReturnType<typeof buildBallot>} ballot
 * @param {Record<string,string>} votes  Wähler-id → Schlüssel
 * @param {string} owner  wem die Figur gehört
 * @returns {{ gains: Record<string,number>, counts: Record<string,number>, voters: Record<string,string[]>, fooled: string[], top: string[],
 *   optionPts: Record<string,number>, match: string[], ownerKey: string|null, found: string[], foundPts: Record<string,number>,
 *   missed: string[], gifted: string[], giftPts: Record<string,number> }}
 *   top: Schlüssel mit den meisten Stimmen (≥1); optionPts: Stimmpunkte je Deutung (für jede Autorin);
 *   match: wer wie die Besitzerin gewählt hat (+MATCH_POINTS); ownerKey: ihre gültige Wahl;
 *   found: wer zu zweit die Deutung des Mitspielers gefunden hat (Punkte in foundPts);
 *   missed: wer zu zweit etwas zu finden hatte und nicht abgestimmt hat (zählt wie reingefallen, nicht in fooled);
 *   gifted: wer zu zweit nichts zu finden hatte, weil das Gegenüber nichts geschrieben hat (Punkte in giftPts)
 * @param {{duo?:boolean, pair?:string[]|null, absent?:string[]}} [opts]  duo: Wertung zu zweit („Welche ist echt?“,
 *   siehe oben); pair: die beiden, die zu zweit spielen (ohne pair keine Regeln für fehlende Stimmen);
 *   absent: wer bei der Auflösung nicht dabei ist (getrennt, setzt aus) – bekommt und verschenkt nichts
 */
export function scoreBallot(ballot, votes, owner, { duo = false, pair = null, absent = [] } = {}) {
  const byKey = Object.fromEntries(ballot.map((o) => [o.key, o]));
  const counts = Object.fromEntries(ballot.map((o) => [o.key, 0]));
  const voters = Object.fromEntries(ballot.map((o) => [o.key, []]));
  const optionPts = Object.fromEntries(ballot.map((o) => [o.key, 0]));
  const gains = {};
  const fooled = [];
  const found = [];
  const foundPts = {};
  const valid = {}; // Wähler-id → gültig gewählter Schlüssel
  const missed = [];
  const gifted = [];
  const giftPts = {};
  /** Zu zweit: die Stimme von voter ging nicht an die versteckte Deutung – Punkte an deren Autor (gut getarnt). */
  const payHidden = (voter, pts) => {
    const hidden = ballot.find((o) => o.authors.length && !o.authors.includes(voter));
    if (!hidden) return;
    optionPts[hidden.key] += pts;
    for (const a of hidden.authors) gains[a] = (gains[a] ?? 0) + pts;
  };
  for (const [voter, key] of Object.entries(votes)) {
    const opt = hasOwn(byKey, key) ? byKey[key] : null;
    if (!opt || opt.authors.includes(voter)) continue;
    valid[voter] = key;
    counts[key]++;
    voters[key].push(voter);
    // „Reingefallen“ nur, wer auch etwas anderes hätte wählen können
    if (!opt.authors.length && choicesFor(ballot, voter).length >= 2) fooled.push(voter);
    const pts = voter === owner ? OWNER_POINTS : VOTE_POINTS;
    if (duo) {
      if (opt.authors.length) {
        // gefunden: die Punkte gehen an den, der gesucht hat
        found.push(voter);
        foundPts[voter] = pts;
        gains[voter] = (gains[voter] ?? 0) + pts;
      } else payHidden(voter, pts);
      continue;
    }
    if (opt.authors.length) optionPts[key] += pts;
    for (const a of opt.authors) gains[a] = (gains[a] ?? 0) + pts;
  }
  // Zu zweit zählt auch die Stimme, die nicht abgegeben wurde (siehe oben)
  if (duo && pair) {
    for (const id of pair) {
      if (hasOwn(valid, id) || absent.includes(id)) continue;
      const pts = id === owner ? OWNER_POINTS : VOTE_POINTS;
      if (duoHasTarget(ballot, id) && choicesFor(ballot, id).length >= 2) {
        missed.push(id);
        payHidden(id, pts);
      } else if (!ballot.some((o) => o.authors.some((a) => a !== id && pair.includes(a)))) {
        gifted.push(id);
        giftPts[id] = pts;
        gains[id] = (gains[id] ?? 0) + pts;
      }
    }
  }
  const ownerKey = valid[owner] ?? null;
  const match = ownerKey == null || duo ? [] : Object.keys(valid).filter((v) => v !== owner && valid[v] === ownerKey);
  for (const v of match) gains[v] = (gains[v] ?? 0) + MATCH_POINTS;
  const max = Math.max(0, ...Object.values(counts));
  const top = max > 0 ? Object.keys(counts).filter((k) => counts[k] === max) : [];
  return { gains, counts, voters, fooled, top, optionPts, match, ownerKey, found, foundPts, missed, gifted, giftPts };
}

/**
 * Welche Deutungen kommen zu den „Sprüchen des Abends“? Ab drei Spielern die mit den meisten Stimmen (top);
 * zu zweit gibt es kein „meiste Stimmen“ – dort jede Spieler-Deutung, über die das Gegenüber gültig abgestimmt hat
 * (gefunden oder gut getarnt). Orakel-Texte nie; ohne echte Stimme (automatisch erledigt) nichts.
 * @param {ReturnType<typeof buildBallot>} ballot
 * @param {{top:string[], voters:Record<string,string[]>}} scored  aus scoreBallot
 */
export function quoteKeys(ballot, { top, voters }, duo = false) {
  if (!duo) return top ?? [];
  const valid = [...new Set(Object.values(voters ?? {}).flat())];
  return ballot.filter((o) => o.authors.length && valid.some((v) => !o.authors.includes(v))).map((o) => o.key);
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
