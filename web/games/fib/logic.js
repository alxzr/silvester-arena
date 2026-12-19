// Flunkerfakten – Wertung und Auswahl (ohne DOM, testbar).
import { shuffle } from '../../shared/util.js';
import { freshPool, topUp } from '../../core/used-store.js';

/** Einsätze: richtig/falsch → Punkte. */
export const BETS = {
  safe: { label: 'vorsichtig', icon: '🛡️', right: 1, wrong: 0 },
  sure: { label: 'sicher', icon: '🔥', right: 3, wrong: -1 },
};

/** Tempo-Bonus für die Schnellsten mit richtigem Tipp (nur, wenn mindestens zwei mitspielen). */
export const FAST_BONUS = 1;

/** Gültige Antwort vom Handy → { pick: boolean, bet: 'safe'|'sure' } oder null. */
export function validTip(v) {
  if (!v || typeof v !== 'object' || typeof v.pick !== 'boolean') return null;
  return { pick: v.pick, bet: v.bet === 'sure' ? 'sure' : 'safe' };
}

/**
 * @param {{t:boolean}} fact
 * @param {Record<string, {value:any, at:number}>} answers  id → Antwort (at = ms seit Fragebeginn)
 * @param {number} playerCount  Mitspielende im Spiel (Tempo-Bonus erst ab 2)
 * @returns {{ gains: Record<string, number>, order: {id, pick, bet, at, ok, points, fast}[] }}
 *   order: richtige zuerst (schnellste vorn), dann falsche.
 */
export function scoreRound(fact, answers, playerCount) {
  const order = [];
  for (const [id, a] of Object.entries(answers ?? {})) {
    const tip = validTip(a?.value);
    if (!tip) continue;
    const ok = tip.pick === fact.t;
    const b = BETS[tip.bet];
    order.push({ id, ...tip, at: Number(a.at) || 0, ok, points: ok ? b.right : b.wrong, fast: false });
  }
  const right = order.filter((o) => o.ok);
  if (playerCount >= 2 && right.length) {
    const best = Math.min(...right.map((o) => o.at));
    for (const o of right) if (o.at === best) {
      o.fast = true;
      o.points += FAST_BONUS;
    }
  }
  order.sort((a, b) => (b.ok - a.ok) || (a.at - b.at));
  const gains = Object.fromEntries(order.map((o) => [o.id, o.points]));
  return { gains, order };
}

/**
 * Aussagen für eine Partie: gemischt wahr/gelogen (keine langen Serien), in der Silvesterzeit ein paar
 * Bräuche aus aller Welt, sonst höchstens einer.
 * @template {{t:boolean, c:string}} F
 * @param {F[]} pool
 * @returns {F[]}
 */
export function pickFacts(pool, count, { season = false, rng = Math.random } = {}) {
  const sil = shuffle(pool.filter((f) => f.c === 'silvester'), rng);
  const rest = shuffle(pool.filter((f) => f.c !== 'silvester'), rng);
  const nSil = Math.min(sil.length, season ? Math.max(1, Math.round(count / 4)) : rng() < 0.4 ? 1 : 0);
  const chosen = [...sil.slice(0, nSil)];
  // Wahr und gelogen möglichst ausgewogen (nie mehr als ~60 % einer Sorte)
  const maxSide = Math.ceil(count * 0.6);
  const fits = (f) => chosen.length < count && !chosen.includes(f) && chosen.filter((c) => c.t === f.t).length < maxSide;
  for (const f of rest) if (fits(f)) chosen.push(f);
  // Reicht der Rest nicht ausgewogen (z. B. weil fast alles schon dran war): lieber noch einen Brauch mehr
  for (const f of sil) if (fits(f)) chosen.push(f);
  for (const f of [...rest, ...sil]) if (chosen.length < count && !chosen.includes(f)) chosen.push(f);
  return breakStreaks(shuffle(chosen, rng), 3, rng);
}

/**
 * Aussagen für die nächste Partie aus dem noch nicht Gespielten. Der Pool bekommt doppelt so viel
 * Spielraum wie gebraucht – sonst kann pickFacts, sobald alle Fakten einmal dran waren, nicht mehr
 * ausgleichen (es bekäme genau `count` Stück und müsste nehmen, was kommt).
 * @template {{s:string, t:boolean, c:string}} F
 * @param {F[]} all
 * @returns {F[]}
 */
export function chooseFacts(all, count, opts = {}) {
  const fresh = freshPool('fib', all, (f) => f.s, count * 2);
  return topUp(pickFacts(fresh, count, opts), count, fresh, all, opts.rng);
}

/**
 * Höchstens `max` gleiche Antworten hintereinander – sonst rät man das Muster. Reihenfolge innerhalb
 * von wahr bzw. gelogen bleibt; zwischen beiden wird zufällig (nach Restmenge gewichtet) gewechselt.
 */
export function breakStreaks(list, max = 3, rng = Math.random) {
  const rest = { true: list.filter((f) => f.t), false: list.filter((f) => !f.t) };
  // Lässt sich der Rest noch ohne zu lange Serie legen, wenn gerade `run` Stück von `last` liegen?
  const ok = (nT, nF, last, run) => {
    const capT = (last === true ? max - run : max) + max * nF;
    const capF = (last === false ? max - run : max) + max * nT;
    return nT <= capT && nF <= capF;
  };
  const out = [];
  let last = null;
  let run = 0;
  while (rest.true.length || rest.false.length) {
    const nT = rest.true.length;
    const nF = rest.false.length;
    const can = (v) => {
      if (!(v ? nT : nF) || (last === v && run >= max)) return false;
      const r = last === v ? run + 1 : 1;
      return ok(nT - (v ? 1 : 0), nF - (v ? 0 : 1), v, r);
    };
    let v = rng() * (nT + nF) < nT;
    if (!can(v)) v = !v;
    if (!can(v)) v = nT >= nF; // nicht lösbar (sehr einseitiger Rest) → einfach weiter
    if (!(v ? nT : nF)) v = !v;
    out.push(rest[v].shift());
    run = last === v ? run + 1 : 1;
    last = v;
  }
  return out;
}
