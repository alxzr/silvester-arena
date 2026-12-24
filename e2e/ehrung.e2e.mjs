// Ehrung nach einer Runde: Zeilentausch auf dem Zettel, „Weiter“ mitten in der Bewegung, Neuaufbau ohne Wiederholung, Ruhe im
// Sparmodus und kleine Regungen danach – in der flachen Fassung und, wenn das Chromium WebGL kann, auch in 3D.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, startGame, ceremonyDone } from './harness.mjs';

let server;
let browser;
let webgl;
before(async () => {
  server = await startServer();
  browser = await launch({ gl: true });
  const page = await browser.newPage();
  webgl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
  await page.close();
});
after(async () => {
  await browser?.close();
  server?.stop();
});

async function party(names, query, { reduced = false } = {}) {
  const errors = [];
  const tv = await openTv(browser, server.base, `?debug=1&season=on&${query}`, errors);
  if (reduced) await tv.emulateMedia({ reducedMotion: 'reduce' });
  const phones = [];
  for (const n of names) phones.push(await openPhone(browser, server.base, n, errors));
  await tv.waitForSelector(`.slot.filled >> nth=${names.length - 1}`);
  return { tv, phones, end: async () => {
    assert.deepEqual(errors.filter((e) => !/WebGL|CONTEXT_LOST|KHR_parallel/i.test(e)), []);
    for (const p of [...phones, tv]) await p.context().close();
  } };
}
async function finish({ tv, phones }, places) {
  await startGame(phones[0], 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena.mode === 'game');
  await tv.evaluate((p) => window.__arena.finishGame(p, [], ['7 Punkte', '12 Punkte', '30 Punkte', '0 Punkte']), places);
  await tv.waitForSelector('.results');
}
const phase = (tv) => tv.evaluate(() => import('/tv/podium/host.js').then((h) => h.currentPodium()?.phase ?? null));
/** Zeilen des Zettels, wie sie gerade von oben nach unten zu sehen sind. */
const rows = (tv) => tv.evaluate(() => [...document.querySelectorAll('.mix-race li')].map((li) => [li.getBoundingClientRect().top, li.querySelector('.nm').textContent]).sort((a, b) => a[0] - b[0]).map(([, n]) => n).join(' '));
/** Was sich in der Ergebnisansicht noch bewegt (ohne die Regungen danach). */
const moving = (tv) => tv.evaluate(() => document.getAnimations().filter((a) => a.animationName && a.playState === 'running' && a.effect.target.closest('.results')).map((a) => a.animationName));

for (const mode of ['2d', '3d']) {
  const gate = (t) => mode === '3d' && !webgl && (t.skip('dieses Chromium hat kein WebGL 2'), true);

  test(`${mode}: Zeilen stehen erst in der alten, dann in der neuen Reihenfolge; Neuaufbau wiederholt nichts; danach regt sich jemand`, async (t) => {
    if (gate(t)) return;
    const p = await party(['Anna', 'Ben', 'Cleo', 'Dave'], `podest=${mode}`);
    const { tv, phones } = p;
    await finish(p, [1, 2, 3, 4]);
    await ceremonyDone(tv);
    await phones[0].click('#next');
    await tv.waitForSelector('.lobby');
    await finish(p, [4, 3, 1, 2]);
    assert.equal(await rows(tv), 'Anna Ben Cleo Dave');
    // Neuaufbau mitten in der Ehrung: Sie läuft an derselben Stelle weiter
    await tv.waitForTimeout(1500);
    await tv.evaluate(() => { document.querySelector('.results').dataset.old = '1'; });
    await phones[3].reload();
    await tv.waitForSelector('.results:not([data-old])');
    const late = await tv.evaluate(() => {
      const gone = parseFloat(document.querySelector('.results').style.getPropertyValue('--gone'));
      const head = document.querySelector('.res-head').getAnimations()[0];
      return { gone, replay: !!document.querySelector('.results.replay'), head: !head || head.playState === 'finished' };
    });
    assert.ok(late.gone >= 1500 && !late.replay, JSON.stringify(late));
    assert.equal(late.head, true, 'die Überschrift fliegt nicht noch einmal ein');
    await ceremonyDone(tv);
    assert.equal(await rows(tv), 'Cleo Anna Ben Dave');
    assert.deepEqual(await tv.locator('.ev-total').allInnerTexts(), ['13', '11', '9', '7']);
    assert.equal(await tv.locator('.ev-fly:visible').count(), 0);
    // Neuaufbau danach: gleich das Endbild
    await tv.evaluate(() => { document.querySelector('.results').dataset.old = '1'; });
    await phones[3].reload();
    await tv.waitForSelector('.results.replay:not([data-old])');
    assert.deepEqual(await moving(tv), []);
    // Ab und zu rührt sich eine Figur, ohne dass eine Grafikfläche offen wäre
    const seen = await tv.waitForFunction(() => {
      const a = document.getAnimations().find((x) => !x.animationName && x.effect?.target?.matches('.fig, .pod-who'));
      return a && { ms: a.effect.getTiming().duration, props: [...new Set(a.effect.getKeyframes().flatMap((k) => Object.keys(k)))] };
    }, null, { timeout: 15_000 }).then((h) => h.jsonValue());
    assert.ok(seen.ms <= 1500 && seen.props.every((k) => ['offset', 'computedOffset', 'easing', 'composite', 'transform'].includes(k)), JSON.stringify(seen));
    assert.equal(await phase(tv), mode === '3d' ? 'still' : null);
    if (mode === '3d') assert.equal(await tv.evaluate(() => import('/tv/podium/host.js').then((h) => h.currentPodium().surface)), null);
    await p.end();
  });

  test(`${mode}: „Weiter“ mitten in der Ehrung führt zum Endbild, das nächste zur Lobby – Handy und Fernbedienung`, async (t) => {
    if (gate(t)) return;
    const p = await party(['Anna', 'Ben', 'Cleo'], `podest=${mode}`);
    const { tv, phones } = p;
    for (const [wait, press] of [[1500, () => phones[0].click('#next')], [200, () => tv.keyboard.press('Enter')]]) {
      await finish(p, [2, 1, 3]);
      await tv.waitForTimeout(wait);
      await press();
      await tv.waitForSelector('.results.replay', { timeout: 1500 });
      assert.equal(await tv.evaluate(() => window.__arena.mode), 'results');
      assert.deepEqual(await moving(tv), []);
      assert.ok((await tv.locator('.pod .award').allTextContents()).some((s) => /^12 punkte$/i.test(s.trim())));
      if (mode === '3d') {
        await tv.waitForFunction(() => document.querySelectorAll('.podium-3d .fig').length === 3, null, { timeout: 15_000 });
        assert.equal(await phase(tv), 'still');
        assert.equal(await tv.locator('.pod.in').count(), 3);
      }
      assert.equal(await tv.evaluate(() => window.__arena.music.want), 'tusch', 'der Tusch wartet nicht weiter');
      await tv.waitForTimeout(1300); // Doppeldruck-Sperre der Fernbedienung
      await press();
      await tv.waitForSelector('.lobby');
    }
    await p.end();
  });

  test(`${mode}: reduzierte Bewegung zeigt sofort das Endbild und bleibt still`, async (t) => {
    if (gate(t)) return;
    const p = await party(['Anna', 'Ben'], `podest=${mode}`, { reduced: true });
    await finish(p, [1, 1]);
    assert.equal(await p.tv.locator('.results.replay').count(), 1);
    assert.deepEqual(await moving(p.tv), []);
    await p.tv.waitForTimeout(3500);
    assert.equal(await p.tv.evaluate(() => document.getAnimations().filter((a) => !a.animationName && a.effect?.target?.matches('.fig, .pod-who')).length), 0);
    await p.phones[0].click('#next');
    await p.tv.waitForSelector('.lobby');
    await p.end();
  });
}
