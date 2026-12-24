// Lange Namen (Höchstlänge des Namensfelds: 12 Zeichen) bleiben überall ganz lesbar – am TV (1920×1080) und auf
// Handys mit 390 und 360 px: kein „…“, nichts abgeschnitten, kein Umbruch mitten im Namen.
// Geprüft: Lobby, Leitungs-Menü, Aussetz-Karte, Pausenschild, Ergebnis, Siegerehrung und Ruhmeshalle.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, shot, singleGames, joinAs, ceremonyDone } from './harness.mjs';

const NAMES = ['Konstantinos', 'Maximilianus', 'Bartholomäus', 'Kunigundchen'];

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

async function phone(name, width, height, errors) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await p.goto(`${server.base}/`);
  await joinAs(p, name);
  return p;
}

/**
 * Jede sichtbare Fundstelle eines Namens: steht er in einer Zeile, ohne „…“, und ragt nicht aus einem Vorfahren mit
 * overflow ≠ visible oder aus dem Fenster? Gibt die Mängel zurück (leer = alles lesbar) und wie viele Namen gefunden wurden.
 */
function checkNames(page, names) {
  return page.evaluate((names) => {
    const out = [];
    let found = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const vw = innerWidth;
    const vh = innerHeight;
    while (walker.nextNode()) {
      const t = walker.currentNode;
      const el = t.parentElement;
      if (!el || el.closest('#debug')) continue;
      // nur für Vorleseprogramme (1×1 px, clip) – nicht sichtbar
      if (el.getBoundingClientRect().width <= 1 || getComputedStyle(el).clip !== 'auto') continue;
      for (const n of names) {
        let i = t.data.indexOf(n);
        // abgeschnittener Text im DOM selbst („Maximil…“) – Anfang des Namens ohne Rest
        if (i < 0) {
          const cut = n.slice(0, 6);
          const j = t.data.indexOf(cut);
          if (j >= 0 && /…/.test(t.data.slice(j, j + n.length + 1))) out.push(`gekürzt im Text: „${t.data.trim().slice(0, 40)}“`);
          continue;
        }
        const r = document.createRange();
        r.setStart(t, i);
        r.setEnd(t, i + n.length);
        const rects = [...r.getClientRects()].filter((x) => x.width > 0.5 && x.height > 0.5);
        const cs0 = getComputedStyle(el);
        if (!rects.length || cs0.visibility === 'hidden') continue;
        // ausgeblendet (opacity 0 irgendwo darüber)?
        let hidden = false;
        for (let a = el; a; a = a.parentElement) if (getComputedStyle(a).opacity === '0') hidden = true;
        if (hidden) continue;
        found++;
        const where = `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} „${n}“`;
        const lines = new Set(rects.map((x) => Math.round(x.top / 4)));
        if (lines.size > 1) out.push(`${where}: Umbruch mitten im Namen`);
        const box = rects.reduce((b, x) => ({ left: Math.min(b.left, x.left), right: Math.max(b.right, x.right), top: Math.min(b.top, x.top), bottom: Math.max(b.bottom, x.bottom) }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
        if (box.left < -1 || box.right > vw + 1 || box.top < -1 || box.bottom > vh + 1) {
          // außerhalb des Fensters ist nur in scrollbaren Bereichen erlaubt
          let scrolls = false;
          for (let a = el; a && a !== document.body; a = a.parentElement) if (/auto|scroll/.test(getComputedStyle(a).overflowY) || /auto|scroll/.test(getComputedStyle(a).overflowX)) scrolls = true;
          if (!scrolls || box.left < -1 || box.right > vw + 1) out.push(`${where}: außerhalb des Fensters (${Math.round(box.left)}–${Math.round(box.right)})`);
        }
        for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
          const cs = getComputedStyle(a);
          if (cs.textOverflow === 'ellipsis' && a.scrollWidth > a.clientWidth + 1) out.push(`${where}: „…“ in ${a.className}`);
          const ox = cs.overflowX !== 'visible';
          const oy = cs.overflowY === 'hidden' || cs.overflowY === 'clip';
          if (!ox && !oy) continue;
          const ar = a.getBoundingClientRect();
          const tol = 3;
          if (ox && (box.left < ar.left - tol || box.right > ar.right + tol)) out.push(`${where}: seitlich abgeschnitten von ${a.tagName.toLowerCase()}.${a.className} (${Math.round(box.left)}–${Math.round(box.right)} statt ${Math.round(ar.left)}–${Math.round(ar.right)})`);
          // senkrecht: Schriften mit großer Ober-/Unterlänge ragen bei line-height 1 etwas aus der Zeile – erst ab einem Drittel zählt es
          const vtol = Math.max(tol, (box.bottom - box.top) / 3);
          if (oy && (box.top < ar.top - vtol || box.bottom > ar.bottom + vtol)) out.push(`${where}: oben/unten abgeschnitten von ${a.tagName.toLowerCase()}.${a.className}`);
        }
      }
    }
    return { out: [...new Set(out)], found };
  }, names);
}

/** Ergebnis am TV: Leitungszeile bleibt einzeilig und deckt weder Mix-Zeile noch Auszeichnungen zu. */
function resultsBar(tv) {
  return tv.evaluate(() => {
    const bar = document.querySelector('.results > .status-line');
    const r = bar.getBoundingClientRect();
    const lines = new Set([...(() => { const g = document.createRange(); g.selectNodeContents(bar.querySelector('span')); return g.getClientRects(); })()].map((x) => Math.round(x.top / 8)));
    const hit = [...document.querySelectorAll('.mix-line, .award-card')].filter((el) => {
      const o = el.getBoundingClientRect();
      return o.width && o.left < r.right && r.left < o.right && o.top < r.bottom - 2 && r.top < o.bottom - 2;
    }).map((el) => el.className);
    return { lines: lines.size, hit };
  });
}

/** Offenes Menü-Blatt am Handy schließen. */
async function closeSheet(p) {
  await p.click('.menu-sheet .sheet-close');
  await p.locator('.menu-sheet').waitFor({ state: 'detached' });
}

/** Wartet, bis keine endliche Animation mehr läuft (Einblendungen fertig). */
const settle = (page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity), null, { timeout: 15_000, polling: 200 }).catch(() => {});

test('Lange Namen: überall ganz lesbar (TV, Handy 390 und 360 px)', async (t) => {
  const errors = [];
  const pages = [];
  closeAfter(t, pages);
  const problems = [];
  const look = async (page, label, { min = 1 } = {}) => {
    await settle(page);
    const { out, found } = await checkNames(page, NAMES);
    if (found < min) problems.push(`${label}: nur ${found} Namen gefunden (erwartet ≥ ${min})`);
    for (const o of out) problems.push(`${label}: ${o}`);
    await shot(page, `long-names-${label}`);
  };

  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  pages.push(tv);
  // Ruhmeshalle mit vielen Spielen (Kacheln zweispaltig), dreistelligen Zahlen, Mix-Siegen und Orden
  await tv.evaluate((names) => {
    const games = ['estimate', 'whowould', 'confess', 'emoji', 'draw', 'golf', 'fib', 'slk', 'tiel', 'timing', 'kork', 'blei'];
    const now = Date.now();
    const players = [...names, 'Adalbertinus', 'Hildegardine', 'Theodolindes', 'Gottfriedeli'].map((name, i) => ({
      name, games: 456 - i, wins: 123 - i, mixWins: 12, evenings: 18, lastAt: now - 86_400_000 * (i + 1),
      byGame: Object.fromEntries(games.map((g, k) => [g, { played: 99, wins: (k + i) % 8 === 0 ? 88 : 3 }])),
      awards: Array.from({ length: 30 }, (_, k) => ({ title: `Orden ${k}`, icon: 'star', n: 3 })),
    }));
    // Einheiten verschieden lang: Punkte, Schläge (Minigolf), Körner (Haubenalarm)
    const unitOf = { golf: 'Schläge', tiel: 'Körner' };
    const records = games.map((g, k) => ({ key: `${g}|`, game: g, value: 1234, better: g === 'golf' ? 'low' : 'high', name: names[k % names.length], label: `1234 ${unitOf[g] ?? 'Punkte'}`, at: now - 1000 }));
    // Solo-Rekorde aller sieben Solo-Spiele, teils mit 24 Zeichen langem Namen und abweichender Einstellung
    const soloGames = [['golf', 'holes=6&level=mixed', 'low'], ['tiel', 'time=90&arena=random&bots=auto', 'high'], ['kork', 'time=90', 'high'], ['estimate', 'rounds=8&time=40', 'high'],
      ['emoji', 'rounds=15&cat=film', 'high'], ['fib', 'rounds=12&time=15', 'high'], ['timing', 'rounds=8', 'high']];
    const solo = soloGames.map(([g, o, better], k) => ({ key: `${g}|${o}|solo`, game: g, value: 1234, better, name: k % 2 ? 'Maximiliane-Josefine Lux' : names[k % names.length], label: '1234 Punkte', at: now - 1000 }));
    localStorage.setItem('silvester-arena.fame', JSON.stringify({ v: 1, since: now - 86_400_000 * 400, games: 999, players, records, solo }));
  }, NAMES);
  await tv.reload();
  await tv.addStyleTag({ content: '#debug, #perf-badge { display: none !important; }' });
  // Leitung auf 390 px, die anderen auf 360 px (Höhe 640: kleinstes Handy)
  const lead = await phone(NAMES[0], 390, 780, errors);
  pages.push(lead);
  const max = await phone(NAMES[1], 360, 640, errors);
  pages.push(max);
  pages.push(await phone(NAMES[2], 390, 780, errors));
  pages.push(await phone(NAMES[3], 360, 640, errors));
  await tv.waitForSelector('.slot.filled >> nth=3');
  await lead.waitForSelector('.lobby-phone');
  await max.waitForSelector('.lobby-phone');

  // Lobby
  await look(tv, 'tv-lobby', { min: 4 });
  await look(lead, 'phone390-lobby-leader', { min: 4 });
  await look(max, 'phone360-lobby', { min: 1 });

  // Leitungs-Menü (Lobby): „Spielleitung abgeben an …“ mit allen Namen, dazu das eigene Menü eines Gasts
  await lead.click('#menu-btn');
  await lead.click('.sheet >> text=Spielleitung abgeben');
  await lead.waitForSelector('.menu-sheet h2:text("Spielleitung abgeben")');
  await look(lead, 'phone390-menu-handoff', { min: 3 });
  await closeSheet(lead);
  await max.click('#self-btn');
  await max.waitForSelector('.sheet');
  await look(max, 'phone360-menu-self');
  await closeSheet(max);

  // Aussetz-Karte: Maximilianus setzt aus (360 px); TV zeigt den blassen Platz
  await max.click('#self-btn');
  await max.click('.sheet >> text=Ich setze aus');
  await max.waitForSelector('.away-page');
  await tv.waitForSelector('.slot.sitout');
  await look(max, 'phone360-away');
  await look(tv, 'tv-lobby-sitout', { min: 4 });
  await look(lead, 'phone390-lobby-sitout', { min: 4 });
  await max.click('#back');
  await tv.waitForSelector('.slot.sitout', { state: 'detached' });

  // Spiel starten, Leitungs-Menü im Spiel
  await singleGames(lead);
  await lead.locator('.catalog .game-card', { hasText: 'Schätzeisen' }).locator('.head').click();
  await lead.click('#party-start');
  const go = lead.locator('.rules-phone #go');
  await go.waitFor({ timeout: 4000 }).then(() => go.click(), () => {});
  await tv.waitForFunction(() => window.__arena.mode === 'game' && !window.__arena.intro);
  await lead.click('#menu-btn');
  await lead.waitForSelector('.sheet');
  await look(lead, 'phone390-menu-game', { min: 0 });
  await closeSheet(lead);

  // Pausenschild: Maximilianus' Handy ist weg, Leitung pausiert
  const maxCtx = max.context();
  pages.splice(pages.indexOf(max), 1);
  await maxCtx.close();
  await tv.waitForFunction(() => window.__arena.players.some((p) => p.name === 'Maximilianus' && !p.connected), null, { timeout: 15_000 });
  await lead.click('#menu-btn');
  await lead.click('.menu-sheet .tile:text-is("Pause")');
  await tv.waitForSelector('.pause-box', { timeout: 20_000 });
  await look(tv, 'tv-pause', { min: 2 });
  await look(lead, 'phone390-pause', { min: 0 });

  // Maximilianus kommt zurück (gleicher Name → alter Platz), Spiel beenden → Ergebnis
  const max2 = await phone(NAMES[1], 360, 640, errors);
  pages.push(max2);
  await tv.waitForFunction(() => window.__arena.players.every((p) => p.connected));
  await lead.click('#menu-btn');
  await lead.click('.menu-sheet .tile:text-is("Weiter")');
  await tv.waitForFunction(() => !window.__arena.pause.length);
  await tv.evaluate(() => window.__arena.finishGame([2, 1, 3, 4]));
  await tv.waitForSelector('.award-card');
  await max2.waitForSelector('.result-phone');
  await look(tv, 'tv-results', { min: 4 });
  assert.deepEqual(await resultsBar(tv), { lines: 1, hit: [] }, 'Leitungszeile im Ergebnis');
  await look(max2, 'phone360-results', { min: 1 });
  await look(lead, 'phone390-results', { min: 1 });
  await ceremonyDone(tv);
  await lead.click('.result-phone #next');
  await lead.waitForSelector('.lobby-phone');
  await tv.waitForSelector('.lobby .standings li');
  await look(tv, 'tv-lobby-points', { min: 8 });

  // Ruhmeshalle am TV
  await lead.click('#fame-open');
  await tv.waitForSelector('.fame .fame-list li');
  await look(tv, 'tv-fame', { min: 4 });
  // alle zwölf Rekord-Kacheln passen über die Fußzeile
  const fameFit = await tv.evaluate(() => {
    const foot = document.querySelector('.fame-foot').getBoundingClientRect().top;
    return { tiles: document.querySelectorAll('.fame-tile').length, low: [...document.querySelectorAll('.fame-tile')].filter((t) => t.getBoundingClientRect().bottom > foot + 1).map((t) => t.textContent.trim().slice(0, 30)) };
  });
  assert.equal(fameFit.tiles, 12);
  assert.deepEqual(fameFit.low, [], 'Rekord-Kacheln ragen in die Fußzeile');
  // Enge Kacheln: Zahl, Einheit (Kurzform) und Name ganz lesbar – kein „1234 Punk…“
  const recs = await tv.evaluate(() => [...document.querySelectorAll('.fame-tile .fame-rec')].map((r) => {
    const val = r.querySelector('.fr-val');
    const name = r.querySelector('.fr-name');
    const box = r.closest('.fame-tile').getBoundingClientRect();
    return { text: r.innerText.replace(/\s+/g, ' ').trim(), cut: val.scrollWidth > val.clientWidth + 1 || name.scrollWidth > name.clientWidth + 1, out: r.getBoundingClientRect().right > box.right + 1 };
  }));
  assert.equal(recs.length, 12);
  assert.deepEqual(recs.filter((r) => r.cut || r.out).map((r) => r.text), [], 'Rekord abgeschnitten');
  assert.ok(recs.every((r) => /^1234 (Pkt\.|Schl\.|Körner) \S/.test(r.text)), recs.map((r) => r.text).join(' | '));
  assert.ok(recs.some((r) => r.text.startsWith('1234 Schl.')) && recs.some((r) => r.text.startsWith('1234 Körner')), 'Kurzform und volle Einheit');
  // Abendsiege: kein Spaßtitel abgeschnitten, keine Zeile unter dem Blattrand; wer nicht mehr passt, wird gezählt
  const board = await tv.evaluate(() => {
    const b = document.querySelector('.fame-board').getBoundingClientRect();
    const cut = [];
    for (const box of document.querySelectorAll('.fame-titles')) {
      const r = box.getBoundingClientRect();
      for (const t of box.children) {
        const tr = t.getBoundingClientRect();
        if (tr.right > r.right + 1 || tr.width < 1) cut.push(t.textContent);
      }
    }
    const rows = [...document.querySelectorAll('.fame-list li')];
    const names = rows.filter((li) => !li.classList.contains('fame-more'));
    return {
      cut,
      shown: names.length,
      titles: document.querySelectorAll('.fame-title').length,
      more: document.querySelector('.fame-list .fame-more')?.textContent ?? null,
      below: rows.filter((li) => li.getBoundingClientRect().bottom > b.bottom - 4).map((li) => li.textContent.trim().replace(/\s+/g, ' ').slice(0, 30)),
    };
  });
  assert.deepEqual(board.cut, [], 'Spaßtitel abgeschnitten');
  assert.ok(board.titles >= 4, `zu wenige Spaßtitel übrig (${board.titles})`);
  assert.deepEqual(board.below, [], 'Abendsiege: Zeile ragt unter den Blattrand');
  const missing = 8 - board.shown;
  assert.equal(board.more, missing === 0 ? null : missing === 1 ? '… und 1 weiterer Name' : `… und ${missing} weitere Namen`);
  // Allein-Rekorde (zweite Seite, ◀ ▶ auf der Fernbedienung): Namen nie gekürzt, nichts unter der Fußzeile; was nicht passt, wird gezählt
  await tv.keyboard.press('ArrowRight');
  await tv.waitForSelector('.fame-solo');
  const soloFit = await tv.evaluate(() => {
    const foot = document.querySelector('.fame-foot').getBoundingClientRect().top;
    const cells = [...document.querySelectorAll('.fame-solo-list tr:not(.fame-more)')];
    return {
      shown: cells.length,
      more: document.querySelector('.fame-solo .fame-more')?.textContent ?? null,
      cut: cells.flatMap((c) => [...c.querySelectorAll('.fs-who, .fs-val, .fs-game, .fs-when')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > document.querySelector('.fame-solo').getBoundingClientRect().right + 1).map((e) => e.textContent)),
      low: document.querySelector('.fame-solo').getBoundingClientRect().bottom > foot + 1,
    };
  });
  assert.ok(soloFit.shown >= 2, `zu wenige Solo-Rekorde sichtbar (${soloFit.shown})`);
  const soloMissing = 7 - soloFit.shown;
  assert.equal(soloFit.more, soloMissing === 0 ? null : soloMissing === 1 ? '… und 1 weiterer Solo-Rekord' : `… und ${soloMissing} weitere Solo-Rekorde`);
  assert.deepEqual(soloFit.cut, [], 'Solo-Rekord: Name oder Wert abgeschnitten');
  assert.equal(soloFit.low, false, 'Allein-Rekorde ragen in die Fußzeile');
  await shot(tv, 'long-names-tv-fame-solo');
  await lead.click('#fame-open');
  await tv.waitForSelector('.fame', { state: 'detached' });

  // Siegerehrung: Party-Mix mit einem Spiel (der Startweg bleibt nach den Einzelspielen davor auf „Einzelspiel“)
  if (await lead.getAttribute('#mode-mix', 'aria-pressed') !== 'true') await lead.click('#mode-mix');
  await lead.locator('.mix-card button', { hasText: /^3$/ }).click();
  await lead.click('#party-start');
  for (let i = 1; i <= 3; i++) {
    await tv.waitForFunction(() => window.__arena?.mode === 'game', null, { timeout: 15_000 });
    await tv.waitForTimeout(400);
    await tv.evaluate(() => window.__arena.finishGame([2, 1, 3, 4]));
    if (i === 2) {
      await tv.waitForSelector('.mix-line');
      await look(tv, 'tv-mix-results', { min: 4 });
      assert.deepEqual(await resultsBar(tv), { lines: 1, hit: [] }, 'Leitungszeile im Mix-Ergebnis');
      await look(max2, 'phone360-mix-results', { min: 1 });
    }
    await ceremonyDone(tv);
    await lead.click(i < 3 ? 'text=Nächstes Spiel' : 'text=Zur Siegerehrung');
    if (i < 3) await lead.locator('.rules-phone #go').click({ timeout: 4000 }).catch(() => {});
  }
  await tv.waitForSelector('.finale .award-card');
  await tv.waitForTimeout(5200);
  await look(tv, 'tv-finale', { min: 4 });
  await max2.waitForSelector('.finale-phone');
  await look(max2, 'phone360-finale', { min: 0 });
  await look(lead, 'phone390-finale', { min: 0 });

  assert.deepEqual(problems, []);
  assert.deepEqual(errors, []);
});
