// Kleine Abend-Funktionen: Avatar vom letzten Abend, Ton im Spiel, Abend beenden, eigene Begriffe (Spielleitung).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame, singleGames } from './harness.mjs';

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

async function drawAvatar(p) {
  await p.click('.avatar-nudge');
  await p.click('.av-kind [data-v="malen"]');
  await p.click('.av-base [data-v="blank"]');
  const c = await p.locator('.av-ink').boundingBox();
  await p.mouse.move(c.x + c.width * 0.3, c.y + c.height * 0.4);
  await p.mouse.down();
  await p.mouse.move(c.x + c.width * 0.7, c.y + c.height * 0.6, { steps: 5 });
  await p.mouse.up();
  await p.click('#save');
}

test('Avatar vom letzten Abend: neuer Raum am TV → Handy schickt die gespeicherten Striche mit', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  await drawAvatar(anna);
  await anna.waitForSelector('.av-btn');
  // Neuer Abend: gespeicherten Raum am TV verwerfen und neu laden
  await tv.evaluate(() => localStorage.removeItem('silvester-arena.room'));
  await tv.reload();
  await tv.waitForSelector('.slot.filled');
  await anna.waitForSelector('.av-btn', { timeout: 15000 });
  assert.equal(await anna.locator('.avatar-nudge').count(), 0, 'kein „Wer bist du heute?“');
  // Editor lädt die Striche
  await anna.click('.av-btn');
  await anna.waitForSelector('.avatar-board.blank .av-ink');
  assert.equal(await anna.locator('#save').innerText(), 'Fertig');
  // Leeres Blatt → „Figur nehmen“: Am nächsten Abend kommt die Figur mit, nicht das alte Bild
  await anna.click('#clear');
  await anna.waitForFunction(() => document.querySelector('#save')?.textContent === 'Figur nehmen');
  await anna.click('#save');
  const shown = () => tv.evaluate(() => { const a = JSON.parse(localStorage.getItem('silvester-arena.room')).players[0].avatar; return a && { id: a.fig?.id, strokes: a.strokes?.length ?? 0 }; });
  await tv.waitForSelector('.slot .avatar.av-face');
  const figure = await shown();
  assert.ok(figure.id && !figure.strokes);
  await tv.evaluate(() => localStorage.removeItem('silvester-arena.room'));
  await tv.reload();
  await tv.waitForSelector('.slot.filled');
  await anna.waitForSelector('.av-btn', { timeout: 15000 });
  await anna.waitForTimeout(500);
  assert.deepEqual(await shown(), figure);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});

test('Ton im Spiel: Musik-Stufe und Effekte im Menü der Spielleitung', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  await startGame(anna, 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena.game === 'estimate');
  await anna.click('#menu-btn');
  const sheet = anna.locator('.menu-sheet');
  await sheet.locator('.seg[aria-label="Musik"] button:text-is("Aus")').click();
  await tv.waitForFunction(() => window.__arena.music.levels.music === 'off');
  await sheet.locator('[data-k="fx"]').click();
  await tv.waitForFunction(() => window.__arena.music.levels.fx === 'off');
  assert.equal(await sheet.count(), 1, 'Menü bleibt offen');
  await anna.waitForTimeout(300);
  await shot(anna, 'features-2-sound-menu');
  await anna.setViewportSize({ width: 360, height: 640 });
  await shot(anna, 'features-2-sound-menu-360');
  await sheet.locator('.seg[aria-label="Musik"] button:text-is("Leise")').click();
  await tv.waitForFunction(() => window.__arena.music.levels.music === 'quiet');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});

test('Abend beenden: Menü → Siegerehrung, „Neue Wertung starten“; Einstellungen → „Neuer Abend“', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Maximilianus', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena.game === 'estimate');
  await tv.evaluate(() => window.__arena.finishGame());
  await anna.waitForSelector('.result-phone');
  // Zettel erklärt die Punkte (zu zweit: 6 · 2)
  assert.match(await tv.locator('.evening .st-rule').innerText(), /zu zweit: 6 · 2 Punkte/);
  await tv.waitForTimeout(2500);
  await shot(tv, 'features-3-results-tv');
  await anna.click('#menu-btn');
  await anna.click('.sheet >> text=Abend beenden → Siegerehrung');
  await anna.click('.modal-buttons >> text=Zur Siegerehrung');
  await tv.waitForFunction(() => window.__arena.mode === 'finale');
  await anna.waitForSelector('.finale-phone #fresh');
  await ben.waitForSelector('.finale-phone .wait-pill');
  await tv.waitForFunction(() => window.__arena.finaleReady, null, { timeout: 15000 });
  await shot(anna, 'features-3-finale-leader');
  await anna.setViewportSize({ width: 360, height: 640 });
  await shot(anna, 'features-3-finale-leader-360');
  await anna.click('#fresh');
  await anna.click('.modal-buttons >> text=Neu starten');
  await tv.waitForFunction(() => window.__arena.mode === 'lobby');
  assert.deepEqual(await tv.evaluate(() => window.__arena.players.map((p) => p.total)), [0, 0]);
  await singleGames(anna);
  await anna.locator('.catalog .game-card', { hasText: 'Schätzeisen' }).locator('.head').click(); // Auswählen-Ansicht mit Zettel
  await tv.waitForSelector('.standings .st-rule');
  await tv.waitForTimeout(1200);
  await shot(tv, 'features-3-lobby-tv');
  assert.match(await tv.locator('.standings .st-rule').innerText(), /6 · 2/);

  // Neuer Abend: Anna bleibt Leitung, alle Plätze neu, getrennte Plätze weg
  const cem = await openPhone(browser, server.base, 'Cem', errors);
  await tv.waitForSelector('.slot.filled >> nth=2');
  await cem.context().close();
  await tv.waitForSelector('.slot.offline', { timeout: 20000 });
  await anna.setViewportSize({ width: 390, height: 780 });
  await anna.click('#settings-open');
  await anna.click('.settings-sheet [data-a="evening"]');
  await anna.click('.modal-buttons >> text=Neuer Abend');
  await tv.waitForFunction(() => window.__arena.players.length === 2 && window.__arena.players.every((p) => p.connected));
  assert.deepEqual(await tv.evaluate(() => window.__arena.players.map((p) => [p.name, p.leader])), [['Anna', true], ['Maximilianus', false]]);
  await ben.waitForSelector('.wait-card');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Eigene Begriffe: Spielleitung sieht alle mit Autor und löscht einzeln oder alle', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Maximilianus', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await tv.evaluate(() => localStorage.removeItem('silvester-arena.customWords'));
  await ben.click('.words-btn');
  await ben.fill('#w', 'Onkel Herbert, Sektdusche, Bleischuh');
  await ben.click('#add');
  await ben.waitForSelector('#list .w >> nth=2');
  assert.match(await ben.locator('.words-min').innerText(), /mindestens 6/);
  assert.equal(await ben.locator('.all-words').count(), 0, 'Gäste sehen nur ihre eigenen');
  await anna.click('.words-btn');
  await anna.waitForSelector('.all-words .w >> nth=2');
  assert.match(await anna.locator('.all-words').innerText(), /Maximilianus/);
  await shot(anna, 'features-4-words-leader');
  await anna.locator('.all-words .w', { hasText: 'Sektdusche' }).locator('button').click();
  await ben.waitForFunction(() => document.querySelectorAll('#list .w').length === 2);
  await anna.click('.aw-clear');
  await anna.click('.modal-buttons >> text=Alle löschen');
  await ben.waitForSelector('#list .w', { state: 'detached' });
  assert.deepEqual(await tv.evaluate(() => JSON.parse(localStorage.getItem('silvester-arena.customWords'))), []);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Fußknopf folgt der offenen Karte: „Schätzeisen starten“ startet das Einzelspiel', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  // Voreingestellt ist der Party-Mix: eine Aktion startet ihn
  assert.equal(await anna.locator('#party-start').innerText(), '5 Spiele starten');
  await singleGames(anna);
  // Einzelspiel ohne Auswahl: Haupttaste aus – nie aus Versehen den Mix starten
  assert.equal(await anna.locator('#party-start').innerText(), 'Erst ein Spiel antippen');
  assert.equal(await anna.locator('#party-start').isDisabled(), true);
  await anna.locator('.catalog .game-card', { hasText: 'Schätzeisen' }).locator('.head').click();
  await anna.waitForFunction(() => document.querySelector('#party-start').textContent === 'Schätzeisen starten');
  await shot(anna, 'features-5-foot-follows-card');
  await anna.locator('.catalog .game-card', { hasText: 'Minigolf' }).locator('.head').click();
  await anna.waitForFunction(() => document.querySelector('#party-start').textContent === 'Minigolf starten');
  await anna.locator('.catalog .game-card', { hasText: 'Minigolf' }).locator('.head').click();
  await anna.waitForFunction(() => document.querySelector('#party-start').textContent === 'Erst ein Spiel antippen' && document.querySelector('#party-start').disabled);
  await anna.click('#mode-mix');
  await anna.waitForFunction(() => document.querySelector('#party-start').textContent === '5 Spiele starten' && !document.querySelector('#party-start').disabled);
  await anna.click('#mode-single');
  await anna.locator('.catalog .game-card', { hasText: 'Schätzeisen' }).locator('.head').click();
  await anna.click('#party-start');
  await tv.waitForFunction(() => window.__arena.game === 'estimate');
  assert.equal(await tv.evaluate(() => window.__arena.mixPlan), null, 'kein Party-Mix');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});
