// Layout-Prüfungen für den TV (1920×1080): nichts überlappt, nichts wird abgeschnitten –
// Lobby mit vier langen Namen und Punkten, Flunkerfakten-Auflösung, Podest mit Gleichstand.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, startGame, ceremonyDone } from './harness.mjs';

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

const NAMES = ['Maximiliana', 'Bartholomäus', 'Chrysanthemu', 'Annegretchen'];

/** Ist der Text eines Elements vollständig sichtbar (kein Ellipsis-Abschnitt)? */
const clipped = (sel) => [...document.querySelectorAll(sel)].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent);

test('Lobby: deckende Namensschilder, ausgewogenes Sticker-Raster, Abendwertung passt', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off&debug=1', errors);
  const phones = [];
  for (const n of NAMES) phones.push(await openPhone(browser, server.base, n, errors));
  await tv.waitForSelector('.slot.filled >> nth=3');
  // Ankommen (keine Punkte, kein Spiel im Blick): großer QR-Zettel
  const qrArrive = await tv.evaluate(() => { const b = document.querySelector('.lobby.arrive .join-card .qr').getBoundingClientRect(); return Math.min(b.width, b.height); });
  assert.ok(qrArrive >= 400, `QR-Code beim Ankommen groß (${qrArrive}px)`);
  // Punkte holen, damit die Abendwertung gefüllt ist
  await startGame(phones[0], 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena?.mode === 'game');
  await tv.evaluate(() => window.__arena.finishGame([1, 2, 2, 4]));
  await tv.waitForSelector('.results');
  await ceremonyDone(tv);
  await phones[0].click('#next');
  await tv.waitForSelector('.standings li >> nth=3');
  await tv.waitForTimeout(1500); // Einblendungen abwarten
  const m = await tv.evaluate((clippedSrc) => {
    const clip = new Function(`return (${clippedSrc})`)();
    const r = (el) => el.getBoundingClientRect();
    // Sticker sind leicht gekippt: Reihen und Ränder über die Mitte (bleibt beim Drehen gleich) und die ungedrehte Breite
    const pills = [...document.querySelectorAll('.lobby .gp')].map((el) => {
      const b = r(el);
      const cx = (b.left + b.right) / 2;
      const cy = (b.top + b.bottom) / 2;
      return { cy: Math.round(cy / 20), left: cx - el.offsetWidth / 2, right: cx + el.offsetWidth / 2, top: cy - el.offsetHeight / 2, bottom: cy + el.offsetHeight / 2 };
    });
    const rows = [...new Set(pills.map((p) => p.cy))];
    const last = pills.filter((p) => p.cy === rows.at(-1));
    const box = r(document.querySelector('.lobby .game-pills'));
    const lobby = r(document.querySelector('.lobby'));
    const standings = r(document.querySelector('.lobby .standings'));
    const lastLi = r(document.querySelector('.lobby .standings li:last-child'));
    const qr = r(document.querySelector('.join-card .qr'));
    const slotBg = [...document.querySelectorAll('.slot.filled .sign')].map((el) => getComputedStyle(el).backgroundColor);
    const overlap = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    let pillOverlap = false;
    pills.forEach((a, i) => pills.forEach((b, j) => { if (i < j && overlap(a, b)) pillOverlap = true; }));
    return {
      count: pills.length, rows: rows.length, perRow: rows.map((t) => pills.filter((p) => p.cy === t).length),
      leftGap: last[0].left - box.left, rightGap: box.right - last.at(-1).right,
      pillOverflow: pills.some((p) => p.right > box.right + 1 || p.left < box.left - 1),
      pillOverlap,
      standingsInside: standings.bottom <= lobby.bottom + 1 && lastLi.bottom <= standings.bottom + 1,
      clippedNames: clip('.standings .nm'),
      qr: Math.min(qr.width, qr.height),
      slotBg,
    };
  }, clipped.toString());
  assert.equal(m.count, 12);
  assert.deepEqual(m.perRow, [4, 4, 4], `4 Spalten, drei volle Reihen: ${JSON.stringify(m)}`);
  assert.ok(Math.abs(m.leftGap - m.rightGap) < 3, `letzte Reihe mittig: ${m.leftGap} / ${m.rightGap}`);
  assert.ok(!m.pillOverflow && !m.pillOverlap, 'Kacheln liegen im Raster ohne Überlappung');
  assert.ok(m.standingsInside, 'Abendwertung wird nicht abgeschnitten');
  assert.deepEqual(m.clippedNames, [], 'Namen (12 Zeichen) passen in die Abendwertung');
  // Auswahl-Zustand (es gibt Punkte): kleiner QR-Zettel links – beim Ankommen ist er groß (eigener Test unten)
  assert.ok(m.qr >= 200, `QR-Code bleibt scannbar (${m.qr}px)`);
  // Feuerwerk liegt hinter den Karten: Namensschilder sind deckendes Papier (rgb, nicht rgba)
  for (const bg of m.slotBg) assert.match(bg, /^rgb\(/, `deckendes Namensschild: ${bg}`);
  assert.deepEqual(errors, []);
  for (const p of [...phones, tv]) await p.context().close();
});

test('Podest: lange Namen und Gleichstand werden nicht abgeschnitten, Spiel- und Abendpunkte getrennt', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off&debug=1', errors);
  const phones = [];
  for (const n of NAMES) phones.push(await openPhone(browser, server.base, n, errors));
  await tv.waitForSelector('.slot.filled >> nth=3');
  await startGame(phones[0], 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena?.mode === 'game');
  await tv.evaluate(() => window.__arena.finishGame([1, 1, 3, 4]));
  await tv.waitForSelector('.results .pod.p4');
  // „Gesamt heute“: Im Text steht von Anfang an die Endsumme, auch wenn die Ziffern sichtbar hochzählen
  const early = await tv.evaluate(() => [...document.querySelectorAll('.evening .ev-total')].map((el) => el.textContent));
  const totals = await tv.evaluate(() => window.__arena.players.map((p) => p.total).sort((a, b) => b - a).map(String));
  assert.deepEqual(early, totals, 'Endsummen im Text');
  await ceremonyDone(tv);
  const res = await tv.evaluate((clippedSrc) => {
    const clip = new Function(`return (${clippedSrc})`)();
    const pods = [...document.querySelectorAll('.pod')].map((el) => ({ place: el.querySelector('.pod-num').textContent, h: el.querySelector('.pod-block').offsetHeight, crown: el.querySelector('.avatar').dataset.hat === 'krone' }));
    return {
      clipped: clip('.pod .name, .evening .nm'),
      stamps: [...document.querySelectorAll('.pod .award')].map((el) => el.textContent.trim()),
      pods,
      gains: [...document.querySelectorAll('.evening .ev-gain')].map((el) => el.textContent.trim()),
      cols: [...document.querySelectorAll('.evening .ev-cols span')].map((el) => el.textContent).join(' '),
      colGap: (() => {
        const [d, g] = [...document.querySelectorAll('.evening .ev-cols span')].map((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); });
        return g.left - d.right;
      })(),
    };
  }, clipped.toString());
  assert.deepEqual(res.clipped, [], 'Namen auf dem Podest und in der Abendwertung vollständig');
  assert.ok(res.stamps.every((t) => !/Abendpunkt/.test(t)), `Podest zeigt Spielpunkte: ${res.stamps}`);
  assert.equal(res.cols, 'Dazu Gesamt');
  assert.ok(res.colGap >= 12, `„Dazu“ und „Gesamt“ sichtbar getrennt: ${res.colGap}px`);
  assert.deepEqual(res.gains, ['+10', '+10', '+3', '+1']);
  // Gleichstand auf Platz 1: gleich hohe Kartons, beide mit Krone
  const firsts = res.pods.filter((x) => x.place === '1');
  assert.equal(firsts.length, 2);
  assert.equal(firsts[0].h, firsts[1].h);
  assert.ok(firsts.every((x) => x.crown));
  assert.deepEqual(errors, []);
  for (const p of [...phones, tv]) await p.context().close();
});

test('Flunkerfakten-Auflösung: einheitliche Rundengewinne, sortiert, Stempel verdeckt keinen Text', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const phones = [];
  for (const n of NAMES) phones.push(await openPhone(browser, server.base, n, errors));
  await tv.waitForSelector('.slot.filled >> nth=3');
  await startGame(phones[0], 'Flunkerfakten', ['8']);
  for (const p of phones) await p.waitForSelector('.fib-btn', { timeout: 15000 });
  const tips = [[true, 'sure'], [false, 'safe'], [false, 'sure'], [true, 'safe']];
  for (const [i, p] of phones.entries()) {
    const [pick, bet] = tips[i];
    await p.click(`.fib-btn.${pick ? 'w' : 'l'}`);
    await p.click(`.fib-bet-opt.${bet}`);
    await p.click('.fib-send');
  }
  await tv.waitForSelector('.fib-rows .rr >> nth=3');
  await tv.waitForTimeout(4500); // Stempel, Zeilen und Verbuchen abwarten
  await tv.screenshot({ path: 'e2e/shots/tv-layout-fib.png' }).catch(() => {});
  const m = await tv.evaluate(() => {
    const gains = [...document.querySelectorAll('.fib-rows .gain')];
    const q = document.querySelector('.fib-verdict .fib-q').getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('.fib-verdict .fib-q'));
    const text = range.getBoundingClientRect();
    const stamp = document.querySelector('.fib-stamp').getBoundingClientRect();
    const chips = Object.fromEntries([...document.querySelectorAll('.rounds-board .chip')].map((c) => [c.querySelector('.cn').textContent, c.querySelector('.cs').textContent]));
    return {
      texts: gains.map((g) => g.textContent.trim()),
      sizes: [...new Set(gains.map((g) => getComputedStyle(g).fontSize))],
      heights: [...new Set(gains.map((g) => Math.round(g.getBoundingClientRect().height)))],
      values: [...document.querySelectorAll('.fib-rows .rr')].map((r) => Number(r.dataset.gain)),
      textRight: Math.max(q.left, text.right), stampLeft: stamp.left,
      chips,
      headOverflow: (() => { const h = document.querySelector('.game-head'); return h.scrollWidth > h.clientWidth + 1 || document.querySelector('.rounds-board').getBoundingClientRect().right > 1920; })(),
    };
  });
  assert.equal(m.texts.length, 4);
  assert.ok(m.texts.every((t) => /^([+−]\d+|0)$/.test(t)), `jede Zeile zeigt ihren Rundengewinn: ${m.texts}`);
  assert.equal(m.sizes.length, 1, `gleiche Schriftgröße: ${m.sizes}`);
  assert.ok(parseFloat(m.sizes[0]) >= 30);
  assert.equal(m.heights.length, 1, `gleich hohe Punkt-Pillen: ${m.heights}`);
  assert.deepEqual(m.values, [...m.values].sort((a, b) => b - a), 'nach Rundengewinn sortiert');
  assert.ok(m.textRight <= m.stampLeft, `Stempel (${m.stampLeft}) verdeckt die Behauptung nicht (${m.textRight})`);
  assert.ok(!m.headOverflow, 'Kopfzeile mit vier langen Namen passt');
  // Kopfzeile zeigt die neuen Gesamtstände
  const rows = await tv.$$eval('.fib-rows .rr', (rs) => rs.map((r) => [r.querySelector('.nm').textContent, r.querySelector('.gain').textContent.trim()]));
  for (const [name, gain] of rows) assert.equal(m.chips[name], gain === '0' ? '0' : gain.replace('+', ''), `Kopfzeile für ${name}`);
  assert.deepEqual(errors, []);
  for (const p of [...phones, tv]) await p.context().close();
});

test('Siegerehrung: Auszeichnungen überdecken den Eck-QR-Code nicht', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off&debug=1', errors);
  const phones = [];
  for (const n of NAMES) phones.push(await openPhone(browser, server.base, n, errors));
  await tv.waitForSelector('.slot.filled >> nth=3');
  // zwei Spiele mit verschiedenen Testsiegern → zwei Auszeichnungskarten
  const awards = [{ title: 'Augenmaß des Abends', text: 'lag viermal am nächsten dran' }, { icon: '⏱️', title: 'Innere Uhr', text: 'stoppte zweimal fast perfekt' }];
  for (const [k, places] of [[1, 2, 3, 4], [2, 1, 3, 4]].entries()) {
    await startGame(phones[0], 'Schätzeisen');
    await tv.waitForFunction(() => window.__arena?.mode === 'game');
    await tv.evaluate(([pl, aw]) => window.__arena.finishGame(pl, aw), [places, awards[k]]);
    await tv.waitForSelector('.results');
    await ceremonyDone(tv);
    await phones[0].click('#next');
    await tv.waitForSelector('.lobby');
  }
  await phones[0].locator('text=Siegerehrung jetzt zeigen').click();
  await tv.waitForSelector('.finale .award-card');
  await tv.waitForTimeout(500);
  const m = await tv.evaluate(() => {
    const qr = document.querySelector('.corner-join')?.getBoundingClientRect();
    const cards = [...document.querySelectorAll('.award-card')].map((c) => c.getBoundingClientRect());
    return { qr: qr && { left: qr.left, top: qr.top }, cards: cards.map((c) => ({ right: c.right, bottom: c.bottom })) };
  });
  assert.ok(m.qr, 'Eck-QR-Code vorhanden');
  assert.ok(m.cards.length >= 2, `zwei Auszeichnungen: ${m.cards.length}`);
  for (const c of m.cards) assert.ok(c.right <= m.qr.left || c.bottom <= m.qr.top, `Karte ${JSON.stringify(c)} überdeckt QR ${JSON.stringify(m.qr)}`);
  assert.deepEqual(errors, []);
  for (const p of [...phones, tv]) await p.context().close();
});
