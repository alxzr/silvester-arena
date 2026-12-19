// Kleiner Musik-Sequenzer: kompakte Notendaten → Ereignisse, Lookahead-Planung auf der Audiouhr.
//
// Reine Logik ohne WebAudio: die Uhr (`now`, Sekunden) und das Abspielen (`voice`) werden
// hineingereicht. Dadurch laufen die Unit-Tests mit einer Fake-Uhr, und der TV plant Noten auf
// der AudioContext-Zeit – ein unregelmäßiger Timer verschiebt keine Note.
//
// Notenschrift (eine Spur, durch Leerzeichen getrennt, `|` = Taktstrich, wird ignoriert):
//   c4/4      Note c4 für 4 Sechzehntel (Dauer bleibt für folgende Töne ohne /n erhalten)
//   bb2 f#3   Vorzeichen: b oder #, Oktave nach wissenschaftlicher Schreibweise (a4 = 440 Hz)
//   c3+e3+g3/16  Akkord
//   -/8       Pause
//   c5!       Betonung
// Schlagzeug: ein Zeichen je Sechzehntel, `.` = nichts; Großbuchstabe = betont.
//   k Bassdrum · s Snare · r Wirbel (leise Snare) · h Hi-Hat · o offene Hi-Hat · t Shaker · x Becken

const SEMI = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
export const DRUM_CHARS = 'ksrhotx';

/** Notenname → MIDI-Nummer (c4 = 60). */
export function midi(name) {
  const m = /^([a-g])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`Unbekannte Note: ${name}`);
  return 12 * (Number(m[3]) + 1) + SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

export const freq = (m) => 440 * 2 ** ((m - 69) / 12);

/**
 * Melodie-/Akkordspur parsen.
 * @returns {{ events: {step:number, dur:number, notes:number[], vel:number}[], length:number }}
 */
export function parseNotes(src) {
  const events = [];
  let step = 0;
  let dur = 4;
  for (const tok of src.split(/\s+/)) {
    if (!tok || tok === '|') continue;
    const m = /^([^/!]+)(!?)(?:\/(\d+))?(!?)$/.exec(tok);
    if (!m) throw new Error(`Unlesbares Notenzeichen: ${tok}`);
    if (m[3]) dur = Number(m[3]);
    if (!(dur > 0)) throw new Error(`Dauer fehlt: ${tok}`);
    if (m[1] !== '-') events.push({ step, dur, notes: m[1].split('+').map(midi), vel: m[2] || m[4] ? 1 : 0.8 });
    step += dur;
  }
  return { events, length: step };
}

/** Schlagzeugspur parsen (ein Zeichen je Sechzehntel). */
export function parseDrums(src) {
  const events = [];
  let step = 0;
  for (const ch of src.replace(/[\s|]/g, '')) {
    if (ch !== '.') {
      const hit = ch.toLowerCase();
      if (!DRUM_CHARS.includes(hit)) throw new Error(`Unbekannter Schlag: ${ch}`);
      events.push({ step, dur: 1, hit, vel: ch === hit ? 0.7 : 1 });
    }
    step++;
  }
  return { events, length: step };
}

/**
 * Stück aus Rohdaten vorbereiten: Spuren parsen, Ereignisse je Schritt bündeln.
 * raw: { id, bpm, tracks: [{ voice, notes? , drums?, gain? }], loopStart?, loop?, next?, gain? }
 */
export function compilePiece(raw) {
  const tracks = raw.tracks.map((t) => ({ ...t, ...(t.drums != null ? parseDrums(t.drums) : parseNotes(t.notes)) }));
  const length = Math.max(...tracks.map((t) => t.length));
  const byStep = Array.from({ length }, () => []);
  for (const track of tracks) {
    for (const ev of track.events) byStep[ev.step].push({ ...ev, voice: track.voice, gain: track.gain ?? 1 });
  }
  return {
    id: raw.id,
    bpm: raw.bpm,
    stepDur: 60 / raw.bpm / 4,
    length,
    loop: raw.loop !== false,
    loopStart: raw.loopStart ?? 0,
    next: raw.next ?? null,
    gain: raw.gain ?? 1,
    tracks,
    byStep,
  };
}

/** Position im Stück für den n-ten gespielten Schritt (Schleife ab loopStart) oder -1 = Ende. */
export function positionAt(piece, n) {
  if (n < piece.length) return n;
  if (!piece.loop) return -1;
  const span = piece.length - piece.loopStart;
  return piece.loopStart + ((n - piece.length) % span);
}

/**
 * Plant Stücke vorausschauend. Mehrere Instanzen können sich beim Überblenden überlappen.
 *
 * opts.now()                         aktuelle Audiozeit in Sekunden
 * opts.voice(ev, when, dur, inst)    eine Note/einen Schlag zur Zeit `when` anlegen
 * opts.onStart(inst, when, fade)     Instanz beginnt (Einblenden)
 * opts.onStop(inst, when, fade)      Instanz endet (Ausblenden ab `when`)
 * opts.onDispose(inst)               Instanz ist ausgeklungen – Knoten freigeben
 * opts.onEnd(inst, when)             Nicht-Schleifen-Stück ist am Ende (z. B. Anschlussstück starten)
 */
export class Sequencer {
  constructor({ now, voice, onStart = () => {}, onStop = () => {}, onDispose = () => {}, onEnd = () => {}, lookahead = 0.3, startDelay = 0.05, tail = 2.5, late = 0.04 }) {
    Object.assign(this, { now, voice, onStart, onStop, onDispose, onEnd, lookahead, startDelay, tail, late });
    this.instances = [];
    this.seq = 0;
  }

  /** Das zuletzt gestartete, nicht ausblendende Stück. */
  get current() {
    const last = this.instances[this.instances.length - 1];
    return last && last.stopAt === Infinity ? last : null;
  }

  /**
   * Stück starten (blendet das laufende aus). Läuft dasselbe Stück schon, passiert nichts.
   * opts.fade: Überblendzeit; opts.at: Startzeit (Standard: gleich); opts.fadeOut: Ausblendzeit des alten Stücks
   */
  play(piece, { fade = 1.2, fadeOut = fade, at = null } = {}) {
    const cur = this.current;
    if (cur && cur.piece.id === piece.id) return cur;
    const t0 = at ?? this.now() + this.startDelay;
    if (cur) this.stopInstance(cur, t0, fadeOut);
    const inst = { id: ++this.seq, piece, t0, step: 0, stopAt: Infinity, fade, endAt: Infinity };
    this.instances.push(inst);
    this.onStart(inst, t0, fade);
    this.tick();
    return inst;
  }

  /** Alles ausblenden. */
  stop({ fade = 1 } = {}) {
    const t = this.now();
    for (const inst of this.instances) if (inst.stopAt === Infinity) this.stopInstance(inst, t, fade);
    this.tick();
  }

  stopInstance(inst, when, fade) {
    inst.stopAt = when + fade;
    inst.endAt = Math.min(inst.endAt, inst.stopAt);
    this.onStop(inst, when, fade);
  }

  get busy() {
    return this.instances.length > 0;
  }

  /** Vom Timer aufgerufen: alle Noten bis now + lookahead anlegen, Ausgeklungenes freigeben. */
  tick(horizon = this.lookahead) {
    const now = this.now();
    const until = now + horizon;
    for (const inst of [...this.instances]) {
      const { piece } = inst;
      for (;;) {
        const when = inst.t0 + inst.step * piece.stepDur;
        if (when >= until || when >= inst.stopAt) break;
        const pos = positionAt(piece, inst.step);
        if (pos < 0) {
          // Einmal-Stück zu Ende
          if (inst.endAt === Infinity) {
            inst.endAt = when;
            inst.stopAt = when;
            this.onEnd(inst, when);
          }
          break;
        }
        // Zu spät (Timer hing) → Schritt auslassen statt Noten gebündelt nachzuholen
        if (when >= now - this.late) {
          for (const ev of piece.byStep[pos]) this.voice(ev, when, ev.dur * piece.stepDur, inst);
        }
        inst.step++;
      }
      const i = this.instances.indexOf(inst);
      if (i >= 0 && now >= inst.endAt + this.tail) {
        this.instances.splice(i, 1);
        this.onDispose(inst);
      }
    }
  }

  /** Sofort alles freigeben (z. B. Musik ausgeschaltet, Seite weg). */
  clear() {
    for (const inst of this.instances.splice(0)) this.onDispose(inst);
  }
}
