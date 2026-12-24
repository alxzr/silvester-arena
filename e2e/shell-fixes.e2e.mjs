// Korrekturen an Raum und TV-Hülle (Review 5-A): Mix bei „alle setzen aus“, Leitungs-Bitte beim Gehen,
// Überspringen ohne aktive Plätze, Probe und verspäteter Spielstart, Fernbedienungs-Menü nach der Siegerehrung,
// Warten auf Gegangene, Eingaben Aussetzender, Probe → echte Mitternacht, „Neue Wertung“, Lobby-only-Nachrichten.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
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

const closeAfter = (t, pages) => t.after(() => Promise.all(pages.map((p) => p.context().close().catch(() => {}))));

async function tvPage(pages, errors, { time, query = '?debug=1&season=off' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  if (time) await ctx.clock.install({ time });
  const tv = await ctx.newPage();
  pages.push(tv);
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/${query}`);
  await tv.waitForFunction(() => !!window.__arena);
  return tv;
}

async function phone(pages, name, errors, { time } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  if (time) await ctx.clock.install({ time });
  const p = await ctx.newPage();
  pages.push(p);
  watchErrors(p, name, errors);
  await p.goto(`${server.base}/?debug=1`);
  await joinAs(p, name);
  await p.waitForFunction(() => window.__phone?.view === 'lobby');
  return p;
}

const send = (p, data) => p.evaluate((d) => window.__phone.send(d), data);
const arena = (tv, key) => tv.evaluate((k) => window.__arena[k], key);
const until = (tv, fn, arg, timeout = 12_000) => tv.waitForFunction(fn, arg, { timeout });
const leaders = (tv) => tv.evaluate(() => window.__arena.players.filter((p) => p.leader).map((p) => p.name));

/** Spiel per Nachricht starten und die Regelkarte überspringen. */
async function play(tv, leader, game) {
  await send(leader, { type: 'startGame', game, options: {} });
  await until(tv, () => window.__arena.mode === 'game');
  if (await arena(tv, 'intro')) {
    await tv.waitForTimeout(700); // „Überspringen“ nimmt der TV frühestens nach 0,6 s an
    await send(leader, { type: 'skip' });
    await until(tv, () => !window.__arena.intro);
  }
}

test('Mix-Zwischenstand: alle setzen aus → Plan bleibt, nach „Bin wieder da“ geht der Mix weiter', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvPage(pages, errors);
  const anna = await phone(pages, 'Anna', errors);
  const ben = await phone(pages, 'Ben', errors);
  await send(anna, { type: 'startMix', count: 5 });
  await until(tv, () => window.__arena.mode === 'game');
  const plan = await arena(tv, 'mixPlan');
  assert.equal(plan.length, 5);
  await tv.evaluate(() => window.__arena.finishGame());
  await until(tv, () => window.__arena.mode === 'results');
  await send(anna, { type: 'away', on: true });
  await send(ben, { type: 'away', on: true });
  for (const p of [anna, ben]) await p.waitForFunction(() => window.__phone.view === 'away');
  await tv.waitForTimeout(500);
  assert.deepEqual(await arena(tv, 'mixPlan'), plan, 'Zeichnen streicht nichts');
  assert.doesNotMatch(await tv.locator('#screen').innerText(), /Spiel 1 von 1|Gleich: die große Siegerehrung/);
  await send(ben, { type: 'away', on: false });
  await ben.waitForFunction(() => window.__phone.view === 'results');
  assert.deepEqual(await arena(tv, 'mixPlan'), plan);
  // Anna setzt noch aus → Ben leitet vertretungsweise
  await ceremonyDone(tv);
  await send(ben, { type: 'continue', from: 'results' });
  await until(tv, () => window.__arena.mode === 'game');
  assert.deepEqual(errors, []);
});

test('Gefragte Leitung verlässt den Abend → der Bittende leitet (mit Meldung)', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvPage(pages, errors);
  const anna = await phone(pages, 'Anna', errors);
  const cleo = await phone(pages, 'Cleo', errors);
  const ben = await phone(pages, 'Ben', errors);
  await send(ben, { type: 'askLeader' });
  await until(tv, () => !!window.__arena.leaderAsk);
  await send(anna, { type: 'leave' });
  await until(tv, () => window.__arena.players.length === 2);
  assert.deepEqual(await leaders(tv), ['Ben'], 'nicht Cleo (erster aktiver Platz)');
  await ben.waitForSelector('.phone-toast >> text=/du hast jetzt die Spielleitung/');
  await tv.waitForSelector('#toast.show >> text=/Ben hat jetzt die Spielleitung/');
  await ben.waitForFunction(() => window.__phone.me?.leader === true);
  assert.equal(await cleo.evaluate(() => window.__phone.me.leader), false);
  assert.deepEqual(errors, []);
});

test('Leitung setzt nur aus → Bitte wird sofort als Vertretung gewährt; „Bin wieder da“ holt sie zurück', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvPage(pages, errors);
  const anna = await phone(pages, 'Anna', errors);
  await phone(pages, 'Cleo', errors);
  const ben = await phone(pages, 'Ben', errors);
  await send(anna, { type: 'away', on: true });
  await until(tv, () => window.__arena.players.find((p) => p.name === 'Cleo').leader);
  await send(ben, { type: 'askLeader' });
  await ben.waitForFunction(() => window.__phone.ctl?.standIn === true);
  assert.deepEqual(await leaders(tv), ['Ben']);
  assert.equal(await arena(tv, 'leaderAsk'), null, 'keine Rückfrage an die aussetzende Leitung');
  await ben.waitForSelector('.phone-toast >> text=/Du vertrittst die Spielleitung/');
  await send(anna, { type: 'away', on: false });
  await anna.waitForFunction(() => window.__phone.me?.leader === true);
  assert.deepEqual(await leaders(tv), ['Anna']);
  assert.deepEqual(errors, []);
});

test('Mix-Spiel, alle setzen aus: „Überspringen“ auf dem Pausenschild verwirft den Mix nicht', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvPage(pages, errors);
  const anna = await phone(pages, 'Anna', errors);
  const ben = await phone(pages, 'Ben', errors);
  await send(anna, { type: 'startMix', count: 3 });
  await until(tv, () => window.__arena.mode === 'game');
  const plan = await arena(tv, 'mixPlan');
  await send(anna, { type: 'away', on: true });
  await send(ben, { type: 'away', on: true });
  await until(tv, () => window.__arena.pause.includes('players'));
  await tv.locator('#pause .rm-btn[data-id="skip"].off').waitFor();
  await tv.keyboard.press('ArrowRight'); // Fokus auf „Überspringen“
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('#toast.show >> text=/setzen alle aus/');
  assert.equal(await arena(tv, 'mode'), 'game');
  assert.deepEqual(await arena(tv, 'mixPlan'), plan);
  // auch per Nachricht der (aussetzenden) festen Leitung nicht
  await send(anna, { type: 'abortGame', then: 'next' });
  await tv.waitForTimeout(300);
  assert.equal(await arena(tv, 'mode'), 'game');
  assert.deepEqual(await arena(tv, 'mixPlan'), plan);
  assert.deepEqual(errors, []);
});

test('Probe: verspätet gestartetes Spiel steht danach nicht für immer im Pausengrund „midnight“', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvPage(pages, errors);
  const anna = await phone(pages, 'Anna', errors);
  await send(anna, { type: 'rehearse' });
  await until(tv, () => window.__arena.rehearsal === true);
  await send(anna, { type: 'startGame', game: 'estimate', options: {} });
  await until(tv, () => window.__arena.mode === 'game');
  assert.ok((await arena(tv, 'pause')).includes('midnight'));
  await send(anna, { type: 'rehearse', stop: true });
  await until(tv, () => !window.__arena.midnight);
  await until(tv, () => !window.__arena.pause.includes('midnight'));
  assert.deepEqual(errors, []);
});

test('Fernbedienungs-Menü bleibt nach „Abend beenden → Siegerehrung“ nicht hängen', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvPage(pages, errors);
  const anna = await phone(pages, 'Anna', errors);
  await play(tv, anna, 'estimate');
  await tv.evaluate(() => window.__arena.finishGame());
  await until(tv, () => window.__arena.mode === 'results');
  await ceremonyDone(tv);
  await send(anna, { type: 'continue', from: 'results' });
  await until(tv, () => window.__arena.mode === 'lobby');
  await tv.waitForTimeout(1300); // Doppeldruck-Sperre der Fernbedienung
  await tv.keyboard.press('Enter');
  await tv.locator('#remote-menu:not([hidden])').waitFor();
  await send(anna, { type: 'finale' });
  await until(tv, () => window.__arena.mode === 'finale');
  assert.equal(await arena(tv, 'remote'), false);
  await until(tv, () => window.__arena.finaleReady, null, 20_000);
  await send(anna, { type: 'continue', from: 'finale' });
  await until(tv, () => window.__arena.mode === 'lobby');
  assert.equal(await tv.locator('#remote-menu').isHidden(), true);
  assert.equal(await arena(tv, 'remote'), false);
  assert.deepEqual(errors, []);
});

test('Mix-Zwischenstand wartet nicht auf jemanden, der den Abend verlassen hat', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvPage(pages, errors);
  const anna = await phone(pages, 'Anna', errors);
  const ben = await phone(pages, 'Ben', errors);
  const cleo = await phone(pages, 'Cleo', errors);
  await send(anna, { type: 'startMix', count: 3 });
  await until(tv, () => window.__arena.mode === 'game');
  await tv.evaluate(() => window.__arena.finishGame());
  await until(tv, () => window.__arena.mode === 'results');
  await send(cleo, { type: 'leave' }); // Cleo hat Punkte → Platz bleibt getrennt stehen
  await until(tv, () => window.__arena.players.find((p) => p.name === 'Cleo')?.connected === false);
  await ben.waitForFunction(() => window.__phone.view === 'results' && window.__phone.data.away?.length === 1);
  assert.deepEqual(await ben.evaluate(() => window.__phone.data.mix.waiting), []);
  assert.doesNotMatch(await tv.locator('#screen').innerText(), /warte auf Cleo/i);
  assert.deepEqual(errors, []);
});

test('Eingaben eines aussetzenden Platzes erreichen das Spiel nicht', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvPage(pages, errors);
  const anna = await phone(pages, 'Anna', errors);
  const ben = await phone(pages, 'Ben', errors);
  await play(tv, anna, 'estimate');
  await tv.evaluate(() => {
    const g = window.__arena.instance;
    const orig = g.onMessage.bind(g);
    window.__got = [];
    g.onMessage = (id, m) => { window.__got.push(id); return orig(id, m); };
  });
  await send(ben, { type: 'away', on: true });
  await ben.waitForFunction(() => window.__phone.view === 'away');
  await send(ben, { type: 'game', action: 'answer', value: 42 });
  await send(anna, { type: 'game', action: 'answer', value: 7 });
  await until(tv, () => window.__got.length > 0);
  await tv.waitForTimeout(300);
  const ids = await tv.evaluate(() => window.__got);
  const benId = await tv.evaluate(() => window.__arena.shellPlayers[1]);
  assert.ok(!ids.includes(benId), `Ben (${benId}) darf nichts schicken: ${ids}`);
  assert.deepEqual(errors, []);
});

test('Echte Mitternacht löst die Probe in der Feier ab → Feuerwerk ruht im Countdown', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const year = new Date().getFullYear();
  const time = new Date(year, 11, 31, 23, 58, 32);
  const tv = await tvPage(pages, errors, { time, query: '?debug=1' });
  const anna = await phone(pages, 'Anna', errors, { time });
  await send(anna, { type: 'rehearse' });
  await until(tv, () => window.__arena.rehearsal === true);
  await until(tv, () => window.__arena.midnight === 'celebrate' && window.__arena.rehearsal, null, 30_000);
  assert.ok((await arena(tv, 'fwIntensity')) > 1, 'Probe feiert');
  await until(tv, () => window.__arena.midnight === 'final' && !window.__arena.rehearsal, null, 30_000);
  assert.equal(await arena(tv, 'fwIntensity'), 0, 'im echten Countdown kein volles Feuerwerk');
  assert.deepEqual(errors, []);
});

test('„Neue Wertung“ setzt „heute gespielt“ zurück; Begriffe und WLAN nur in der Lobby änderbar', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvPage(pages, errors);
  const anna = await phone(pages, 'Anna', errors);
  await send(anna, { type: 'addWords', words: ['Sektkorken', 'Bleigießen'] });
  await anna.waitForFunction(() => window.__phone.data.customCount === 2);
  await play(tv, anna, 'estimate');
  // mitten im Spiel: abgelehnt
  await send(anna, { type: 'dropWord', word: 'Sektkorken' });
  await send(anna, { type: 'clearWords' });
  await send(anna, { type: 'setWifi', ssid: 'Gast', pass: 'geheim123' });
  await tv.evaluate(() => window.__arena.finishGame());
  await until(tv, () => window.__arena.mode === 'results');
  await ceremonyDone(tv);
  await send(anna, { type: 'continue', from: 'results' });
  await anna.waitForFunction(() => window.__phone.view === 'lobby');
  const lobby = await anna.evaluate(() => window.__phone.data);
  assert.equal(lobby.customCount, 2, 'Begriffe unverändert');
  assert.equal(lobby.wifiSsid, '', 'WLAN unverändert');
  assert.equal(lobby.games.find((g) => g.id === 'estimate').played, 1);
  await send(anna, { type: 'resetTotals' });
  await anna.waitForFunction(() => window.__phone.data.games.find((g) => g.id === 'estimate').played === 0);
  // in der Lobby geht es
  await send(anna, { type: 'dropWord', word: 'Sektkorken' });
  await anna.waitForFunction(() => window.__phone.data.customCount === 1);
  assert.deepEqual(errors, []);
});
