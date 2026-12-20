import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TielGame, GROUND, PERCHES, W, H, ARENAS, ARENA_IDS, COB_SEEDS, VAC_WARN, VAC_SWEEP, surfaceBelow, pickKind, makeMelody, growMelody, matchMelody, MELODY_LENGTHS, vacuumTimes, botCount, resolveArena } from '../web/games/tiel/logic.js';

const rngOf = (seed = 1) => {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
};
const players = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: '#FF7A3D' }));
const run = (game, secs, fn) => {
  for (let t = 0; t < secs; t += 1 / 60) {
    fn?.(t);
    game.update(1 / 60);
  }
};

test('Vögel stehen auf dem Boden, laufen und springen auf Stangen', () => {
  const g = new TielGame({ players: players(1), rng: rngOf(3) });
  g.items = [];
  g.spawn = () => null; // kein Futter
  const b = g.birds[0];
  assert.equal(b.y, GROUND);
  // unter die linke Stange laufen
  b.x = 400;
  g.setInput('p0', { j: true });
  run(g, 0.05);
  g.setInput('p0', {});
  run(g, 1.2);
  assert.equal(b.y, PERCHES[0].y, 'auf der Stange gelandet');
  assert.ok(b.ground);
  g.setInput('p0', { r: true });
  run(g, 0.4);
  assert.ok(b.x > 500);
});

test('Flattern in der Luft geht nur einmal, Segeln bremst den Fall', () => {
  const g = new TielGame({ players: players(1), rng: rngOf(4) });
  g.spawn = () => null;
  const b = g.birds[0];
  b.x = 1850; // nicht unter einer Stange
  g.setInput('p0', { j: true });
  run(g, 0.05);
  g.setInput('p0', {});
  run(g, 0.1);
  g.setInput('p0', { j: true });
  run(g, 0.02);
  assert.ok(b.flapped);
  const vy = b.vy;
  g.setInput('p0', {});
  run(g, 0.02);
  g.setInput('p0', { j: true });
  run(g, 0.02);
  assert.ok(b.vy >= vy, 'zweites Flattern wirkt nicht');
  run(g, 0.6);
  assert.ok(b.vy <= 260, 'segelt langsam');
});

test('Futter fangen gibt Punkte, Gold 5', () => {
  const g = new TielGame({ players: players(1), rng: rngOf(5) });
  const b = g.birds[0];
  g.spawnAcc = -1e9;
  g.items = [];
  const gold = g.spawn('gold', b.x);
  gold.y = GROUND - 200;
  run(g, 1.5);
  assert.equal(b.score, 5);
  assert.equal(b.stats.gold, 1);
  assert.ok(!g.items.includes(gold));
});

test('Kopfsprung betäubt und klaut ein Korn, das andere fangen können', () => {
  const g = new TielGame({ players: players(2), rng: rngOf(6) });
  g.spawnAcc = -1e9;
  const [a, v] = g.birds;
  v.score = 4;
  v.x = 800;
  a.x = 800;
  a.y = GROUND - 300;
  a.vy = 400;
  a.ground = false;
  run(g, 0.4);
  assert.equal(a.stats.stomps, 1);
  assert.ok(v.stun > 0 || v.stats.stomped === 1);
  assert.equal(v.score, 3);
  assert.ok(g.items.some((it) => it.lostBy === v.id) || a.score === 1);
});

test('Böller knallt am Boden nach der Lunte und betäubt Vögel in der Nähe', () => {
  const g = new TielGame({ players: players(2), rng: rngOf(7) });
  g.spawnAcc = -1e9;
  const [a, far] = g.birds;
  a.x = 1000;
  a.score = 5;
  far.x = 1700;
  const bomb = g.spawn('bomb', 1080);
  bomb.y = GROUND - 10;
  const events = [];
  for (let i = 0; i < 120; i++) events.push(...g.update(1 / 60));
  const boom = events.find((e) => e.type === 'boom');
  assert.ok(boom, 'Knall');
  assert.deepEqual(boom.hit.map((h) => h.id), [a.id]);
  assert.equal(a.score, 3);
  assert.ok(a.stun > 0);
  assert.equal(far.stun, 0);
});

test('Spielende, Platzierung mit Gleichstand und Bonus', () => {
  const g = new TielGame({ players: players(3), duration: 60, rng: rngOf(8) });
  run(g, 61);
  assert.ok(g.over);
  for (const b of g.birds) b.score = 0;
  g.birds[0].score = 7;
  g.birds[1].score = 4;
  g.birds[2].score = 7;
  const r = g.ranking({ p1: 2 });
  assert.deepEqual(r.map((x) => [x.id, x.place]), [['p0', 1], ['p2', 1], ['p1', 3]]);
  assert.equal(r.find((x) => x.id === 'p1').score, 6); // 4 + 2 Bonus
});

test('Spiel läuft stabil: kein Vogel fällt durch den Boden, Punkte nie negativ', () => {
  const g = new TielGame({ players: players(4), duration: 90, rng: rngOf(9) });
  const rnd = rngOf(10);
  run(g, 90, () => {
    for (const b of g.birds) if (rnd() < 0.05) g.setInput(b.id, { l: rnd() < 0.4, r: rnd() < 0.4, j: rnd() < 0.3 });
  });
  for (const b of g.birds) {
    assert.ok(b.y <= GROUND + 0.01, `y=${b.y}`);
    assert.ok(b.score >= 0);
  }
  assert.ok(g.birds.some((b) => b.stats.eaten > 0));
});

test('Futtermix: später mehr Böller und Gold', () => {
  const count = (p) => {
    const r = rngOf(11);
    const c = { seed: 0, millet: 0, gold: 0, bomb: 0 };
    for (let i = 0; i < 4000; i++) c[pickKind(p, r)]++;
    return c;
  };
  const early = count(0);
  const late = count(1);
  assert.ok(late.bomb > early.bomb && late.gold > early.gold);
  assert.ok(early.seed > early.bomb * 3);
});

test('surfaceBelow: Stange nur, wenn darüber', () => {
  assert.equal(surfaceBelow(400, 100), PERCHES[0].y);
  assert.equal(surfaceBelow(400, 700), GROUND);
  assert.equal(surfaceBelow(50, 100), GROUND);
});

test('Pfeif-Finale: Melodien wachsen, prüfen von vorne', () => {
  const r = rngOf(12);
  let m = makeMelody(3, r);
  assert.equal(m.length, 3);
  for (const len of MELODY_LENGTHS.slice(1)) {
    const next = growMelody(m, len, r);
    assert.equal(next.length, len);
    assert.deepEqual(next.slice(0, m.length), m);
    m = next;
  }
  for (let i = 2; i < m.length; i++) assert.ok(!(m[i] === m[i - 1] && m[i] === m[i - 2]), 'nie dreimal gleich');
  assert.equal(matchMelody([0, 1, 2], [0, 1, 2]), 3);
  assert.equal(matchMelody([0, 1, 2], [0, 2]), 1);
  assert.equal(matchMelody([0, 1, 2], 'x'), 0);
});

// ---- Arenen, Power-ups, Ereignisse, Computer-Sittiche ----------------------------------------

const quiet = (o) => {
  const g = new TielGame({ players: players(1), vacuum: false, rng: rngOf(21), ...o });
  g.spawnAcc = -1e9;
  return g;
};

/** Versucht von Fläche fromIdx (null = Boden) per Sprung, Flattern und Segeln auf Stange toIdx zu kommen. */
function reach(arena, fromIdx, toIdx) {
  for (const t0 of [0, 0.95, 1.9, 2.85]) {
    const probe = quiet({ arena });
    const from = fromIdx == null ? { x1: 70, x2: W - 70 } : probe.perches[fromIdx];
    for (let x = from.x1 + 10; x <= from.x2 - 10; x += 40) for (const dir of [-1, 0, 1]) for (const flapAt of [0.25, 0.42, 0.55, 99]) for (const glide of [false, true]) {
      const g = quiet({ arena });
      g.t = t0;
      g.placeSwings(0, true);
      const b = g.birds[0];
      const f = fromIdx == null ? null : g.perches[fromIdx];
      Object.assign(b, { x, y: f ? f.y : GROUND, on: f, ground: true });
      const target = g.perches[toIdx];
      for (let i = 1; i <= 160; i++) {
        const t = i / 60;
        const press = i === 1 || (t >= flapAt && t < flapAt + 1 / 60);
        g.setInput('p0', { l: dir < 0, r: dir > 0, j: press || (flapAt < 99 && t > flapAt + 0.05 && (glide || t < flapAt + 0.6)) });
        g.update(1 / 60);
        if (b.ground && b.on === target) return true;
      }
    }
  }
  return false;
}

for (const arena of ARENA_IDS) {
  test(`Arena ${ARENAS[arena].name}: jede Stange ist vom Boden aus erreichbar (Sprung + Flattern)`, () => {
    const n = quiet({ arena }).perches.length;
    const seen = new Set();
    let frontier = [null];
    while (frontier.length) {
      const next = [];
      for (const f of frontier) for (let k = 0; k < n; k++) if (!seen.has(k) && reach(arena, f, k)) {
        seen.add(k);
        next.push(k);
      }
      frontier = next;
    }
    assert.equal(seen.size, n, `unerreichbar: ${[...Array(n).keys()].filter((k) => !seen.has(k))}`);
  });

  test(`Arena ${ARENAS[arena].name}: alles bleibt im Spielfeld, Köpfe und Namen sichtbar`, () => {
    const g = quiet({ arena });
    for (let i = 0; i < 8 * 60; i++) {
      g.update(1 / 60);
      for (const p of g.perches) {
        assert.ok(p.x1 >= 60 && p.x2 <= W - 60 && p.x1 < p.x2, `x ${p.x1}…${p.x2}`);
        assert.ok(p.y >= 240 && p.y <= GROUND - 150, `y ${p.y}`);
      }
    }
    assert.ok(GROUND < H - 60, 'Boden nicht abgeschnitten');
  });
}

test('Schaukel pendelt und nimmt den Vogel mit', () => {
  const g = quiet({ arena: 'aviary' });
  const seat = g.perches.find((p) => p.kind === 'swing');
  const b = g.birds[0];
  Object.assign(b, { x: (seat.x1 + seat.x2) / 2, y: seat.y, on: seat, ground: true });
  const xs = [];
  run(g, 3.8, () => xs.push(b.x));
  assert.equal(b.on, seat, 'sitzt noch drauf');
  assert.ok(Math.max(...xs) - Math.min(...xs) > 200, `schwingt mit: ${Math.min(...xs)}…${Math.max(...xs)}`);
  assert.ok(Math.abs(b.x - (seat.x1 + seat.x2) / 2) < 5, 'rutscht nicht weg');
});

test('Wäscheleine federt bei schnellem Fall, sanft gesegelt kann man darauf stehen', () => {
  const g = quiet({ arena: 'balcony' });
  const line = g.perches.find((p) => p.bounce);
  const b = g.birds[0];
  Object.assign(b, { x: 1200, y: line.y - 200, vy: 300, ground: false });
  const ev = [];
  for (let i = 0; i < 40 && !ev.some((e) => e.type === 'bounce'); i++) ev.push(...g.update(1 / 60));
  assert.ok(ev.some((e) => e.type === 'bounce'), 'federt');
  assert.ok(b.vy < -1000, 'schleudert hoch');
  const g2 = quiet({ arena: 'balcony' });
  const b2 = g2.birds[0];
  Object.assign(b2, { x: 1200, y: line.y - 100, vy: 100, ground: false });
  g2.setInput('p0', { j: true });
  g2.birds[0].jumpHeld = true;
  run(g2, 1);
  assert.ok(b2.ground && b2.on?.bounce, 'steht auf der Leine');
});

test('Glöckchen verdoppelt Körner, Feder erlaubt dreimal Flattern', () => {
  const g = quiet();
  const b = g.birds[0];
  const bell = g.spawn('bell', b.x);
  bell.y = GROUND - 150;
  run(g, 1.2);
  assert.ok(b.pow.bell > 0, 'Glöckchen wirkt');
  assert.ok(!g.items.includes(bell));
  const seed = g.spawn('millet', b.x);
  seed.y = GROUND - 120;
  run(g, 1);
  assert.equal(b.score, 6, 'Kolbenhirse doppelt');
  run(g, 8);
  assert.equal(b.pow.bell, 0, 'läuft ab');

  const f = quiet();
  const fb = f.birds[0];
  fb.pow.feather = 5;
  fb.x = 1850;
  let flaps = 0;
  const tap = () => {
    f.setInput('p0', { j: true });
    flaps += f.update(1 / 60).filter((e) => e.type === 'flap').length;
    f.setInput('p0', {});
    f.update(1 / 60);
  };
  tap();
  for (let i = 0; i < 5; i++) {
    run(f, 0.1);
    tap();
  }
  assert.equal(flaps, 3, 'genau drei Flattersprünge');
});

test('Riesenkolben bringt Körner nach und nach – ein Böller unterbricht', () => {
  const g = quiet();
  const b = g.birds[0];
  const cob = g.spawn('cob', b.x);
  cob.y = GROUND - 150;
  run(g, 0.9);
  assert.ok(b.munch > 0 && b.score < COB_SEEDS, 'knabbert noch');
  run(g, 3);
  assert.equal(b.score, COB_SEEDS);
  const g2 = quiet();
  const b2 = g2.birds[0];
  const cob2 = g2.spawn('cob', b2.x);
  cob2.y = GROUND - 150;
  run(g2, 0.9);
  const bomb = g2.spawn('bomb', b2.x + 40);
  bomb.y = GROUND - 2;
  run(g2, 2);
  assert.ok(b2.score < COB_SEEDS, `unterbrochen: ${b2.score}`);
  assert.equal(b2.munch, 0);
});

test('Power-ups kommen nie doppelt', () => {
  const g = quiet();
  g.spawn('bell', 300);
  assert.equal(g.spawn('feather', 600).kind, 'seed');
  const r = rngOf(3);
  const kinds = new Set(Array.from({ length: 3000 }, () => pickKind(0.5, r)));
  for (const k of ['cob', 'bell', 'feather']) assert.ok(kinds.has(k), `${k} kommt vor`);
});

test('Staubsauger-Alarm: Vorwarnung, dann verliert, wer am Boden bleibt', () => {
  assert.deepEqual(vacuumTimes(60), [27]);
  assert.equal(vacuumTimes(120).length, 2);
  const g = new TielGame({ players: players(2), rng: rngOf(31), duration: 60 });
  g.spawnAcc = -1e9;
  const [floor, safe] = g.birds;
  floor.score = 5;
  safe.score = 5;
  const p = g.perches[0];
  Object.assign(safe, { x: (p.x1 + p.x2) / 2, y: p.y, on: p, ground: true });
  floor.x = 1000;
  const ev = [];
  g.t = 26.9;
  for (let i = 0; i < 60 * 0.5; i++) ev.push(...g.update(1 / 60));
  assert.ok(ev.some((e) => e.type === 'vacWarn'), 'Warnung');
  assert.equal(g.vac.state, 'warn');
  assert.equal(floor.score, 5, 'während der Warnung passiert nichts');
  for (let i = 0; i < 60 * (VAC_WARN + VAC_SWEEP); i++) ev.push(...g.update(1 / 60));
  assert.ok(ev.some((e) => e.type === 'suck' && e.id === floor.id));
  assert.equal(floor.score, 3);
  assert.equal(safe.score, 5, 'auf der Stange sicher');
  assert.equal(g.vac.state, 'idle');
});

test('Wasserhahn in der Küche: Tropfen macht nass und löscht Böller', () => {
  const g = quiet({ arena: 'kitchen' });
  const d = g.drips[0];
  const counter = g.perches.find((p) => p.kind === 'counter');
  const b = g.birds[0];
  Object.assign(b, { x: d.x, y: counter.y, on: counter, ground: true });
  const ev = [];
  for (let i = 0; i < 60 * 4; i++) ev.push(...g.update(1 / 60));
  assert.ok(ev.some((e) => e.type === 'splash' && e.id === b.id), 'nass');
  const g2 = quiet({ arena: 'kitchen' });
  g2.birds[0].x = 300;
  const bomb = g2.spawn('bomb', g2.drips[0].x);
  Object.assign(bomb, { y: counter.y, landed: true, on: g2.perches.find((p) => p.kind === 'counter'), fuse: 99, life: 99 });
  const ev2 = [];
  for (let i = 0; i < 60 * 4; i++) ev2.push(...g2.update(1 / 60));
  assert.ok(ev2.some((e) => e.type === 'fizzle'), 'zisch');
  assert.ok(!g2.items.includes(bomb));
});

test('Kopfsprung-Opfer plustert sich danach empört auf (mit Sprechblase)', () => {
  const g = new TielGame({ players: players(2), rng: rngOf(6), vacuum: false });
  g.spawnAcc = -1e9;
  const [a, v] = g.birds;
  v.x = 800;
  a.x = 800;
  a.y = GROUND - 300;
  a.vy = 400;
  a.ground = false;
  const ev = [];
  for (let i = 0; i < 60 * 1.6; i++) ev.push(...g.update(1 / 60));
  assert.equal(v.mood?.kind, 'huff');
  assert.ok(ev.some((e) => e.type === 'say' && e.id === v.id));
});

test('Computer-Sittiche: Anzahl, deterministisch, sammeln Futter, zählen nicht für die Wertung', () => {
  assert.equal(botCount('auto', 1), 2);
  assert.equal(botCount('auto', 2), 1);
  assert.equal(botCount('auto', 3), 0);
  assert.equal(botCount(2, 3), 1);
  assert.equal(botCount(0, 1), 0);
  assert.equal(resolveArena('kitchen'), 'kitchen');
  for (let i = 0; i < 20; i++) assert.notEqual(resolveArena('random', Math.random, 'room'), 'room');
  const sim = () => {
    const g = new TielGame({ players: players(1), bots: 2, rng: rngOf(77), arena: 'room', duration: 60 });
    run(g, 40);
    return g;
  };
  const a = sim();
  const b = sim();
  assert.equal(a.birds.length, 3);
  assert.deepEqual(a.birds.map((x) => [x.x, x.y, x.score]), b.birds.map((x) => [x.x, x.y, x.score]), 'gleicher Zufall → gleiches Spiel');
  const bots = a.birds.filter((x) => x.bot);
  assert.ok(bots.every((x) => x.score > 5), `Bots sammeln: ${bots.map((x) => x.score)}`);
  assert.ok(bots.some((x) => x.stats.stomps + x.stats.booms > 0 || x.y < GROUND), 'Bots sind unterwegs');
  assert.deepEqual(a.ranking({}, { humans: true }).map((r) => r.id), ['p0']);
  const before = a.byId.bot1.input;
  a.setInput('bot1', { r: true });
  assert.equal(a.byId.bot1.input, before, 'Handys steuern keine Computer-Sittiche');
});

test('Computer-Sittiche fliehen vor dem Staubsauger nach oben', () => {
  const g = new TielGame({ players: players(1), bots: 2, rng: rngOf(5), duration: 60 });
  g.spawnAcc = -1e9;
  g.items = [];
  g.t = 26.95;
  run(g, VAC_WARN + VAC_SWEEP + 0.5);
  for (const b of g.birds.filter((x) => x.bot)) assert.equal(b.stats.sucked, 0, `${b.id} entkommt`);
});

// ---- Bastelparty: flache Farben statt Canvas-Verläufe (web/games/tiel/flat.js) ----
import { flatColor, flat } from '../web/games/tiel/flat.js';

test('flatColor: deckende Stopps werden gemittelt, Leuchtschleier verschwinden', () => {
  assert.equal(flatColor(['#000000', '#ffffff']), '#808080');
  assert.equal(flatColor(['#f2892a', '#f2892a', 'rgba(242,137,42,0)']), '#f2892a'); // Wange bleibt
  assert.equal(flatColor(['rgba(255, 200, 120, 0.22)', 'rgba(255, 200, 120, 0)']), 'rgba(0, 0, 0, 0)'); // Lampenlicht weg
  // flat() liefert einen echten String – alte WebViews nehmen als fillStyle kein Objekt mit toString() an
  assert.equal(typeof flat('#102030', '#304050'), 'string');
  assert.equal(flat('#102030', '#304050'), '#203040');
  assert.equal(flat('#102030', '#304050'), flat('#102030', '#304050'));
});

/**
 * Zeichenfläche als Attrappe: Jede Zuweisung an fillStyle/strokeStyle muss ein String sein (kein Verlauf,
 * kein Objekt, das sich erst per toString() in eine Farbe verwandelt). Alle anderen Aufrufe tun nichts.
 */
function strictCtx(bad) {
  const state = {};
  const noop = () => {};
  return new Proxy(state, {
    get(t, k) {
      if (k === 'measureText') return (s) => ({ width: String(s).length * 10 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => { bad.push(String(k)); return {}; };
      if (k in t) return t[k];
      return noop;
    },
    set(t, k, v) {
      if ((k === 'fillStyle' || k === 'strokeStyle') && typeof v !== 'string') bad.push(`${String(k)} = ${typeof v}`);
      t[k] = v;
      return true;
    },
  });
}

test('Haubenalarm-Kulissen und Vögel setzen nur echte Farb-Strings (keine Verläufe)', async () => {
  const bad = [];
  const fakeCanvas = () => ({ width: 1, height: 1, getContext: () => strictCtx(bad) });
  const had = 'document' in globalThis;
  const prev = globalThis.document;
  globalThis.document = { createElement: fakeCanvas, fonts: undefined };
  try {
    const { paintArena } = await import('../web/games/tiel/scenes.js');
    const { drawBird } = await import('../web/games/tiel/render.js');
    for (const id of ARENA_IDS) for (const season of [false, true]) paintArena(strictCtx(bad), id, { season, top: 92 });
    const bird = { x: 400, y: 600, facing: 1, vx: 0, vy: 0, ground: true, stun: 0, happy: 1, eat: 0, walk: 0, flap: 0 };
    for (const variant of [0, 1, 2, 3]) drawBird(strictCtx(bad), bird, '#e04f6b', 0, { variant, hat: true, scale: 1.2 });
  } finally {
    if (had) globalThis.document = prev;
    else delete globalThis.document;
  }
  assert.deepEqual([...new Set(bad)], []);
});
