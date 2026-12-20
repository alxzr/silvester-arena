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

const { sound } = await import('../web/tv/sound.js');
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

test('Angehaltener AudioContext (Ton noch gesperrt) sammelt keine Effekte an', async () => {
  ctx.state = 'suspended';
  ctx.resume = () => new Promise(() => {}); // Browser verweigert ohne Geste
  const before = sources();
  sound.tick();
  assert.equal(sources(), before);
});
