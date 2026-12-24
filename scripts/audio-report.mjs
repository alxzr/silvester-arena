// Wiederholbare Klangmessung der TV-Musik und -Effekte (ohne Ohren).
//
//   node scripts/audio-report.mjs                 Tabelle auf der Konsole
//   node scripts/audio-report.mjs --wav           zusätzlich WAV-Dateien (~100 MB) unter <Temp>/silvester-arena/ –
//                                                 der Ordner wird ausgegeben, bleibt 6 h und wird dann weggeräumt
//   node scripts/audio-report.mjs --wav ordner    WAV-Dateien in einen eigenen Ordner (bleibt)
//   node scripts/audio-report.mjs --json out.json Messwerte als JSON
//   node scripts/audio-report.mjs --only lobby,plop
//
// Rendert jedes Musikstück (Schleifen mindestens zweimal durchlaufen) und jeden Effekt aus sound.js
// per OfflineAudioContext in Chromium (Playwright) – mit genau der Signalkette des TV (audio.js) – und
// misst je Klang: Spitzenpegel, RMS, Lautheit (K-gewichtet nach ITU-R BS.1770: integriert mit Gating
// und Momentan-Maximum über 400 ms), Energieanteile in Bändern, Crest-Faktor, DC-Offset, Clipping,
// längste Stille und Knoten, die nach dem Ausklingen noch verbunden sind. Dazu das Ducking der Musik
// bei einer schnellen Effektfolge (Korkenknall: ein Treffer alle 200 ms).
//
// Die E2E-Tests (e2e/music.e2e.mjs) verwenden measureAudio() und schreiben die Zielgrößen als Grenzen fest.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const SR = 48000;
export const BANDS = [['<120', 0, 120], ['120-250', 120, 250], ['250-1k', 250, 1000], ['1k-4k', 1000, 4000], ['>4k', 4000, Infinity]];

/** Effekte mit Argument-Varianten (alles andere wird ohne Argument gespielt). */
export const FX_VARIANTS = {
  hit: [[0.2], [1]],
  wall: [[0.2], [1]],
  bump: [[0.2], [1]],
  klack: [[0.2], [1]],
  rim: [[0.2], [1]],
  boing: [[0.5], [1]],
  plop: [[0.2], [1]],
  combo: [[3], [11]],
  note: [[0], [3]],
  react: [['laugh'], ['clap'], ['shock'], ['fire'], ['poo'], ['cheers']],
};
const NOT_FX = new Set(['muted', 'setMuted', 'unlock', 'mood', 'tension', 'roll', 'warm']); // roll: Dauergeräusch, warm: legt nur Puffer an – beides kein Effekt

// ---- Analyse (in Node, auf den gerenderten Samples) -------------------------------------------
/**
 * Misst einen Stereo-Abschnitt. ch = [Float32Array L, Float32Array R], Bereich [from, to) in Samples.
 * @returns Kennzahlen (Pegel in dBFS bzw. LUFS, Bänder als Anteile 0..1)
 */
export function analyze(ch, sr, from = 0, to = ch[0].length) {
  const db = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
  const n = to - from;
  let peak = 0;
  let sum = 0;
  let dc = 0;
  let clips = 0;
  for (const c of ch) {
    for (let i = from; i < to; i++) {
      const v = c[i];
      const a = Math.abs(v);
      if (a > peak) peak = a;
      if (a >= 0.999) clips++;
      sum += v * v;
      dc += v;
    }
  }
  const rms = Math.sqrt(sum / (n * ch.length));
  dc /= n * ch.length;

  // K-Filter (BS.1770): Hochregal + Hochpass, Koeffizienten für beliebige Abtastrate
  function biquad(x, [b0, b1, b2, a1, a2]) {
    const y = new Float64Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
    }
    return y;
  }
  let K = Math.tan((Math.PI * 1681.974450955533) / sr);
  const Vh = 10 ** (3.999843853973347 / 20);
  const Vb = Vh ** 0.4996667741545416;
  let Q = 0.7071752369554196;
  let a0 = 1 + K / Q + K * K;
  const shelf = [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  K = Math.tan((Math.PI * 38.13547087602444) / sr);
  Q = 0.5003270373238773;
  a0 = 1 + K / Q + K * K;
  const hp = [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  const kw = ch.map((c) => biquad(biquad(c.subarray(from, to), shelf), hp));
  // 400-ms-Blöcke mit 75 % Überlappung
  const block = Math.round(0.4 * sr);
  const hop = Math.round(0.1 * sr);
  const blocks = [];
  for (let s = 0; s + block <= n; s += hop) {
    let z = 0;
    for (const k of kw) for (let i = s; i < s + block; i++) z += k[i] * k[i];
    blocks.push(z / block);
  }
  if (!blocks.length) {
    let z = 0;
    for (const k of kw) for (let i = 0; i < n; i++) z += k[i] * k[i];
    blocks.push(z / Math.max(1, n));
  }
  const lufs = (z) => (z > 0 ? -0.691 + 10 * Math.log10(z) : -Infinity);
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const absGated = blocks.filter((z) => lufs(z) > -70);
  let integrated = -Infinity;
  if (absGated.length) {
    const rel = lufs(mean(absGated)) - 10;
    const g = absGated.filter((z) => lufs(z) > rel);
    integrated = lufs(mean(g.length ? g : absGated));
  }
  const momentaryMax = lufs(Math.max(...blocks));
  // Kurze Klänge (Effekte): das Ohr integriert Lautheit über rund 100 ms → Maximum über 100-ms-Fenster
  const short = Math.round(0.1 * sr);
  let shortMax = 0;
  for (let s = 0; s + short <= n; s += Math.round(short / 4)) {
    let z = 0;
    for (const k of kw) for (let i = s; i < s + short; i++) z += k[i] * k[i];
    shortMax = Math.max(shortMax, z / short);
  }

  // Bänder: FFT (Hann, 4096, halbe Überlappung) über die Mitte aus L und R
  const N = 4096;
  const band = BANDS.map(() => 0);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const win = new Float64Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const frames = Math.max(1, Math.floor((n - N) / (N / 2)) + 1);
  for (let f = 0; f < frames; f++) {
    const s = from + f * (N / 2);
    for (let i = 0; i < N; i++) {
      const j = s + i;
      re[i] = j < to ? ((ch[0][j] + (ch[1] ?? ch[0])[j]) / 2) * win[i] : 0;
      im[i] = 0;
    }
    for (let i = 1, j = 0; i < N; i++) {
      let bit = N >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let size = 2; size <= N; size <<= 1) {
      const ang = (-2 * Math.PI) / size;
      const half = size / 2;
      for (let i = 0; i < N; i += size) {
        for (let k = 0; k < half; k++) {
          const wr = Math.cos(ang * k);
          const wi = Math.sin(ang * k);
          const xr = re[i + k + half] * wr - im[i + k + half] * wi;
          const xi = re[i + k + half] * wi + im[i + k + half] * wr;
          re[i + k + half] = re[i + k] - xr;
          im[i + k + half] = im[i + k] - xi;
          re[i + k] += xr;
          im[i + k] += xi;
        }
      }
    }
    for (let k = 1; k < N / 2; k++) {
      const fr = (k * sr) / N;
      const p = re[k] * re[k] + im[k] * im[k];
      const b = BANDS.findIndex(([, lo, hi]) => fr >= lo && fr < hi);
      band[b] += p;
    }
  }
  const total = band.reduce((s, v) => s + v, 0) || 1;
  const bands = Object.fromEntries(BANDS.map(([name], i) => [name, band[i] / total]));

  // Längste Stille: 50-ms-Abschnitte unter -60 dBFS RMS
  const w = Math.round(0.05 * sr);
  let run = 0;
  let longest = 0;
  for (let s = from; s + w <= to; s += w) {
    let z = 0;
    for (const c of ch) for (let i = s; i < s + w; i++) z += c[i] * c[i];
    if (db(Math.sqrt(z / (w * ch.length))) < -60) longest = Math.max(longest, ++run);
    else run = 0;
  }
  return {
    peakDb: db(peak),
    rmsDb: db(rms),
    crestDb: db(peak) - db(rms),
    lufs: integrated,
    momentaryMax,
    loud100: lufs(shortMax),
    dc,
    clips,
    bands,
    longestSilence: (longest * w) / sr,
    seconds: n / sr,
  };
}

// ---- Rendern im Browser ---------------------------------------------------------------------------
/** Wird einmal pro Seite installiert: zählt erzeugte Knoten und ihre offenen Verbindungen. */
function installTracker() {
  if (window.__track) return;
  const outs = new WeakMap();
  const T = (window.__track = { on: false, nodes: new Set(), outs });
  const C = AudioNode.prototype.connect;
  const D = AudioNode.prototype.disconnect;
  AudioNode.prototype.connect = function (dest, ...r) {
    let s = outs.get(this);
    if (!s) outs.set(this, (s = new Set()));
    s.add(dest);
    return C.call(this, dest, ...r);
  };
  AudioNode.prototype.disconnect = function (dest, ...r) {
    const s = outs.get(this);
    if (s) {
      if (dest === undefined || typeof dest === 'number') s.clear();
      else s.delete(dest);
    }
    return D.call(this, dest, ...r);
  };
  const proto = BaseAudioContext.prototype;
  for (const name of Object.getOwnPropertyNames(proto)) {
    if (!/^create(?!Buffer$|PeriodicWave$)/.test(name)) continue;
    const orig = proto[name];
    proto[name] = function (...a) {
      const node = orig.apply(this, a);
      if (T.on) T.nodes.add(node);
      return node;
    };
  }
  T.start = () => { T.nodes = new Set(); T.on = true; };
  T.stop = () => { T.on = false; };
  T.dangling = (except = new Set()) => [...T.nodes].filter((n) => !except.has(n) && (outs.get(n)?.size ?? 0) > 0).map((n) => n.constructor.name);
}

/** Im Browser: Stück offline rendern. Gibt Kanäle als Base64 zurück (Analyse in Node). */
async function renderPiece({ id, sr, level }) {
  const { COMPILED, MusicEngine } = await import('/tv/music.js');
  const { buildChain, MUSIC_LEVELS } = await import('/tv/audio.js');
  const piece = COMPILED[id];
  const loopLen = (piece.length - piece.loopStart) * piece.stepDur;
  const len = piece.length * piece.stepDur;
  // Schleifen: Anfang + zwei volle Durchläufe des Schleifenteils (bei loopStart 0 also zweimal das Stück)
  const playDur = piece.loop ? len + loopLen : len;
  const loopPoints = piece.loop ? [len, len + loopLen] : [];
  const dur = playDur + 3;
  const off = new OfflineAudioContext(2, Math.ceil(sr * dur), sr);
  const chain = buildChain(off, { music: MUSIC_LEVELS[level] });
  window.__track.start();
  const engine = new MusicEngine(chain, { timer: null, pieces: { ...COMPILED, [piece.next]: undefined } });
  engine.play(id, { fade: 0 });
  engine.seq.tick(playDur - 1e-6);
  window.__track.stop();
  const buses = new Set(engine.seq.instances.flatMap((i) => [i.bus, i.bassBus]));
  const buf = await off.startRendering();
  await new Promise((r) => setTimeout(r, 100)); // onended-Ereignisse abarbeiten
  const hangingVoices = engine.voiceCount;
  const dangling = window.__track.dangling(buses);
  engine.dispose();
  const enc = (a) => {
    const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  return { id, playDur, loopPoints, bars: piece.length / 16, barSeconds: 16 * piece.stepDur, hangingVoices, dangling, ch: [enc(buf.getChannelData(0)), enc(buf.getChannelData(1))] };
}

/** Im Browser: einen Effekt offline rendern (Effektpegel „normal“, ohne Musik). */
async function renderFx({ name, args, sr }) {
  const { renderFx: play } = await import('/tv/sound.js');
  const { buildChain } = await import('/tv/audio.js');
  const off = new OfflineAudioContext(2, Math.ceil(sr * 2.5), sr);
  const chain = buildChain(off, { music: 0 });
  window.__track.start();
  play(chain, name, ...args);
  window.__track.stop();
  const buf = await off.startRendering();
  await new Promise((r) => setTimeout(r, 100));
  const dangling = window.__track.dangling();
  const enc = (a) => {
    const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  return { name, args, dangling, ch: [enc(buf.getChannelData(0)), enc(buf.getChannelData(1))] };
}

/**
 * Im Browser: Ducking-Verlauf. Statt Musik läuft ein Gleichsignal 1 in den Musikeingang; gemessen wird
 * hinter der Pausenstufe, also genau der Faktor, um den die Musik abgesenkt wird.
 * Ab 0,5 s alle `every` Sekunden `name` (count-mal).
 */
async function renderDuck({ name, args, every, count, sr }) {
  const { renderFx: play } = await import('/tv/sound.js');
  const { buildChain } = await import('/tv/audio.js');
  const dur = 0.5 + every * count + 2;
  const off = new OfflineAudioContext(1, Math.ceil(sr * dur), sr);
  const chain = buildChain(off, { music: 1 });
  chain.pause.disconnect();
  chain.pause.connect(off.destination);
  chain.master.disconnect(); // Effekte selbst nicht mitmessen
  const dc = off.createConstantSource();
  dc.connect(chain.musicIn);
  dc.start(0);
  for (let i = 0; i < count; i++) {
    const t = 0.5 + i * every;
    off.suspend(t).then(() => { play(chain, name, ...args); off.resume(); });
  }
  const buf = await off.startRendering();
  const d = buf.getChannelData(0);
  // Hüllkurve in 10-ms-Schritten
  const step = Math.round(sr * 0.01);
  const env = [];
  for (let i = 0; i < d.length; i += step) env.push(d[i]);
  return { env, step: 0.01 };
}

// ---- Steuerung in Node ------------------------------------------------------------------------------
const decode = (b64) => {
  const buf = Buffer.from(b64, 'base64');
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
};

function writeWav(file, ch, sr) {
  const n = ch[0].length;
  const pcm = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, ch[0][i])) * 32767), 4 * i);
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, ch[1][i])) * 32767), 4 * i + 2);
  }
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVE', 8);
  head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22);
  head.writeUInt32LE(sr, 24); head.writeUInt32LE(sr * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(file, Buffer.concat([head, pcm]));
}

/** Klick am Schleifenpunkt? Größter Sprung zwischen Nachbarsamples rund um den Punkt im Verhältnis zur Umgebung. */
function loopJump(ch, sr, at) {
  const i0 = Math.round(at * sr);
  const jump = (from, to) => {
    let m = 0;
    for (const c of ch) for (let i = Math.max(1, from); i < Math.min(c.length, to); i++) m = Math.max(m, Math.abs(c[i] - c[i - 1]));
    return m;
  };
  const near = jump(i0 - 64, i0 + 64);
  const around = jump(i0 - Math.round(0.5 * sr), i0 - 128);
  return around > 0 ? near / around : near > 0 ? Infinity : 0;
}

/**
 * Alles messen. page: Playwright-Seite auf /tv/ (Module der TV-Seite müssen ladbar sein).
 * opts.wav: Verzeichnis für WAV-Dateien (oder false); opts.only: Liste von IDs/Namen
 */
export async function measureAudio(page, { wav = false, only = null, sr = SR } = {}) {
  await page.evaluate(installTracker);
  const want = (k) => !only || only.includes(k);
  const ids = await page.evaluate(async () => Object.keys((await import('/tv/music.js')).COMPILED));
  const fxNames = await page.evaluate(async (skip) => {
    const { sound } = await import('/tv/sound.js');
    return Object.keys(sound).filter((k) => !skip.includes(k) && typeof sound[k] === 'function');
  }, [...NOT_FX]);
  const music = [];
  for (const id of ids.filter(want)) {
    const r = await page.evaluate(renderPiece, { id, sr, level: 'normal' });
    const ch = r.ch.map(decode);
    const m = analyze(ch, sr, 0, Math.round(r.playDur * sr));
    m.id = id;
    m.bars = r.bars;
    m.barSeconds = r.barSeconds;
    m.hangingVoices = r.hangingVoices;
    m.dangling = r.dangling.length;
    m.loopClick = r.loopPoints.length ? Math.max(...r.loopPoints.map((t) => loopJump(ch, sr, t))) : 0;
    music.push(m);
    if (wav) writeWav(path.join(wav, `music-${id}.wav`), ch, sr);
  }
  const fx = [];
  for (const name of fxNames) {
    for (const args of FX_VARIANTS[name] ?? [[]]) {
      const label = args.length ? `${name}(${args.join(',')})` : name;
      if (!want(name) && !want(label)) continue;
      const r = await page.evaluate(renderFx, { name, args, sr });
      const ch = r.ch.map(decode);
      const m = analyze(ch, sr);
      m.id = label;
      m.name = name;
      m.dangling = r.dangling.length;
      fx.push(m);
      if (wav) writeWav(path.join(wav, `fx-${label.replace(/[(),]/g, '_')}.wav`), ch, sr);
    }
  }
  // Musikstufe „leise“ gegen „normal“ (an der Lobby)
  let quietGap = null;
  if (want('lobby')) {
    const q = await page.evaluate(renderPiece, { id: 'lobby', sr, level: 'quiet' });
    const lq = analyze(q.ch.map(decode), sr, 0, Math.round(q.playDur * sr)).lufs;
    quietGap = music.find((m) => m.id === 'lobby').lufs - lq;
  }
  // Ducking: Korkenknall-Salve (Plopp alle 200 ms) und vereinzelter Treffer
  const duck = {};
  for (const [key, opt] of Object.entries({ burst: { name: 'plop', args: [0.6], every: 0.2, count: 15 }, single: { name: 'pop', args: [], every: 1, count: 1 } })) {
    if (only && !want(opt.name)) continue;
    const r = await page.evaluate(renderDuck, { ...opt, sr });
    const t0 = Math.round(0.5 / r.step);
    const ref = r.env[t0 - 5]; // Ruhepegel kurz vor dem ersten Effekt (EQ verändert auch das Gleichsignal)
    const db = r.env.map((v) => 20 * Math.log10(Math.max(1e-6, v / ref)));
    const tEnd = Math.round((0.5 + opt.every * (opt.count - 1)) / r.step);
    const during = db.slice(t0 + Math.round(0.4 / r.step), tEnd + 1); // eingeschwungen
    const after = db.slice(tEnd);
    const low = after.indexOf(Math.min(...after.slice(0, Math.round(0.3 / r.step))));
    const back = after.findIndex((v, i) => i > low && v > -1);
    duck[key] = {
      depthDb: Math.min(...db.slice(t0, tEnd + Math.round(0.3 / r.step))),
      rippleDb: during.length ? Math.max(...during) - Math.min(...during) : 0,
      recoverS: back < 0 ? Infinity : back * r.step,
    };
  }
  return { music, fx, quietGap, duck };
}

// ---- Bericht ----------------------------------------------------------------------------------
const f1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : String(v));
const pct = (v) => `${(v * 100).toFixed(0)}%`.padStart(4);

export function formatReport({ music, fx, quietGap, duck }) {
  const lines = [];
  const head = `${'Klang'.padEnd(13)} Spitze  RMS    LUFS  Mom.max 100ms  Crest  DC       Clip ${BANDS.map(([n]) => n.padStart(7)).join('')}  Stille  Rest`;
  const row = (m, extra = '') =>
    `${m.id.padEnd(13)} ${f1(m.peakDb).padStart(6)} ${f1(m.rmsDb).padStart(6)} ${f1(m.lufs).padStart(6)} ${f1(m.momentaryMax).padStart(6)} ${f1(m.loud100).padStart(6)} ${f1(m.crestDb).padStart(5)}  ${m.dc.toExponential(1).padStart(8)} ${String(m.clips).padStart(4)} ${BANDS.map(([n]) => pct(m.bands[n]).padStart(7)).join('')}  ${m.longestSilence.toFixed(2).padStart(5)}s ${String(m.dangling + (m.hangingVoices ?? 0)).padStart(4)}${extra}`;
  if (music.length) {
    lines.push('Musik (Stufe „normal“, Schleifen zweimal durchlaufen)', head);
    for (const m of music) lines.push(row(m, `  Schleifenpunkt-Sprung ×${m.loopClick.toFixed(1)} · 250–4k ${pct(m.bands['250-1k'] + m.bands['1k-4k'])}`));
    const l = music.map((m) => m.lufs);
    lines.push(`Lautheit Musik: ${f1(Math.min(...l))} … ${f1(Math.max(...l))} LUFS (Spanne ${f1(Math.max(...l) - Math.min(...l))} dB)`);
  }
  if (quietGap != null) lines.push(`Musikstufe „leise“ liegt ${f1(quietGap)} dB unter „normal“`);
  if (fx.length) {
    lines.push('', 'Effekte (Stufe „normal“, ohne Musik)', head);
    for (const m of [...fx].sort((a, b) => b.loud100 - a.loud100)) lines.push(row(m));
  }
  for (const [k, d] of Object.entries(duck)) lines.push(`Ducking ${k}: Tiefe ${f1(d.depthDb)} dB · Pumpen ${f1(d.rippleDb)} dB · zurück auf -1 dB nach ${f1(d.recoverS)} s`);
  return lines.join('\n');
}

async function main() {
  const argv = process.argv.slice(2);
  const opt = (name) => {
    const i = argv.indexOf(name);
    return i < 0 ? null : argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true;
  };
  const { startServer, launch } = await import('../e2e/harness.mjs');
  const { tmpDir, keepTmp } = await import('../e2e/tmp.mjs');
  const server = await startServer();
  const browser = await launch();
  try {
    const page = await (await browser.newContext()).newPage();
    page.on('pageerror', (e) => console.error('Seitenfehler:', e.message));
    await page.goto(`${server.base}/tv/?season=off`);
    let wav = opt('--wav');
    const ownWav = wav === true; // eigener Temp-Ordner: bei Abbruch weg, nach Erfolg behalten
    if (ownWav) wav = tmpDir('audio');
    if (wav) fs.mkdirSync(wav, { recursive: true });
    const only = typeof opt('--only') === 'string' ? opt('--only').split(',') : null;
    const res = await measureAudio(page, { wav, only });
    console.log(formatReport(res));
    const json = opt('--json');
    if (typeof json === 'string') fs.writeFileSync(json, JSON.stringify(res, null, 2));
    if (ownWav) keepTmp(wav);
    if (wav) console.log(`\nWAV-Dateien: ${wav}${ownWav ? ' (wird nach 6 h beim nächsten Lauf gelöscht)' : ''}`);
  } finally {
    await browser.close();
    server.stop();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
