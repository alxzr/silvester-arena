// Korkenknall: Start aus der Lobby, schießen, Pause/Fortsetzen, Handy-Reconnect, Ende mit Wertung.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame, leaderMenu } from './harness.mjs';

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

/** Schleuder: auf dem Pad nach hinten ziehen (angle = Schussrichtung, Bildschirmkoordinaten) und loslassen. */
async function sling(phone, angle = -Math.PI / 2, power = 0.7) {
  await phone.waitForSelector('.kork-ph.loaded', { timeout: 6000 }); // nachgeladen (auch nach Böller-Ladehemmung)
  const pad = await phone.locator('.kp-pad').boundingBox();
  const x0 = pad.x + pad.width / 2;
  const y0 = pad.y + pad.height * 0.4;
  const len = power * Math.min(pad.width, pad.height) * 0.42;
  await phone.mouse.move(x0, y0);
  await phone.mouse.down();
  await phone.mouse.move(x0 - Math.cos(angle) * len, y0 - Math.sin(angle) * len, { steps: 5 });
  await phone.mouse.up();
}
const shots = (tv) => tv.evaluate(() => Number(document.querySelector('.kork')?.dataset.shots ?? -1));

test('Korkenknall: schießen, Pause, Reconnect, Wertung', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=on', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  let ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Korkenknall', ['60 s']);
  await tv.waitForSelector('.kork canvas.kork-fg', { timeout: 10000 });
  for (const p of [anna, ben]) await p.waitForSelector('.kp-pad', { timeout: 10000 });
  await tv.waitForTimeout(3500); // 3 … 2 … 1 … Feuer frei!

  // Ladezeile spricht Klartext: „Bereit“ mit ruhendem Haken, nach dem Schuss „Lädt …“
  await anna.waitForFunction(() => document.querySelector('.kp-status')?.textContent === 'Bereit' && document.querySelector('.kp-status .ico'));
  // Beide schießen; zu schwaches Ziehen zählt nicht
  await sling(anna, -1.4, 0.9);
  await anna.waitForFunction(() => /^Lädt/.test(document.querySelector('.kp-status')?.textContent ?? ''), null, { timeout: 700 });
  await sling(ben, -1.9, 0.6);
  await tv.waitForFunction(() => Number(document.querySelector('.kork').dataset.shots) === 2, null, { timeout: 5000 });
  await sling(anna, -1.4, 0.02);
  await anna.waitForSelector('.kp-status.flash');
  await anna.waitForTimeout(900);
  await sling(anna, -1.1, 0.8);
  await tv.waitForFunction(() => Number(document.querySelector('.kork').dataset.shots) === 3, null, { timeout: 5000 });
  await shot(tv, 'kork-1-play');
  await shot(anna, 'kork-phone-pad');
  const t0 = Number(await tv.locator('.kork-timer').textContent());

  // Pause: Uhr steht, Schüsse werden verworfen; danach geht es weiter
  await leaderMenu(anna, 'Pause');
  await tv.waitForSelector('#pause:not([hidden])');
  const tp = Number(await tv.locator('.kork-timer').textContent());
  await anna.waitForTimeout(1500);
  await sling(ben, -1.5, 0.8);
  await tv.waitForTimeout(500);
  assert.equal(Number(await tv.locator('.kork-timer').textContent()), tp, 'Uhr steht in der Pause');
  assert.equal(await shots(tv), 3, 'kein Schuss in der Pause');
  await shot(tv, 'kork-2-pause');
  await leaderMenu(anna, 'Weiter');
  await tv.waitForSelector('#pause', { state: 'hidden' });
  await ben.waitForTimeout(1000);
  await sling(ben, -1.5, 0.8);
  await tv.waitForFunction(() => Number(document.querySelector('.kork').dataset.shots) === 4, null, { timeout: 5000 });
  assert.ok(t0 > 40, `Uhr: ${t0}`);

  // Bens Handy lädt neu → bekommt Pad und Punktestand zurück und kann weiterschießen
  await tv.waitForTimeout(3000); // fliegende Korken landen lassen, sonst ändert sich der Stand noch
  const benScore = await ben.locator('.kp-score b').textContent();
  await ben.reload();
  await ben.waitForSelector('.kp-pad', { timeout: 15000 });
  assert.equal(await ben.locator('.kp-score b').textContent(), benScore);
  await ben.waitForTimeout(500);
  await sling(ben, -1.7, 0.75);
  await tv.waitForFunction(() => Number(document.querySelector('.kork').dataset.shots) === 5, null, { timeout: 5000 });
  await shot(ben, 'kork-phone-reconnect');

  // Spielleitung beendet vorzeitig → „Zeit um!“ → Ergebnis mit Punkten
  await leaderMenu(anna, 'Zug überspringen');
  await anna.waitForSelector('.kork-wait', { timeout: 8000 });
  assert.match(await anna.locator('.kork-wait').textContent(), /2 Korken/);
  await shot(anna, 'kork-phone-wait');
  await tv.waitForSelector('.results', { timeout: 15000 });
  // Die Ergebniszeilen werden gestaffelt eingeblendet
  await tv.waitForFunction(() => /Punkt/.test(document.querySelector('.results')?.textContent ?? ''), null, { timeout: 10000 });
  await shot(tv, 'kork-3-results');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Korkenknall solo: Highscore-Jagd mit Rekord', async () => {
  const errors = [];
  const own = await startServer(); // frischer Raum ohne die Spieler des ersten Tests
  try {
    const tv = await openTv(browser, own.base, '', errors);
    const solo = await openPhone(browser, own.base, 'Solo', errors);
    await tv.waitForSelector('.slot.filled');
    await startGame(solo, 'Korkenknall', ['60 s']);
    await solo.waitForSelector('.kp-pad', { timeout: 10000 });
    await tv.waitForSelector('.kork-best');
    await tv.waitForTimeout(3500);
    // Jeden Schuss einzeln abwarten: beim Nachladen oder nach einem Böller (Ladehemmung) zählt ein Zug nicht
    const fired = () => tv.evaluate(() => Number(document.querySelector('.kork').dataset.shots));
    for (let i = 0, tries = 0; i < 4 && tries < 30; tries++) {
      await sling(solo, -Math.PI / 2 + (i - 1.5) * 0.3, 0.55 + i * 0.12);
      await tv.waitForFunction((n) => Number(document.querySelector('.kork').dataset.shots) > n, i, { timeout: 1500 }).catch(() => {});
      i = await fired();
    }
    assert.equal(await fired(), 4);
    await leaderMenu(solo, 'Zug überspringen');
    await solo.waitForSelector('.kork-wait', { timeout: 8000 });
    assert.match(await solo.locator('.kork-wait').textContent(), /4 Korken/);
    await tv.waitForSelector('.results', { timeout: 15000 });
    // Der Rekord steht als Solo-Rekord in der Ruhmeshalle (nach 3.1 kein eigener Speicher mehr) und auf dem Ergebnisbild
    const store = await tv.evaluate(() => ({ fame: JSON.parse(localStorage.getItem('silvester-arena.fame')), legacy: localStorage.getItem('silvester-arena.kork.best.60') }));
    assert.equal(store.legacy, null, 'kein doppelter Bestwert');
    const rec = store.fame.solo.find((r) => r.key === 'kork|time=60|solo');
    if (rec) {
      assert.equal(rec.name, 'Solo');
      assert.match(await tv.locator('.solo-note').innerText(), /Erster Solo-Rekord!/);
    } else assert.match(await tv.locator('.solo-note').innerText(), /Noch kein Solo-Rekord/); // kein Treffer: 0 Punkte
    assert.deepEqual(errors, []);
    for (const p of [tv, solo]) await p.context().close();
  } finally {
    own.stop();
  }
});
