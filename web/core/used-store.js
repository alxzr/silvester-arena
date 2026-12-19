// Was schon dran war (Fragen, Rätsel, Begriffe, Bahnen) – damit sich über mehrere Partien und
// auch über Abende hinweg möglichst nichts wiederholt (bewusst nicht pro Abend zurückgesetzt). Liegt im localStorage des TV; ohne Speicher (Tests) einfach im Speicher.
//
// Pro Spiel eine Liste in Reihenfolge des Spielens. Reicht das Ungesehene nicht mehr, werden
// die ältesten Einträge vergessen – so kommt zuerst wieder, was am längsten her ist.

const KEY = 'silvester-arena.used';
const LIMIT = 600; // pro Spiel

let memory = {};

function load() {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) {
      const all = JSON.parse(raw);
      return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
    }
    return globalThis.localStorage ? {} : memory;
  } catch {
    return memory;
  }
}

function save(all) {
  memory = all;
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(all)); } catch { /* voll/gesperrt */ }
}

/** Liste eines Spiels – beschädigter Speicher (kein Array) zählt als leer. */
const listOf = (all, game) => (Array.isArray(all[game]) ? all[game] : []);

/** Gespielte Inhalte merken. */
export function markUsed(game, keys) {
  const all = load();
  const list = listOf(all, game).filter((k) => !keys.includes(k));
  all[game] = [...list, ...keys].slice(-LIMIT);
  save(all);
}

/**
 * Teil von `pool`, der heute noch nicht dran war – mindestens `need` Stück. Notfalls werden die
 * ältesten Einträge vergessen, bis genug übrig ist.
 * @template T
 * @param {string} game
 * @param {T[]} pool
 * @param {(item: T) => string} keyOf
 * @param {number} need
 * @returns {T[]}
 */
export function freshPool(game, pool, keyOf, need) {
  const all = load();
  const full = listOf(all, game);
  const inPool = new Set(pool.map(keyOf));
  const list = full.filter((k) => inPool.has(k));
  let start = 0;
  while (start < list.length && pool.length - (list.length - start) < need) start++;
  if (start > 0) {
    // nur die vergessenen Einträge dieses Pools entfernen, der Rest der Liste bleibt
    const forget = new Set(list.slice(0, start));
    all[game] = full.filter((k) => !forget.has(k));
    save(all);
  }
  const seen = new Set(list.slice(start));
  return pool.filter((x) => !seen.has(keyOf(x)));
}

/** Nur für Tests. */
export function resetUsed() {
  memory = {};
  try { globalThis.localStorage?.removeItem(KEY); } catch { /* egal */ }
}

/**
 * Auf `count` auffüllen, falls eine Teilgruppe (z. B. Silvester-Fragen) zu klein war: erst aus `fresh`
 * (heute Ungesehenes), dann aus `all`. Reihenfolge der schon gewählten bleibt, Ergänzungen kommen hinten dran.
 * @template T
 * @param {T[]} picked
 * @param {number} count
 * @param {T[]} fresh
 * @param {T[]} all
 * @param {() => number} [rng]
 * @returns {T[]}
 */
export function topUp(picked, count, fresh, all, rng = Math.random) {
  if (picked.length >= count) return picked;
  const out = [...picked];
  const have = new Set(out);
  for (const source of [fresh, all]) {
    const rest = source.filter((x) => !have.has(x));
    while (out.length < count && rest.length) {
      const x = rest.splice(Math.floor(rng() * rest.length), 1)[0];
      out.push(x);
      have.add(x);
    }
  }
  return out;
}
