// Gemeinsamer WebAudio-Unterbau für Musik und Effekte des TV.
//
//   Musik ─► [Pegel] ─► [EQ: Tiefen −, Höhen +] ─► [Ducking] ─► [Pause] ─┬──► Master ─► Hochpass 35 Hz ─► Limiter ─► Ausgang
//   Effekte ─► [Pegel] ───────────────────────────────────────────────────┤      ▲
//                         beide ─► Hall-Send ─► kurzer Feedback-Delay-Hall ──────┘
//
// Abmischung per Messung (scripts/audio-report.mjs): Fernseher geben unter ~120 Hz kaum etwas wieder,
// darum trägt die Musik ihre Energie überwiegend zwischen 250 Hz und 4 kHz; der Hochpass nimmt
// unhörbaren Tiefbass und Gleichanteil heraus, die sonst nur den Limiter arbeiten lassen.
//
// Der AudioContext entsteht erst, wenn er ohne Konsolenwarnung starten darf: in der Android-App
// sofort (mediaPlaybackRequiresUserGesture = false), im Browser beim ersten Tastendruck/Klick.
import { hasOwn } from '../shared/util.js';

// „leise“ liegt ~11 dB unter „normal“ (Hintergrund fürs Gespräch), Effekte liegen immer darüber
export const MUSIC_LEVELS = { off: 0, quiet: 0.175, normal: 0.62 };
export const FX_LEVELS = { off: 0, normal: 1 };
export const AUDIO_KEY = 'arena.audio';
const MUTED_KEY = 'silvester-arena.muted';
export const DEFAULT_LEVELS = { music: 'quiet', fx: 'normal' };

/** Gespeicherte Lautstärke-Stufen lesen (ungültige Werte → Standard). */
export function parseLevels(json) {
  let saved = null;
  try { saved = JSON.parse(json); } catch { /* Standard */ }
  return {
    music: hasOwn(MUSIC_LEVELS, saved?.music) ? saved.music : DEFAULT_LEVELS.music,
    fx: hasOwn(FX_LEVELS, saved?.fx) ? saved.fx : DEFAULT_LEVELS.fx,
  };
}

/** Kurzer, dichter Hall aus drei Feedback-Delays mit Tiefpass im Rückweg (wenige feste Knoten). */
function buildReverb(ctx, out) {
  const input = ctx.createGain();
  const wet = ctx.createGain();
  wet.gain.value = 0.5;
  const diffuse = ctx.createBiquadFilter();
  diffuse.type = 'allpass';
  diffuse.frequency.value = 900;
  input.connect(diffuse);
  const pans = [-0.6, 0.6, 0];
  [0.0297, 0.0371, 0.0437].forEach((t, i) => {
    const d = ctx.createDelay(0.1);
    d.delayTime.value = t;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3200;
    const fb = ctx.createGain();
    fb.gain.value = 0.68;
    diffuse.connect(d);
    d.connect(lp).connect(fb).connect(d);
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pans[i];
      lp.connect(p).connect(wet);
    } else lp.connect(wet);
  });
  wet.connect(out);
  return input;
}

/** Komplette Signalkette auf einem (Offline-)AudioContext aufbauen. */
export function buildChain(ctx, { music = MUSIC_LEVELS.quiet, fx = 1, muted = false } = {}) {
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -8;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.2;
  const master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.9;
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 35;
  highpass.Q.value = 0.7;
  master.connect(highpass).connect(limiter).connect(ctx.destination);

  const musicIn = ctx.createGain();
  musicIn.gain.value = music;
  // Leichte Klangwaage für die Musik: Tiefen etwas zurück, Präsenz etwas vor
  const lowShelf = ctx.createBiquadFilter();
  lowShelf.type = 'lowshelf';
  lowShelf.frequency.value = 140;
  lowShelf.gain.value = -4;
  const highShelf = ctx.createBiquadFilter();
  highShelf.type = 'highshelf';
  highShelf.frequency.value = 2500;
  highShelf.gain.value = 4;
  const duck = ctx.createGain();
  const pause = ctx.createGain();
  musicIn.connect(lowShelf).connect(highShelf).connect(duck).connect(pause).connect(master);

  const fxIn = ctx.createGain();
  fxIn.gain.value = fx;
  fxIn.connect(master);

  const reverb = buildReverb(ctx, master);
  const musicSend = ctx.createGain();
  musicSend.gain.value = 0.22;
  pause.connect(musicSend).connect(reverb);
  const fxSend = ctx.createGain();
  fxSend.gain.value = 0.2;
  fxIn.connect(fxSend).connect(reverb);

  return { ctx, master, limiter, musicIn, duck, pause, fxIn, reverb };
}

/** Sanft auf einen Wert gleiten (ohne Knackser, auch wenn schon eine Automation läuft). */
export function glide(param, value, when, timeConstant) {
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(when);
  else {
    param.cancelScheduledValues(when);
    param.setValueAtTime(param.value, when);
  }
  param.setTargetAtTime(value, when, timeConstant);
}

export const DUCK = { hold: 0.22, attack: 0.012, release: 0.2 };

/**
 * Musik einer Kette kurz absenken, damit ein Effekt durchkommt. Kommt der nächste Effekt, solange
 * noch abgesenkt ist, bleibt die Musik einfach unten (die tiefere Absenkung gilt) und die Erholung
 * beginnt erst nach dem letzten Effekt – schnelle Folgen (Korken alle 200 ms) pumpen dadurch nicht.
 */
export function duckChain(chain, depth = 0.6, hold = DUCK.hold) {
  const t = chain.ctx.currentTime;
  const g = chain.duck.gain;
  const s = (chain.duckState ?? (chain.duckState = { until: -1, depth: 1 }));
  const target = t < s.until ? Math.min(s.depth, depth) : depth;
  glide(g, target, t, DUCK.attack);
  g.setTargetAtTime(1, t + hold, DUCK.release);
  s.until = t + hold;
  s.depth = target;
}

// ---- Laufzeit im TV ---------------------------------------------------------------
const storage = globalThis.localStorage;
let levels = parseLevels(safe(() => storage?.getItem(AUDIO_KEY)));
// Stummschaltung gilt nur bis zum Neustart (früher gespeichert – dann war der TV am nächsten Abend still)
let muted = false;
safe(() => storage?.removeItem(MUTED_KEY));
let chain = null;
let background = false;
const readyHandlers = [];
const levelHandlers = [];

function safe(fn) {
  try { return fn(); } catch { return null; }
}

/** Darf der AudioContext jetzt ohne Nutzergeste starten (keine Konsolenwarnung)? */
function mayAutostart() {
  const nav = globalThis.navigator;
  if (!nav) return false;
  if (/; wv\)/.test(nav.userAgent)) return true; // Android-WebView der App
  if (nav.userActivation?.hasBeenActive) return true;
  return safe(() => nav.getAutoplayPolicy?.('audiocontext') === 'allowed') ?? false;
}

function create() {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  const ctx = safe(() => new AC({ latencyHint: 'playback' })) ?? safe(() => new AC());
  if (!ctx) return null;
  chain = buildChain(ctx, { music: MUSIC_LEVELS[levels.music], fx: FX_LEVELS[levels.fx], muted });
  for (const fn of readyHandlers) fn(chain);
  return chain;
}

function applyLevels() {
  if (!chain) return;
  const t = chain.ctx.currentTime;
  glide(chain.musicIn.gain, MUSIC_LEVELS[levels.music], t, 0.15);
  glide(chain.fxIn.gain, FX_LEVELS[levels.fx], t, 0.05);
  glide(chain.master.gain, muted ? 0 : 0.9, t, 0.05);
}

function resume() {
  if (chain && !background && chain.ctx.state === 'suspended') chain.ctx.resume().catch(() => {});
}

export const audio = {
  /** Signalkette, falls der Ton schon starten durfte – sonst null. */
  get chain() {
    if (!chain && mayAutostart()) create();
    if (chain) resume();
    return chain;
  },
  /** Beim ersten Tastendruck/Klick aufrufen. */
  unlock() {
    if (!chain) create();
    resume();
  },
  /** cb(chain), sobald der AudioContext existiert (sofort, wenn schon da). */
  onReady(cb) {
    readyHandlers.push(cb);
    if (chain) cb(chain);
  },
  get levels() { return { ...levels }; },
  setLevel(kind, value) {
    const table = kind === 'music' ? MUSIC_LEVELS : kind === 'fx' ? FX_LEVELS : null;
    if (!table || !hasOwn(table, value)) return false;
    levels = { ...levels, [kind]: value };
    safe(() => storage?.setItem(AUDIO_KEY, JSON.stringify(levels)));
    applyLevels();
    for (const fn of levelHandlers) fn(levels);
    return true;
  },
  onLevels(cb) { levelHandlers.push(cb); },
  get muted() { return muted; },
  setMuted(v) {
    muted = !!v;
    applyLevels();
    for (const fn of levelHandlers) fn(levels);
  },
  get musicAudible() { return !muted && levels.music !== 'off'; },
  get fxAudible() { return !muted && levels.fx !== 'off'; },
  /** Musik kurz absenken, damit ein Effekt durchkommt (Sidechain-artig). */
  duck(depth, hold) {
    if (!chain || !this.musicAudible) return;
    duckChain(chain, depth, hold);
  },
  /** Ton läuft wirklich (nicht im Hintergrund, AudioContext nicht angehalten) – sonst steht currentTime. */
  get running() { return !!chain && !background && chain.ctx.state === 'running'; },
  /** Spiel pausiert → Musik leise im Hintergrund. */
  setPaused(on) {
    if (!chain) return;
    glide(chain.pause.gain, on ? 0.25 : 1, chain.ctx.currentTime, on ? 0.25 : 0.4);
  },
  /** App im Hintergrund / Tab verborgen → AudioContext anhalten. */
  setBackground(on) {
    background = !!on;
    if (!chain) return;
    if (background) chain.ctx.suspend().catch(() => {});
    else resume();
  },
};

if (globalThis.document) {
  document.addEventListener('visibilitychange', () => audio.setBackground(document.visibilityState === 'hidden'));
  // Android-App ruft das aus onPause/onResume auf (WebView meldet visibilitychange nicht überall zuverlässig)
  globalThis.__arenaBackground = (on) => audio.setBackground(on);
}
