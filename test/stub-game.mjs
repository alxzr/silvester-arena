// Hilfsgerüst für Tests: TV-Spiele ohne Browser laufen lassen (Stub-DOM, GameClock von Hand).
// Kein *.test.mjs – wird nur importiert.
export const stub = new Proxy(function () {}, {
  get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? function* () {} : k === 'length' || k === 'childElementCount' ? 0 : k === 'then' ? undefined : stub),
  apply: () => stub, set: () => true, construct: () => stub,
});
globalThis.document ??= { createElement: () => stub, body: stub, head: stub, querySelector: () => null };
globalThis.CSS ??= { escape: (s) => s };
const { GameClock } = await import('../web/core/shell.js');

/**
 * @param {{create:(ctx)=>any}} def
 * @param {{id:string,name:string}[]} players
 * @param {object} [options]
 * @param {{connected?:(id:string)=>boolean, sound?:object, patch?:(game:any)=>void, ctx?:object}} [opts]  ctx: Zusatzfelder (z. B. season, seasonMode)
 */
export function run(def, players, options = {}, { connected = () => true, sound = {}, patch, ctx: extra = {} } = {}) {
  let real = 0;
  const clock = new GameClock(() => real);
  const sent = [];
  const out = { finished: null, error: null, sent, toasts: [] };
  const guard = (fn) => { if (out.finished || out.error) return; try { return fn(); } catch (e) { out.error = e; } };
  const snd = new Proxy(sound, { get: (t, k) => t[k] ?? (() => {}) });
  const ctx = {
    players, stage: stub, options, sound: snd, customWords: () => [], isConnected: (id) => connected(id),
    send: (id, d) => sent.push([id, d]), toast: (t) => out.toasts.push(t),
    now: () => clock.now(), after: (ms, fn) => clock.after(ms, () => guard(fn)), every: (ms, fn) => clock.every(ms, () => guard(fn)), loop: () => () => {},
    finish: (r, h) => { out.finished = { ranking: r, highlights: h }; },
    ...extra,
  };
  const game = def.create(ctx);
  if (game.buildDom) game.buildDom = function () { this.refs = new Proxy({}, { get: () => stub }); };
  patch?.(game);
  Object.assign(out, { game, clock, ctx });
  out.advance = (ms, step = 50, each) => { for (let t = 0; t < ms && !out.finished && !out.error; t += step) { real += step; guard(() => clock.pump()); if (each) guard(each); } };
  out.msg = (id, m) => guard(() => game.onMessage(id, m));
  guard(() => game.start());
  return out;
}

export const players = (n) => ['Anna', 'Ben', 'Cem', 'Dana'].slice(0, n).map((name, i) => ({ id: `p${i + 1}`, name, color: '#f00' }));
