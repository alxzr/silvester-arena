// Party-Mix einstellbar und sichtbar: Schalter Harmlos/Frech und Kurz/Normal, Spielplan nach dem Start,
// Fortschrittsleiste mit Emblemen auf dem Zwischenstand.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, watchErrors, mixOptions } from './harness.mjs';
import { MIX_OPTIONS, MIX_SHORT } from '../web/core/mix.js';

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

const closeAll = (pages) => () => Promise.all(pages.map((p) => p.context().close().catch(() => {})));
const ALL = ['golf', 'tiel', 'kork', 'draw', 'estimate', 'emoji', 'fib', 'confess', 'whowould', 'timing', 'blei', 'slk'];

test('Mix-Schalter wirken auf die Optionen, Spielplan erscheint, Fortschrittsleiste stört das Podest nicht', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  await tv.evaluate((ids) => localStorage.setItem('silvester-arena.rules', JSON.stringify({ at: Date.now(), ids })), ALL);
  const names = ['Anna', 'Maximilianus', 'Ben', 'Clara'];
  const phones = [];
  for (const n of names) phones.push(await openPhone(browser, server.base, n, errors));
  t.after(closeAll([tv, ...phones]));
  const anna = phones[0];
  await tv.waitForSelector('.slot.filled >> nth=3');
  await anna.click('.mix-card .seg[aria-label="Anzahl Spiele"] button:text-is("7")');
  await mixOptions(anna);
  await anna.click('.mix-card .seg[aria-label="Ton"] button:text-is("Harmlos")');
  await anna.click('.mix-card .seg[aria-label="Länge"] button:text-is("Kurz")');
  await anna.waitForSelector('.mix-set-note >> text=weniger Runden');
  await anna.click('#party-start');
  // Spielplan: alle Spiele in Reihenfolge, das erste Spiel wartet so lange
  await tv.waitForSelector('#mix-plan:not([hidden])');
  const plan = await tv.evaluate(() => window.__arena.mixEntries);
  assert.equal(plan.length, 7);
  assert.equal(await tv.locator('#mix-plan .mp-list li:not(.mp-end)').count(), 7);
  assert.deepEqual(await tv.evaluate(() => window.__arena.pause), ['plan']);
  for (const e of plan) {
    assert.deepEqual(e.options, { ...MIX_OPTIONS[e.game], ...(MIX_SHORT[e.game] ?? {}), ...(['confess', 'whowould'].includes(e.game) ? { spice: 'mild' } : {}) }, e.game);
  }
  // pauseReason 'plan': Auftakt, keine Pause – kein Pausenzeichen, kein „Weiter“, auch nicht bei der Spielleitung
  for (const p of [anna, phones[2]]) {
    await p.waitForSelector('#pausebar[data-reason="plan"] >> text=/Gleich geht/');
    assert.doesNotMatch(await p.innerText('#pausebar'), /pause/i);
    assert.equal(await p.locator('#pausebar button').count(), 0, 'kein „Weiter“ im Spielplan');
    assert.equal(await p.locator('#pausebar .plan-card').count(), 1);
  }
  await shot(tv, 'mixplan-1-plan');
  // OK auf der Fernbedienung legt sofort los
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('#mix-plan[hidden]', { state: 'attached' });
  assert.deepEqual(await tv.evaluate(() => window.__arena.pause), []);
  // Zwischenstand mit zwei Auszeichnungen je Person: Leiste unter dem Podest, nichts überlappt
  await tv.waitForTimeout(700);
  await tv.evaluate(() => {
    const ids = window.__arena.shellPlayers;
    window.__arena.finishGame(null, ids.flatMap((id, i) => [{ id, icon: 'star', title: `Orden ${i + 1}a`, text: 't' }, { id, icon: 'crown', title: `Orden ${i + 1}b`, text: 't' }]));
  });
  await tv.waitForSelector('.results .mix-track');
  await tv.waitForTimeout(4500); // Podest und Auszeichnungen stehen
  assert.equal(await tv.locator('.mix-track .mt-step').count(), 8, '7 Spiele + Siegerehrung');
  assert.equal(await tv.locator('.mix-track .mt-step.now').count(), 1);
  // Leiste in der rechten Spalte zwischen Abendwertung und QR-Zettel: überlappt keins von beiden, alle Zeilen sichtbar
  const rect = (sel) => tv.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, right: r.right }; }, sel);
  const track = await rect('.mix-track');
  const sheet = await rect('.evening');
  const qr = await rect('.corner-join');
  const lastRow = await rect('.mix-race li:last-child');
  assert.ok(sheet.bottom <= track.top + 4 && track.bottom <= qr.top + 4, JSON.stringify({ sheet, track, qr }));
  assert.ok(lastRow.bottom <= sheet.bottom, 'letzte Zeile der Abendwertung sichtbar');
  assert.ok(await tv.evaluate(() => { const r = document.querySelector('.mt-row'); return r.scrollWidth <= r.clientWidth + 1; }), 'alle Embleme passen in die Leiste');
  await shot(tv, 'mixplan-2-track');
  assert.deepEqual(errors, []);
});

// N3: „Spielplan überspringen“ wirkt nur, solange der Plan steht; Tipp oder OK kurz nach dem Schließen gilt noch dem Plan
async function mixWithRules(t, errors) {
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const pages = [tv];
  t.after(closeAll(pages));
  const phones = [];
  for (const n of ['Anna', 'Ben']) {
    // ?debug=1: Test-Haken window.__phone (Nachricht ohne Ziel schicken)
    const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
    const p = await ctx.newPage();
    pages.push(p);
    watchErrors(p, n, errors);
    await p.goto(`${server.base}/?debug=1`);
    await p.fill('#name', n);
    await p.click('#go');
    phones.push(p);
  }
  await tv.waitForSelector('.slot.filled >> nth=1');
  await phones[0].click('#party-start');
  await tv.waitForSelector('#mix-plan:not([hidden])');
  return { tv, anna: phones[0] };
}
/** Regelkarte des ersten Spiels steht noch (nicht weggetippt). */
async function rulesStill(tv, anna) {
  await tv.waitForTimeout(400);
  assert.equal(await tv.evaluate(() => window.__arena.intro), true, 'Regelkarte bzw. Einleitung noch da');
  assert.ok(await anna.locator('.rules-phone').count(), 'Regelkarte am Handy noch da');
}

test('Spielplan per OK zu, „Spielplan überspringen“ kommt hinterher → trifft nicht die Regelkarte', async (t) => {
  const errors = [];
  const { tv, anna } = await mixWithRules(t, errors);
  await anna.waitForSelector('#pausebar[data-reason="plan"]');
  await anna.click('#menu-btn');
  const item = anna.locator('.sheet >> text=Spielplan überspringen');
  await item.waitFor();
  assert.equal(await anna.locator('.menu-sheet .tile:text-is("Pause")').count(), 0, 'Pause wirkt im Spielplan nicht – steht auch nicht im Menü');
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('#mix-plan[hidden]', { state: 'attached' });
  await item.click();
  await anna.waitForSelector('.rules-phone');
  await rulesStill(tv, anna);
  assert.deepEqual(errors, []);
});

test('Spielplan per Handy zu, OK auf der Fernbedienung kommt hinterher → trifft nicht die Regelkarte', async (t) => {
  const errors = [];
  const { tv, anna } = await mixWithRules(t, errors);
  await anna.waitForSelector('#pausebar[data-reason="plan"]');
  await anna.click('#menu-btn');
  await anna.click('.sheet >> text=Spielplan überspringen');
  await tv.waitForSelector('#mix-plan[hidden]', { state: 'attached' });
  await tv.keyboard.press('Enter');
  await anna.waitForSelector('.rules-phone');
  await rulesStill(tv, anna);
  // Nach der Frist wirkt „Los geht’s!“ normal
  await anna.waitForTimeout(300);
  await anna.click('.rules-phone #go');
  await tv.waitForFunction(() => !window.__arena.pause.length && window.__arena.mode === 'game');
  assert.deepEqual(errors, []);
});

test('Tipp ohne Ziel kurz nach dem selbst abgelaufenen Spielplan wird verworfen', async (t) => {
  const errors = [];
  const { tv, anna } = await mixWithRules(t, errors);
  // Plan läuft von selbst ab (5 s); im selben Moment kommt ein „skip“ ohne Ziel an
  await tv.waitForSelector('#mix-plan[hidden]', { state: 'attached', timeout: 10_000 });
  await anna.evaluate(() => window.__phone.send({ type: 'skip' }));
  await anna.waitForSelector('.rules-phone');
  await rulesStill(tv, anna);
  assert.deepEqual(errors, []);
});
