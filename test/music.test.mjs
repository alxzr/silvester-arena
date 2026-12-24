import { test } from 'node:test';
import assert from 'node:assert/strict';
import { midi, parseNotes, parseDrums, compilePiece, positionAt, Sequencer } from '../web/tv/sequencer.js';
import { PIECES } from '../web/tv/music-pieces.js';
import { COMPILED, VOICES, MusicEngine, MusicDirector, pieceFor, moodPiece, GAME_MOODS, MOODS } from '../web/tv/music.js';
import { buildChain, parseLevels, duckChain, MUSIC_LEVELS, FX_LEVELS, DEFAULT_LEVELS } from '../web/tv/audio.js';
import { GAMES } from '../web/games/tv-registry.js';
import { FakeAudioContext } from './fake-audio.mjs';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

// ---- Notenschrift -------------------------------------------------------------------------
test('Notennamen → MIDI', () => {
  assert.equal(midi('a4'), 69);
  assert.equal(midi('c4'), 60);
  assert.equal(midi('bb1'), 34);
  assert.equal(midi('f#3'), 54);
  assert.equal(midi('b1'), 35);
  assert.throws(() => midi('h2'));
});

test('Notenspur: Dauer wird übernommen, Akkorde, Pausen, Betonung', () => {
  const { events, length } = parseNotes('c4/4 e4 | g4+c5/8 -/2 a4!/2');
  assert.equal(length, 4 + 4 + 8 + 2 + 2);
  assert.deepEqual(events.map((e) => [e.step, e.dur]), [[0, 4], [4, 4], [8, 8], [18, 2]]);
  assert.deepEqual(events[2].notes, [67, 72]);
  assert.equal(events[3].vel, 1);
  assert.ok(events[0].vel < 1);
  assert.throws(() => parseNotes('c4/x'));
});

test('Schlagzeugspur: ein Zeichen je Sechzehntel, Großbuchstabe betont', () => {
  const { events, length } = parseDrums('K.h. | s...');
  assert.equal(length, 8);
  assert.deepEqual(events.map((e) => [e.step, e.hit, e.vel]), [[0, 'k', 1], [2, 'h', 0.7], [4, 's', 0.7]]);
  assert.throws(() => parseDrums('q...'));
});

// ---- Stücke ---------------------------------------------------------------------------------
test('Alle Stücke: Spuren gleich lang, ganze Takte, gültige Stimmen und Tonumfang', () => {
  const required = ['lobby', 'intro', 'think', 'action', 'groove', 'tension', 'tusch', 'podium', 'fanfare', 'countdown', 'newyear'];
  for (const id of required) assert.ok(PIECES[id], `Stück ${id} fehlt`);
  for (const [id, raw] of Object.entries(PIECES)) {
    const p = compilePiece(raw);
    assert.equal(p.id, id);
    for (const t of p.tracks) assert.equal(t.length, p.length, `${id}/${t.voice}: ${t.length / 16} statt ${p.length / 16} Takte`);
    assert.equal(p.length % 16, 0, `${id}: keine ganzen Takte`);
    assert.ok(p.loopStart % 16 === 0 && p.loopStart < p.length, `${id}: loopStart`);
    if (!p.loop) assert.ok(PIECES[p.next], `${id}: Anschlussstück fehlt`);
    for (const t of p.tracks) {
      assert.ok(VOICES[t.voice], `${id}: unbekannte Stimme ${t.voice}`);
      for (const ev of t.events) for (const n of ev.notes ?? []) assert.ok(n >= 28 && n <= 96, `${id}/${t.voice}: Ton ${n} außerhalb`);
    }
    assert.ok(p.bpm >= 50 && p.bpm <= 160);
  }
});

test('Schleifen beginnen bei loopStart, Einmal-Stücke enden', () => {
  const p = compilePiece({ id: 'x', bpm: 120, loopStart: 16, tracks: [{ voice: 'bass', notes: 'c2/16 | d2/16' }] });
  assert.equal(positionAt(p, 31), 31);
  assert.equal(positionAt(p, 32), 16);
  assert.equal(positionAt(p, 48), 16);
  const once = compilePiece({ id: 'y', bpm: 120, loop: false, next: 'x', tracks: [{ voice: 'bass', notes: 'c2/16' }] });
  assert.equal(positionAt(once, 16), -1);
});

// ---- Sequenzer mit Fake-Uhr ----------------------------------------------------------------
function fakeSeq(opts = {}) {
  const clock = { t: 0 };
  const played = [];
  const log = [];
  const seq = new Sequencer({
    now: () => clock.t,
    voice: (ev, when, dur, inst) => played.push({ id: inst.piece.id, when, ev }),
    onStart: (inst, when, fade) => log.push(['start', inst.piece.id, when, fade]),
    onStop: (inst, when, fade) => log.push(['stop', inst.piece.id, when, fade]),
    onDispose: (inst) => log.push(['dispose', inst.piece.id]),
    onEnd: (inst, when) => log.push(['end', inst.piece.id, when]),
    ...opts,
  });
  return { clock, played, log, seq };
}
const pulse = (id, extra = {}) => compilePiece({ id, bpm: 60, tracks: [{ voice: 'drums', drums: 'kkkk' }], ...extra }); // 4 Schläge je Sekunde

test('Lookahead: Noten liegen exakt im Raster, egal wie unregelmäßig der Timer läuft', () => {
  const { clock, played, seq } = fakeSeq({ startDelay: 0.05 });
  seq.play(pulse('a'));
  let seed = 3;
  while (clock.t < 10) {
    seed = (seed * 48271) % 2147483647;
    clock.t += 0.02 + (seed / 2147483647) * 0.2; // 20–220 ms Abstand
    seq.tick();
  }
  const times = played.map((p) => p.when);
  assert.ok(times.length >= 40);
  times.forEach((t, i) => assert.ok(near(t, 0.05 + i * 0.25), `Note ${i} bei ${t}`));
  assert.equal(new Set(times).size, times.length, 'keine doppelte Note');
});

test('Hängt der Timer, werden verpasste Noten ausgelassen statt gebündelt nachgeholt', () => {
  const { clock, played, seq } = fakeSeq({ startDelay: 0 });
  seq.play(pulse('a'));
  clock.t = 0.1;
  seq.tick();
  const before = played.length;
  clock.t = 3; // 3 s kein Timer
  seq.tick();
  const late = played.slice(before).filter((p) => p.when < clock.t - 0.04);
  assert.equal(late.length, 0);
  assert.ok(played.some((p) => p.when >= 3));
});

test('Kein Doppelstart: dasselbe Stück nochmal starten ändert nichts', () => {
  const { clock, played, seq } = fakeSeq();
  const a = seq.play(pulse('a'));
  clock.t = 0.5;
  assert.equal(seq.play(pulse('a')), a);
  assert.equal(seq.instances.length, 1);
  clock.t = 2;
  seq.tick();
  const times = played.map((p) => p.when);
  assert.equal(new Set(times).size, times.length);
});

test('Überblenden: altes Stück blendet aus, spielt nur bis zum Fade-Ende und wird freigegeben', () => {
  const { clock, played, log, seq } = fakeSeq({ tail: 1 });
  seq.play(pulse('a'), { fade: 1 });
  clock.t = 2;
  seq.tick();
  seq.play(pulse('b'), { fade: 1 });
  const switchAt = 2 + seq.startDelay;
  assert.deepEqual(log.find((l) => l[0] === 'stop'), ['stop', 'a', switchAt, 1]);
  assert.equal(seq.current.piece.id, 'b');
  for (; clock.t < 6; clock.t += 0.1) seq.tick();
  assert.ok(played.filter((p) => p.id === 'a').every((p) => p.when < switchAt + 1));
  assert.ok(played.some((p) => p.id === 'b' && p.when > 5));
  assert.ok(log.some((l) => l[0] === 'dispose' && l[1] === 'a'));
  assert.deepEqual(seq.instances.map((i) => i.piece.id), ['b']);
});

test('Stoppen: danach keine neuen Noten, alle Instanzen werden freigegeben', () => {
  const { clock, played, log, seq } = fakeSeq({ tail: 0.5 });
  seq.play(pulse('a'));
  clock.t = 1;
  seq.tick();
  seq.stop({ fade: 0.5 });
  const n = played.length;
  for (; clock.t < 4; clock.t += 0.1) seq.tick();
  assert.ok(played.slice(n).every((p) => p.when < 1.5));
  assert.equal(seq.busy, false);
  assert.ok(log.some((l) => l[0] === 'dispose'));
});

test('Einmal-Stück meldet sein Ende genau nach dem letzten Takt', () => {
  const { clock, log, seq } = fakeSeq({ startDelay: 0 });
  seq.play(compilePiece({ id: 'once', bpm: 60, loop: false, next: 'a', tracks: [{ voice: 'drums', drums: 'k...k...' }] }));
  for (; clock.t < 3; clock.t += 0.1) seq.tick();
  assert.deepEqual(log.find((l) => l[0] === 'end'), ['end', 'once', 2]);
});

// ---- Engine auf Fake-AudioContext ------------------------------------------------------------
function fakeEngine() {
  const ctx = new FakeAudioContext();
  const chain = buildChain(ctx);
  const fixed = new Set(ctx.nodes);
  const timer = { running: 0, set() { this.running++; return 1; }, clear() { this.running--; } };
  const engine = new MusicEngine(chain, { timer });
  const run = (until, step = 0.1) => {
    while (ctx.currentTime < until - 1e-9) {
      ctx.advance(ctx.currentTime + step);
      engine.tick();
    }
  };
  return { ctx, chain, fixed, timer, engine, run };
}

test('Engine: Tusch geht nahtlos in die Lobbymusik über', () => {
  const { engine, run } = fakeEngine();
  engine.play('tusch');
  assert.equal(engine.playing, 'tusch');
  run(COMPILED.tusch.length * COMPILED.tusch.stepDur + 0.5);
  assert.equal(engine.playing, 'lobby');
});

test('Engine: sauberes Stoppen – keine hängenden Knoten, Timer aus', () => {
  const { ctx, fixed, timer, engine, run } = fakeEngine();
  engine.play('lobby');
  assert.equal(timer.running, 1);
  run(5);
  assert.ok(engine.voiceCount > 0);
  engine.play('action');
  run(9);
  engine.stop({ fade: 0.5 });
  run(14);
  assert.equal(engine.voiceCount, 0);
  assert.equal(engine.playing, null);
  assert.equal(timer.running, 0);
  assert.deepEqual(ctx.dangling(fixed).map((n) => n.kind), []);
  assert.equal(ctx.sources.size, 0);
});

test('Engine: dispose räumt sofort alles ab', () => {
  const { ctx, fixed, engine, run } = fakeEngine();
  engine.play('newyear');
  run(3);
  engine.dispose();
  assert.equal(engine.voiceCount, 0);
  assert.equal(ctx.dangling(fixed).length, 0);
});

// Messwerte vor der Neuabmischung (Dezember 2026): gleichzeitige Stimmen und neue Knoten je Sekunde.
// Klangverbesserungen dürfen die Last auf dem schwachen TV-Chip nicht erhöhen.
const LOAD_BASELINE = {
  lobby: [9, 24.2], intro: [12, 24.4], think: [7, 11.3], action: [13, 56.6], groove: [9, 30.0], tension: [15, 65.0],
  tusch: [9, 25.6], podium: [8, 25.4], fanfare: [10, 23.9], countdown: [6, 4.0], newyear: [12, 19.7],
};

test('Leistung: wenige gleichzeitige Stimmen und Knoten je Sekunde, nicht mehr als vor der Abmischung', () => {
  for (const id of Object.keys(COMPILED)) {
    const { ctx, engine, run } = fakeEngine();
    engine.play(id);
    let maxVoices = 0;
    const startNodes = ctx.nodes.length;
    for (let t = 0.1; t <= 12; t += 0.1) {
      run(t);
      maxVoices = Math.max(maxVoices, engine.voiceCount);
    }
    const perSecond = (ctx.nodes.length - startNodes) / 12;
    assert.ok(maxVoices <= 24, `${id}: ${maxVoices} gleichzeitige Stimmen`);
    assert.ok(perSecond <= 80, `${id}: ${perSecond.toFixed(0)} neue Knoten/s`);
    const [voices, nodes] = LOAD_BASELINE[id];
    assert.ok(maxVoices <= voices, `${id}: ${maxVoices} statt höchstens ${voices} Stimmen`);
    assert.ok(perSecond <= nodes + 0.5, `${id}: ${perSecond.toFixed(1)} statt höchstens ${nodes} Knoten/s`);
  }
});

// ---- Musikalische Kontrolle per Analyse ---------------------------------------------------------
const TONIC = { c: 0, 'c#': 1, db: 1, d: 2, eb: 3, e: 4, f: 5, 'f#': 6, gb: 6, g: 7, ab: 8, a: 9, bb: 10, b: 11 };
const pc = (n) => ((n % 12) + 12) % 12;
/** Tonvorrat einer Tonart; Moll mit erhöhter 6. und 7. Stufe (harmonisch/melodisch). */
function scaleOf(key) {
  const [tonic, mode] = key.split(' ');
  if (tonic === 'chromatic') return null;
  const steps = mode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 9, 10, 11];
  return new Set(steps.map((x) => (TONIC[tonic] + x) % 12));
}
const MELODY_VOICES = new Set(['lead', 'bell', 'brass']);
/** Melodiespuren: Lead/Glocke/Blech mit überwiegend Einzeltönen. */
const melodyTracks = (p) => p.tracks.filter((t) => MELODY_VOICES.has(t.voice) && t.events.filter((e) => e.notes.length === 1).length > t.events.length / 2);

test('Tonart: alle Töne gehören zur notierten Tonart', () => {
  for (const [id, raw] of Object.entries(PIECES)) {
    assert.ok(typeof raw.key === 'string', `${id}: Tonart fehlt`);
    const scale = scaleOf(raw.key);
    if (!scale) continue;
    const p = compilePiece(raw);
    for (const t of p.tracks) {
      for (const ev of t.events) {
        for (const n of ev.notes ?? []) assert.ok(scale.has(pc(n)), `${id}/${t.voice} Takt ${Math.floor(ev.step / 16) + 1}: Ton ${n} nicht in ${raw.key}`);
      }
    }
  }
});

test('Harmonie: Melodietöne auf betonten Zählzeiten sind Akkordtöne oder schrittweise Durchgänge', () => {
  const bad = [];
  for (const [id, raw] of Object.entries(PIECES)) {
    const p = compilePiece(raw);
    const mel = melodyTracks(p);
    const harm = p.tracks.filter((t) => !mel.includes(t) && t.voice !== 'drums');
    // Akkord = alle Begleittöne, die in diesem halben Takt klingen
    const chordAt = (step) => {
      const from = step - (step % 8);
      const pcs = new Set();
      for (const t of harm) for (const e of t.events) if (e.step < from + 8 && e.step + e.dur > from) e.notes.forEach((n) => pcs.add(pc(n)));
      return pcs;
    };
    for (const t of mel) {
      t.events.forEach((e, i) => {
        if (e.step % 8 !== 0 || e.notes.length !== 1) return; // Zählzeiten 1 und 3
        const chord = chordAt(e.step);
        const n = e.notes[0];
        if (!chord.size || chord.has(pc(n))) return;
        const next = t.events[i + 1];
        const passing = next && next.notes.length === 1 && Math.abs(next.notes[0] - n) <= 2 && next.step === e.step + e.dur;
        if (!passing) bad.push(`${id}/${t.voice} Takt ${Math.floor(e.step / 16) + 1}: ${n} über {${[...chord]}}`);
      });
    }
  }
  assert.deepEqual(bad, []);
});

test('Kein Stück hat länger als einen Takt völlige Stille (auch nicht über den Schleifenpunkt)', () => {
  for (const [id, p] of Object.entries(COMPILED)) {
    const active = new Array(p.length).fill(false);
    for (const t of p.tracks) for (const e of t.events) for (let s = e.step; s < e.step + e.dur && s < p.length; s++) active[s] = true;
    // Schleife: Ende und Schleifenanfang hängen zusammen; Einmal-Stücke dürfen am Ende ausklingen
    const seq = p.loop ? [...active, ...active.slice(p.loopStart)] : active;
    let run = 0;
    let longest = 0;
    for (const a of seq) longest = Math.max(longest, (run = a ? 0 : run + 1));
    assert.ok(longest <= 16, `${id}: ${longest / 16} Takte Stille`);
  }
});

test('Schleifen: keine Note reicht über den Schleifenpunkt, jede Spur endet genau dort', () => {
  for (const [id, p] of Object.entries(COMPILED)) {
    if (!p.loop) continue;
    for (const t of p.tracks) {
      for (const e of t.events) assert.ok(e.step + e.dur <= p.length, `${id}/${t.voice}: Note über den Schleifenpunkt`);
    }
  }
});

test('Lobby: mindestens 16 Takte und zwei hörbar verschiedene Teile', () => {
  const p = COMPILED.lobby;
  assert.ok(p.length - p.loopStart >= 16 * 16, `nur ${(p.length - p.loopStart) / 16} Takte`);
  // Teile à 8 Takte: Harmonik (Basstöne je Takt) und Melodie unterscheiden
  const bass = p.tracks.find((t) => t.voice === 'bass');
  const mel = melodyTracks(p)[0];
  const sections = [];
  for (let s = p.loopStart; s < p.length; s += 128) {
    const inSec = (e) => e.step >= s && e.step < s + 128;
    sections.push({
      harmony: bass.events.filter((e) => inSec(e) && e.step % 16 === 0).map((e) => e.notes[0]).join(','),
      melody: mel.events.filter(inSec).map((e) => `${e.step - s}:${e.notes}`).join(' '),
    });
  }
  assert.ok(new Set(sections.map((x) => x.harmony)).size >= 2, 'nur eine Akkordfolge');
  assert.ok(new Set(sections.map((x) => x.melody)).size >= 3, 'zu wenig melodische Abwechslung');
});

test('Ducking: schnelle Effektfolge hält die Musik unten statt zu pumpen, danach Erholung', () => {
  const ctx = new FakeAudioContext();
  const chain = buildChain(ctx);
  const g = chain.duck.gain;
  for (let i = 0; i < 5; i++) {
    ctx.advance(i * 0.2);
    duckChain(chain, 0.75);
  }
  // Jeder Effekt plant das Absenken auf denselben Pegel und verschiebt nur die Erholung nach hinten
  const targets = g.events.filter((e) => e[0] === 'target');
  const downs = targets.filter((e) => e[1] < 1).map((e) => e[1]);
  assert.deepEqual([...new Set(downs)], [0.75]);
  const ups = targets.filter((e) => e[1] === 1).map((e) => e[2]);
  assert.ok(near(ups.at(-1), 0.8 + 0.22, 1e-6));
  // Tieferer Effekt während des Absenkens gewinnt, flacherer danach nicht
  ctx.advance(0.9);
  duckChain(chain, 0.5);
  ctx.advance(1.0);
  duckChain(chain, 0.8);
  assert.equal(g.events.filter((e) => e[0] === 'target').at(-2)[1], 0.5);
});

// ---- Zustand → Stück ------------------------------------------------------------------------------
test('Zuordnung TV-Zustand → Stück', () => {
  assert.equal(pieceFor({ mode: 'lobby' }), 'lobby');
  assert.equal(pieceFor({ mode: 'game', intro: true, mood: 'action' }), 'intro');
  assert.equal(pieceFor({ mode: 'game', mood: 'think' }), 'think');
  assert.equal(pieceFor({ mode: 'game', mood: 'action' }), 'action');
  assert.equal(pieceFor({ mode: 'game', mood: 'groove' }), 'groove');
  assert.equal(pieceFor({ mode: 'game', mood: 'none' }), null);
  assert.equal(pieceFor({ mode: 'game', mood: 'unbekannt' }), 'think');
  assert.equal(pieceFor({ mode: 'game', mood: 'groove', tension: true }), 'tension');
  assert.equal(pieceFor({ mode: 'results' }), 'tusch');
  assert.equal(pieceFor({ mode: 'results', hold: true }), null, 'wartet auf den Sieger');
  assert.equal(pieceFor({ mode: 'finale' }), 'podium');
  assert.equal(pieceFor({ mode: 'finale', winner: true }), 'fanfare');
  // Mitternacht geht immer vor
  assert.equal(pieceFor({ mode: 'game', mood: 'action', midnight: 'final' }), 'countdown');
  assert.equal(pieceFor({ mode: 'results', midnight: 'celebrate' }), 'newyear');
  for (const m of MOODS) assert.ok(moodPiece(m) === null || COMPILED[moodPiece(m)]);
});

test('Jedes Spiel hat eine gültige Grundstimmung', () => {
  for (const g of GAMES) {
    const mood = g.mood ?? GAME_MOODS[g.id] ?? 'think';
    assert.ok(MOODS.includes(mood), `${g.id}: ${mood}`);
  }
  assert.equal(GAMES.find((g) => g.id === 'golf').mood, 'groove');
  assert.equal(GAMES.find((g) => g.id === 'tiel').mood, 'action');
  assert.equal(GAMES.find((g) => g.id === 'kork').mood, 'action', 'Korkenknall ist ein Actionspiel');
});

// ---- Lautstärke & Steuerung --------------------------------------------------------------------------
test('Lautstärkestufen: Standard Musik leise, Effekte normal; Unsinn → Standard', () => {
  assert.deepEqual(DEFAULT_LEVELS, { music: 'quiet', fx: 'normal' });
  assert.deepEqual(parseLevels(null), DEFAULT_LEVELS);
  assert.deepEqual(parseLevels('kaputt{'), DEFAULT_LEVELS);
  assert.deepEqual(parseLevels('{"music":"laut","fx":"off"}'), { music: 'quiet', fx: 'off' });
  assert.deepEqual(parseLevels('{"music":"normal","fx":"normal"}'), { music: 'normal', fx: 'normal' });
  assert.ok(MUSIC_LEVELS.off === 0 && MUSIC_LEVELS.quiet < MUSIC_LEVELS.normal && MUSIC_LEVELS.normal < 1);
  // „leise“ ca. 10–12 dB unter „normal“
  const gap = 20 * Math.log10(MUSIC_LEVELS.normal / MUSIC_LEVELS.quiet);
  assert.ok(gap >= 10 && gap <= 12, `Abstand leise/normal ${gap.toFixed(1)} dB`);
  assert.equal(FX_LEVELS.off, 0);
});

function fakeDirector() {
  const ctx = new FakeAudioContext();
  const chain = buildChain(ctx);
  const fixed = new Set(ctx.nodes);
  const ready = [];
  const lv = [];
  const api = {
    audible: true,
    pausedCalls: [],
    created: false,
    onReady: (cb) => ready.push(cb),
    onLevels: (cb) => lv.push(cb),
    get chain() { return this.created ? chain : null; },
    setPaused(on) { this.pausedCalls.push(on); },
    get musicAudible() { return this.audible; },
    levels: { music: 'quiet', fx: 'normal' },
    unlock() { this.created = true; ready.forEach((cb) => cb(chain)); },
    setAudible(v) { this.audible = v; lv.forEach((cb) => cb()); },
  };
  let engine;
  const director = new MusicDirector({ audioApi: api, makeEngine: (c) => (engine = new MusicEngine(c, { timer: null })) });
  const run = (until) => {
    while (ctx.currentTime < until - 1e-9) {
      ctx.advance(ctx.currentTime + 0.1);
      engine?.tick();
    }
  };
  return { api, director, run, ctx, fixed, get engine() { return engine; } };
}

test('Steuerung: merkt sich das Stück ohne Ton und startet es beim Entsperren', () => {
  const f = fakeDirector();
  f.director.update({ mode: 'game', mood: 'action' });
  assert.equal(f.director.info.want, 'action');
  assert.equal(f.director.info.playing, null);
  f.api.unlock();
  assert.equal(f.engine.playing, 'action');
});

test('Steuerung: gleicher Zustand startet nichts neu; Tusch → Lobby ohne Neustart', () => {
  const f = fakeDirector();
  f.api.unlock();
  f.director.update({ mode: 'results' });
  const inst = f.engine.seq.current;
  f.director.update({ mode: 'results', paused: false });
  assert.equal(f.engine.seq.current, inst);
  f.run(6);
  assert.equal(f.engine.playing, 'lobby');
  const lobbyInst = f.engine.seq.current;
  f.director.update({ mode: 'lobby' });
  assert.equal(f.engine.seq.current, lobbyInst, 'Lobbymusik läuft einfach weiter');
});

test('Steuerung: Pause duckt nur im Spiel; Musik aus stoppt, wieder an startet ohne Tusch', () => {
  const f = fakeDirector();
  f.api.unlock();
  f.director.update({ mode: 'game', mood: 'think', paused: true });
  assert.equal(f.api.pausedCalls.at(-1), true);
  f.director.update({ midnight: 'final' });
  assert.equal(f.api.pausedCalls.at(-1), false, 'Mitternacht: Countdown nicht geduckt');
  f.director.update({ midnight: false, mode: 'results', paused: false });
  f.api.setAudible(false);
  f.run(6);
  assert.equal(f.engine.playing, null);
  assert.equal(f.engine.seq.busy, false);
  assert.equal(f.ctx.dangling(f.fixed).length, 0);
  f.api.setAudible(true);
  assert.equal(f.engine.playing, 'lobby', 'Einmal-Stück wird nicht nachgeholt');
});
