// Malen & Raten: voller Ablauf mit Werkzeugen, Raten, Hinweisen, Reconnect und Zweierpartie.
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame, leaderMenu, joinAs } from './harness.mjs';
import { judgeGuess } from '../web/games/draw/logic.js';

let server;
let browser;
before(async () => {
  browser = await launch();
});
// Jeder Test bekommt einen frischen Server – ein hängengebliebenes Spiel stört so den nächsten nicht
beforeEach(async () => {
  server = await startServer();
});
afterEach(() => server?.stop());
after(async () => {
  await browser?.close();
});

const YELLOW = [255, 210, 31];

/** Strich über normierte Punkte auf der Handy-Zeichenfläche. */
async function stroke(p, pts) {
  const c = await p.locator('.board canvas').boundingBox();
  const at = ([x, y]) => [c.x + x * c.width, c.y + y * c.height];
  await p.mouse.move(...at(pts[0]));
  await p.mouse.down();
  for (const q of pts.slice(1)) await p.mouse.move(...at(q), { steps: 4 });
  await p.mouse.up();
}
async function tap(p, x, y) {
  const c = await p.locator('.board canvas').boundingBox();
  await p.mouse.click(c.x + x * c.width, c.y + y * c.height);
}
const circle = (cx, cy, r, n = 32) => Array.from({ length: n + 1 }, (_, i) => [cx + Math.cos((i / n) * 2 * Math.PI) * r, cy + Math.sin((i / n) * 2 * Math.PI) * r]);

/** Pixel (RGBA) einer TV-Ebene ('fill-layer' | 'ink-layer') an normierter Stelle. */
const tvPixel = (tv, layer, x, y) => tv.evaluate(([layer, x, y]) => {
  const c = document.querySelector(`.draw .board canvas.${layer}`);
  return [...c.getContext('2d').getImageData(Math.floor(x * c.width), Math.floor(y * c.height), 1, 1).data];
}, [layer, x, y]);
/** Pixel der sichtbaren Handy-Zeichenfläche – nach dem nächsten Bild (sie wird per requestAnimationFrame zusammengesetzt). */
const phonePixel = (p, x, y) => p.evaluate(async ([x, y]) => {
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const c = document.querySelector('.board canvas');
  return [...c.getContext('2d').getImageData(Math.floor(x * c.width), Math.floor(y * c.height), 1, 1).data];
}, [x, y]);
/** Wartet, bis eine TV-Ebene an der Stelle die Farbe (oder Transparenz) hat. */
async function tvHas(tv, layer, x, y, rgb, timeout = 5000) {
  await tv.waitForFunction(([layer, x, y, rgb]) => {
    const c = document.querySelector(`.draw .board canvas.${layer}`);
    const d = c.getContext('2d').getImageData(Math.floor(x * c.width), Math.floor(y * c.height), 1, 1).data;
    return rgb ? d[3] === 255 && Math.abs(d[0] - rgb[0]) + Math.abs(d[1] - rgb[1]) + Math.abs(d[2] - rgb[2]) < 6 : d[3] === 0;
  }, [layer, x, y, rgb], { timeout });
}
const same = (px, rgb) => px[3] === 255 && Math.abs(px[0] - rgb[0]) + Math.abs(px[1] - rgb[1]) + Math.abs(px[2] - rgb[2]) < 6;

/** Wer gerade wählen darf. */
const chooser = (phones) => Promise.any(phones.map((p) => p.waitForSelector('.draw-opts .choice', { timeout: 15000 }).then(() => p)));
/** Ein „fast richtig“-Tipp zum Begriff. */
function nearMiss(word) {
  const cands = [`${word}x`, `x${word}`, `${word.slice(0, -1)}x`, `${word.slice(0, 1)}x${word.slice(2)}`];
  return cands.find((c) => judgeGuess(c, word) === 'close');
}

async function guess(p, text) {
  await p.fill('#g', text);
  await p.click('#send');
}

test('Malen & Raten: voller Ablauf mit 3 Handys (Füllen, Rückgängig, Radierer, fast richtig, Hinweise)', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  const cem = await openPhone(browser, server.base, 'Cem', errors);
  await tv.waitForSelector('.slot.filled >> nth=2');
  await startGame(anna, 'Malen', ['60 s']);

  // Wortwahl: drei Begriffe mit Schwierigkeit, am TV drei farbige Karten
  const drawer = await chooser([anna, ben, cem]);
  assert.equal(drawer, anna, 'Anna malt zuerst');
  const lvls = await anna.locator('.draw-opts .choice').evaluateAll((bs) => bs.map((b) => b.dataset.lvl));
  assert.equal(lvls.length, 3);
  assert.ok(lvls.every((l) => /^(leicht|mittel|schwer)/.test(l)), lvls.join());
  await tv.waitForSelector('.overlay.choose .cards span.lv1, .overlay.choose .cards span.lv2');
  await anna.waitForTimeout(700);
  await shot(anna, 'draw-1-choose');
  await shot(tv, 'draw-1-tv-choose');
  await anna.locator('.draw-opts .choice').nth(1).click();
  await anna.waitForSelector('.draw-pad .board canvas');
  const word = (await anna.locator('.draw-secret .w').textContent()).trim();

  // Umriss + Füllen: TV und Handy zeigen dieselbe Farbe
  await stroke(anna, circle(0.5, 0.5, 0.3));
  await anna.click('[data-tool=fill]');
  await anna.click('.palette .c >> nth=3'); // Gelb
  await tap(anna, 0.5, 0.5);
  await tvHas(tv, 'fill-layer', 0.5, 0.5, YELLOW);
  assert.ok(same(await phonePixel(anna, 0.5, 0.5), YELLOW), 'Handy zeigt die Füllung');
  assert.equal((await tvPixel(tv, 'fill-layer', 0.05, 0.05))[3], 0, 'außerhalb des Kreises bleibt frei');
  // Rückgängig nimmt die Füllung weg, erneut füllen, dann radieren
  await anna.click('#undo');
  await tvHas(tv, 'fill-layer', 0.5, 0.5, null);
  await tap(anna, 0.5, 0.5);
  await tvHas(tv, 'fill-layer', 0.5, 0.5, YELLOW);
  await anna.click('[data-tool=rubber]');
  await stroke(anna, [[0.3, 0.5], [0.7, 0.5]]);
  await tvHas(tv, 'fill-layer', 0.5, 0.5, null);
  assert.equal((await phonePixel(anna, 0.5, 0.5))[3], 0, 'Radierer wirkt am Handy auch auf die Füllung');
  assert.ok(same(await tvPixel(tv, 'fill-layer', 0.5, 0.35), YELLOW), 'Rest der Füllung bleibt');
  await anna.click('[data-tool=pen]');
  await anna.click('.palette .c >> nth=1');
  await stroke(anna, [[0.45, 0.4], [0.5, 0.35], [0.55, 0.4]]);

  // Falscher Tipp: Sprechblase am TV und im Ticker des Zeichners
  await ben.waitForSelector('#g');
  await guess(ben, 'Quatsch');
  await tv.waitForSelector('.who-row[data-id] .bubble.tip >> text=Quatsch');
  await anna.waitForSelector('.draw-ticker .tk >> text=Quatsch');
  assert.ok(await ben.locator('#g').evaluate((el) => el === document.activeElement));
  for (const text of ['Unsinn eins', 'Unsinn zwei', 'Unsinn drei']) await guess(ben, text);
  await tv.waitForSelector('.bubble.tip:has-text("Unsinn drei")');
  assert.deepEqual(await tv.locator('.bubble.tip > span:last-child').allTextContents(), ['Unsinn drei', 'Unsinn zwei', 'Unsinn eins']);
  assert.equal(await tv.locator('.bubble.tip .avatar').count(), 3);
  // Fast richtig: nur Ben erfährt es, am TV erscheint der Tipp nicht
  const near = nearMiss(word);
  if (near) {
    await guess(ben, near);
    await ben.waitForSelector('.draw-fb .close');
    await tv.waitForTimeout(400);
    const tvText = await tv.locator('.crowd').textContent();
    assert.ok(!tvText.includes(near), 'knapp daneben bleibt geheim');
  }
  await shot(anna, 'draw-2-canvas');
  await shot(ben, 'draw-2-guess');
  // Eigene Versuche: jüngster markiert; bei offener Tastatur (kleiner Sichtbereich) wird zuerst der Verlauf kürzer
  assert.equal(await ben.locator('.draw-fb > *').count() >= 4, true);
  await ben.setViewportSize({ width: 360, height: 400 });
  await ben.focus('#g');
  assert.equal(await ben.locator('.draw-fb > *:visible').count(), 1, 'Tastatur: nur der jüngste Versuch');
  assert.ok(await ben.locator('#g').isVisible());
  await ben.setViewportSize({ width: 390, height: 780 });
  await shot(tv, 'draw-2-tv');

  // Hinweise: nach gut einem Drittel der Zeit füllen sich die ersten Kacheln
  await tv.waitForSelector('.draw .hint .tile.letter', { timeout: 30000 });
  await cem.waitForSelector('#hint .tile.letter', { timeout: 5000 });
  await shot(cem, 'draw-3-hint');

  // Richtig: TV verdeckt den Begriff („hat es!“)
  await guess(cem, word);
  await cem.waitForSelector('.draw-solved');
  await tv.waitForSelector('.who-row .bubble.good');
  assert.ok(!(await tv.locator('.crowd').textContent()).includes(word), 'Lösung erscheint nicht am TV');
  await anna.waitForSelector('.draw-ticker .tk.ok');
  await guess(ben, word.toUpperCase());

  // Auflösung: Schild mit Begriff, Bild schrumpft und entsteht im Zeitraffer neu
  await tv.waitForSelector('.easel.revealing .plate .word');
  assert.equal((await tv.locator('.overlay .word').textContent()).trim(), word);
  assert.match(await tv.locator('.plate .who').textContent(), /Cem.*Ben/s);
  await anna.waitForSelector('.draw-revealed .draw-who');
  assert.match(await anna.locator('.draw-who').textContent(), /Cem.*Ben/s);
  await shot(anna, 'draw-5-reveal');
  await tv.waitForTimeout(1500);
  await shot(tv, 'draw-4-tv-replay');
  // Zeitraffer malt auch die Füllung wieder (spätestens nach 0,7 + 3,5 s Spielzeit)
  await tvHas(tv, 'fill-layer', 0.5, 0.3, YELLOW, 8000);
  await shot(tv, 'draw-5-tv-reveal');

  await leaderMenu(anna, 'Spiel beenden');
  await anna.click('.modal-buttons >> text=Beenden');
  for (const p of [tv, anna, ben, cem]) await p.context().close();
  assert.deepEqual(errors, []);
});

test('Malen & Raten: Zeichner trennt sich mitten im Bild und kommt zurück; Rater behält seine Tipps', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  let ben = await openPhone(browser, server.base, 'Ben', errors);
  const cem = await openPhone(browser, server.base, 'Cem', errors);
  await tv.waitForSelector('.slot.filled >> nth=2');
  await startGame(anna, 'Malen');
  const drawer = await chooser([anna, ben, cem]);
  await drawer.locator('.draw-opts .choice').first().click();
  await drawer.waitForSelector('.draw-pad .board canvas');
  await stroke(drawer, circle(0.5, 0.5, 0.25));
  await drawer.click('[data-tool=fill]');
  await drawer.click('.palette .c >> nth=3');
  await tap(drawer, 0.5, 0.5);
  await tvHas(tv, 'fill-layer', 0.5, 0.5, YELLOW);
  await ben.waitForSelector('#g');
  await guess(ben, 'Wackelpudding');
  await tv.waitForSelector('.bubble.tip >> text=Wackelpudding');

  // Rater lädt neu → sieht seinen bisherigen Tipp wieder
  await ben.reload();
  await ben.waitForSelector('.draw-fb .wrong >> text=Wackelpudding', { timeout: 10000 });

  // Zeichner weg: Zug wartet, Uhr steht, Ratende sehen den Hinweis
  const ctx = drawer.context();
  await drawer.close();
  await tv.waitForSelector('.overlay.away', { timeout: 12000 });
  await cem.waitForSelector('.draw-pencil.away');
  const t1 = await tv.locator('.draw-timer b').textContent();
  await tv.waitForTimeout(2200);
  assert.equal(await tv.locator('.draw-timer b').textContent(), t1, 'Uhr steht, solange der Zeichner weg ist');
  await shot(tv, 'draw-6-tv-away');

  // Zurück: das bisherige Bild ist wieder auf dem Handy, es geht weiter
  const back = await ctx.newPage();
  back.on('pageerror', (e) => errors.push(`back: ${e.message}`));
  await back.goto(`${server.base}/`);
  await back.waitForSelector('.draw-pad .board canvas', { timeout: 10000 });
  await tv.waitForSelector('.overlay.away', { state: 'hidden' });
  await back.waitForFunction(() => {
    const c = document.querySelector('.board canvas');
    const d = c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
    return d[3] === 255 && d[0] > 240 && d[1] > 200 && d[2] < 60;
  }, null, { timeout: 5000 });
  await ben.waitForSelector('#g');
  await shot(back, 'draw-7-back');
  await stroke(back, [[0.1, 0.1], [0.3, 0.2]]);
  await tv.waitForFunction(() => {
    const c = document.querySelector('.draw .board canvas.ink-layer');
    return c.getContext('2d').getImageData(Math.floor(c.width * 0.2), Math.floor(c.height * 0.15), 1, 1).data[3] > 0;
  }, null, { timeout: 5000 });

  const leader = drawer === anna ? back : anna;
  await leaderMenu(leader, 'Spiel beenden');
  await leader.click('.modal-buttons >> text=Beenden');
  for (const p of [tv, anna, ben, cem, back]) await p.context().close().catch(() => {});
  assert.deepEqual(errors, []);
});

test('Malen & Raten zu zweit: Punkte nach Zeit, Überspringen, Auszeichnungen', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Malen', ['1']);
  await anna.waitForSelector('.draw-opts .choice');
  await anna.locator('.draw-opts .choice').first().click();
  await anna.waitForSelector('.draw-pad .board canvas');
  const word = (await anna.locator('.draw-secret .w').textContent()).trim();
  await stroke(anna, circle(0.5, 0.5, 0.2));
  await ben.waitForSelector('#g');
  await guess(ben, word);
  // Ein einziger Rater: sofort aufdecken, Punkte für beide
  await tv.waitForSelector('.plate .word');
  await ben.waitForSelector('.draw-revealed');
  const gain = Number((await ben.locator('.draw-gain b').textContent()).replace(/\D/g, ''));
  assert.ok(gain >= 100 && gain % 5 === 0, `Punkte nach Zeit (${gain})`);
  await anna.waitForSelector('.draw-revealed .draw-gain.plus');
  await shot(tv, 'draw-8-duo-reveal');

  // Ben malt, niemand errät → Spielleitung überspringt
  await ben.waitForSelector('.draw-opts .choice', { timeout: 15000 });
  await ben.locator('.draw-opts .choice').nth(2).click();
  await ben.waitForSelector('.draw-pad .board canvas');
  await stroke(ben, [[0.2, 0.2], [0.8, 0.8]]);
  await anna.waitForSelector('#g');
  await guess(anna, 'Irgendwas');
  await leaderMenu(anna, 'Zug überspringen');
  await tv.waitForSelector('.plate .none');
  // Ende: Rangliste mit Auszeichnungen
  await leaderMenu(anna, 'Zug überspringen');
  await tv.waitForFunction(() => document.body.innerText.includes('Hellseher'), null, { timeout: 15000 });
  const text = await tv.evaluate(() => document.body.innerText);
  assert.ok(text.includes('Abstrakte Kunst'), 'Bens Bild hat niemand erkannt');
  assert.ok(text.includes('Picasso'), 'Annas Bild wurde erraten');
  await shot(tv, 'draw-9-duo-end');
  for (const p of [tv, anna, ben]) await p.context().close();
  assert.deepEqual(errors, []);
});

test('Malen & Raten: Handy-Zeichenfläche bei 360×640 und quer', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const phones = [];
  for (const [name, w, hgt] of [['Anna', 360, 640], ['Ben', 390, 780]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: hgt }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    // Gesendete Spielnachrichten mitzählen (Zeitstempel), um die Bündelung zu prüfen
    await ctx.addInitScript(() => {
      window.__sent = [];
      const send = WebSocket.prototype.send;
      WebSocket.prototype.send = function (data) {
        if (typeof data === 'string' && data.includes('"action"')) window.__sent.push([performance.now(), data.length]);
        return send.call(this, data);
      };
    });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await p.goto(`${server.base}/`);
    await joinAs(p, name);
    phones.push(p);
  }
  const [anna] = phones;
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Malen');
  await anna.waitForSelector('.draw-opts .choice');
  await anna.locator('.draw-opts .choice').first().click();
  await anna.waitForSelector('.draw-pad .board canvas');
  await anna.waitForTimeout(300);
  const fits = async (p) => p.evaluate(() => {
    const vw = innerWidth;
    const vh = innerHeight;
    const out = [];
    for (const sel of ['.board', '.draw-dock', '.draw-top', '#undo', '#clear', '.draw-modes', '.palette .c']) {
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) out.push(`${sel} ragt heraus`);
      }
    }
    const b = document.querySelector('.board').getBoundingClientRect();
    return { out, board: Math.round(b.width), square: Math.abs(b.width - b.height) < 2 };
  });
  let r = await fits(anna);
  assert.deepEqual(r.out, []);
  assert.ok(r.square && r.board >= 260, `Zeichenfläche ${r.board}px`);
  assert.equal(await anna.locator('.draw-pal [aria-pressed=true]').count(), 1);
  const corners = [[.02, .02], [.98, .02], [.98, .98], [.02, .98]];
  // Die Stiftkurve rundet Zwischenpunkte ab. Für die Ecken jeweils einen Endpunkt setzen.
  for (const [x, y] of corners) await stroke(anna, [[x, y], [x, y < .5 ? .1 : .9]]);
  // Langer, schneller Kringel: höchstens ~20 Nachrichten pro Sekunde, alle klein
  await anna.evaluate(() => { window.__sent.length = 0; });
  const c = await anna.locator('.board canvas').boundingBox();
  await anna.mouse.move(c.x + c.width * 0.5, c.y + c.height * 0.2);
  await anna.mouse.down();
  const t0 = Date.now();
  for (let i = 0; i < 240; i++) {
    const a = i / 12;
    const rr = 0.1 + (i / 240) * 0.3;
    await anna.mouse.move(c.x + c.width * (0.5 + Math.sin(a) * rr), c.y + c.height * (0.5 - Math.cos(a) * rr));
  }
  await anna.mouse.up();
  const secs = Math.max(0.5, (Date.now() - t0) / 1000);
  const sent = await anna.evaluate(() => window.__sent);
  assert.ok(sent.length >= 3, `${sent.length} Nachrichten`);
  let peak = 0;
  for (const [t] of sent) peak = Math.max(peak, sent.filter(([u]) => u >= t && u < t + 1000).length);
  assert.ok(peak <= 20, `Spitze ${peak} Nachrichten/s (${sent.length} in ${secs.toFixed(1)} s)`);
  assert.ok(sent.every(([, len]) => len < 8000), 'kleine Häppchen');
  await stroke(anna, circle(0.5, 0.5, 0.3));
  await shot(anna, 'draw-10-phone-360');
  for (const [width, height] of [[320, 568], [430, 932], [568, 320]]) {
    await anna.setViewportSize({ width, height });
    await anna.waitForTimeout(200);
    const layout = await fits(anna);
    assert.deepEqual(layout.out, [], `${width} × ${height}`);
    assert.ok(layout.square);
    assert.ok(await anna.locator('.draw-dock button').evaluateAll((buttons) => buttons.every((b) => b.offsetWidth >= 44 && b.offsetHeight >= 44)));
  }
  // Querformat: Fläche links, Werkzeuge rechts
  await anna.setViewportSize({ width: 740, height: 360 });
  await anna.waitForTimeout(400);
  r = await fits(anna);
  assert.deepEqual(r.out, []);
  assert.ok(r.square && r.board >= 180, `quer: ${r.board}px`);
  for (const [x, y] of corners) {
    assert.ok((await phonePixel(anna, x, y))[3] > 0);
    assert.ok((await tvPixel(tv, 'ink-layer', x, y))[3] > 0);
  }
  await shot(anna, 'draw-11-phone-landscape');
  // Werkzeuge auch quer bedienbar: Füllen in den Kreis
  await anna.click('[data-tool=fill]');
  await anna.click('.palette .c >> nth=3');
  await tap(anna, 0.5, 0.5);
  await tvHas(tv, 'fill-layer', 0.5, 0.5, YELLOW);
  await leaderMenu(anna, 'Spiel beenden');
  await anna.click('.modal-buttons >> text=Beenden');
  for (const p of [tv, ...phones]) await p.context().close();
  assert.deepEqual(errors, []);
});

/** Handy mit abschaltbarem Netz: window.__cut() trennt und verhindert den Neuaufbau, bis __mend(). */
async function netPhone(name, errors) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => {
    const Real = window.WebSocket;
    const socks = [];
    let blocked = false;
    window.WebSocket = function (url, proto) {
      if (blocked) throw new Error('offline');
      const ws = new Real(url, proto);
      socks.push(ws);
      return ws;
    };
    window.WebSocket.prototype = Real.prototype;
    Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
    window.__cut = () => { blocked = true; socks.at(-1)?.close(); };
    window.__mend = () => { blocked = false; };
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await p.goto(`${server.base}/?debug=1`);
  await joinAs(p, name);
  return p;
}
/** Deckend gemalt (Tinte oder Füllung) an normierter Stelle? Handy: sichtbare Fläche nach dem nächsten Bild. */
const phoneInk = async (p, x, y) => (await phonePixel(p, x, y))[3] > 200;
const tvInk = async (tv, x, y) => (await tvPixel(tv, 'ink-layer', x, y))[3] > 200;

/** Startet eine Zweierpartie; Anna malt zuerst. */
async function duo(errors) {
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const anna = await netPhone('Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Malen');
  await anna.waitForSelector('.draw-opts .choice', { timeout: 15000 });
  return { tv, anna, ben };
}
async function startDrawing(anna) {
  await anna.locator('.draw-opts .choice').first().click();
  await anna.waitForSelector('.draw-pad .board canvas');
}
async function online(p) {
  await p.evaluate(() => window.__mend());
  await p.waitForFunction(() => window.__phone.online, null, { timeout: 10000 });
}

test('Malen & Raten: Funkloch beim Zeichner – Striche aus dem Nachsende-Puffer bleiben auf dem Handy und kommen am TV an', async () => {
  const errors = [];
  const { tv, anna, ben } = await duo(errors);
  await startDrawing(anna);
  await stroke(anna, [[0.2, 0.2], [0.5, 0.2], [0.8, 0.2]]);
  await tv.waitForFunction(() => {
    const c = document.querySelector('.draw .board canvas.ink-layer');
    return c.getContext('2d').getImageData(Math.floor(c.width * 0.5), Math.floor(c.height * 0.2), 1, 1).data[3] > 200;
  });
  // Socket weg, Neuaufbau scheitert erst einmal; währenddessen weitermalen (landet im Puffer)
  await anna.evaluate(() => window.__cut());
  await anna.waitForTimeout(300);
  await stroke(anna, [[0.2, 0.7], [0.5, 0.7], [0.8, 0.7]]);
  assert.ok(await phoneInk(anna, 0.5, 0.7), 'offline gemalt');
  await anna.waitForTimeout(500);
  await online(anna);
  // Antwort auf den Wiederbeitritt (TV-Stand ohne den gepufferten Strich) darf ihn nicht löschen
  await tv.waitForFunction(() => {
    const c = document.querySelector('.draw .board canvas.ink-layer');
    return c.getContext('2d').getImageData(Math.floor(c.width * 0.5), Math.floor(c.height * 0.7), 1, 1).data[3] > 200;
  }, null, { timeout: 5000 });
  await anna.waitForTimeout(800);
  assert.ok(await phoneInk(anna, 0.5, 0.2), 'Strich 1 am Handy');
  assert.ok(await phoneInk(anna, 0.5, 0.7), 'Strich 2 (aus dem Puffer) am Handy');
  assert.ok(await tvInk(tv, 0.5, 0.2), 'Strich 1 am TV');
  for (const p of [tv, anna, ben]) await p.context().close();
  assert.deepEqual(errors, []);
});

/** Liegt irgendwo auf der Zeile y Tinte (TV) bzw. Farbe (Handy)? Liefert die x-Werte. */
const inkOnRow = (page, sel, y) => page.evaluate(async ([sel, y]) => {
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const c = document.querySelector(sel);
  const d = c.getContext('2d').getImageData(0, Math.floor(y * c.height), c.width, 1).data;
  const out = [];
  for (let x = 0; x < c.width; x++) if (d[x * 4 + 3] > 200) out.push(Math.round((x / c.width) * 100) / 100);
  return out;
}, [sel, y]);

test('Malen & Raten: Puffer läuft im Funkloch über – verwaiste Punkte hängen nicht am alten Strich, Handy = TV', async () => {
  const errors = [];
  const { tv, anna, ben } = await duo(errors);
  await startDrawing(anna);
  await stroke(anna, [[0.1, 0.1], [0.3, 0.1]]);
  await tv.waitForFunction(() => {
    const c = document.querySelector('.draw .board canvas.ink-layer');
    return c.getContext('2d').getImageData(Math.floor(c.width * 0.2), Math.floor(c.height * 0.1), 1, 1).data[3] > 200;
  });
  await anna.evaluate(() => window.__cut());
  await anna.waitForTimeout(200);
  // Langer Strich offline: mehr als 30 Nachrichten → der Strichanfang fällt aus dem Nachsende-Puffer
  const c = await anna.locator('.board canvas').boundingBox();
  const at = (x, y) => [c.x + x * c.width, c.y + y * c.height];
  await anna.mouse.move(...at(0.9, 0.55));
  await anna.mouse.down();
  for (let i = 0; i <= 60; i++) {
    await anna.mouse.move(...at(i % 2 ? 0.3 : 0.9, 0.55 + i * 0.006), { steps: 3 });
    await anna.waitForTimeout(50);
  }
  await anna.mouse.up();
  await online(anna);
  await anna.waitForTimeout(1500);
  // Ohne Schutz hinge der Rest an Strich 1 → Linie von (0.3, 0.1) nach unten quer über y = 0.3
  assert.deepEqual(await inkOnRow(tv, '.draw .board canvas.ink-layer', 0.3), [], 'keine Verbindungslinie am TV');
  assert.deepEqual(await inkOnRow(anna, '.board canvas', 0.3), [], 'keine Verbindungslinie am Handy');
  // Handy und TV zeigen dasselbe
  const diff = [];
  for (let y = 0.05; y < 1; y += 0.05) {
    for (let x = 0.05; x < 1; x += 0.05) {
      if ((await phonePixel(anna, x, y))[3] > 200 !== await tvInk(tv, x, y)) diff.push(`${x.toFixed(2)},${y.toFixed(2)}`);
    }
  }
  assert.ok(diff.length <= 2, `Handy ≠ TV an ${diff.length} Stellen: ${diff.join(' ')}`);
  for (const p of [tv, anna, ben]) await p.context().close();
  assert.deepEqual(errors, []);
});

test('Malen & Raten: TV-Stand kommt, während der Finger malt – nach dem Strich holt das Handy ihn nach', async () => {
  const errors = [];
  const { tv, anna, ben } = await duo(errors);
  await startDrawing(anna);
  await stroke(anna, [[0.1, 0.1], [0.3, 0.1]]);
  const c = await anna.locator('.board canvas').boundingBox();
  const at = (x, y) => [c.x + x * c.width, c.y + y * c.height];
  await anna.mouse.move(...at(0.2, 0.3));
  await anna.mouse.down();
  await anna.mouse.move(...at(0.5, 0.3), { steps: 5 });
  // Der TV hat etwas, das das Handy nicht kennt (wie nach verlorenen Nachrichten): Füllung des Hintergrunds
  await anna.evaluate(() => window.__phone.game({ action: 'fill', c: '#ffd21f', x: 0.95, y: 0.95 }));
  await tvHas(tv, 'fill-layer', 0.95, 0.95, YELLOW);
  // Sync-Welle (Ben lädt neu), solange der Finger noch auf der Fläche ist
  await ben.reload();
  await ben.waitForSelector('#g', { timeout: 10000 });
  await anna.waitForTimeout(400);
  await anna.mouse.move(...at(0.7, 0.3), { steps: 5 });
  assert.equal((await phonePixel(anna, 0.95, 0.95))[3], 0, 'mitten im Strich wird nichts übernommen');
  await anna.mouse.up();
  await anna.waitForFunction(() => {
    const cv = document.querySelector('.board canvas');
    const d = cv.getContext('2d').getImageData(Math.floor(cv.width * 0.95), Math.floor(cv.height * 0.95), 1, 1).data;
    return d[3] === 255 && d[0] > 240 && d[2] < 60;
  }, null, { timeout: 3000 });
  assert.ok(await phoneInk(anna, 0.6, 0.3), 'eigener Strich bleibt');
  assert.ok(await tvInk(tv, 0.6, 0.3), 'und ist am TV');
  for (const p of [tv, anna, ben]) await p.context().close();
  assert.deepEqual(errors, []);
});

test('Malen & Raten: Wortwahl übersteht eine Sync-Welle (Knöpfe bleiben, kein neuer Alarm)', async () => {
  const errors = [];
  const { tv, anna, ben } = await duo(errors);
  await anna.evaluate(() => {
    document.querySelector('.draw-opts .choice').dataset.mark = '1';
    window.__buzz = 0;
    const v = navigator.vibrate?.bind(navigator);
    navigator.vibrate = (x) => { window.__buzz++; return v?.(x); };
  });
  // Ben lädt neu → der TV synchronisiert alle Handys
  await ben.reload();
  await ben.waitForSelector('.draw-waiting', { timeout: 10000 });
  await anna.waitForTimeout(500);
  assert.equal(await anna.locator('.draw-opts .choice[data-mark="1"]').count(), 1, 'Knopf nicht neu gebaut');
  assert.equal(await anna.evaluate(() => window.__buzz), 0, 'kein erneuter Alarm');
  await startDrawing(anna);
  for (const p of [tv, anna, ben]) await p.context().close();
  assert.deepEqual(errors, []);
});

test('Malen & Raten: Obergrenze 600 Operationen gilt auf Handy und TV gleich – Rückgängig bleibt deckungsgleich', async () => {
  const errors = [];
  const { tv, anna, ben } = await duo(errors);
  await startDrawing(anna);
  const c = await anna.locator('.board canvas').boundingBox();
  const dot = (x, y) => anna.mouse.click(c.x + x * c.width, c.y + y * c.height);
  // 599 Punkte unten links, Nr. 600 bei A, Nr. 601 (über der Grenze) bei B
  for (let i = 0; i < 599; i++) {
    await dot(0.05 + (i % 25) * 0.012, 0.6 + Math.floor(i / 25) * 0.015);
    if (i % 25 === 24) await anna.waitForTimeout(300); // Relay-Drossel (100/s) nicht reißen
  }
  await anna.waitForTimeout(300);
  const A = [0.7, 0.2];
  const B = [0.7, 0.4];
  await dot(...A);
  await dot(...B);
  await tv.waitForFunction(([x, y]) => {
    const cv = document.querySelector('.draw .board canvas.ink-layer');
    return cv.getContext('2d').getImageData(Math.floor(cv.width * x), Math.floor(cv.height * y), 1, 1).data[3] > 200;
  }, A, { timeout: 10000 });
  await anna.waitForTimeout(500);
  assert.equal(await tvInk(tv, ...B), false, 'TV nimmt Nr. 601 nicht an');
  assert.equal(await phoneInk(anna, ...B), false, 'Handy malt Nr. 601 gar nicht erst');
  // Rückgängig nimmt auf beiden Seiten Nr. 600 weg
  await anna.click('#undo');
  await tv.waitForFunction(([x, y]) => {
    const cv = document.querySelector('.draw .board canvas.ink-layer');
    return cv.getContext('2d').getImageData(Math.floor(cv.width * x), Math.floor(cv.height * y), 1, 1).data[3] === 0;
  }, A, { timeout: 5000 });
  assert.equal(await phoneInk(anna, ...A), false, 'Handy: Nr. 600 weg');
  for (const p of [tv, anna, ben]) await p.context().close();
  assert.deepEqual(errors, []);
});

test('Malen & Raten: Striche in der Pause verworfen – nach „Weiter“ holt das Handy den TV-Stand sofort (Review E N1)', async () => {
  const errors = [];
  const { tv, anna, ben } = await duo(errors);
  await startDrawing(anna);
  await stroke(anna, [[0.1, 0.1], [0.3, 0.1]]);
  await tv.waitForFunction(() => {
    const c = document.querySelector('.draw .board canvas.ink-layer');
    return c.getContext('2d').getImageData(Math.floor(c.width * 0.2), Math.floor(c.height * 0.1), 1, 1).data[3] > 200;
  });
  await anna.evaluate(() => window.__phone.send({ type: 'pause', on: true }));
  await anna.waitForFunction(() => window.__phone.paused);
  // Ein Strich, den der TV in der Pause verwirft (das Handy malt ihn, weil die Sperre hier ausgetrickst wird)
  // (der Pausen-Schleier liegt über der Ansicht und wird dafür kurz ausgeblendet)
  await anna.evaluate(() => { document.body.classList.remove('is-paused'); document.getElementById('pausebar').hidden = true; });
  await stroke(anna, [[0.2, 0.6], [0.5, 0.6], [0.8, 0.6]]);
  await anna.evaluate(() => { document.body.classList.add('is-paused'); document.getElementById('pausebar').hidden = false; });
  assert.ok(await phoneInk(anna, 0.5, 0.6), 'Handy zeigt den verworfenen Strich');
  // Noch eine Ansicht in der Pause → das Handy fragt nach dem TV-Stand, die Anfrage wird verworfen
  await anna.evaluate(() => window.__phone.send({ type: 'pause', on: true }));
  await anna.waitForTimeout(400);
  assert.ok(await phoneInk(anna, 0.5, 0.6), 'in der Pause keine Antwort');
  // Weiter: das Handy darf sofort neu fragen (vorher erst nach 3 s – und dann kam nichts mehr)
  await anna.evaluate(() => window.__phone.send({ type: 'pause', on: false }));
  await anna.waitForFunction(() => !window.__phone.paused);
  const until = Date.now() + 2000;
  while (await phoneInk(anna, 0.5, 0.6) && Date.now() < until) await anna.waitForTimeout(100);
  assert.ok(!(await phoneInk(anna, 0.5, 0.6)), 'Handy zeigt nach „Weiter“ den TV-Stand');
  assert.ok(!(await tvInk(tv, 0.5, 0.6)), 'TV hat ihn nie bekommen');
  assert.ok(await phoneInk(anna, 0.2, 0.1), 'Strich 1 bleibt');
  for (const p of [tv, anna, ben]) await p.context().close();
  assert.deepEqual(errors, []);
});

test('Malen & Raten: Rückgängig nach Pufferüberlauf nimmt nicht den älteren Strich weg (Review E N2)', async () => {
  const errors = [];
  const { tv, anna, ben } = await duo(errors);
  await startDrawing(anna);
  await stroke(anna, [[0.1, 0.1], [0.3, 0.1]]);
  await tv.waitForFunction(() => {
    const c = document.querySelector('.draw .board canvas.ink-layer');
    return c.getContext('2d').getImageData(Math.floor(c.width * 0.2), Math.floor(c.height * 0.1), 1, 1).data[3] > 200;
  });
  await anna.evaluate(() => window.__cut());
  await anna.waitForTimeout(200);
  // Langer Strich offline: der Strichanfang fällt aus dem Nachsende-Puffer
  const c = await anna.locator('.board canvas').boundingBox();
  const at = (x, y) => [c.x + x * c.width, c.y + y * c.height];
  await anna.mouse.move(...at(0.9, 0.55));
  await anna.mouse.down();
  for (let i = 0; i <= 60; i++) {
    await anna.mouse.move(...at(i % 2 ? 0.3 : 0.9, 0.55 + i * 0.006), { steps: 3 });
    await anna.waitForTimeout(50);
  }
  await anna.mouse.up();
  await anna.click('#undo'); // nimmt den langen Strich zurück – den der TV nie vollständig bekam
  await online(anna);
  await anna.waitForTimeout(1500);
  assert.ok(await tvInk(tv, 0.2, 0.1), 'Strich 1 bleibt am TV');
  assert.ok(await phoneInk(anna, 0.2, 0.1), 'Strich 1 bleibt am Handy');
  assert.deepEqual(await inkOnRow(tv, '.draw .board canvas.ink-layer', 0.7), [], 'langer Strich ist weg (TV)');
  for (const p of [tv, anna, ben]) await p.context().close();
  assert.deepEqual(errors, []);
});
