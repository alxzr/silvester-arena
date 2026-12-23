// UI-Plan 6A/6B: Mitternacht (Ring, Feier mit langen Namen, Handy-Rakete) und die Nebenansichten
// (Einstellungen gruppiert, Übergabe mit Gesicht, Fernbedienungs-Menü, „Abend fortgesetzt“).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, openSettings, openPick, startGame, shot } from './harness.mjs';

let server;
let browser;
before(async () => {
  server = await startServer();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  server?.stop();
});
const closeAll = (pages) => () => Promise.all(pages.map((p) => p.context().close().catch(() => {})));
const LONG = ['Konstantinos', 'Maximilianus', 'Bartholomäus', 'Kunigundchen'];

/** Ring: Ziffernfeld gleich breit, mittig im Ring. */
const ring = (tv) => tv.evaluate(() => {
  const r = document.querySelector('.final-count .ring').getBoundingClientRect();
  const c = document.querySelector('.final-count .count').getBoundingClientRect();
  return { text: document.querySelector('.final-count .count').textContent, w: Math.round(c.width), dx: Math.round(c.left + c.width / 2 - (r.left + r.width / 2)), dy: Math.round(c.top + c.height / 2 - (r.top + r.height / 2)) };
});

test('Mitternacht: „10“ und „1“ gleich breit mittig im Ring, nichts liegt darüber; Feier mit langen Namen in zwei Zeilen; Rakete „unterwegs“', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&silvester=13&final=60&celebrate=12', errors);
  const phones = [];
  for (const n of LONG) phones.push(await openPhone(browser, server.base, n, errors));
  t.after(closeAll([tv, ...phones]));
  await tv.locator('.final-count .count', { hasText: /^10$/ }).waitFor({ timeout: 15_000 });
  await tv.waitForTimeout(400); // Herzschlag (scale) vorbei
  const ten = await ring(tv);
  await tv.locator('.final-count .count', { hasText: /^1$/ }).waitFor({ timeout: 15_000 });
  await tv.waitForTimeout(400);
  const one = await ring(tv);
  assert.equal(ten.w, one.w, 'Ziffernfeld bleibt gleich breit');
  for (const x of [ten, one]) assert.ok(Math.abs(x.dx) <= 2 && Math.abs(x.dy) <= 12, `mittig im Ring: ${JSON.stringify(x)}`);
  assert.equal(await tv.locator('#midnight-text .label.target', { hasText: /bis \d{4}/ }).count(), 1, 'Jahresziel unter dem Ring');
  // Über der Zahl liegt nichts: kein Toast, keine Reaktion, kein Menü
  const top = await tv.evaluate(() => {
    const c = document.querySelector('.final-count .count').getBoundingClientRect();
    const el = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2);
    return el?.closest('#midnight') ? 'midnight' : el?.id || el?.className;
  });
  assert.equal(top, 'midnight');
  assert.equal(await tv.locator('#reactions .react-bubble').count(), 0);

  // Feier: vier lange Namen in zwei Zeilen, kein Name umbrochen, über der Stadt
  await tv.locator('#midnight.celebrate .names').waitFor({ timeout: 5000 });
  await tv.waitForTimeout(2600);
  const names = await tv.evaluate(() => {
    const lines = [...document.querySelectorAll('#midnight-text .names .nl')].map((l) => l.getBoundingClientRect());
    const broken = [...document.querySelectorAll('#midnight-text .names .nm')].filter((n) => n.getClientRects().length > 1).length;
    const bottom = document.querySelector('#midnight-text .names').getBoundingClientRect().bottom;
    return { lines: lines.length, broken, bottom: Math.round(bottom) };
  });
  assert.deepEqual({ lines: names.lines, broken: names.broken }, { lines: 2, broken: 0 });
  assert.ok(names.bottom < 790, `Namen über der Stadt: ${names.bottom}`);

  // Handy: Rakete steigt aus der Taste, Taste sagt „Unterwegs …“ (kein bestätigter Treffer)
  const p = phones[0];
  await p.click('#rocket');
  await p.locator('#rocket.sent .rk-sent', { hasText: 'Unterwegs' }).waitFor();
  assert.equal(await p.locator('#rocket .rk-fly').count(), 1);
  assert.doesNotMatch(await p.locator('.midnight-phone').innerText(), /getroffen|Treffer/i);
  await p.locator('#rocket:not(.sent)').waitFor({ timeout: 3000 });
  assert.deepEqual(errors, []);
});

/** Zeichenfläche: interne Breite und Lage auf dem Bildschirm [x, y, Breite, Höhe]. */
const surface = (tv, id) => tv.evaluate((sel) => {
  const c = document.querySelector(sel);
  const r = c.getBoundingClientRect();
  return { px: c.width, css: [r.x, r.y, r.width, r.height].map(Math.round) };
}, id);

test('Feuerwerk füllt auf jeder Grafikstufe den Bildschirm, auch beim Stufenwechsel mittendrin und auf kleiner Anzeige', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&perf=3&silvester=4&final=60&celebrate=30', errors);
  t.after(closeAll([tv]));
  await tv.locator('#midnight.celebrate').waitFor({ timeout: 15_000 });
  for (const [level, px] of [[3, 960], [2, 1440], [0, 1920], [1, 1920], [3, 960]]) {
    await tv.evaluate((l) => window.__perf.setLevel(l), level);
    await tv.waitForFunction((w) => document.getElementById('midnight-fireworks').width === w, px, { timeout: 5000 });
    assert.deepEqual(await surface(tv, '#midnight-fireworks'), { px, css: [0, 0, 1920, 1080] }, `Stufe ${level}`);
    // Nach dem Wechsel wird weiter über die ganze Breite gezeichnet: Funken im linken und im rechten Viertel
    await tv.evaluate(() => { window.__seen = [false, false]; });
    await tv.waitForFunction(() => {
      const c = document.getElementById('midnight-fireworks');
      const w = c.width >> 2;
      const lit = (x) => c.getContext('2d').getImageData(x, 0, w, c.height).data.some((v, i) => i % 4 === 3 && v > 100);
      window.__seen = [window.__seen[0] || lit(0), window.__seen[1] || lit(c.width - w)];
      return window.__seen.every(Boolean);
    }, null, { timeout: 10_000, polling: 200 });
  }

  // Kleine Anzeige (WebView 960×540): geringere Auflösung schon auf Stufe 0, auch beim Lobby-Feuerwerk
  await tv.setViewportSize({ width: 960, height: 540 });
  await tv.goto(`${server.base}/tv/?debug=1&perf=0&season=on`);
  await tv.waitForFunction(() => document.getElementById('bg-fireworks').width === 960, null, { timeout: 5000 });
  assert.deepEqual((await surface(tv, '#bg-fireworks')).css, [0, 0, 960, 540]);
  assert.deepEqual(errors, []);
});

test('Saisonfrei: kein Countdown; OLED-Abdunklung greift nicht während der Probe', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  t.after(closeAll([tv, anna]));
  await tv.waitForSelector('.slot.filled');
  assert.equal(await tv.evaluate(() => window.__arena.midnight), false);
  const sheet = await openSettings(anna);
  await sheet.locator('.set-switch[data-k="oled"]').click();
  await sheet.locator('[data-a="rehearse"]').click();
  await tv.locator('#midnight:not([hidden]) .mn-probe:not([hidden])').waitFor();
  assert.match(await tv.locator('.mn-probe').innerText(), /PROBE|Probe[^]*Zurück/i);
  assert.equal(await tv.evaluate(() => document.body.classList.contains('dim')), false);
  await tv.keyboard.press('Escape');
  await tv.locator('#midnight').waitFor({ state: 'hidden' });
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'lobby');
  assert.deepEqual(errors, []);
});

test('Einstellungen gruppiert, Wert in der geschlossenen Zeile; Übergabe mit Gesicht, Aussetzende nicht wählbar', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  const cleo = await openPhone(browser, server.base, 'Cleo', errors);
  t.after(closeAll([tv, anna, ben, cleo]));
  await tv.waitForSelector('.slot.filled >> nth=2');
  // Cleo setzt aus
  await cleo.click('#self-btn');
  await cleo.click('.sheet >> text=Ich setze aus');
  await tv.waitForFunction(() => window.__arena.players.length === 3);
  const sheet = await openSettings(anna);
  assert.deepEqual(await sheet.locator('.set-sec h3').allInnerTexts().then((l) => l.map((x) => x.trim().toLowerCase())), ['spielen', 'ton und anzeige', 'verbindung', 'abend']);
  assert.equal(await sheet.locator('.set-pick[data-k="music"] .set-val').innerText(), 'Leise');
  assert.equal(await sheet.locator('.seg[aria-label="Musik"]').isVisible(), false, 'Auswahl erst nach dem Aufklappen');
  await openPick(sheet, 'Musik');
  await sheet.locator('.seg[aria-label="Musik"] button:text-is("Normal")').click();
  await anna.waitForFunction(() => document.querySelector('.set-pick[data-k="music"] .set-val').textContent === 'Normal');
  // Löschen steht ganz unten, Titel und Schließen bleiben beim Scrollen sichtbar
  const order = await sheet.locator('.set-act').evaluateAll((l) => l.map((b) => b.dataset.a));
  assert.deepEqual(order.slice(-3), ['reset', 'evening', 'fame']);
  await sheet.locator('.settings-body').evaluate((el) => el.scrollTo(0, 99_999));
  assert.ok(await sheet.locator('.set-close').isVisible());
  // Übergabe: Gesicht und „An Ben übergeben“, Cleo (setzt aus) fehlt
  await sheet.locator('[data-a="leader"]').click();
  await anna.locator('.modal .hand-to[data-name="Ben"] .face').waitFor();
  assert.match(await anna.locator('.modal .hand-to[data-name="Ben"]').innerText(), /An Ben übergeben/);
  assert.equal(await anna.locator('.modal .hand-to[data-name="Cleo"]').count(), 0);
  assert.deepEqual(errors, []);
});

test('Leitungsmenü: Gruppen getrennt, „Spiel beenden“ nur im Spiel, „Abend beenden“ nie daneben', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  t.after(closeAll([tv, anna, ben]));
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena.game === 'estimate');
  await anna.click('#menu-btn');
  const groups = await anna.locator('.menu-sheet .sheet-group').allInnerTexts();
  assert.deepEqual(groups.map((g) => g.trim().toLowerCase()), ['leitung', 'dieses spiel', 'ich']);
  assert.equal(await anna.locator('.menu-sheet .row-btn', { hasText: 'Abend beenden' }).count(), 0);
  assert.equal(await anna.locator('.menu-sheet .row-btn.danger', { hasText: 'Spiel beenden' }).count(), 1);
  assert.deepEqual(errors, []);
});

test('Fernbedienung: Pfeil am Fokus, Fußzeile mit Wirkung von OK/Zurück; Spielwahl zeigt Position und Haken, Zurück → Menü mit Fokus auf „Spiel wählen“', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  t.after(closeAll([tv, anna, ben]));
  await tv.waitForSelector('.slot.filled >> nth=1');
  await tv.waitForSelector('.remote-tip');
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('#remote-menu .rm-btn.focus .rm-arrow');
  assert.match(await tv.locator('#remote-menu .rm-keys').innerText(), /OK\s+Party-Mix starten[^]*Zurück\s+Menü schließen/);
  await tv.keyboard.press('ArrowDown');
  await tv.waitForSelector('#remote-menu .rm-btn.focus >> text=Spiel wählen');
  await tv.waitForTimeout(1300);
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('.lobby.remote-pick .gp.focus .gp-check');
  assert.match(await tv.locator('.pick-pos').innerText(), /^1 von \d+$/);
  await tv.keyboard.press('ArrowRight');
  await tv.waitForFunction(() => /^2 von/.test(document.querySelector('.pick-pos')?.textContent ?? ''));
  await tv.keyboard.press('Escape');
  await tv.waitForSelector('#remote-menu:not([hidden]) .rm-btn.focus >> text=Spiel wählen');
  // Kein Abschneiden: Menü ganz im Bild
  const box = await tv.locator('#remote-menu .rm-box').boundingBox();
  assert.ok(box.y >= 0 && box.y + box.height <= 1080 && box.x >= 0 && box.x + box.width <= 1920);
  await tv.waitForTimeout(500); // zweites Zurück erst nach der Doppeldruck-Sperre (BACK_ECHO_MS)
  await tv.keyboard.press('Escape');
  await tv.waitForSelector('#remote-menu[hidden]', { state: 'attached' });
  assert.deepEqual(errors, []);
});

test('Abend fortgesetzt: nach Neustart steht der Stand auf dem Plakat, bis ein Spiel startet', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  t.after(closeAll([tv, anna, ben]));
  await tv.waitForSelector('.slot.filled >> nth=1');
  assert.equal(await tv.locator('.poster.restored').count(), 0, 'frischer Abend: kein Hinweis');
  // Neustart mit Plätzen, aber noch ohne Abendpunkte: Hinweis trotzdem, nur ohne Punktezeile
  await tv.waitForTimeout(800);
  await tv.reload();
  await tv.waitForSelector('.poster.restored');
  const bare = await tv.locator('.poster.restored').innerText();
  assert.match(bare, /Stand vom \d{1,2}\.\d{1,2}\., \d{1,2}:\d\d Uhr · 2 Personen/);
  assert.doesNotMatch(bare, /Abendpunkt|Punkte und/);
  await shot(tv, 'restore-no-points');
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena.game === 'estimate');
  await tv.evaluate(() => window.__arena.finishGame());
  await tv.waitForFunction(() => window.__arena.mode === 'results');
  await tv.waitForTimeout(800);
  await tv.reload();
  await tv.waitForSelector('.poster.restored');
  const text = await tv.locator('.poster.restored').innerText();
  assert.match(text, /Weiter geht’s/);
  assert.match(text, /Stand vom \d{1,2}\.\d{1,2}\., \d{1,2}:\d\d Uhr · 2 Personen · \d+ Abendpunkte/);
  assert.match(text, /gemalte Bilder nicht/);
  // Keine Zeile abgeschnitten (Plakat hat Zeilenbegrenzung)
  assert.deepEqual(await tv.locator('.poster.restored p').evaluateAll((ps) => ps.filter((p) => p.scrollHeight > p.clientHeight + 1).map((p) => p.textContent)), []);
  await startGame(anna, 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena.game === 'estimate');
  await tv.evaluate(() => window.__arena.finishGame());
  await tv.waitForFunction(() => window.__arena.mode !== 'game');
  assert.equal(await tv.locator('.poster.restored').count(), 0);
  assert.deepEqual(errors, []);
});
