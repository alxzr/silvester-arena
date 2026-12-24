// Party-Mix unter Störungen: Spielerzahl ändert sich (4→2→1→3), Ersatzspiele aus der Auswahl,
// Abbruch in der Pause, Mitternacht mitten im Mix (Silvester-Modus an und aus).
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, watchErrors, joinAs, ceremonyDone } from './harness.mjs';
import { GAMES } from '../web/games/tv-registry.js';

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
// Bricht ein Test ab, bleiben sonst sein TV und seine Handys offen: Der alte TV verdrängt den neuen am Server
// (beide wollen Host sein) und die alten Handys belegen Plätze – die folgenden Tests scheitern dann nur als Folge.
const open = new Set();
afterEach(async () => {
  for (const ctx of open) await ctx.close().catch(() => {});
  open.clear();
});

const fits = (id, n) => {
  const g = GAMES.find((x) => x.id === id);
  return n >= g.minPlayers && n <= g.maxPlayers;
};

async function tvPage(query, errors, { time, season } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  open.add(ctx);
  if (time) await ctx.clock.install({ time });
  if (season) await ctx.addInitScript((mode) => { if (!sessionStorage.getItem('init')) { sessionStorage.setItem('init', '1'); localStorage.setItem('arena.season', mode); } }, season);
  const tv = await ctx.newPage();
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/${query}`);
  return tv;
}

async function phone(name, errors, { time } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  open.add(ctx);
  if (time) await ctx.clock.install({ time });
  const p = await ctx.newPage();
  watchErrors(p, name, errors);
  await p.goto(`${server.base}/?debug=1`);
  await joinAs(p, name);
  await p.waitForFunction(() => window.__phone?.view === 'lobby' || window.__phone?.view === 'results' || window.__phone?.view === 'spectate');
  return p;
}

const send = (p, data) => p.evaluate((d) => window.__phone.send(d), data);
const arena = (tv) => tv.evaluate(() => {
  const a = window.__arena;
  return { mode: a.mode, game: a.game, plan: a.mixPlan, booked: a.booked, pause: a.pause, mixHold: a.mixHold, players: a.players, music: a.music.want };
});
const online = (tv, n) => tv.waitForFunction((k) => window.__arena.players.filter((p) => p.connected).length === k, n, { timeout: 20_000 });
const inGame = (tv) => tv.waitForFunction(() => window.__arena.mode === 'game', null, { timeout: 10_000 });
const view = (p, v) => p.waitForFunction((x) => window.__phone?.view === x, v, { timeout: 12_000 });

test('Party-Mix: Spielerzahl 4→2→1→3 – nur passende Spiele aus der Auswahl, Wertung je Spiel genau einmal', async () => {
  const errors = [];
  const tv = await tvPage('?debug=1&season=off', errors);
  const names = ['Anna', 'Ben', 'Cem', 'Dora'];
  const ph = {};
  for (const n of names) ph[n] = await phone(n, errors);
  await online(tv, 4);
  // Auswahl: nur Schätzeisen (1–4), Wer von uns (≥3) und Stadt, Land, Knall (≥2)
  const pick = ['estimate', 'whowould', 'slk'];
  for (const g of GAMES) if (!pick.includes(g.id)) await send(ph.Anna, { type: 'mixPick', game: g.id, on: false });
  await ph.Anna.waitForFunction((k) => window.__phone.data.mix?.filter((m) => m.on).length === k, pick.length);
  // Die letzten beiden lassen sich nicht abwählen (mindestens zwei bleiben)
  await send(ph.Anna, { type: 'mixPick', game: 'estimate', on: false });
  await send(ph.Anna, { type: 'mixPick', game: 'slk', on: false });
  await ph.Anna.waitForTimeout(300);
  assert.equal((await ph.Anna.evaluate(() => window.__phone.data.mix.filter((m) => m.on).length)), 2, 'nur eins abwählbar');
  await send(ph.Anna, { type: 'mixPick', game: 'estimate', on: true });
  await ph.Anna.waitForFunction(() => window.__phone.data.mix.filter((m) => m.on).length === 3);

  await send(ph.Anna, { type: 'startMix', count: 7 });
  await inGame(tv);
  const played = [];
  let booked = 0;
  let a = await arena(tv);
  assert.ok(a.plan.every((id) => pick.includes(id)), `Plan nur aus der Auswahl: ${a.plan}`);

  // Ein Mix-Spiel zu Ende bringen und mit der Spielleitung weiter
  const nextGame = async (count) => {
    a = await arena(tv);
    assert.equal(a.mode, 'game');
    played.push(a.game);
    assert.ok(pick.includes(a.game), `${a.game} war abgewählt`);
    assert.ok(fits(a.game, count), `${a.game} passt nicht zu ${count} Spielern`);
    assert.ok(await tv.evaluate(() => window.__arena.finishGame()));
    booked++;
    await tv.waitForFunction(() => window.__arena.mode === 'results');
    a = await arena(tv);
    assert.equal(a.booked, booked, 'Wertung genau einmal gebucht');
    for (const p of a.players) assert.ok(Number.isFinite(p.total), `${p.name}: ${p.total}`);
    assert.ok(a.plan.every((id) => pick.includes(id)), `Ersatz nur aus der Auswahl: ${a.plan}`);
  };

  // 4 Spieler: Spiel 1; während des Spiels gehen Cem und Dora
  await ph.Cem.context().close();
  await ph.Dora.context().close();
  await online(tv, 2);
  await nextGame(4);
  await view(ph.Anna, 'results');
  // Spielleitung wechselt auf der Ergebnisseite: Ben macht weiter
  const benSeat = a.players.find((p) => p.name === 'Ben').id;
  await send(ph.Anna, { type: 'setLeader', seat: benSeat });
  await ph.Ben.waitForFunction(() => window.__phone.me?.leader === true);
  assert.equal(await ph.Anna.evaluate(() => window.__phone.me.leader), false);
  await send(ph.Anna, { type: 'continue' }); // nicht mehr Spielleitung → wirkungslos
  await ph.Anna.waitForTimeout(300);
  assert.equal((await arena(tv)).mode, 'results');
  await ceremonyDone(tv);
  await send(ph.Ben, { type: 'continue' });
  await inGame(tv);
  // 2 Spieler: Wer von uns (≥3) darf nicht kommen; Ben (Spielleitung) geht mitten im Spiel → Anna vertritt
  await ph.Ben.context().close();
  await online(tv, 1);
  await ph.Anna.waitForFunction(() => window.__phone.me?.leader === true, null, { timeout: 10_000 });
  await nextGame(2);
  await ceremonyDone(tv);
  await send(ph.Anna, { type: 'continue' });
  await inGame(tv);
  // 1 Spieler: nur noch Schätzeisen
  a = await arena(tv);
  assert.equal(a.game, 'estimate', `allein passt nur Schätzeisen, nicht ${a.game}`);
  // Cem und Dora kommen mit neuem Handy zurück (gleiche Namen → alte Plätze samt Punkten)
  ph.Cem = await phone('Cem', errors);
  ph.Dora = await phone('Dora', errors);
  await online(tv, 3);
  await view(ph.Cem, 'spectate');
  await nextGame(1);
  for (const n of ['Anna', 'Cem', 'Dora']) await view(ph[n], 'results');
  await ceremonyDone(tv);
  await send(ph.Anna, { type: 'continue' });
  await inGame(tv);
  // 3 Spieler: alles aus der Auswahl passt wieder; die restlichen Spiele bis zur Siegerehrung
  for (;;) {
    await nextGame(3);
    await ceremonyDone(tv);
    await send(ph.Anna, { type: 'continue' });
    await tv.waitForFunction(() => ['game', 'finale'].includes(window.__arena.mode));
    if ((await arena(tv)).mode === 'finale') break;
  }
  assert.ok(played.length <= 7, `höchstens 7 Spiele: ${played}`);
  for (const n of ['Anna', 'Cem', 'Dora']) await view(ph[n], 'finale');
  assert.equal((await arena(tv)).music, 'podium');
  await tv.waitForFunction(() => window.__arena.finaleReady, null, { timeout: 15_000 }); // Sperrzeit gegen Doppeltipp
  await send(ph.Anna, { type: 'continue' });
  for (const n of ['Anna', 'Cem', 'Dora']) await view(ph[n], 'lobby');
  // Abgewählte Spiele bleiben auch nach dem Mix abgewählt
  const mix = await ph.Anna.evaluate(() => window.__phone.data.mix);
  assert.deepEqual(mix.filter((m) => m.on).map((m) => m.id).sort(), [...pick].sort());
  assert.deepEqual(errors, []);
  for (const p of [tv, ph.Anna, ph.Cem, ph.Dora]) await p.context().close();
});

test('Party-Mix: Abbruch in der Pause → Lobby ohne Pausenreste, keine Wertung, Mix vorbei', async () => {
  const errors = [];
  const tv = await tvPage('?debug=1&season=off', errors);
  const anna = await phone('Anna', errors);
  const ben = await phone('Ben', errors);
  await online(tv, 2);
  await send(anna, { type: 'startMix', count: 3 });
  await inGame(tv);
  // Erst der Spielplan (5 s nach dem Mix-Start), dann die Regelkarte: je ein Druck der Spielleitung
  await tv.waitForFunction(() => window.__arena.pause.includes('plan'));
  await send(anna, { type: 'skip' }); // Spielplan weg – sofort, nicht erst nach Ablauf der 5 s
  await tv.waitForFunction(() => !window.__arena.pause.includes('plan'), null, { timeout: 1500 });
  assert.equal(await tv.evaluate(() => window.__arena.intro), true, 'Regelkarte kommt nach dem Spielplan normal');
  await tv.waitForTimeout(700); // Doppeltipp-Sperre (0,6 s): ein Druck überspringt nur einen Schritt
  await send(anna, { type: 'skip' }); // Regelkarte weg
  await tv.waitForFunction(() => !window.__arena.intro);
  await send(anna, { type: 'pause' });
  await tv.waitForFunction(() => window.__arena.pause.includes('leader'));
  await ben.waitForFunction(() => window.__phone.paused);
  await send(anna, { type: 'abortGame' });
  await tv.waitForFunction(() => window.__arena.mode === 'lobby');
  const a = await arena(tv);
  assert.equal(a.plan, null, 'Mix beendet');
  assert.equal(a.booked, 0, 'keine Wertung');
  assert.equal(a.music, 'lobby');
  assert.equal(await tv.locator('#pause').isHidden(), true, 'kein Pausen-Overlay');
  for (const p of [anna, ben]) {
    await view(p, 'lobby');
    assert.equal(await p.evaluate(() => window.__phone.paused), false, 'keine Pausenleiste in der Lobby');
  }
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Party-Mix: Mitternacht auf der Ergebnisseite (Silvester an) – Mix hält an, danach weiter per Spielleitung', async () => {
  const errors = [];
  // Mitternacht in 14 s, Countdown-Overlay die letzten 6 s, Feier 4 s
  const tv = await tvPage('?debug=1&silvester=14&final=6&celebrate=4', errors);
  const anna = await phone('Anna', errors);
  const ben = await phone('Ben', errors);
  await online(tv, 2);
  await send(anna, { type: 'startMix', count: 3 });
  await inGame(tv);
  assert.ok(await tv.evaluate(() => window.__arena.finishGame()));
  await tv.waitForFunction(() => window.__arena.mode === 'results');
  // Countdown: Handys zeigen Mitternacht, Mix startet nichts Neues
  await view(anna, 'midnight');
  assert.equal((await arena(tv)).music, 'countdown');
  await tv.waitForFunction(() => window.__arena.midnight === 'celebrate', null, { timeout: 15_000 });
  await tv.waitForFunction(() => window.__arena.midnight === false, null, { timeout: 15_000 });
  let a = await arena(tv);
  assert.equal(a.mode, 'results', 'kein neues Spiel während/direkt nach Mitternacht');
  assert.equal(a.mixHold, true, 'Mix angehalten');
  assert.equal(a.booked, 1);
  for (const p of [anna, ben]) await view(p, 'results');
  await anna.waitForSelector('#mixcount >> text=pausiert');
  await ceremonyDone(tv);
  await send(anna, { type: 'continue' });
  await inGame(tv);
  a = await arena(tv);
  assert.equal(a.pause.length, 0, 'neues Spiel läuft ohne Pause');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Party-Mix: Mitternacht mitten im Spiel (Silvester an) pausiert, „Frohes Neues“-Pause, Mix geht danach weiter', async () => {
  const errors = [];
  const tv = await tvPage('?debug=1&silvester=10&final=5&celebrate=3', errors);
  const anna = await phone('Anna', errors);
  const ben = await phone('Ben', errors);
  await online(tv, 2);
  await send(anna, { type: 'startMix', count: 3 });
  await inGame(tv);
  await tv.waitForFunction(() => window.__arena.pause.includes('midnight'), null, { timeout: 12_000 });
  const c1 = await tv.evaluate(() => window.__arena.clock);
  await view(ben, 'midnight');
  await tv.waitForTimeout(700);
  assert.equal(await tv.evaluate(() => window.__arena.clock), c1, 'Spieluhr steht um Mitternacht');
  await tv.waitForFunction(() => window.__arena.midnight === false && window.__arena.pause.includes('leader'), null, { timeout: 15_000 });
  for (const p of [anna, ben]) await p.waitForFunction(() => window.__phone.view !== 'midnight' && window.__phone.paused, null, { timeout: 8000 });
  await send(anna, { type: 'pause' });
  await tv.waitForFunction(() => window.__arena.pause.length === 0);
  assert.ok(await tv.evaluate(() => window.__arena.finishGame()));
  await tv.waitForFunction(() => window.__arena.mode === 'results');
  const a = await arena(tv);
  assert.equal(a.mixHold, false, 'nach Mitternacht beendetes Spiel → Mix läuft normal weiter');
  assert.equal(a.booked, 1);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Party-Mix: Silvester-Modus aus – Mitternacht ändert nichts am Mix', async () => {
  const errors = [];
  const year = new Date().getFullYear();
  const t0 = new Date(year, 11, 31, 23, 59, 52);
  const tv = await tvPage('?debug=1', errors, { time: t0, season: 'off' });
  const anna = await phone('Anna', errors, { time: t0 });
  const ben = await phone('Ben', errors, { time: t0 });
  await online(tv, 2);
  await send(anna, { type: 'startMix', count: 3 });
  await inGame(tv);
  const plan = (await arena(tv)).plan;
  await tv.waitForFunction(() => new Date().getMonth() === 0, null, { timeout: 20_000, polling: 250 });
  await tv.waitForTimeout(1000);
  const a = await arena(tv);
  assert.equal(a.mode, 'game');
  assert.ok(!a.pause.includes('midnight') && !a.pause.includes('leader'), `keine Mitternachtspause: ${a.pause}`);
  assert.deepEqual(a.plan, plan);
  assert.ok(await tv.evaluate(() => window.__arena.finishGame()));
  await tv.waitForFunction(() => window.__arena.mode === 'results');
  assert.equal((await arena(tv)).mixHold, false);
  for (const p of [anna, ben]) {
    await view(p, 'results');
    assert.equal(await p.evaluate(() => document.querySelector('.midnight-phone')), null);
  }
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});
