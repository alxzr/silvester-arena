// Handy-Lobby der Spielleitung: „Was spielen wir?“ – Party-Mix oder Einzelspiel, „Gruppe abstimmen lassen“ und eine
// Haupttaste. Prüft geometrisch, dass Startwege und Haupttaste ohne Scrollen sichtbar sind (390 × 780, 360 × 640),
// dass ohne Auswahl nie der Mix startet, dass die Auswahl Lobby-Updates übersteht und dass ein Gast die kleine Karte
// „Anna wählt das Spiel“ sieht – auch beim Leitungswechsel nie den Startknopf.
// Bildschirmfotos: LOBBY_SHOTS=/pfad (sonst e2e/shots/).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { startDevServer } from '../server/dev-server.mjs';
import { startServer, launch, openTv, openPhone, watchErrors, singleGames, mixOptions, handOver, leaderMenu, skipRules, SHOTS, ceremonyDone } from './harness.mjs';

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

const SHOT_DIR = process.env.LOBBY_SHOTS || SHOTS;
async function snap(page, name) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity), null, { timeout: 4000, polling: 100 }).catch(() => {});
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}
const closeAll = (pages) => () => Promise.all(pages.map((p) => p.context().close().catch(() => {})));

/** TV plus Handys (Leitung zuerst), alle verbunden. */
async function room(names, errors, query = '?debug=1&season=off') {
  const tv = await openTv(browser, server.base, query, errors);
  const phones = [];
  for (const n of names) phones.push(await openPhone(browser, server.base, n, errors));
  await tv.waitForSelector(`.slot.filled >> nth=${names.length - 1}`);
  await phones[0].waitForSelector('#mode-mix');
  await phones[0].waitForTimeout(400); // Einblendungen und „Weiter unten“ gesetzt
  return { tv, phones };
}

/**
 * Leer, wenn das Element ganz im sichtbaren Bereich steht – im Fenster, im Ausschnitt seiner Scrollfläche und
 * nicht verdeckt (Mittelpunkt trifft das Element). Sonst eine Beschreibung des Problems.
 */
function inView(p, sel) {
  return p.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return `${sel} fehlt`;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return `${sel} unsichtbar`;
    const sc = el.closest('.scroll');
    const clip = sc ? sc.getBoundingClientRect() : { top: 0, bottom: innerHeight };
    const top = Math.max(0, clip.top);
    const bottom = Math.min(innerHeight, clip.bottom);
    if (r.top < top - 0.5 || r.bottom > bottom + 0.5 || r.left < -0.5 || r.right > innerWidth + 0.5) {
      return `${sel} nicht ganz im Bild: ${Math.round(r.top)}–${Math.round(r.bottom)} (sichtbar ${Math.round(top)}–${Math.round(bottom)})`;
    }
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!el.contains(hit)) return `${sel} verdeckt von ${hit?.tagName}.${hit?.className}`;
    return '';
  }, sel);
}

/** Startwege, Abstimmung und Haupttaste ohne Scrollen im Bild; Haupttaste 52–56 px hoch, Tippflächen ≥ 44 px. */
async function assertStartPaths(p, label, { vote = true } = {}) {
  assert.equal(await p.locator('.lobby-phone').evaluate((e) => e.scrollTop), 0, `${label}: nicht gescrollt`);
  const sels = ['#mode-mix', '#mode-single', '#party-start', ...(vote ? ['#vote-start'] : [])];
  for (const sel of sels) assert.equal(await inView(p, sel), '', `${label}: ${sel}`);
  const start = await p.locator('#party-start').boundingBox();
  assert.ok(start.height >= 52 && start.height <= 56, `${label}: Haupttaste ${start.height} px`);
  for (const sel of ['#mode-mix', '#mode-single', ...(vote ? ['#vote-start'] : [])]) {
    const b = await p.locator(sel).boundingBox();
    assert.ok(b.height >= 44 && b.width >= 44, `${label}: ${sel} ${b.width}×${b.height}`);
  }
  // beide Startwege gleich breit, nebeneinander
  const [a, b] = [await p.locator('#mode-mix').boundingBox(), await p.locator('#mode-single').boundingBox()];
  assert.ok(Math.abs(a.width - b.width) <= 1 && Math.abs(a.y - b.y) <= 1, `${label}: Kacheln ${a.width}/${b.width}`);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: kein seitliches Scrollen`);
}

/** Kein Text läuft aus seinem Kasten (Kacheln, Abstimmung, Mix-Zeile, Haupttaste). */
async function overflowing(p) {
  return p.evaluate(() => [...document.querySelectorAll('.mode-tile b, .mode-tile small, .vote-row b, .vote-row small, .mix-sum-t, #party-start, .foot-note, .wait-card .wl-who')]
    .filter((el) => el.offsetParent && (el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > (el.closest('.mode-tile, .list-row, .card, .foot')?.getBoundingClientRect().right ?? innerWidth) + 1))
    .map((el) => `${el.className || el.tagName}: „${el.textContent.trim().slice(0, 30)}“`));
}

test('Leitung mit vier Gästen: Startwege, Abstimmung und Haupttaste ohne Scrollen (390 × 780 und 360 × 640); Mix startet mit einer Aktion', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben', 'Cleo', 'Dave'], errors);
  t.after(closeAll([tv, ...phones]));
  const [anna] = phones;
  assert.equal(await anna.getAttribute('#mode-mix', 'aria-pressed'), 'true', 'Mix ist voreingestellt');
  assert.equal(await anna.getAttribute('#mode-single', 'aria-pressed'), 'false');
  assert.equal(await anna.locator('.catalog').isHidden(), true, 'im Mix keine Spielliste');
  await assertStartPaths(anna, '390×780');
  assert.deepEqual(await overflowing(anna), []);
  await snap(anna, 'lobby-start-1-mix-390');
  await anna.setViewportSize({ width: 360, height: 640 });
  await anna.waitForTimeout(300);
  await assertStartPaths(anna, '360×640');
  assert.deepEqual(await overflowing(anna), []);
  await snap(anna, 'lobby-start-1-mix-360');
  // Einzelspiel ist auch bei 360 × 640 ohne Scrollen ein Tipp entfernt
  await anna.click('#mode-single');
  await assertStartPaths(anna, '360×640 Einzelspiel');
  assert.equal(await anna.locator('.catalog').isVisible(), true, 'Liste sofort da (darf scrollen)');
  await anna.click('#mode-mix');
  // eine einzige Aktion startet den voreingestellten Mix
  assert.equal(await anna.innerText('#party-start'), '5 Spiele starten');
  await anna.click('#party-start');
  await tv.waitForFunction(() => window.__arena?.mixPlan);
  assert.equal((await tv.evaluate(() => window.__arena.mixPlan)).length, 5);
  assert.deepEqual(errors, []);
});

test('Einzelspiel: Liste mit Emblem, Titel, Spielerzahl und Sperrgrund; Auswahl startet; ohne Auswahl startet nie der Mix', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben'], errors);
  t.after(closeAll([tv, ...phones]));
  const [anna] = phones;
  await singleGames(anna);
  assert.equal(await anna.locator('.mix-card').isHidden(), true, 'Mix-Karte weg');
  // geschlossene Kacheln: Emblem, Titel, Spielerzahl – gesperrte mit Grund; Regeltext erst beim Öffnen
  const est = anna.locator('.catalog .game-card', { hasText: 'Schätzeisen' });
  assert.equal(await est.locator('.emblem').count(), 1);
  assert.match(await est.locator('.gcf-min').innerText(), /1–4 Leute/);
  assert.equal(await est.locator('.blurb').isHidden(), true, 'Regelkurztext erst beim Auswählen');
  const locked = anna.locator('.catalog .game-card.locked').first();
  assert.match(await locked.locator('.lock-tag').innerText(), /ab \d Spielern/);
  // ohne Auswahl: Haupttaste aus, auch ein erzwungener Klick startet nichts
  assert.equal(await anna.innerText('#party-start'), 'Erst ein Spiel antippen');
  assert.equal(await anna.locator('#party-start').isDisabled(), true);
  await anna.evaluate(() => { const b = document.querySelector('#party-start'); b.disabled = false; b.click(); });
  await anna.waitForTimeout(500);
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'lobby', 'kein Start ohne Auswahl');
  assert.equal(await tv.evaluate(() => window.__arena.mixPlan ?? null), null, 'schon gar nicht der Mix');
  // gesperrtes Spiel: Taste erklärt den Grund
  await locked.locator('.head').click();
  assert.match(await anna.innerText('#party-start'), /: ab \d Spielern$/);
  assert.equal(await anna.locator('#party-start').isDisabled(), true);
  // Auswahl: Regeltext und Optionen offen, Karte im Bild, Taste nennt das Spiel
  await est.locator('.head').click();
  await anna.waitForFunction(() => document.querySelector('#party-start').textContent === 'Schätzeisen starten');
  assert.equal(await est.locator('.blurb').isVisible(), true);
  await anna.waitForTimeout(600); // sanftes Scrollen
  assert.equal(await inView(anna, '.catalog .game-card.open .head'), '', 'gewählte Karte im Bild');
  await snap(anna, 'lobby-start-2-single-390');
  // Karte wieder zu: kein Rückfall auf den Mix
  await est.locator('.head').click();
  assert.equal(await anna.innerText('#party-start'), 'Erst ein Spiel antippen');
  await est.locator('.head').click();
  await anna.click('#party-start');
  await tv.waitForFunction(() => window.__arena.game === 'estimate');
  assert.equal(await tv.evaluate(() => window.__arena.mixPlan), null, 'kein Party-Mix');
  assert.deepEqual(errors, []);
});

test('Party-Mix: 3 / 5 / 7 und Zusammenfassung aus echten Werten; „Mix anpassen“ an Ort und Stelle, Werte danach lesbar', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben', 'Cleo'], errors);
  t.after(closeAll([tv, ...phones]));
  const [anna] = phones;
  const total = await anna.locator('.mix-chip').count();
  assert.ok(total >= 10);
  assert.equal(await anna.locator('.mix-more').isHidden(), true, 'Optionen zu');
  assert.equal(await anna.innerText('.mix-sum-t'), `Frech · normale Länge · ${total} von ${total} Spielen`);
  assert.doesNotMatch(await anna.innerText('.mix-card'), /Min/, 'keine erfundene Dauer');
  for (const n of ['3', '7', '5']) {
    await anna.click(`.mix-count button:text-is("${n}")`);
    assert.equal(await anna.innerText('#party-start'), `${n} Spiele starten`);
    assert.match(await anna.innerText('.foot-note'), new RegExp(`Party-Mix · ${n} Spiele · alle 3 bereit`));
  }
  await mixOptions(anna);
  assert.equal(await anna.getAttribute('.mix-adjust', 'aria-expanded'), 'true');
  await anna.click('.mix-card .seg[aria-label="Ton"] button:text-is("Harmlos")');
  await anna.click('.mix-card .seg[aria-label="Länge"] button:text-is("Kurz")');
  await anna.click('.mix-chip[data-id="golf"]');
  await tv.waitForFunction(() => JSON.parse(localStorage.getItem('silvester-arena.mixOff') || '[]').includes('golf'));
  await snap(anna, 'lobby-start-3-mix-open');
  await anna.click('.mix-adjust'); // „Fertig“
  assert.equal(await anna.locator('.mix-more').isHidden(), true);
  assert.equal(await anna.innerText('.mix-sum-t'), `Harmlos · kurze Spiele · ${total - 1} von ${total} Spielen`);
  // gespeicherte Werte (keine zweiten): nach Neuladen derselbe Stand
  await anna.reload();
  await anna.waitForSelector('#mode-mix');
  assert.equal(await anna.innerText('.mix-sum-t'), `Harmlos · kurze Spiele · ${total - 1} von ${total} Spielen`);
  assert.equal(await anna.innerText('#party-start'), '5 Spiele starten');
  assert.deepEqual(errors, []);
});

/**
 * Mix-Zusammenfassung: volle Breite über der Taste „Mix anpassen“ (eigene Zeile, rechtsbündig, ≥ 44 px), höchstens
 * zwei Zeilen, Umbruch nur an den Trennpunkten und kein sichtbares „·“ am Zeilenanfang oder -ende.
 */
async function assertMixSum(p, label) {
  const g = await p.evaluate(() => {
    const t = document.querySelector('.mix-sum-t');
    const tr = t.getBoundingClientRect();
    const card = document.querySelector('.mix-card').getBoundingClientRect();
    const btn = document.querySelector('.mix-adjust').getBoundingClientRect();
    const lh = parseFloat(getComputedStyle(t).lineHeight);
    // sichtbare Punkte und Angaben je Zeile (Zeile = gerundete Oberkante)
    const lines = new Map();
    const add = (el, kind) => {
      for (const r of el.getClientRects()) {
        if (r.right <= tr.left + 0.5) continue; // links weggeschnitten
        const k = Math.round(r.top);
        if (!lines.has(k)) lines.set(k, []);
        lines.get(k).push({ kind, left: r.left, right: r.right });
      }
    };
    for (const ms of t.querySelectorAll('.ms')) {
      const dot = ms.querySelector('.ms-dot');
      if (dot) add(dot, 'dot');
      const range = document.createRange();
      range.setStart(dot ?? ms, dot ? 0 : 0);
      if (dot) range.setStartAfter(dot);
      range.setEnd(ms, ms.childNodes.length);
      for (const r of range.getClientRects()) {
        if (!r.width) continue;
        const k = Math.round(r.top);
        if (!lines.has(k)) lines.set(k, []);
        lines.get(k).push({ kind: 'text', left: r.left, right: r.right });
      }
    }
    const rows = [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, items]) => items.sort((a, b) => a.left - b.left).map((x) => x.kind));
    return { rows, lines: Math.round(tr.height / lh), sumW: tr.width, cardW: card.width, btn: { top: btn.top, h: btn.height, w: btn.width, right: btn.right }, sumBottom: tr.bottom, cardRight: card.right };
  });
  assert.ok(g.lines <= 2, `${label}: ${g.lines} Zeilen`);
  assert.ok(g.sumW >= g.cardW - 48, `${label}: volle Breite (${Math.round(g.sumW)} von ${Math.round(g.cardW)})`);
  for (const row of g.rows) {
    assert.notEqual(row[0], 'dot', `${label}: Punkt am Zeilenanfang ${JSON.stringify(g.rows)}`);
    assert.notEqual(row.at(-1), 'dot', `${label}: Punkt am Zeilenende ${JSON.stringify(g.rows)}`);
  }
  assert.ok(g.btn.top >= g.sumBottom - 0.5, `${label}: „Mix anpassen“ in eigener Zeile darunter`);
  assert.ok(g.btn.h >= 44 && g.btn.w >= 44, `${label}: Trefferfläche ${g.btn.w}×${g.btn.h}`);
  assert.ok(g.cardRight - g.btn.right < 40, `${label}: rechtsbündig`);
}

test('Mix-Zusammenfassung: volle Breite, höchstens zwei Zeilen, kein hängender Punkt (390, 360, 320)', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben', 'Cleo', 'Dave'], errors);
  t.after(closeAll([tv, ...phones]));
  const [anna] = phones;
  const shots = process.env.FIX_SHOTS;
  for (const [w, hgt] of [[390, 780], [360, 640], [320, 568]]) {
    await anna.setViewportSize({ width: w, height: hgt });
    await anna.waitForTimeout(300);
    if (w !== 320) await assertStartPaths(anna, `${w}×${hgt}`, { vote: true });
    await assertMixSum(anna, `${w}×${hgt}`);
    assert.deepEqual(await overflowing(anna), []);
    if (shots) {
      await anna.locator('.mix-card').scrollIntoViewIfNeeded();
      await anna.waitForTimeout(300);
      fs.mkdirSync(shots, { recursive: true });
      await anna.screenshot({ path: path.join(shots, `mix-sum-${w}x${hgt}.png`) });
      await anna.locator('.lobby-phone').evaluate((e) => { e.scrollTop = 0; });
    }
  }
  // auch mit „Harmlos · kurze Spiele“
  await mixOptions(anna);
  await anna.click('.mix-card .seg[aria-label="Ton"] button:text-is("Harmlos")');
  await anna.click('.mix-card .seg[aria-label="Länge"] button:text-is("Kurz")');
  await anna.click('.mix-adjust');
  await assertMixSum(anna, '320 Harmlos/kurz');
  assert.deepEqual(errors, []);
});

test('Startweg bleibt: nach einem Einzelspiel wieder Einzelspiel (ohne Vorauswahl), auch nach Neuladen; erster Besuch Mix', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben'], errors);
  t.after(closeAll([tv, ...phones]));
  const [anna] = phones;
  assert.equal(await anna.getAttribute('#mode-mix', 'aria-pressed'), 'true', 'erster Besuch: Mix');
  await singleGames(anna);
  await anna.locator('.catalog .game-card', { hasText: 'Schätzeisen' }).locator('.head').click();
  await anna.waitForFunction(() => document.querySelector('#party-start').textContent === 'Schätzeisen starten');
  await anna.click('#party-start');
  await tv.waitForFunction(() => window.__arena.game === 'estimate');
  await skipRules(anna);
  await leaderMenu(anna, 'Spiel beenden');
  await anna.click('.modal-buttons >> text=Beenden');
  await anna.waitForSelector('#mode-single');
  await tv.waitForFunction(() => window.__arena.mode === 'lobby');
  await anna.waitForTimeout(300);
  assert.equal(await anna.getAttribute('#mode-single', 'aria-pressed'), 'true', 'nach dem Spiel weiter Einzelspiel');
  assert.equal(await anna.locator('.catalog .game-card.open').count(), 0, 'keine Karte vorausgewählt');
  assert.equal(await anna.innerText('#party-start'), 'Erst ein Spiel antippen');
  assert.equal(await anna.locator('#party-start').isDisabled(), true, 'nichts startet versehentlich');
  if (process.env.FIX_SHOTS) await anna.screenshot({ path: path.join(process.env.FIX_SHOTS, 'startweg-nach-spiel-390x780.png') });
  await anna.reload();
  await anna.waitForSelector('#mode-single');
  await anna.waitForTimeout(300);
  assert.equal(await anna.getAttribute('#mode-single', 'aria-pressed'), 'true', 'nach Neuladen weiter Einzelspiel');
  assert.equal(await anna.innerText('#party-start'), 'Erst ein Spiel antippen');
  // zurück zum Mix: bleibt ebenso
  await anna.click('#mode-mix');
  await anna.reload();
  await anna.waitForSelector('#mode-mix');
  await anna.waitForTimeout(300);
  assert.equal(await anna.getAttribute('#mode-mix', 'aria-pressed'), 'true', 'Mix gemerkt');
  assert.equal(await anna.innerText('#party-start'), '5 Spiele starten');
  assert.deepEqual(errors, []);
});

test('Nach einem Einzelspiel: „Siegerehrung jetzt zeigen“ in beiden Startwegen ohne Umschalten da und wirksam', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben'], errors);
  t.after(closeAll([tv, ...phones]));
  const [anna] = phones;
  assert.equal(await anna.locator('.fin-now').count(), 0, 'ohne Abendpunkte keine Siegerehrung');
  await singleGames(anna);
  await anna.locator('.catalog .game-card', { hasText: 'Schätzeisen' }).locator('.head').click();
  await anna.click('#party-start');
  await skipRules(anna);
  await tv.waitForFunction(() => window.__arena.game === 'estimate');
  await tv.evaluate(() => window.__arena.finishGame());
  await ceremonyDone(tv);
  await anna.click('#next');
  await tv.waitForFunction(() => window.__arena.mode === 'lobby');
  await anna.waitForSelector('#mode-single[aria-pressed="true"]');
  const fin = anna.locator('.fin-now');
  /** Knopf sichtbar (darf unter der Auswahl liegen), nicht an die Mix-Karte gebunden, Tippfläche ≥ 44 px. */
  const finOk = async (label) => {
    await fin.waitFor({ timeout: 5000 });
    assert.equal(await anna.locator('.mix-card .fin-now').count(), 0, `${label}: nicht in der Mix-Karte`);
    await fin.scrollIntoViewIfNeeded();
    const b = await fin.boundingBox();
    assert.ok(b && b.height >= 44 && b.width >= 44, `${label}: Siegerehrung ${b?.width}×${b?.height}`);
    await anna.locator('.lobby-phone').evaluate((e) => { e.scrollTop = 0; });
  };
  await finOk('Einzelspiel 390×780');
  await assertStartPaths(anna, '390×780 Einzelspiel mit Siegerehrung');
  await anna.click('#mode-mix');
  await finOk('Mix 390×780');
  await assertStartPaths(anna, '390×780 Mix mit Siegerehrung');
  await anna.setViewportSize({ width: 360, height: 640 });
  await anna.waitForTimeout(300);
  await assertStartPaths(anna, '360×640 Mix mit Siegerehrung');
  await finOk('Mix 360×640');
  await anna.click('#mode-single');
  await assertStartPaths(anna, '360×640 Einzelspiel mit Siegerehrung');
  await finOk('Einzelspiel 360×640');
  // wirkt auch im Startweg Einzelspiel
  await fin.click();
  await tv.waitForFunction(() => window.__arena.mode === 'finale');
  assert.deepEqual(errors, []);
});

test('Auswahl übersteht Lobby-Updates: neue Gäste, Aussetzen, Spielerzahl – Einzelspiel offen bzw. Mix angepasst', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben'], errors);
  const pages = [tv, ...phones];
  t.after(closeAll(pages));
  const [anna, ben] = phones;
  // Mix mit offenen Optionen und 7 Spielen
  await anna.click('.mix-count button:text-is("7")');
  await mixOptions(anna);
  const cleo = await openPhone(browser, server.base, 'Cleo', errors);
  pages.push(cleo);
  await anna.waitForSelector('.lobby-card:has-text("Dabei · 3 von 4")');
  assert.equal(await anna.getAttribute('.mix-adjust', 'aria-expanded'), 'true', 'Optionen bleiben offen');
  assert.equal(await anna.innerText('#party-start'), '7 Spiele starten');
  // Einzelspiel ohne Auswahl bleibt Einzelspiel
  await singleGames(anna);
  const dave = await openPhone(browser, server.base, 'Dave', errors);
  pages.push(dave);
  await anna.waitForSelector('.lobby-card:has-text("Dabei · 4 von 4")');
  assert.equal(await anna.getAttribute('#mode-single', 'aria-pressed'), 'true');
  assert.equal(await anna.innerText('#party-start'), 'Erst ein Spiel antippen');
  // mit Auswahl: „Wer von uns“ (ab 3) offen, dann setzt Dave und Cleo aus → Karte bleibt offen, Taste nennt den Grund
  await anna.locator('.catalog .game-card', { hasText: 'Wer von uns' }).locator('.head').click();
  await anna.waitForFunction(() => /^Wer von uns.* starten$/.test(document.querySelector('#party-start').textContent));
  for (const p of [dave, cleo]) {
    await p.click('#self-btn');
    await p.click('.sheet >> text=Ich setze aus');
    await p.waitForSelector('.away-page');
  }
  await anna.waitForSelector('.lobby-card:has-text("Dabei · 2 von 4")');
  assert.equal(await anna.getAttribute('#mode-single', 'aria-pressed'), 'true');
  assert.equal(await anna.locator('.catalog .game-card.open', { hasText: 'Wer von uns' }).count(), 1, 'Karte bleibt offen');
  assert.match(await anna.innerText('#party-start'), /^Wer von uns.*: ab 3 Spielern$/);
  await dave.click('#back');
  await anna.waitForFunction(() => /^Wer von uns.* starten$/.test(document.querySelector('#party-start').textContent));
  // Wechsel zurück zum Mix schließt die Vorschau am TV
  await anna.click('#mode-mix');
  await tv.waitForSelector('.gp.chosen', { state: 'detached' });
  assert.equal(await anna.innerText('#party-start'), '7 Spiele starten');
  await ben.waitForSelector('.wait-card:not(.picking)');
  assert.deepEqual(errors, []);
});

test('Gast: kleine Karte „Anna wählt das Spiel“ mit Vorschau, Aussetzen und Andenken darunter, kein Startknopf', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben', 'Cleo', 'Dave'], errors);
  t.after(closeAll([tv, ...phones]));
  const [anna, ben] = phones;
  await ben.waitForSelector('.wait-card');
  assert.equal(await ben.innerText('.wait-card .wl-who'), 'Anna wählt das Spiel');
  assert.equal(await ben.locator('#party-start, #mode-mix, #vote-start, .lobby-page .foot').count(), 0, 'kein Startknopf, keine Startwege');
  const card = await ben.locator('.wait-card').boundingBox();
  assert.ok(card.height <= 110, `kleine Karte: ${card.height} px`);
  assert.equal(await ben.locator('.wait-card .face').count(), 1, 'Gesicht der Leitung statt eigenem Großporträt');
  // darunter: Avatar, Aussetzen, Begriffe, Leitung übernehmen – alles ohne Scrollen
  for (const sel of ['.avatar-nudge, .av-btn', '.sitout-btn', '.words-btn']) assert.equal(await inView(ben, sel), '', sel);
  assert.deepEqual(await overflowing(ben), []);
  await snap(ben, 'lobby-start-4-guest-390');
  // Vorschau: Anna öffnet Minigolf
  await singleGames(anna);
  await anna.locator('.catalog .game-card', { hasText: 'Minigolf' }).locator('.head').click();
  await ben.waitForSelector('.wait-card.picking h2:text-is("Minigolf")');
  assert.equal(await inView(ben, '.wait-card .wait-pick'), '');
  await snap(ben, 'lobby-start-4-guest-preview-390');
  // „Ich setze aus“ direkt in der Lobby
  await ben.click('.sitout-btn');
  await ben.waitForSelector('.away-page');
  await tv.waitForSelector('.slot.sitout');
  assert.deepEqual(errors, []);
});

test('Leitungswechsel: Startknopf und Karte wechseln gleichzeitig – kein Gast sieht je den alten Startknopf', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben', 'Cleo'], errors);
  t.after(closeAll([tv, ...phones]));
  const [anna, ben, cleo] = phones;
  // Wächter auf jedem Handy: nach jeder DOM-Änderung und in jedem Frame darf es Startknopf und Gastkarte nie gleichzeitig
  // geben, und einen Startknopf nur mit Leitungsstern in der Kopfzeile
  const watch = (p) => p.evaluate(() => {
    window.__bad = [];
    const check = () => {
      const start = document.querySelector('#party-start');
      const guest = document.querySelector('.wait-card');
      const star = document.querySelector('#me .lead-star');
      if (start && guest) window.__bad.push('Startknopf neben Gastkarte');
      if (start && !star) window.__bad.push('Startknopf ohne Leitung');
    };
    new MutationObserver(check).observe(document.body, { childList: true, subtree: true });
    const frame = () => { check(); requestAnimationFrame(frame); };
    frame();
  });
  for (const p of phones) await watch(p);
  await singleGames(anna);
  await anna.locator('.catalog .game-card', { hasText: 'Schätzeisen' }).locator('.head').click();
  await ben.waitForSelector('.wait-card.picking');
  await handOver(anna, 'Ben');
  await anna.waitForSelector('.wait-card');
  await ben.waitForSelector('#party-start');
  assert.equal(await anna.innerText('.wait-card .wl-who'), 'Ben wählt das Spiel');
  assert.equal(await cleo.innerText('.wait-card .wl-who'), 'Ben wählt das Spiel');
  // Ben übernimmt Annas Vorschau: Einzelspiel mit Schätzeisen
  assert.equal(await ben.getAttribute('#mode-single', 'aria-pressed'), 'true');
  assert.equal(await ben.innerText('#party-start'), 'Schätzeisen starten');
  await handOver(ben, 'Cleo');
  await cleo.waitForSelector('#party-start');
  await ben.waitForSelector('.wait-card');
  await anna.waitForTimeout(300);
  for (const p of phones) assert.deepEqual(await p.evaluate(() => [...new Set(window.__bad)]), [], 'kein alter Startknopf');
  assert.deepEqual(errors, []);
});

test('Lange Namen (vier 12-stellige): zweispaltige Besetzung, Startwege und Haupttaste ohne Scrollen, nichts läuft über', async (t) => {
  const errors = [];
  const names = ['Maximilianus', 'Josefine-Ann', 'Kunigundeeee', 'Bartholomäus'];
  const { tv, phones } = await room(names, errors);
  t.after(closeAll([tv, ...phones]));
  const [lead, guest] = phones;
  assert.equal(await lead.locator('.players.roomy').count(), 1);
  await assertStartPaths(lead, 'lange Namen 390×780');
  assert.deepEqual(await overflowing(lead), []);
  await snap(lead, 'lobby-start-5-long-names-390');
  assert.equal(await guest.innerText('.wait-card .wl-who'), 'Maximilianus wählt das Spiel');
  assert.deepEqual(await overflowing(guest), []);
  await lead.setViewportSize({ width: 360, height: 640 });
  await lead.waitForTimeout(300);
  await assertStartPaths(lead, 'lange Namen 360×640', { vote: false });
  assert.equal(await inView(lead, '#party-start'), '');
  assert.deepEqual(errors, []);
});

test('320 × 568 (Stresstest): Startwege erreichbar, Haupttaste im Bild, keine Überlappung von Tippflächen', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben', 'Cleo', 'Dave'], errors);
  t.after(closeAll([tv, ...phones]));
  const [anna] = phones;
  await anna.setViewportSize({ width: 320, height: 568 });
  await anna.waitForTimeout(400);
  assert.equal(await inView(anna, '#party-start'), '');
  assert.equal(await inView(anna, '#mode-mix'), '');
  assert.equal(await inView(anna, '#mode-single'), '');
  assert.ok(await anna.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'kein seitliches Scrollen');
  assert.deepEqual(await overflowing(anna), []);
  const overlaps = await anna.evaluate(() => {
    const els = [...document.querySelectorAll('#view button, #reactbar button')].filter((b) => b.offsetParent && !b.closest('.mix-more'));
    const vis = (b) => {
      const r = b.getBoundingClientRect();
      const sc = b.closest('.scroll')?.getBoundingClientRect();
      return sc ? { ...r.toJSON(), top: Math.max(r.top, sc.top), bottom: Math.min(r.bottom, sc.bottom) } : r.toJSON();
    };
    const out = [];
    for (let i = 0; i < els.length; i++) {
      for (let j = i + 1; j < els.length; j++) {
        if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
        const a = vis(els[i]);
        const b = vis(els[j]);
        if (a.bottom <= a.top || b.bottom <= b.top) continue; // weggescrollt
        // 4 px: .scroll ragt mit margin -4px (Platz für Schatten) unter das Zettelchen „Weiter unten“ – dort ist nur Rand
        if (a.left < b.right - 4 && b.left < a.right - 4 && a.top < b.bottom - 4 && b.top < a.bottom - 4) out.push(`${els[i].id || els[i].className} × ${els[j].id || els[j].className} ${JSON.stringify([a.top, a.bottom, b.top, b.bottom].map(Math.round))}`);
      }
    }
    return out;
  });
  assert.deepEqual(overlaps, []);
  await snap(anna, 'lobby-start-6-mix-320');
  await anna.click('#mode-single');
  await anna.locator('.catalog .game-card', { hasText: 'Schätzeisen' }).locator('.head').click();
  await anna.waitForFunction(() => document.querySelector('#party-start').textContent === 'Schätzeisen starten');
  assert.equal(await inView(anna, '#party-start'), '');
  assert.deepEqual(errors, []);
});

// ---- Nachgebauter TV: Zustände, die ein echter TV kaum gezielt herstellt -------------------------------------------
const ME = { name: 'Anna', color: '#ff5f6d', leader: true, hasAvatar: true };
const CTL = { muted: false, paused: false, canSkip: false, others: [] };
const GAMES = [
  { id: 'estimate', title: 'Schätzeisen', blurb: 'Zahlen schätzen.', options: [], minPlayers: 1, maxPlayers: 4, kind: 'quiz', playable: true, reason: '' },
  { id: 'whowould', title: 'Wer von uns', blurb: 'Wer würde …?', options: [], minPlayers: 3, maxPlayers: 4, kind: 'party', playable: false, reason: 'ab 3 Spielern' },
];
const LOBBY = {
  view: 'lobby', pages: 0, page: null, fame: false, display: {}, seasonMode: 'auto', audio: {}, selection: null,
  leaderName: 'Anna', leaderId: 's1', myId: 's1',
  players: [{ id: 's1', name: 'Anna', color: '#ff5f6d', connected: true }, { id: 's2', name: 'Ben', color: '#4ad', connected: true }],
  games: GAMES, mix: GAMES.map((g) => ({ id: g.id, label: g.title, title: g.title, on: true, fits: g.playable })),
  hasPoints: false, wifiSsid: '', myWords: [], customCount: 0, total: 0, keepsakes: null,
};

async function fakeTv(port) {
  const ws = new WebSocket(`ws://localhost:${port}/ws?role=host`);
  const tv = { ws, device: null, inbox: [] };
  tv.send = (data) => ws.send(JSON.stringify({ to: tv.device, data }));
  tv.view = (data) => tv.send({ type: 'view', me: ME, ctl: CTL, paused: null, react: true, ...data });
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.type === 'open') tv.device = m.id;
    if (m.type !== 'msg') return;
    if (m.data.type === 'hb') return ws.send(JSON.stringify({ to: m.from, data: { type: 'hb' } }));
    tv.inbox.push(m.data);
  });
  await new Promise((r) => ws.on('open', r));
  return tv;
}

test('Nachgebauter TV: „Gruppe abstimmen lassen“ nur bei Verfügbarkeit; Leitung weg ohne neue Lobby → Startknopf sofort weg', async (t) => {
  const errors = [];
  const srv = await startDevServer({ port: 0 }); // eigener Server: nur der nachgebaute TV ist Gastgeber
  const tv = await fakeTv(srv.port);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  watchErrors(p, 'phone', errors);
  t.after(async () => { await ctx.close(); tv.ws.close(); await srv.close(); });
  await p.goto(`http://localhost:${srv.port}/?debug=1`);
  await p.waitForFunction(() => window.__phone);
  await new Promise((r) => setTimeout(r, 300));
  tv.view({ ...LOBBY, canVote: false });
  await p.waitForSelector('#mode-mix');
  assert.equal(await p.locator('#vote-start').count(), 0, 'nicht verfügbar → keine Zeile');
  await p.click('#mode-single');
  tv.view({ ...LOBBY, canVote: true });
  await p.waitForSelector('.lobby-pick #vote-start');
  assert.equal(await p.getAttribute('#mode-single', 'aria-pressed'), 'true', 'Weg bleibt beim Update');
  assert.equal(await p.innerText('#vote-start .lr-t b'), 'Gruppe abstimmen lassen');
  // die Zeile steht direkt unter den Startwegen
  const [tiles, vote] = [await p.locator('.mode-tiles').boundingBox(), await p.locator('#vote-start').boundingBox()];
  assert.ok(vote.y >= tiles.y + tiles.height && vote.y - (tiles.y + tiles.height) <= 16, 'direkt darunter');
  await snap(p, 'lobby-start-7-vote-row');
  await p.click('#vote-start');
  await p.waitForFunction(() => document.querySelector('#vote-start').disabled);
  const sent = tv.inbox.find((m) => m.type === 'vote');
  assert.equal(sent?.action, 'start', 'dieselbe Wahl wie bisher');
  // Leitung geht per Nachricht ohne Lobby-Ansicht (z. B. Ereignis): Startknopf sofort weg, Karte nennt niemand Falschen
  tv.send({ type: 'event', event: 'toast', text: 'Ben leitet jetzt', me: { ...ME, leader: false }, ctl: null });
  await p.waitForSelector('.wait-card');
  assert.equal(await p.locator('#party-start').count(), 0);
  assert.equal(await p.innerText('.wait-card .wl-who'), 'Die Spielleitung wählt das Spiel');
  tv.view({ ...LOBBY, me: { ...ME, leader: false }, ctl: null, leaderId: 's2', leaderName: 'Ben' });
  await p.waitForFunction(() => document.querySelector('.wait-card .wl-who')?.textContent === 'Ben wählt das Spiel', null, { timeout: 5000 }).catch(async (e) => {
    throw new Error(`${e.message} – steht da: ${await p.evaluate(() => document.querySelector('#view').innerText.slice(0, 300))}`);
  });
  assert.deepEqual(errors, []);
});
