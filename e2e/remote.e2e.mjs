// Fernbedienung als Notfall-Spielleitung: Lobby-Menü, Spielwahl per Steuerkreuz, Pausenschild mit
// „Weiter · Überspringen · Spiel beenden“ – alles ohne das Handy der Spielleitung.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot } from './harness.mjs';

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

const LOCK = 1300; // Doppeldruck-Sperre der Fernbedienung (1,2 s)
const arena = (tv, key) => tv.evaluate((k) => window.__arena[k], key);
async function ok(tv) {
  await tv.waitForTimeout(LOCK);
  await tv.keyboard.press('Enter');
}
/** Spielwahl: mit Pfeil rechts bis zum Zettel des Spiels. */
async function pickGame(tv, id) {
  for (let i = 0; i < 14; i++) {
    if (await tv.locator(`.lobby.remote-pick .gp.focus[data-id="${id}"]`).count()) return;
    await tv.keyboard.press('ArrowRight');
    await tv.waitForTimeout(80);
  }
  throw new Error(`${id} nicht erreicht`);
}

// Auch nach einem Fehlschlag schließen: ein übrig gebliebener TV nähme dem nächsten Test den Host-Platz weg
const closeAll = (pages) => () => Promise.all(pages.map((p) => p.context().close().catch(() => {})));

test('Fernbedienung: Spiel wählen, starten, pausieren, überspringen, beenden – ohne Handy der Spielleitung', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  t.after(closeAll([tv, anna, ben]));
  await tv.waitForSelector('.slot.filled >> nth=1');
  await tv.waitForSelector('.remote-tip');
  // OK öffnet das Menü, Zurück schließt es
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('#remote-menu:not([hidden]) .rm-btn.focus >> text=Party-Mix starten');
  await tv.keyboard.press('Escape');
  await tv.waitForSelector('#remote-menu[hidden]', { state: 'attached' });
  // Spiel wählen: Fokus über die Spiel-Zettel, die Handys sehen die Auswahl
  await ok(tv);
  await tv.keyboard.press('ArrowDown');
  await tv.waitForSelector('#remote-menu .rm-btn.focus >> text=Spiel wählen');
  await ok(tv);
  await tv.waitForSelector('.lobby.remote-pick .gp.focus');
  await pickGame(tv, 'estimate');
  await tv.waitForSelector('.poster h2:text-is("Schätzeisen")');
  // Zurück ins Menü und wieder „Spiel wählen“: die Spielwahl steht wieder auf Schätzeisen, nicht auf dem ersten Spiel
  await tv.keyboard.press('Escape');
  await tv.waitForSelector('#remote-menu:not([hidden]) .rm-btn.focus >> text=Spiel wählen');
  assert.equal(await tv.locator('.lobby.remote-pick').count(), 0, 'Spielwahl ist zu');
  await ok(tv);
  await tv.waitForSelector('.lobby.remote-pick .gp.focus[data-id="estimate"]');
  await ben.waitForSelector('.wait-card.picking h2:text-is("Schätzeisen")');
  await shot(tv, 'remote-1-pick');
  await ok(tv);
  await tv.waitForFunction(() => window.__arena.game === 'estimate');
  // Regelkarte: OK startet sofort
  await ok(tv);
  await tv.waitForFunction(() => !window.__arena.intro);
  // Pause: Schild mit Menü, Fokus auf „Weiter“; Handy der Leitung zeigt die Pause
  await ok(tv);
  await tv.waitForSelector('#pause:not([hidden]) .rm-btn.focus >> text=Weiter');
  assert.deepEqual(await arena(tv, 'pause'), ['leader']);
  await anna.waitForSelector('#pausebar');
  await shot(tv, 'remote-2-pause');
  // Überspringen: Runde weiter, Pause aufgehoben
  const step = await tv.evaluate(() => `${window.__arena.instance.index}:${window.__arena.instance.phase}`);
  await tv.keyboard.press('ArrowRight');
  await tv.waitForSelector('#pause .rm-btn.focus >> text=Überspringen');
  await ok(tv);
  await tv.waitForFunction(() => window.__arena.pause.length === 0);
  await tv.waitForFunction((s) => `${window.__arena.instance.index}:${window.__arena.instance.phase}` !== s, step);
  await anna.waitForSelector('#pausebar', { state: 'detached' });
  // Spiel beenden: erst Rückfrage (Fokus auf „Nein“), Zurück schließt sie, dann „Ja“
  await ok(tv);
  await tv.waitForSelector('#pause:not([hidden]) .rm-btn.focus >> text=Weiter');
  await tv.keyboard.press('ArrowLeft'); // rundherum auf „Spiel beenden“
  await tv.waitForSelector('#pause .rm-btn.focus >> text=Spiel beenden');
  await ok(tv);
  await tv.waitForSelector('#pause .rm-ask >> text=wirklich beenden');
  await tv.waitForSelector('#pause .rm-btn.focus >> text=Nein');
  await tv.keyboard.press('Escape');
  await tv.waitForSelector('#pause .rm-btn.focus >> text=Spiel beenden');
  assert.equal(await arena(tv, 'mode'), 'game');
  await ok(tv);
  await tv.keyboard.press('ArrowLeft');
  await tv.waitForSelector('#pause .rm-btn.focus >> text=Ja, beenden');
  await shot(tv, 'remote-3-confirm');
  await ok(tv);
  await tv.waitForFunction(() => window.__arena.mode === 'lobby');
  // Handy der Leitung zurück in der Lobby: Startwege (einer gewählt) und Haupttaste – welcher Weg, merkt sich das Handy
  await anna.waitForSelector('.lobby-pick .mode-tile.on');
  await anna.waitForSelector('.lobby-page #party-start');
  assert.deepEqual(errors, []);
});

test('Fernbedienung: Party-Mix starten; fehlt ein Mitspieler, gehen nur Überspringen und Beenden', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  // Nur Spiele ab zwei Leuten im Mix (Bens Weggang hält das Spiel dann an), Regelkarten schon gesehen
  await tv.evaluate(() => {
    const two = ['draw', 'slk', 'blei'];
    localStorage.setItem('silvester-arena.mixOff', JSON.stringify(['golf', 'tiel', 'kork', 'estimate', 'emoji', 'fib', 'confess', 'whowould', 'timing'].filter((id) => !two.includes(id))));
    localStorage.setItem('silvester-arena.rules', JSON.stringify({ at: Date.now(), ids: two }));
  });
  await tv.reload();
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  t.after(closeAll([tv, anna, ben]));
  await tv.waitForSelector('.slot.filled >> nth=1');
  await ok(tv);
  await tv.waitForSelector('#remote-menu .rm-btn.focus >> text=Party-Mix starten');
  await ok(tv);
  await tv.waitForFunction(() => window.__arena.mode === 'game');
  assert.equal((await arena(tv, 'mixPlan')).length, 5);
  assert.ok(['draw', 'slk', 'blei'].includes(await arena(tv, 'game')));
  await anna.waitForSelector('.mix-card', { state: 'detached' });
  await ben.context().close();
  await tv.waitForFunction(() => window.__arena.pause.includes('players'), null, { timeout: 20_000 });
  await tv.waitForSelector('#pause:not([hidden]) .rm-btn.focus.off >> text=Weiter');
  await shot(tv, 'remote-4-players');
  await ok(tv); // „Weiter“ geht nicht – Hinweis statt Wirkung
  await tv.waitForSelector('#toast.show >> text=wartet auf Mitspieler');
  assert.equal(await arena(tv, 'mode'), 'game');
  await tv.keyboard.press('ArrowRight');
  await tv.waitForSelector('#pause .rm-btn.focus:not(.off) >> text=Überspringen');
  await tv.keyboard.press('ArrowRight');
  await ok(tv);
  await tv.keyboard.press('ArrowLeft');
  await tv.waitForSelector('#pause .rm-btn.focus >> text=Ja, Mix beenden');
  await ok(tv);
  await tv.waitForFunction(() => window.__arena.mode === 'lobby');
  assert.deepEqual(errors, []);
});

test('Fernbedienung zählt nur aktive Plätze; Zurück schließt den Spielplan genau einmal', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  // Nur Spiele ab zwei Leuten im Mix, Regelkarten schon gesehen
  await tv.evaluate(() => {
    const two = ['draw', 'slk', 'blei'];
    localStorage.setItem('silvester-arena.mixOff', JSON.stringify(['golf', 'tiel', 'kork', 'estimate', 'emoji', 'fib', 'confess', 'whowould', 'timing']));
    localStorage.setItem('silvester-arena.rules', JSON.stringify({ at: Date.now(), ids: two }));
  });
  await tv.reload();
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  t.after(closeAll([tv, anna, ben]));
  await tv.waitForSelector('.slot.filled >> nth=1');
  // Ben setzt aus → nur noch eine aktive Person: kein Mix-Spiel passt, obwohl zwei Handys verbunden sind
  await ben.click('#self-btn');
  await ben.click('.sheet >> text=Ich setze aus');
  await ben.waitForSelector('.away-page');
  await ok(tv);
  await tv.waitForSelector('#remote-menu .rm-btn.focus.off >> text=Party-Mix starten');
  await tv.waitForSelector('#remote-menu .rm-btn.focus >> text=Kein Mix-Spiel passt');
  await tv.keyboard.press('Escape');
  await tv.waitForSelector('#remote-menu[hidden]', { state: 'attached' });
  // Ben ist wieder da → Mix startet per Fernbedienung, der Spielplan steht über dem ersten Spiel
  await ben.click('#back');
  await tv.waitForFunction(() => window.__arena.players.every((p) => p.connected));
  await ok(tv);
  await tv.waitForSelector('#remote-menu .rm-btn.focus:not(.off) >> text=Party-Mix starten');
  await ok(tv);
  await tv.waitForSelector('#mix-plan:not([hidden])');
  assert.ok((await arena(tv, 'pause')).includes('plan'));
  // Zurück kommt in der App zweimal an (Taste in der Seite + __arenaBack): einmal schließen, beide Male „verbraucht“
  assert.equal(await tv.evaluate(() => {
    dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    return window.__arenaBack();
  }), true);
  await tv.waitForSelector('#mix-plan', { state: 'hidden' });
  assert.deepEqual(await arena(tv, 'pause'), []);
  assert.equal(await arena(tv, 'mode'), 'game');
  // Später, nichts offen: Zurück bleibt bei der App („Arena beenden?“)
  await tv.waitForTimeout(500);
  assert.equal(await tv.evaluate(() => window.__arenaBack()), false);
  assert.deepEqual(errors, []);
});

test('Zurück der App kommt zu spät (Frist vorbei, App hat selbst gefragt) → die Seite schließt nichts mehr', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  t.after(closeAll([tv, anna]));
  await tv.waitForSelector('.slot.filled');
  await tv.waitForSelector('.remote-tip');
  await ok(tv);
  await tv.waitForSelector('#remote-menu:not([hidden])');
  assert.equal(await tv.evaluate(() => window.__arenaBack(Date.now() - 1)), false);
  await tv.waitForTimeout(200);
  assert.equal(await tv.locator('#remote-menu:not([hidden])').count(), 1, 'Menü bleibt offen');
  // rechtzeitig: schließt wie gewohnt
  await tv.waitForTimeout(500);
  assert.equal(await tv.evaluate(() => window.__arenaBack(Date.now() + 5000)), true);
  await tv.waitForSelector('#remote-menu[hidden]', { state: 'attached' });
  assert.deepEqual(errors, []);
});
