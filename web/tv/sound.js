// Kleine synthetische Soundeffekte (WebAudio) – keine Audiodateien nötig.
let ctx = null;
let muted = (() => {
  try { return localStorage.getItem('silvester-arena.muted') === '1'; } catch { return false; }
})();

function ac() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(o) {
  if (!muted) playTone(o);
}

function playTone({ freq = 440, to = null, dur = 0.15, type = 'sine', vol = 0.2, delay = 0 }) {
  const a = ac();
  if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

const noiseCache = new Map();

/** Rauschen (Knall, Platschen) – Puffer werden einmal erzeugt und wiederverwendet. */
function noise({ dur = 0.4, vol = 0.3, delay = 0, lowpass = 1200, band = 0, q = 1 }) {
  if (muted) return;
  const a = ac();
  if (!a) return;
  const t = a.currentTime + delay;
  let buf = noiseCache.get(dur);
  if (!buf) {
    buf = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
    noiseCache.set(dur, buf);
  }
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = band ? 'bandpass' : 'lowpass';
  f.frequency.value = band || lowpass;
  if (band) f.Q.value = q;
  const g = a.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}

export const sound = {
  get muted() { return muted; },
  setMuted(v) {
    muted = !!v;
    try { localStorage.setItem('silvester-arena.muted', muted ? '1' : '0'); } catch { /* egal */ }
  },
  join: () => { tone({ freq: 660, dur: 0.1 }); tone({ freq: 990, dur: 0.15, delay: 0.08 }); },
  tick: () => tone({ freq: 1200, dur: 0.05, type: 'square', vol: 0.05 }),
  bigTick: () => tone({ freq: 880, dur: 0.25, type: 'triangle', vol: 0.25 }),
  ding: () => { tone({ freq: 1046, dur: 0.3 }); tone({ freq: 1568, dur: 0.4, delay: 0.1 }); },
  wrong: () => tone({ freq: 220, dur: 0.12, type: 'sawtooth', vol: 0.05 }),
  // Minigolf: Putter-„Tock“, Holzbande, Glas-Klirren, Platschen mit Blubbern, Klappern im Becher
  hit: (strength = 0.5) => {
    noise({ dur: 0.05, vol: 0.25 + 0.45 * strength, band: 2600, q: 1.5 });
    tone({ freq: 950, to: 520, dur: 0.045, vol: 0.1 + 0.08 * strength });
    tone({ freq: 140, to: 60, dur: 0.09, type: 'triangle', vol: 0.06 + 0.14 * strength });
  },
  wall: () => {
    noise({ dur: 0.05, vol: 0.18, band: 900, q: 2 });
    tone({ freq: 260, to: 170, dur: 0.07, type: 'triangle', vol: 0.12 });
  },
  bump: () => {
    noise({ dur: 0.05, vol: 0.12, band: 4200, q: 3 });
    tone({ freq: 1870, dur: 0.32, vol: 0.07 });
    tone({ freq: 2810, dur: 0.2, vol: 0.035 });
  },
  splash: () => {
    noise({ dur: 0.6, vol: 0.3, lowpass: 900 });
    noise({ dur: 0.4, vol: 0.12, band: 2500, q: 0.8, delay: 0.02 });
    [0.18, 0.27, 0.33, 0.45].forEach((d, i) => tone({ freq: 380 + i * 70, to: 900 + i * 120, dur: 0.05, vol: 0.05, delay: d }));
  },
  sunk: () => {
    [0, 0.07, 0.12, 0.16].forEach((d, i) => noise({ dur: 0.05, vol: 0.32 - i * 0.06, band: 3200 - i * 400, q: 4, delay: d }));
    tone({ freq: 150, to: 80, dur: 0.12, type: 'triangle', vol: 0.18, delay: 0.19 });
    [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.2, delay: 0.32 + i * 0.09, type: 'triangle' }));
  },
  fanfare: () => [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.28, delay: i * 0.14, type: 'square', vol: 0.08 })),
  boom: () => { noise({ dur: 1.2, vol: 0.45, lowpass: 500 }); noise({ dur: 0.4, vol: 0.2, lowpass: 4000, delay: 0.05 }); },
  whistle: () => tone({ freq: 1800, to: 600, dur: 0.6, type: 'sine', vol: 0.08 }),
  // Haubenalarm: Zwitschern, Knabbern, Gold-Glitzer, Kopfsprung, Pfeiftöne
  chirp: () => {
    const f = 2200 + Math.random() * 500;
    tone({ freq: f, to: f * 1.35, dur: 0.06, vol: 0.05 });
    tone({ freq: f * 1.1, to: f * 0.8, dur: 0.07, vol: 0.05, delay: 0.07 });
  },
  crunch: () => {
    noise({ dur: 0.05, vol: 0.16, band: 3000, q: 2 });
    noise({ dur: 0.05, vol: 0.1, band: 2200, q: 2, delay: 0.06 });
  },
  golden: () => [1568, 2093, 2637].forEach((f, i) => tone({ freq: f, dur: 0.18, vol: 0.08, delay: i * 0.06, type: 'triangle' })),
  boing: () => tone({ freq: 220, to: 660, dur: 0.18, type: 'triangle', vol: 0.14 }),
  flap: () => noise({ dur: 0.05, vol: 0.08, band: 700, q: 0.8 }),
  /** Pfeifton 0..3 (wie ein Nymphensittich: kurzer Aufwärtsschleifer mit Vibrato). */
  note: (i, dur = 0.38) => {
    if (muted) return;
    const a = ac();
    if (!a) return;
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
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.03);
    g.gain.setValueAtTime(0.16, t + dur - 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination);
    o.start(t);
    lfo.start(t);
    o.stop(t + dur + 0.02);
    lfo.stop(t + dur + 0.02);
  },
  unlock: () => ac(),
};
