// Gemeinsame Spielbühne am TV (ui-plan 2B, web/tv/stage.js): Flunkerfakten-Auflösung gibt die Rampe frei, die Bühne
// bekommt den Platz wirklich; nach dem Verlassen (nächstes Spiel, Sprung zur Lobby) gilt wieder die Standardaufteilung.
// Dazu: Die Behauptung springt beim Rundenende nicht zur Seite, der Hinweis „letzter Spieler“ steht in einer eigenen
// Zeile (höchstens zwei Zeilen) und verschwindet wieder, Countdown/Uhr weichen zuerst, keine Scrollbalken.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, startGame, leaderMenu, shot, outsideSafe, scrollbars, ceremonyDone } from './harness.mjs';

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
const NAMES = ['Maximiliana', 'Bartholomäus', 'Chrysanthemu', 'Annegretchen']; // je 12 Zeichen

/** Aufteilung der Rundenbühne: Attribut, Unterkante der Spielfläche, Rampe sichtbar? (CSS-px der Bühne) */
const layout = (tv) => tv.evaluate(() => {
  const s = document.getElementById('app').getBoundingClientRect().width / 1920;
  const root = document.querySelector('.rounds');
  if (!root) return null;
  const main = root.querySelector('.rounds-main').getBoundingClientRect();
  const foot = root.querySelector('.rounds-foot');
  const r = root.getBoundingClientRect();
  return {
    layout: root.dataset.layout ?? 'default',
    mainBottom: Math.round((main.bottom - r.top) / s),
    stageBottom: Math.round((r.bottom - r.top) / s),
    foot: getComputedStyle(foot).display !== 'none' && foot.getBoundingClientRect().height > 0,
    footTop: Math.round((foot.getBoundingClientRect().top - r.top) / s),
  };
});

/** Linke Kante des ersten Buchstabens der Behauptung (CSS-px der Bühne). */
const questionLeft = (tv) => tv.evaluate(() => {
  const s = document.getElementById('app').getBoundingClientRect().width / 1920;
  const q = document.querySelector('.fib-card .fib-q');
  const range = document.createRange();
  range.setStart(q.firstChild, 0);
  range.setEnd(q.firstChild, 1);
  return range.getBoundingClientRect().left / s;
});

const settle = (page) => page.waitForFunction(() => !document.querySelector('.fly-pt')
  && document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity), null, { timeout: 15_000, polling: 200 }).catch(() => {});

async function tip(p, pick = true, bet = 'safe') {
  await p.click(`.fib-btn.${pick ? 'w' : 'l'}`);
  await p.click(`.fib-bet-opt.${bet}`);
  await p.click('.fib-send');
}

function assertDefault(l, what) {
  assert.ok(l, `${what}: Rundenbühne da`);
  assert.equal(l.layout, 'default', `${what}: Standardaufteilung`);
  assert.equal(l.foot, true, `${what}: Rampe sichtbar`);
  assert.equal(l.mainBottom, l.footTop, `${what}: Spielfläche endet an der Rampe`);
}

test('Flunkerfakten: Hinweis „letzter Spieler“, Auflösung mit freier Rampe, drei Spiele hintereinander und zurück zur Lobby', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const tv = await openTv(browser, server.base, '?debug=1&season=on', errors);
  pages.push(tv);
  await tv.addStyleTag({ content: '#debug, #perf-badge { display: none !important; }' });
  const phones = [];
  for (const n of NAMES) phones.push(await openPhone(browser, server.base, n, errors));
  pages.push(...phones);
  await tv.waitForSelector('.slot.filled >> nth=3');

  // ---- Spiel 1: Flunkerfakten (25 s, damit die Nachzügler-Bremse greift) ----
  await startGame(phones[0], 'Flunkerfakten', ['8', '25 s']);
  for (const p of phones) await p.waitForSelector('.fib-btn', { timeout: 15000 });
  assertDefault(await layout(tv), 'Eingabe');
  // Drei geben ab → Hinweis für die Letzte (12 Zeichen) in der reservierten Zeile, höchstens zwei Zeilen
  const hurry = tv.locator('.rounds-hurry.on');
  assert.equal(await hurry.count(), 0, 'vorher kein Hinweis');
  await tip(phones[0], true, 'sure');
  await tip(phones[1], false, 'safe');
  await tip(phones[2], false, 'sure');
  await hurry.waitFor();
  await tv.waitForTimeout(400);
  const h = await tv.evaluate(() => {
    const el = document.querySelector('.rounds-hurry');
    const s = document.getElementById('app').getBoundingClientRect().width / 1920;
    const r = el.getBoundingClientRect();
    const lh = parseFloat(getComputedStyle(el).lineHeight);
    const range = document.createRange();
    range.selectNodeContents(el);
    const lines = new Set([...range.getClientRects()].map((x) => Math.round(x.top / s / 10))).size;
    const card = document.querySelector('.fib-card').getBoundingClientRect();
    const ramp = document.querySelector('.rounds-status').getBoundingClientRect();
    const hit = (a, b) => a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2;
    return { text: el.textContent, lines, height: r.height / s, lh, clipped: el.scrollHeight > el.clientHeight + 1, onCard: hit(r, card), onRamp: hit(r, ramp), toast: document.getElementById('toast')?.classList.contains('show') && /Nur noch/.test(document.getElementById('toast').textContent) };
  });
  assert.match(h.text, /Nur noch Annegretchen fehlt/);
  assert.ok(h.lines <= 2 && !h.clipped, `höchstens zwei Zeilen, nichts abgeschnitten: ${JSON.stringify(h)}`);
  assert.equal(h.onCard, false, 'Hinweis liegt nicht auf der Behauptung');
  assert.equal(h.onRamp, false, 'Hinweis liegt nicht auf der Rampe');
  assert.ok(!h.toast, 'kein zusätzlicher Toast');
  assert.deepEqual(await outsideSafe(tv, '.rounds-hurry'), [], 'Hinweis im 3-%-Rand');
  assert.deepEqual(await outsideSafe(tv, '.rounds-status'), [], 'Statuszeile der Rampe („abgegeben“, „überlegt“) im 3-%-Rand');
  // Ruhige Fläche: deckender Papiergrund, 8 px über der Rampe, kein gemalter Zettel oder Stempel darunter
  const calm = await tv.evaluate(() => {
    const el = document.querySelector('.rounds-hurry');
    const s = document.getElementById('app').getBoundingClientRect().width / 1920;
    const r = el.getBoundingClientRect();
    const foot = document.querySelector('.rounds-foot').getBoundingClientRect();
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const props = [...document.querySelectorAll('.fib-props > g')].map((g) => g.getBoundingClientRect()).filter((b) => hit(r, b));
    return { bg: getComputedStyle(el).backgroundColor, gap: Math.round((foot.top - r.bottom) / s), props: props.length };
  });
  assert.match(calm.bg, /^rgb\(/, 'Hinweis mit deckendem Papiergrund');
  assert.equal(calm.gap, 8, '8 px über der Rampe');
  assert.equal(calm.props, 0, 'Hinweis liegt auf keinem Deko-Zettel und keinem Stempel');
  await shot(tv, 'tv-stage-letzter');
  const qPrompt = await questionLeft(tv);
  // Kopfleiste: Titel und Runden-Punkte nie abgeschnitten (Countdown/Uhr weichen zuerst)
  const head = () => tv.evaluate(() => {
    const cut = (el) => !!el && el.scrollWidth > el.clientWidth + 1;
    const vis = (sel) => { const el = document.querySelector(sel); return !!el && !el.hidden && getComputedStyle(el).display !== 'none'; };
    return { title: cut(document.querySelector('.sh-title')), round: cut(document.querySelector('.sh-round')), left: vis('.stage-left'), clock: vis('.stage-clock') };
  });
  assert.deepEqual(await head(), { title: false, round: false, left: true, clock: true }, 'genug Platz: alles sichtbar');
  // Enger Titel (langer Untertitel): zuerst geht der Countdown, dann die Uhr – Runden-Punkte bleiben ganz
  await tv.evaluate(() => window.__arena.instance.head.setSub('Sonderrunde mit sehr langem Untertitel für den Test'));
  const tight = await head();
  assert.equal(tight.left, false, 'eng: Countdown weicht zuerst');
  assert.equal(tight.round, false, 'Runden-Punkte nicht abgeschnitten, solange Countdown/Uhr weichen können');
  assert.ok(!tight.clock || !tight.left, 'Uhr weicht nie vor dem Countdown');
  await tv.evaluate(() => window.__arena.instance.head.setSub(''));
  assert.deepEqual(await head(), { title: false, round: false, left: true, clock: true }, 'wieder Platz: Countdown und Uhr zurück');

  await tip(phones[3], true, 'safe');
  await tv.waitForFunction(() => !document.querySelector('.rounds[data-phase="answer"]'));
  assert.equal(await tv.locator('.rounds-hurry.on').isVisible(), false, 'Runde zu → Hinweis weg');

  // Auflösung: Rampe frei, Spielfläche bis unten, Behauptung bleibt links an ihrer Kante
  await tv.waitForSelector('.fib-rows .rr >> nth=3', { timeout: 10000 });
  await settle(tv);
  const rev = await layout(tv);
  assert.equal(rev.layout, 'reveal-cards');
  assert.equal(rev.foot, false, 'Rampe ausgeblendet');
  assert.equal(rev.mainBottom, rev.stageBottom, 'Spielfläche reicht bis zum Bildrand (keine leere Leiste)');
  const qReveal = await questionLeft(tv);
  assert.ok(Math.abs(qReveal - qPrompt) <= 6, `Behauptung springt nicht zur Seite: ${qPrompt.toFixed(1)} → ${qReveal.toFixed(1)}`);
  // Gesamtstand (Kopfleiste) und Rundengewinn (Karte) bleiben getrennt erkennbar und stimmen
  // Punkte landen erst nach der Stempel-Animation; dann muss die Kopfleiste den Gesamtstand tragen
  await tv.waitForFunction(() => {
    const g = window.__arena.instance;
    return g.revealed && [...document.querySelectorAll('.stage-head .sh-p')].every((el) => el.querySelector('.cs').textContent.replace('−', '-') === String(g.scores[el.dataset.id]));
  }, null, { timeout: 10000 });
  const nums = await tv.evaluate(() => {
    const g = window.__arena.instance;
    return {
      cards: [...document.querySelectorAll('.fib-rows .rr')].reduce((a, el) => a + Number(el.dataset.gain), 0),
      gains: Object.values(g.result.gains).reduce((a, v) => a + v, 0),
      shown: [...document.querySelectorAll('.fib-rows .rr .gain')].map((el) => el.textContent),
    };
  });
  assert.equal(nums.cards, nums.gains, 'Karten = Rundengewinn');
  assert.equal(nums.shown.length, 4);
  // Inhalte im 3-%-Rand, Karten-Namen ganz, nichts ragt aus der Bühne
  assert.deepEqual(await outsideSafe(tv, '.rounds-main'), [], 'Auflösung im 3-%-Rand');
  const clippedNames = await tv.evaluate(() => [...document.querySelectorAll('.fib-rows .nm')].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => `${el.textContent} ${el.scrollWidth}/${el.clientWidth} gain=${el.parentElement.querySelector('.gain').getBoundingClientRect().width}`));
  assert.deepEqual(clippedNames, []);
  await shot(tv, 'tv-stage-fib-aufloesung');
  // Keine Scrollbalken bei 1280 × 720 und 3840 × 2160 (Bühne skaliert nur)
  for (const [w, hh] of [[1280, 720], [3840, 2160], [1920, 1080]]) {
    await tv.setViewportSize({ width: w, height: hh });
    await tv.waitForTimeout(200);
    assert.equal(await scrollbars(tv), false, `${w}×${hh}: keine Scrollbalken`);
    if (w === 1280) await shot(tv, 'tv-stage-fib-aufloesung-1280');
  }

  // Nächste Runde: wieder Standard
  await tv.waitForSelector('.rounds[data-phase="intro"]', { timeout: 15000 });
  assertDefault(await layout(tv), 'nächste Runde');

  // ---- Spiel 1 beenden → Ergebnis → Lobby ----
  await tv.evaluate(() => window.__arena.finishGame([1, 2, 3, 4]));
  await tv.waitForSelector('.results');
  await ceremonyDone(tv);
  await phones[0].click('#next');
  await tv.waitForSelector('.lobby');
  assert.equal(await tv.evaluate(() => document.body.classList.contains('has-stage')), false);

  // ---- Spiel 2: Schätzeisen – Auflösung ohne Variante ----
  await startGame(phones[0], 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena?.game === 'estimate');
  await tv.waitForSelector('.rounds[data-phase="answer"]', { timeout: 15000 });
  assertDefault(await layout(tv), 'Schätzeisen Eingabe');
  await leaderMenu(phones[0], 'Zug überspringen');
  await tv.waitForSelector('.rounds[data-phase="reveal"]', { timeout: 10000 });
  assertDefault(await layout(tv), 'Schätzeisen Auflösung');
  await tv.evaluate(() => window.__arena.finishGame([2, 1, 3, 4]));
  await tv.waitForSelector('.results');
  await ceremonyDone(tv);
  await phones[0].click('#next');
  await tv.waitForSelector('.lobby');

  // ---- Spiel 3: Flunkerfakten mit getrennter Person – Rampe bleibt (nur sie zeigt „Verbindung weg“) ----
  await startGame(phones[0], 'Flunkerfakten', ['8', '15 s']);
  for (const p of phones) await p.waitForSelector('.fib-btn', { timeout: 15000 });
  await phones[3].context().close();
  await tv.waitForSelector('.rs-player.off', { timeout: 20000 });
  await tip(phones[0]);
  await tip(phones[1]);
  await tip(phones[2]);
  await tv.waitForSelector('.rounds[data-phase="reveal"] .fib-rows .rr >> nth=3', { timeout: 15000 });
  await settle(tv);
  const kept = await layout(tv);
  assertDefault(kept, 'Auflösung mit getrennter Person');
  assert.match(await tv.locator('.rs-player.off').innerText(), /Verbindung weg/);
  // Sprung zur Lobby mitten in der Auflösung: Standardaufteilung der Hülle zurück
  await leaderMenu(phones[0], 'Spiel beenden');
  await phones[0].click('.modal-buttons >> text=Beenden');
  await tv.waitForSelector('.lobby');
  const shell = await tv.evaluate(() => ({
    rounds: document.querySelectorAll('.rounds, [data-layout]').length,
    stage: document.body.classList.contains('has-stage'),
    topbar: getComputedStyle(document.getElementById('topbar')).display !== 'none',
    screenTop: Math.round(document.getElementById('screen').offsetTop),
  }));
  assert.deepEqual(shell, { rounds: 0, stage: false, topbar: true, screenTop: 96 }, 'Lobby: keine Reste der Bühnenvariante');
  assert.deepEqual(errors.filter((e) => !/Maximiliana|Bartholomäus|Chrysanthemu|Annegretchen/.test(e)), []);
});
