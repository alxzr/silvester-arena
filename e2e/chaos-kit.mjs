// Generischer Störungstreiber: spielt ein Spiel mit N Handys und einfachen Bots bis zum Ergebnis und streut
// dabei mit festem Zufalls-Seed Störungen ein (Pause, Überspringen, Reload, Funkloch, Spieler weg,
// Spielleitung fällt aus, TV-Neustart, Doppel-Tipps, verspätete Antworten). Nach jedem Schritt werden
// Invarianten geprüft – Verletzungen werfen einen Fehler mit Seed und Ereignisprotokoll.
//
// Braucht die Test-Haken window.__arena (TV, ?debug=1) und window.__phone (Handy, ?debug=1).
// Lokal viele Seeds: node e2e/chaos-explore.mjs <spiel|all> <seeds> [handys]
import { watchErrors } from './harness.mjs';

/** Kleiner deterministischer Zufallsgenerator (mulberry32). */
export function rng(seed) {
  let a = (seed >>> 0) || 1;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  r.pick = (list) => list[Math.floor(r() * list.length)];
  return r;
}

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

/** Kurze Spieloptionen je Spiel (für die Suite). */
export const SHORT = {
  golf: { holes: 3, level: 'easy' },
  tiel: { time: 60, bots: 0 },
  kork: { time: 60 },
  draw: { rounds: 1, time: 60, words: 'mixed' },
  estimate: { rounds: 5, time: 25 },
  emoji: { rounds: 6, cat: 'all' },
  fib: { rounds: 8, time: 15 },
  confess: { rounds: 6, spice: 'mild' },
  whowould: { rounds: 6, spice: 'mild' },
  timing: { rounds: 5 },
  blei: { per: 1 },
  slk: { rounds: 3, time: 45 },
};

export const MIN_PLAYERS = { golf: 1, tiel: 1, kork: 1, draw: 2, estimate: 1, emoji: 1, fib: 1, confess: 3, whowould: 3, timing: 1, blei: 2, slk: 2 };

// Netzwerkrauschen, das bei Funkloch/Neustart erwartbar ist (nur dann ignoriert)
const NET_NOISE = /WebSocket connection to|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_REFUSED|Failed to load resource|ERR_NETWORK_CHANGED|net::ERR/;

// ---- Bots: was ein Mensch in der aktuellen Handy-Ansicht Sinnvolles tun würde --------------------------------
// bot(d, r, ph) → { key, acts } | null. acts werden einmal je key geschickt (key ändert sich je Runde/Zug/Zeitfenster).
// Eine Aktion: { game: {...} } (Spielaktion), { raw: {...} } (Steuernachricht) oder { wait: ms }.
const bucket = (ms) => Math.floor(Date.now() / ms);
export const BOTS = {
  rules: (d, r, ph) => (ph.leader ? { key: `rules|${d.gameId}`, acts: [{ wait: 300 + r.int(0, 900) }, { raw: { type: 'skip' } }] } : null),
  'kit.choice': (d, r) => d.choices?.length ? { key: `choice|${d.round}|${d.prompt}`, acts: [{ wait: r.int(100, 700) }, { game: { action: 'answer', round: d.round, value: r.pick(d.choices).value } }] } : null,
  'kit.number': (d, r) => ({ key: `num|${d.round}`, acts: [{ wait: r.int(100, 700) }, { game: { action: 'answer', round: d.round, value: r.int(0, 3000) } }] }),
  'kit.text': (d, r) => ({ key: `text|${d.round}|${d.tries ?? 0}`, acts: [{ wait: r.int(200, 900) }, { game: { action: 'answer', round: d.round, value: r.pick(['katze', 'hund', 'feuerwerk', 'xyz']), seq: r.int(1, 1e6) } }] }),
  'timing.play': (d, r) => ({ key: `timing|${d.round}`, acts: [{ game: { action: 'started', round: d.round } }, { wait: 900 + r.int(0, 600) }, { game: { action: 'answer', round: d.round, value: 0.6 + r() * 0.4 } }] }),
  // Minigolf: meist grob aufs Loch gezielt (Position vom TV), sonst zufällig
  'golf.aim': (d, r) => ({ key: `golf|${d.turn}`, acts: [{ wait: r.int(150, 900) }, r() < 0.75 ? { golfAim: { noise: (r() - 0.5) * 0.25, scale: 0.85 + r() * 0.4 } } : { game: { action: 'shoot', angle: r() * Math.PI * 2, power: 0.25 + r() * 0.7 } }] }),
  'kork.pad': (d, r) => ({ key: `kork|${bucket(600)}`, acts: [{ game: { action: 'shoot', angle: -0.3 - r() * 1.2, power: 0.3 + r() * 0.7 } }] }),
  'tiel.pad': (d, r) => ({ key: `tiel|${bucket(400)}`, acts: [{ game: { action: 'in', l: r() < 0.4, r: r() < 0.4, j: r() < 0.3 } }] }),
  'tiel.whistle': (d, r) => (d.phase === 'repeat' && d.status === 'in'
    ? { key: `whistle|${d.round}`, acts: [{ wait: r.int(200, 800) }, { game: { action: 'whistle', round: d.round, notes: r() < 0.5 && d.melody ? d.melody : [0, 1, 2].slice(0, d.len ?? 3) } }] }
    : null),
  'confess.answer': (d, r) => ({ key: `confess|${d.round}`, acts: [{ wait: r.int(100, 700) }, { game: { action: 'answer', round: d.round, value: { self: r() < 0.5, guess: r.int(0, d.n ?? 2) } } }] }),
  'fib.answer': (d, r) => ({ key: `fib|${d.round}`, acts: [{ wait: r.int(100, 700) }, { game: { action: 'answer', round: d.round, value: { pick: r() < 0.5, bet: r() < 0.3 ? 'sure' : 'safe' } } }] }),
  'blei.write': (d, r) => ({ key: `blei|${d.round}`, acts: [{ game: { action: 'draft', round: d.round, value: 'Ein Hase' } }, { wait: r.int(200, 900) }, { game: { action: 'answer', round: d.round, value: r.pick(['Ein Hase mit Hut', 'Glück im Spiel', 'Ein Drache – Urlaub']) } }] }),
  'slk.write': (d, r) => {
    const L = d.letter ?? 'A';
    const texts = (d.cats ?? [0, 1, 2]).map((_, i) => `${L}${['ffe', 'mpel', 'nker'][i % 3]}${r.int(1, 9)}`);
    return { key: `slkw|${d.round}`, acts: [{ game: { action: 'draft', round: d.round, value: texts } }, { wait: r.int(200, 900) }, { game: { action: 'answer', round: d.round, value: { texts, knall: r() < 0.4 } } }] };
  },
  'slk.judge': (d, r) => {
    const votes = Object.fromEntries((d.items ?? []).map((it) => [it.key, r() < 0.7]));
    const lol = d.funny && d.items?.length ? r.pick(d.items).key : null;
    return { key: `slkj|${d.round}`, acts: [{ wait: r.int(200, 900) }, { game: { action: 'answer', round: d.round, value: { votes, lol } } }] };
  },
  // Malen & Raten wird gerade umgebaut – der Bot bleibt bewusst grob
  'draw.choose': (d, r) => ({ key: `drawc|${bucket(2000)}`, acts: [{ wait: r.int(200, 800) }, { game: { action: 'choose', index: r.int(0, 2) } }] }),
  'draw.canvas': (d, r) => ({ key: `drawp|${bucket(1500)}`, acts: [{ game: { action: 'stroke', c: '#1d1d24', w: 0.02, p: [r(), r(), r(), r(), r(), r()] } }] }),
  'draw.guess': (d, r) => ({ key: `drawg|${bucket(2500)}`, acts: [{ game: { action: 'guess', text: r.pick(['katze', 'haus', 'baum', 'sekt']) } }] }),
};

// Dieselben Ansichten über die echte Oberfläche bedient (Tippen, Ziehen). ack = nach dem Abschicken muss der TV
// die Eingabe annehmen (Ansicht wechselt), sonst ist sie unterwegs verloren gegangen.
export const UI_BOTS = {
  rules: (d, r, ph) => (ph.leader ? { key: `rules|${d.gameId}`, acts: [{ wait: r.int(300, 1200) }, { ui: 'click', sel: '.rules-phone #go' }] } : null),
  'kit.choice': (d, r) => (d.choices?.length ? { key: `choice|${d.round}|${d.prompt}`, ack: true, acts: [{ wait: r.int(150, 700) }, { ui: 'click', sel: `.kit-choice >> nth=${r.int(0, d.choices.length - 1)}` }] } : null),
  'kit.number': (d, r) => ({ key: `num|${d.round}`, ack: true, acts: [{ wait: r.int(150, 500) }, ...String(r.int(1, 999)).split('').map((k) => ({ ui: 'click', sel: `.kit-keys button:text-is("${k}")` })), { ui: 'click', sel: '.kit-send' }] }),
  'kit.text': (d, r) => ({ key: `text|${d.round}|${d.tries ?? 0}`, ack: !d.multi, acts: [{ wait: r.int(200, 700) }, { ui: 'fill', sel: '.kit-input input', text: r.pick(['katze', 'hund', 'feuerwerk']) }, { ui: 'press', sel: '.kit-input input', key: 'Enter' }] }),
  'confess.answer': (d, r) => ({ key: `confess|${d.round}`, ack: true, acts: [{ wait: r.int(150, 500) }, { ui: 'click', sel: `.cf-opt >> nth=${r.int(0, 1)}` }, { ui: 'click', sel: `.cf-g >> nth=${r.int(0, d.n ?? 2)}` }, { ui: 'click', sel: '.cf-send' }] }),
  'fib.answer': (d, r) => ({ key: `fib|${d.round}`, ack: true, acts: [{ wait: r.int(150, 500) }, { ui: 'click', sel: `.fib-btn >> nth=${r.int(0, 1)}` }, ...(r() < 0.3 ? [{ ui: 'click', sel: '.fib-bet-opt >> nth=1' }] : []), { ui: 'click', sel: '.fib-send' }] }),
  'timing.play': (d, r) => ({ key: `timing|${d.round}`, ack: true, acts: [{ ui: 'tap', sel: '.tm-btn' }, { wait: 900 + r.int(0, 600) }, { ui: 'tap', sel: '.tm-btn' }] }),
  'golf.aim': (d, r) => ({ key: `golf|${d.turn}`, ack: true, acts: [{ wait: r.int(200, 800) }, { ui: 'drag', sel: '.pad', angle: r() * Math.PI * 2, power: 0.3 + r() * 0.6 }] }),
};

// Ansichten, in denen die Spielleitung „Zug überspringen“ nutzt, um das Spiel zu beschleunigen
const LULL = new Set(['kit.wait', 'kit.result', 'golf.wait', 'kork.wait', 'tiel.wait', 'fib.result', 'draw.wait', 'draw.reveal']);

/** Was das Handy laut TV-Zustand gerade zeigen muss. */
export function expectedView(tvs, seat) {
  if (!tvs) return null;
  if (tvs.midnight) return { ok: (v) => v === 'midnight', want: 'midnight' };
  switch (tvs.mode) {
    case 'lobby': return { ok: (v) => v === 'lobby', want: 'lobby' };
    case 'results': return { ok: (v) => v === 'results', want: 'results' };
    case 'finale': return { ok: (v) => v === 'finale', want: 'finale' };
    case 'game':
      if (!seat || !tvs.shellPlayers.includes(seat)) return { ok: (v) => v === 'spectate', want: 'spectate' };
      if (tvs.intro) return { ok: (v) => v === 'rules', want: 'rules' };
      return { ok: (v) => !!v && (v.startsWith(`${tvs.game}.`) || v.startsWith('kit.')), want: `${tvs.game}.*|kit.*` };
    default: return null;
  }
}

/** Musikstück, das zum TV-Zustand passen muss (null = beliebig). */
function musicOk(tvs) {
  const m = tvs.music;
  if (!m) return true;
  const paused = tvs.mode === 'game' && tvs.pause.length > 0 && !tvs.midnight;
  if (m.paused !== paused) return false;
  if (tvs.midnight) return true;
  if (tvs.mode === 'lobby') return m.want === 'lobby';
  if (tvs.mode === 'results') return m.want === 'tusch' || m.want === null; // null: wartet auf den Sieger
  if (tvs.mode === 'finale') return m.want === 'podium' || m.want === 'fanfare';
  if (tvs.mode === 'game' && tvs.intro) return m.want === 'intro';
  if (tvs.mode === 'game') return m.want !== 'lobby' && m.want !== 'tusch' && m.want !== 'intro';
  return true;
}

export class ChaosError extends Error {}

/**
 * Ein Störungslauf.
 * opts: game, options, phones (Anzahl), seed, disturb (Liste der Störungsarten), sequence (feste Störungsfolge statt Zufall),
 *       gap [min,max] ms zwischen Störungen, offlineMs [min,max] Dauer eines Funklochs,
 *       maxMs (Zeitlimit bis zum Ergebnis), hangMs (so lange darf ein Handy eine unpassende Ansicht zeigen),
 *       skipEvery [min,max] (Spielleitung überspringt, um abzukürzen; null = nie), skipStuckMs (auch mitten in einer Eingabe
 *       überspringen, wenn so lange nichts weitergeht), ui (Anteil der Eingaben über die echte Oberfläche), log, tvQuery
 * @returns {Promise<{ms:number, events:string[], booked:number, tvReloads:number}>}
 */
export async function chaosRun(browser, base, opts) {
  const o = {
    phones: 2, seed: 1, disturb: ['pause', 'skip', 'reload', 'offline', 'leaderOut', 'leave', 'spam', 'late'],
    gap: [2500, 6000], maxMs: 150_000, hangMs: 9000, skipEvery: [4000, 9000], log: false, tvQuery: '?debug=1&season=off',
    tvReloadMax: 1, offlineMs: [3000, 20_000], sequence: null, ui: 0.5, skipStuckMs: 6000, ...opts,
  };
  o.options ??= SHORT[o.game] ?? {};
  const r = rng(o.seed * 7919 + o.phones);
  const t0 = Date.now();
  const events = [];
  const note = (s) => {
    const line = `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s ${s}`;
    events.push(line);
    if (o.log) console.log(`[${o.game}/${o.phones}/${o.seed}] ${line}`);
  };
  const errors = [];
  const contexts = [];
  let failure = null;
  const fail = (msg) => { if (!failure) failure = new ChaosError(`${o.game} mit ${o.phones} Handys, Seed ${o.seed}: ${msg}\n--- Ablauf ---\n${events.slice(-40).join('\n')}`); };

  // Fehler sammeln; Netzwerkrauschen nur ignorieren, solange die Seite absichtlich gestört ist
  const watch = (page, tag, noisy) => {
    const list = [];
    watchErrors(page, tag, list);
    list.push = (...items) => {
      for (const it of items) if (!(noisy() && NET_NOISE.test(it))) { errors.push(it); note(`FEHLER ${it}`); }
      return items.length;
    };
  };

  // ---- TV ----
  const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  contexts.push(tvCtx);
  const tv = await tvCtx.newPage();
  let tvNoisyUntil = 0;
  watch(tv, 'tv', () => Date.now() < tvNoisyUntil);
  await tv.goto(`${base}/tv/${o.tvQuery}`);
  await tv.waitForFunction(() => !!window.__arena);

  // ---- Handys ----
  const phones = [];
  async function openPhone(name, ph = {}) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    contexts.push(ctx);
    const page = await ctx.newPage();
    Object.assign(ph, { name, ctx, page, state: 'on', graceUntil: Date.now() + 8000, noisyUntil: 0, seen: new Map(), lastAct: null, prevAct: null, busy: false, leader: false, badSince: 0, backAt: 0 });
    watch(page, name, () => ph.state !== 'on' || Date.now() < ph.noisyUntil);
    await page.goto(`${base}/?debug=1`);
    await page.fill('#name', name);
    await page.click('#go');
    return ph;
  }
  for (let i = 0; i < o.phones; i++) phones.push(await openPhone(`P${i + 1}`));

  const tvSnap = async () => {
    try {
      return await tv.evaluate(() => {
        const a = window.__arena;
        if (!a) return null;
        return { mode: a.mode, game: a.game, pause: a.pause, intro: a.intro, clock: a.clock, pauseStart: a.pauseStart, shellPlayers: a.shellPlayers, players: a.players, booked: a.booked, music: a.music, midnight: a.midnight, results: a.results };
      });
    } catch { return null; }
  };
  const phSnap = async (ph) => {
    if (ph.state !== 'on') return null;
    try {
      return await ph.page.evaluate(() => {
        const x = window.__phone;
        return x ? { view: x.view, data: x.data, me: x.me, ctl: x.ctl, paused: x.paused, online: x.online, renders: x.renders } : null;
      });
    } catch { return null; }
  };
  const seatOf = (tvs, ph) => tvs?.players.find((p) => p.name === ph.name)?.id ?? null;
  const exec = async (ph, act) => {
    if (ph.state !== 'on') return;
    if (act.wait) return sleep(act.wait);
    if (act.ui) {
      // Echte Oberfläche; verschwindet das Element (Ansicht gewechselt, Pause), ist das in Ordnung
      const loc = ph.page.locator(act.sel).first();
      try {
        if (act.ui === 'click') await loc.click({ timeout: 1500 });
        else if (act.ui === 'fill') await loc.fill(act.text, { timeout: 1500 });
        else if (act.ui === 'press') await loc.press(act.key, { timeout: 1500 });
        else if (act.ui === 'tap') await loc.dispatchEvent('pointerdown', { pointerId: 1, isPrimary: true, button: 0 }, { timeout: 1500 });
        else if (act.ui === 'drag') {
          const box = await loc.boundingBox({ timeout: 1500 });
          if (!box) return false;
          const x0 = box.x + box.width / 2;
          const y0 = box.y + box.height / 2;
          const len = act.power * Math.min(box.width, box.height) * 0.45;
          await ph.page.mouse.move(x0, y0);
          await ph.page.mouse.down();
          await ph.page.mouse.move(x0 - Math.cos(act.angle) * len, y0 - Math.sin(act.angle) * len, { steps: 5 });
          await ph.page.mouse.up();
        }
        return true;
      } catch {
        return false;
      }
    }
    if (act.golfAim) {
      // Richtung und Stärke aus Ball- und Lochposition: Stärke suchen, deren Rollweite knapp hinter das Loch reicht
      const shot = await tv.evaluate(async ({ noise, scale }) => {
        const l = window.__arena.instance?.logic;
        const ball = l?.balls?.[l.current];
        const hole = l?.course?.hole;
        if (!ball || !hole) return null;
        const dx = hole[0] - ball.x;
        const dy = hole[1] - ball.y;
        const { reach } = await import('/games/golf/physics.js');
        const dist = Math.hypot(dx, dy) * 1.1 * scale;
        let lo = 0.05;
        let hi = 1;
        for (let i = 0; i < 12; i++) {
          const mid = (lo + hi) / 2;
          if (reach(mid) < dist) lo = mid; else hi = mid;
        }
        return { action: 'shoot', angle: Math.atan2(dy, dx) + noise, power: hi };
      }, act.golfAim).catch(() => null);
      return shot ? exec(ph, { game: shot }) : undefined;
    }
    try {
      await ph.page.evaluate(([kind, data]) => window.__phone?.[kind](data), [act.game ? 'game' : 'send', act.game ?? act.raw]);
    } catch { /* Seite lädt gerade neu */ }
  };
  const leaderPhone = () => phones.find((p) => p.state === 'on' && p.leader);

  await tv.waitForFunction((n) => window.__arena.players.filter((p) => p.connected).length === n, o.phones, { timeout: 15_000 });
  note(`${o.phones} Handys in der Lobby`);
  let tvs = await tvSnap();
  let snaps = new Map();

  async function startGame() {
    await phones[0].page.waitForFunction(() => window.__phone?.me?.leader && window.__phone.view === 'lobby', null, { timeout: 15_000 });
    await exec(phones[0], { raw: { type: 'startGame', game: o.game, options: o.options } });
    await tv.waitForFunction(() => window.__arena.mode === 'game', null, { timeout: 10_000 });
    note(`Spiel ${o.game} gestartet ${JSON.stringify(o.options)}`);
  }
  await startGame();

  // ---- Störungen ----
  let tvReloads = 0;
  let needRestart = false; // nach TV-Neustart: Spielleitung startet das Spiel erneut
  let epoch = 0; // zählt TV-Neustarts (Spieluhr beginnt dann neu)
  let lastRestart = 0;
  const on = () => phones.filter((p) => p.state === 'on');
  const D = {
    async pause() {
      const lp = leaderPhone();
      if (!lp || tvs?.mode !== 'game' || tvs.pause.length) return false;
      await exec(lp, { raw: { type: 'pause', on: true } });
      try { await tv.waitForFunction(() => window.__arena.pause.includes('leader') || window.__arena.mode !== 'game', null, { timeout: 4000 }); } catch { fail('Pause der Spielleitung kam am TV nicht an'); return true; }
      const a = await tvSnap();
      if (a.mode !== 'game') return true;
      note(`Pause (${a.pause.join(',')})`);
      await sleep(800);
      const b = await tvSnap();
      if (b.mode === 'game' && b.pause.length && a.pauseStart === b.pauseStart && a.clock !== b.clock) fail(`Spieluhr läuft in der Pause weiter (${a.clock} → ${b.clock})`);
      if (b.music && b.mode === 'game' && !b.music.paused) fail('Musik nicht im Pausenzustand');
      await sleep(r.int(300, 2000));
      const lp2 = leaderPhone();
      if (!lp2) return true; // Weiter kommt dann von der neuen Spielleitung, sobald sie da ist (siehe tick)
      await exec(lp2, { raw: { type: 'pause', on: false } });
      note('Weiter');
      return true;
    },
    async skip() {
      const lp = leaderPhone();
      if (!lp || tvs?.mode !== 'game') return false;
      const twice = r() < 0.3;
      await exec(lp, { raw: { type: 'skip' } });
      if (twice) await exec(lp, { raw: { type: 'skip' } });
      note(`Zug überspringen${twice ? ' (doppelt)' : ''}`);
      return true;
    },
    async reload() {
      const ph = r.pick(on());
      if (!ph) return false;
      note(`${ph.name} lädt neu`);
      ph.noisyUntil = Date.now() + 4000;
      ph.graceUntil = Date.now() + 9000;
      ph.seen.clear();
      ph.ack = null;
      try { await ph.page.reload(); } catch { /* egal */ }
      return true;
    },
    async offline(target) {
      const ph = target ?? r.pick(on());
      if (!ph) return false;
      const ms = r.int(...o.offlineMs);
      note(`${ph.name}${ph.leader ? ' (Spielleitung)' : ''} offline für ${(ms / 1000).toFixed(1)} s`);
      ph.state = 'offline';
      ph.ack = null;
      ph.backAt = Date.now() + ms;
      await ph.ctx.setOffline(true);
      return true;
    },
    async leaderOut() {
      const lp = leaderPhone();
      return lp ? D.offline(lp) : false;
    },
    async leave() {
      // Spieler geht (Tab zu). Mit 50 % kommt er später mit neuem Handy und gleichem Namen zurück.
      if (on().length <= 1) return false;
      const ph = r.pick(on());
      note(`${ph.name}${ph.leader ? ' (Spielleitung)' : ''} geht (Tab geschlossen)`);
      ph.state = 'gone';
      ph.noisyUntil = Infinity;
      await ph.ctx.close().catch(() => {});
      // Für immer weg nur, solange genug Spieler für das Spiel bleiben (sonst wartet das Spiel zu Recht)
      // (gezählt werden nur Mitspieler des laufenden Spiels – Zuschauer nach einem Neustart zählen nicht)
      const inGame = (p) => tvs?.shellPlayers.includes(seatOf(tvs, p));
      const enough = phones.filter((p) => p !== ph && p.state !== 'gone' && inGame(p)).length >= (MIN_PLAYERS[o.game] ?? 1);
      if (r() < 0.5 || !enough) ph.backAt = Date.now() + r.int(3000, 15_000);
      return true;
    },
    async spam() {
      const ph = r.pick(on());
      if (!ph?.lastAct) return false;
      note(`${ph.name} tippt mehrfach schnell`);
      for (let i = 0; i < 6; i++) exec(ph, ph.lastAct);
      return true;
    },
    async late() {
      const ph = r.pick(on().filter((p) => p.prevAct));
      if (!ph) return false;
      note(`${ph.name} schickt eine verspätete Antwort ${JSON.stringify(ph.prevAct.game ?? ph.prevAct.raw).slice(0, 80)}`);
      await exec(ph, ph.prevAct);
      return true;
    },
    async allAway() {
      if (!on().length || tvs?.mode !== 'game') return false;
      note('alle Handys offline');
      for (const ph of on()) { ph.state = 'offline'; ph.ack = null; await ph.ctx.setOffline(true); }
      const list = phones.filter((p) => p.state === 'offline');
      for (const ph of list) ph.backAt = Infinity; // auch schon vorher Gestörte bleiben weg, bis der TV wartet
      try {
        await tv.waitForFunction(() => window.__arena.mode !== 'game' || window.__arena.pause.includes('players'), null, { timeout: 25_000 });
      } catch { fail('Niemand mehr verbunden, aber das Spiel pausiert nicht'); }
      const a = await tvSnap();
      await sleep(1500);
      const b = await tvSnap();
      if (a.mode === 'game' && b.mode === 'game' && a.pauseStart === b.pauseStart && a.pause.length && a.clock !== b.clock) fail('Spieluhr läuft weiter, obwohl niemand verbunden ist');
      note(`TV wartet (${b.pause.join(',')}) – erstes Handy kommt zurück`);
      const back = list[0];
      back.backAt = Date.now();
      for (const ph of list.slice(1)) ph.backAt = Date.now() + r.int(2000, 12_000);
      return true;
    },
    async tvReload() {
      if (tvReloads >= o.tvReloadMax || tvs?.mode !== 'game') return false;
      const now = await tvSnap(); // frisch: das Spiel könnte gerade eben geendet haben
      if (now?.mode !== 'game') return false;
      tvReloads++;
      const before = now.players.map((p) => `${p.name}:${p.total}`).sort().join(',');
      const booked = now.booked;
      note('TV lädt mitten im Spiel neu');
      tvNoisyUntil = Date.now() + 6000;
      for (const ph of phones) ph.noisyUntil = Date.now() + 6000;
      await tv.reload();
      await tv.waitForFunction(() => !!window.__arena);
      const s = await tvSnap();
      if (s.mode !== 'lobby') fail(`nach TV-Neustart nicht in der Lobby (${s.mode})`);
      const after = s.players.map((p) => `${p.name}:${p.total}`).sort().join(',');
      if (after !== before) fail(`Raum nach TV-Neustart verändert: ${before} → ${after}`);
      if (s.booked !== 0 && s.booked !== booked) fail('Wertung beim Neustart gebucht');
      bookedBase = s.booked;
      // Alle verbundenen Handys müssen in der Lobby landen (keine Geister-Spielansicht)
      const want = on();
      for (const ph of want) ph.graceUntil = Date.now() + 12_000;
      try {
        await Promise.all(want.map((ph) => ph.page.waitForFunction(() => window.__phone?.view === 'lobby', null, { timeout: 15_000 })));
      } catch {
        const views = await Promise.all(want.map(async (ph) => `${ph.name}=${(await phSnap(ph))?.view}`));
        fail(`Handys nach TV-Neustart nicht in der Lobby: ${views.join(', ')}`);
        return true;
      }
      note('alle Handys wieder in der Lobby – Spiel wird neu gestartet');
      needRestart = true;
      epoch++;
      return true;
    },
  };

  // ---- Hauptschleife ----
  let nextDisturb = Date.now() + r.int(...o.gap);
  let nextSkip = o.skipEvery ? Date.now() + r.int(...o.skipEvery) : Infinity;
  let disturbing = null;
  let bookedBase = tvs.booked;
  let lastClock = null;
  let musicBadSince = 0;
  let leaderPauseSince = 0;
  let seqIndex = 0;
  let lastStateKey = '';
  let resultsAt = 0;
  let resultTotals = null;

  const deadline = t0 + o.maxMs;
  try {
    while (!failure) {
      if (Date.now() > deadline) { fail(`kein Ergebnis nach ${o.maxMs / 1000} s (TV: ${tvs?.mode}/${tvs?.pause})`); break; }
      if (errors.length) { fail(`Seiten-/Konsolenfehler: ${errors.join(' | ')}`); break; }

      // Rückkehr aus Funkloch / mit neuem Handy
      for (const ph of phones) {
        if (ph.backAt && Date.now() >= ph.backAt) {
          ph.backAt = 0;
          if (ph.state === 'offline') {
            note(`${ph.name} wieder online`);
            ph.noisyUntil = Date.now() + 3000;
            ph.graceUntil = Date.now() + 16_000; // Herzschlag-Erkennung (9 s) + Neuverbinden
            ph.state = 'on';
            await ph.ctx.setOffline(false);
          } else if (ph.state === 'gone') {
            note(`${ph.name} kommt mit neuem Handy zurück`);
            await openPhone(ph.name, ph);
            // Alter Platz gilt evtl. noch als verbunden (bzw. getrennt, Rückfrage am neuen Handy) → „Platz zurückholen“
            const take = ph.page.locator('text=Platz zurückholen');
            if (await take.waitFor({ timeout: 2500 }).then(() => true, () => false)) await take.click().catch(() => {});
            ph.graceUntil = Date.now() + 10_000;
          }
        }
      }

      tvs = await tvSnap();
      if (!tvs) { await sleep(200); continue; }
      snaps = new Map();
      for (const ph of on()) snaps.set(ph, await phSnap(ph));
      const peeks = await tv.evaluate((names) => Object.fromEntries(names.map((n) => [n, window.__arena.peek(n)])), on().map((p) => p.name)).catch(() => ({}));
      for (const [ph, s] of snaps) ph.leader = !!s?.me?.leader;

      const pk = `${tvs.mode}|${tvs.intro}|${tvs.pause}`;
      if (pk !== lastStateKey) { lastStateKey = pk; note(`TV: ${tvs.mode}${tvs.intro ? ' (Regeln)' : ''}${tvs.pause.length ? ` pausiert [${tvs.pause}]` : ''}`); }

      // -- Invarianten --
      for (const p of tvs.players) if (!Number.isFinite(p.total)) fail(`Punktestand von ${p.name} ist keine Zahl: ${p.total}`);
      if (tvs.mode === 'game' && tvs.clock != null) {
        const key = tvs.pause.join(',');
        if (lastClock && lastClock.epoch !== epoch) lastClock = null;
        if (lastClock != null && tvs.clock < lastClock.v - 1 && lastClock.game === tvs.game) fail(`Spieluhr läuft rückwärts (${lastClock.v} → ${tvs.clock})`);
        // durchgehend pausiert (gleicher Pausenbeginn) → Uhr steht
        if (lastClock && key && tvs.pauseStart != null && tvs.pauseStart === lastClock.pauseStart && tvs.clock !== lastClock.v) fail(`Spieluhr läuft in der Pause (${key}) weiter`);
        lastClock = { v: tvs.clock, game: tvs.game, epoch, pauseStart: tvs.pauseStart };
      } else lastClock = null;
      if (!musicOk(tvs)) {
        musicBadSince ||= Date.now();
        if (Date.now() - musicBadSince > 4000) fail(`Musik passt nicht: ${JSON.stringify(tvs.music)} bei ${tvs.mode}/${tvs.pause}/intro=${tvs.intro}`);
      } else musicBadSince = 0;
      if (tvs.booked < bookedBase) bookedBase = tvs.booked; // TV neu geladen
      if (tvs.booked > bookedBase + 1) fail(`Abendwertung ${tvs.booked - bookedBase}× gebucht`);

      for (const [ph, s] of snaps) {
        if (Date.now() < ph.graceUntil) { ph.badSince = 0; ph.badCount = 0; continue; }
        const seat = seatOf(tvs, ph);
        const exp = expectedView(tvs, seat);
        const pausedWant = tvs.mode === 'game' && !tvs.midnight && tvs.pause.length > 0 && !tvs.intro;
        // Genauer: dieselbe Ansicht (bei Rundenspielen auch dieselbe Runde/Art), die der TV jetzt schicken würde
        const pk = peeks[ph.name];
        const same = !pk || !s || (pk.view === s.view && (!pk.view.startsWith('kit.') || ((pk.round ?? null) === (s.data?.round ?? null) && (pk.kind ?? null) === (s.data?.kind ?? null))));
        const viewOk = (!exp || (s && exp.ok(s.view))) && same;
        const pauseOk = !s || tvs.intro || s.paused === pausedWant;
        // Abgeschickte Eingabe muss ankommen: Handy und TV stehen sonst nach Sekunden noch bei derselben Eingabe
        if (ph.ack && s && !s.paused && s.online && pk && tvs.mode === 'game' && !tvs.pause.length) {
          const stuck = s.renders === ph.ack.renders && s.view === ph.ack.view && pk.view === ph.ack.view && (s.data?.round ?? null) === ph.ack.round && (s.data?.turn ?? null) === ph.ack.turn;
          if (!stuck) ph.ack = null;
          else if (Date.now() - ph.ack.at > 6000) fail(`${ph.name}: Eingabe in „${s.view}“ (Runde ${ph.ack.round}) über die Oberfläche abgeschickt, aber nach 6 s nicht beim TV angekommen`);
        } else if (ph.ack && (!s || tvs.mode !== 'game')) ph.ack = null;
        // Geisterzustand: Handy hält sich für verbunden und sitzt, der TV führt den Platz aber als getrennt
        const seatRow = tvs.players.find((p) => p.name === ph.name);
        const ghost = s?.online && s?.me && seatRow && !seatRow.connected;
        if (ghost) {
          ph.ghostSince ||= Date.now();
          if (Date.now() - ph.ghostSince > 20_000) fail(`${ph.name}: Geisterzustand – Handy online in „${s.view}“, aber der TV führt den Platz seit 20 s als getrennt`);
        } else ph.ghostSince = 0;
        if (viewOk && pauseOk) { ph.badSince = 0; ph.badCount = 0; continue; }
        ph.badSince ||= Date.now();
        ph.badCount = (ph.badCount ?? 0) + 1;
        if (Date.now() - ph.badSince > o.hangMs && ph.badCount >= 4) {
          fail(`${ph.name} hängt ${(o.hangMs / 1000).toFixed(0)} s in „${s?.view}“ (Runde ${s?.data?.round}, ${s?.data?.kind ?? '-'}, pausiert=${s?.paused}, online=${s?.online}), TV: ${tvs.mode}${tvs.game ? `/${tvs.game}` : ''} intro=${tvs.intro} pause=[${tvs.pause}] – erwartet ${exp?.want} / TV würde ${JSON.stringify(pk)} schicken${pauseOk ? '' : ` pausiert=${pausedWant}`}`);
        }
      }
      if (failure) break;

      // -- Ziel erreicht? --
      if (tvs.mode === 'results') {
        if (!resultsAt) {
          resultsAt = Date.now();
          note(`Ergebnis: ${tvs.results?.map((x) => `${x.id}#${x.place}+${x.award}`).join(' ')}`);
          if (tvs.booked !== bookedBase + 1) fail(`Wertung ${tvs.booked - bookedBase}× gebucht`);
          resultTotals = tvs.players.map((p) => p.total).join(',');
          const sumAward = (tvs.results ?? []).reduce((n, x) => n + x.award, 0);
          if (!Number.isFinite(sumAward)) fail('Ergebnis-Punkte sind keine Zahlen');
        } else if (tvs.players.map((p) => p.total).join(',') !== resultTotals) fail('Punkte ändern sich nach dem Ergebnis noch');
        // Noch etwas beobachten: kein Nachbuchen, alle Handys landen im Ergebnis
        if (Date.now() - resultsAt > o.hangMs + 3000 && !disturbing) {
          const restore = phones.filter((p) => p.state === 'offline' || (p.state === 'gone' && p.backAt));
          if (!restore.length) break;
          for (const p of restore) p.backAt = Math.min(p.backAt || Date.now(), Date.now());
        }
      } else if (tvs.mode === 'lobby' && needRestart) {
        const lp = leaderPhone();
        if (lp && Date.now() - lastRestart > 3000) {
          lastRestart = Date.now();
          note(`${lp.name} startet das Spiel neu`);
          await exec(lp, { raw: { type: 'startGame', game: o.game, options: o.options } });
        }
      } else if (tvs.mode === 'lobby' && !disturbing) {
        fail('Spiel ist ohne Ergebnis in der Lobby gelandet');
        break;
      } else if (tvs.mode === 'game') {
        needRestart = false;
        resultsAt = 0;
        // In der Pause der Spielleitung muss die (evtl. neue) Spielleitung weitermachen
        if (tvs.pause.includes('leader') && !disturbing) {
          leaderPauseSince ||= Date.now();
          if (Date.now() - leaderPauseSince > 3000 && leaderPhone()) {
            leaderPauseSince = Date.now();
            await exec(leaderPhone(), { raw: { type: 'pause', on: false } });
            note('Spielleitung drückt Weiter');
          }
        } else leaderPauseSince = 0;
      }

      // -- Bots --
      for (const [ph, s] of snaps) {
        // In der Pause ist die Oberfläche gesperrt – danach gibt ein Mensch seine Eingabe einfach nochmal ein
        if (s?.paused) { ph.pauseSeen = (ph.pauseSeen ?? 0) + 1; ph.ack = null; if (!ph.busy) ph.seen.clear(); }
        if (!s || ph.busy || tvs.mode !== 'game' || s.paused) continue;
        const useUi = UI_BOTS[s.view] && r() < o.ui;
        const bot = useUi ? UI_BOTS[s.view] : BOTS[s.view];
        const plan = bot?.(s.data ?? {}, r, ph);
        // Neu aufgebaute Ansicht (z. B. nach der Pause frisch geschickt) → wie ein Mensch erneut eingeben
        const key = plan && `${plan.key}#${s.renders}`;
        if (plan && !ph.seen.has(key)) {
          ph.seen.set(key, true);
          ph.busy = true;
          const pauses = ph.pauseSeen;
          (async () => {
            let done = true;
            for (const a of plan.acts) {
              const ok = await exec(ph, a);
              if (a.ui && ok === false) { done = false; break; }
              if (a.game || a.raw) { if (ph.lastAct && ph.lastAct !== a) ph.prevAct = ph.lastAct; ph.lastAct = a; }
            }
            // Über die Oberfläche abgeschickt → der TV muss die Eingabe annehmen
            if (ph.pauseSeen !== pauses) { ph.seen.delete(key); return; } // Pause dazwischen → nochmal
            if (useUi && plan.ack && done) ph.ack = { at: Date.now(), view: s.view, round: s.data?.round ?? null, turn: s.data?.turn ?? null, renders: s.renders };
          })().finally(() => { ph.busy = false; });
        }
        // Spielleitung kürzt ab
        if (ph.leader && Date.now() >= nextSkip && (LULL.has(s.view) || Date.now() - nextSkip > o.skipStuckMs) && s.ctl?.canSkip) {
          nextSkip = Date.now() + r.int(...o.skipEvery);
          exec(ph, { raw: { type: 'skip' } });
        }
      }

      // -- Störung --
      if (!disturbing && Date.now() >= nextDisturb && tvs.mode === 'game' && (o.sequence ? seqIndex < o.sequence.length : o.disturb.length)) {
        // feste Reihenfolge (Suite) oder Zufall aus der Liste (Fehlersuche)
        const kind = o.sequence ? o.sequence[seqIndex++] : r.pick(o.disturb);
        disturbing = (async () => {
          try {
            await D[kind]();
          } catch (err) {
            fail(`Störung ${kind}: ${err.message}`);
          }
        })().finally(() => {
          disturbing = null;
          nextDisturb = Date.now() + r.int(...o.gap);
        });
      }
      await sleep(150);
    }
    if (disturbing) await disturbing;
  } finally {
    if (failure) {
      try {
        const fs = await import('node:fs');
        const { SHOTS } = await import('./harness.mjs');
        fs.mkdirSync(SHOTS, { recursive: true });
        await tv.screenshot({ path: `${SHOTS}/chaos-fail-${o.game}-${o.phones}-${o.seed}-tv.png` }).catch(() => {});
        for (const ph of on()) await ph.page.screenshot({ path: `${SHOTS}/chaos-fail-${o.game}-${o.phones}-${o.seed}-${ph.name}.png` }).catch(() => {});
      } catch { /* egal */ }
    }
    for (const c of contexts) await c.close().catch(() => {});
  }
  if (failure) throw failure;
  note('fertig');
  return { ms: Date.now() - t0, events, booked: tvs?.booked, tvReloads };
}
