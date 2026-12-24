// Minimale Nachstellungen der Fehler, die der Störungslauf (chaos-kit.mjs) gefunden hat.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer, launch, watchErrors, joinAs, ceremonyDone } from './harness.mjs';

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

async function tvPage(errors, query = '?debug=1&season=off') {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await ctx.newPage();
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/${query}`);
  return tv;
}

async function phone(name, errors) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  watchErrors(p, name, errors);
  await p.goto(`${server.base}/?debug=1`);
  await joinAs(p, name);
  await p.waitForFunction(() => window.__phone?.view === 'lobby');
  return p;
}

const send = (p, data) => p.evaluate((d) => window.__phone.send(d), data);

test('Doppel-Tipp auf „Los geht’s!“ der Regelkarte überspringt nicht zusätzlich die erste Runde', async () => {
  const errors = [];
  const tv = await tvPage(errors);
  const anna = await phone('Anna', errors);
  await send(anna, { type: 'startGame', game: 'estimate', options: { rounds: 5, time: 25 } });
  const go = anna.locator('.rules-phone #go');
  await go.waitFor();
  // zwei schnelle Tipps (wie ein nervöser Daumen)
  await go.evaluate((b) => { b.click(); b.click(); });
  await tv.waitForFunction(() => !window.__arena.intro);
  await tv.waitForTimeout(400);
  assert.equal(await tv.evaluate(() => window.__arena.instance.phase), 'intro', 'Rundeneinleitung von Runde 1 bleibt stehen');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});

test('Zwei schnelle „Überspringen“ auf der Regelkarte (z. B. nachgeschickt nach Funkloch) starten nur das Spiel', async () => {
  const errors = [];
  const tv = await tvPage(errors);
  const anna = await phone('Anna', errors);
  await send(anna, { type: 'startGame', game: 'golf', options: { holes: 3 } });
  await anna.locator('.rules-phone #go').waitFor();
  await anna.evaluate(() => { window.__phone.send({ type: 'skip' }); window.__phone.send({ type: 'skip' }); });
  await tv.waitForFunction(() => !window.__arena.intro);
  await tv.waitForTimeout(400);
  assert.equal(await tv.evaluate(() => window.__arena.instance.stage), 'intro', 'Bahn-Einleitung bleibt stehen');
  // später geht Überspringen wieder
  await tv.waitForTimeout(800);
  await send(anna, { type: 'skip' });
  await tv.waitForFunction(() => window.__arena.instance.stage === 'play');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});

test('TV lädt neu, während ein Handy kurz im Funkloch ist → Handy landet trotzdem in der Lobby (kein Geisterzustand)', async () => {
  const errors = [];
  const tv = await tvPage(errors);
  const anna = await phone('Anna', errors);
  const ben = await phone('Ben', errors);
  await tv.waitForFunction(() => window.__arena.players.filter((p) => p.connected).length === 2);
  await send(anna, { type: 'startGame', game: 'estimate', options: { rounds: 5, time: 25 } });
  await ben.waitForFunction(() => window.__phone.view === 'rules');
  // Ben ist kurz weg (kürzer als die Herzschlag-Erkennung), genau dann startet der TV neu
  const offline = Date.now();
  await ben.context().setOffline(true);
  await tv.reload();
  await tv.waitForFunction(() => window.__arena?.mode === 'lobby');
  await anna.waitForFunction(() => window.__phone.view === 'lobby');
  await tv.waitForTimeout(Math.max(0, 3000 - (Date.now() - offline)));
  await ben.context().setOffline(false);
  // Erwartung: Ben meldet sich wieder an und sieht die Lobby (nicht mehr die Regelkarte des alten Spiels)
  await ben.waitForFunction(() => window.__phone.view === 'lobby', null, { timeout: 15_000 });
  await tv.waitForFunction(() => window.__arena.players.filter((p) => p.connected).length === 2, null, { timeout: 5000 });
  for (const p of [tv, anna, ben]) await p.context().close();
  assert.deepEqual(errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|WebSocket connection/.test(e)), []);
});

test('Doppeltes „Zug überspringen“ beim Minigolf bestraft nicht auch den nächsten Spieler', async () => {
  const errors = [];
  const tv = await tvPage(errors);
  const anna = await phone('Anna', errors);
  const ben = await phone('Ben', errors);
  await tv.waitForFunction(() => window.__arena.players.filter((p) => p.connected).length === 2);
  await send(anna, { type: 'startGame', game: 'golf', options: { holes: 3 } });
  await anna.locator('.rules-phone #go').click();
  await tv.waitForFunction(() => window.__arena.instance?.stage === 'play' && window.__arena.instance.logic.phase === 'aim', null, { timeout: 10_000 });
  const strokes = () => tv.evaluate(() => {
    const l = window.__arena.instance.logic;
    return Object.fromEntries(Object.entries(l.strokes).map(([id, s]) => [id, s[l.holeIndex]]));
  });
  const first = await tv.evaluate(() => window.__arena.instance.logic.current);
  // zweimal kurz hintereinander (Menü zweimal schnell bedient)
  await anna.evaluate(() => { window.__phone.send({ type: 'skip' }); window.__phone.send({ type: 'skip' }); });
  await tv.waitForFunction((id) => window.__arena.instance.logic.current !== id, first);
  await tv.waitForTimeout(500);
  const s = await strokes();
  assert.equal(s[first], 1, 'wer übersprungen wurde: +1');
  const other = Object.keys(s).find((id) => id !== first);
  assert.equal(s[other], 0, 'der Nächste bleibt unbestraft');
  assert.equal(await tv.evaluate(() => window.__arena.instance.logic.current), other, 'der Nächste ist dran');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Doppel-Tipp auf „▶️ Weiter“ in der Pausenleiste setzt fort, statt gleich wieder zu pausieren', async () => {
  const errors = [];
  const tv = await tvPage(errors);
  const anna = await phone('Anna', errors);
  await send(anna, { type: 'startGame', game: 'estimate', options: { rounds: 5, time: 25 } });
  await anna.locator('.rules-phone #go').click();
  await tv.waitForFunction(() => !window.__arena.intro);
  await tv.waitForTimeout(1100);
  await send(anna, { type: 'pause' });
  const go = anna.locator('#pausebar button');
  await go.waitFor();
  await tv.waitForTimeout(900);
  await go.evaluate((b) => { b.click(); b.click(); });
  await tv.waitForTimeout(800);
  assert.deepEqual(await tv.evaluate(() => window.__arena.pause), [], 'Spiel läuft wieder');
  assert.equal(await anna.evaluate(() => window.__phone.paused), false);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});

test('Pause/Weiter doppelt angekommen (Doppeltipp, nachgeschickt nach Funkloch) ändert nichts; schnelles Pause→Weiter geht', async () => {
  const errors = [];
  const tv = await tvPage(errors);
  const anna = await phone('Anna', errors);
  await send(anna, { type: 'startGame', game: 'estimate', options: { rounds: 5, time: 25 } });
  await anna.locator('.rules-phone #go').click();
  await tv.waitForFunction(() => !window.__arena.intro);
  await tv.waitForTimeout(1100);
  // zweimal „Pause“: bleibt pausiert (früher: pausiert und sofort wieder weiter)
  await anna.evaluate(() => { window.__phone.send({ type: 'pause', on: true }); window.__phone.send({ type: 'pause', on: true }); });
  await anna.locator('#pausebar button:not([disabled])').waitFor();
  await tv.waitForTimeout(300);
  assert.deepEqual(await tv.evaluate(() => window.__arena.pause), ['leader']);
  // zweimal „Weiter“: läuft weiter (früher: weiter und sofort wieder Pause)
  await anna.evaluate(() => { window.__phone.send({ type: 'pause', on: false }); window.__phone.send({ type: 'pause', on: false }); });
  await tv.waitForFunction(() => window.__arena.pause.length === 0);
  await tv.waitForTimeout(300);
  assert.deepEqual(await tv.evaluate(() => window.__arena.pause), []);
  assert.equal(await anna.evaluate(() => window.__phone.paused), false);
  // gewollt schnell hintereinander Pause und Weiter wird nicht verschluckt
  await anna.evaluate(() => { window.__phone.send({ type: 'pause', on: true }); window.__phone.send({ type: 'pause', on: false }); });
  await tv.waitForTimeout(300);
  assert.deepEqual(await tv.evaluate(() => window.__arena.pause), []);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});

/** Handy ohne Browser: rohe WebSocket-Verbindung als Spieler, sammelt alle Nachrichten vom TV. */
async function rawPhone(id) {
  const ws = new WebSocket(`${server.base.replace('http', 'ws')}/ws?role=player&id=${id}`);
  const inbox = [];
  ws.on('message', (d) => inbox.push(JSON.parse(String(d))));
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  return { inbox, send: (data) => ws.send(JSON.stringify(data)), close: () => ws.close() };
}

test('Als getrennt markiertes Handy mit noch offenem Socket meldet sich per Herzschlag wieder an (Review A, 1)', async () => {
  const errors = [];
  const tv = await tvPage(errors);
  const zed = await rawPhone('zed-1');
  zed.send({ type: 'join', name: 'Zed' });
  await tv.waitForFunction(() => window.__arena.players.some((p) => p.name === 'Zed' && p.connected));
  // Handy schweigt > 12 s (Tab gedrosselt, Bildschirm kurz aus) – der Socket bleibt offen
  await tv.waitForFunction(() => window.__arena.players.some((p) => p.name === 'Zed' && !p.connected), null, { timeout: 20_000 });
  zed.inbox.length = 0;
  zed.send({ type: 'hb', t: Date.now() });
  await tv.waitForTimeout(500);
  assert.ok(zed.inbox.some((m) => m.type === 'rejoin'), `TV fordert neues Anmelden an (${zed.inbox.map((m) => m.type)})`);
  zed.send({ type: 'join', name: 'Zed' }); // so antwortet das echte Handy auf „rejoin“
  await tv.waitForFunction(() => window.__arena.players.some((p) => p.name === 'Zed' && p.connected));
  // ein verbundener Platz bekommt auf den Herzschlag kein „rejoin“
  zed.inbox.length = 0;
  zed.send({ type: 'hb', t: Date.now() });
  await tv.waitForTimeout(400);
  assert.ok(!zed.inbox.some((m) => m.type === 'rejoin'));
  zed.close();
  assert.deepEqual(errors, []);
  await tv.context().close();
});

test('Party-Mix-Ergebnis ohne verbundenes Handy: OK auf der Fernbedienung beendet den Mix nicht (Review A, 2)', async () => {
  const errors = [];
  const tv = await tvPage(errors);
  const anna = await phone('Anna', errors);
  await send(anna, { type: 'startMix', count: 3 });
  await tv.waitForFunction(() => window.__arena.mode === 'game');
  const plan = await tv.evaluate(() => window.__arena.mixPlan);
  assert.ok(await tv.evaluate(() => window.__arena.finishGame()));
  await tv.waitForFunction(() => window.__arena.mode === 'results');
  await anna.context().close(); // alle Handys weg (gesperrt, draußen)
  await tv.waitForFunction(() => window.__arena.players.every((p) => !p.connected), null, { timeout: 15_000 });
  await tv.keyboard.press('Enter');
  await tv.waitForTimeout(500);
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'results', 'keine Siegerehrung');
  assert.deepEqual(await tv.evaluate(() => window.__arena.mixPlan), plan, 'Mix läuft weiter');
  assert.match(await tv.textContent('#toast'), /Handy entsperren/);
  // kommt jemand zurück, geht es per OK weiter
  const back = await (await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true })).newPage();
  watchErrors(back, 'Anna', errors);
  await back.goto(`${server.base}/?debug=1`);
  await joinAs(back, 'Anna');
  await back.waitForFunction(() => window.__phone?.view === 'results'); // gleicher Name → eigener Platz
  await tv.waitForTimeout(1300); // Doppeldruck-Sperre der Fernbedienung
  await tv.keyboard.press('Enter');
  await tv.waitForFunction(() => window.__arena.mode === 'game');
  assert.deepEqual(errors, []);
  for (const p of [tv, back]) await p.context().close();
});

test('TV-App im Hintergrund pausiert das Spiel, zurück geht es in die normale Pause (Review A, 6)', async () => {
  const errors = [];
  const tv = await tvPage(errors);
  const anna = await phone('Anna', errors);
  await send(anna, { type: 'startGame', game: 'estimate', options: { rounds: 5, time: 25 } });
  await anna.locator('.rules-phone #go').click();
  await tv.waitForFunction(() => !window.__arena.intro);
  // Home-Taste: die Android-App meldet den Hintergrund
  await tv.evaluate(() => window.__arenaBackground(true));
  assert.deepEqual(await tv.evaluate(() => window.__arena.pause), ['background']);
  const clock = await tv.evaluate(() => window.__arena.clock);
  await tv.waitForTimeout(1200);
  assert.equal(await tv.evaluate(() => window.__arena.clock), clock, 'Spieluhr steht');
  await anna.waitForFunction(() => window.__phone.paused);
  assert.match(await anna.textContent('#pausebar'), /Fernseher/);
  // zurück: nicht von selbst weiter, sondern normale Pause der Spielleitung
  await tv.evaluate(() => window.__arenaBackground(false));
  assert.deepEqual(await tv.evaluate(() => window.__arena.pause), ['leader']);
  await tv.waitForTimeout(1300);
  await tv.keyboard.press('Enter');
  await tv.waitForFunction(() => window.__arena.pause.length === 0);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});

test('TV-App im Hintergrund auf der Party-Mix-Ergebnisseite: kein neues Spiel im Hintergrund (Review A, 6)', async () => {
  const errors = [];
  const tv = await tvPage(errors);
  const anna = await phone('Anna', errors);
  await send(anna, { type: 'startMix', count: 3 });
  await tv.waitForFunction(() => window.__arena.mode === 'game');
  assert.ok(await tv.evaluate(() => window.__arena.finishGame()));
  await tv.waitForFunction(() => window.__arena.mode === 'results');
  await tv.evaluate(() => window.__arenaBackground(true));
  assert.equal(await tv.evaluate(() => window.__arena.mixHold), true, 'Mix angehalten');
  await tv.evaluate(() => window.__arenaBackground(false));
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'results');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});

test('Doppeltes „Weiter“ auf dem letzten Mix-Ergebnis überspringt die Siegerehrung nicht (Review F, 1)', async () => {
  const errors = [];
  const tv = await tvPage(errors);
  const anna = await phone('Anna', errors);
  const ben = await phone('Ben', errors);
  await send(anna, { type: 'startMix', count: 3 });
  for (let i = 0; i < 3; i++) {
    await tv.waitForFunction(() => window.__arena.mode === 'game');
    assert.ok(await tv.evaluate(() => window.__arena.finishGame()));
    await tv.waitForFunction(() => window.__arena.mode === 'results');
    await ceremonyDone(tv);
    if (i < 2) await send(anna, { type: 'continue', from: 'results' });
  }
  // Doppeltipp bzw. nachgeschickter Tipp nach einem Funkloch
  await ceremonyDone(tv);
  await send(anna, { type: 'continue', from: 'results' });
  await send(anna, { type: 'continue', from: 'results' });
  await tv.waitForFunction(() => window.__arena.mode === 'finale');
  await tv.waitForTimeout(600);
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'finale', 'Siegerehrung bleibt stehen');
  // auch „Zurück zur Lobby“ bzw. OK direkt nach dem Erscheinen wirkt noch nicht (Sperrzeit)
  await send(anna, { type: 'continue', from: 'finale' });
  await tv.keyboard.press('Enter');
  await tv.waitForTimeout(300);
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'finale');
  // Handy-Knopf: nach dem ersten Tipp gesperrt
  await anna.waitForSelector('.finale-phone #next');
  await tv.waitForFunction(() => window.__arena.mode === 'finale' && document.querySelector('.finale'), null);
  await tv.waitForFunction(() => window.__arena.finaleReady, null, { timeout: 15_000 }); // Podest steht, Sperrzeit vorbei
  assert.equal(await anna.locator('.finale-phone #next').evaluate((b) => { b.click(); b.click(); return b.disabled; }), true);
  await tv.waitForFunction(() => window.__arena.mode === 'lobby');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Bekanntes, als getrennt markiertes Handy bekommt „rejoin“; gleicher Vorname übernimmt → altes Handy erfährt es (Review F, NIT)', async () => {
  const errors = [];
  const tv = await tvPage(errors);
  const max = await rawPhone('max-1');
  max.send({ type: 'join', name: 'Max' });
  await tv.waitForFunction(() => window.__arena.players.some((p) => p.name === 'Max' && p.connected));
  await tv.waitForFunction(() => window.__arena.players.some((p) => p.name === 'Max' && !p.connected), null, { timeout: 20_000 });
  max.inbox.length = 0;
  max.send({ type: 'react', r: 'laugh' }); // irgendeine Nachricht, kein Herzschlag
  await tv.waitForTimeout(400);
  assert.deepEqual(max.inbox.map((m) => m.type === 'view' ? `view:${m.view}` : m.type), ['rejoin'], 'keine Beitrittsseite');
  // zweiter „Max“ mit anderem Handy übernimmt den getrennten Platz
  max.inbox.length = 0;
  const max2 = await rawPhone('max-2');
  max2.send({ type: 'join', name: 'Max' });
  await tv.waitForTimeout(500);
  assert.ok(max.inbox.some((m) => m.type === 'view' && m.view === 'replaced'), 'erstes Handy bekommt „Platz übernommen“');
  max.close();
  max2.close();
  assert.deepEqual(errors, []);
  await tv.context().close();
});
