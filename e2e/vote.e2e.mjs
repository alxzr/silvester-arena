// Abstimmung über das nächste Spiel: Leitung tippt „Abstimmen lassen“, alle wählen am Handy, die Mehrheit startet;
// Abbruch durch die Leitung und per Fernbedienung; jemand setzt mitten in der Abstimmung aus; Gleichstand → Los.
// Bildschirmfotos: e2e/shots/ (oder VOTE_SHOTS=/pfad) – TV 1280×720, Handy 390 px breit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, launch, openTv, openPhone, SHOTS, mixOptions } from './harness.mjs';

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

const SHOT_DIR = process.env.VOTE_SHOTS || SHOTS;
async function snap(page, name) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  // Einflug- und Stempel-Animationen abwarten (endlose wie der Puls zählen nicht)
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity), null, { timeout: 5000, polling: 100 }).catch(() => {});
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

/** TV in 1280×720 (so groß melden sich viele TV-WebViews) und Handys der Reihe nach. */
async function room(names, errors) {
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  await tv.setViewportSize({ width: 1280, height: 720 });
  await tv.addStyleTag({ content: '#debug, #perf-badge { display: none !important; }' }); // Fotos ohne Debug-Anzeige
  const phones = [];
  for (const n of names) phones.push(await openPhone(browser, server.base, n, errors));
  await tv.waitForSelector(`.slot.filled >> nth=${names.length - 1}`);
  await phones[0].waitForSelector('#vote-start');
  return { tv, phones };
}

/** Spiel-IDs der Zettel in der Reihenfolge am Handy. */
const choiceIds = (p) => p.locator('.vote-choice').evaluateAll((els) => els.map((e) => e.dataset.id));
const pick = (p, id) => p.click(`.vote-choice[data-id="${id}"]`);

test('Normale Abstimmung: die Mehrheit gewinnt und startet wie von der Leitung gewählt; Neuladen zeigt die eigene Wahl', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben', 'Maximilianus'], errors);
  t.after(() => Promise.all([tv, ...phones].map((p) => p.context().close().catch(() => {}))));
  const [anna, ben, max] = phones;
  // Gäste sehen den Knopf nicht
  assert.equal(await ben.locator('#vote-start').count(), 0);
  // Einladung neutral: keine feste Zahl an Spielen, keine „Mehrheit“
  assert.match(await anna.locator('#vote-start').innerText(), /Ihr wählt das nächste Spiel/);
  await anna.locator('#vote-start').scrollIntoViewIfNeeded();
  await snap(anna, 'vote-1-phone-leader-button');

  await anna.click('#vote-start');
  await tv.waitForSelector('.vote-screen.open .vt-card >> nth=2');
  await ben.waitForSelector('.vote-page .vote-choice >> nth=2');
  const ids = await choiceIds(ben);
  assert.equal(ids.length, 3);
  assert.deepEqual(await tv.locator('.vt-card').evaluateAll((els) => els.map((e) => e.dataset.id)), ids, 'TV und Handy zeigen dieselben drei');
  // Nur Spiele, die zu drei Leuten passen; Art und Dauer stehen dabei
  for (const f of await tv.locator('.vt-facts').allInnerTexts()) assert.match(f, /ca\. \d+ Min/);
  assert.match(await tv.locator('.vt-clock').innerText(), /1[0-5]/);

  await pick(ben, ids[0]);
  await tv.waitForSelector('.vt-voter.done');
  await pick(ben, ids[1]); // umentschieden
  await ben.waitForSelector(`.vote-choice.mine[data-id="${ids[1]}"]`);
  // Auswahl mit Haken und „Deine Wahl“ – nur an der eigenen Karte sichtbar
  assert.equal(await ben.locator('.vote-choice.mine .vc-mine').isVisible(), true);
  assert.deepEqual(await ben.locator('.vc-mine').evaluateAll((els) => els.filter((e) => getComputedStyle(e).visibility === 'visible').length), 1);
  // TV zeigt bis zur Auflösung nur, wer gewählt hat – keine Zwischenstände
  assert.equal(await tv.locator('.vt-count').count(), 0);
  await snap(ben, 'vote-2-phone-choice');
  await anna.waitForSelector('#vote-cancel');
  await snap(tv, 'vote-3-tv-open');

  // Ben lädt neu: sieht die Abstimmung wieder, mit seiner Wahl
  await ben.reload();
  await ben.waitForSelector(`.vote-choice.mine[data-id="${ids[1]}"]`);
  assert.equal(await tv.evaluate(() => window.__arenaVote.vote.votes.size), 1);

  await pick(max, ids[0]);
  await pick(anna, ids[1]);
  // Alle haben gewählt → sofort Ende, Sieger mit Stimmenzahl
  await tv.waitForSelector(`.vote-screen.reveal .vt-card.win[data-id="${ids[1]}"]`, { timeout: 3000 });
  assert.match(await tv.locator('.vt-card.win .vt-count').innerText(), /2 Stimmen/);
  assert.match(await tv.locator('.vt-head h1').innerText(), /meisten Stimmen/);
  assert.match(await tv.locator('.vt-why').innerText(), /2 von 3 Stimmen/);
  await snap(tv, 'vote-4-tv-result');
  await max.waitForSelector('.vote-page.reveal');
  // Handy: eigene Wahl bleibt nach der Auflösung erkennbar, keine Taste mehr (Stimme steht fest)
  await anna.waitForSelector('.vote-page.reveal');
  assert.match(await anna.locator(`.vote-choice[data-id="${ids[1]}"] .vc-tag`).innerText(), /Deine Wahl/);
  assert.equal(await anna.locator('.vote-page .foot button').count(), 0);

  await tv.waitForFunction((id) => window.__arena.game === id, ids[1], { timeout: 6000 });
  assert.deepEqual((await tv.evaluate(() => window.__arena.shellPlayers)).length, 3);
  assert.equal(await tv.evaluate(() => !!window.__arenaVote.vote), false);
  assert.deepEqual(errors, []);
});

test('Abbruch durch die Leitung und per Zurück auf der Fernbedienung → Lobby, kein Spiel', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben'], errors);
  t.after(() => Promise.all([tv, ...phones].map((p) => p.context().close().catch(() => {}))));
  const [anna, ben] = phones;
  await anna.click('#vote-start');
  await ben.waitForSelector('.vote-choice');
  const ids = await choiceIds(ben);
  await pick(ben, ids[0]);
  // Leitungswechsel mitten in der Wahl: Abbruch wandert mit, die Stimme bleibt änderbar
  const seatOf = (n) => tv.evaluate((name) => window.__arenaVote.room.players.find((p) => p.name === name).id, n);
  const lead = (id) => tv.evaluate((x) => { window.__arenaVote.room.leaderId = x; window.__arenaVote.syncAll(); }, id);
  await lead(await seatOf('Ben'));
  await ben.waitForSelector('#vote-cancel');
  await anna.waitForSelector('#vote-cancel', { state: 'detached' });
  await pick(ben, ids[1]);
  await ben.waitForSelector(`.vote-choice.mine[data-id="${ids[1]}"]`);
  await lead(await seatOf('Anna'));
  await anna.waitForSelector('#vote-cancel');
  await ben.waitForSelector('#vote-cancel', { state: 'detached' });
  await anna.click('#vote-cancel');
  await tv.waitForSelector('.vote-screen', { state: 'detached' });
  await tv.waitForSelector('#toast.show >> text=/Abstimmung abgebrochen/');
  await ben.waitForSelector('.wait-card');
  await anna.waitForSelector('#vote-start');
  // Die abgebrochene Uhr startet später nichts
  await tv.waitForTimeout(500);
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'lobby');

  // Fernbedienung: Zurück bricht ab, OK erklärt es nur
  await anna.click('#vote-start');
  await tv.waitForSelector('.vote-screen.open');
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('#toast.show >> text=/Zurück auf der Fernbedienung/');
  assert.equal(await tv.evaluate(() => !!window.__arenaVote.vote), true);
  await tv.keyboard.press('Escape');
  await tv.waitForSelector('.vote-screen', { state: 'detached' });
  await anna.waitForSelector('#vote-start');
  await ben.waitForSelector('.wait-card');
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'lobby');
  assert.equal(await tv.evaluate(() => window.__arena.game), null);
  assert.deepEqual(errors, []);
});

test('Ein Spieler setzt während der Abstimmung aus: seine Stimme zählt nicht mehr, es geht ohne ihn weiter', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben', 'Cem'], errors);
  t.after(() => Promise.all([tv, ...phones].map((p) => p.context().close().catch(() => {}))));
  const [anna, ben, cem] = phones;
  // Spiele für drei, aber nicht nur für drei: nach dem Aussetzen sind es zwei
  await anna.click('#vote-start');
  await cem.waitForSelector('.vote-choice');
  const ids = await choiceIds(cem);
  const fits2 = await tv.evaluate((list) => list.filter((id) => window.__arenaVote.games.find((g) => g.id === id).minPlayers <= 2), ids);
  assert.ok(fits2.length >= 1);
  const other = ids.find((id) => id !== fits2[0]);
  // Cem wählt zuerst, Anna auch – Ben fehlt noch
  await pick(cem, other);
  await pick(anna, fits2[0]);
  await tv.waitForFunction(() => window.__arenaVote.vote?.votes.size === 2);
  // Cem setzt aus: seine Stimme fällt weg, die Abstimmung wartet nur noch auf Ben
  await cem.click('#self-btn');
  await cem.click('.sheet >> text=Ich setze aus');
  await cem.waitForSelector('.away-page');
  await tv.waitForFunction(() => window.__arenaVote.vote?.votes.size === 1);
  await tv.waitForFunction(() => document.querySelectorAll('.vt-voter').length === 2);
  assert.equal(await tv.evaluate(() => window.__arenaVote.vote.phase), 'open');
  await pick(ben, fits2[0]);
  await tv.waitForSelector(`.vote-screen.reveal .vt-card.win[data-id="${fits2[0]}"]`, { timeout: 3000 });
  assert.match(await tv.locator(`.vt-card[data-id="${other}"] .vt-count`).innerText(), /^0 Stimmen/, 'Cems Stimme zählt nicht mehr');
  await tv.waitForFunction((id) => window.__arena.game === id, fits2[0], { timeout: 6000 });
  assert.deepEqual((await tv.evaluate(() => window.__arena.shellPlayers)).sort(), (await tv.evaluate(() => window.__arena.players.filter((p) => p.name !== 'Cem').map((p) => p.id))).sort(), 'nur Anna und Ben spielen');
  assert.deepEqual(errors, []);
});

test('Gleichstand: das Los entscheidet (am TV sichtbar); vom Ergebnis aus geht es ebenso', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben'], errors);
  t.after(() => Promise.all([tv, ...phones].map((p) => p.context().close().catch(() => {}))));
  const [anna, ben] = phones;
  await anna.click('#vote-start');
  await ben.waitForSelector('.vote-choice');
  const ids = await choiceIds(ben);
  await pick(anna, ids[0]);
  await pick(ben, ids[2]);
  await tv.waitForSelector('.vote-screen.reveal .vt-lot >> text=/Gleichstand – das Los entscheidet/');
  const win = await tv.locator('.vt-card.win').getAttribute('data-id');
  assert.ok([ids[0], ids[2]].includes(win));
  assert.match(await tv.locator('.vt-card.win .vt-stamp').innerText(), /Gezogen/i);
  await snap(tv, 'vote-5-tv-tie');
  await tv.waitForFunction((id) => window.__arena.game === id, win, { timeout: 6000 });

  // Ergebnis: Knopf in der Fußleiste der Leitung, Abstimmung führt über die Lobby
  await tv.evaluate(() => window.__arena.finishGame());
  await anna.waitForSelector('.result-phone #vote-start');
  assert.equal(await ben.locator('#vote-start').count(), 0);
  await anna.click('#vote-start');
  await tv.waitForSelector('.vote-screen.open');
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'lobby');
  // Musik folgt der Lobby (nicht mehr der Ergebnis-Tusch)
  await tv.waitForFunction(() => window.__arena.music.want === 'lobby', null, { timeout: 3000 });
  await anna.click('#vote-cancel');
  await anna.waitForSelector('.lobby-page #vote-start');
  assert.deepEqual(errors, []);
});

test('Party-Mix: abgewählte Spiele kommen nicht auf die Zettel, der Schalter Harmlos gilt für die Schärfe', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben', 'Cem'], errors);
  t.after(() => Promise.all([tv, ...phones].map((p) => p.context().close().catch(() => {}))));
  const [anna, ben] = phones;
  const keep = ['confess', 'whowould', 'estimate'];
  // Leitung wählt im Party-Mix alles bis auf drei Spiele ab und stellt den Ton auf „Harmlos“
  await mixOptions(anna);
  for (let i = 0; i < 30; i++) {
    const off = await anna.locator('.mix-chip.on').evaluateAll((els, k) => els.map((e) => e.dataset.id).filter((id) => !k.includes(id)), keep);
    if (!off.length) break;
    await anna.click(`.mix-chip[data-id="${off[0]}"]`);
    await anna.waitForSelector(`.mix-chip[data-id="${off[0]}"]:not(.on)`);
  }
  await anna.waitForFunction(() => /Im Mix · 3 von/.test(document.querySelector('.mix-label')?.textContent ?? ''));
  await anna.locator('.mix-card button', { hasText: 'Harmlos' }).click();
  await anna.click('#vote-start');
  await ben.waitForSelector('.vote-page .vote-choice >> nth=2');
  assert.deepEqual((await choiceIds(ben)).sort(), [...keep].sort(), 'nur, was im Mix angewählt ist');
  const opts = await tv.evaluate(() => window.__arenaVote.vote.options);
  assert.equal(opts.confess.spice, 'mild');
  assert.equal(opts.whowould.spice, 'mild');
  for (const id of ['confess', 'whowould']) {
    assert.match(await tv.locator(`.vt-card[data-id="${id}"] .vt-facts`).innerText(), /Harmlos/, `${id}: Schärfe am TV sichtbar`);
    assert.match(await ben.locator(`.vote-choice[data-id="${id}"]`).innerText(), /Harmlos/, `${id}: Schärfe am Handy sichtbar`);
  }
  await anna.click('#vote-cancel');
  await anna.waitForSelector('.lobby-page #vote-start');
  assert.deepEqual(errors, []);
});

/** Kontrast zweier CSS-Farben (rgb/rgba ohne Transparenz) nach WCAG. */
function contrast(a, b) {
  const lum = (c) => {
    const [r, g, bl] = c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

test('Knappe Höhe (390×780 und 360×640): Status als sichtbare Zeile, Aktionen frei, alle Karten erreichbar', async (t) => {
  const errors = [];
  const { tv, phones } = await room(['Anna', 'Ben', 'Cem', 'Maximilianus'], errors);
  t.after(() => Promise.all([tv, ...phones].map((p) => p.context().close().catch(() => {}))));
  const [anna, ben] = phones;
  await anna.click('#vote-start');
  for (const size of [{ width: 390, height: 780 }, { width: 360, height: 640 }]) {
    for (const p of [anna, ben]) await p.setViewportSize(size);
    await ben.waitForSelector('.vote-page.open .vote-choice >> nth=2');
    await anna.waitForSelector('#vote-cancel');
    const ids = await choiceIds(ben);
    for (const [p, leader] of [[anna, true], [ben, false]]) {
      await p.evaluate(() => { document.querySelector('.vote-page .page-body').scrollTop = 0; });
      // Statuszeile: Restzeit und „x von 4 gewählt“ ganz im sichtbaren Bereich, nicht unter dem Fuß
      const box = await p.evaluate(() => {
        const r = (s) => document.querySelector(s)?.getBoundingClientRect();
        const body = r('.vote-page .page-body');
        return { body: { top: body.top, bottom: body.bottom }, who: r('.vote-who .vw-n'), left: r('.vote-status .vote-left'), faces: document.querySelectorAll('.vote-who .vote-voter').length };
      });
      for (const k of ['who', 'left']) assert.ok(box[k].top >= box.body.top && box[k].bottom <= box.body.bottom, `${size.height}: ${k} sichtbar (${leader ? 'Leitung' : 'Gast'})`);
      assert.equal(box.faces, 4);
      assert.match(await p.locator('.vote-who .vw-n').innerText(), /von 4 gewählt/);
      // Gäste: kein Fuß; Leitung: nur „Abbrechen“, vollständig im Bild und nicht verdeckt
      if (leader) {
        const hit = await p.evaluate(() => {
          const b = document.querySelector('#vote-cancel').getBoundingClientRect();
          const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          return { ok: !!el?.closest('#vote-cancel'), bottom: b.bottom, h: b.height };
        });
        assert.ok(hit.ok && hit.bottom <= size.height && hit.h >= 44, `${size.height}: Abbrechen frei erreichbar`);
      } else {
        assert.equal(await p.locator('.vote-page .foot').isVisible(), false, 'Gast ohne Fuß');
      }
      // Jede Karte lässt sich in den sichtbaren Bereich scrollen und ist dort nicht verdeckt
      for (const id of ids) {
        const c = p.locator(`.vote-choice[data-id="${id}"]`);
        await c.scrollIntoViewIfNeeded();
        const free = await c.evaluate((el) => {
          const b = el.getBoundingClientRect();
          const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          return !!hit && el.contains(hit) && b.height >= 44;
        });
        assert.ok(free, `${size.height}: Karte ${id} erreichbar (${leader ? 'Leitung' : 'Gast'})`);
      }
    }
    // Wählen über die letzte Karte funktioniert; „Deine Wahl“ ist lesbar (≥ 4,5 : 1)
    const last = ids[size.height === 640 ? 1 : 2]; // je Größe eine andere Karte, damit die Wahl wirklich wechselt
    await pick(ben, last);
    await ben.waitForSelector(`.vote-choice.mine[data-id="${last}"] .vc-mine`);
    const [fg, bg] = await ben.locator('.vote-choice.mine .vc-mine').evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el.closest('.vote-choice')).backgroundColor]);
    assert.ok(contrast(fg, bg) >= 4.5, `Kontrast „Deine Wahl“ ${contrast(fg, bg).toFixed(1)}`);
    await tv.waitForFunction((id) => window.__arenaVote.vote.votes.get(window.__arenaVote.room.players.find((p) => p.name === 'Ben').id) === id, last);
  }
  await anna.click('#vote-cancel');
  await anna.waitForSelector('.lobby-page #vote-start');
  assert.deepEqual(errors, []);
});
