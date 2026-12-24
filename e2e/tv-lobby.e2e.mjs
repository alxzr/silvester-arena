// TV-Lobby (ui-plan 2A): Der Fernseher erklärt den Einstieg genau einmal.
// Geometrisch geprüft: eine Adresse, eine Scan-Aufforderung, QR-Code nie kleiner/schräger/mit schmalerer Ruhezone als
// vor dem Umbau (Messwerte unten), feste Plätze beim Wechsel 4 → 3 → 4, Leitung und Abwesenheit mit Zeichen und Wort,
// ohne WLAN keine hervorgehobene Adresse, zwei beschriftete Codes ohne Wechsel, 3-%-Rand, keine Scrollbalken.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPhone, watchErrors, shot, openSettings, startGame, outsideSafe, scrollbars, ceremonyDone } from './harness.mjs';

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

const closeAfter = (t, pages) => t.after(() => Promise.all(pages.map((p) => p.context().close().catch(() => {}))));

const ADDR = '192.168.178.123:29602'; // lange Heimnetz-Adresse mit Port (QR-Code mit 29 Modulen)

/**
 * QR-Messwerte vor dem Umbau (main 5fca861, 1920 × 1080, Adresse oben → 29 Module), in CSS-px der Bühne:
 * Modulgröße = gezeichnete Kantenlänge / Module, Ruhezone = helle Fläche zwischen Code und Rahmen.
 * Damals lag der Zettel um 1,2° schräg (Neigung 0,021) – jetzt gerade.
 */
const QR_BEFORE = {
  arrive: { module: 15.17, quiet: 14 }, // großer Zettel beim Ankommen
  arriveWifi: { module: 8.14, quiet: 10 }, // zwei Codes beim Ankommen
  choose: { module: 7.24, quiet: 8 }, // kleiner Zettel in der Auswahl
  chooseWifi: { module: 4.9, quiet: 10 },
  results: { module: 4.21, quiet: 6 }, // kleine QR-Karte im Ergebnis
};

/** Alle sichtbaren QR-Codes vermessen (unabhängig von Drehung und Skalierung der Bühne). */
const measureQr = (tv) => tv.evaluate(() => {
  const scale = document.getElementById('app').getBoundingClientRect().width / 1920;
  const out = {};
  for (const svg of document.querySelectorAll('.qr:not(.no-net) svg')) {
    const box = svg.closest('.qr');
    const n = Number(svg.getAttribute('viewBox').split(/\s+/)[2]) / 8;
    const w = svg.clientWidth;
    const h = svg.clientHeight;
    const drawn = Math.min(w, h); // scalable SVG: Code bleibt quadratisch, Rest ist helle Fläche
    let padX = 0;
    let padY = 0;
    for (let el = box; el && getComputedStyle(el).backgroundColor === 'rgb(255, 255, 255)'; el = el.parentElement) {
      const cs = getComputedStyle(el);
      padX += Math.min(parseFloat(cs.paddingLeft), parseFloat(cs.paddingRight));
      padY += Math.min(parseFloat(cs.paddingTop), parseFloat(cs.paddingBottom));
    }
    const r = svg.getBoundingClientRect();
    out[box.id] = {
      modules: n,
      module: drawn / n,
      quiet: Math.min(padX + (w - drawn) / 2, padY + (h - drawn) / 2),
      tilt: Math.abs(r.width / scale / w - 1), // 0 = gerade (Drehung vergrößert die Hülle)
      aspect: svg.getAttribute('preserveAspectRatio') ?? 'xMidYMid meet', // Standard: unverzerrt
    };
  }
  return out;
});

function assertQr(m, id, min, what) {
  const q = m[id];
  assert.ok(q, `${what}: QR-Code ${id} fehlt (${JSON.stringify(m)})`);
  assert.equal(q.modules, 29, `${what}: gleiche Adresse wie bei der Vorher-Messung`);
  assert.ok(q.module >= min.module - 0.01, `${what}: Modul ${q.module.toFixed(2)} px ≥ vorher ${min.module}`);
  assert.ok(q.quiet >= min.quiet - 0.01, `${what}: Ruhezone ${q.quiet.toFixed(1)} px ≥ vorher ${min.quiet}`);
  assert.ok(q.tilt < 0.004, `${what}: Code liegt gerade (Neigung ${q.tilt.toFixed(3)})`);
  assert.doesNotMatch(q.aspect, /none/, `${what}: nicht verzerrt`);
}

/**
 * Wie oft steht die Adresse bzw. eine Scan-Aufforderung sichtbar in der Lobby? Gezählt werden die kleinsten Elemente,
 * deren Text passt (die Adresse ist in Host und Port geteilt). Der Port-Hinweis zählt nicht.
 */
const lobbyCounts = (tv, addr) => tv.evaluate((addr) => {
  const els = [...document.querySelectorAll('.lobby *')].filter((e) => !e.closest('#port-note') && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
  const count = (re) => els.filter((e) => re.test(e.textContent) && ![...e.children].some((c) => re.test(c.textContent))).length;
  return { addr: count(new RegExp(addr.replace(/\./g, '\\.'))), scan: count(/scann/i), call: count(/Mitspielen!/) };
}, addr);

async function tvWith(phoneUrl, errors, { viewport = { width: 1920, height: 1080 }, wifi = null, season = 'off' } = {}) {
  const ctx = await browser.newContext({ viewport });
  if (wifi) await ctx.addInitScript((w) => localStorage.setItem('silvester-arena.wifi', JSON.stringify(w)), wifi);
  await ctx.route('**/api/info', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), phoneUrl } });
  });
  const tv = await ctx.newPage();
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/?debug=1&season=${season}`);
  await tv.addStyleTag({ content: '#debug, #perf-badge { display: none !important; }' });
  await tv.waitForSelector('.lobby');
  return tv;
}

const settle = (page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity), null, { timeout: 15_000, polling: 200 }).catch(() => {});

/** Lage der vier Plätze (Mitte, CSS-px) – nach dem Hereinspringen. */
const seatBoxes = async (tv) => (await settle(tv), tv.evaluate(() => [...document.querySelectorAll('.slots .slot')].map((el) => {
  const r = el.getBoundingClientRect();
  return { seat: el.dataset.seat, name: el.querySelector('.name')?.textContent ?? '', empty: el.classList.contains('empty'), cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) };
})));

test('Ankommen: leer → erste Person → voll: eine Adresse, eine Scan-Aufforderung, QR unverändert groß und gerade, feste Plätze', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvWith(`http://${ADDR}/`, errors);
  pages.push(tv);
  await tv.waitForFunction((a) => document.querySelector('.lobby').textContent.includes(a), ADDR);
  await tv.waitForSelector('#qr svg');
  const check = async (state) => {
    await settle(tv);
    const c = await lobbyCounts(tv, ADDR);
    assert.equal(c.addr, 1, `${state}: genau eine Adresse`);
    assert.equal(c.scan, 1, `${state}: genau eine Scan-Aufforderung`);
    assert.equal(c.call, 0, `${state}: kein doppeltes „Mitspielen!“`);
    assertQr(await measureQr(tv), 'qr', QR_BEFORE.arrive, state);
    assert.deepEqual(await outsideSafe(tv), [], `${state}: Schrift im 3-%-Rand`);
    // Netzwerkhilfe in eigener Zeile
    assert.match(await tv.locator('.lobby-call .call-help').innerText(), /Gäste-WLAN und VPN/);
    await shot(tv, `tv-lobby-${state}`);
  };

  // Niemand da: freie Plätze mit Kontur und Platznummer
  await check('leer');
  assert.match(await tv.locator('.lobby-call .call-title').innerText(), /Handy ins gleiche WLAN/);
  assert.deepEqual(await tv.locator('.slot.empty .slot-no').allInnerTexts(), ['1', '2', '3', '4']);
  assert.match(await tv.locator('.lobby-call .call-sub').innerText(), /Oder im Browser öffnen/);

  // Erste Person: Leitung als Hauptzeile, am Platz Stern und Wort
  const anna = await openPhone(browser, server.base, 'Annegretchen', errors);
  pages.push(anna);
  await tv.waitForSelector('.slot.filled');
  await check('erste');
  assert.match(await tv.locator('.lobby-call .call-title').innerText(), /Annegretchen ist Spielleitung/);
  assert.equal(await tv.locator('.lobby-call .call-title .call-star svg').count(), 1, 'Stern vor der Hauptzeile');
  assert.match(await tv.locator('.slot.leader .slot-lead').innerText(), /Leitung/);
  assert.equal(await tv.locator('.slot.leader .slot-lead svg').count(), 1, 'Leitung: Stern + Wort');
  assert.equal(await tv.locator('.slot.pop').count(), 1, 'nur die neue Figur springt herein');

  const phones = { Annegretchen: anna };
  for (const n of ['Ben', 'Cleo', 'Dave']) {
    phones[n] = await openPhone(browser, server.base, n, errors);
    pages.push(phones[n]);
  }
  await tv.waitForSelector('.slot.filled >> nth=3');
  await check('voll');
  assert.match(await tv.locator('.lobby-call .call-title').innerText(), /Annegretchen wählt das erste Spiel/);
  assert.match(await tv.locator('.lobby-call .call-step').innerText(), /gleichem Namen/, 'Wiederverbindung bleibt erklärt');
  const full = await seatBoxes(tv);
  assert.deepEqual(full.map((s) => s.name), ['Annegretchen', 'Ben', 'Cleo', 'Dave']);
  // Voll besetzt: Unter der Überschrift klein in einer Zeile der Weg zurück mit der einen Adresse – kein gelbes Schild,
  // gut lesbar (≥ 28 px) –, darunter füllt die Bühne mit den Figuren den Rest bis über die Statuszeile
  const look = () => tv.evaluate(() => {
    const r = (el) => el.getBoundingClientRect();
    const stage = document.querySelector('.lobby-call > .slots.stage');
    const line = document.querySelector('.lobby-call .call-rejoin');
    const url = line?.querySelector('.url-line');
    const boxes = [...stage.querySelectorAll('.slot')].map((el) => ({ fig: r(el.querySelector('.photo')), sign: r(el.querySelector('.sign')) }));
    return {
      help: r(document.querySelector('.lobby-call .call-help')).bottom,
      stageTop: r(stage).top,
      stageBottom: r(stage).bottom,
      status: r(document.querySelector('.status-line')).top,
      figure: Math.min(...boxes.map((b) => b.fig.height)),
      inside: boxes.every((b) => b.fig.top > r(stage).top && b.sign.bottom < r(stage).bottom),
      feet: boxes.every((b) => Math.abs(b.fig.bottom - boxes[0].fig.bottom) < 1),
      addrSize: url ? parseFloat(getComputedStyle(url).fontSize) : 0,
      addrBg: url ? getComputedStyle(url).backgroundColor : '',
      bigAddr: document.querySelectorAll('.lobby .url-big').length,
      oneLine: url ? Math.abs(r(url).top - r(line.querySelector('.call-step')).top) < 12 : false,
    };
  });
  const fullLook = await look();
  assert.equal(fullLook.bigAddr, 0, 'voll: kein großes Adress-Schild mehr');
  assert.ok(fullLook.addrSize >= 28, `voll: Adresse gut lesbar (${fullLook.addrSize} px)`);
  assert.match(fullLook.addrBg, /rgba\(0, 0, 0, 0\)|transparent/, 'voll: Adresse nicht hervorgehoben');
  assert.ok(fullLook.oneLine, 'voll: Wiederverbindung und Adresse in einer Zeile');
  assert.ok(fullLook.figure >= 280, `voll: Figuren groß (${fullLook.figure} px)`);
  assert.ok(fullLook.inside && fullLook.feet, `Figuren und Schilder stehen auf der Bühne ${JSON.stringify(fullLook)}`);
  assert.ok(fullLook.stageTop - fullLook.help <= 30 && fullLook.status - fullLook.stageBottom >= 8, `voll: Bühne füllt die Spalte ${JSON.stringify(fullLook)}`);

  // 4 → 3: Ben verliert die Verbindung – Platz bleibt, mit Zeichen und Wort; nichts rutscht
  await phones.Ben.context().close();
  await tv.waitForSelector('.slot.offline');
  assert.match(await tv.locator('.slot.offline .slot-off').innerText(), /Verbindung weg/i);
  assert.equal(await tv.locator('.slot.offline .slot-off svg').count(), 1);
  assert.deepEqual(await seatBoxes(tv), full.map((s) => s), 'getrennt: Plätze bleiben stehen');
  await check('voll-getrennt');

  // 4 → 3: Cleo verlässt den Abend – Lücke an Platz 3, Annegretchen und Dave bleiben, wo sie sind
  await phones.Cleo.click('#self-btn');
  await phones.Cleo.click('.sheet >> text=Abend verlassen');
  await phones.Cleo.click('.modal button:text-is("Verlassen")');
  await tv.waitForFunction(() => !window.__arena.players.some((p) => p.name === 'Cleo'));
  await tv.waitForSelector('.slot.empty[data-seat="3"]');
  const three = await seatBoxes(tv);
  assert.equal(three[2].empty, true);
  // Stufe „voll“ → „erste“: Figuren und Bühne werden etwas niedriger, waagerecht rutscht nichts
  for (const i of [0, 1, 3]) assert.deepEqual({ ...three[i], cy: 0 }, { ...full[i], cy: 0 }, `Platz ${i + 1} rutscht nicht`);
  assert.ok(Math.max(...three.map((s) => s.cy)) - Math.min(...three.map((s) => s.cy)) <= 4, 'Reihe bleibt eine Reihe');
  assert.equal(await tv.locator('.slot.empty[data-seat="3"] .slot-no').innerText(), '3');
  await check('drei');
  // Leeres Band geschlossen: Die Bühne folgt 16–24 px nach der Netzwerkhilfe
  const gap = await tv.evaluate(() => {
    const top = Math.min(...[...document.querySelectorAll('.lobby-call > .slots, .lobby-call > .slots *')].map((e) => e.getBoundingClientRect().top));
    return Math.round(top - document.querySelector('.lobby-call .call-help').getBoundingClientRect().bottom);
  });
  assert.ok(gap >= 16 && gap <= 24, `erste Stufe: Abstand Hilfezeile → Plätze ${gap} px`);
  // … und zurück auf vier: Emil bekommt die Lücke
  const emil = await openPhone(browser, server.base, 'Emil', errors);
  pages.push(emil);
  await tv.waitForSelector('.slot.filled[data-seat="3"]');
  const back = await seatBoxes(tv);
  assert.deepEqual(back.map((s) => s.name), ['Annegretchen', 'Ben', 'Emil', 'Dave']);
  for (const i of [0, 1, 2, 3]) assert.deepEqual([back[i].cx, back[i].cy], [full[i].cx, full[i].cy], `Platz ${i + 1} an derselben Stelle`);

  // Setzt aus: eigenes Zeichen und Wort
  await anna.click('.sitout-card .row:has-text("Dave") button:text-is("Aussetzen lassen")');
  await tv.waitForSelector('.slot.sitout .slot-sitout');
  assert.match(await tv.locator('.slot.sitout .slot-sitout').innerText(), /setzt aus/i);
  assert.equal(await tv.locator('.slot.sitout .slot-sitout svg').count(), 1);
  assert.deepEqual(errors, []);
});

test('Auswahl und Ergebnis: Adresse nur im QR-Zettel, kleiner Code und Eck-QR nicht kleiner als vorher, Getrennt-Zeichen verdeckt keinen Namen', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvWith(`http://${ADDR}/`, errors);
  pages.push(tv);
  const anna = await openPhone(browser, server.base, 'Annegretchen', errors);
  const ben = await openPhone(browser, server.base, 'Bartholomäus', errors);
  pages.push(anna, ben);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena?.mode === 'game');
  await tv.evaluate(() => window.__arena.finishGame([1, 2]));
  await tv.waitForSelector('.corner-join svg');
  await settle(tv);
  assertQr(await measureQr(tv), 'qr', QR_BEFORE.results, 'Ergebnis-Eck-QR');
  await ceremonyDone(tv);
  await anna.click('#next');
  await tv.waitForSelector('.lobby.choose .standings li >> nth=1');
  await settle(tv);
  const c = await lobbyCounts(tv, ADDR);
  assert.equal(c.addr, 1, `Auswahl: genau eine Adresse ${JSON.stringify(c)}`);
  assert.equal(c.scan, 1, 'Auswahl: genau eine Scan-Aufforderung');
  assertQr(await measureQr(tv), 'qr', QR_BEFORE.choose, 'Auswahl');
  // Getrennt: Wort unter dem Namen, nicht darüber
  await ben.context().close();
  await tv.waitForSelector('.slot.offline .slot-off');
  const hit = await tv.evaluate(() => {
    const slot = document.querySelector('.slot.offline');
    const a = slot.querySelector('.name').getBoundingClientRect();
    const b = slot.querySelector('.slot-off').getBoundingClientRect();
    const label = slot.querySelector('.slot-off');
    return { overlap: a.left < b.right && b.left < a.right && a.top < b.bottom - 2 && b.top < a.bottom - 2, cut: label.scrollWidth > label.clientWidth + 1 || b.right > slot.getBoundingClientRect().right + 2 };
  });
  assert.deepEqual(hit, { overlap: false, cut: false }, 'Getrennt-Zeichen liegt nicht auf dem Namen und ist ganz zu lesen');
  assert.deepEqual(await outsideSafe(tv), [], 'Auswahl: Schrift im 3-%-Rand');
  await shot(tv, 'tv-lobby-auswahl');
  assert.deepEqual(errors, []);
});

test('Zwei Codes: „1 · WLAN“ und „2 · Spiel“, beide stehen fest (kein Wechsel), Größe wie vorher', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvWith(`http://${ADDR}/`, errors, { wifi: { ssid: 'Party-WLAN', pass: 'geheim123' } });
  pages.push(tv);
  await tv.waitForSelector('#qr-wifi svg');
  await tv.waitForFunction((a) => document.querySelector('.lobby').textContent.includes(a), ADDR);
  await settle(tv);
  assert.deepEqual(await tv.locator('.qr-pair .step').allInnerTexts(), ['1 · WLAN', '2 · Spiel']);
  const m = await measureQr(tv);
  assertQr(m, 'qr-wifi', QR_BEFORE.arriveWifi, 'WLAN-Code');
  assertQr(m, 'qr', QR_BEFORE.arriveWifi, 'Spiel-Code');
  const c = await lobbyCounts(tv, ADDR);
  assert.equal(c.addr, 1, 'mit WLAN-Code: genau eine Adresse');
  assert.equal(c.scan, 1, 'mit WLAN-Code: genau eine Scan-Aufforderung');
  const before = await tv.evaluate(() => [document.getElementById('qr-wifi').innerHTML, document.getElementById('qr').innerHTML]);
  await tv.waitForTimeout(4000);
  const later = await tv.evaluate(() => [document.getElementById('qr-wifi').innerHTML, document.getElementById('qr').innerHTML]);
  assert.deepEqual(later, before, 'kein automatischer Wechsel zwischen den Codes');
  assert.deepEqual(await outsideSafe(tv), []);
  await shot(tv, 'tv-lobby-wlan');

  // Auswahl mit beiden Codes: unverändert groß
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  pages.push(anna);
  await tv.waitForSelector('.slot.filled');
  await startGame(anna, 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena?.mode === 'game');
  await tv.evaluate(() => window.__arena.finishGame([1]));
  await tv.waitForSelector('.results');
  await ceremonyDone(tv);
  await anna.click('#next');
  await tv.waitForSelector('.lobby.choose #qr-wifi svg');
  await settle(tv);
  const m2 = await measureQr(tv);
  assertQr(m2, 'qr-wifi', QR_BEFORE.chooseWifi, 'Auswahl WLAN-Code');
  assertQr(m2, 'qr', QR_BEFORE.chooseWifi, 'Auswahl Spiel-Code');
  assert.deepEqual(await tv.locator('.qr-pair .step').allInnerTexts(), ['1 · WLAN', '2 · Spiel']);
  assert.deepEqual(errors, []);
});

test('Ohne WLAN: keine Adresse, kein Code, Erklärung einmal', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvWith('http://127.0.0.1:8080/', errors);
  pages.push(tv);
  await tv.waitForSelector('.lobby.no-net .qr.no-net');
  const look = async (state) => {
    await settle(tv);
    const r = await tv.evaluate(() => ({
      addr: document.querySelectorAll('.lobby .url, .lobby .url-big, .lobby .cap.addr').length,
      loop: document.querySelector('.lobby').textContent.includes('127.0.0.1'),
      qr: document.querySelectorAll('.lobby .qr:not(.no-net) svg').length,
      help: [...document.querySelectorAll('.lobby .call-help')].map((e) => e.textContent),
    }));
    assert.equal(r.addr, 0, `${state}: keine hervorgehobene Adresse`);
    assert.equal(r.loop, false, `${state}: keine unbrauchbare Adresse`);
    assert.equal(r.qr, 0, `${state}: kein Code`);
    assert.equal(r.help.length, 1, `${state}: Netzwerkhilfe in einer eigenen Zeile`);
    assert.match(r.help[0], /Einstellungen des Fernsehers/);
    assert.deepEqual(await outsideSafe(tv), []);
  };
  await look('leer');
  assert.match(await tv.locator('.lobby-call .call-title').innerText(), /Fernseher ins WLAN/);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  pages.push(anna);
  await tv.waitForSelector('.slot.filled');
  await look('erste');
  await shot(tv, 'tv-lobby-offline');
  assert.deepEqual(errors, []);
});

test('Lobby ohne Scrollbalken bei 1280 × 720, 1920 × 1080 und 3840 × 2160 (Bühne nur skaliert, nie zusätzlich hochgerechnet)', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  for (const [w, h] of [[1280, 720], [1920, 1080], [3840, 2160]]) {
    const tv = await tvWith(`http://${ADDR}/`, errors, { viewport: { width: w, height: h }, season: 'on' });
    pages.push(tv);
    await tv.waitForFunction((a) => document.querySelector('.lobby').textContent.includes(a), ADDR);
    await settle(tv);
    assert.equal(await scrollbars(tv), false, `${w}×${h}: keine Scrollbalken`);
    assert.deepEqual(await outsideSafe(tv), [], `${w}×${h}: Schrift im 3-%-Rand`);
    // Bühne bleibt 1920 × 1080 in CSS-px (Skalierung nur per transform)
    assert.deepEqual(await tv.evaluate(() => [document.getElementById('app').offsetWidth, document.getElementById('app').offsetHeight]), [1920, 1080]);
    if (w === 1280) await shot(tv, 'tv-lobby-1280');
  }
  // Wiederhergestellter Abend mit langer Adresse: Einstellungen sind gesetzt, WLAN-Code bleibt beschriftet
  assert.deepEqual(errors, []);
});

test('Wiederhergestellter Abend (TV-Neustart, alle getrennt): Namen bleiben lesbar, Adresse einmal', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvWith(`http://${ADDR}/`, errors);
  pages.push(tv);
  const phones = [];
  for (const n of ['Annegretchen', 'Ben', 'Kunigundchen']) phones.push(await openPhone(browser, server.base, n, errors));
  await tv.waitForSelector('.slot.filled >> nth=2');
  await startGame(phones[0], 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena?.mode === 'game');
  await tv.evaluate(() => window.__arena.finishGame([1, 2, 3]));
  await tv.waitForSelector('.results');
  await ceremonyDone(tv);
  await phones[0].click('#next');
  await tv.waitForSelector('.lobby.choose');
  for (const p of phones) await p.context().close();
  await tv.reload();
  await tv.addStyleTag({ content: '#debug, #perf-badge { display: none !important; }' });
  await tv.waitForSelector('.slot.filled >> nth=2');
  await tv.waitForFunction((a) => document.querySelector('.lobby').textContent.includes(a), ADDR);
  await settle(tv);
  const names = await tv.evaluate(() => [...document.querySelectorAll('.slot.filled')].map((slot) => {
    const n = slot.querySelector('.name').getBoundingClientRect();
    const o = slot.querySelector('.slot-off')?.getBoundingClientRect();
    return { name: slot.querySelector('.name').textContent, covered: !!o && n.left < o.right && o.left < n.right && n.top < o.bottom - 2 && o.top < n.bottom - 2 };
  }));
  assert.deepEqual(names.map((n) => n.covered), [false, false, false], `Namen frei: ${JSON.stringify(names)}`);
  assert.equal((await lobbyCounts(tv, ADDR)).addr, 1);
  assert.deepEqual(await outsideSafe(tv), []);
  await shot(tv, 'tv-lobby-wiederhergestellt');
  assert.deepEqual(errors, []);
});

test('Ankommen mit Port-Hinweis und WLAN-Code über die Leitung: Code-Beschriftung und eine Adresse', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await ctx.addInitScript(() => { window.ArenaBackup = { text: '', load() { return this.text; }, save(json) { this.text = json; return true; } }; });
  await ctx.route('**/api/info', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), phoneUrl: `http://${ADDR}/` } });
  });
  const tv = await ctx.newPage();
  pages.push(tv);
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/?debug=1&season=off`);
  await tv.waitForFunction((a) => document.querySelector('.lobby')?.textContent.includes(a), ADDR);
  await tv.evaluate(() => window.__arenaPortNote(8080, 8081));
  await tv.locator('#port-note').waitFor();
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  pages.push(anna);
  await tv.waitForSelector('.slot.filled');
  await (await openSettings(anna)).getByText('WLAN für Gäste').click();
  await anna.fill('.modal input', 'Party-WLAN');
  await anna.click('.modal button:text-is("Weiter")');
  await anna.fill('.modal input', 'geheim123');
  await anna.click('.modal button:text-is("Anzeigen")');
  await tv.waitForSelector('#qr-wifi svg');
  await settle(tv);
  assert.deepEqual(await tv.locator('.qr-pair .step').allInnerTexts(), ['1 · WLAN', '2 · Spiel']);
  const c = await lobbyCounts(tv, ADDR);
  assert.equal(c.addr, 1);
  assert.equal(c.scan, 1);
  assert.deepEqual(errors, []);
});

test('WLAN-Hinweiszettel mit langem Namen: zwischen Titelschild und Uhr, höchstens zwei Zeilen, nicht auf QR-Zettel oder Ansage', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  for (const [w, h] of [[1920, 1080], [1280, 720]]) {
    const tv = await tvWith(`http://${ADDR}/`, errors, { viewport: { width: w, height: h }, season: 'on' });
    pages.push(tv);
    const phones = [];
    for (const n of ['Annegretchen', 'Ben', 'Cleo']) phones.push(await openPhone(browser, server.base, n, errors));
    pages.push(...phones);
    await tv.waitForSelector('.slot.filled >> nth=2');
    await (await openSettings(phones[0])).getByText('WLAN für Gäste').click();
    await phones[0].fill('.modal input', 'FritzBox 7590 Gäste Wohnzimmer 2');
    await phones[0].click('.modal button:text-is("Weiter")');
    await phones[0].fill('.modal input', 'geheim123');
    await phones[0].click('.modal button:text-is("Anzeigen")');
    await tv.waitForSelector('#toast.show');
    await tv.waitForTimeout(450); // Einblenden fertig
    const g = await tv.evaluate(() => {
      const t = document.getElementById('toast');
      const rect = (el) => el.getBoundingClientRect();
      const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const tr = rect(t);
      const others = {
        brand: document.querySelector('#topbar .brand'),
        clock: document.getElementById('clock'),
        card: document.querySelector('.join-card'),
        tape: document.querySelector('.join-card .tape'),
        call: document.querySelector('.lobby-call .call-title'),
      };
      const span = t.querySelector('span:last-child');
      const lines = new Set([...(() => { const r = document.createRange(); r.selectNodeContents(span); return r.getClientRects(); })()].map((x) => Math.round(x.top))).size;
      return {
        text: t.textContent,
        hits: Object.entries(others).filter(([, el]) => el && hit(tr, rect(el))).map(([k]) => k),
        lines,
        clipped: span.scrollWidth > span.clientWidth + 1 || getComputedStyle(span).textOverflow === 'ellipsis',
        size: parseFloat(getComputedStyle(t).fontSize),
      };
    });
    assert.match(g.text, /FritzBox 7590 Gäste Wohnzimmer 2/, `${w}: ganzer WLAN-Name ohne „…“`);
    assert.deepEqual(g.hits, [], `${w}: Zettel überdeckt nichts (${JSON.stringify(g)})`);
    assert.ok(g.lines <= 2, `${w}: höchstens zwei Zeilen (${g.lines})`);
    assert.equal(g.clipped, false, `${w}: nichts abgeschnitten`);
    assert.ok(g.size >= 24, `${w}: lesbar (${g.size} px)`);
    assert.deepEqual(await outsideSafe(tv), [], `${w}: Schrift im 3-%-Rand`);
    for (const p of [tv, ...phones]) await p.context().close();
  }
  assert.deepEqual(errors, []);
});

test('Figur am Handy geändert: nur das Bild wechselt, QR-Code und Plätze bleiben dieselben Elemente; gemaltes Bild steht am Stiel', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await tvWith(`http://${ADDR}/`, errors);
  pages.push(tv);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  pages.push(anna, ben);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await tv.waitForFunction(() => !document.querySelector('.sd-cheer'), null, { timeout: 5000 }); // Jubel beim Beitritt endet
  await settle(tv);
  const change = (seat, avatar) => tv.evaluate(async ([seat, avatar]) => {
    const { refreshFigures } = await import('/tv/screens.js');
    const { players } = window.__arenaVote.room;
    const slot = document.querySelectorAll('.slot.filled')[seat];
    const before = [document.querySelector('#qr svg'), slot, document.querySelector('.lobby')];
    const art = slot.querySelector('.photo').innerHTML;
    players[seat].avatar = avatar;
    const ok = refreshFigures(document.getElementById('screen'), players);
    const after = [document.querySelector('#qr svg'), document.querySelectorAll('.slot.filled')[seat], document.querySelector('.lobby')];
    return { ok, same: before.every((el, i) => el && el === after[i]), changed: slot.querySelector('.photo').innerHTML !== art };
  }, [seat, avatar]);
  const fig = { kind: 'figur', id: 'frosch', color: 0, look: 'froh', hat: 'krone', glasses: 'sonne' };
  assert.deepEqual(await change(0, { fig }), { ok: true, same: true, changed: true });
  assert.deepEqual(await change(1, { strokes: [{ c: '#e8473f', w: 0.08, p: [0.2, 0.5, 0.8, 0.5] }], bg: '#ffd23f' }), { ok: true, same: true, changed: true });
  assert.equal(await tv.locator('.slot .sd-drawn .avatar img').count(), 1);
  await tv.waitForFunction(() => !document.querySelector('.sd-cheer'), null, { timeout: 5000 });
  await settle(tv);
  const running = await tv.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.target?.closest('.slots')).length);
  assert.equal(running, 0, 'danach steht auf der Bühne alles still');
  await shot(tv, 'tv-lobby-gemalt');
  assert.deepEqual(errors, []);
});
