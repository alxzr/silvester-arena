// Minimaler Ersatz für einen AudioContext in Node: zählt Knoten, Verbindungen und beendet Quellen,
// wenn die Fake-Uhr über ihre Stoppzeit läuft (wie onended im Browser).
class FakeParam {
  constructor(value = 0) {
    this.value = value;
    this.events = [];
  }
  setValueAtTime(v, t) { this.events.push(['set', v, t]); return this; }
  linearRampToValueAtTime(v, t) { this.events.push(['lin', v, t]); return this; }
  exponentialRampToValueAtTime(v, t) {
    if (v <= 0) throw new RangeError('exponentialRamp braucht einen Wert > 0');
    this.events.push(['exp', v, t]);
    return this;
  }
  setTargetAtTime(v, t, c) { this.events.push(['target', v, t, c]); return this; }
  cancelScheduledValues(t) { this.events.push(['cancel', t]); return this; }
  cancelAndHoldAtTime(t) { this.events.push(['hold', t]); return this; }
}

class FakeNode {
  constructor(ctx, kind) {
    this.ctx = ctx;
    this.kind = kind;
    this.outs = new Set();
    ctx.nodes.push(this);
    for (const p of ['gain', 'frequency', 'detune', 'Q', 'delayTime', 'pan', 'threshold', 'knee', 'ratio', 'attack', 'release']) this[p] = new FakeParam(p === 'gain' ? 1 : 0);
  }
  connect(target) {
    this.outs.add(target);
    return target;
  }
  disconnect() {
    this.outs.clear();
  }
}

class FakeSource extends FakeNode {
  start(t = this.ctx.currentTime, offset = 0, duration) {
    if (this.startAt != null) throw new Error('doppelt gestartet');
    this.startAt = t;
    if (duration != null) this.stopAt = t + duration; // BufferSource mit Dauer endet von selbst
    this.ctx.sources.add(this);
  }
  stop(t = this.ctx.currentTime) {
    if (this.startAt == null) throw new Error('stop vor start');
    this.stopAt = Math.min(this.stopAt ?? Infinity, t);
  }
}

export class FakeAudioContext {
  constructor() {
    this.currentTime = 0;
    this.sampleRate = 8000;
    this.state = 'running';
    this.nodes = [];
    this.sources = new Set();
    this.destination = new FakeNode(this, 'destination');
  }
  createGain() { return new FakeNode(this, 'gain'); }
  createBiquadFilter() { return new FakeNode(this, 'filter'); }
  createDelay() { return new FakeNode(this, 'delay'); }
  createStereoPanner() { return new FakeNode(this, 'panner'); }
  createDynamicsCompressor() { return new FakeNode(this, 'compressor'); }
  createOscillator() { return new FakeSource(this, 'osc'); }
  createBufferSource() { return new FakeSource(this, 'buffer'); }
  createBuffer(ch, len, sr) {
    const data = new Float32Array(len);
    return { duration: len / sr, getChannelData: () => data };
  }
  /** Uhr vorstellen; Quellen, deren Stoppzeit erreicht ist, melden onended. */
  advance(to) {
    this.currentTime = to;
    for (const s of [...this.sources]) {
      if (s.stopAt != null && s.stopAt <= to) {
        this.sources.delete(s);
        s.onended?.();
      }
    }
  }
  /** Knoten (ohne die feste Signalkette), die noch irgendwohin verbunden sind. */
  dangling(fixed) {
    return this.nodes.filter((n) => !fixed.has(n) && n.outs.size > 0);
  }
}
