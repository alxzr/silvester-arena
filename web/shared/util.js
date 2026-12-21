// Reine Hilfsfunktionen – laufen im Browser und in Node (Tests).

/** Deterministischer Zufallsgenerator (mulberry32), für Tests reproduzierbar. */
export function makeRng(seed = Date.now()) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(list, rng = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Vergleichsform für Rate-Eingaben: klein, Umlaute ausgeschrieben, nur a-z0-9. */
export function normalizeGuess(text) {
  return String(text)
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  const prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** Platzierungen mit geteilten Plätzen. better(a,b) < 0 heißt a ist besser. */
export function rankBy(entries, better) {
  const sorted = [...entries].sort(better);
  let place = 0;
  return sorted.map((e, i) => {
    if (i === 0 || better(sorted[i - 1], e) !== 0) place = i + 1;
    return { ...e, place };
  });
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Wie Object.hasOwn (erst ab Chrome 93 / iOS 15.4) – läuft auch auf älteren TV-WebViews. */
export const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
