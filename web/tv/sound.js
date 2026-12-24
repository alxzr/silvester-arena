// Kleine synthetische Soundeffekte (WebAudio) – keine Audiodateien nötig.
//
// Klang: weiche Hüllkurven statt harter Einsätze, zwei leicht verstimmte Oszillatoren, Tiefpass gegen
// das Piepsige und ein kurzer Hall (audio.js). Jeder Effekt duckt die Musik kurz, damit er durchkommt.
// Lautstärke und Ducking je Effekt stehen in FX_MIX (nach Wichtigkeit gestaffelt, per Messung abgestimmt).
// Die öffentliche API (sound.join(), sound.tick(), … sound.muted/setMuted/unlock) bleibt unverändert.
//
// Spiele können über ctx.sound zusätzlich (optional) die Musik beeinflussen:
//   ctx.sound.mood?.('think' | 'action' | 'groove' | 'calm' | 'none')  Grundstimmung
//   ctx.sound.tension?.(true|false)                                     Spannung (z. B. letzte 10 Sekunden)
import { audio, duckChain, glide } from './audio.js';

let musicHook = () => {};
/** main.js: fn(kind: 'mood'|'tension', value) */
export function setMusicHook(fn) {
  musicHook = fn;
}

// Messung/Offline-Rendern: Effekte auf eine fremde Signalkette lenken (siehe renderFx)
let target = null;

function fxOut() {
  if (target) return target;
  if (!audio.fxAudible) return null;
  const chain = audio.chain;
  // App im Hintergrund / Ton noch gesperrt: currentTime steht – geplante Effekte kämen sonst alle auf einmal
  return chain && audio.running ? chain : null;
}

function playTone(chain, { freq = 440, to = null, dur = 0.15, type = 'sine', vol = 0.2, delay = 0, detune = 5 }) {
  const a = chain.ctx;
  const t = a.currentTime + delay;
  const end = t + dur;
  const g = a.createGain();
  // Weicher Einsatz (keine Knackser) und exponentielles Ausklingen
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + Math.min(0.008, dur / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  // Rechteck/Sägezahn: Obertöne zähmen; Sinus/Dreieck: nur ganz oben abrunden
  const lp = a.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = type === 'square' || type === 'sawtooth' ? Math.min(4200, freq * 3) : Math.min(9000, freq * 6);
  lp.Q.value = 0.5;
  const oscs = (detune ? [-detune, detune] : [0]).map((det) => {
    const o = a.createOscillator();
    o.type = type;
    o.detune.value = det;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, end);
    o.connect(lp);
    o.start(t);
    o.stop(end + 0.03);
    return o;
  });
  lp.connect(g).connect(chain.fxIn);
  oscs[0].onended = () => {
    for (const n of [...oscs, lp, g]) n.disconnect();
  };
}

function tone(o) {
  const chain = fxOut();
  if (chain) playTone(chain, { ...o, vol: (o.vol ?? 0.2) * detuneFactor(o) * level });
}
// Zwei Oszillatoren addieren sich – Lautstärke so halten wie früher
const detuneFactor = (o) => (o.detune === 0 ? 1 : 0.6);

const noiseCache = new WeakMap();

function noiseBuffer(a, dur) {
  let bufs = noiseCache.get(a);
  if (!bufs) noiseCache.set(a, (bufs = new Map()));
  let buf = bufs.get(dur);
  if (!buf) {
    buf = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
    const d = buf.getChannelData(0);
    const attack = Math.floor(a.sampleRate * 0.002);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2 * Math.min(1, i / attack);
    bufs.set(dur, buf);
  }
  return buf;
}

/** Rauschen (Knall, Platschen) – ein Puffer je Länge wird einmal erzeugt und wiederverwendet. */
function noise({ dur = 0.4, vol = 0.3, delay = 0, lowpass = 1200, band = 0, q = 1 }) {
  const chain = fxOut();
  if (!chain) return;
  const a = chain.ctx;
  const t = a.currentTime + delay;
  const buf = noiseBuffer(a, dur);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = band ? 'bandpass' : 'lowpass';
  f.frequency.value = band || lowpass;
  if (band) f.Q.value = q;
  const g = a.createGain();
  g.gain.value = vol * level;
  src.connect(f).connect(g).connect(chain.fxIn);
  src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); };
  src.start(t);
}

/**
 * Abmischung der Effekte nach Wichtigkeit, gemessen mit scripts/audio-report.mjs als lauteste 100 ms
 * (K-gewichtet, Effektstufe „normal“, ohne Musik). Musik „normal“ liegt bei −21 LUFS (Spitzen ≈ −16).
 *   A  Höhepunkte und Treffer  ≈ −12   klar über der Musik
 *   B  Rückmeldungen           ≈ −16   gut hörbar, nicht aufdringlich
 *   C  Ticks und Kleinkram     ≈ −21   dezent, aber über leiser Musik
 * Je Effekt: Stufe, Pegelkorrektur in dB gegenüber den Rohwerten unten und Ducking-Tiefe der Musik (Faktor).
 */
export const FX_MIX = {
  // A – Höhepunkte und Treffer
  fanfare: { tier: 'A', db: 11.5, duck: 0.45 },
  sunk: { tier: 'A', db: 5, duck: 0.45 },
  boom: { tier: 'A', db: 6.5, duck: 0.5 },
  ding: { tier: 'A', db: 4.5, duck: 0.55 },
  pop: { tier: 'A', db: 21, duck: 0.6 },
  clink: { tier: 'A', db: 16.5, duck: 0.6 },
  golden: { tier: 'A', db: 12.5, duck: 0.6 },
  oink: { tier: 'A', db: 20.5, duck: 0.6 },
  note: { tier: 'A', db: -1, duck: 0.5 },
  cheer: { tier: 'A', db: 10, duck: 0.6 },
  // B – Rückmeldungen
  join: { tier: 'B', db: 5, duck: 0.7 },
  wrong: { tier: 'B', db: 24, duck: 0.65 },
  bigTick: { tier: 'B', db: 10.5, duck: 0.65 },
  splash: { tier: 'B', db: 8, duck: 0.65 },
  whistle: { tier: 'B', db: 13, duck: 0.8 },
  hit: { tier: 'B', db: 13.5, duck: 0.7 },
  plop: { tier: 'B', db: 13, duck: 0.75 },
  boing: { tier: 'B', db: 19, duck: 0.75 },
  bump: { tier: 'B', db: 14, duck: 0.8 },
  klack: { tier: 'B', db: 17.5, duck: 0.75 },
  wall: { tier: 'B', db: 21, duck: 0.8 },
  thump: { tier: 'B', db: 13, duck: 0.75 },
  drumroll: { tier: 'B', db: 7.5, duck: 0.75 },
  // C – Ticks und Kleinkram
  tick: { tier: 'C', db: 21.5, duck: 0.85 },
  rim: { tier: 'C', db: 19, duck: 0.85 },
  chirp: { tier: 'C', db: 12.5, duck: 0.85 },
  crunch: { tier: 'C', db: 19, duck: 0.85 },
  combo: { tier: 'C', db: 19.5, duck: 0.85 },
  flap: { tier: 'C', db: 33.5, duck: 0.9 },
  // Auflösungen der Partyspiele
  ring: { tier: 'B', db: 7.5, duck: 0.65 },
  drum: { tier: 'C', db: 12, duck: 0.75 },
};

// Pegelfaktor des gerade spielenden Effekts (tone/noise/note multiplizieren damit)
let level = 1;

/** Effekt abspielen, nach FX_MIX pegeln und die Musik kurz absenken. */
const fx = (name, fn) => {
  const { db = 0, duck: depth = 0.7 } = FX_MIX[name] ?? {};
  const gain = 10 ** (db / 20);
  return (...args) => {
    if (target) duckChain(target, depth);
    else if (!fxOut()) return; // stumm, Hintergrund oder angehaltener AudioContext: auch kein Absenken einplanen
    else audio.duck(depth);
    level = gain;
    try {
      fn(...args);
    } finally {
      level = 1;
    }
  };
};

// ---- Rollgeräusch: gefiltertes Rauschen in Schleife, höchstens eine Stimme mit drei Knoten ----
// low, high: Klangfarbe bei langsamem und schnellem Ball (Hz) · grains: Körner je Sekunde (Knirschen), 0 = glatt
export const ROLL = {
  rasen: { low: 260, high: 720, q: 0.7, vol: 1, grains: 0 },
  eis: { low: 1500, high: 2900, q: 1.4, vol: 0.62, grains: 0 },
  schnee: { low: 650, high: 1500, q: 0.8, vol: 1.7, grains: 45 }, // auch Sand
  holz: { low: 170, high: 430, q: 1.8, vol: 1.5, grains: 0 }, // Band und Bretter
};
/** Pegel zur eingestellten Musik: Das Rollen bleibt immer klar darunter. */
const ROLL_LEVEL = { normal: 1, quiet: 0.4, off: 0.6 };
const ROLL_GAIN = 0.1;
const ROLL_EVERY_S = 0.05;
let rolling = null;
const rollCache = new WeakMap();

function rollBuffer(a, grains) {
  let bufs = rollCache.get(a);
  if (!bufs) rollCache.set(a, (bufs = new Map()));
  if (bufs.has(grains)) return bufs.get(grains);
  const n = Math.floor(a.sampleRate * 1.6);
  const fade = Math.floor(a.sampleRate * 0.05);
  const raw = new Float32Array(n + fade);
  for (let i = 0; i < raw.length; i++) raw[i] = Math.random() * 2 - 1;
  if (grains) {
    const loud = new Float32Array(raw.length).fill(0.12);
    const len = Math.floor(a.sampleRate * 0.025);
    for (let k = 0; k < 1.6 * grains; k++) {
      const at = Math.floor(Math.random() * (n - len));
      const v = 0.3 + 0.7 * Math.random();
      for (let i = 0; i < len; i++) loud[at + i] = Math.max(loud[at + i], v * (1 - i / len) ** 2 * Math.min(1, i / 60));
    }
    for (let i = 0; i < raw.length; i++) raw[i] *= loud[i];
  }
  const buf = a.createBuffer(1, n, a.sampleRate);
  const d = buf.getChannelData(0);
  // Ende in den Anfang überblenden: kein Tick am Schleifenpunkt
  for (let i = 0; i < n; i++) d[i] = i < fade ? raw[i] * Math.sqrt(i / fade) + raw[n + i] * Math.sqrt(1 - i / fade) : raw[i];
  bufs.set(grains, buf);
  return buf;
}

function startRoll(chain, surface) {
  const a = chain.ctx;
  const look = ROLL[surface];
  const src = a.createBufferSource();
  src.buffer = rollBuffer(a, look.grains);
  src.loop = true;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = look.q;
  f.frequency.value = look.low;
  const g = a.createGain();
  g.gain.value = 0;
  src.connect(f).connect(g).connect(chain.fxIn);
  src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); };
  src.start(a.currentTime);
  let at = -1;
  return {
    chain,
    surface,
    set(speed, level) {
      const t = a.currentTime;
      if (at >= 0 && t - at < ROLL_EVERY_S) return;
      at = t;
      glide(g.gain, ROLL_GAIN * look.vol * level * speed ** 0.6, t, 0.05);
      g.gain.setTargetAtTime(0, t + 0.3, 0.06); // Notbremse: Meldet sich niemand mehr, ist Ruhe
      f.frequency.setTargetAtTime(look.low + (look.high - look.low) * speed, t, 0.06);
    },
    stop() {
      const t = a.currentTime;
      glide(g.gain, 0, t, 0.04);
      src.stop(t + 0.3);
    },
  };
}

function rollOn(surface, speed) {
  const chain = ROLL[surface] && speed > 0 ? fxOut() : null;
  if (rolling && (rolling.chain !== chain || rolling.surface !== surface)) {
    rolling.stop();
    rolling = null;
  }
  if (!chain) return;
  if (!rolling) rolling = startRoll(chain, surface);
  rolling.set(Math.min(1, speed), target ? 1 : ROLL_LEVEL[audio.levels.music]);
}

export const sound = {
  /** Rauschpuffer schon vor dem Spiel anlegen (der Knall allein sind 58.000 Werte – mitten im Spiel wäre das ein Aussetzer). */
  warm(durs = [0.05, 0.4, 1.2]) {
    const chain = fxOut();
    if (chain) for (const d of durs) noiseBuffer(chain.ctx, d);
  },
  get muted() { return audio.muted; },
  setMuted(v) { audio.setMuted(v); },
  join: fx('join', () => { tone({ freq: 660, dur: 0.14, type: 'triangle' }); tone({ freq: 990, dur: 0.22, delay: 0.08, type: 'triangle' }); }),
  // Holzblock statt Piepser
  tick: fx('tick', () => {
    tone({ freq: 1250, to: 1100, dur: 0.05, type: 'triangle', vol: 0.09 });
    noise({ dur: 0.05, vol: 0.05, band: 3000, q: 3 });
  }),
  bigTick: fx('bigTick', () => {
    tone({ freq: 880, dur: 0.32, type: 'triangle', vol: 0.24 });
    tone({ freq: 1760, dur: 0.12, type: 'sine', vol: 0.05, detune: 0 });
  }),
  ding: fx('ding', () => {
    tone({ freq: 1046, dur: 0.45, vol: 0.2 });
    tone({ freq: 1568, dur: 0.6, delay: 0.1, vol: 0.18 });
    tone({ freq: 3136, dur: 0.25, delay: 0.1, vol: 0.03, detune: 0 });
  }),
  // Weiches „Mööp“ statt schnarrendem Sägezahn
  wrong: fx('wrong', () => {
    tone({ freq: 233, to: 196, dur: 0.22, type: 'sawtooth', vol: 0.07 });
    tone({ freq: 466, to: 392, dur: 0.22, type: 'triangle', vol: 0.05, detune: 0 });
  }),
  // Minigolf: Putter-„Tock“, Holzbande, Glas-Klirren, Lochkante, Platschen mit Blubbern, Klappern im Becher.
  // strength 0…1 = Härte: harte Stöße klingen lauter und heller
  hit: fx('hit', (strength = 0.5) => {
    noise({ dur: 0.05, vol: 0.25 + 0.45 * strength, band: 2600, q: 1.5 });
    tone({ freq: 950, to: 520, dur: 0.045, vol: 0.1 + 0.08 * strength });
    tone({ freq: 140, to: 60, dur: 0.09, type: 'triangle', vol: 0.06 + 0.14 * strength });
  }),
  wall: fx('wall', (strength = 0.5) => {
    noise({ dur: 0.05, vol: 0.06 + 0.24 * strength, band: 600 + 600 * strength, q: 2 });
    tone({ freq: 225 + 70 * strength, to: 170, dur: 0.07, type: 'triangle', vol: 0.05 + 0.14 * strength });
  }),
  bump: fx('bump', (strength = 0.5) => {
    noise({ dur: 0.05, vol: 0.04 + 0.16 * strength, band: 3200 + 2000 * strength, q: 3 });
    tone({ freq: 1870, dur: 0.22 + 0.2 * strength, vol: 0.04 + 0.06 * strength });
    tone({ freq: 2810, dur: 0.2, vol: 0.01 + 0.05 * strength });
  }),
  // Ball gegen Ball: trockenes Klacken wie beim Billard
  klack: fx('klack', (strength = 0.5) => {
    noise({ dur: 0.05, vol: 0.05 + 0.2 * strength, band: 2600 + 1200 * strength, q: 2.5 });
    tone({ freq: 1180 + 420 * strength, to: 900, dur: 0.05, type: 'triangle', vol: 0.07 + 0.16 * strength });
    tone({ freq: 2350 + 500 * strength, dur: 0.05, vol: 0.02 + 0.06 * strength, detune: 0 });
  }),
  rim: fx('rim', (strength = 0.5) => {
    tone({ freq: 1500 + 500 * strength, to: 1350, dur: 0.05, type: 'triangle', vol: 0.065 + 0.045 * strength });
    noise({ dur: 0.05, vol: 0.045 + 0.065 * strength, band: 3800, q: 4 });
  }),
  splash: fx('splash', () => {
    noise({ dur: 0.6, vol: 0.3, lowpass: 900 });
    noise({ dur: 0.4, vol: 0.12, band: 2500, q: 0.8, delay: 0.02 });
    [0.18, 0.27, 0.33, 0.45].forEach((d, i) => tone({ freq: 380 + i * 70, to: 900 + i * 120, dur: 0.05, vol: 0.05, delay: d }));
  }),
  sunk: fx('sunk', () => {
    [0, 0.07, 0.12, 0.16].forEach((d, i) => noise({ dur: 0.05, vol: 0.32 - i * 0.06, band: 3200 - i * 400, q: 4, delay: d }));
    tone({ freq: 150, to: 80, dur: 0.12, type: 'triangle', vol: 0.18, delay: 0.19 });
    [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.32, delay: 0.32 + i * 0.09, type: 'triangle' }));
  }),
  fanfare: fx('fanfare', () => [523, 659, 784, 1046, 784, 1046].forEach((f, i) => {
    tone({ freq: f, dur: i === 5 ? 0.6 : 0.28, delay: i * 0.14, type: 'sawtooth', vol: 0.09 });
    tone({ freq: f / 2, dur: i === 5 ? 0.6 : 0.28, delay: i * 0.14, type: 'triangle', vol: 0.06, detune: 0 });
  })),
  boom: fx('boom', () => { noise({ dur: 1.2, vol: 0.45, lowpass: 500 }); noise({ dur: 0.4, vol: 0.2, lowpass: 4000, delay: 0.05 }); }),
  // Ehrung: Karton plumpst auf die Bühne, Trommelwirbel vor dem Sieger (ms lang, wird lauter), kurzer Jubel
  thump: fx('thump', (strength = 0.5) => {
    tone({ freq: 130, to: 55, dur: 0.16, type: 'triangle', vol: 0.2 + 0.14 * strength });
    noise({ dur: 0.05, vol: 0.16 + 0.14 * strength, band: 500, q: 0.9 });
    noise({ dur: 0.4, vol: 0.05, band: 1500, q: 0.6, delay: 0.02 });
  }),
  drumroll: fx('drumroll', (ms = 800) => {
    const n = Math.round(ms / 45);
    for (let i = 0; i < n; i++) noise({ dur: 0.05, vol: (0.12 + 0.3 * (i / n)) * (i % 2 ? 0.8 : 1), band: 1100 + (i % 2) * 250, q: 0.8, delay: i * 0.045 });
  }),
  cheer: fx('cheer', () => {
    noise({ dur: 1.2, vol: 0.16, band: 1500, q: 0.7 });
    [392, 523, 587, 740].forEach((f, i) => tone({ freq: f, to: f * 1.32, dur: 0.5 + i * 0.05, vol: 0.05, delay: i * 0.045, type: 'triangle', detune: 14 }));
    [0.18, 0.31, 0.42, 0.55, 0.66, 0.8].forEach((d) => noise({ dur: 0.05, vol: 0.16, band: 1700, q: 1.1, delay: d }));
  }),
  whistle: fx('whistle', () => tone({ freq: 1800, to: 600, dur: 0.6, type: 'sine', vol: 0.08 })),
  // Haubenalarm: Zwitschern, Knabbern, Gold-Glitzer, Kopfsprung, Pfeiftöne
  chirp: fx('chirp', () => {
    const f = 2200 + Math.random() * 500;
    tone({ freq: f, to: f * 1.35, dur: 0.06, vol: 0.05, detune: 0 });
    tone({ freq: f * 1.1, to: f * 0.8, dur: 0.07, vol: 0.05, delay: 0.07, detune: 0 });
  }),
  crunch: fx('crunch', () => {
    noise({ dur: 0.05, vol: 0.16, band: 3000, q: 2 });
    noise({ dur: 0.05, vol: 0.1, band: 2200, q: 2, delay: 0.06 });
  }),
  golden: fx('golden', () => [1568, 2093, 2637].forEach((f, i) => tone({ freq: f, dur: 0.28, vol: 0.08, delay: i * 0.06, type: 'triangle' }))),
  boing: fx('boing', (strength = 0.5) => tone({ freq: 220, to: 500 + 320 * strength, dur: 0.18, type: 'triangle', vol: 0.1 + 0.08 * strength })),
  flap: fx('flap', () => noise({ dur: 0.05, vol: 0.08, band: 700, q: 0.8 })),
  /** Pfeifton 0..3 (wie ein Nymphensittich: kurzer Aufwärtsschleifer mit Vibrato). */
  note: fx('note', (i, dur = 0.38) => {
    const chain = fxOut();
    if (!chain) return;
    const a = chain.ctx;
    const f = [988, 1175, 1397, 1661][i] ?? 1175;
    const t = a.currentTime;
    const o = a.createOscillator();
    const lfo = a.createOscillator();
    const depth = a.createGain();
    const g = a.createGain();
    o.frequency.setValueAtTime(f * 0.86, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.06);
    lfo.frequency.value = 7;
    depth.gain.value = f * 0.012;
    lfo.connect(depth).connect(o.frequency);
    const peak = 0.16 * level;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.03);
    g.gain.setValueAtTime(peak, t + dur - 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(chain.fxIn);
    o.start(t);
    lfo.start(t);
    o.stop(t + dur + 0.02);
    lfo.stop(t + dur + 0.02);
    o.onended = () => { for (const n of [o, lfo, depth, g]) n.disconnect(); };
  }),
  // Korkenknall: Korken-Plopp, Ballon-Platzen, Glas-Klirren, Grunzen, Kombo-Leiter
  plop: fx('plop', (strength = 0.5) => {
    noise({ dur: 0.05, vol: 0.3 + 0.3 * strength, band: 1400, q: 1.2 });
    tone({ freq: 520 + 260 * strength, to: 180, dur: 0.09, type: 'triangle', vol: 0.22 });
    noise({ dur: 0.4, vol: 0.06, band: 5200, q: 0.7, delay: 0.04 });
  }),
  pop: fx('pop', () => {
    noise({ dur: 0.05, vol: 0.4, band: 2200, q: 0.9 });
    tone({ freq: 160, to: 70, dur: 0.06, type: 'triangle', vol: 0.12 });
  }),
  clink: fx('clink', () => {
    [2637, 3520, 4186].forEach((f, i) => tone({ freq: f, dur: 0.35 - i * 0.08, vol: 0.06, delay: i * 0.015 }));
    noise({ dur: 0.05, vol: 0.12, band: 6000, q: 2 });
  }),
  oink: fx('oink', () => {
    tone({ freq: 190, to: 260, dur: 0.12, type: 'sawtooth', vol: 0.07 });
    tone({ freq: 230, to: 150, dur: 0.16, type: 'sawtooth', vol: 0.07, delay: 0.13 });
  }),
  combo: fx('combo', (n = 3) => tone({ freq: 660 * 2 ** (Math.min(8, n - 3) / 12 * 2), dur: 0.12, type: 'square', vol: 0.05 })),
  // Auflösungen der Partyspiele: Weckerklingeln, Trommelwirbel (dur in s, wird lauter)
  ring: fx('ring', () => {
    for (let i = 0; i < 12; i++) tone({ freq: i % 2 ? 2350 : 2790, dur: 0.1, type: 'triangle', vol: 0.09, delay: i * 0.055, detune: 0 });
  }),
  drum: fx('drum', (dur = 1) => {
    const n = Math.round(dur * 15);
    for (let i = 0; i < n; i++) noise({ dur: 0.05, vol: 0.1 + (0.22 * i) / n, band: i % 2 ? 420 : 520, q: 0.9, delay: (i / n) * dur });
  }),
  /**
   * Rollgeräusch (Minigolf), je Bild aufrufen, solange der Ball rollt: surface aus ROLL, speed 0…1. Ohne Angaben oder
   * mit Tempo 0 klingt es aus. Bleiben die Aufrufe weg, verstummt es nach 0,3 s von selbst.
   */
  roll: (surface = null, speed = 0) => rollOn(surface, speed),
  unlock: () => audio.unlock(),
  /** Optional für Spiele: Grundstimmung der Musik wählen. */
  mood: (name) => musicHook('mood', name),
  /** Optional für Spiele: Spannungsmusik an/aus (z. B. letzte 10 Sekunden). */
  tension: (on = true) => musicHook('tension', !!on),
};

/**
 * Effekt `name` auf einer beliebigen Signalkette (z. B. OfflineAudioContext) abspielen – für
 * scripts/audio-report.mjs und Tests. Duckt die Musik dieser Kette wie im TV.
 */
export function renderFx(chain, name, ...args) {
  const prev = target;
  target = chain;
  try {
    sound[name](...args);
  } finally {
    target = prev;
  }
}

// Reaktionen vom Handy (web/tv/reactions.js): je Emoji ein eigener, kurzer und leiser Klang (Stufe C).
FX_MIX.react = { tier: 'C', db: 12, duck: 0.9 };
const REACT_SOUNDS = {
  // 😂 kurzes „ha-ha-ha“
  laugh: () => [0, 0.09, 0.18].forEach((d, i) => tone({ freq: 660 - i * 50, to: 560 - i * 50, dur: 0.07, type: 'triangle', vol: 0.052, delay: d })),
  // 👏 zweimal Klatschen
  clap: () => [0, 0.12].forEach((d) => noise({ dur: 0.05, vol: 0.18, band: 1700, q: 1.1, delay: d })),
  // 😱 Aufwärts-Schleifer
  shock: () => tone({ freq: 520, to: 980, dur: 0.22, type: 'sine', vol: 0.105 }),
  // 🔥 Fauchen mit Knistern
  fire: () => {
    noise({ dur: 0.4, vol: 0.12, band: 900, q: 0.7 });
    [0.05, 0.13, 0.2].forEach((d) => noise({ dur: 0.05, vol: 0.07, band: 4200, q: 3, delay: d }));
  },
  // 💩 tiefes „Blubb“
  poo: () => tone({ freq: 210, to: 95, dur: 0.16, type: 'triangle', vol: 0.16 }),
  // 🥂 Gläserklirren
  cheers: () => [2093, 2637].forEach((f, i) => tone({ freq: f, dur: 0.22, vol: 0.045, delay: i * 0.05 })),
};
sound.react = fx('react', (kind = 'clap') => (REACT_SOUNDS[kind] ?? REACT_SOUNDS.clap)());
