// Hinweis „anderer Port“ am TV (die App musste von 8080 ausweichen, web/tv/backup.js): In jedem Lobby-Zustand und in
// beiden Saison-Modi liegt der Zettel ganz im Bild, schneidet keinen Text ab und verdeckt nichts von der Lobby;
// über Ruhmeshalle und Galerie liegt er nicht. Dazu: Die längste Adresse bricht nie mitten in einer Zahl um, der WLAN-Name
// nie mitten im Wort, und beide stehen ganz im QR-Zettel.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPhone, watchErrors, shot, openSettings, singleGames, ceremonyDone } from './harness.mjs';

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

/** Seiten am Testende schließen – auch nach einem Fehler. */
const closeAfter = (t, pages) => t.after(() => Promise.all(pages.map((p) => p.context().close().catch(() => {}))));

/** TV mit nachgebildeter App-Brücke (Sicherung läuft → „Euer Stand ist gesichert“). */
async function tvWithBridge(season, errors) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await ctx.addInitScript(() => {
    window.ArenaBackup = { text: '', load() { return this.text; }, save(json) { this.text = json; return true; } };
  });
  // längste denkbare Adresse im Heimnetz statt der Testadresse
  await ctx.route('**/api/info', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), phoneUrl: `http://${LONG_ADDR}/` } });
  });
  const tv = await ctx.newPage();
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/?debug=1&season=${season}`);
  await tv.addStyleTag({ content: '#debug, #perf-badge { display: none !important; }' });
  await tv.waitForSelector('.lobby');
  // ui-plan 2A: beim Ankommen steht die Adresse groß in der rechten Spalte, in der Auswahl auf dem Zettel
  await tv.waitForFunction((addr) => document.querySelector('.lobby')?.textContent.includes(addr), LONG_ADDR);
  return tv;
}

const LONG_ADDR = '192.168.178.123:29602';
const LONG_SSID = 'FritzBox 7590 Gäste Wohnzimmer 2'; // 32 Zeichen

/**
 * Adresse und WLAN-Name im QR-Zettel: ganz zu sehen, die Adresse bricht höchstens direkt vor dem Port-Doppelpunkt um
 * (nie mitten in einer Zahl), der WLAN-Name nur an Leerzeichen.
 */
function addrProblems(tv) {
  return tv.evaluate((addr) => {
    const out = [];
    const lineStarts = (el) => {
      const starts = [];
      let gi = 0;
      let top = null;
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        for (let i = 0; i < n.data.length; i++, gi++) {
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + 1);
          const rect = r.getClientRects()[0];
          if (!rect || !rect.width) continue;
          if (top != null && rect.top > top + rect.height / 2) starts.push(gi);
          top = rect.top;
        }
      }
      return starts;
    };
    let found = 0;
    for (const el of document.querySelectorAll('.join-card .url, .qr-pair .cap, .lobby-call .url-big, .lobby-call .url-line')) {
      if (!el.offsetWidth) continue;
      const text = el.textContent;
      const ssid = el.matches('.qr-pair > div:first-child .cap'); // WLAN-Name
      if (!ssid && text.includes(addr)) found++;
      for (const i of lineStarts(el)) {
        if (ssid ? text[i - 1] !== ' ' && text[i] !== ' ' : text[i] !== ':') out.push(`bricht mitten in „${text}“ um: „${text.slice(0, i)}“ / „${text.slice(i)}“`);
      }
      if (el.scrollWidth > el.clientWidth + 1) out.push(`„${text}“ zu breit (${el.scrollWidth}/${el.clientWidth} px)`);
      const box = el.closest('.join-card, .lobby-call').getBoundingClientRect();
      const r = el.getBoundingClientRect();
      if (r.left < box.left - 1 || r.right > box.right + 1) out.push(`„${text}“ ragt aus dem Zettel`);
    }
    if (!found) out.push('keine Adresse zu sehen');
    return out;
  }, LONG_ADDR);
}

/** Wartet, bis keine endliche Animation mehr läuft. */
const settle = (page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity), null, { timeout: 15_000, polling: 200 }).catch(() => {});

// Was der Zettel nicht verdecken darf (Überlagerungen wie das Fernbedienungs-Menü liegen absichtlich darüber)
const CONTENT = ['.join-card', '.lobby .status-line', '.lobby-call', '.slots .slot', '.poster', '.game-pills .gp', '.standings', '.fame-board', '.fame-tile', '.fame-foot', '.fame-head', '.exhibition figure', '.exhibition > p', '.exhibition h1'];

function noteProblems(tv) {
  return tv.evaluate((content) => {
    const note = document.getElementById('port-note');
    if (!note) return ['kein Hinweis'];
    const r = note.getBoundingClientRect();
    const out = [];
    if (getComputedStyle(note).display === 'none' || !r.width) return ['Hinweis unsichtbar'];
    if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`außerhalb des Bilds: ${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)}`);
    if (note.scrollHeight > note.clientHeight + 1 || note.scrollWidth > note.clientWidth + 1) out.push('Text abgeschnitten');
    for (const sel of content) {
      for (const el of document.querySelectorAll(sel)) {
        const o = el.getBoundingClientRect();
        if (el.contains(note) || !o.width || !o.height || getComputedStyle(el).visibility === 'hidden') continue;
        if (o.left < r.right - 2 && r.left < o.right - 2 && o.top < r.bottom - 2 && r.top < o.bottom - 2) out.push(`liegt auf ${sel} (${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 30)})`);
      }
    }
    // Die Abendwertung rückt mit Hinweis enger zusammen – die letzte Zeile bleibt über der Punkte-Regel
    const last = document.querySelector('.standings li:last-child');
    const rule = document.querySelector('.standings .st-rule');
    if (last && rule && last.getBoundingClientRect().bottom > rule.getBoundingClientRect().top + 2) out.push('Abendwertung: letzte Zeile liegt auf der Punkte-Regel');
    const sr = document.querySelector('.standings')?.getBoundingClientRect();
    const jr = document.querySelector('.join-card')?.getBoundingClientRect();
    if (sr && jr && jr.bottom > sr.top + 2) out.push('QR-Zettel liegt auf der Abendwertung');
    return out;
  }, CONTENT);
}

for (const season of ['off', 'on']) {
  test(`Port-Hinweis: alle Lobby-Zustände (Saison ${season})`, async (t) => {
    const errors = [];
    const pages = [];
    closeAfter(t, pages);
    const problems = [];
    const tv = await tvWithBridge(season, errors);
    pages.push(tv);
    await tv.evaluate(() => window.__arenaPortNote(8080, 8081));
    const look = async (state) => {
      await settle(tv);
      for (const p of await noteProblems(tv)) problems.push(`${state}: ${p}`);
      for (const p of await addrProblems(tv)) problems.push(`${state}: ${p}`);
      await shot(tv, `port-note-${season}-${state}`);
    };
    assert.match(await tv.locator('#port-note').innerText(), /8080.*8081.*QR-Code.*gesichert/s);

    await look('arrive-leer');
    const anna = await openPhone(browser, server.base, 'Maximilianus', errors);
    pages.push(anna);
    for (const name of ['Ben', 'Cleo', 'Kunigundchen']) pages.push(await openPhone(browser, server.base, name, errors));
    await tv.waitForSelector('.slot.filled >> nth=3');
    await look('arrive');

    // WLAN-QR für Gäste (zwei Codes nebeneinander)
    const sheet = await openSettings(anna);
    await sheet.locator('[data-a="wifi"]').click();
    await anna.fill('.modal input', LONG_SSID);
    await anna.click('.modal button:text-is("Weiter")');
    await anna.fill('.modal input', 'geheim123');
    await anna.click('.modal button:text-is("Anzeigen")');
    await tv.waitForSelector('#qr-wifi');
    if (await anna.locator('.settings-sheet').count()) await anna.click('.set-close');
    await anna.locator('.settings-sheet').waitFor({ state: 'detached' });
    await look('arrive-wlan');

    // Fernbedienungs-Menü und Spielwahl per Steuerkreuz
    await tv.keyboard.press('Enter');
    await tv.waitForSelector('#remote-menu:not([hidden]) .rm-box');
    await look('fernbedienung');
    await tv.keyboard.press('Escape');
    await tv.waitForSelector('#remote-menu', { state: 'hidden' });

    // Spiel angesehen (Auswahl-Lobby mit Plakat)
    await singleGames(anna);
    await anna.locator('.catalog .game-card', { hasText: 'Schätzeisen' }).locator('.head').click();
    await tv.waitForSelector('.lobby.choose .poster');
    await look('auswahl');

    // nach einem Spiel: Abendwertung in der Lobby
    await anna.click('#party-start');
    await anna.locator('.rules-phone #go').click({ timeout: 4000 }).catch(() => {});
    await tv.waitForFunction(() => window.__arena.mode === 'game');
    await tv.waitForTimeout(300);
    await tv.evaluate(() => window.__arena.finishGame());
    await anna.waitForSelector('.result-phone #next');
    assert.equal(await tv.locator('#port-note').isVisible(), false, 'außerhalb der Lobby kein Hinweis');
    await ceremonyDone(tv);
    await anna.click('.result-phone #next');
    await tv.waitForSelector('.lobby .standings li');
    await look('punkte');

    // Ruhmeshalle und Galerie (auch Lobby)
    await anna.click('#fame-open');
    await tv.waitForSelector('.fame');
    assert.equal(await tv.locator('#port-note').count(), 0, 'Ruhmeshalle: kein Zettel über der Seite');
    await shot(tv, `port-note-${season}-ruhmeshalle`);
    await anna.click('#fame-open');
    await tv.waitForSelector('.fame', { state: 'detached' });
    await look('punkte-zurueck'); // wieder in der Lobby: Zettel ist wieder da

    assert.deepEqual(problems, []);
    assert.deepEqual(errors, []);
  });
}
