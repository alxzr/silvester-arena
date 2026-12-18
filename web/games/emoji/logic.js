// Emoji-Orakel – Antwortprüfung, Tipps und Wertung (ohne DOM, testbar).
import { normalizeGuess, levenshtein, rankBy } from '../../shared/util.js';

const ARTICLES = new Set(['der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer', 'the']);

/** Vergleichsform ohne führenden Artikel („Der König der Löwen“ → „koenigderloewen“). */
export function normalizeAnswer(text) {
  const words = String(text).replace(/&/g, ' und ').trim().split(/[\s,.:;!?–—-]+/).filter(Boolean);
  while (words.length > 1 && ARTICLES.has(words[0].toLowerCase())) words.shift();
  return normalizeGuess(words.join(' '));
}

/** Alle akzeptierten Vergleichsformen eines Rätsels. */
export function acceptedForms(p) {
  const forms = new Set();
  for (const s of [p.a, ...(p.alt ?? [])]) {
    for (const f of [normalizeGuess(s), normalizeAnswer(s)]) if (f) forms.add(f);
  }
  return [...forms];
}

/** Erlaubte Tippfehler je nach Länge: kurze Wörter müssen exakt stimmen. */
export function tolerance(len) {
  if (len <= 6) return 0; // sonst zählt „Irland“ für „Island“, „Rock“ für „Rocky“

  if (len <= 11) return 1;
  if (len <= 20) return 2;
  return 3;
}

/**
 * Prüft einen Rateversuch.
 * @returns {'right'|'close'|'partial'|'wrong'}
 *   close   = knapp daneben (ein paar Buchstaben)
 *   partial = ein ordentliches Stück der Lösung steckt drin
 */
export function matchGuess(p, guess) {
  const g = [normalizeGuess(guess), normalizeAnswer(guess)].filter(Boolean);
  if (!g.length) return 'wrong';
  if (p.c === 'Sprichwort' && keywordsMatch(p, guess)) return 'right';
  let best = 'wrong';
  for (const form of acceptedForms(p)) {
    for (const x of g) {
      const d = levenshtein(x, form);
      if (d <= tolerance(form.length)) return 'right';
      if (form.length >= 5 && d <= tolerance(form.length) + Math.max(2, Math.round(form.length * 0.25))) best = 'close';
      else if (best === 'wrong' && x.length >= 4 && x.length >= form.length * 0.35 && form.includes(x)) best = 'partial';
    }
  }
  return best;
}

const STOP = new Set(['nicht', 'ins', 'ist', 'hat', 'vor', 'von', 'bei', 'nur', 'sie', 'ihr', 'wir', 'ich', 'mir', 'dir', 'uns', 'ein', 'des', 'kein', 'keine', 'einem', 'einen', 'einer', 'eines', 'wird', 'wurde', 'ist', 'sind', 'auch', 'als', 'man', 'wer', 'was', 'wie', 'mit', 'auf', 'aus', 'dem', 'den', 'der', 'die', 'das', 'und', 'oder', 'zum', 'zur', 'vom', 'beim', 'noch', 'schon', 'sich', 'lieber', 'besser', 'immer']);

/** Bedeutungstragende Wörter eines Sprichworts (normalisiert, ≥ 3 Buchstaben, ohne Füllwörter). */
export function keywords(text) {
  return [...new Set(String(text).split(/[\s,.:;!?–—-]+/).map(normalizeGuess).filter((w) => w.length >= 3 && !STOP.has(w)))];
}

/**
 * Sprichwörter tippt niemand wortgleich: richtig, wenn die Schlüsselwörter (bis auf eins bei
 * ≥ 4 Stück) vorkommen – je mit kleinem Tippfehler-Spielraum.
 */
export function keywordsMatch(p, guess) {
  const words = String(guess).split(/[\s,.:;!?–—-]+/).map(normalizeGuess).filter(Boolean);
  if (words.length < 2) return false;
  return [p.a, ...(p.alt ?? [])].some((form) => {
    const keys = p.k ?? keywords(form);
    if (keys.length < 2) return false;
    const hit = keys.filter((k) => words.some((w) => levenshtein(w, k) <= (k.length <= 4 ? 0 : 1))).length;
    return hit >= (keys.length >= 4 ? keys.length - 1 : keys.length);
  });
}

export const FEEDBACK = {
  close: 'Ganz nah dran!',
  partial: 'Da ist was dran … weiter!',
  wrong: 'Leider nicht.',
};

/** Tippstufe nach verstrichenem Zeitanteil: 0 = nur Kategorie, 1 = Wortmuster, 2 = mehr Buchstaben. */
export function hintStage(elapsedFrac) {
  if (elapsedFrac >= 0.7) return 2;
  if (elapsedFrac >= 0.4) return 1;
  return 0;
}

/**
 * Lückenmuster der Lösung als Wörter aus Zeichen: { ch, shown } je Buchstabe.
 * Stufe 1: erster Buchstabe jedes Worts. Stufe 2: zusätzlich jeder dritte Buchstabe.
 * Satzzeichen und Ziffern-freie Zeichen (Komma, Bindestrich …) sind immer sichtbar.
 */
export function hintPattern(answer, stage) {
  return String(answer)
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      let k = 0;
      return [...word].map((ch) => {
        if (!/[\p{L}\p{N}]/u.test(ch)) return { ch, shown: true, sep: true };
        const i = k++;
        const shown = stage >= 1 && (i === 0 || (stage >= 2 && i % 3 === 2));
        return { ch, shown };
      });
    });
}

/** Textform des Musters, z. B. „D__ K____ d__ L____“. */
export function hintText(answer, stage) {
  return hintPattern(answer, stage)
    .map((w) => w.map((c) => (c.shown ? c.ch : '_')).join(''))
    .join(' ');
}

/** Punkte für die Reihenfolge der richtigen Antworten: 5, 4, 3, dann 2. */
export const placePoints = (place) => Math.max(2, 6 - place);

/**
 * @param {Record<string, {ok:boolean, final?:boolean, at:number, tries?:number}>} answers
 * @returns {{ gains: Record<string, number>, order: {id:string, at:number, tries:number, place:number, points:number}[] }}
 */
export function scoreRound(answers) {
  const correct = Object.entries(answers)
    .filter(([, a]) => a.ok)
    .map(([id, a]) => ({ id, at: a.at, tries: a.tries ?? 1 }));
  const order = rankBy(correct, (x, y) => x.at - y.at).map((e) => ({ ...e, points: placePoints(e.place) }));
  const gains = {};
  for (const id of Object.keys(answers)) gains[id] = 0;
  for (const o of order) gains[o.id] = o.points;
  return { gains, order };
}
