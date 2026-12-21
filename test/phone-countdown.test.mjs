// Handy-Countdown (web/phone/ui.js): steht in der Pause – außer bei Fristen, die am TV weiterlaufen (Review 5-C K8).
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { countdown } from '../web/phone/ui.js';

function withPausedBody(fn) {
  const had = 'document' in globalThis;
  const old = globalThis.document;
  globalThis.document = { body: { classList: { contains: (c) => c === 'is-paused' } } };
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    fn();
  } finally {
    mock.timers.reset();
    if (had) globalThis.document = old;
    else delete globalThis.document;
  }
}

test('Spiel-Countdown steht, solange das Handy „pausiert“ zeigt', () => {
  withPausedBody(() => {
    let left = null;
    const stop = countdown(15_000, 15_000, (ms) => { left = ms; });
    mock.timers.tick(5_000);
    assert.equal(left, 15_000);
    stop();
  });
});

test('Rückfrage zur Spielleitung zählt auch in der Pause weiter (die 15 s laufen am TV)', () => {
  withPausedBody(() => {
    let left = null;
    const stop = countdown(15_000, 15_000, (ms) => { left = ms; }, { pausable: false });
    mock.timers.tick(5_000);
    assert.equal(left, 10_000);
    mock.timers.tick(10_000);
    assert.equal(left, 0);
    stop();
  });
});
