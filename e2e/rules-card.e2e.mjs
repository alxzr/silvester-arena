// Regelkarte und Hilfeblatt aller zwölf Spiele für jede Spielerzahl: passt die gegliederte Fassung (Ziel, So geht’s,
// Punkte, Sonderfälle) auf die TV-Bühne (1920×1080 und 1280×720) und aufs schmale Handy, ohne Text abzuschneiden?
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, watchErrors } from './harness.mjs';
import { GAMES } from '../web/games/tv-registry.js';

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

const CASES = GAMES.flatMap((g) => Array.from({ length: g.maxPlayers - g.minPlayers + 1 }, (_, i) => [g.id, g.minPlayers + i]));

test('TV: Regelkarte jedes Spiels passt für jede Spielerzahl unter die Kopfleiste (auch „Regeln am TV“)', async () => {
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await ctx.newPage();
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/?season=off`);
  await tv.waitForSelector('#screen');
  await tv.evaluate(() => document.fonts.ready);
  for (const size of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }]) {
    await tv.setViewportSize(size);
    const bad = await tv.evaluate(async (cases) => {
      const { rulesCardHtml } = await import('/tv/rules-card.js');
      const { gameById } = await import('/games/tv-registry.js');
      const screen = document.getElementById('screen');
      const app = document.getElementById('app').getBoundingClientRect();
      const top = screen.getBoundingClientRect().top;
      const out = [];
      for (const [id, n] of cases) {
        for (const again of [false, true]) {
          const el = document.createElement('div');
          el.className = `rules-card${again ? ' again' : ''}`;
          el.innerHTML = rulesCardHtml(gameById(id), { n, again, leader: { name: 'Maximilianus' } });
          for (const x of el.querySelectorAll('*')) x.style.animation = 'none'; // Endzustand messen
          screen.append(el);
          const card = el.querySelector('.rules-inner').getBoundingClientRect();
          const tag = `${id} zu ${n}${again ? ' (nochmal)' : ''}`;
          if (card.top < top - 1 || card.bottom > app.bottom - 4 || card.left < app.left || card.right > app.right) out.push(`${tag}: Karte ${Math.round(card.top)}–${Math.round(card.bottom)} (Platz ${Math.round(top)}–${Math.round(app.bottom)})`);
          for (const t of el.querySelectorAll('h1, h3, li, .howto-gt')) {
            if (t.scrollWidth > t.clientWidth + 1) out.push(`${tag}: zu breit „${t.textContent.slice(0, 40)}“`);
          }
          if (el.querySelectorAll('.howto-sec').length !== 3 || !el.querySelector('.howto-goal')) out.push(`${tag}: Abschnitte fehlen`);
          el.remove();
        }
      }
      return out;
    }, CASES);
    assert.deepEqual(bad, [], `${size.width}×${size.height}`);
  }
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Handy: gegliederte Regeln jedes Spiels brechen auf 320 px sauber um', async () => {
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  watchErrors(p, 'handy', errors);
  await p.goto(`${server.base}/`);
  await p.evaluate(() => document.fonts.ready);
  const bad = await p.evaluate(async (cases) => {
    const { rulesListHtml, rulesLines, howtoOf } = await import('/games/kit/howto.js');
    const { gameById } = await import('/games/tv-registry.js');
    const out = [];
    for (const [id, n] of cases) {
      const back = document.createElement('div');
      back.className = 'rules-sheet-back';
      back.innerHTML = `<div class="paper ink rules-card rules-sheet">${rulesListHtml(rulesLines(howtoOf(gameById(id), n)))}</div>`;
      document.body.append(back);
      const vw = document.documentElement.clientWidth;
      for (const t of back.querySelectorAll('h3, li, .howto-gt')) {
        const r = t.getBoundingClientRect();
        if (t.scrollWidth > t.clientWidth + 1 || r.right > vw || r.left < 0) out.push(`${id} zu ${n}: „${t.textContent.slice(0, 40)}“`);
      }
      back.remove();
    }
    return out;
  }, CASES);
  assert.deepEqual(bad, []);
  assert.deepEqual(errors, []);
  await ctx.close();
});
