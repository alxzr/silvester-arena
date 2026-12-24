// Musik-Engine des TV: synthetische Stimmen (Bass, Pad, Pluck, Melodie, Glocke, Blech, Rauschen-Percussion),
// Lookahead-Sequenzer auf der AudioContext-Uhr, Überblenden zwischen Stücken und Zuordnung TV-Zustand → Stück.
//
// Leistung: jede Note besteht aus 2–6 kurzlebigen Knoten, die sich nach dem Ausklingen selbst
// abmelden (disconnect). Geplant wird nur 0,3 s voraus, der Timer läuft nur, solange Musik spielt.
import { hasOwn } from '../shared/util.js';
import { compilePiece, Sequencer, freq } from './sequencer.js';
import { PIECES } from './music-pieces.js';
import { audio } from './audio.js';

export const COMPILED = Object.fromEntries(Object.entries(PIECES).map(([k, p]) => [k, compilePiece(p)]));

// ---- Zustand → Stück ------------------------------------------------------------------
/** Grundstimmung je Spiel, falls das Spielmodul kein `mood` angibt (Rätsel/Schätzen → denken). */
export const GAME_MOODS = { golf: 'groove', tiel: 'action' };
const MOOD_PIECES = { think: 'think', calm: 'think', action: 'action', groove: 'groove', tension: 'tension', none: null };
export const MOODS = Object.keys(MOOD_PIECES);

export function moodPiece(mood) {
  return hasOwn(MOOD_PIECES, mood) ? MOOD_PIECES[mood] : 'think';
}

/**
 * Welches Stück passt zum TV-Zustand?
 * s: { mode: 'lobby'|'game'|'results'|'finale', midnight: false|'final'|'celebrate', intro, mood, tension, winner, hold }
 * @returns {string|null} Stück-ID (null = Stille)
 */
export function pieceFor(s = {}) {
  if (s.midnight === 'final') return 'countdown';
  if (s.midnight === 'celebrate') return 'newyear';
  switch (s.mode) {
    case 'game':
      if (s.intro) return 'intro';
      if (s.tension) return 'tension';
      return moodPiece(s.mood);
    case 'results':
      return s.hold ? null : 'tusch'; // hold: Der Schlussakkord soll auf den Sieger fallen
    case 'finale':
      return s.winner ? 'fanfare' : 'podium';
    default:
      return 'lobby';
  }
}

// ---- Stimmen ------------------------------------------------------------------------------
const noiseBufs = new WeakMap();
function noiseBuffer(ctx) {
  let buf = noiseBufs.get(ctx);
  if (!buf) {
    buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
    const d = buf.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      d[i] = (seed / 0x3fffffff) - 1;
    }
    noiseBufs.set(ctx, buf);
  }
  return buf;
}

function osc(ctx, type, f, detune = 0) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = f;
  if (detune) o.detune.value = detune;
  return o;
}

function filter(ctx, type, f, q = 0.7) {
  const n = ctx.createBiquadFilter();
  n.type = type;
  n.frequency.value = f;
  n.Q.value = q;
  return n;
}

/** Hüllkurve: Anstieg, Abfall auf Haltepegel, Ausklingen ab t + d. Gibt das Ende zurück. */
function env(param, t, d, { a = 0.01, peak = 1, sustain = 0.7, decay = 0.2, r = 0.2 }) {
  param.setValueAtTime(0.0001, t);
  param.linearRampToValueAtTime(peak, t + a);
  if (sustain !== 1) param.setTargetAtTime(peak * sustain, t + a, decay);
  const off = Math.max(t + d, t + a + 0.005);
  param.setTargetAtTime(0.0001, off, r / 4);
  return off + r;
}

/** Perkussive Hüllkurve: Anstieg und exponentielles Abklingen. */
function hit(param, t, peak, tau, a = 0.002) {
  param.setValueAtTime(0.0001, t);
  param.linearRampToValueAtTime(peak, t + a);
  param.setTargetAtTime(0.0001, t + a, tau);
  return t + a + tau * 5;
}

function noiseSrc(ctx, t, len) {
  const src = ctx.createBufferSource();
  const buf = noiseBuffer(ctx);
  src.buffer = buf;
  const offset = ((t * 7919) % 1) * Math.max(0, buf.duration - len - 0.01);
  src.start(t, offset, len);
  return src;
}

/**
 * Eine Note bzw. ein Schlag. Gibt { sources, nodes } zurück; out ist der Eingang der Stück-Instanz.
 * `amp` enthält bereits Anschlagstärke und Spurpegel.
 */
export const VOICES = {
  // Sägezahn + Rechteck eine Oktave höher (Oktav-Dopplung) durch einen leicht resonanten Tiefpass,
  // danach im Bass-Bus sanft gesättigt: Obertöne zwischen 120 und 400 Hz machen den Bass auch auf
  // TV-Lautsprechern hörbar, die den Grundton (40–110 Hz) kaum wiedergeben.
  bass(ctx, out, t, d, notes, amp) {
    const f = freq(notes[0]);
    const g = ctx.createGain();
    const end = env(g.gain, t, d * 0.92, { a: 0.008, peak: 0.15 * amp, sustain: 0.6, decay: 0.18, r: 0.09 });
    const saw = osc(ctx, 'sawtooth', f);
    const oct = osc(ctx, 'square', f * 2, 4);
    const lp = filter(ctx, 'lowpass', Math.min(2400, f * 9 + 300), 2.2);
    saw.connect(lp);
    oct.connect(lp);
    lp.connect(g);
    g.connect(out);
    for (const s of [saw, oct]) { s.start(t); s.stop(end); }
    return { sources: [saw, oct], nodes: [lp, g] };
  },
  pad(ctx, out, t, d, notes, amp) {
    const g = ctx.createGain();
    const lp = filter(ctx, 'lowpass', 2200, 0.5);
    const end = env(g.gain, t, d, { a: Math.min(0.6, d * 0.3), peak: (0.075 / Math.sqrt(notes.length)) * amp, sustain: 1, r: 0.9 });
    const sources = [];
    for (const m of notes) for (const det of [-9, 8]) sources.push(osc(ctx, 'sawtooth', freq(m), det));
    for (const s of sources) { s.connect(lp); s.start(t); s.stop(end); }
    lp.connect(g).connect(out);
    return { sources, nodes: [lp, g] };
  },
  pluck(ctx, out, t, d, notes, amp) {
    const g = ctx.createGain();
    const lp = filter(ctx, 'lowpass', 6000, 0.6);
    const end = hit(g.gain, t, (0.16 / Math.sqrt(notes.length)) * amp, Math.min(0.12, d * 0.4 + 0.03), 0.004);
    const sources = [];
    for (const m of notes) sources.push(osc(ctx, 'triangle', freq(m), -6), osc(ctx, 'square', freq(m), 6));
    for (const s of sources) { s.connect(lp); s.start(t); s.stop(end); }
    lp.connect(g).connect(out);
    return { sources, nodes: [lp, g] };
  },
  // Melodie: zwei Dreiecke plus ein gefilterter Sägezahn für Präsenz (früher Sinus eine Oktave tiefer)
  lead(ctx, out, t, d, notes, amp) {
    const f = freq(notes[0]);
    const g = ctx.createGain();
    const lp = filter(ctx, 'lowpass', Math.min(6000, f * 6), 0.6);
    const end = env(g.gain, t, d * 0.95, { a: 0.02, peak: 0.12 * amp, sustain: 0.75, decay: 0.35, r: 0.2 });
    const sources = [osc(ctx, 'triangle', f, -5), osc(ctx, 'triangle', f, 5), osc(ctx, 'sawtooth', f, 0)];
    for (const s of sources) { s.connect(lp); s.start(t); s.stop(end); }
    lp.connect(g).connect(out);
    return { sources, nodes: [lp, g] };
  },
  bell(ctx, out, t, d, notes, amp) {
    const sources = [];
    const nodes = [];
    const level = (0.12 / Math.sqrt(notes.length)) * amp;
    const partials = [[0.5, 0.15, 2.4], [1, 1, 2], [1.2, 0.35, 1.3], [1.5, 0.25, 1], [2, 0.35, 0.8], [2.76, 0.16, 0.45]];
    for (const m of notes) {
      const f = freq(m);
      for (const [ratio, a, tau] of partials) {
        if (f * ratio > 9000) continue;
        const o = osc(ctx, 'sine', f * ratio);
        const g = ctx.createGain();
        const end = hit(g.gain, t, a * level, tau / 3, 0.003);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(end);
        sources.push(o);
        nodes.push(g);
      }
    }
    return { sources, nodes };
  },
  brass(ctx, out, t, d, notes, amp) {
    const g = ctx.createGain();
    const lp = filter(ctx, 'lowpass', 400, 1.1);
    lp.frequency.setValueAtTime(450, t);
    lp.frequency.linearRampToValueAtTime(3400, t + 0.05);
    lp.frequency.setTargetAtTime(2200, t + 0.05, 0.2);
    const end = env(g.gain, t, d * 0.9, { a: 0.025, peak: (0.11 / Math.sqrt(notes.length)) * amp, sustain: 0.8, decay: 0.25, r: 0.14 });
    const sources = [];
    for (const m of notes) for (const det of [-7, 7]) sources.push(osc(ctx, 'sawtooth', freq(m), det));
    for (const s of sources) { s.connect(lp); s.start(t); s.stop(end); }
    lp.connect(g).connect(out);
    return { sources, nodes: [lp, g] };
  },
  drums(ctx, out, t, d, kind, amp) {
    const g = ctx.createGain();
    if (kind === 'k') {
      // Dreieck statt Sinus: der Anschlag (Obertöne um 500 Hz) bleibt auch auf kleinen Lautsprechern
      const o = osc(ctx, 'triangle', 180);
      o.frequency.setValueAtTime(180, t);
      o.frequency.exponentialRampToValueAtTime(55, t + 0.09);
      const end = hit(g.gain, t, 0.26 * amp, 0.06);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(end);
      return { sources: [o], nodes: [g] };
    }
    const shape = {
      s: ['bandpass', 2200, 0.7, 0.3, 0.055],
      r: ['bandpass', 2600, 0.8, 0.14, 0.03],
      h: ['highpass', 6500, 0.7, 0.3, 0.018],
      o: ['highpass', 6500, 0.7, 0.16, 0.08],
      t: ['bandpass', 5200, 1.2, 0.26, 0.025],
      x: ['highpass', 4000, 0.6, 0.2, 0.38],
    }[kind];
    if (!shape) return { sources: [], nodes: [] };
    const [type, f, q, peak, tau] = shape;
    const fl = filter(ctx, type, f, q);
    const end = hit(g.gain, t, peak * amp, tau, kind === 't' ? 0.012 : 0.002);
    const src = noiseSrc(ctx, t, end - t + 0.01);
    src.connect(fl).connect(g).connect(out);
    return { sources: [src], nodes: [fl, g] };
  },
};

/** Sättigungskennlinie des Bass-Busses (tanh, Steigung 1 um null). */
let driveCurve = null;
function bassDrive(ctx) {
  if (!ctx.createWaveShaper) return null;
  if (!driveCurve) {
    const k = 5;
    driveCurve = new Float32Array(1025).map((_, i) => Math.tanh(k * (i / 512 - 1)) / k);
  }
  const ws = ctx.createWaveShaper();
  ws.curve = driveCurve;
  ws.oversample = '2x';
  return ws;
}

function disconnectAll(list) {
  for (const n of list) {
    try { n.disconnect(); } catch { /* schon getrennt */ }
  }
}

// ---- Engine ---------------------------------------------------------------------------------
/**
 * Spielt Stücke auf einer Signalkette (siehe audio.js buildChain). Auch für das Offline-Rendern in Tests.
 * timer: { set(fn, ms) → id, clear(id) } – im Browser setInterval, in Tests/offline null (manuell tick()).
 */
export class MusicEngine {
  constructor(chain, { pieces = COMPILED, timer = { set: (fn, ms) => setInterval(fn, ms), clear: (id) => clearInterval(id) }, lookahead = 0.3, interval = 100 } = {}) {
    this.chain = chain;
    this.ctx = chain.ctx;
    this.pieces = pieces;
    this.timer = timer;
    this.interval = interval;
    this.timerId = null;
    this.voices = new Set();
    this.seq = new Sequencer({
      now: () => this.ctx.currentTime,
      lookahead,
      voice: (ev, when, dur, inst) => this.voice(ev, when, dur, inst),
      onStart: (inst, when, fade) => {
        inst.bus = this.ctx.createGain();
        inst.voices = new Set();
        const g = inst.bus.gain;
        const level = inst.piece.gain;
        if (fade > 0.02) {
          g.setValueAtTime(0.0001, when);
          g.linearRampToValueAtTime(level, when + fade);
        } else g.setValueAtTime(level, when);
        inst.bus.connect(this.chain.musicIn);
        inst.bassBus = bassDrive(this.ctx);
        inst.bassBus?.connect(inst.bus);
      },
      onStop: (inst, when, fade) => {
        const g = inst.bus.gain;
        if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(when);
        else {
          g.cancelScheduledValues(when);
          g.setValueAtTime(g.value, when);
        }
        g.linearRampToValueAtTime(0.0001, when + Math.max(0.02, fade));
      },
      onEnd: (inst, when) => {
        const next = inst.piece.next && this.pieces[inst.piece.next];
        if (next && !this.seq.current) this.seq.play(next, { at: when, fade: 0 });
      },
      onDispose: (inst) => {
        for (const v of inst.voices) this.kill(v);
        inst.voices.clear();
        disconnectAll(inst.bassBus ? [inst.bus, inst.bassBus] : [inst.bus]);
      },
    });
  }

  voice(ev, when, dur, inst) {
    const fn = VOICES[ev.voice];
    if (!fn) return;
    const amp = ev.vel * ev.gain;
    const out = ev.voice === 'bass' && inst.bassBus ? inst.bassBus : inst.bus;
    const v = fn(this.ctx, out, when, dur, ev.hit ?? ev.notes, amp);
    if (!v.sources.length) return;
    v.inst = inst;
    v.live = v.sources.length;
    const done = () => {
      if (--v.live > 0) return;
      disconnectAll(v.sources);
      disconnectAll(v.nodes);
      this.voices.delete(v);
      inst.voices.delete(v);
    };
    for (const s of v.sources) s.onended = done;
    this.voices.add(v);
    inst.voices.add(v);
  }

  kill(v) {
    for (const s of v.sources) {
      s.onended = null;
      try { s.stop(); } catch { /* schon gestoppt */ }
    }
    disconnectAll(v.sources);
    disconnectAll(v.nodes);
    this.voices.delete(v);
  }

  /** Stück starten bzw. überblenden. Läuft es schon, passiert nichts (kein Doppelstart). */
  play(id, { fade = 1.5 } = {}) {
    const piece = this.pieces[id];
    if (!piece) return this.stop();
    this.seq.play(piece, { fade, fadeOut: fade });
    this.ensureTimer();
  }

  stop({ fade = 1 } = {}) {
    this.seq.stop({ fade });
    this.ensureTimer();
  }

  tick() {
    this.seq.tick();
    if (!this.seq.busy) this.ensureTimer();
  }

  ensureTimer() {
    if (!this.timer) return;
    if (this.seq.busy && this.timerId == null) this.timerId = this.timer.set(() => this.tick(), this.interval);
    else if (!this.seq.busy && this.timerId != null) {
      this.timer.clear(this.timerId);
      this.timerId = null;
    }
  }

  /** Sofort alles freigeben. */
  dispose() {
    this.seq.clear();
    for (const v of [...this.voices]) this.kill(v);
    this.ensureTimer();
  }

  /** ID des Stücks, das gerade spielt (nicht ausblendet), sonst null. */
  get playing() {
    return this.seq.current?.piece.id ?? null;
  }

  /** Anzahl gerade klingender Noten (jede = wenige Knoten). */
  get voiceCount() {
    return this.voices.size;
  }
}

// ---- Steuerung im TV --------------------------------------------------------------------
/**
 * Hält den gewünschten Zustand und schaltet die Stücke. Funktioniert auch ohne AudioContext
 * (merkt sich das Stück und startet es, sobald der Ton entsperrt ist).
 */
export class MusicDirector {
  constructor({ audioApi = audio, makeEngine = (chain) => new MusicEngine(chain) } = {}) {
    this.audio = audioApi;
    this.makeEngine = makeEngine;
    this.state = { mode: 'lobby', midnight: false, intro: false, mood: null, tension: false, winner: false, paused: false };
    this.key = pieceFor(this.state);
    this.engine = null;
    this.audio.onReady((chain) => {
      this.engine = this.makeEngine(chain);
      this.apply(true);
    });
    this.audio.onLevels?.(() => this.apply(true));
  }

  /** Teile des Zustands ändern; schaltet nur bei echtem Wechsel des Stücks. */
  update(patch) {
    Object.assign(this.state, patch);
    const key = pieceFor(this.state);
    const changed = key !== this.key;
    this.key = key;
    this.apply(false, changed);
  }

  get paused() {
    const s = this.state;
    return !!s.paused && s.mode === 'game' && !s.midnight;
  }

  apply(restart, changed = false) {
    if (!this.engine) {
      void this.audio.chain; // startet den Ton, wenn er ohne Geste darf (Android-App) → onReady
      if (!this.engine) return;
    }
    this.audio.setPaused(this.paused);
    if (!this.audio.musicAudible) {
      if (this.engine.playing) this.engine.stop({ fade: 0.5 });
      return;
    }
    if (changed) return this.engine.play(this.key);
    if (restart && !this.engine.playing) {
      // Nach dem Einschalten kein Tusch/keine Fanfare nachholen, sondern gleich das Anschlussstück
      const p = COMPILED[this.key];
      const id = p && !p.loop ? p.next : this.key;
      if (id) this.engine.play(id, { fade: 2 });
    }
  }

  /** Für Debug-Anzeige und E2E-Tests. */
  get info() {
    return {
      want: this.key,
      playing: this.engine?.playing ?? null,
      voices: this.engine?.voiceCount ?? 0,
      ctx: this.engine?.ctx.state ?? 'none',
      paused: this.paused,
      levels: this.audio.levels,
    };
  }
}
