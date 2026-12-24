// Aussetzen und Gehen: Wer aussetzt, bremst die Runde nicht; zurück → spielt die nächste Runde (bzw. den nächsten Zug) mit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame, golfShot, singleGames, joinAs, ceremonyDone } from './harness.mjs';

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

async function typeNumber(p, digits) {
  await p.waitForSelector('.kit-keys');
  for (const d of digits) await p.click(`.kit-keys button:text-is("${d}")`);
  await p.click('.kit-send');
}

/** Rundenphase des laufenden Spiels am TV (answer | closing | reveal …) und Rundennummer. */
/** Seiten am Testende schließen – auch nach einem Fehler (sonst landen ihre Handys im nächsten Test). */
const closeAfter = (t, pages) => t.after(() => Promise.all(pages.map((p) => p.context().close().catch(() => {}))));

const phase = (tv) => tv.evaluate(() => ({ phase: window.__arena.instance?.phase, index: window.__arena.instance?.index }));

test('Rundenspiel: Ben setzt aus → Runde endet, sobald die drei anderen geantwortet haben; zurück → spielt mit', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  pages.push(tv);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  pages.push(anna);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  pages.push(ben);
  const cleo = await openPhone(browser, server.base, 'Cleo', errors);
  pages.push(cleo);
  const max = await openPhone(browser, server.base, 'Maximilianus', errors);
  pages.push(max);
  await tv.waitForSelector('.slot.filled >> nth=3');
  await startGame(anna, 'Schätzeisen', ['5']);
  await ben.waitForSelector('.kit-keys');

  // Ben: eigenes Menü → „Ich setze aus“ → ruhige Karte
  await ben.click('#self-btn');
  await ben.click('.sheet >> text=Ich setze aus');
  await ben.waitForSelector('.away-page');
  assert.match(await ben.locator('.away-page').textContent(), /Du setzt aus/);
  await tv.waitForSelector('.rs-player.sitout .sitout');
  await shot(tv, 'away-1-tv-rampe');
  await shot(ben, 'away-1-phone-card');

  // Die drei anderen antworten → Runde schließt sofort (Antwortzeit ist 25 s+)
  const t0 = Date.now();
  for (const p of [anna, cleo, max]) await typeNumber(p, '42');
  await tv.waitForFunction(() => ['closing', 'reveal'].includes(window.__arena.instance?.phase), null, { timeout: 5000 });
  assert.ok(Date.now() - t0 < 10_000, 'nicht bis zum Zeitlimit gewartet');
  assert.equal((await phase(tv)).index, 0);
  // Ben bekommt während der Auflösung keine Spielansicht – er bleibt auf seiner Karte
  await tv.waitForFunction(() => window.__arena.instance?.phase === 'reveal');
  assert.equal(await ben.locator('.away-page').count(), 1);

  // Ben ist wieder da → nächste Runde spielt er mit, die Runde wartet auf ihn
  await ben.click('#back');
  await tv.waitForSelector('.rs-player.sitout', { state: 'detached' });
  await tv.waitForFunction(() => window.__arena.instance?.phase === 'answer' && window.__arena.instance?.index === 1, null, { timeout: 20_000 });
  await ben.waitForSelector('.kit-keys');
  for (const p of [anna, cleo, max]) await typeNumber(p, '7');
  await tv.waitForTimeout(1200);
  assert.deepEqual(await phase(tv), { phase: 'answer', index: 1 }, 'wartet jetzt auch auf Ben');
  await typeNumber(ben, '8');
  await tv.waitForFunction(() => ['closing', 'reveal'].includes(window.__arena.instance?.phase), null, { timeout: 5000 });
  assert.deepEqual(errors, []);
});

test('Lobby: Spielleitung stellt einen Platz auf „setzt aus“, er zählt nicht mit (Wer von uns … gesperrt); die Leitung setzt selbst aus → Vertretung leitet', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  pages.push(tv);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  pages.push(anna);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  pages.push(ben);
  const cleo = await openPhone(browser, server.base, 'Cleo', errors);
  pages.push(cleo);
  await tv.waitForSelector('.slot.filled >> nth=2');
  // Anna (Leitung) stellt Cleo auf „setzt aus“ → „Wer von uns …?“ (ab 3) ist gesperrt
  await anna.click('.sitout-card .row:has-text("Cleo") button:text-is("Aussetzen lassen")');
  await cleo.waitForSelector('.away-page');
  await tv.waitForSelector('.slot.sitout .slot-sitout');
  await shot(tv, 'away-2-tv-lobby');
  await anna.waitForSelector('.lobby-card:has-text("Dabei · 2 von 4")');
  await singleGames(anna);
  await anna.waitForSelector('.game-card.locked:has-text("Wer von uns")');
  await shot(anna, 'away-2-phone-leader');
  // Anna setzt selbst aus → Ben leitet vertretungsweise, Annas Handy zeigt die Karte
  await anna.click('#menu-btn');
  await anna.click('.sheet >> text=Ich setze aus');
  await anna.waitForSelector('.away-page');
  await ben.waitForSelector('#me .badge');
  // Cleo ist wieder da (Anna setzt noch aus): zwei Aktive
  await cleo.click('#back');
  await ben.waitForSelector('.lobby-card:has-text("Dabei · 2 von 4")');
  // Anna zurück → Leitung wieder bei Anna
  await anna.click('#back');
  await anna.waitForSelector('#me .badge');
  await ben.waitForSelector('#me .badge', { state: 'detached' });
  await anna.waitForSelector('.lobby-card:has-text("Dabei · 3 von 4")');
  assert.deepEqual(errors, []);
});

test('Abend verlassen: Rückfrage, Platz frei (ohne Punkte) bzw. Punkte bleiben am Namen', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  pages.push(tv);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  pages.push(anna);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  pages.push(ben);
  await tv.waitForSelector('.slot.filled >> nth=1');
  // Ein Spiel mit Punkten: Ben bekommt Platz 1
  await startGame(anna, 'Schätzeisen', ['5']);
  await tv.waitForFunction(() => window.__arena.game === 'estimate');
  await tv.evaluate(() => window.__arena.finishGame([2, 1]));
  await ben.waitForSelector('.result-phone');
  const benPts = await tv.evaluate(() => window.__arena.players.find((p) => p.name === 'Ben').total);
  assert.ok(benPts > 0);
  await ben.click('#self-btn');
  await ben.click('.sheet >> text=Abend verlassen');
  await ben.waitForSelector('.modal:has-text("bleiben unter „Ben“ stehen")');
  await ben.click('.modal button:text-is("Verlassen")');
  await ben.waitForSelector('#name');
  // Platz bleibt getrennt mit Punkten stehen
  await tv.waitForFunction(() => window.__arena.players.find((p) => p.name === 'Ben')?.connected === false);
  // Mit gleichem Namen wieder beitreten → Punkte zurück
  await joinAs(ben, 'Ben');
  await tv.waitForFunction((n) => window.__arena.players.find((p) => p.name === 'Ben')?.connected === true && window.__arena.players.find((p) => p.name === 'Ben').total === n, benPts);
  // Ohne Punkte: Platz wird frei
  await ceremonyDone(tv);
  await anna.click('#next');
  await tv.waitForSelector('.lobby');
  const cleo = await openPhone(browser, server.base, 'Cleo', errors);
  pages.push(cleo);
  await tv.waitForSelector('.slot.filled >> nth=2');
  await cleo.click('#self-btn');
  await cleo.click('.sheet >> text=Abend verlassen');
  await cleo.click('.modal button:text-is("Verlassen")');
  await tv.waitForFunction(() => window.__arena.players.length === 2);
  await cleo.waitForSelector('#name');
  assert.equal(await cleo.inputValue('#name'), '');
  assert.deepEqual(errors, []);
});

/** Aussetzen über das eigene Menü (die Leitung hat es im Leitungs-Menü). */
async function sitOut(p) {
  await p.click((await p.locator('#self-btn').count()) ? '#self-btn' : '#menu-btn');
  await p.click('.sheet >> text=Ich setze aus');
  await p.waitForSelector('.away-page');
}

test('Minigolf: Aussetzen am Zug überspringt sofort mit +1 Schlag; zurück → spielt normal weiter, kein Rest', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  pages.push(tv);
  const phones = {};
  for (const n of ['Anna', 'Ben', 'Cleo']) pages.push(phones[n] = await openPhone(browser, server.base, n, errors));
  await tv.waitForSelector('.slot.filled >> nth=2');
  await startGame(phones.Anna, 'Minigolf', ['3 (kurz)', 'Leicht']);
  await tv.waitForFunction(() => window.__arena.instance?.logic?.current && window.__arena.instance.logic.phase === 'aim', null, { timeout: 20_000 });
  const golf = () => tv.evaluate(() => {
    const g = window.__arena.instance;
    const l = g.logic;
    return { current: l.current, phase: l.phase, hole: l.holeIndex, strokes: l.strokes, inactive: [...l.inactive], waitingFor: g.waitingFor ?? null };
  });
  const seat = (id) => tv.evaluate((x) => window.__arena.players.find((p) => p.id === x).name, id);
  const g0 = await golf();
  const id = g0.current;
  const name = await seat(id);
  const me = phones[name];
  await me.waitForSelector('.golf-ph.aim .pad');
  assert.equal(g0.strokes[id][g0.hole], 0);

  // Am Zug aussetzen: kein Warten auf „Handy entsperren“, Zug geht sofort weiter, +1 Schlag wie beim Zeitablauf
  const t0 = Date.now();
  await sitOut(me);
  await tv.waitForFunction((x) => window.__arena.instance.logic.current !== x, id, { timeout: 5000 });
  assert.ok(Date.now() - t0 < 5000, 'nicht auf die Entsperr-Frist gewartet');
  let g = await golf();
  assert.equal(g.strokes[id][g.hole], 1, '+1 Schlag fürs Aussetzen am Zug');
  assert.ok(g.inactive.includes(id), 'wird übersprungen, solange er aussetzt');
  assert.equal(g.waitingFor, null);

  // Zurück im selben Spiel: wieder in der Reihe, kein Warten, keine Strafe extra
  await me.click('#back');
  await me.waitForSelector('.golf-ph');
  await tv.waitForFunction((x) => !window.__arena.instance.logic.inactive.has(x), id);
  g = await golf();
  assert.equal(g.waitingFor, null, 'kein Warten hängengeblieben');
  assert.equal(g.strokes[id][g.hole], 1, 'Zurückkommen kostet nichts');
  // Die anderen schlagen (schwach), bis er wieder dran ist – dann bekommt er den Zug ganz normal
  for (let k = 0; k < 6; k++) {
    g = await golf();
    if (g.current === id) break;
    const other = phones[await seat(g.current)];
    await other.waitForSelector('.golf-ph.aim .pad', { timeout: 10_000 });
    await golfShot(other, Math.PI / 2, 0.25);
    await tv.waitForFunction((c) => {
      const l = window.__arena.instance.logic;
      return l.phase === 'aim' && l.current !== c;
    }, g.current, { timeout: 15_000 });
  }
  assert.equal((await golf()).current, id, 'wieder am Zug');
  await me.waitForSelector('.golf-ph.aim .pad', { timeout: 5000 });
  assert.equal((await golf()).strokes[id][g.hole], 1);
  await golfShot(me, 0, 0.4);
  await tv.waitForFunction((x) => window.__arena.instance.logic.strokes[x][window.__arena.instance.logic.holeIndex] === 2, id, { timeout: 5000 });
  assert.deepEqual(errors, []);
});

test('Zeitgefühl: Aussetzen bei laufender Uhr → für die Runde raus (wartet nicht), zurück → „Diese Runde ohne dich“, nächste Runde normal', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  pages.push(tv);
  const phones = {};
  for (const n of ['Anna', 'Ben', 'Cleo']) pages.push(phones[n] = await openPhone(browser, server.base, n, errors));
  const { Anna: anna, Ben: ben, Cleo: cleo } = phones;
  await tv.waitForSelector('.slot.filled >> nth=2');
  await startGame(anna, 'Zeitgefühl', ['5']);
  for (const p of [anna, ben, cleo]) await p.waitForSelector('.tm-btn:not(:disabled)', { timeout: 20_000 });
  const benId = await tv.evaluate(() => window.__arena.players.find((p) => p.name === 'Ben').id);
  const tm = () => tv.evaluate((x) => {
    const g = window.__arena.instance;
    return { phase: g.phase, index: g.index, running: g.running.has(x), dropped: g.dropped.has(x), done: g.isDone(x) };
  }, benId);
  // Ben startet seine Uhr und setzt dann aus
  await ben.locator('.tm-btn').dispatchEvent('pointerdown');
  await tv.waitForFunction((x) => window.__arena.instance.running.has(x), benId);
  await sitOut(ben);
  await tv.waitForFunction((x) => window.__arena.instance.dropped.has(x), benId);
  let s = await tm();
  assert.deepEqual([s.running, s.dropped, s.done], [false, true, true], 'raus für diese Runde, zählt als fertig');
  // Zurück noch in derselben Runde: ruhige Karte statt Stoppuhr
  await ben.click('#back');
  await ben.waitForSelector('text=Diese Runde ohne dich');
  assert.equal(await ben.locator('.tm-btn').count(), 0, 'keine Stoppuhr in dieser Runde');
  // Die anderen stoppen → Runde schließt, ohne auf Ben zu warten
  for (const p of [anna, cleo]) await p.locator('.tm-btn').dispatchEvent('pointerdown');
  await anna.waitForTimeout(1200);
  for (const p of [anna, cleo]) await p.locator('.tm-btn').dispatchEvent('pointerdown');
  await tv.waitForFunction(() => ['closing', 'reveal'].includes(window.__arena.instance.phase), null, { timeout: 8000 });
  assert.equal((await tm()).index, 0);
  // Nächste Runde: Ben spielt normal mit, die Runde wartet auf ihn
  await tv.waitForFunction(() => window.__arena.instance.phase === 'answer' && window.__arena.instance.index === 1, null, { timeout: 30_000 });
  s = await tm();
  assert.deepEqual([s.dropped, s.done], [false, false], 'kein Rest aus der Vorrunde');
  await ben.waitForSelector('.tm-btn:not(:disabled)', { timeout: 10_000 });
  for (const p of [anna, cleo]) await p.locator('.tm-btn').dispatchEvent('pointerdown');
  await anna.waitForTimeout(1000);
  for (const p of [anna, cleo]) await p.locator('.tm-btn').dispatchEvent('pointerdown');
  await tv.waitForTimeout(1500);
  assert.equal((await tm()).phase, 'answer', 'wartet jetzt auch auf Ben');
  await ben.locator('.tm-btn').dispatchEvent('pointerdown');
  await ben.waitForTimeout(800);
  await ben.locator('.tm-btn').dispatchEvent('pointerdown');
  await tv.waitForFunction(() => ['closing', 'reveal'].includes(window.__arena.instance.phase), null, { timeout: 8000 });
  assert.deepEqual(errors, []);
});

// ---- N1: Wer aussetzt und damit das Spiel anhält, sieht seine Karte ohne Pausenschleier ----

/** „Bin wieder da“ sichtbar, kein Schleier darüber, und der Knopf bekommt den Tipp (nicht etwas darüber). */
async function backUsable(p) {
  await p.waitForSelector('.away-page #back');
  await p.waitForTimeout(400); // Nachzügler-Nachrichten (paused) abwarten
  assert.equal(await p.locator('#pausebar').count(), 0, 'kein Pausenschleier');
  assert.doesNotMatch(await p.innerText('body'), /Du musst nichts tun/);
  const hit = await p.evaluate(() => {
    const b = document.querySelector('#back').getBoundingClientRect();
    const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return !!top?.closest('#back');
  });
  assert.ok(hit, '„Bin wieder da“ ist antippbar');
}

test('Allein aussetzen hält das Spiel an – „Bin wieder da“ bleibt antippbar, danach geht es weiter', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  pages.push(tv);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  pages.push(anna);
  await tv.waitForSelector('.slot.filled');
  await startGame(anna, 'Zeitgefühl', ['5']);
  await anna.waitForSelector('.tm-btn:not(:disabled)', { timeout: 20_000 });
  await sitOut(anna);
  await tv.waitForFunction(() => window.__arena.pause.includes('players'));
  await backUsable(anna);
  await anna.click('#back');
  await tv.waitForFunction(() => !window.__arena.pause.length);
  await anna.waitForSelector('.tm-btn:not(:disabled)', { timeout: 20_000 });
  assert.deepEqual(errors, []);
});

test('Zu zweit bei Mindestzahl 2 (Stadt-Land-Knall): wer aussetzt, sieht „Bin wieder da“; die andere „Warte auf …“', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  pages.push(tv);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  pages.push(anna);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  pages.push(ben);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Stadt, Land, Knall');
  await tv.waitForFunction(() => window.__arena.game === 'slk' && !window.__arena.intro, null, { timeout: 20_000 });
  await sitOut(ben);
  await tv.waitForFunction(() => window.__arena.pause.includes('players'));
  await backUsable(ben);
  await anna.waitForSelector('#pausebar >> text=/Warte auf Ben \\(setzt aus\\)/');
  await ben.click('#back');
  await tv.waitForFunction(() => !window.__arena.pause.includes('players'));
  await anna.waitForSelector('#pausebar', { state: 'detached' });
  assert.deepEqual(errors, []);
});

test('Party-Mix: alle setzen aus – jede sieht „Bin wieder da“, wer zurückkommt, spielt weiter', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  pages.push(tv);
  await tv.evaluate(() => localStorage.setItem('silvester-arena.rules', JSON.stringify({ at: Date.now(), ids: ['golf', 'tiel', 'kork', 'draw', 'estimate', 'emoji', 'fib', 'confess', 'whowould', 'timing', 'blei', 'slk'] })));
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  pages.push(anna);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  pages.push(ben);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await anna.click('#party-start');
  await tv.waitForSelector('#mix-plan:not([hidden])');
  await tv.keyboard.press('Enter');
  await tv.waitForFunction(() => window.__arena.mode === 'game' && !window.__arena.pause.length, null, { timeout: 20_000 });
  await sitOut(ben);
  await sitOut(anna);
  await tv.waitForFunction(() => window.__arena.pause.includes('players'));
  await backUsable(anna);
  await backUsable(ben);
  // Ben kommt zurück (bei Spielen ab zwei Leuten wartet es danach noch auf Anna – ihre Karte bleibt frei)
  await ben.click('#back');
  await ben.waitForSelector('.away-page', { state: 'detached' });
  await backUsable(anna);
  await anna.click('#back');
  await tv.waitForFunction(() => !window.__arena.pause.includes('players'));
  await anna.waitForSelector('.away-page', { state: 'detached' });
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'game', 'Mix läuft weiter');
  assert.deepEqual(errors, []);
});
