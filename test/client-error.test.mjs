// Fehlermeldungen vom Handy an den TV (web/phone/report.js, Anzeige in web/tv/debug.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorReporter, browserLabel, MAX_REPORTS, GAP_MS } from '../web/phone/report.js';
import { clientErrorLine } from '../web/tv/debug.js';

test('Browser-Kurzform aus dem User-Agent', () => {
  assert.equal(browserLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 15_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.2 Mobile/15E148 Safari/604.1'), 'iOS 15.2');
  assert.equal(browserLabel('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'), 'Chrome 120');
  assert.equal(browserLabel('Mozilla/5.0 (Linux; Android 11; SM-A515F) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/14.0 Chrome/87.0.4280.141 Mobile Safari/537.36'), 'Samsung Internet 14 / Chrome 87');
  assert.equal(browserLabel('Mozilla/5.0 (Android 12; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0'), 'Firefox 128');
});

test('meldet gedrosselt, ohne Wiederholungen und höchstens MAX_REPORTS-mal', () => {
  const sent = [];
  let t = 0;
  const report = errorReporter((m) => sent.push(m), { now: () => t, browser: 'iOS 15.2' });
  assert.equal(report(new TypeError('Object.hasOwn is not a function'), 'Ansicht'), true);
  assert.deepEqual(sent[0], { type: 'clientError', message: 'TypeError: Object.hasOwn is not a function', where: 'Ansicht', browser: 'iOS 15.2' });
  assert.equal(report(new Error('zweiter'), 'Fehler'), false, 'zu schnell nach dem ersten');
  t += GAP_MS;
  assert.equal(report(new TypeError('Object.hasOwn is not a function'), 'Ansicht'), false, 'gleiche Meldung nur einmal');
  for (let i = 0; i < 10; i++) { t += GAP_MS; report(`Fehler ${i}`, 'Promise'); }
  assert.equal(sent.length, MAX_REPORTS);
  assert.ok(sent.every((m) => m.message.length <= 300));
});

test('harmlose Browser-Meldungen werden nicht gemeldet', () => {
  const sent = [];
  const report = errorReporter((m) => sent.push(m), { now: () => 0 });
  assert.equal(report('ResizeObserver loop completed with undelivered notifications.', 'Fehler'), false);
  assert.equal(report('Script error.', 'Fehler'), false);
  assert.equal(sent.length, 0);
});

test('Melden wirft nie, auch wenn Senden scheitert', () => {
  const report = errorReporter(() => { throw new Error('offline'); });
  assert.equal(report(new Error('x')), false);
  assert.equal(report(null), false);
});

test('install hängt sich an error und unhandledrejection', () => {
  const sent = [];
  const handlers = {};
  const report = errorReporter((m) => sent.push(m), { now: () => 0 });
  report.install({ addEventListener: (k, fn) => { handlers[k] = fn; } });
  handlers.unhandledrejection({ reason: new Error('weg') });
  assert.equal(sent[0].where, 'Promise');
});

test('TV-Zeile im Debug-Overlay: Name, Browser, gekürzt und ohne HTML-Wirkung', () => {
  const line = clientErrorLine('Maximilianus', { message: 'x'.repeat(500), where: 'Ansicht', browser: '<b>iOS 15</b>' });
  assert.match(line, /^Handy Maximilianus \(<b>iOS 15<\/b>\) Ansicht: x+…?$/);
  assert.ok(line.length < 420);
  assert.equal(clientErrorLine('Anna', { message: 42 }), 'Handy Anna (?): 42');
});

test('TV-Fehlerprotokoll: Grenze je Absender, Handy-Meldungen verdrängen keine TV-Fehler (Review 5-C K5)', async () => {
  const { logError, logClientError, errorLog } = await import('../web/tv/debug.js');
  const warn = console.warn;
  const error = console.error;
  console.warn = () => {};
  console.error = () => {};
  try {
    logError(new Error('TV kaputt'), 'Test');
    const t0 = 1_000_000;
    // Ein Gerät flutet: höchstens eine Meldung je Sekunde von ihm
    let taken = 0;
    for (let i = 0; i < 100; i++) if (logClientError('Bot', { message: `x${i}` }, 'dev-bot', t0 + i * 100)) taken++;
    assert.equal(taken, 10);
    // … sperrt aber ein anderes Handy nicht aus
    assert.equal(logClientError('Anna', { message: 'echt' }, 'dev-anna', t0 + 50), true);
    for (let i = 0; i < 50; i++) logClientError(`Gast ${i}`, { message: 'y' }, `dev-${i}`, t0 + 20_000 + i);
    const log = errorLog();
    assert.ok(log.tv.some((l) => l.includes('TV kaputt')), 'TV-Fehler bleibt');
    assert.ok(log.phones.length <= 20);
  } finally {
    console.warn = warn;
    console.error = error;
  }
});
