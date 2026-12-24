// Das Handy verrät das Ergebnis nicht vor dem Fernseher: Bis der Sieger auf dem Podest steht, kommt nichts über die Leitung, was
// Platz oder Punkte zeigt – und danach, beim Abkürzen und ohne Show kommt es sofort, auch wenn der Timer des TV verschläft.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, startGame, leaderMenu, ceremonyDone } from './harness.mjs';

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

afterEach(async () => { for (const c of browser.contexts()) await c.close(); }); // auch nach einem Fehlschlag: die Plätze gehören dem nächsten Test

const SPOILERS = ['place', 'award', 'total', 'board', 'highlights', 'solo', 'scoreLabel', 'winners', 'awards', 'count'];
const TEASE = 'Schau auf den Fernseher!';

async function party(names, query = '', { reduced = false } = {}) {
  const errors = [];
  const tv = await openTv(browser, server.base, `?debug=1&season=off${query.includes('podest') ? '' : '&podest=2d'}${query}`, errors);
  if (reduced) await tv.emulateMedia({ reducedMotion: 'reduce' });
  const phones = [];
  for (const n of names) {
    const p = await openPhone(browser, server.base, n, errors);
    // Alles mitlesen, was die Seite an Ergebnis-Ansichten bekommt (die Seite selbst merkt sich nur die letzte)
    p.views = [];
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Network.enable');
    cdp.on('Network.webSocketFrameReceived', ({ response }) => {
      if (/"view":"(results|finale)"/.test(response.payloadData)) p.views.push(response.payloadData);
    });
    phones.push(p);
  }
  await tv.waitForSelector(`.slot.filled >> nth=${names.length - 1}`);
  return { tv, phones, end: async () => {
    assert.deepEqual(errors, []);
    for (const p of [...phones, tv]) await p.context().close();
  } };
}
async function finish({ tv, phones }, places) {
  await startGame(phones[0], 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena.mode === 'game');
  for (const p of phones) p.views.length = 0;
  // Uhr des TV: wann der Sieger auf seinem Karton landet
  await tv.evaluate((p) => { window.__t0 = performance.now(); window.__arena.finishGame(p, undefined, ['7 Punkte', '12 Punkte', '30 Punkte', '0 Punkte']); }, places);
  await tv.waitForSelector('.results');
}
const secret = (tv) => tv.evaluate(() => window.__arena.secret);
const h1 = (p) => p.locator('#root h1, main h1, h1').first().innerText();
const pill = (p) => p.locator('#pts').count().then((n) => (n ? p.locator('#pts').innerText() : null));
function noSpoilers(p) {
  assert.ok(p.views.length, 'es kam eine Ansicht');
  for (const v of p.views) for (const k of SPOILERS) assert.doesNotMatch(v.replace(/"mix":\{.*?\}/, ''), new RegExp(`"${k}":`), v.slice(0, 200));
}

test('Runde: Handys warten mit Platz, Punkten und Rangliste, bis der Sieger oben steht; Neuladen verrät nichts', async () => {
  const p = await party(['Anna', 'Ben', 'Cleo', 'Dave']);
  const { tv, phones } = p;
  const [anna, ben] = phones;
  await finish(p, [1, 2, 3, 4]);
  await anna.waitForSelector('.result-phone');
  await anna.waitForFunction(() => document.querySelector('#pts')?.innerText.trim() === '10');
  await ceremonyDone(tv);
  await anna.click('#next');
  await tv.waitForSelector('.lobby');

  await finish(p, [4, 1, 2, 3]);
  for (const x of phones) await x.waitForSelector('.tease-phone');
  assert.equal(await h1(anna), TEASE);
  assert.equal(await pill(anna), '10', 'die Kopfzeile zählt noch nicht weiter');
  assert.equal(await anna.locator('#next').innerText().then((s) => s.trim()), 'Weiter');
  assert.equal(await anna.locator('#menu-btn').isVisible(), true);
  assert.equal(await ben.locator('#next').count(), 0);
  await ben.reload();
  await ben.waitForSelector('.tease-phone');
  assert.equal(await pill(ben), null, 'nach dem Neuladen auch keine Punkte in der Kopfzeile');
  if (await secret(tv)) for (const x of phones) noSpoilers(x);
  await ben.waitForSelector('.result-phone');
  const at = await tv.evaluate(() => performance.now() - window.__t0 - Number(document.querySelector('.results').dataset.winnerAt || 0));
  assert.ok(at >= 700, `Sieger steht schon (${Math.round(at)} ms)`);
  assert.equal(await h1(ben), 'Platz 1');
  await anna.waitForSelector('.result-phone');
  assert.equal(await pill(anna), '11');
  assert.equal(await tv.evaluate(() => window.__arena.ceremony), true, 'der Zettel am TV zählt noch');
  await p.end();
});

test('Abkürzen: „Weiter“ am Handy und OK zeigen das Ergebnis sofort überall; ein Doppeltipp überspringt es nicht', async () => {
  const p = await party(['Anna', 'Ben', 'Cleo']);
  const { tv, phones: [anna, ben] } = p;
  for (const press of [() => anna.click('#next'), () => tv.keyboard.press('Enter')]) {
    await finish(p, [2, 1, 3]);
    await ben.waitForSelector('.tease-phone');
    await tv.waitForTimeout(500);
    assert.equal(await secret(tv), true);
    await press();
    await ben.waitForSelector('.result-phone', { timeout: 1000 });
    await anna.waitForSelector('.result-phone', { timeout: 1000 });
    assert.equal(await tv.locator('.results.replay').count(), 1);
    await anna.locator('#next').evaluate((b) => b.click());
    await tv.waitForTimeout(1300);
    if (await tv.evaluate(() => window.__arena.mode) === 'results') await anna.click('#next');
    await tv.waitForSelector('.lobby');
  }
  // Doppeltipp der Leitung: zwei „Weiter“ direkt hintereinander
  await finish(p, [2, 1, 3]);
  await anna.waitForSelector('.tease-phone');
  await anna.click('#next');
  await anna.waitForSelector('.result-phone');
  await anna.locator('#next').evaluate((b) => b.click());
  await tv.waitForTimeout(300);
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'results');
  await p.end();
});

test('Ohne Show (reduzierte Bewegung) kommt das Ergebnis gleich; allein gespielt bleibt der Solo-Rekord bis zur Landung geheim', async () => {
  const calm = await party(['Anna', 'Ben'], '', { reduced: true });
  await finish(calm, [2, 1]);
  await calm.phones[1].waitForSelector('.result-phone', { timeout: 1500 });
  assert.ok(calm.phones[1].views.every((v) => !v.includes('"wait":true')));
  await calm.end();
  const solo = await party(['Anna']);
  await finish(solo, [1]);
  await solo.phones[0].waitForSelector('.tease-phone');
  assert.match(await solo.phones[0].innerText('.tease-phone'), /was deine Partie wert war/);
  noSpoilers({ views: solo.phones[0].views.slice(0, 1) });
  await solo.phones[0].waitForSelector('.result-phone');
  await solo.end();
});

test('Nichts bleibt hängen: Timer des TV verschlafen, Aussetzen und Siegerehrung mitten in der Show', async () => {
  const p = await party(['Anna', 'Ben', 'Cleo']);
  const { tv, phones: [anna, ben, cleo] } = p;
  // Wer mitten in der Show aussetzt und zurückkommt, sieht den Stand, der gerade gilt
  await finish(p, [2, 1, 3]);
  await cleo.waitForSelector('.tease-phone');
  await cleo.click('#self-btn');
  await cleo.click('text=Ich setze aus');
  await cleo.waitForSelector('.away-page');
  await cleo.click('#back');
  await cleo.waitForSelector((await secret(tv)) ? '.tease-phone, .result-phone' : '.result-phone');
  await cleo.waitForSelector('.result-phone');
  await ceremonyDone(tv);
  await anna.click('#next');
  await tv.waitForSelector('.lobby');
  // Kein einziger Timer des TV läuft mehr: Der nächste Herzschlag eines Handys löst die Auflösung aus
  await finish(p, [2, 1, 3]);
  await ben.waitForSelector('.tease-phone');
  await tv.evaluate(() => { const last = setTimeout(() => {}, 0); for (let i = 1; i <= last; i++) clearTimeout(i); });
  await ben.waitForSelector('.result-phone', { timeout: 15_000 });
  await anna.waitForSelector('.result-phone');
  await p.end();
});

test('Siegerehrung: auch der Abendsieg bleibt am Handy geheim, bis er am Fernseher feststeht', async () => {
  const p = await party(['Anna', 'Ben', 'Cleo']);
  const { tv, phones: [anna, ben] } = p;
  await finish(p, [2, 1, 3]);
  await anna.waitForSelector('.tease-phone');
  // mitten in der Ergebnis-Show den Abend beenden
  await leaderMenu(anna, 'Abend beenden → Siegerehrung');
  await anna.click('text=/^Zur Siegerehrung$/');
  await tv.waitForSelector('.finale');
  for (const x of [anna, ben]) await x.waitForFunction(() => /Siegerehrung/.test(document.querySelector('.tease-phone .kicker')?.textContent ?? ''));
  assert.equal(await h1(ben), TEASE);
  assert.equal(await secret(tv), true);
  const views = ben.views.filter((v) => v.includes('"view":"finale"'));
  assert.ok(views.length);
  noSpoilers({ views });
  await ben.waitForSelector('.finale-phone.win');
  await anna.waitForSelector('.finale-phone #next');
  await tv.waitForFunction(() => window.__arena.finaleReady);
  await anna.click('#next');
  await tv.waitForSelector('.lobby');
  await p.end();
});

test('Siegerehrung mit 3D-Bühne: „Weiter“ der Leitung führt zur Urkunde und löst auch am Handy auf', async (t) => {
  const plain = browser;
  browser = await launch({ gl: true });
  try {
    const p = await party(['Anna', 'Ben', 'Cleo'], '&podest=3d');
    const { tv, phones: [anna, ben] } = p;
    if (!(await tv.evaluate(() => !!document.createElement('canvas').getContext('webgl2')))) return t.skip('dieses Chromium hat kein WebGL 2');
    await finish(p, [2, 1, 3]);
    await ceremonyDone(tv);
    await leaderMenu(anna, 'Abend beenden → Siegerehrung');
    await anna.click('text=/^Zur Siegerehrung$/');
    await tv.waitForSelector('.finale.showing');
    await anna.waitForSelector('.tease-phone #next');
    assert.equal(await ben.locator('.tease-phone #next').count(), 0);
    await anna.click('#next'); // noch gesperrt (Doppeltipp): Der Knopf geht danach wieder
    await anna.waitForFunction(() => document.querySelector('.tease-phone #next')?.disabled === false);
    await tv.waitForTimeout(1600);
    assert.equal(await secret(tv), true);
    await anna.click('.tease-phone #next');
    await ben.waitForSelector('.finale-phone.win', { timeout: 1500 });
    await anna.waitForSelector('.finale-phone #next');
    assert.equal(await tv.locator('.finale.showing').count(), 0);
    await p.end();
  } finally {
    await browser.close();
    browser = plain;
  }
});
