// Solo-Rekorde: allein zweimal Schätzeisen – erste Partie „Erster Solo-Rekord“, zweite „Dein Rekord: X – heute: Y“
// am TV und am Handy; der Rekord landet in der Ruhmeshalle (eigene Rubrik) und in der TV-Sicherung (web/tv/backup.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPhone, watchErrors, shot, startGame, ceremonyDone } from './harness.mjs';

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

/** TV mit 1280×720 (kleiner Fernseher) und nachgebildeter App-Brücke der Sicherung. */
async function openTvWithBridge(errors) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => {
    if (!window.ArenaBackup) window.ArenaBackup = { text: '', load() { return this.text; }, save(json) { this.text = json; return true; } };
  });
  const tv = await ctx.newPage();
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/?season=off`);
  return tv;
}

async function typeNumber(p, digits) {
  await p.waitForSelector('.kit-keys');
  for (const d of digits) await p.click(`.kit-keys button:text-is("${d}")`);
  await p.click('.kit-send');
}

/** Restliche Fragen über das Menü der Spielleitung überspringen, bis das Ergebnis steht. */
async function skipToResults(tv, leader) {
  for (let i = 0; i < 30; i++) {
    if (await tv.locator('.results').count()) return;
    await leader.click('#menu-btn');
    const skip = leader.locator('.sheet >> text=/^(Zug überspringen|Überspringen)$/');
    if (await skip.count()) await skip.click();
    else await leader.click('.sheet >> text=Schließen');
    await tv.waitForTimeout(750); // Überspringen hat eine Doppeltipp-Sperre
  }
  await tv.waitForSelector('.results', { timeout: 15000 });
}

test('Solo-Rekord: erste Partie legt an, zweite vergleicht – TV, Handy, Ruhmeshalle, Sicherung', async () => {
  const errors = [];
  const tv = await openTvWithBridge(errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');

  // Partie 1: die erste Frage exakt beantworten (3 Punkte), den Rest überspringen
  await startGame(anna, 'Schätzeisen', ['5']);
  await tv.waitForSelector('.est-sheet .q', { timeout: 15000 });
  const question = await tv.locator('.est-sheet .q').first().textContent();
  const answer = await tv.evaluate(async (q) => (await import('/games/estimate/questions.js')).QUESTIONS.find((x) => x.q === q)?.a, question);
  assert.ok(Number.isFinite(answer), `Frage nicht gefunden: ${question}`);
  await typeNumber(anna, String(answer).replace('.', ','));
  await tv.waitForSelector('.rounds-reveal .answer', { timeout: 8000 });
  await skipToResults(tv, anna);
  await tv.waitForSelector('.solo-note');
  assert.match(await tv.locator('.solo-note').innerText(), /Erster Solo-Rekord![\s\S]*3 Punkte/);
  await anna.waitForSelector('.solo-card');
  assert.match(await anna.locator('.solo-card').innerText(), /Erster Solo-Rekord![\s\S]*3 Punkte/);
  await tv.waitForTimeout(2500); // Podest und Zettel fertig aufgebaut
  await shot(tv, 'solo-record-tv-first');
  await shot(anna, 'solo-record-phone-first');
  // gespeichert: Ruhmeshalle mit eigenem Solo-Schlüssel, kein Mehrspieler-Rekord, kein Sieg
  const fame = await tv.evaluate(() => JSON.parse(localStorage.getItem('silvester-arena.fame')));
  assert.deepEqual(fame.solo.map((r) => [r.key, r.value, r.name]), [['estimate|rounds=5&time=40|solo', 3, 'Anna']]);
  assert.deepEqual(fame.records, []);
  assert.equal(fame.players[0].wins, 0);
  // … und in der Sicherung der App
  await tv.waitForFunction(() => /estimate\|rounds=5&time=40\|solo/.test(window.ArenaBackup.text), null, { timeout: 15000 });

  // Partie 2: alles überspringen (0 Punkte) – der Rekord bleibt und wird gezeigt
  await ceremonyDone(tv);
  await anna.click('#next');
  await anna.waitForSelector('.lobby-phone');
  await startGame(anna, 'Schätzeisen', ['5']);
  await tv.waitForSelector('.rounds', { timeout: 15000 });
  // Ben kommt erst während der Partie dazu (Zuschauer) – Annas Solo-Zettel gehört nicht auf sein Handy
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await ben.waitForSelector('.spectate');
  await skipToResults(tv, anna);
  await tv.waitForSelector('.solo-note.kept');
  const tvText = await tv.locator('.solo-note').innerText();
  // Heute und Rekord nebeneinander mit derselben Einheit (ui-plan 3A)
  assert.match(tvText, /Dein Rekord bleibt stehen/);
  assert.match(tvText, /Heute\s*0 Punkte\s*Dein Rekord\s*3 Punkte/i);
  await anna.waitForSelector('.solo-card.kept');
  assert.match(await anna.locator('.solo-card').innerText(), /Heute\s*0 Punkte\s*Dein Rekord\s*3 Punkte/i);
  await ben.waitForSelector('.result-phone');
  assert.equal(await ben.locator('.solo-card').count(), 0, 'Zuschauer bekommt keinen Solo-Zettel');
  await tv.waitForTimeout(2500);
  await shot(tv, 'solo-record-tv-kept');
  await shot(anna, 'solo-record-phone-kept');
  // Allein: kein Podest mit leeren Plätzen; Zettel im Bild, neben Gesicht und Name, Heute und Rekord auf einer Höhe
  const fit = await tv.evaluate(() => {
    const note = document.querySelector('.solo-note').getBoundingClientRect();
    const who = document.querySelector('.solo-who').getBoundingClientRect();
    const [a, b] = [...document.querySelectorAll('.solo-note .sn-cell')].map((c) => c.getBoundingClientRect());
    return { top: note.top, bottom: note.bottom, overlap: note.left < who.right - 1, podium: !!document.querySelector('.podium'), side: b && a.right <= b.left + 1 && Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) < 16 }; // Zettel ist leicht gedreht
  });
  assert.ok(fit.top >= 0 && fit.bottom <= 1080, 'Zettel ragt heraus');
  assert.equal(fit.overlap, false, 'Zettel liegt über dem Namen');
  assert.equal(fit.podium, false, 'kein Podest bei einer Person');
  assert.equal(fit.side, true, 'Heute und Rekord nebeneinander');

  // Ruhmeshalle: Solo-Rubrik mit weiteren Rekorden (langer Name, alter Korkenknall-Wert ohne Namen)
  await ceremonyDone(tv);
  await anna.click('#next');
  await anna.waitForSelector('.lobby-phone');
  await tv.evaluate(() => {
    const f = JSON.parse(localStorage.getItem('silvester-arena.fame'));
    const at = Date.UTC(2025, 11, 31, 20);
    f.solo.push(
      { key: 'golf|holes=12&level=hard|solo', game: 'golf', value: 41, better: 'low', name: 'Maximiliane-Josefine', label: '41 Schläge', at },
      { key: 'timing|rounds=8|solo', game: 'timing', value: 57, better: 'high', name: 'Bartholomäus Brummbär', label: '57 Punkte', at },
    );
    localStorage.setItem('silvester-arena.fame', JSON.stringify(f));
    localStorage.setItem('silvester-arena.kork.best.60', '23'); // eigener Bestwert aus 3.1
  });
  await tv.reload();
  await tv.waitForSelector('.slot.filled');
  await anna.waitForSelector('#fame-open');
  await anna.click('#fame-open');
  await tv.waitForSelector('.fame .fame-nav');
  assert.match(await tv.locator('.fame-foot').innerText(), /Gemeinsam[\s\S]*Allein-Rekorde[\s\S]*Seite 1 \/ 2/);
  await tv.keyboard.press('ArrowRight'); // Fernbedienung blättert zur Seite „Allein-Rekorde“
  await tv.waitForSelector('.fame-solo');
  assert.match(await tv.locator('.fame-foot').innerText(), /Seite 2 \/ 2/);
  const hall = await tv.evaluate(() => {
    const cells = [...document.querySelectorAll('.fame-solo-list tr:not(.fame-more)')];
    const card = document.querySelector('.fame-solo').getBoundingClientRect();
    const foot = document.querySelector('.fame-foot').getBoundingClientRect().top;
    return {
      text: document.querySelector('.fame-solo').innerText,
      cut: cells.flatMap((c) => [...c.querySelectorAll('.fs-who, .fs-val, .fs-game, .fs-when')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > document.querySelector('.fame-solo').getBoundingClientRect().right + 1).map((e) => e.textContent)),
      low: card.bottom > foot + 1,
      legacy: localStorage.getItem('silvester-arena.kork.best.60'),
    };
  });
  assert.match(hall.text, /Allein-Rekorde/);
  assert.match(hall.text, /Schätzeisen[\s\S]*3 Punkte[\s\S]*Anna/);
  assert.match(hall.text, /Korkenknall[\s\S]*23 Punkte[\s\S]*früherer Rekord/);
  assert.match(hall.text, /12 Bahnen · Knifflig[\s\S]*41 Schläge[\s\S]*Maximiliane-Josefine/);
  assert.match(hall.text, /Bartholomäus Brummbär/);
  assert.deepEqual(hall.cut, [], 'Name oder Wert abgeschnitten');
  assert.equal(hall.low, false, 'Solo-Rubrik ragt in die Fußzeile');
  assert.equal(hall.legacy, null, 'alter Korkenknall-Wert ist übernommen und gelöscht');
  await shot(tv, 'solo-record-tv-fame');
  await anna.click('#fame-open');
  await tv.waitForSelector('.fame', { state: 'detached' });
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});
