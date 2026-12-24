// Minigolf: Ein Ball stößt den anderen weg – am Fernseher zu sehen und zu hören, am Handy zu spüren, und wer schon
// vorgezielt hat, schlägt von der neuen Stelle. Läuft in 2D; mit E2E_GL=1 (siehe harness.mjs) in 3D.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame, golfShot } from './harness.mjs';
import { COURSES } from '../web/games/golf/courses.js';

const LOOK = process.env.E2E_GL === '1' ? '3d' : '2d';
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

test('Stoß: Ball rollt weg, ein Spruch am TV, Vibration am Handy, Vorschau von der neuen Stelle', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off&debug=1', errors);
  await tv.evaluate((used) => localStorage.setItem('silvester-arena.used', JSON.stringify({ golf: used })),
    COURSES.map((c) => c.name).filter((n) => !['Aufwärmrunde', 'Sektflaschen-Slalom', 'Zugefrorener See'].includes(n)));
  await tv.reload();
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Minigolf', ['3 (kurz)', 'Leicht']);
  const [first, second] = await Promise.race([
    anna.waitForSelector('.golf-ph.aim .pad', { timeout: 40000 }).then(() => [anna, ben]),
    ben.waitForSelector('.golf-ph.aim .pad', { timeout: 40000 }).then(() => [ben, anna]),
  ]);
  const [firstName, secondName] = first === anna ? ['Anna', 'Ben'] : ['Ben', 'Anna'];
  // mitschreiben, was am TV zu hören und zu lesen ist und ob das Handy brummt
  await tv.evaluate(() => {
    const { instance } = window.__arena;
    window.__seen = { klack: [], stamps: [] };
    const { klack } = instance.ctx.sound;
    instance.ctx.sound.klack = (s) => { window.__seen.klack.push(s); klack(s); };
    const stamp = instance.stamp.bind(instance);
    instance.stamp = (...a) => { window.__seen.stamps.push(a[0]); stamp(...a); };
  });
  await first.evaluate(() => {
    window.__buzz = [];
    navigator.vibrate = (p) => window.__buzz.push(p);
  });
  const ball = (name) => tv.evaluate((n) => {
    const l = window.__arena.instance.logic;
    const b = l.balls[l.players.find((p) => p.name === n).id];
    return { x: b.x, y: b.y };
  }, name);

  await tv.addStyleTag({ content: '#debug, #perf-badge { display: none !important; }' });

  await golfShot(first, 0, 0.45);
  await second.waitForSelector('.golf-ph.aim .pad', { timeout: 40000 });
  const before = await ball(firstName);
  // Wer wartet, zielt schon vor
  await first.waitForSelector('.prepad');
  const box = await first.locator('.prepad').boundingBox();
  await first.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await first.mouse.down();
  await first.mouse.move(box.x + box.width / 2 + Math.min(box.width, box.height) * 0.3, box.y + box.height / 2 - 20, { steps: 5 });
  await first.mouse.up();
  await first.waitForSelector('.prepad .help:has-text("Vorgemerkt")');

  await golfShot(second, 0, 0.7);
  await tv.waitForFunction(() => window.__seen.klack.length > 0, null, { timeout: 40000, polling: 'raf' });
  await shot(tv, `golf-stoss-${LOOK}`);
  await first.waitForSelector('.golf-ph.aim .gp-fire:not([hidden])', { timeout: 40000 });
  await tv.waitForTimeout(700);
  await shot(tv, `golf-stoss-${LOOK}-danach`);
  await shot(first, `golf-stoss-${LOOK}-handy`);

  const after = await ball(firstName);
  assert.ok(after.x > before.x + 100, `weggerollt: ${before.x} → ${after.x}`);
  const seen = await tv.evaluate(() => window.__seen);
  assert.ok(seen.klack[0] > 0.2);
  assert.equal(seen.stamps.length, 1, `genau eine Einblendung: ${seen.stamps}`);
  assert.match(seen.stamps[0], new RegExp(`${firstName}|${secondName}`));
  assert.ok((await first.evaluate(() => window.__buzz)).some((p) => JSON.stringify(p) === '[50,40,90]'), 'Handy brummt');
  assert.match(await first.locator('.pad .help').textContent(), new RegExp(`${secondName} hat deinen Ball weggeschubst`));
  // der vorgemerkte Schlag liegt an – gezeichnet ab der neuen Stelle; gekostet hat der Schubs nichts
  const state = await tv.evaluate((n) => {
    const g = window.__arena.instance;
    const id = g.logic.players.find((p) => p.name === n).id;
    return { current: g.logic.current === id, strokes: g.logic.strokes[id][0], aim: !!g.aim, arrow: g.d3?.scene.actors.arrowKey ?? null };
  }, firstName);
  assert.deepEqual([state.current, state.strokes, state.aim], [true, 1, true]);
  if (LOOK === '3d') assert.ok(state.arrow.includes(`|${after.x}|${after.y}|`), state.arrow);
  await first.click('.gp-fire');
  await first.waitForSelector('.golf-ph.aim .pad', { state: 'hidden', timeout: 15000 });
  await tv.waitForFunction((x) => {
    const l = window.__arena.instance.logic;
    return Object.values(l.balls).some((b) => b.lastRest[0] === x);
  }, after.x);
  assert.deepEqual(errors, []);
  for (const page of [anna, ben, tv]) await page.context().close();
});
