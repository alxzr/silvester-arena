// Spielkarten: Art und Dauer, „heute gespielt“; gewählte Optionen gehen ans TV-Plakat und bleiben über einen
// Leitungswechsel (und für den Start per Fernbedienung) erhalten.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, ceremonyDone, handOver, singleGames, joinAs } from './harness.mjs';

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

/** Karte aufklappen (bleibt offen, wenn der TV das Spiel schon im Blick hat). */
async function open(card) {
  if (await card.locator('.head').getAttribute('aria-expanded') !== 'true') await card.locator('.head').click();
}
const closeAll = (pages) => () => Promise.all(pages.map((p) => p.context().close().catch(() => {})));

test('Spielkarte: „1–4 Leute · Quiz · ca. … Min“, Optionen ans Plakat, gemerkt über Leitungswechsel, „heute gespielt“', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  t.after(closeAll([tv, anna, ben]));
  await tv.waitForSelector('.slot.filled >> nth=1');
  const card = (p) => p.locator('.catalog .game-card', { hasText: 'Schätzeisen' });
  await singleGames(anna);
  await open(card(anna));
  assert.equal(await card(anna).locator('.gcf-full').textContent(), '1–4 Leute · Quiz · ca. 5 Min');
  await card(anna).locator('.seg[aria-label="Fragen"] button:text-is("12")').click();
  assert.equal(await card(anna).locator('.gcf-full').textContent(), '1–4 Leute · Quiz · ca. 7 Min', 'Dauer folgt der Option');
  await tv.waitForSelector('.poster-facts >> text=Fragen: 12');
  await tv.waitForSelector('.poster-facts >> text=Quiz · ca. 7 Min');
  // Leitungswechsel: Ben sieht Annas Wahl
  await handOver(anna, 'Ben');
  await ben.waitForSelector('.catalog');
  await open(card(ben));
  await ben.waitForSelector('.catalog .open .seg[aria-label="Fragen"] button.on:text-is("12")');
  // Start per Fernbedienung nimmt die gemerkten Optionen
  await tv.waitForTimeout(1300);
  await tv.keyboard.press('Enter');
  await tv.keyboard.press('ArrowDown');
  await tv.waitForTimeout(1300);
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('.lobby.remote-pick .gp.focus[data-id="estimate"]'); // Ben hat Schätzeisen offen
  await tv.waitForTimeout(1300);
  await tv.keyboard.press('Enter');
  await tv.waitForFunction(() => window.__arena.game === 'estimate');
  assert.equal((await tv.evaluate(() => window.__arena.gameOptions)).rounds, 12);
  await tv.evaluate(() => window.__arena.finishGame());
  await ceremonyDone(tv); // vorher führt OK nur zum Endbild
  await tv.waitForTimeout(1300);
  await tv.keyboard.press('Enter');
  await tv.waitForFunction(() => window.__arena.mode === 'lobby');
  // Marke „heute gespielt“ auf der Kachel und dem Plakat
  await singleGames(ben); // zurück in der Lobby steht wieder der Mix voreingestellt
  await ben.waitForSelector('.catalog .game-card:has-text("Schätzeisen") .played-tag');
  await open(card(ben));
  await tv.waitForSelector('.poster-facts .pf-played >> text=heute gespielt');
  await shot(tv, 'cards-1-poster');
  await shot(ben, 'cards-1-phone');
  assert.deepEqual(errors, []);
});

test('Kartenzeile „1–4 Leute · Quiz · ca. … Min“ bleibt am 360-px-Handy einzeilig und ganz sichtbar – jedes Spiel, längste Optionen', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const anna = await ctx.newPage();
  await anna.goto(`${server.base}/`);
  await joinAs(anna, 'Anna');
  t.after(closeAll([tv, anna]));
  await singleGames(anna);
  await anna.waitForSelector('.catalog .game-card');
  const titles = await anna.locator('.catalog .game-card .gc-title > span').allTextContents();
  assert.ok(titles.length >= 12, `alle Spiele: ${titles}`);
  for (const title of titles) {
    const card = anna.locator('.catalog .game-card', { hasText: title });
    await open(card);
    // je Option die letzte Wahl (meist die längste Partie → zweistellige Minuten)
    for (const seg of await card.locator('.seg').all()) await seg.locator('button').last().click();
    const facts = card.locator('.gcf-full');
    await facts.waitFor({ state: 'visible' });
    const text = await facts.textContent();
    assert.match(text, /^\d(–\d)? Leute · \S+ · ca\. \d+ Min$/, `${title}: ${text}`);
    await anna.waitForTimeout(400); // Optionen gehen an den TV, der Katalog kommt neu – erst danach messen
    await facts.waitFor({ state: 'visible' });
    const m = await facts.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const head = el.closest('.head').getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const lines = [...range.getClientRects()];
      const tops = lines.map((l) => l.top).sort((a, b) => a - b).filter((y, i, a) => !i || y - a[i - 1] > 4); // Zeilen, nicht Rundungsreste
      const box = el.parentElement; // .gc-facts (die Zeile selbst ist inline)
      return { lines: tops.length, sw: box.scrollWidth, cw: box.clientWidth, right: Math.max(...lines.map((l) => l.right)), headRight: head.right, left: r.left, headLeft: head.left, vw: innerWidth };
    });
    assert.equal(m.lines, 1, `${title}: „${text}“ bricht um ${JSON.stringify(m)}`);
    assert.ok(m.sw <= m.cw + 1, `${title}: „${text}“ abgeschnitten (${m.sw} > ${m.cw})`);
    assert.ok(m.right <= Math.min(m.headRight, m.vw) + 1 && m.left >= m.headLeft - 1, `${title}: „${text}“ ragt aus der Karte ${JSON.stringify(m)}`);
  }
  await shot(anna, 'cards-2-phone-360');
  assert.deepEqual(errors, []);
});
