// Bleigießen: drei Handys deuten eine Figur, stimmen ab, der TV löst mit Autor:innen auf.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame, leaderMenu, settledOverlaps } from './harness.mjs';

const D3 = process.env.E2E_GL === '1' ? '&blei=3d' : ''; // E2E_GL=1: dieselben Prüfungen mit der 3D-Bühne dahinter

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

async function checkClearance(tv, min = 32) {
  const gap = await tv.evaluate(() => {
    const status = document.querySelector('.rounds-status').getBoundingClientRect();
    const bottom = Math.max(...[...document.querySelectorAll('.blei-res, .blei-fig > *')].map((e) => e.getBoundingClientRect().bottom));
    return (status.top - bottom) * 1920 / document.querySelector('.rounds').getBoundingClientRect().width;
  });
  assert.ok(gap >= min, `Abstand zur Rampe inklusive Schatten: ${gap}px`);
}

test('Bleigießen: deuten, abstimmen (nicht für sich selbst), Auflösung', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, `?season=off${D3}`, errors);
  const phones = [
    await openPhone(browser, server.base, 'Anna', errors),
    await openPhone(browser, server.base, 'Ben', errors),
    await openPhone(browser, server.base, 'Cleo', errors),
  ];
  await tv.waitForSelector('.slot.filled >> nth=2');
  await startGame(phones[0], 'Bleigießen');
  await tv.waitForSelector('.blei-pour', { timeout: 10000, state: 'attached' });
  await tv.waitForTimeout(1700);
  await shot(tv, 'blei-1-pour');
  const texts = ['Ein Dackel auf Diät – weniger Chips im neuen Jahr', 'Ein Hirsch mit Hexenschuss – endlich Yoga', 'Eine Gans mit Sonnenbrille – Urlaub!'];
  for (const [i, p] of phones.entries()) {
    await p.waitForSelector('.blei-phone textarea', { timeout: 10000 });
    await p.fill('.blei-phone textarea', texts[i]);
  }
  await tv.waitForSelector('.blei-write');
  await shot(tv, 'blei-2-write');
  await shot(phones[1], 'blei-phone-write');
  for (const p of phones) await p.click('.blei-phone #s');
  // Abstimmung: jeder sieht 3 Optionen (4 minus die eigene)
  for (const p of phones) await p.waitForSelector('.kit-choice', { timeout: 10000 });
  await tv.waitForSelector('.blei-vote');
  await shot(tv, 'blei-3-vote');
  await shot(phones[0], 'blei-phone-vote');
  for (const [i, p] of phones.entries()) {
    const labels = await p.locator('.kit-choice').allTextContents();
    assert.equal(labels.length, 3, `${i}: ${labels}`);
    assert.ok(!labels.some((l) => l.includes(texts[i])), 'eigene Deutung nicht wählbar');
  }
  // Anna und Ben stimmen für Cleos Gans, Cleo für den Dackel
  await phones[0].click(`.kit-choice:has-text("Gans")`);
  await phones[1].click(`.kit-choice:has-text("Gans")`);
  await phones[2].click(`.kit-choice:has-text("Dackel")`);
  await tv.waitForSelector('.blei-res.top', { timeout: 10000 });
  await tv.waitForTimeout(3500);
  await shot(tv, 'blei-4-reveal');
  const top = await tv.locator('.blei-res.top').textContent();
  assert.ok(top.includes('Gans') && top.includes('Cleo'), top);
  await phones[2].waitForSelector('text=Stimmen', { timeout: 8000 });
  await shot(phones[2], 'blei-phone-result');
  assert.deepEqual(errors, []);
  for (const p of [tv, ...phones]) await p.context().close();
});

test('Bleigießen: nicht abgeschickter Entwurf zählt beim Überspringen', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, `?season=off${D3}`, errors);
  const dora = await openPhone(browser, server.base, 'Dora', errors);
  const emil = await openPhone(browser, server.base, 'Emil', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(dora, 'Bleigießen');
  for (const p of [dora, emil]) await p.waitForSelector('.blei-phone textarea', { timeout: 10000 });
  await dora.fill('.blei-phone textarea', 'Ein Seepferdchen – Schwimmkurs!');
  await dora.click('.blei-phone #s');
  await emil.fill('.blei-phone textarea', 'Ein Kaktus mit Hut – Karriere');
  await emil.waitForTimeout(1000); // Entwurf geht nach 600 ms raus
  await leaderMenu(dora, 'Zug überspringen');
  await dora.waitForSelector('.kit-choice', { timeout: 10000 });
  const labels = await dora.locator('.kit-choice').allTextContents();
  assert.ok(labels.some((l) => l.includes('Kaktus')), labels.join(' | '));
  assert.deepEqual(errors, []);
  for (const p of [tv, dora, emil]) await p.context().close();
});

test('Bleigießen: Auflösung mit 4 Leuten und langen Deutungen – Endzustand ohne Münzen oder Stempel auf Text', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, `?season=off${D3}`, errors);
  const names = ['Anna', 'Ben', 'Cleo', 'Dora'];
  const phones = [];
  for (const n of names) phones.push(await openPhone(browser, server.base, n, errors));
  t.after(() => Promise.all([tv, ...phones].map((p) => p.context().close().catch(() => {}))));
  await tv.waitForSelector('.slot.filled >> nth=3');
  await startGame(phones[0], 'Bleigießen');
  // 90 Zeichen (Höchstlänge), mit langen Wörtern – so viel Text wie möglich in jeder Zeile
  const texts = [
    'Ein Dackel auf Diät, der heimlich Chips unter dem Sofa versteckt – weniger Snacks im Jahr!!',
    'Ein Hirsch mit Hexenschuss, der endlich mit Yoga anfängt und dabei laut Schlager mitsingt.',
    'Eine Gans mit Sonnenbrille auf dem Weg in den Urlaub – endlich Strand, Sonne und Eiscreme!',
    'Ein Feuerwerkskörper mit Lampenfieber: will gar nicht hoch hinaus, nur ein bisschen glühen',
  ].map((s) => s.slice(0, 90));
  for (const [i, p] of phones.entries()) {
    await p.waitForSelector('.blei-phone textarea', { timeout: 10000 });
    await p.fill('.blei-phone textarea', texts[i]);
    await p.click('.blei-phone #s');
  }
  // Alle (auch die Königsstimme des Figur-Besitzers) für dieselbe fremde Deutung, deren Autor für eine andere:
  // viele Stimm-Pins samt Krone, zwei Volltreffer-„+1“ und der Stempel auf einem Zettel
  for (const p of phones) await p.waitForSelector('.kit-choice', { timeout: 10000 });
  const forText = await tv.locator('.blei-for').textContent();
  const owner = names.findIndex((n) => forText.trim().startsWith(n));
  assert.ok(owner >= 0, forText);
  const target = (owner + 1) % 4;
  const keyword = (i) => texts[i].split(' ').slice(1, 3).join(' '); // „Dackel auf“, „Hirsch mit“ …
  for (const [i, p] of phones.entries()) await p.click(`.kit-choice:has-text("${keyword(i === target ? (target + 1) % 4 : target)}")`);
  await tv.waitForSelector('.blei-res.top', { timeout: 10000 });
  const bad = await settledOverlaps(tv, { text: '.blei-res .t, .blei-head, .blei-fooled span', marks: '.blei-res .gain, .blei-best, .blei-plus', pins: '.blei-res .vdot' });
  await checkClearance(tv);
  await shot(tv, 'blei-5-reveal-4-long');
  assert.deepEqual(bad, []);
  assert.equal(await tv.locator('.blei-plus').count(), 2, 'Volltreffer-„+1“ an zwei Stimm-Pins');
  assert.deepEqual(errors, []);
});

test('Bleigießen zu zweit: drei Zettel, „Welche ist echt?“, Wertung (TV 1280×720, Handy 390 px)', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, `?season=off${D3}`, errors);
  await tv.setViewportSize({ width: 1280, height: 720 });
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  t.after(() => Promise.all([tv, anna, ben].map((p) => p.context().close().catch(() => {}))));
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Bleigießen');
  const texts = { anna: 'Ein Igel im Schlafsack – endlich ausschlafen', ben: 'Eine Trompete mit Schnupfen – leiser feiern' };
  for (const p of [anna, ben]) await p.waitForSelector('.blei-phone textarea', { timeout: 10000 });
  // Zu zweit sagen TV und Handy beim Deuten, dass Tarnen Punkte bringt
  assert.match(await anna.locator('.blei-tip').innerText(), /fürs Orakel hält/);
  await tv.waitForSelector('.blei-write');
  assert.match(await tv.locator('.blei-paper').innerText(), /fürs Orakel hält/);
  await anna.fill('.blei-phone textarea', texts.anna);
  await ben.fill('.blei-phone textarea', texts.ben);
  assert.equal(await anna.locator('.blei-phone-fig').evaluate((el) => getComputedStyle(el).touchAction), 'pan-y');
  await shot(anna, 'blei-duo-phone-write');
  await anna.click('.blei-phone #s');
  await ben.click('.blei-phone #s');
  // Abstimmung: drei Zettel (Gegenüber + zwei vom Orakel), die eigene Deutung fehlt
  for (const p of [anna, ben]) await p.waitForSelector('.kit-choice', { timeout: 10000 });
  await tv.waitForSelector('.blei-vote');
  assert.equal(await tv.locator('.blei-opt').count(), 4, 'am TV alle vier Zettel');
  assert.match(await tv.locator('.blei-ask').innerText(), /Welche Deutung ist echt\?/);
  assert.match(await tv.locator('.blei-hint').innerText(), /nicht abgestimmt/);
  for (const [p, mine, mate] of [[anna, texts.anna, 'Ben'], [ben, texts.ben, 'Anna']]) {
    const labels = await p.locator('.kit-choice').allTextContents();
    assert.equal(labels.length, 3, labels.join(' | '));
    assert.ok(!labels.some((l) => l.includes(mine)), 'eigene Deutung nicht wählbar');
    assert.match(await p.locator('.kit-q').innerText(), new RegExp(`Welche Deutung ist von ${mate}\\?`));
  }
  await tv.waitForTimeout(1200);
  await shot(tv, 'blei-duo-tv-vote');
  await shot(ben, 'blei-duo-phone-vote');
  // Anna findet Bens Trompete, Ben fällt aufs Orakel rein → Anna bekommt beide Stimmen (3 + 2), Ben nichts
  await anna.click('.kit-choice:has-text("Trompete")');
  const benPick = (await ben.locator('.kit-choice').allTextContents()).findIndex((l) => !l.includes('Igel'));
  await ben.locator('.kit-choice').nth(benPick).click();
  await tv.waitForSelector('.blei-reveal', { timeout: 10000 });
  await tv.waitForFunction(() => /durchschaut/.test(document.querySelector('.blei-head')?.textContent ?? ''), null, { timeout: 8000 });
  await anna.waitForSelector('text=Richtig erkannt', { timeout: 10000 });
  await tv.waitForTimeout(1500);
  await checkClearance(tv);
  assert.equal(await tv.locator('.blei-au.oracle').count(), 2);
  assert.equal(await tv.locator('.blei-res .who').count(), 4);
  await shot(tv, 'blei-duo-tv-reveal');
  await shot(anna, 'blei-duo-phone-result');
  const annaText = await anna.locator('body').innerText();
  assert.match(annaText, /\+5/, 'Anna: gefunden + gut getarnt = 5');
  assert.match(annaText, /gut getarnt/);
  await ben.waitForSelector('text=reingefallen', { timeout: 8000 });
  assert.match(await tv.locator('.blei-reveal').innerText(), /Aufs Orakel reingefallen/);
  assert.deepEqual(errors, []);
});

test('Bleigießen zu zweit mit 90 Zeichen und langen Namen: Tastatur, fehlende Eingabe, Pause, Auflösung mit Etiketten (UI-Plan 4A)', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, `?season=off${D3}`, errors);
  const names = ['Wilhelmine W', 'Maximilian M'];
  const anna = await openPhone(browser, server.base, names[0], errors);
  const ben = await openPhone(browser, server.base, names[1], errors);
  t.after(() => Promise.all([tv, anna, ben].map((p) => p.context().close().catch(() => {}))));
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Bleigießen');
  for (const p of [anna, ben]) await p.waitForSelector('.blei-phone textarea', { timeout: 10000 });
  const pad = (s) => (s + ' ' + 'x'.repeat(90)).slice(0, 90);
  const texts = [pad('Ein Walross mit Wanderschuhen, das unbedingt auf den Brocken will – mehr Bewegung im Jahr'), pad('Ein Wohnwagen mit Flügeln, der jeden Morgen woanders aufwacht – endlich weg vom Alltag ja')];
  assert.equal(texts[0].length, 90);

  // Handy 360×640: fehlende Eingabe zeigt Symbol und Text, Fokus bleibt im Feld
  await anna.setViewportSize({ width: 360, height: 640 });
  const big = (await anna.locator('.blei-phone-fig').boundingBox()).width;
  await anna.click('.blei-phone #s');
  await anna.waitForSelector('.blei-err:not([hidden])');
  assert.match(await anna.locator('.blei-err').innerText(), /mindestens 3 Zeichen/);
  assert.equal(await anna.locator('textarea').evaluate((el) => el === document.activeElement), true);
  // Tastatur offen (Fokus + kleiner Sichtbereich): Figur kompakter, Frage, Feld und Zähler bleiben sichtbar, Drehen geht weiter
  await anna.setViewportSize({ width: 360, height: 360 });
  await anna.fill('.blei-phone textarea', texts[0]);
  await anna.waitForTimeout(300);
  assert.equal(await anna.locator('.blei-err').isHidden(), true, 'Fehler verschwindet beim Tippen');
  const fig = await anna.locator('.blei-phone-fig').boundingBox();
  assert.ok(fig.width < big, `Figur kompakter: ${fig.width} < ${big}`);
  assert.equal(await anna.locator('.blei-phone-fig').evaluate((el) => getComputedStyle(el).touchAction), 'pan-y');
  await shot(anna, 'blei-duo-phone-keyboard');
  const geo = await anna.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    return { fig: r('.blei-phone-fig'), q: r('.kit-prompt'), note: r('.blei-note'), count: r('.blei-count'), send: r('.kit-send'), head: r('.kit').top };
  });
  assert.ok(geo.fig.right <= geo.q.left, 'Figur rückt neben die Frage');
  assert.ok(geo.q.top >= geo.head - 1 && geo.q.bottom <= geo.note.top + 1, `Frage sichtbar über dem Feld: ${JSON.stringify(geo)}`);
  assert.ok(geo.count.bottom <= geo.note.bottom && geo.count.top >= geo.note.top, 'Zähler im Feld');
  assert.ok(geo.note.bottom <= geo.send.top, `Feld nicht unter dem Abgabeknopf: ${geo.note.bottom} > ${geo.send.top}`);
  assert.equal(await anna.locator('#n').innerText(), '90');
  await anna.setViewportSize({ width: 360, height: 640 });

  // Pause und Rückkehr: der Entwurf bleibt, danach abschicken
  await leaderMenu(anna, 'Pause');
  await tv.waitForSelector('#pause:not([hidden])');
  await leaderMenu(anna, 'Weiter');
  await tv.waitForSelector('#pause', { state: 'hidden' });
  await anna.waitForSelector('.blei-phone textarea');
  assert.equal(await anna.locator('.blei-phone textarea').inputValue(), texts[0]);
  await anna.click('.blei-phone #s');
  await ben.fill('.blei-phone textarea', texts[1]);
  await ben.click('.blei-phone #s');

  for (const p of [anna, ben]) await p.waitForSelector('.kit-choice', { timeout: 10000 });
  await tv.waitForSelector('.blei-vote');
  await tv.waitForTimeout(1200);
  await assertNoOverflow(tv, '.blei-opt .t');
  await shot(tv, 'blei-duo-long-tv-vote');
  // Vor der Auflösung: keine Etiketten am TV
  assert.equal(await tv.locator('.blei-au').count(), 0);
  // Wilhelmine findet Maximilians Deutung, Maximilian fällt aufs Orakel rein
  await anna.click('.kit-choice:has-text("Wohnwagen")');
  const pick = (await ben.locator('.kit-choice').allTextContents()).findIndex((l) => !l.includes('Walross'));
  await ben.locator('.kit-choice').nth(pick).click();
  await tv.waitForSelector('.blei-reveal', { timeout: 10000 });
  await tv.waitForTimeout(4500);
  // Szenenwechsel: aus „Welche ist echt?“ wird die Auflösung
  assert.equal(await tv.locator('.blei-solved').innerText(), 'Echte Deutung gefunden');
  assert.equal(await tv.locator('.blei-au.oracle').count(), 2, 'zwei Orakel-Etiketten');
  for (const n of names) assert.equal(await tv.locator(`.blei-au .nm:text-is("${n}")`).count(), 1, `Etikett ${n}`);
  // Punkte stehen am Etikett der Person, die sie bekommt
  const gainRow = tv.locator('.blei-res', { has: tv.locator('.gain') });
  assert.equal(await gainRow.count(), 1);
  assert.equal(await gainRow.locator('.who .nm').innerText(), names[0]);
  assert.match(await gainRow.locator('.t').innerText(), /Walross/);
  for (const size of [[1920, 1080], [1280, 720]]) {
    await tv.setViewportSize({ width: size[0], height: size[1] });
    await tv.waitForTimeout(400);
    await checkClearance(tv);
    await assertNoOverflow(tv, '.blei-res .t, .blei-au .nm, .blei-head, .blei-fooled span');
    const bad = await settledOverlaps(tv, { text: '.blei-res .t, .blei-head, .blei-fooled span, .blei-au', marks: '.blei-res .gain, .blei-best, .blei-plus', pins: '.blei-res .vdot' });
    assert.deepEqual(bad, [], `Überlappungen bei ${size[0]}`);
    await shot(tv, `blei-duo-long-tv-reveal-${size[0]}`);
  }
  assert.deepEqual(errors, []);
});

/** Kein Text läuft aus seinem Kasten (Breite oder Höhe). */
async function assertNoOverflow(tv, sel) {
  const out = await tv.evaluate((sel) => [...document.querySelectorAll(sel)]
    .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 6) // Ober- und Unterlängen dürfen über die Zeilenhöhe
    .map((el) => `${el.textContent.slice(0, 20)} ${el.scrollWidth}/${el.clientWidth} ${el.scrollHeight}/${el.clientHeight}`), sel);
  assert.deepEqual(out, []);
}
