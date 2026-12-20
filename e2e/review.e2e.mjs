// Wechselwirkungen der parallel gebauten Teile (Silvester-Modus × Mitternacht × Musik, Layout-Grenzfälle).
// Mitternacht wird mit der Playwright-Uhr nachgestellt – ohne ?silvester=, das die Saison erzwingen würde.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, watchErrors, shot, startGame, leaderMenu } from './harness.mjs';
import { QUESTIONS } from '../web/games/estimate/questions.js';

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

const year = new Date().getFullYear();
const beforeMidnight = (s) => new Date(year, 11, 31, 23, 59, 60 - s);

/** TV mit gestellter Uhr; season = gespeicherte Einstellung der Spielleitung (auto/on/off). */
async function tvAt(time, season, errors) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await ctx.clock.install({ time });
  await ctx.addInitScript((mode) => {
    if (!sessionStorage.getItem('review-init')) {
      sessionStorage.setItem('review-init', '1');
      localStorage.setItem('arena.season', mode);
    }
    // Merkt, ob das Mitternachts-Overlay je sichtbar wurde
    addEventListener('DOMContentLoaded', () => {
      const el = document.getElementById('midnight');
      window.__midnightSeen = !el.hidden;
      new MutationObserver(() => { if (!el.hidden) window.__midnightSeen = true; }).observe(el, { attributes: true });
    });
  }, season);
  const tv = await ctx.newPage();
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/?debug=1`);
  return tv;
}

async function phoneAt(time, name, errors) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await ctx.clock.install({ time }); // gleiche Uhr wie der TV, sonst „korrigiert“ der TV seine Uhr nach den Handys
  const p = await ctx.newPage();
  watchErrors(p, name, errors);
  // Merkt, ob das Handy je die Mitternachts-Ansicht bekam
  await p.addInitScript(() => {
    window.__views = [];
    addEventListener('DOMContentLoaded', () => {
      new MutationObserver(() => { if (document.querySelector('.midnight-phone')) window.__views.push('midnight'); }).observe(document.body, { childList: true, subtree: true });
    });
  });
  await p.goto(`${server.base}/`);
  await p.fill('#name', name);
  await p.click('#go');
  return p;
}

test('Silvester-Modus „Aus“: um Mitternacht läuft das Spiel einfach weiter', async () => {
  const errors = [];
  const t0 = beforeMidnight(25);
  const tv = await tvAt(t0, 'off', errors);
  const anna = await phoneAt(t0, 'Anna', errors);
  const ben = await phoneAt(t0, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  assert.equal(await tv.locator('#brand-name').textContent(), 'Party-Arena');
  assert.equal(await tv.locator('#clock-left').textContent(), '', 'kein Countdown in der Kopfzeile');
  await startGame(anna, 'Korkenknall');
  await tv.waitForSelector('.kork-timer');
  await tv.waitForFunction(() => window.__arena.music.want === 'action', null, { timeout: 8000 });
  // über Mitternacht hinaus (Uhr läuft echt weiter)
  await tv.waitForFunction(() => new Date().getMonth() === 0 && new Date().getSeconds() >= 5, null, { timeout: 45_000, polling: 500 });
  assert.equal(await tv.evaluate(() => window.__midnightSeen), false, 'kein Countdown-/Feuerwerk-Overlay');
  assert.equal(await tv.locator('#pause').isHidden(), true, 'keine Pause');
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'game');
  assert.equal((await tv.evaluate(() => window.__arena.music)).want, 'action', 'Musik bleibt beim Spiel');
  assert.ok(await anna.locator('.kork-ph').count(), 'Handy bleibt im Spiel');
  for (const p of [anna, ben]) assert.deepEqual(await p.evaluate(() => window.__views), [], 'keine Mitternachts-Ansicht am Handy');
  assert.equal(await anna.locator('#pausebar').count(), 0);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Silvester-Modus „Automatisch“ an Silvester: Countdown unterbricht, danach „Frohes Neues“-Pause', async () => {
  const errors = [];
  const t0 = beforeMidnight(12);
  const tv = await tvAt(t0, 'auto', errors);
  const anna = await phoneAt(t0, 'Anna', errors);
  await tv.waitForSelector('#midnight:not([hidden])', { timeout: 5000 });
  await anna.waitForSelector('.midnight-phone', { timeout: 5000 });
  assert.equal((await tv.evaluate(() => window.__arena.music)).want, 'countdown');
  await tv.waitForSelector('#midnight.celebrate', { timeout: 20_000 });
  assert.equal((await tv.evaluate(() => window.__arena.music)).want, 'newyear');
  await anna.waitForSelector('#rocket');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});

test('Schätzeisen auf 360×640: „Abschicken“ bleibt auch bei der längsten Frage im Bild', async () => {
  const errors = [];
  const qs = [...QUESTIONS].sort((a, b) => (b.q.length + (b.u ?? '').length) - (a.q.length + (a.u ?? '').length)).slice(0, 1);
  const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await tvCtx.route('**/games/estimate/questions.js', (r) => r.fulfill({ contentType: 'text/javascript; charset=utf-8', body: `export const QUESTIONS = ${JSON.stringify(qs)};` }));
  const tv = await tvCtx.newPage();
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/?season=off`);
  const phones = [];
  for (const name of ['Anna', 'Ben']) {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    watchErrors(p, name, errors);
    await p.goto(`${server.base}/`);
    await p.fill('#name', name);
    await p.click('#go');
    phones.push(p);
  }
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(phones[0], 'Schätzeisen');
  for (const p of phones) {
    await p.waitForSelector('.kit-keys', { timeout: 15000 });
    await p.waitForTimeout(500);
    const r = await p.evaluate(() => {
      const b = document.querySelector('.kit-send').getBoundingClientRect();
      return { top: b.top, bottom: b.bottom, h: innerHeight };
    });
    assert.ok(r.bottom <= r.h, `Abschicken angeschnitten: ${JSON.stringify(r)}`);
  }
  await shot(phones[1], 'review-estimate-360x640');
  await phones[1].click('.kit-keys button:text-is("7")');
  await phones[1].click('.kit-send');
  await phones[1].waitForSelector('.kw-sent, .kit.sent', { timeout: 5000 });
  assert.deepEqual(errors, []);
  for (const p of [tv, ...phones]) await p.context().close();
});

test('Bleigießen: fünf lange Deutungen stehen nicht hinter der Kerze und passen in den Spielbereich', async () => {
  const errors = [];
  const tv = await (async () => {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await ctx.newPage();
    watchErrors(page, 'tv', errors);
    await page.goto(`${server.base}/tv/?season=off`);
    return page;
  })();
  const phones = [];
  for (const name of ['Annabella', 'Benedikt', 'Cleopatra', 'Dorothea']) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    watchErrors(p, name, errors);
    await p.goto(`${server.base}/`);
    await p.fill('#name', name);
    await p.click('#go');
    phones.push(p);
  }
  await tv.waitForSelector('.slot.filled >> nth=3');
  await startGame(phones[0], 'Bleigießen');
  const text = 'MÄCHTIGE WOLKENKRATZER-WALROSSE WANDERN WÜTEND WESTWÄRTS – MEHR MUMM, WENIGER WEHMUT, MAXIMAL';
  for (const [i, p] of phones.entries()) {
    await p.waitForSelector('.blei-phone textarea', { timeout: 15000 });
    await p.fill('.blei-phone textarea', `${i}${text}`.slice(0, 90));
    await p.click('.blei-phone #s');
  }
  await tv.waitForSelector('.blei-vote', { timeout: 15000 });
  await tv.waitForTimeout(1500);
  await shot(tv, 'review-blei-vote-5-long');
  const r = await tv.evaluate(() => {
    const main = document.querySelector('.rounds-main').getBoundingClientRect();
    const scale = main.width / document.querySelector('.rounds-main').offsetWidth;
    const opts = [...document.querySelectorAll('.blei-opt')].map((o) => o.getBoundingClientRect());
    return {
      n: opts.length,
      // Kerze der Kulisse: rechte ~110 px des Spielbereichs (in Bühnen-Pixeln)
      maxRight: Math.max(...opts.map((o) => (main.right - o.right) / scale)),
      minGap: Math.min(...opts.map((o) => (main.right - o.right) / scale)),
      bottom: Math.max(...opts.map((o) => o.bottom)),
      hint: document.querySelector('.rounds-prompt .hint').getBoundingClientRect().bottom,
      mainBottom: main.bottom,
    };
  });
  assert.equal(r.n, 5);
  assert.ok(r.minGap >= 140, `Deutungen reichen bis an die Kerze: ${JSON.stringify(r)}`);
  assert.ok(r.hint <= r.mainBottom, `Hinweis unten abgeschnitten: ${JSON.stringify(r)}`);
  assert.deepEqual(errors, []);
  for (const p of [tv, ...phones]) await p.context().close();
});

test('Ruhmeshalle: Party-Mix allein ist kein Mix-Sieg, zu zweit schon', async () => {
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await ctx.newPage();
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/?debug=1&season=off`);
  const phone = async (name) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
    const p = await c.newPage();
    watchErrors(p, name, errors);
    await p.goto(`${server.base}/`);
    await p.fill('#name', name);
    await p.click('#go');
    return p;
  };
  const mixWins = () => tv.evaluate(() => Object.fromEntries((JSON.parse(localStorage.getItem('silvester-arena.fame') || '{}').players ?? []).map((p) => [p.name, p.mixWins])));
  async function playMix(leader) {
    const card = leader.locator('.mix-card');
    await card.locator('button', { hasText: /^3$/ }).click();
    await card.locator('button', { hasText: 'Party starten' }).click();
    for (let i = 1; i <= 3; i++) {
      const mode = await tv.waitForFunction(() => ['game', 'finale'].includes(window.__arena.mode) && window.__arena.mode, null, { timeout: 8000 }).then((h) => h.jsonValue());
      if (mode !== 'game') break;
      await tv.waitForTimeout(300);
      assert.ok(await tv.evaluate(() => window.__arena.finishGame()));
      await tv.waitForFunction(() => window.__arena.mode === 'results');
      await leader.click(`text=/Nächstes Spiel|Zur Siegerehrung/`);
    }
    await tv.waitForSelector('.finale');
    await tv.waitForFunction(() => window.__arena.finaleReady, null, { timeout: 15_000 }); // Sperrzeit gegen Doppeltipp
    await leader.click('text=Zurück zur Lobby');
    await tv.waitForSelector('.lobby');
  }
  const anna = await phone('Anna');
  await tv.waitForSelector('.slot.filled');
  await playMix(anna);
  assert.equal((await mixWins()).Anna ?? 0, 0, 'allein gespielt');
  const ben = await phone('Ben');
  await tv.waitForSelector('.slot.filled >> nth=1');
  await playMix(anna);
  assert.equal((await mixWins()).Anna, 1, 'zu zweit gewonnen');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Stadt, Land, Knall: während der Pause getippter Entwurf kommt nach „Weiter“ beim TV an', async () => {
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await ctx.newPage();
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/?debug=1&season=off`);
  const phone = async (name) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
    const p = await c.newPage();
    watchErrors(p, name, errors);
    await p.goto(`${server.base}/`);
    await p.fill('#name', name);
    await p.click('#go');
    return p;
  };
  const anna = await phone('Anna');
  const ben = await phone('Ben');
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Stadt, Land, Knall');
  await tv.waitForSelector('.slk-drum');
  await leaderMenu(anna, 'Zug überspringen');
  await ben.waitForSelector('.slk-write input');
  await leaderMenu(anna, '⏸️ Pause');
  await tv.waitForFunction(() => !document.getElementById('pause').hidden);
  // Ben tippt weiter – der Entwurf geht in der Pause verloren (Shell verwirft Eingaben)
  const L = (await tv.locator('.slk-letter b').textContent()).trim();
  await ben.locator('.slk-write input').nth(0).fill(L + 'erlin');
  await ben.locator('.slk-write input').nth(1).fill(L + 'olland');
  await ben.waitForTimeout(800);
  await leaderMenu(anna, '▶️ Weiter');
  await tv.waitForFunction(() => document.getElementById('pause').hidden);
  await tv.waitForFunction(() => [...document.querySelectorAll('.rs-player')].find((e) => e.querySelector('.nm').textContent === 'Ben')?.querySelector('.rs-mark').textContent === '2/3', null, { timeout: 5000 });
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});
