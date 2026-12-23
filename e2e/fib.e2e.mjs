// Flunkerfakten: Lobby → Spiel → Tipps mit Einsatz → Stempel-Auflösung → Wertung; Reconnect und Zeitablauf.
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

async function tipp(p, pick, bet) {
  await p.waitForSelector('.fib-btn', { timeout: 10000 });
  await p.click(`.fib-btn.${pick ? 'w' : 'l'}`);
  await p.click(`.fib-bet-opt.${bet}`);
  await p.click('.fib-send');
}

const chipScore = async (tv, name) => Number((await tv.locator(`.rounds-board .chip:has-text("${name}") .cs`).textContent()).replace('−', '-'));

test('Flunkerfakten: Tipps mit Einsatz, Reconnect, Stempel, persönliches Ergebnis, Zeitablauf', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Flunkerfakten', ['8', '15 s']);

  // Runde 1: Einleitung, dann die Behauptung mit Lügendetektor
  await tv.waitForSelector('.rounds-intro .fib-cat');
  await shot(tv, 'fib-0-intro');
  await anna.waitForSelector('.fib-btn', { timeout: 10000 });
  await tv.waitForSelector('.fib-card .fib-q');
  const statement = (await tv.locator('.fib-card .fib-q').textContent()).trim();
  assert.equal((await anna.locator('.fib-stmt').textContent()).trim(), statement, 'Handy zeigt dieselbe Aussage');
  assert.equal(await anna.locator('.fib-send').isDisabled(), true, 'ohne Wahl kein Abgeben');
  await anna.click('.fib-btn.w');
  await anna.click('.fib-bet-opt.sure');
  assert.match(await anna.textContent('.fib-risk'), /sicher · richtig \+3 · falsch −1/);
  assert.equal(await anna.getAttribute('.fib-btn.w', 'aria-pressed'), 'true');
  assert.equal(await tv.locator('.fib-needle').evaluate((el) => getComputedStyle(el).animationName), 'none');
  await shot(anna, 'fib-phone-answer');
  await anna.click('.fib-send');
  await anna.waitForSelector('text=Antwort ist drin');
  assert.match(await anna.locator('.kw-mine b').textContent(), /WAHR · sicher/);
  await shot(anna, 'fib-phone-sent');
  await tv.waitForSelector('.rs-player.done');
  await shot(tv, 'fib-1-prompt');
  // Detektor: WAHR und GELOGEN stehen frei unter dem farbigen Bogen
  const gap = await tv.locator('.fib-gauge svg').evaluate((svg) => {
    const arcs = [...svg.querySelectorAll('path')].map((p) => { const b = p.getBBox(); return b.y + b.height + 9; }); // 9 = halbe Strichbreite
    return Math.min(...[...svg.querySelectorAll('text')].map((t) => t.getBBox().y)) - Math.max(...arcs);
  });
  assert.ok(gap >= 8, `Abstand Bogen–Schrift: ${gap}`);

  // Ben lädt mitten in der Runde neu → bekommt die Eingabe wieder
  await ben.waitForSelector('.fib-btn');
  await ben.reload();
  await ben.waitForSelector('.fib-btn', { timeout: 10000 });
  await tipp(ben, false, 'safe');

  // Auflösung: Stempel, Erklärung, Zeilen
  await tv.waitForSelector('.fib-stamp', { timeout: 6000 });
  const truth = await tv.locator('.fib-stamp').evaluate((el) => el.classList.contains('true'));
  // Bis zum Aufschlag verrät nichts die Lösung: Abdruck und farbiges Kissen erscheinen erst mit ihm, die Erklärung danach
  const seen = await tv.evaluate(() => {
    const anims = document.querySelector('.fib-verdict').parentElement.getAnimations({ subtree: true });
    const at = (sel) => anims.find((a) => a.effect.target.matches(sel));
    const hit = at('.fib-stamp').effect.getComputedTiming().delay;
    const was = [];
    for (const t of [0, hit - 200, hit - 1, hit + 60]) {
      for (const a of anims) { a.pause(); a.currentTime = t; }
      was.push(['.fib-stamp', '.fib-pad', '.fib-x', '.fib-tool'].map((sel) => Number(getComputedStyle(document.querySelector(sel)).opacity)));
    }
    for (const a of anims) a.play();
    return was;
  });
  for (const [ink, pad, text] of seen.slice(0, 3)) assert.deepEqual([ink, pad, text], [0, 0, 0], JSON.stringify(seen));
  assert.deepEqual(seen[3], [1, 1, 0, 1], 'beim Aufschlag: Abdruck und Kissen da, Stempel sitzt');
  await tv.waitForSelector('.fib-rows .rr >> nth=1');
  await tv.waitForTimeout(2600);
  await shot(tv, 'fib-2-reveal');
  assert.equal(await tv.locator('.fib-stamp').textContent(), truth ? 'WAHR' : 'GELOGEN');
  assert.ok((await tv.locator('.fib-x').textContent()).length > 10);

  // Wertung: Anna WAHR/sicher (früher), Ben GELOGEN/vorsichtig
  const expect = truth ? { Anna: 3 + 1, Ben: 0 } : { Anna: -1, Ben: 1 + 1 };
  await anna.waitForSelector('.fib-res', { timeout: 8000 });
  await ben.waitForSelector('.fib-res', { timeout: 8000 });
  const summary = await anna.locator('.fib-summary b').allTextContents();
  assert.deepEqual(summary.slice(0, 2), ['WAHR', truth ? 'WAHR' : 'GELOGEN']);
  await shot(anna, 'fib-phone-result');
  await shot(ben, 'fib-phone-result-2');
  const pts = (g) => (g > 0 ? `+${g}` : g < 0 ? `−${-g}` : '±0');
  assert.ok((await anna.locator('.fib-rpts').textContent()).startsWith(pts(expect.Anna)));
  assert.ok((await ben.locator('.fib-rpts').textContent()).startsWith(pts(expect.Ben)));
  assert.equal((await anna.locator('.fib-rhead').textContent()).trim(), truth ? 'Richtig!' : 'Reingefallen!');
  await tv.waitForTimeout(1200);
  assert.equal(await chipScore(tv, 'Anna'), expect.Anna);
  assert.equal(await chipScore(tv, 'Ben'), expect.Ben);

  // Runde 2: niemand tippt → Zeitablauf, Auflösung ohne Punkte
  await anna.waitForSelector('.fib-btn', { timeout: 15000 });
  // Zeit-Kapsel in der Kopfleiste läuft die ganze Antwortphase – warten, bis die letzten 10 Sekunden laufen
  await tv.waitForFunction(() => { const s = document.querySelector('.rounds-secs:not([hidden])'); return s && Number(s.textContent) <= 10; }, null, { timeout: 45000 });
  await shot(tv, 'fib-3-countdown');
  await tv.waitForSelector('.fib-stamp', { timeout: 12000 });
  await anna.waitForSelector('.fib-res.none', { timeout: 10000 });
  assert.match(await anna.locator('.fib-rhead').textContent(), /Kein Tipp/);
  assert.equal(await tv.locator('.fib-rows .rr').count(), 2, 'beide als „kein Tipp“ gelistet');
  assert.equal(await chipScore(tv, 'Anna'), expect.Anna);
  await shot(tv, 'fib-4-timeout');

  // Spielleitung überspringt den Rest → Ergebnis
  for (let i = 0; i < 40; i++) {
    if (!(await tv.locator('.rounds').count())) break;
    await leaderMenu(anna, 'Zug überspringen').catch(() => {});
    await tv.waitForTimeout(750);
  }
  await tv.waitForFunction(() => !document.querySelector('.rounds'), null, { timeout: 15000 });
  await tv.waitForTimeout(1500);
  await shot(tv, 'fib-5-end');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});
