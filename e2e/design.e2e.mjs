import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, startGame, openSettings, openPick, setting, handOver, singleGames } from './harness.mjs';

let server, browser;
before(async () => {
  server = await startServer();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  server?.stop();
});

test('Vorschau, Anzeigeoptionen, Galerie und Lobby auf kleinem TV', async () => {
  const errors = [];
  const tv = await openTv(browser,server.base,'?season=off',errors);
  await tv.setViewportSize({width:960,height:540});
  const phone = await openPhone(browser,server.base,'Anna',errors);
  await singleGames(phone);
  const title = phone.locator('.game-card .head', {hasText:'Haubenalarm'});
  await title.click();
  await tv.waitForSelector('.gp.chosen');
  assert.match(await tv.innerText('.gp.chosen'),/Haubenalarm/);
  await title.click();
  await tv.waitForSelector('.gp.chosen',{state:'detached'});
  assert.ok(await tv.evaluate(() => {
    // Ganzjahr: keine Nacht-Skyline (nur in der Silvester-Saison), Hinweis bleibt im Bild
    // (ui-plan 2A: die Netzwerkhilfe steht beim Ankommen als eigene Zeile .call-help, der Zettel-Hinweis nur in der Auswahl)
    const rect = s => document.querySelector(s).getBoundingClientRect();
    return !document.querySelector('.party-window') && rect('.call-help').bottom <= innerHeight;
  }));
  await tv.evaluate(async () => {
    const {rememberDrawing} = await import('/tv/gallery.js');
    for(let i=0;i<7;i++) rememberDrawing(document.createElement('canvas'),'<Bild '+i+'>','Anna');
  });
  const sheet = await openSettings(phone);
  await sheet.getByText('Effekte reduzieren').click();
  await tv.waitForSelector('body.eco');
  await sheet.getByText('Fernseher dimmen, wenn nichts passiert').click();
  await tv.waitForFunction(() => JSON.parse(localStorage.getItem('arena.display')).oled);
  await phone.click('.set-close');
  await sheet.waitFor({state:'detached'});
  await phone.getByText('Galerie des Abends').click();
  await tv.waitForSelector('.exhibition');
  assert.equal(await tv.locator('.exhibition figure').count(),6);
  await phone.getByLabel('Nächste Seite').click();
  await tv.waitForFunction(() => document.querySelectorAll('.exhibition figure').length === 1);
  assert.match(await tv.innerText('figcaption'),/<Bild 0>/);
  await phone.getByText('Galerie schließen').click();
  await tv.waitForSelector('.lobby');
  assert.deepEqual(errors,[]);
  for (const page of [phone,tv]) await page.context().close();
});

test('Mitternacht erlaubt eine eigene Rakete mit kurzer Sperrzeit', async () => {
  const errors = [];
  const tv = await openTv(browser,server.base,'?debug=1&silvester=5&final=2&celebrate=10',errors);
  const phone = await openPhone(browser,server.base,'Anna',errors);
  await tv.evaluate(async () => {
    const {Fireworks} = await import('/tv/fireworks.js');
    const original = Fireworks.prototype.launch;
    Fireworks.prototype.launch = function(...args) {
      if (args[0]===240 && args[2]==='chrysanthemum') window.playerRocket=args[1];
      return original.apply(this,args);
    };
  });
  await phone.click('#rocket');
  assert.ok(await phone.isDisabled('#rocket'));
  await tv.waitForFunction(() => window.playerRocket);
  await tv.waitForSelector('.skyline i');
  assert.deepEqual(errors,[]);
  for (const page of [phone,tv]) await page.context().close();
});

test('Alle Minigolf-Bahnen lassen sich mit ihrer Themenwelt zeichnen', async () => {
  const tv = await openTv(browser,server.base,'?season=off');
  const worlds = await tv.evaluate(async () => {
    const { COURSES } = await import('/games/golf/courses.js');
    const { paintCourse, paintBackdrop, fitView } = await import('/games/golf/render.js');
    const canvas = document.createElement('canvas');
    canvas.width=1600;
    canvas.height=900;
    const g=canvas.getContext('2d');
    return COURSES.map((course,i) => {
      const back=paintBackdrop(g,course,i+1,fitView(course,1600,900),{season:i%2===1});
      const scene=paintCourse(g,course,i+1,{season:i%2===1});
      return [scene.world, course.world, back.world];
    });
  });
  assert.equal(worlds.length, 24);
  for (const [painted, world, back] of worlds) { assert.equal(painted, world); assert.equal(back, world); }
  await tv.context().close();
});

test('Silvester-Modus: Automatisch, An, Aus', async () => {
  const errors = [];
  const tv = await openTv(browser,server.base,'',errors);
  const phone = await openPhone(browser,server.base,'Anna',errors);
  const brand = (name) => tv.waitForFunction((n) => document.getElementById('brand-name').textContent === n, name);
  const setSheet = await openSettings(phone);
  await openPick(setSheet, 'Silvester-Modus');
  const seg = setSheet.locator('.seg[aria-label="Silvester-Modus"]');
  assert.equal(await seg.locator('[aria-pressed="true"]').innerText(), 'Automatisch');
  await setting(phone, 'Silvester-Modus', 'An');
  await brand('Silvester-Arena');
  assert.match(await tv.innerText('#clock-left'), /bis \d{4}|Frohes/);
  await setting(phone, 'Silvester-Modus', 'Aus');
  await brand('Party-Arena');
  assert.equal(await tv.innerText('#clock-left'), '');
  // Handy zieht mit: Titel und Beitrittsseite zeigen die Party-Arena
  await phone.waitForFunction(() => document.title === 'Party-Arena');
  const guest = await openPhone(browser, server.base, '', errors);
  await guest.waitForFunction(() => document.querySelector('.hero-kicker')?.textContent === 'Party-Arena');
  await guest.context().close();
  assert.equal(await tv.evaluate(() => localStorage.getItem('arena.season')), 'off');
  assert.match(await phone.innerText('.set-note'), /ohne Countdown/);
  // bleibt nach einem Neustart des TV erhalten – das offene Blatt zeigt weiter „Aus“
  await tv.reload();
  await brand('Party-Arena');
  await phone.waitForTimeout(500);
  assert.equal(await seg.locator('[aria-pressed="true"]').innerText(), 'Aus');
  await setting(phone, 'Silvester-Modus', 'Automatisch');
  await tv.waitForFunction(() => localStorage.getItem('arena.season') === 'auto');
  await phone.waitForSelector('.seg[aria-label="Silvester-Modus"] button[aria-pressed="true"]:text-is("Automatisch")');
  assert.deepEqual(errors,[]);
  for (const page of [phone,tv]) await page.context().close();
});

test('Spielvorschau überlebt den Wechsel der Spielleitung', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await singleGames(anna);
  await anna.locator('.game-card .head', { hasText: 'Bleigießen' }).click();
  await tv.waitForSelector('.gp.chosen');
  await handOver(anna, 'Ben');
  await ben.waitForSelector('.badge');
  // Der TV hebt Bleigießen weiter hervor – also muss die Karte auch bei Ben offen sein
  assert.match(await tv.innerText('.gp.chosen'), /Bleigießen/);
  await ben.waitForSelector('.game-card.open', { timeout: 3000 });
  assert.match(await ben.innerText('.game-card.open .head'), /Bleigießen/);
  // Ben schließt die Vorschau → TV hebt nichts mehr hervor
  await ben.locator('.game-card.open .head').click();
  await tv.waitForSelector('.gp.chosen', { state: 'detached' });
  assert.deepEqual(errors, []);
  for (const page of [anna, ben, tv]) await page.context().close();
});

test('Wer von uns: Partyhüte der Besetzung werden nicht abgeschnitten', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=on', errors);
  const phones = [];
  for (const n of ['Anna', 'Ben', 'Cleo']) phones.push(await openPhone(browser, server.base, n, errors));
  await tv.waitForSelector('.slot.filled >> nth=2');
  await startGame(phones[0], 'Wer von uns');
  await tv.waitForSelector('.cast .avatar[data-hat="party"]');
  const styles = await tv.$$eval('.cast .avatar', (els) => els.map((el) => getComputedStyle(el).overflow));
  assert.deepEqual(styles, ['visible', 'visible', 'visible']);
  assert.equal(await tv.$eval('.cast>div>span:last-child', (el) => getComputedStyle(el).textOverflow), 'ellipsis');
  assert.deepEqual(errors, []);
  for (const page of [...phones, tv]) await page.context().close();
});

test('Mitternacht: höchstens sechs Lichtscheine über der Stadt gleichzeitig', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?silvester=2&final=1&celebrate=20', errors);
  await tv.evaluate(() => {
    window.maxGlows = 0;
    new MutationObserver(() => {
      window.maxGlows = Math.max(window.maxGlows, document.querySelectorAll('.skyline i').length);
    }).observe(document.getElementById('midnight'), { childList: true, subtree: true });
  });
  await tv.waitForSelector('#midnight.celebrate', { timeout: 10000 });
  await tv.waitForTimeout(3500); // Eröffnungssalve + dichtes Feuerwerk
  const max = await tv.evaluate(() => window.maxGlows);
  assert.ok(max > 0 && max <= 6, `gleichzeitig ${max}`);
  assert.deepEqual(errors, []);
  await tv.context().close();
});

test('OLED-Abdunklung greift auch nach einem langen Mitternachtsfeuerwerk', async () => {
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => localStorage.setItem('arena.display', JSON.stringify({ oled: true, eco: true })));
  const tv = await ctx.newPage();
  tv.on('pageerror', (e) => errors.push(e.message));
  await tv.clock.install();
  // Countdown ab 1 s, Feuerwerk 150 s: Der 2-Minuten-Zeitgeber läuft mitten im Feuerwerk ab
  await tv.goto(`${server.base}/tv/?silvester=2&final=1&celebrate=150`);
  await tv.waitForSelector('.lobby');
  const step = async (secs) => { for (let i = 0; i < secs; i++) await tv.clock.fastForward(1000); };
  await step(5);
  assert.ok(await tv.evaluate(() => document.getElementById('midnight').classList.contains('celebrate')));
  await step(160); // Feuerwerk vorbei, niemand rührt ein Handy an
  assert.equal(await tv.evaluate(() => document.getElementById('midnight').hidden), true);
  assert.equal(await tv.evaluate(() => document.body.classList.contains('dim')), false);
  await step(125);
  assert.equal(await tv.evaluate(() => document.body.classList.contains('dim')), true);
  assert.deepEqual(errors, []);
  await ctx.close();
});
