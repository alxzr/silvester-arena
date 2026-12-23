// Effekte, während der TV im Hintergrund ist (AudioContext angehalten, currentTime steht), dürfen nicht
// eingeplant werden – sonst kommen beim Zurückkehren alle auf einmal (Review A, Befund 5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeAudioContext } from './fake-audio.mjs';

class SuspendableContext extends FakeAudioContext {
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
  resume() { this.state = 'running'; return Promise.resolve(); }
}
let ctx = null;
globalThis.AudioContext = class extends SuspendableContext {
  constructor() { super(); ctx = this; }
};
// Android-WebView der App: Ton darf ohne Geste starten
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Linux; Android 12; wv) Chrome' }, configurable: true });

const { sound, ROLL } = await import('../web/tv/sound.js');
const { audio } = await import('../web/tv/audio.js');

const sources = () => ctx.nodes.filter((n) => n.kind === 'osc' || n.kind === 'buffer').length;

test('Hintergrund: keine Effekte einplanen, danach wieder normal', async () => {
  sound.tick();
  assert.ok(ctx, 'AudioContext angelegt');
  const before = sources();
  assert.ok(before > 0, 'im Vordergrund klingt der Tick');
  audio.setBackground(true);
  await Promise.resolve();
  const duckEvents = audio.chain.duck.gain.events.length;
  for (let i = 0; i < 20; i++) { sound.tick(); sound.bigTick(); }
  assert.equal(sources(), before, 'im Hintergrund nichts angelegt');
  assert.equal(audio.chain.duck.gain.events.length, duckEvents, 'auch kein Absenken der Musik eingeplant');
  audio.setBackground(false);
  await Promise.resolve();
  sound.tick();
  assert.ok(sources() > before, 'zurück im Vordergrund klingt es wieder');
});

test('Rollgeräusch: eine Stimme, wechselt mit dem Untergrund, klingt aus und räumt sich weg', () => {
  const from = ctx.nodes.length;
  const alive = () => [...ctx.sources].filter((n) => n.loop);
  const gain = () => ctx.nodes.filter((n) => n.kind === 'gain').at(-1).gain.events;
  assert.deepEqual(Object.keys(ROLL), ['rasen', 'eis', 'schnee', 'holz'], 'die Namen, die das Minigolf benutzt');
  sound.roll();
  assert.equal(ctx.nodes.length, from, 'ohne rollenden Ball entsteht nichts');
  for (let i = 0; i < 60; i++) {
    ctx.advance(ctx.currentTime + 1 / 60);
    sound.roll('rasen', 0.8);
  }
  assert.equal(ctx.nodes.length, from + 3, 'eine Stimme mit drei Knoten, nicht eine je Bild');
  assert.equal(alive().length, 1);
  const [level, brake] = gain().slice(-2);
  assert.ok(level[1] > 0 && level[1] < 0.15, 'leise');
  assert.deepEqual([brake[0], brake[1]], ['target', 0], 'Notbremse: ohne weitere Aufrufe verstummt es von selbst');
  assert.ok(brake[2] - ctx.currentTime <= 0.3);
  sound.roll('eis', 0.8);
  assert.equal(alive().length, 2, 'Rasen klingt aus, Eis setzt ein');
  ctx.advance(ctx.currentTime + 0.5);
  assert.equal(alive().length, 1);
  audio.setMuted(true);
  sound.roll('eis', 0.8);
  ctx.advance(ctx.currentTime + 0.5);
  assert.equal(alive().length, 0, 'stumm: aus');
  audio.setMuted(false);
  audio.setLevel('fx', 'off');
  sound.roll('eis', 0.8);
  assert.equal(alive().length, 0, 'Effekte aus: aus');
  audio.setLevel('fx', 'normal');
  sound.roll('schnee', 0.5);
  sound.roll();
  ctx.advance(ctx.currentTime + 0.5);
  assert.equal(alive().length, 0);
  assert.ok(ctx.nodes.slice(from).every((n) => !n.outs.size), 'nichts bleibt verbunden');
});

test('Angehaltener AudioContext (Ton noch gesperrt) sammelt keine Effekte an', async () => {
  ctx.state = 'suspended';
  ctx.resume = () => new Promise(() => {}); // Browser verweigert ohne Geste
  const before = sources();
  sound.tick();
  assert.equal(sources(), before);
});
