// Stimmungen der Avatare am TV: verraten nichts vor der Auflösung, tauschen nur das Bild, und Hand aufs Herz hat keine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame } from './harness.mjs';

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

async function party(names, errors) {
  const tv = await openTv(browser, server.base, '?season=on&debug=1', errors);
  const phones = [];
  for (const n of names) phones.push(await openPhone(browser, server.base, n, errors));
  await tv.waitForSelector(`.slot.filled >> nth=${names.length - 1}`);
  return { tv, phones };
}

/** Schreibt jeden Stimmungswechsel mit; in der Auflösung zusätzlich, ob die Punkte schon verbucht waren. */
const watch = (tv) => tv.evaluate(() => {
  const game = window.__arena.instance;
  const ramp = [...document.querySelectorAll('.rs-player .avatar, .sh-p .avatar')];
  window.__moods = { log: [], ramp, blank: 0 };
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.attributeName === 'data-mood') window.__moods.log.push({ mood: m.target.dataset.mood, phase: game.phase, revealed: !!game.revealed, head: !!m.target.closest('.sh-p') });
      else if (m.target.classList.contains('av-art') && !m.target.style.backgroundImage.includes('url(')) window.__moods.blank++;
    }
  }).observe(document.getElementById('app') ?? document.body, { subtree: true, attributes: true, attributeFilter: ['data-mood', 'style'] });
});
const faces = (tv, sel) => tv.$$eval(`${sel} .avatar`, (l) => l.map((e) => e.dataset.mood));
/** Antworten wie von den Handys, mit bekanntem Ergebnis. */
const answer = (tv, list) => tv.evaluate((values) => {
  const g = window.__arena.instance;
  g.players.forEach((p, i) => values[i] !== null && g.onMessage(p.id, { action: 'answer', round: g.index, value: values[i] }));
}, list);

test('Flunkerfakten: überlegen → normal → Jubel und autsch erst mit den Punkten, dieselben Elemente, nie leer', async () => {
  const errors = [];
  const { tv, phones } = await party(['Anna', 'Ben', 'Cleo', 'Dave'], errors);
  await startGame(phones[0], 'Flunkerfakten');
  await tv.waitForFunction(() => window.__arena.instance?.phase === 'answer', null, { timeout: 15_000 });
  await watch(tv);
  assert.deepEqual(await faces(tv, '.rs-player'), ['dran', 'dran', 'dran', 'dran']);
  assert.deepEqual(await faces(tv, '.sh-p'), ['normal', 'normal', 'normal', 'normal']);
  const truth = await tv.evaluate(() => window.__arena.instance.round.t);
  await answer(tv, [{ pick: truth, bet: 'sure' }, { pick: !truth, bet: 'sure' }, { pick: truth, bet: 'safe' }, { pick: !truth, bet: 'safe' }]);
  await tv.waitForFunction(() => window.__arena.instance.phase === 'reveal' && !window.__arena.instance.revealed);
  assert.deepEqual(await faces(tv, '.rs-player'), ['normal', 'normal', 'normal', 'normal']);
  await tv.waitForFunction(() => window.__arena.instance.revealed);
  assert.deepEqual((await faces(tv, '.fib-rows .rr')).sort(), ['autsch', 'autsch', 'jubel', 'jubel']);
  assert.deepEqual(await faces(tv, '.rs-player'), ['jubel', 'autsch', 'jubel', 'autsch']);
  await tv.waitForFunction(() => document.querySelectorAll('.sh-p .avatar[data-mood="jubel"]').length === 2);
  await shot(tv, 'moods-fib');
  await tv.waitForFunction(() => document.querySelectorAll('.sh-p .avatar:not([data-mood="normal"])').length === 0, null, { timeout: 5000 });
  const seen = await tv.evaluate(() => ({ log: window.__moods.log, blank: window.__moods.blank, kept: window.__moods.ramp.every((e) => e.isConnected) }));
  assert.equal(seen.kept, true, 'kein Neuaufbau der Gesichter');
  assert.equal(seen.blank, 0, 'nie ohne Bild');
  assert.deepEqual(seen.log.filter((x) => ['jubel', 'autsch'].includes(x.mood) && !(x.phase === 'reveal' && x.revealed)), [], 'nichts verraten');
  assert.deepEqual(errors, []);
  for (const p of [...phones, tv]) await p.context().close();
});

test('Hand aufs Herz: kein Gesicht ändert sich, auch nicht in der Kopfleiste', async () => {
  const errors = [];
  const { tv, phones } = await party(['Anna', 'Ben', 'Cleo'], errors);
  await startGame(phones[0], 'Hand aufs Herz');
  await tv.waitForFunction(() => window.__arena.instance?.phase === 'intro', null, { timeout: 15_000 });
  await watch(tv);
  await tv.waitForFunction(() => window.__arena.instance.phase === 'answer', null, { timeout: 15_000 });
  await answer(tv, [{ self: true, guess: 1 }, { self: false, guess: 3 }, { self: false, guess: 1 }]);
  await tv.waitForFunction(() => window.__arena.instance.revealed, null, { timeout: 15_000 });
  await tv.waitForTimeout(1500);
  assert.deepEqual(await tv.evaluate(() => window.__moods.log), []);
  assert.equal(await tv.locator('.avatar[data-mood="jubel"], .avatar[data-mood="autsch"], .avatar[data-mood="dran"]').count(), 0);
  assert.deepEqual(errors, []);
  for (const p of [...phones, tv]) await p.context().close();
});
