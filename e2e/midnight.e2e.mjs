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

test('Mitternacht: „10“ und „1“ gleich breit mittig im Ring, nichts liegt darüber; Feier mit euren Figuren und langen Namen auf den Dächern; Rakete „unterwegs“', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&silvester=13&final=60&celebrate=12', errors);
  const phones = [];
  for (const n of LONG) phones.push(await openPhone(browser, server.base, n, errors));
  t.after(closeAll([tv, ...phones]));
  await tv.locator('.final-count .count', { hasText: /^10$/ }).waitFor({ timeout: 15_000 });
  await tv.waitForTimeout(400); // Herzschlag (scale) vorbei
  const ten = await ring(tv);
  await tv.waitForSelector('#midnight.has-crew .crew');
  assert.deepEqual(await crewProblems(tv), [], 'Countdown: Figuren lassen Ring und Zahl frei');
  await shot(tv, 'midnight-crew-countdown');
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

  // Feier: vier Figuren jubeln auf den Dächern, darunter die Namen – nichts davon liegt auf Gruß oder Jahreszahl
  await tv.locator('#midnight.celebrate.has-crew .cr-name >> nth=3').waitFor({ timeout: 5000 });
  await tv.waitForTimeout(2600);
  assert.deepEqual(await tv.locator('.cr-name').allInnerTexts(), LONG);
  assert.equal(await tv.locator('#midnight-text .names').isVisible(), false, 'Namen stehen nur einmal da');
  assert.deepEqual(await crewProblems(tv), []);
  await shot(tv, 'midnight-crew-feier');

  // Handy: Rakete steigt aus der Taste, Taste sagt „Unterwegs …“ (kein bestätigter Treffer)
  const p = phones[0];
  await p.click('#rocket');
  await p.locator('#rocket.sent .rk-sent', { hasText: 'Unterwegs' }).waitFor();
  assert.equal(await p.locator('#rocket .rk-fly').count(), 1);
  assert.doesNotMatch(await p.locator('.midnight-phone').innerText(), /getroffen|Treffer/i);
  await p.locator('#rocket:not(.sent)').waitFor({ timeout: 3000 });
  assert.deepEqual(errors, []);
});

/** Figuren und Namen auf den Dächern: ganz im Bild, richtige Stimmung, frei von Ring, Gruß und Jahreszahl. */
function crewProblems(tv) {
  return tv.evaluate(() => {
    const out = [];
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const party = document.getElementById('midnight').classList.contains('celebrate');
    const texts = [...document.querySelectorAll('#midnight-text .final-count, #midnight-text .label, #midnight-text .count.small, #midnight-text .happy, #midnight-text .year span')].map((el) => el.getBoundingClientRect());
    for (const el of document.querySelectorAll('.cr-fig, .cr-name, .cr-prop')) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = el.matches('.cr-name') ? range.getBoundingClientRect() : el.getBoundingClientRect();
      if (r.left < 0 || r.right > 1920 || r.bottom > 1048) out.push(`${el.className} außerhalb: ${Math.round(r.left)}–${Math.round(r.right)}, unten ${Math.round(r.bottom)}`);
      if (texts.some((t) => hit(t, r))) out.push(`${el.className} liegt auf dem Text`);
    }
    const names = [...document.querySelectorAll('.cr-name')].map((el) => { const g = document.createRange(); g.selectNodeContents(el); return g.getBoundingClientRect(); });
    names.forEach((n, i) => { if (i && hit(names[i - 1], n)) out.push('Namen überlappen'); });
    for (const el of document.querySelectorAll('.cr-joy, .cr-arm')) if (getComputedStyle(el).opacity !== (party ? '1' : '0')) out.push(`falsche Stimmung: ${el.className.baseVal ?? el.className}`);
    for (const el of document.querySelectorAll('.cr-fig')) if (!el.querySelector('.av-art, img')) out.push('Figur ohne Bild');
    return out;
  });
}

/** Gemalter Avatar: ein paar Striche auf leerem Blatt. */
const DRAWN = { strokes: [{ c: '#e8473f', w: 0.08, p: [0.3, 0.4, 0.7, 0.4] }, { c: '#1b1630', w: 0.06, p: [0.3, 0.65, 0.5, 0.75, 0.7, 0.65] }], bg: '#ffd23f' };

for (const n of [0, 1, 2, 3]) {
  test(`Mitternacht mit ${n} Personen, TV-Neustart im Countdown und in der Feier, gesperrte Handys`, async (t) => {
    const errors = [];
    const names = LONG.slice(0, n);
    const tv = await openTv(browser, server.base, '?debug=1&season=on', errors);
    t.after(closeAll([tv]));
    for (const name of names) {
      const p = await openPhone(browser, server.base, name, errors);
      await tv.waitForFunction((x) => window.__arena.players.some((q) => q.name === x), name);
      await p.context().close(); // Handy gesperrt: Die Figur feiert trotzdem mit
    }
    await tv.waitForTimeout(300);
    await tv.goto(`${server.base}/tv/?debug=1&silvester=5&final=14&celebrate=30`);
    await tv.locator('#midnight:not([hidden])').waitFor();
    if (n) await tv.waitForSelector('#midnight.has-crew .crew');
    assert.deepEqual(await crewProblems(tv), []);
    await tv.locator('#midnight.celebrate').waitFor({ timeout: 10_000 });
    await tv.waitForTimeout(1500);
    assert.deepEqual(await tv.locator('.cr-name').allInnerTexts(), names);
    assert.deepEqual(await crewProblems(tv), []);
    // Neustart, wenn schon gefeiert wird
    await tv.goto(`${server.base}/tv/?debug=1&silvester=0.3&final=14&celebrate=6`);
    await tv.locator('#midnight.celebrate').waitFor({ timeout: 10_000 });
    if (n) await tv.waitForSelector('#midnight.has-crew .crew');
    assert.equal(await tv.locator('.cr-roof').count(), n ? 2 : 0, 'ohne Leute keine leeren Dächer');
    await tv.waitForTimeout(1500);
    assert.deepEqual(await crewProblems(tv), []);
    await tv.locator('#midnight').waitFor({ state: 'hidden', timeout: 10_000 });
    assert.equal(await tv.locator('.crew').count(), 0, 'danach aufgeräumt');
    assert.deepEqual(errors, []);
  });
}

test('Mitternacht mitten im Spiel: gemaltes Bild steht auf dem Dach, danach geht es im Spiel weiter', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&silvester=25&final=12&celebrate=7', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  t.after(closeAll([tv, anna, ben]));
  await tv.waitForSelector('.slot.filled >> nth=1');
  await tv.evaluate((a) => { window.__arenaVote.room.players[0].avatar = a; }, DRAWN);
  await startGame(anna, 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena.mode === 'game');
  await tv.waitForSelector('#midnight.has-crew .crew', { timeout: 20_000 });
  assert.ok((await tv.evaluate(() => window.__arena.pause)).includes('midnight'));
  assert.equal(await tv.locator('.cr-fig .cr-up .av-drawn img').count(), 1, 'gemaltes Bild auf dem Stiel');
  await tv.locator('#midnight.celebrate').waitFor({ timeout: 15_000 });
  await tv.waitForTimeout(1500);
  assert.deepEqual(await crewProblems(tv), []);
  await shot(tv, 'midnight-crew-gemalt');
  await tv.locator('#midnight').waitFor({ state: 'hidden', timeout: 10_000 });
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'game');
  assert.deepEqual(errors, []);
});

test('Lassen sich die Figuren nicht zeichnen, laufen Countdown und Feuerwerk weiter und die Namen stehen im Text', async (t) => {
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await ctx.newPage();
  await tv.goto(`${server.base}/tv/?debug=1&season=on`);
  const phones = [];
  for (const n of LONG) phones.push(await openPhone(browser, server.base, n, errors));
  t.after(closeAll([tv, ...phones]));
  await tv.waitForSelector('.slot.filled >> nth=3');
  await tv.waitForTimeout(300);
  await tv.addInitScript(() => { window.Path2D = class { constructor() { throw new Error('kein Path2D'); } }; });
  await tv.goto(`${server.base}/tv/?debug=1&silvester=8&final=60&celebrate=10`);
  await tv.locator('.final-count .count', { hasText: /^3$/ }).waitFor({ timeout: 15_000 });
  assert.equal(await tv.locator('.crew').count(), 0);
  await tv.locator('#midnight.celebrate .names').waitFor({ timeout: 8000 });
  await tv.waitForTimeout(2600);
  const names = await tv.evaluate(() => ({
    lines: document.querySelectorAll('#midnight-text .names .nl').length,
    broken: [...document.querySelectorAll('#midnight-text .names .nm')].filter((n) => n.getClientRects().length > 1).length,
    bottom: document.querySelector('#midnight-text .names').getBoundingClientRect().bottom,
    fireworks: window.__arena.fwIntensity,
  }));
  assert.equal(names.lines, 2);
  assert.equal(names.broken, 0);
  assert.ok(names.bottom < 790, `Namen über der Stadt: ${names.bottom}`);
  assert.ok(names.fireworks > 1, 'Feuerwerk läuft');
  await tv.locator('#midnight').waitFor({ state: 'hidden', timeout: 15_000 });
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
