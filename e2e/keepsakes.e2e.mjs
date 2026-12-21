// Andenken: ein Bild (Malen & Raten) und ein Spruch (Bleigießen) entstehen im Spiel; ein Gast und ein aussetzender
// Platz holen sie aufs Handy (Bild nacheinander als JPEG, Download-Rückfall ohne navigator.share, Text kopieren);
// die TV-Galerie zeigt die Sprüche als eigene Seite; „Abendwertung zurücksetzen“ leert alles. Verlorene Bild-Anfragen
// werden nach dem Zeitlimit bzw. nach Rückkehr in den Vordergrund neu gestellt.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame, leaderMenu, openSettings, joinAs } from './harness.mjs';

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

/** Strich über normierte Punkte auf der Handy-Zeichenfläche. */
async function stroke(p, pts) {
  const c = await p.locator('.board canvas').boundingBox();
  const at = ([x, y]) => [c.x + x * c.width, c.y + y * c.height];
  await p.mouse.move(...at(pts[0]));
  await p.mouse.down();
  for (const q of pts.slice(1)) await p.mouse.move(...at(q), { steps: 4 });
  await p.mouse.up();
}
const circle = (cx, cy, r, n = 24) => Array.from({ length: n + 1 }, (_, i) => [cx + Math.cos((i / n) * 2 * Math.PI) * r, cy + Math.sin((i / n) * 2 * Math.PI) * r]);

async function endGame(leader) {
  await leaderMenu(leader, 'Spiel beenden');
  await leader.click('.modal-buttons >> text=Beenden');
}

test('Andenken: Bild und Spruch des Abends aufs Handy holen – auch wer aussetzt; Zurücksetzen leert sie', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  // Cleo: Handy wie im Heimnetz über http:// – ohne Web Share und ohne Clipboard-API (Rückfälle müssen greifen)
  const cleoCtx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, acceptDownloads: true });
  await cleoCtx.addInitScript(() => {
    for (const k of ['share', 'canShare', 'clipboard']) {
      try { Object.defineProperty(Navigator.prototype, k, { get: () => undefined, configurable: true }); } catch { /* egal */ }
    }
  });
  const cleo = await cleoCtx.newPage();
  cleo.on('pageerror', (e) => errors.push(`Cleo: ${e.message}`));
  t.after(() => Promise.all([tv, anna, ben, cleo].map((p) => p.context().close().catch(() => {}))));
  await cleo.goto(`${server.base}/`);
  await joinAs(cleo, 'Cleo');
  await tv.waitForSelector('.slot.filled >> nth=2');

  // Noch nichts gesammelt: kein Einstieg „Andenken“
  await ben.waitForSelector('.lobby-phone .me-tools');
  assert.equal(await ben.locator('.ks-row').count(), 0, 'ohne Andenken kein Einstieg');

  // Cleo setzt aus – Anna und Ben spielen zu zweit
  await cleo.click('#self-btn');
  await cleo.click('.sheet >> text=Ich setze aus');
  await cleo.waitForSelector('.away-page');

  // 1) Malen & Raten: Anna malt, Ben errät → Bild in der Galerie
  await startGame(anna, 'Malen', ['1']);
  await anna.waitForSelector('.draw-opts .choice', { timeout: 15000 });
  await anna.locator('.draw-opts .choice').first().click();
  await anna.waitForSelector('.draw-pad .board canvas');
  const word = (await anna.locator('.draw-secret .w').textContent()).trim();
  await stroke(anna, circle(0.5, 0.5, 0.25));
  await stroke(anna, [[0.2, 0.8], [0.8, 0.2]]);
  await ben.waitForSelector('#g');
  await ben.fill('#g', word);
  await ben.click('#send');
  await tv.waitForSelector('.plate .word');
  await endGame(anna);
  await anna.waitForSelector('.lobby-phone');

  // 2) Bleigießen: beide deuten, stimmen ab → beste Deutung wird ein Spruch
  const texts = { anna: 'Ein Dackel auf Diät – weniger Chips im neuen Jahr', ben: 'Eine Gans mit Sonnenbrille – endlich Urlaub' };
  await startGame(anna, 'Bleigießen');
  for (const [p, text] of [[anna, texts.anna], [ben, texts.ben]]) {
    await p.waitForSelector('.blei-phone textarea', { timeout: 10000 });
    await p.fill('.blei-phone textarea', text);
    await p.click('.blei-phone #s');
  }
  // voller Text: ein kurzes Stichwort könnte auch in der Deutung des Orakels stecken
  await anna.click(`.kit-choice:has-text("${texts.ben}")`, { timeout: 10000 });
  await ben.click(`.kit-choice:has-text("${texts.anna}")`, { timeout: 10000 });
  await tv.waitForSelector('.blei-res.top', { timeout: 10000 });
  const best = await tv.locator('.blei-res.top .t').first().textContent();
  await endGame(anna);

  // Gast Ben in der Lobby: Einstieg mit Zählern, Bild kommt als JPEG, Unterschrift mit Begriff und Maler
  const row = ben.locator('.ks-row');
  await row.waitFor({ timeout: 10000 });
  const rowText = await row.textContent();
  assert.match(rowText, /Andenken/);
  assert.match(rowText, /1 Bild/);
  assert.match(rowText, /Spr(uch|üche)/);
  assert.match(rowText, /Nur für diesen Abend – Lieblingsstücke jetzt sichern/, 'Frist einmal erklärt');
  await row.scrollIntoViewIfNeeded();
  await shot(ben, 'keepsakes-phone-lobby-entry');
  await row.click();
  await ben.waitForSelector('.ks-sheet .ks-pic img', { timeout: 10000 });
  const src = await ben.locator('.ks-pic img').getAttribute('src');
  assert.ok(src.startsWith('data:image/jpeg;base64,'), src.slice(0, 40));
  assert.ok(src.length > 2000 && src.length < 400_000, `Bildgröße ${src.length}`);
  const caption = await ben.locator('.ks-pic figcaption').textContent();
  assert.ok(caption.includes(word) && caption.includes('Anna'), caption);
  // ganze Zeichnung in der Kachel (nicht beschnitten), Platzhalter im Endformat
  const fit = await ben.evaluate(() => { const i = document.querySelector('.ks-pic img'); const b = i.parentElement.getBoundingClientRect(); return { fit: getComputedStyle(i).objectFit, w: b.width, h: b.height }; });
  assert.equal(fit.fit, 'contain');
  await ben.waitForTimeout(300);
  await shot(ben, 'keepsakes-phone-pics');
  // Detail: großes Bild, eine Hauptaktion (Teilen bzw. Bild sichern), „Zurück“ bringt den Fokus zur Kachel
  await ben.click('.ks-pic .ks-open');
  await ben.waitForSelector('.ks-detail .ks-dimg img');
  assert.equal(await ben.locator('.ks-detail .ks-save[download], .ks-detail .ks-share').count(), 1, 'Speichern/Teilen im Detail');
  assert.equal(await ben.evaluate(() => document.activeElement?.classList.contains('ks-detail-close')), true, 'Fokus auf „Zurück“');
  await shot(ben, 'keepsakes-phone-pic-detail');
  await ben.click('.ks-detail-close');
  assert.equal(await ben.locator('.ks-detail').count(), 0);
  assert.equal(await ben.evaluate(() => document.activeElement?.classList.contains('ks-open')), true, 'Fokus zurück auf der Kachel');
  await ben.click('.ks-tabs [data-tab="quotes"]');
  await ben.waitForSelector('.ks-quote');
  const quotes = await ben.locator('.ks-quote').allTextContents();
  assert.ok(quotes.some((q) => q.includes(best.trim()) && q.includes('Figur')), `${JSON.stringify(best)} / ${quotes.join(' | ')}`);
  // Gleichstand (je eine Stimme): beide Deutungen sind „beste Deutung“ – beide werden Sprüche, das Orakel nie
  assert.equal(quotes.length, 2, quotes.join(' | '));
  assert.ok(quotes.some((q) => q.includes(texts.anna) && q.includes('Anna')) && quotes.some((q) => q.includes(texts.ben) && q.includes('Ben')), quotes.join(' | '));
  await shot(ben, 'keepsakes-phone-quotes');
  await ben.click('.ks-close');
  assert.equal(await ben.locator('.ks-sheet').count(), 0);

  // Cleo setzt noch aus: Einstieg auf der Aussetz-Karte, Download-Link als Rückfall ohne navigator.share
  const cleoRow = cleo.locator('.away-page .ks-row');
  await cleoRow.waitFor({ timeout: 10000 });
  await shot(cleo, 'keepsakes-phone-away-entry');
  await cleoRow.click();
  await cleo.locator('.ks-pic .ks-open').click({ timeout: 10000 });
  const save = cleo.locator('.ks-detail a.ks-save[download]');
  await save.waitFor({ timeout: 10000 });
  assert.match(await save.textContent(), /Bild sichern/);
  assert.match(await save.getAttribute('href'), /^data:image\/jpeg;base64,/);
  const [download] = await Promise.all([cleo.waitForEvent('download'), save.click()]);
  assert.match(download.suggestedFilename(), /^andenken-.*\.jpg$/);
  await cleo.keyboard.press('Escape'); // Escape schließt nur das Detail, nicht das Blatt
  await cleo.waitForSelector('.ks-detail', { state: 'detached' });
  assert.equal(await cleo.locator('.ks-sheet').count(), 1);
  // Sprüche: Kopieren ohne Clipboard-API (execCommand oder markiertes Textfeld)
  await cleo.click('.ks-tabs [data-tab="quotes"]');
  const copy = cleo.locator('.ks-quote .ks-copy').first();
  assert.match(await copy.textContent(), /Text kopieren/);
  await copy.click();
  await cleo.waitForFunction(() => document.querySelector('.ks-quote .ks-done, .ks-quote .ks-manual textarea'));
  const manual = await cleo.locator('.ks-manual textarea').count();
  if (manual) assert.ok((await cleo.locator('.ks-manual textarea').inputValue()).includes('Bleigießen'));
  await cleo.click('.ks-all');
  await cleo.waitForFunction(() => document.querySelector('.ks-all.ks-done') || document.querySelectorAll('.ks-manual').length > 1);
  await shot(cleo, 'keepsakes-phone-away-quotes');
  await cleo.click('.ks-close');

  // TV-Galerie: Bilder, dann die Sprüche als eigene Seite (Spielleitung blättert)
  await anna.click('.lead-tools button:has-text("Galerie des Abends")');
  await tv.waitForSelector('.exhibition.ex-pics figure img');
  await tv.setViewportSize({ width: 1280, height: 720 });
  await tv.waitForTimeout(300);
  await shot(tv, 'keepsakes-tv-pics');
  await anna.click('.lead-tools button[aria-label="Nächste Seite"]');
  await tv.waitForSelector('.exhibition.ex-quotes .ex-quote');
  const tvQuote = await tv.locator('.ex-quote').first().textContent();
  assert.ok(tvQuote.includes(best.trim()), tvQuote);
  assert.match(await tv.locator('.exhibition h1').textContent(), /Sprüche des Abends\s*2 \/ 2/);
  await tv.waitForTimeout(300);
  await shot(tv, 'keepsakes-tv-quotes');
  await tv.setViewportSize({ width: 1920, height: 1080 });
  await anna.click('.lead-tools button:has-text("Galerie schließen")');

  // „Abendwertung zurücksetzen“ leert Bilder und Sprüche – der Einstieg verschwindet
  const sheet = await openSettings(anna);
  assert.match(await sheet.locator('[data-a="reset"]').textContent(), /Bilder und Sprüche/);
  await sheet.locator('[data-a="reset"]').click();
  await anna.click('.modal-buttons >> text=Zurücksetzen');
  await ben.waitForFunction(() => !document.querySelector('.ks-row'), null, { timeout: 10000 });
  assert.equal(await cleo.locator('.ks-row').count(), 0);
  assert.equal(await tv.evaluate(() => localStorage.getItem('silvester-arena.keepsakes')), null, 'Sprüche auch aus dem Speicher weg');
  assert.deepEqual(errors, []);
});

test('Andenken: Sprüche überstehen ein Neuladen des Fernsehers (Bilder nicht)', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const dora = await openPhone(browser, server.base, 'Dora', errors);
  t.after(() => Promise.all([tv, dora].map((p) => p.context().close().catch(() => {}))));
  await tv.waitForSelector('.slot.filled');
  await tv.evaluate(async () => {
    const k = await import('/tv/keepsakes.js');
    k.rememberQuotes([{ game: 'slk', text: 'Bananenbrot', by: 'Dora', cat: 'Ausrede fürs Fitnessstudio', letter: 'B', lols: 2 }]);
    const c = document.createElement('canvas');
    c.width = 200; c.height = 120;
    k.rememberDrawing(c, 'Schneemann', 'Dora');
  });
  await tv.reload();
  await dora.waitForSelector('.ks-row', { timeout: 15000 });
  assert.match(await dora.locator('.ks-row').textContent(), /1 Spruch/);
  assert.doesNotMatch(await dora.locator('.ks-row').textContent(), /Bild/);
  await dora.click('.ks-row');
  await dora.waitForSelector('.ks-quote');
  assert.match(await dora.locator('.ks-quote').textContent(), /Bananenbrot.*Dora.*Ausrede fürs Fitnessstudio \(B\) · 2 Lacher/s);
  assert.deepEqual(errors, []);
});

test('Andenken: verlorene Bild-Anfragen hängen nicht – Zeitlimit mit neuem Versuch, nach Rückkehr sofort', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  // Eva: Handy, das Bild-Anfragen „verliert“ (Socket gewechselt, Puffer voll) – window.__dropPics zählt, wie viele
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => {
    window.__dropPics = 0;
    window.__picAsks = 0;
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      if (typeof data === 'string' && data.includes('"keepsakePic"')) {
        window.__picAsks++;
        if (window.__dropPics > 0) { window.__dropPics--; return undefined; }
      }
      return send.call(this, data);
    };
  });
  const eva = await ctx.newPage();
  eva.on('pageerror', (e) => errors.push(`Eva: ${e.message}`));
  t.after(() => Promise.all([tv, eva].map((p) => p.context().close().catch(() => {}))));
  await eva.goto(`${server.base}/`);
  await joinAs(eva, 'Eva');
  await tv.waitForSelector('.slot.filled');
  await tv.evaluate(async () => {
    const k = await import('/tv/keepsakes.js');
    for (const w of ['Schneemann', 'Rakete', 'Sektglas']) {
      const c = document.createElement('canvas');
      c.width = 200; c.height = 120;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 200, 120);
      g.fillStyle = '#c33'; g.fillRect(40, 30, 120, 60);
      k.rememberDrawing(c, w, 'Eva');
    }
  });
  await eva.reload(); // neue Lobby-Ansicht mit den Zählern
  await eva.waitForSelector('.ks-row', { timeout: 15000 });
  assert.match(await eva.locator('.ks-row').textContent(), /3 Bilder/);

  // 1) Die ersten beiden Anfragen gehen verloren: nach dem Zeitlimit fragt das Handy neu, alle drei Bilder kommen
  await eva.evaluate(() => { window.__dropPics = 2; });
  const t0 = Date.now();
  await eva.click('.ks-row');
  await eva.waitForSelector('.ks-pic >> nth=2');
  await eva.waitForTimeout(1500);
  assert.equal(await eva.locator('.ks-pic img').count(), 0, 'beide Plätze belegt von verlorenen Anfragen');
  await eva.waitForFunction(() => document.querySelectorAll('.ks-pic img').length === 3, null, { timeout: 15000 });
  assert.ok(Date.now() - t0 >= 5000, 'erst nach dem Zeitlimit');
  assert.equal(await eva.evaluate(() => window.__picAsks), 5, 'zwei verlorene + drei erfolgreiche Anfragen');
  // Detail über der Liste: Die Liste behält ihre Scrollposition, „Zurück“ landet wieder an derselben Stelle
  await eva.setViewportSize({ width: 320, height: 568 }); // Stresstest-Größe: drei Bilder brauchen hier Scrollen
  const before = await eva.evaluate(() => { const b = document.querySelector('.ks-body'); b.scrollTop = b.scrollHeight; return b.scrollTop; });
  assert.ok(before > 0, 'Liste lässt sich scrollen');
  await eva.locator('.ks-pic .ks-open').nth(2).click();
  await eva.waitForSelector('.ks-detail .ks-dimg img');
  assert.equal(await eva.evaluate(() => document.querySelector('.ks-body').inert), true, 'Liste unter dem Detail nicht bedienbar');
  await eva.click('.ks-detail-close');
  assert.equal(await eva.evaluate(() => document.querySelector('.ks-body').scrollTop), before);
  await eva.setViewportSize({ width: 390, height: 780 });
  await eva.click('.ks-close');

  // 2) Neu geladen (leerer Zwischenspeicher), wieder gehen Anfragen verloren – Rückkehr in den Vordergrund holt sie sofort
  await eva.reload();
  await eva.waitForSelector('.ks-row', { timeout: 15000 });
  await eva.evaluate(() => { window.__dropPics = 2; });
  await eva.click('.ks-row');
  await eva.waitForSelector('.ks-pic >> nth=2');
  await eva.waitForTimeout(500);
  assert.equal(await eva.locator('.ks-pic img').count(), 0);
  const t1 = Date.now();
  await eva.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await eva.waitForFunction(() => document.querySelectorAll('.ks-pic img').length === 3, null, { timeout: 5000 });
  assert.ok(Date.now() - t1 < 4000, 'ohne das Zeitlimit abzuwarten');
  assert.deepEqual(errors, []);
});

test('Andenken: mehrere Bilder kommen nicht an – „Erneut versuchen“ holt nur das angetippte Bild', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  // Fritz: Handy, dessen Anfragen für bestimmte Bilder nie ankommen (window.__dropIds) – window.__asks zählt je Bild
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => {
    window.__dropIds = [];
    window.__asks = {};
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      if (typeof data === 'string' && data.includes('"keepsakePic"')) {
        const { id } = JSON.parse(data);
        window.__asks[id] = (window.__asks[id] ?? 0) + 1;
        if (window.__dropIds.includes(id)) return undefined;
      }
      return send.call(this, data);
    };
  });
  const fritz = await ctx.newPage();
  fritz.on('pageerror', (e) => errors.push(`Fritz: ${e.message}`));
  t.after(() => Promise.all([tv, fritz].map((p) => p.context().close().catch(() => {}))));
  await fritz.goto(`${server.base}/`);
  await joinAs(fritz, 'Fritz');
  await tv.waitForSelector('.slot.filled');
  const ids = await tv.evaluate(async () => {
    const k = await import('/tv/keepsakes.js');
    for (const w of ['Schneemann', 'Rakete', 'Sektglas']) {
      const c = document.createElement('canvas');
      c.width = 200; c.height = 200;
      const g = c.getContext('2d');
      g.fillStyle = '#36c'; g.fillRect(40, 40, 120, 120);
      k.rememberDrawing(c, w, 'Fritz');
    }
    return k.book.pics.map((p) => p.id); // neueste zuerst, wie am Handy
  });
  const [a, b, c] = ids;
  await fritz.reload();
  await fritz.waitForSelector('.ks-row', { timeout: 15000 });
  await fritz.evaluate((drop) => { window.__dropIds = drop; }, [a, b]);
  await fritz.click('.ks-row');
  const fig = (id) => fritz.locator(`.ks-pic[data-id="${id}"]`);

  // Zwei Bilder bleiben nach drei Versuchen aus: Fehler steht nur an diesen beiden, das dritte kommt an
  await fig(a).locator('.ks-retry').waitFor({ timeout: 30000 });
  await fig(b).locator('.ks-retry').waitFor({ timeout: 5000 });
  await fig(c).locator('img').waitFor({ timeout: 5000 });
  assert.match(await fig(a).locator('.ks-img').innerText(), /Kam nicht an[\s\S]*Erneut versuchen/);
  assert.equal(await fritz.locator('.ks-retry').count(), 2);
  assert.deepEqual(await fritz.evaluate((x) => x.map((id) => window.__asks[id]), [a, b, c]), [3, 3, 1], 'je drei Versuche, das dritte Bild einmal');
  await shot(fritz, 'keepsakes-phone-two-failed');

  // Bild A geht wieder: nur A wird neu angefragt und erscheint; B bleibt beim Fehler, ohne neue Anfrage
  await fritz.evaluate((drop) => { window.__dropIds = drop; }, [b]);
  await fig(a).locator('.ks-retry').click();
  await fig(a).locator('img').waitFor({ timeout: 5000 });
  await fritz.waitForTimeout(500);
  assert.equal(await fig(b).locator('.ks-retry').count(), 1, 'B zeigt weiter „Erneut versuchen“');
  assert.deepEqual(await fritz.evaluate((x) => x.map((id) => window.__asks[id]), [a, b, c]), [4, 3, 1], 'nur A neu angefragt');

  // B noch einmal antippen (kommt wieder nicht an): nur B fragt neu, A und C bleiben stehen
  await fig(b).locator('.ks-retry').click();
  assert.match(await fig(b).locator('.ks-img').innerText(), /Bild kommt/);
  await fritz.waitForTimeout(300);
  assert.deepEqual(await fritz.evaluate((x) => x.map((id) => window.__asks[id]), [a, b, c]), [4, 4, 1], 'nur B neu angefragt');
  assert.equal(await fritz.locator('.ks-pic img').count(), 2, 'A und C bleiben sichtbar');
  assert.deepEqual(errors, []);
});
