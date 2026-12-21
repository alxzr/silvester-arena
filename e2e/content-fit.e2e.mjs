// Längste Inhalte je Spiel: passen sie auf die TV-Bühne (1920×1080) und aufs 360-px-Handy?
// Der TV bekommt per Request-Abfangen nur die längsten Einträge der jeweiligen Inhaltsdatei.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, shot, startGame, watchErrors, joinAs } from './harness.mjs';
import { QUESTIONS } from '../web/games/estimate/questions.js';
import { PROMPTS } from '../web/games/whowould/prompts.js';
import { STATEMENTS } from '../web/games/confess/statements.js';
import { PUZZLES, CATEGORIES } from '../web/games/emoji/puzzles.js';
import { ORACLE_TEXTS } from '../web/games/blei/oracle.js';
import * as WORDS from '../web/games/draw/words.js';
import { FACTS, CATEGORIES as FIB_CATEGORIES } from '../web/games/fib/facts.js';

let server;
let browser;
before(async () => {
  server = await startServer();
  browser = await launch();
});
afterEach(closeAll);
after(async () => {
  await browser?.close();
  server?.stop();
});

const longest = (list, len, n) => [...list].sort((a, b) => len(b) - len(a)).slice(0, n);
const js = (exports) => Object.entries(exports).map(([k, v]) => `export const ${k} = ${JSON.stringify(v)};`).join('\n');

/** TV, dessen Inhaltsdatei `file` durch `source` ersetzt wird. */
async function tvWith(file, source, errors) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await ctx.route(`**/games/${file}`, (route) => route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: source }));
  const tv = await ctx.newPage();
  open.push(tv);
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/?season=off`);
  return tv;
}

/** Schmalstes unterstütztes Handy (360 px). */
async function phone(name, errors) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  open.push(p);
  watchErrors(p, name, errors);
  await p.goto(`${server.base}/`);
  await joinAs(p, name);
  return p;
}

/** Alle Elemente zu `selector` liegen komplett im Spielfeld und schneiden keinen Text ab. */
async function assertFitsTv(tv, selector) {
  const bad = await tv.evaluate((sel) => {
    const app = document.getElementById('app').getBoundingClientRect();
    const out = [];
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (r.left < app.left - 1 || r.right > app.right + 1 || r.top < app.top - 1 || r.bottom > app.bottom + 1) out.push(`${sel} außerhalb: ${el.textContent.slice(0, 60)}`);
      // tatsächliche Textzeilen (scrollWidth meldet bei animierten Inline-Elementen Fehlalarme)
      const range = document.createRange();
      range.selectNodeContents(el);
      for (const line of range.getClientRects()) {
        if (line.left < r.left - 4 || line.right > r.right + 4) out.push(`${sel} Zeile ragt heraus (${Math.round(line.left)}–${Math.round(line.right)} statt ${Math.round(r.left)}–${Math.round(r.right)}): ${el.textContent.slice(0, 60)}`);
      }
    }
    return out;
  }, selector);
  assert.deepEqual(bad, []);
  assert.ok(await tv.locator(selector).count(), `${selector} fehlt`);
}

/** Element liegt vollständig im sichtbaren Bereich des Handys. */
async function assertInView(p, selector) {
  const box = await p.locator(selector).boundingBox();
  const { width, height } = p.viewportSize();
  assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height, `${selector} nicht ganz im Bild: ${JSON.stringify(box)}`);
}

async function assertFitsPhone(p) {
  const r = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: innerWidth }));
  assert.ok(r.sw <= r.w, `Handy scrollt seitlich: ${JSON.stringify(r)}`);
}

const open = [];
async function closeAll() {
  for (const p of open.splice(0)) await p.context().close().catch(() => {});
}

test('Schätzeisen: längste Fragen auf TV und 360-px-Handy', async () => {
  const errors = [];
  const qs = longest(QUESTIONS, (q) => q.q.length + (q.u ?? '').length + (q.n ?? '').length, 5);
  const tv = await tvWith('estimate/questions.js', js({ QUESTIONS: qs }), errors);
  const phones = [await phone('Anna', errors), await phone('Ben', errors), await phone('Cleo', errors), await phone('Dora', errors)];
  await tv.waitForSelector('.slot.filled >> nth=3');
  await startGame(phones[0], 'Schätzeisen', ['5']);
  await tv.waitForSelector('.rounds-prompt .q', { timeout: 10000 });
  await tv.waitForTimeout(600);
  await shot(tv, 'fit-estimate-tv');
  await assertFitsTv(tv, '.rounds-prompt .q');
  await assertFitsTv(tv, '.rounds-prompt .hint');
  await phones[1].waitForSelector('.kit-keys');
  await assertFitsPhone(phones[1]);
  await shot(phones[1], 'fit-estimate-phone');
  // 320 × 568: „Abschicken“ bleibt fest im Bild (nicht unter dem Zahlenfeld verschwunden)
  await phones[1].setViewportSize({ width: 320, height: 568 });
  await assertInView(phones[1], '.kit > .kit-send');
  await shot(phones[1], 'fit-estimate-phone-320');
  await phones[1].setViewportSize({ width: 360, height: 740 });
  // Dicht beieinander (die längste Frage hat 3,8 m): zwei gleiche Tipps als Gruppe, Nachbarn gestaffelt
  for (const [i, p] of phones.entries()) {
    for (const k of ['3,7', '3,9', '4', '4'][i]) await p.click(`.kit-keys button:text-is("${k}")`);
    await p.click('.kit-send');
  }
  await tv.waitForSelector('.rounds-reveal .answer', { timeout: 8000 });
  await tv.waitForTimeout(4500);
  await assertFitsTv(tv, '.rounds-reveal > .q');
  await assertFitsTv(tv, '.rounds-reveal .answer');
  await assertFitsTv(tv, '.est-flag');
  assert.equal(await tv.locator('.est-flag').count(), 3);
  const flags = await tv.locator('.est-flag').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  for (const [i, a] of flags.entries()) {
    for (const b of flags.slice(i + 1)) {
      const overlap = a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      assert.ok(!overlap, `Marker überlappen: ${JSON.stringify(a)} ↔ ${JSON.stringify(b)}`);
    }
  }
  await shot(tv, 'fit-estimate-tv-reveal');
  assert.deepEqual(errors, []);
});

test('Flunkerfakten: längste Aussagen und Erklärungen, Einsatz auf 320-px-Handy', async () => {
  const errors = [];
  // Stresstest unabhängig von der Mischreihenfolge: jede Runde hat eine der längsten Aussagen
  // zusammen mit einer der längsten Erklärungen
  const longX = longest(FACTS, (f) => f.x.length, 4);
  const facts = longest(FACTS, (f) => f.s.length, 4).map((f, i) => ({ ...f, x: longX[i].x }));
  const tv = await tvWith('fib/facts.js', js({ CATEGORIES: FIB_CATEGORIES, FACTS: facts }), errors);
  const phones = [await phone('Anna', errors), await phone('Ben', errors), await phone('Cleo', errors), await phone('Dora', errors)];
  await tv.waitForSelector('.slot.filled >> nth=3');
  await startGame(phones[0], 'Flunkerfakten', ['8', '15 s']);
  await tv.waitForSelector('.fib-card .fib-q', { timeout: 10000 });
  await tv.waitForTimeout(600);
  await assertFitsTv(tv, '.fib-card .fib-q');
  const small = phones[1];
  await small.setViewportSize({ width: 320, height: 568 });
  await small.waitForSelector('.fib-btn');
  await small.click('.fib-btn.w');
  await small.click('.fib-bet-opt.sure');
  await assertFitsPhone(small);
  // Haupttaste und die Folgen der Wahl bleiben sichtbar, auch wenn die Aussage lang ist
  await assertInView(small, '.fib-send');
  await assertInView(small, '.fib-risk');
  // Die feste Folgen-Zeile verdeckt nichts von den Einsatzkarten
  const [betBox, risk] = await Promise.all(['.fib-bets', '.fib-risk'].map((sel) => small.locator(sel).boundingBox()));
  assert.ok(betBox.y + betBox.height <= risk.y + 1, `Einsatzkarten unter der Folgen-Zeile: ${JSON.stringify({ betBox, risk })}`);
  await shot(small, 'fit-fib-phone-320');
  const bets = ['sure', 'safe', 'sure', 'safe'];
  for (const [i, p] of phones.entries()) {
    if (i !== 1) {
      await p.click(i % 2 ? '.fib-btn.l' : '.fib-btn.w');
      await p.click(`.fib-bet-opt.${bets[i]}`);
    }
    await p.click('.fib-send');
  }
  await tv.waitForSelector('.fib-x', { timeout: 8000 });
  await tv.waitForTimeout(2500);
  await assertFitsTv(tv, '.fib-card .fib-q');
  await assertFitsTv(tv, '.fib-x');
  await shot(tv, 'fit-fib-tv-reveal');
  await small.waitForSelector('.fib-res', { timeout: 8000 });
  await small.waitForTimeout(900); // Ruhezustand nach dem Einblenden
  await assertFitsPhone(small);
  await assertInView(small, '.fib-summary');
  await shot(small, 'fit-fib-phone-result-320');
  assert.deepEqual(errors, []);
});

test('Wer von uns …?: längste Sätze', async () => {
  const errors = [];
  const tv = await tvWith('whowould/prompts.js', js({ PROMPTS: longest(PROMPTS, (p) => p.t.length, 6) }), errors);
  const phones = [await phone('Annabell', errors), await phone('Benedikt', errors), await phone('Cleopatra', errors), await phone('Dorothea', errors)];
  await tv.waitForSelector('.slot.filled >> nth=3');
  await startGame(phones[0], 'Wer von uns', ['6']);
  await tv.waitForSelector('.rounds-prompt .q', { timeout: 10000 });
  await tv.waitForTimeout(600);
  await shot(tv, 'fit-whowould-tv');
  await assertFitsTv(tv, '.rounds-prompt .q');
  await assertFitsTv(tv, '.rounds-prompt .hint');
  await phones[2].waitForSelector('.kit-choice');
  await assertFitsPhone(phones[2]);
  await shot(phones[2], 'fit-whowould-phone');
  assert.deepEqual(errors, []);
});

test('Hand aufs Herz: längste Aussagen', async () => {
  const errors = [];
  const tv = await tvWith('confess/statements.js', js({ STATEMENTS: longest(STATEMENTS, (x) => x.t.length, 15) }), errors);
  const phones = [await phone('Anna', errors), await phone('Ben', errors), await phone('Cleo', errors), await phone('Dora', errors)];
  await tv.waitForSelector('.slot.filled >> nth=3');
  await startGame(phones[0], 'Hand aufs Herz', ['6', 'Pikant']);
  await tv.waitForSelector('.rounds-prompt .q', { timeout: 10000 });
  await tv.waitForTimeout(600);
  await shot(tv, 'fit-confess-tv');
  await assertFitsTv(tv, '.rounds-prompt .q');
  await phones[1].waitForSelector('.cf-yn');
  await assertFitsPhone(phones[1]);
  await shot(phones[1], 'fit-confess-phone');
  assert.deepEqual(errors, []);
});

const seg = new Intl.Segmenter('de', { granularity: 'grapheme' });
for (const [what, len] of [
  ['längste Emoji-Kette', (p) => [...seg.segment(p.e)].length * 100 + p.a.length],
  ['längste Lösung', (p) => p.a.length],
]) {
  test(`Emoji-Orakel: ${what}`, async () => {
    const errors = [];
    // nur dieses eine Rätsel – so kommt es garantiert in Runde 1
    const [puzzle] = longest(PUZZLES, len, 1);
    const tv = await tvWith('emoji/puzzles.js', js({ CATEGORIES, PUZZLES: [puzzle] }), errors);
    const phones = [await phone('Anna', errors), await phone('Ben', errors)];
    await tv.waitForSelector('.slot.filled >> nth=1');
    await startGame(phones[0], 'Emoji-Orakel', ['6']);
    await tv.waitForSelector('.emo-q', { timeout: 10000 });
    await tv.waitForTimeout(2500);
    const tag = what.includes('Kette') ? 'chain' : 'answer';
    await shot(tv, `fit-emoji-${tag}-tv`);
    await assertFitsTv(tv, '.emo-q');
    await phones[1].waitForSelector('#t');
    await assertFitsPhone(phones[1]);
    await shot(phones[1], `fit-emoji-${tag}-phone`);
    for (const p of phones) {
      await p.fill('#t', puzzle.a);
      await p.click('#s');
    }
    await tv.waitForSelector('.rounds-reveal .answer', { timeout: 8000 });
    await tv.waitForTimeout(1500);
    await shot(tv, `fit-emoji-${tag}-tv-reveal`);
    await assertFitsTv(tv, '.rounds-reveal .answer');
    await phones[1].waitForTimeout(3500); // Trommelwirbel, dann Ergebnis mit Lösung
    await assertFitsPhone(phones[1]);
    await shot(phones[1], `fit-emoji-${tag}-phone-result`);
    assert.deepEqual(errors, []);
  });
}

test('Bleigießen: längste Orakel-Deutungen zwischen langen Spieler-Deutungen', async () => {
  const errors = [];
  const tv = await tvWith('blei/oracle.js', js({ ORACLE_TEXTS: longest(ORACLE_TEXTS, (t) => t.length, 4) }), errors);
  const phones = [await phone('Anna', errors), await phone('Ben', errors), await phone('Cleo', errors), await phone('Maximilianus', errors)];
  await tv.waitForSelector('.slot.filled >> nth=3');
  await startGame(phones[0], 'Bleigießen');
  const texts = [
    'Ein Dackel auf Diät mit Sonnenbrille – weniger Chips und mehr Spaziergänge im neuen Jahr!',
    'Ein Hirsch mit Hexenschuss im Schaukelstuhl – endlich Yoga, aber bitte nur im Liegen.',
    'Eine Gans mit Gitarre auf dem Kreuzfahrtschiff – Urlaub, Musik und ganz viel Sonne!',
    'Ein Roboter, der Spaghetti kocht – du lernst kochen, die Küche sieht danach aber aus …',
  ];
  for (const [i, p] of phones.entries()) {
    await p.waitForSelector('.blei-phone textarea', { timeout: 10000 });
    await p.fill('.blei-phone textarea', texts[i]);
    await p.click('.blei-phone #s');
  }
  await tv.waitForSelector('.blei-vote', { timeout: 10000 });
  await tv.waitForTimeout(1500);
  await shot(tv, 'fit-blei-tv-vote');
  await assertFitsTv(tv, '.blei-opt');
  await phones[1].waitForSelector('.kit-choice');
  await assertFitsPhone(phones[1]);
  await shot(phones[1], 'fit-blei-phone-vote');
  // Alle stimmen ab → Auflösung mit fünf langen Deutungen: Autor-Etikett und Stimmen-Avatare
  // dürfen keine Textzeile verdecken und nicht aus dem Zettel in die Lücke hängen.
  for (const p of phones) {
    await p.waitForSelector('.kit-choice');
    await p.click('.kit-choice >> nth=0');
  }
  await tv.waitForSelector('.blei-reveal', { timeout: 15000 });
  await tv.waitForTimeout(6000); // Zettel decken nacheinander auf
  await shot(tv, 'fit-blei-tv-reveal');
  // die Punkte-Plakette (.gain) ragt absichtlich über den Zettelrand – geprüft wird der Deutungstext
  await assertFitsTv(tv, '.blei-res .t');
  const clash = await tv.evaluate(() => {
    const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const out = [];
    for (const card of document.querySelectorAll('.blei-res')) {
      const box = card.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(card.querySelector('.t'));
      const lines = [...range.getClientRects()];
      const label = card.querySelector('.t').textContent.slice(0, 30);
      if (lines.some((l) => l.right > box.right - 1 || l.left < box.left + 1)) out.push(`Text ragt aus dem Zettel: ${label}`);
      for (const el of card.querySelectorAll('.who, .vdot')) {
        const r = el.getBoundingClientRect();
        const l = lines.find((l) => hit(l, r));
        if (l) out.push(`${el.className} verdeckt Text (${Math.round(r.bottom - l.top)} px): ${label}`);
      }
      for (const v of card.querySelectorAll('.vdot .avatar')) {
        const r = v.getBoundingClientRect();
        if (r.bottom > box.bottom + 1 || r.top < box.top - 1) out.push(`Stimme hängt aus dem Zettel: ${label}`);
      }
    }
    return out;
  });
  assert.deepEqual(clash, []);
  assert.deepEqual(errors, []);
});

test('Malen & Raten: längste Begriffe zur Auswahl', async () => {
  const errors = [];
  const adult = longest(WORDS.ADULT, (w) => w.length, 3);
  const tv = await tvWith('draw/words.js', js({ ...WORDS, ADULT: adult }), errors);
  const phones = [await phone('Anna', errors), await phone('Ben', errors)];
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(phones[0], 'Malen & Raten', ['Ab 18']);
  const drawer = await Promise.any(phones.map((p) => p.waitForSelector('.draw-opts .choice', { timeout: 10000 }).then(() => p)));
  await drawer.waitForTimeout(1500); // Karten fliegen nacheinander herein
  await assertFitsPhone(drawer);
  await shot(drawer, 'fit-draw-phone-choose');
  await drawer.click('.draw-opts .choice >> nth=0');
  await tv.waitForTimeout(1200);
  await assertFitsPhone(drawer);
  await shot(drawer, 'fit-draw-phone-draw');
  await shot(tv, 'fit-draw-tv');
  assert.deepEqual(errors, []);
});
