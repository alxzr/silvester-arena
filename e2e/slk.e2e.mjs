// Stadt, Land, Knall: Buchstabe würfeln → tippen (Reconnect mitten drin) → Knall → Abstimmung je Kategorie
// (Spieler verlässt mitten in der Abstimmung) → Wertung; dazu der 2-Spieler-Fall mit Pause und Zeitablauf.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame, leaderMenu, settledOverlaps } from './harness.mjs';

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

const chipScore = async (tv, name) => Number(await tv.locator(`.rounds-board .chip:has-text("${name}") .cs`).textContent());

async function fill(p, texts) {
  await p.waitForSelector('.slk-write input', { timeout: 15000 });
  const inputs = p.locator('.slk-write input');
  for (const [i, t] of texts.entries()) if (t != null) await inputs.nth(i).fill(t);
}

/** Abstimmen: ratings = { Text: true|false }, lol = Text (optional, nur wenn 😂 da ist). */
async function rate(p, ratings, lol) {
  await p.waitForSelector('.slk-judge .slk-item', { timeout: 15000 });
  for (const [text, ok] of Object.entries(ratings)) {
    const row = p.locator('.slk-item', { has: p.locator('.slk-itext', { hasText: text }) });
    await row.locator(ok ? '.slk-up' : '.slk-down').click();
  }
  if (lol && await p.locator('.slk-lolb').count()) {
    await p.locator('.slk-item', { has: p.locator('.slk-itext', { hasText: lol }) }).locator('.slk-lolb').click();
  }
  await p.click('.slk-vsend');
}

const isFunny = async (tv) => (await tv.locator('.rounds-prompt .slk-jhead .slk-tag').textContent()).includes('Party');

test('Stadt, Land, Knall: drei Handys, Knall, Reconnect, Abstimmung, Spieler geht, Wertung', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  const cleo = await openPhone(browser, server.base, 'Cleo', errors);
  await tv.waitForSelector('.slot.filled >> nth=2');
  await startGame(anna, 'Stadt, Land, Knall');

  // Trommel rollt, dann Buchstabe + drei Kategorien
  await tv.waitForSelector('.slk-drum');
  await tv.waitForTimeout(1200);
  await shot(tv, 'slk-0-drum');
  await tv.waitForSelector('.slk-letter b', { timeout: 10000 });
  const L = (await tv.locator('.slk-letter b').textContent()).trim();
  assert.match(L, /^[ABDEFGHIJKLMNOPRSTUVWZ]$/);
  assert.equal(await tv.locator('.slk-cat').count(), 3);
  assert.equal(await tv.locator('.slk-cat.funny').count(), 2, 'zwei Party-Kategorien');
  const other = L === 'Z' ? 'A' : 'Z';
  const A = [`${L}alpha`, `${L}bravo`, `${L}charlie`];
  const B = [`der ${L.toLowerCase()}ALPHA`, `${L}delta`, ''];
  const C = [`${other}ulu`, `${L}echo`, `${L}foxtrot <b>`];

  // Ben tippt zwei Felder, verliert den Tab-Speicher und lädt neu → der TV gibt den Zwischenstand zurück
  await fill(ben, [B[0], B[1]]);
  await ben.waitForTimeout(900);
  await tv.waitForSelector('.rs-player .tries:text("2/3")');
  await ben.evaluate(() => sessionStorage.clear());
  await ben.reload();
  await ben.waitForSelector('.slk-write input', { timeout: 10000 });
  await ben.waitForFunction((v) => document.querySelectorAll('.slk-write input')[1]?.value === v, B[1], { timeout: 10000 });
  assert.equal(await ben.locator('.slk-write input').first().inputValue(), B[0]);
  assert.equal(await ben.locator('.slk-go').isDisabled(), true, 'ohne alle drei kein Knall');

  // Cleo tippt (falscher Buchstabe im ersten Feld wird markiert), schickt aber nicht ab
  await fill(cleo, C);
  await cleo.waitForSelector('.slk-write input.bad');
  assert.match(await cleo.locator('.slk-warn').first().textContent(), new RegExp(`Beginnt nicht mit ${L}`));
  await shot(cleo, 'slk-phone-write');

  // Anna füllt alles und zündet
  await fill(anna, A);
  const fields = anna.locator('.slk-write input');
  await fields.first().press('Enter');
  assert.equal(await anna.locator('.slk-entry:focus-within > span').innerText(), L);
  assert.equal(await fields.nth(1).evaluate((el) => el === document.activeElement), true);
  // Tastatur offen (kleiner Sichtbereich): Buchstabe steht neben dem aktiven Feld, beide sichtbar
  await anna.setViewportSize({ width: 360, height: 400 });
  await fields.last().focus();
  await anna.waitForTimeout(200);
  const kb = await anna.evaluate(() => {
    const entry = document.activeElement.closest('.slk-entry');
    const a = entry.querySelector('span').getBoundingClientRect();
    const b = document.activeElement.getBoundingClientRect();
    const go = document.querySelector('.slk-go').getBoundingClientRect();
    return { right: a.right, left: b.left, top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom), go: go.top - 14 };
  });
  assert.ok(kb.right <= kb.left && kb.top >= 0, `Buchstabe neben dem Feld: ${JSON.stringify(kb)}`);
  assert.ok(kb.bottom + 3 <= kb.go, `Feld samt Fokusrand über dem Knall-Knopf: ${JSON.stringify(kb)}`);
  await shot(anna, 'slk-phone-keyboard');
  await fields.last().press('Enter');
  await anna.setViewportSize({ width: 390, height: 780 });
  await anna.waitForSelector('.slk-go.armed');
  // Enter im letzten Feld schließt nur die Tastatur, gezündet wird erst per Knopf
  assert.equal(await fields.last().evaluate((el) => el === document.activeElement), false);
  await anna.waitForTimeout(600);
  assert.equal(await tv.locator('.slk-boom').count(), 0, 'kein automatisches Zünden');
  await shot(anna, 'slk-phone-armed');
  await shot(tv, 'slk-1-write');
  await anna.click('.slk-go');
  await tv.waitForSelector('.slk-boom');
  await tv.waitForSelector('.rounds.knalled');
  assert.deepEqual(await tv.locator('.slk-dots i:first-child').allTextContents(), ['✓', '✓', '✓']);
  assert.ok(!(await tv.locator('.slk-board').textContent()).includes(A[0]));
  await tv.waitForTimeout(500);
  await shot(tv, 'slk-2-knall');
  // Nach gut 1,2 s ist die Tafel wieder frei: Verdunkelung, Stern, Wort und Name sind durchsichtig
  const left = await tv.evaluate(() => {
    const boom = document.querySelector('.slk-boom');
    if (!boom) return [];
    const parts = ['.slk-boom-burst', '.slk-boom-word', '.slk-boom-who', '.slk-boom-flash'].map((s) => boom.querySelector(s));
    const anims = boom.getAnimations({ subtree: true });
    for (const a of anims) { a.pause(); a.currentTime = 1260; }
    const out = [...parts.map((el) => getComputedStyle(el).opacity), getComputedStyle(boom, '::before').opacity].map(Number);
    for (const a of anims) a.play();
    return out;
  });
  assert.ok(left.every((o) => o < 0.05), `Knall verdeckt die Tafel noch: ${left}`);
  await ben.waitForSelector('.slk-pknall:not([hidden])');
  assert.match(await ben.locator('.slk-pknall').textContent(), /Anna/);
  assert.match(await ben.locator('.slk-go').textContent(), /Abgeben \(1 leer\)/);
  await shot(ben, 'slk-phone-knall');
  // Die Zündschnur ist die einzige Zeitanzeige – die Zeit-Kapsel bleibt aus
  assert.equal(await tv.locator('.rounds-secs:not([hidden])').count(), 0);
  await tv.waitForSelector('.slk-fuse-secs:not([hidden])', { timeout: 3000 });
  const secs = Number(await tv.locator('.slk-fuse-secs').textContent());
  assert.ok(secs <= 10, `nach dem Knall höchstens 10 s, war ${secs}`);
  await tv.waitForTimeout(2500);
  await shot(tv, 'slk-3-fuse');
  await ben.click('.slk-go'); // mit leerem Feld abgeben
  await ben.waitForSelector('text=Antwort ist drin');
  // Cleo gibt nicht ab → nach Ablauf zählt ihr Entwurf

  // ---- Kategorie 1: Anna und Ben doppelt, Cleo falscher Buchstabe ----
  await tv.waitForSelector('.slk-icat', { timeout: 15000 });
  await shot(tv, 'slk-4-cat-intro');
  await tv.waitForSelector('.rounds[data-phase="answer"] .slk-cards', { timeout: 10000 });
  const cards = tv.locator('.rounds-prompt .slk-card');
  assert.equal(await cards.count(), 3);
  assert.match(await cards.nth(2).textContent(), /GILT NICHT/, 'falscher Buchstabe ist sofort ungültig');
  const funny1 = await isFunny(tv);
  // Anna und Ben haben nichts Fremdes zu bewerten
  await anna.waitForSelector('text=Nichts abzustimmen');
  await ben.waitForSelector('text=Nichts abzustimmen');
  await cleo.waitForSelector('.slk-judge .slk-item');
  assert.equal(await cleo.locator('.slk-item').count(), 1, 'gleiche Antworten zusammengelegt');
  assert.match(await cleo.locator('.slk-itext').textContent(), /2× genannt/);
  await shot(cleo, 'slk-phone-judge-1');
  await shot(tv, 'slk-5-judge');
  await cleo.click('.slk-down');
  await cleo.click('.slk-up');
  assert.equal(await cleo.locator('.slk-down').getAttribute('aria-pressed'), 'false');
  await rate(cleo, { [A[0]]: true }, A[0]);
  await tv.waitForSelector('.rounds-reveal .slk-stamp.hit', { timeout: 10000 });
  await tv.waitForTimeout(2600);
  const groups = await tv.locator('.slk-group').allTextContents();
  assert.equal(groups.length, 2);
  assert.equal(groups[0], groups[1]);
  await shot(tv, 'slk-6-reveal-1');
  // Mitautorin zählt als Ja-Stimme (sonst stand unter GILT nur eine Ja- bzw. bei Gegenstimme nur eine Nein-Stimme) – Review E S3
  // (Annas und Bens Karte – beide haben dieselbe Antwort)
  const tallies = await tv.locator(`.rounds-reveal .slk-card:has-text("${A[0]}") .slk-tally .up`).allTextContents();
  assert.equal(tallies.length, 2);
  for (const t of tallies) assert.equal(t.trim(), '2');
  const exp = { Anna: 5, Ben: 5, Cleo: 0 };
  if (funny1) { exp.Anna += 5; exp.Ben += 5; }
  await tv.waitForTimeout(1200);
  for (const n of ['Anna', 'Ben', 'Cleo']) assert.equal(await chipScore(tv, n), exp[n], `${n} nach Kategorie 1`);

  // ---- Kategorie 2: Cleos „echo“ wird abgelehnt ----
  await tv.waitForSelector('.rounds[data-phase="answer"] .rounds-prompt .slk-cards', { timeout: 15000 });
  const funny2 = await isFunny(tv);
  const unsafe = await tv.locator('.rounds-prompt .slk-card').allTextContents();
  assert.ok(unsafe.every((t) => !t.includes('<b>')), 'HTML wird escaped angezeigt (Karten 2)');
  await rate(anna, { [B[1]]: true, [C[1]]: false }, C[1]);
  await rate(ben, { [A[1]]: true, [C[1]]: false }, C[1]);
  // Cleo lädt mitten in der Abstimmung neu – ihre Auswahl kommt vom TV zurück
  await cleo.waitForSelector('.slk-judge .slk-item');
  await cleo.locator('.slk-item', { has: cleo.locator('.slk-itext', { hasText: A[1] }) }).locator('.slk-up').click();
  await cleo.waitForTimeout(400);
  await cleo.reload();
  await cleo.waitForSelector('.slk-judge .slk-item .slk-up.on', { timeout: 10000 });
  await rate(cleo, { [B[1]]: true }, A[1]);
  await tv.waitForSelector('.rounds-reveal .slk-stamp.hit', { timeout: 10000 });
  await tv.waitForTimeout(3000);
  await shot(tv, 'slk-7-reveal-2');
  exp.Anna += 10; exp.Ben += 10;
  if (funny2) { exp.Cleo += 10; exp.Anna += 5; }
  await tv.waitForTimeout(800);
  for (const n of ['Anna', 'Ben', 'Cleo']) assert.equal(await chipScore(tv, n), exp[n], `${n} nach Kategorie 2`);
  const reveal2 = await tv.locator('.rounds-reveal .slk-card').allTextContents();
  assert.ok(reveal2.some((t) => t.includes(C[1]) && t.includes('GILT NICHT')));

  // ---- Kategorie 3: Ben verlässt mitten in der Abstimmung das Spiel ----
  await tv.waitForSelector('.rounds[data-phase="answer"] .rounds-prompt .slk-cards', { timeout: 15000 });
  const funny3 = await isFunny(tv);
  assert.ok(funny1 + funny2 + funny3 === 2, 'genau zwei Party-Kategorien');
  const cards3 = await tv.locator('.rounds-prompt .slk-card').allTextContents();
  assert.ok(cards3.some((t) => t.includes(`${L}foxtrot <b>`)), 'Text kommt wörtlich (escaped) an');
  await ben.waitForSelector('.slk-judge .slk-item');
  await ben.context().close();
  await rate(anna, { [`${L}foxtrot`]: false }, `${L}foxtrot`);
  await rate(cleo, { [A[2]]: true }, A[2]);
  await tv.waitForSelector('.rounds-reveal .slk-stamp.hit', { timeout: 12000 });
  await tv.waitForTimeout(3200);
  await shot(tv, 'slk-8-reveal-3');
  exp.Anna += 10; // Bens Antwort weggestimmt → nur einzigartig, kein Solo-Bonus
  if (funny3) { exp.Cleo += 5; exp.Anna += 5; }
  await tv.waitForTimeout(800);
  for (const n of ['Anna', 'Cleo']) assert.equal(await chipScore(tv, n), exp[n], `${n} nach Kategorie 3`);
  await anna.waitForSelector('.kr-total, .center', { timeout: 8000 });
  await shot(anna, 'slk-phone-result');

  // Runde 2: neue Trommel, dann überspringt die Spielleitung bis zum Ende
  await tv.waitForSelector('.slk-drum', { timeout: 15000 });
  for (let i = 0; i < 60; i++) {
    if (!(await tv.locator('.rounds').count())) break;
    await leaderMenu(anna, 'Zug überspringen').catch(() => {});
    await tv.waitForTimeout(800);
  }
  await tv.waitForFunction(() => !document.querySelector('.rounds'), null, { timeout: 20000 });
  await tv.waitForTimeout(1500);
  await shot(tv, 'slk-9-end');
  assert.deepEqual(errors.filter((e) => !e.startsWith('Ben')), []);
  for (const p of [tv, anna, cleo]) await p.context().close();
});

test('Stadt, Land, Knall zu zweit: eine Gegenstimme entscheidet, Pause, Zeitablauf ohne Eingabe', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const dora = await openPhone(browser, server.base, 'Dora', errors);
  const emil = await openPhone(browser, server.base, 'Emil', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(dora, 'Stadt, Land, Knall', ['45 s']);
  await tv.waitForSelector('.slk-letter b', { timeout: 15000 });
  const L = (await tv.locator('.slk-letter b').textContent()).trim();
  // Emil tippt nur ein Feld und schickt nie ab, Dora zündet
  await fill(emil, [`${L}eins`]);
  await fill(dora, [`${L}uno`, `${L}due`, `${L}tre`]);
  await emil.waitForTimeout(600);
  await dora.click('.slk-go');
  // Pause während der Zündschnur brennt: Restzeit bleibt stehen
  await tv.waitForSelector('.slk-fuse-secs:not([hidden])', { timeout: 5000 });
  await leaderMenu(dora, 'Pause');
  await tv.waitForSelector('#pause:not([hidden])');
  const frozen = await tv.locator('.slk-fuse-secs').textContent();
  await tv.waitForTimeout(2500);
  assert.equal(await tv.locator('.slk-fuse-secs').textContent(), frozen, 'Zündschnur steht in der Pause');
  await shot(tv, 'slk-duo-pause');
  await leaderMenu(dora, 'Weiter');
  await tv.waitForSelector('#pause', { state: 'hidden' });

  // Kategorie 1: Emils Entwurf zählt; Dora lehnt ab → ungültig (ihr Veto dieser Runde), Emil nimmt an → Dora
  // nur einzigartig (Wegstimmen bringt keinen Solo-Bonus)
  await tv.waitForSelector('.rounds[data-phase="answer"] .rounds-prompt .slk-cards', { timeout: 20000 });
  const funny = await isFunny(tv);
  await dora.waitForSelector('.slk-judge .slk-item');
  assert.match(await dora.locator('.slk-jhint').textContent(), /nur ein/, 'Veto-Hinweis zu zweit');
  await shot(dora, 'slk-duo-phone-veto');
  await rate(dora, { [`${L}eins`]: false });
  await rate(emil, { [`${L}uno`]: true });
  await tv.waitForSelector('.rounds-reveal .slk-stamp.hit', { timeout: 10000 });
  await tv.waitForTimeout(2600);
  await shot(tv, 'slk-duo-reveal');
  // Endzustand (Review C10): Münzen geflogen, keine Plakette mehr doppelt im Punktefeld, nichts auf Text oder Stempel
  const bad = await settledOverlaps(tv, { text: '.rounds-reveal .slk-ans, .rounds-reveal .slk-tally', marks: '.rounds-reveal .slk-gain, .rounds-reveal .slk-stamp' });
  assert.ok(await tv.locator('.rounds-reveal').count(), 'noch in der Auflösung gemessen');
  assert.deepEqual(bad, []);
  assert.deepEqual(await tv.evaluate(() => [...document.querySelectorAll('.chip-gain, .fly-pt')].filter((el) => {
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && Number(cs.opacity) > 0.05;
  }).map((el) => el.className)), [], 'Punktefeld: keine Plakette oder Münze bleibt stehen');
  assert.equal(await chipScore(tv, 'Dora'), 10);
  assert.equal(await chipScore(tv, 'Emil'), 0);
  assert.ok(typeof funny === 'boolean');
  await emil.waitForSelector('text=abgelehnt', { timeout: 8000 });

  // Kategorie 2: Emil hat nichts → Dora hat nichts zu bewerten, nur Emil stimmt ab
  await dora.waitForSelector('text=Nichts abzustimmen', { timeout: 20000 });
  await rate(emil, { [`${L}due`]: true });
  await tv.waitForSelector('.rounds-reveal .slk-stamp.hit', { timeout: 20000 });
  await tv.waitForTimeout(3600);
  assert.equal(await chipScore(tv, 'Dora'), 30, 'Dora als Einzige gültig (Emil leer)');
  assert.deepEqual(errors, []);
  for (const p of [tv, dora, emil]) await p.context().close();
});
