// Mitternachts-Countdown: Uhr, Unterbrechung um 23:59:00, Feuerwerk um 0:00.
//
// Testmodus: tv/?silvester=75 → Mitternacht ist in 75 Sekunden.

// Testmodus-Extras: &final=5&celebrate=3 verkürzen Countdown-Overlay und Feier (Sekunden).
const testParams = new URLSearchParams(globalThis.location?.search ?? '');
const testSecs = (key) => (testParams.has('silvester') ? Number(testParams.get(key)) || 0 : 0) * 1000;
export const FINAL_MS = testSecs('final') || 60_000; // ab 23:59:00 Countdown-Overlay
export const CELEBRATE_MS = testSecs('celebrate') || 90_000; // Feuerwerk-Dauer nach 0:00

/** Nächster Jahreswechsel (lokale Zeit) ab `now`; innerhalb der Feierzeit der gerade vergangene. */
export function newYearTarget(now) {
  const d = new Date(now);
  const thisYear = new Date(d.getFullYear(), 0, 1).getTime();
  if (now - thisYear < CELEBRATE_MS) return thisYear;
  return new Date(d.getFullYear() + 1, 0, 1).getTime();
}

/**
 * Silvester-Modus (Countdown, Neujahrs-Texte, Feuerwerk) vom 26.12. bis 1.1.
 * Übersteuerbar per URL: ?season=on|off, im Testmodus (?silvester=…) immer an;
 * sonst entscheidet die Einstellung der Spielleitung (mode: 'auto' | 'on' | 'off').
 */
let seasonMode = 'auto';
/** Einstellung der Spielleitung (main.js) – gilt dann auch für Spiele, die nur isSilvesterSeason(now) fragen. */
export function setSeasonMode(mode) {
  seasonMode = ['auto', 'on', 'off'].includes(mode) ? mode : 'auto';
}

export function isSilvesterSeason(now, search = globalThis.location?.search ?? '', mode = seasonMode) {
  const params = new URLSearchParams(search);
  if (params.get('season') === 'on' || params.has('silvester')) return true;
  if (params.get('season') === 'off') return false;
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  const d = new Date(now);
  return (d.getMonth() === 11 && d.getDate() >= 26) || (d.getMonth() === 0 && d.getDate() === 1);
}

/** @returns {'normal'|'final'|'celebrate'} */
export function phaseAt(now, target) {
  const left = target - now;
  if (left <= 0 && -left < CELEBRATE_MS) return 'celebrate';
  if (left > 0 && left <= FINAL_MS) return 'final';
  return 'normal';
}

/**
 * Uhrkorrektur für den TV aus den Uhren der Handys (die meist per Mobilfunk/NTP genau gehen).
 * offsets = je Handy (Handyzeit − TV-Zeit) in ms, current = bisherige Korrektur.
 * Ohne Urteil (weniger als zwei Handys, die übereinstimmen – ±2 s um den Median) bleibt die bisherige
 * Korrektur: ein verspäteter Herzschlag darf die Uhr nicht zurückspringen lassen.
 * Hysterese: Korrigiert wird erst ab 2 s Abweichung, zurück auf 0 erst unter 1 s; kleine Änderungen
 * (≤ 0,5 s) gegenüber der bisherigen Korrektur werden ignoriert (kein Flattern).
 */
export function clockCorrection(offsets, current = 0) {
  // Ein einzelnes Handy darf eine alte Korrektur aufheben (Uhren stimmen jetzt), aber nie eine neue setzen
  if (offsets.length < 2) return offsets.length === 1 && Math.abs(offsets[0]) < 1000 ? 0 : current;
  const sorted = [...offsets].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  const median = sorted.length % 2 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2;
  const agreeing = sorted.filter((o) => Math.abs(o - median) <= 2000).length;
  if (agreeing < 2) return current;
  const accurate = current ? Math.abs(median) < 1000 : Math.abs(median) <= 2000;
  const next = accurate ? 0 : Math.round(median);
  return Math.abs(next - current) <= 500 ? current : next;
}

/**
 * Abstand eines Handys aus seinen letzten Herzschlägen (je Gerät gemerkt, höchstens `keep`): Ein verspäteter
 * Herzschlag macht (Handyzeit − TV-Zeit) nur kleiner, darum zählt das Maximum – kein Hin- und Herspringen.
 */
export function addOffsetSample(samples, value, keep = 4) {
  return [...(samples ?? []), value].slice(-keep);
}
export function deviceOffset(samples) {
  return samples?.length ? Math.max(...samples) : undefined;
}

export function formatLeft(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  if (h >= 24) return Math.floor(h / 24) === 1 ? '1 Tag' : `${Math.floor(h / 24)} Tage`;
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

export class MidnightClock {
  /**
   * @param {object} o
   * @param {(phase:string, info:{year:number,left:number})=>void} o.onPhase
   * @param {(info:{now:number,left:number,year:number,phase:string})=>void} o.onTick
   * @param {boolean} [o.enabled] false = Silvester-Modus aus (schon beim ersten Takt, kein kurzes Aufblitzen)
   */
  constructor({ onPhase, onTick, enabled = true }) {
    this.enabled = enabled;
    const test = Number(new URLSearchParams(location.search).get('silvester'));
    if (test > 0) {
      const realNow = Date.now();
      const fakeTarget = new Date(new Date(realNow).getFullYear() + 1, 0, 1).getTime(); // kommender Jahreswechsel
      this.offset = fakeTarget - test * 1000 - realNow;
      this.fixedTarget = fakeTarget;
    } else {
      this.offset = 0;
    }
    this.onPhase = onPhase;
    this.onTick = onTick;
    this.phase = null;
    this.timer = setInterval(() => this.tick(), 250);
    this.tick();
  }

  now() {
    return Date.now() + this.offset + (this.correction ?? 0);
  }

  /** Abgleich mit den Handy-Uhren (siehe clockCorrection). */
  setCorrection(ms) {
    if (this.fixedTarget) return; // Testmodus nicht verfälschen
    this.correction = ms;
  }

  tick() {
    const now = this.now();
    const target = this.fixedTarget ?? newYearTarget(now);
    const left = target - now;
    const year = new Date(target).getFullYear();
    // Silvester-Modus aus: kein Countdown und kein Feuerwerk, Spiele laufen durch
    const phase = this.enabled === false ? 'normal' : phaseAt(now, target);
    if (phase !== this.phase) {
      this.phase = phase;
      this.onPhase(phase, { year, left });
    }
    this.onTick({ now, left, year, phase });
  }
}
