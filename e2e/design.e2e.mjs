import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone } from './harness.mjs';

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
  const title = phone.locator('.game-card .head', {hasText:'Haubenalarm'});
  await title.click();
  await tv.waitForSelector('.gp.chosen');
  assert.match(await tv.innerText('.gp.chosen'),/Haubenalarm/);
  await title.click();
  await tv.waitForSelector('.gp.chosen',{state:'detached'});
  assert.ok(await tv.evaluate(() => {
    const rect = s => document.querySelector(s).getBoundingClientRect();
    return rect('.hint').bottom < rect('.party-window').top && rect('.party-window').bottom <= innerHeight;
  }));
  await tv.evaluate(async () => {
    const {rememberDrawing} = await import('/tv/gallery.js');
    for(let i=0;i<7;i++) rememberDrawing(document.createElement('canvas'),'<Bild '+i+'>','Anna');
  });
  await phone.getByText('Effekte reduzieren',{exact:false}).click();
  await tv.waitForSelector('body.eco');
  await phone.getByText('TV bei Inaktivität dimmen',{exact:false}).click();
  await tv.waitForFunction(() => JSON.parse(localStorage.getItem('arena.display')).oled);
  await phone.getByText('🖼 Galerie des Abends').click();
  await tv.waitForSelector('.exhibition');
  assert.equal(await tv.locator('.exhibition figure').count(),6);
  await phone.getByText('→',{exact:true}).click();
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
});

test('Alle zwölf Bahnen lassen sich mit der jeweiligen Winterwelt zeichnen', async () => {
  const tv = await openTv(browser,server.base,'?season=off');
  const worlds = await tv.evaluate(async () => {
    const { COURSES } = await import('/games/golf/courses.js');
    const { paintCourse, winterSky } = await import('/games/golf/render.js');
    const canvas = document.createElement('canvas');
    canvas.width=1600;
    canvas.height=900;
    const g=canvas.getContext('2d');
    return COURSES.map((course,i) => {
      const scene=paintCourse(g,course,i+1);
      winterSky(g,scene,1);
      return scene.world;
    });
  });
  assert.deepEqual(worlds,[0,0,0,1,1,1,2,2,2,3,3,3]);
  await tv.context().close();
});
