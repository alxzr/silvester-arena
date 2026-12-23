// Avatar-Editor am Handy: Figur, Mensch und Malen gegen den echten TV – Auswahl, Speichern, nächster Abend, Zurück-Taste,
// Übernahme bei Spielstart und Bedienbarkeit auf kleinen und quer gehaltenen Handys.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, startGame } from './harness.mjs';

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

const ROOM = 'silvester-arena.room';
const avatarAtTv = (tv, name) => tv.evaluate(([key, n]) => JSON.parse(localStorage.getItem(key)).players.find((p) => p.name === n)?.avatar ?? null, [ROOM, name]);
const stored = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('sa.avatar')));
const kind = (p, v) => p.click(`.av-kind [data-v="${v}"]`);
const tab = (p, v) => p.click(`.av-subs [data-v="${v}"]`);
const tile = (p, v) => p.click(`.av-tile[data-v="${v}"]`);
async function open(p) {
  await p.click('.avatar-nudge, .av-btn');
  await p.waitForSelector('.av-page .av-kind');
}
/** „Fertig“ und warten, bis der TV die Auswahl gespeichert hat. */
async function finish(p, tv, name) {
  const old = JSON.stringify(await avatarAtTv(tv, name));
  await p.click('#save');
  await p.waitForSelector('.av-btn');
  for (let i = 0; i < 50 && JSON.stringify(await avatarAtTv(tv, name)) === old; i++) await p.waitForTimeout(50);
  return avatarAtTv(tv, name);
}
async function stroke(p, from, to) {
  const c = await p.locator('.av-ink').boundingBox();
  await p.mouse.move(c.x + c.width * from[0], c.y + c.height * from[1]);
  await p.mouse.down();
  await p.mouse.move(c.x + c.width * to[0], c.y + c.height * to[1], { steps: 6 });
  await p.mouse.up();
}
const tapBoard = async (p, x, y) => {
  const c = await p.locator('.av-ink').boundingBox();
  await p.mouse.click(c.x + c.width * x, c.y + c.height * y);
};
/** Kachel trägt ein Bild (nicht leer). */
const painted = (p, v) => p.waitForFunction((v) => {
  const c = document.querySelector(`.av-tile[data-v="${v}"] canvas`);
  return c && c.getContext('2d').getImageData(80, 120, 1, 1).data[3] > 0;
}, v);

test('Figur aussuchen: Teile, ausdrücklich gewählte Farbe, Fokus und aria-pressed, TV und nächster Abend', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  // Einstieg über das eigene Gesicht
  await anna.click('button.pchip.me');
  await painted(anna, 'fuchs');
  assert.equal(await anna.locator('.av-tile').count(), 24);
  // Fuchsorange ist nah an der Spielerfarbe: Wer es ausdrücklich wählt, bekommt genau das
  await tile(anna, 'fuchs');
  assert.equal(await anna.evaluate(() => document.activeElement.dataset.v), 'fuchs', 'Fokus bleibt auf der Kachel');
  assert.deepEqual(await anna.$$eval('.av-tile[aria-pressed="true"]', (els) => els.map((x) => x.dataset.v)), ['fuchs']);
  await tab(anna, 'color');
  await tile(anna, '0');
  await tab(anna, 'hat');
  await painted(anna, 'zylinder');
  await tile(anna, 'zylinder');
  await tab(anna, 'glasses');
  await tile(anna, 'herz');
  await tab(anna, 'look');
  await tile(anna, 'frech');
  assert.equal(await avatarAtTv(tv, 'Anna'), null, 'erst mit „Fertig“ an den TV');
  const FOX = { fig: { kind: 'figur', id: 'fuchs', color: 0, look: 'frech', hat: 'zylinder', glasses: 'herz' } };
  assert.deepEqual(await finish(anna, tv, 'Anna'), FOX);
  assert.ok(await anna.evaluate(() => document.activeElement.matches('.av-btn')), 'Fokus zurück auf der Zeile');
  await tv.waitForSelector('.slot .avatar[data-hat="zylinder"]');
  // Neuer Abend: gleiche Figur kommt von selbst mit
  await tv.evaluate((key) => localStorage.removeItem(key), ROOM);
  await tv.reload();
  await tv.waitForSelector('.slot .avatar[data-hat="zylinder"]', { timeout: 15000 });
  assert.deepEqual(await avatarAtTv(tv, 'Anna'), FOX);
  // Editor öffnet mit dem letzten Stand
  await open(anna);
  assert.equal(await anna.getAttribute('.av-tile[data-v="fuchs"]', 'aria-pressed'), 'true');
  // Würfeln ändert etwas, „Abbrechen“ verwirft es
  await anna.click('#dice');
  assert.equal(await anna.getAttribute('.av-tile[data-v="fuchs"]', 'aria-pressed'), 'false');
  await anna.click('#cancel');
  await anna.waitForSelector('.av-btn');
  assert.deepEqual(await avatarAtTv(tv, 'Anna'), FOX);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});

test('Mensch bemalen: Striche überstehen Reiterwechsel, Radierer und Rückgängig; Blatt und Figur getrennt; Kopf ragt am Handy heraus', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await open(ben);
  await kind(ben, 'mensch');
  await ben.click('.av-row [data-v="6"]'); // Haarfarbe Pink
  await tile(ben, 'iro');
  await tab(ben, 'skin');
  await tile(ben, '4');
  await tab(ben, 'beard');
  await tile(ben, 'voll');
  await kind(ben, 'malen');
  assert.equal(await ben.isDisabled('#undo'), true);
  await stroke(ben, [0.3, 0.4], [0.7, 0.45]);
  await stroke(ben, [0.3, 0.7], [0.7, 0.75]);
  await tab(ben, 'stickers');
  await ben.click('.av-stickers [data-v="star"]');
  await tapBoard(ben, 0.75, 0.25);
  // Radierer nimmt den getroffenen Strich ganz, Rückgängig holt ihn zurück
  await tab(ben, 'pen');
  await ben.click('#erase');
  await tapBoard(ben, 0.5, 0.425);
  await ben.click('#undo');
  await ben.click('#erase');
  // aufs leere Blatt und wieder zurück, dann noch durch die Reiter
  await ben.click('.av-base [data-v="blank"]');
  assert.equal((await ben.innerText('#save')).trim(), 'Figur nehmen');
  await stroke(ben, [0.2, 0.5], [0.8, 0.5]);
  await tab(ben, 'bg');
  await ben.click('.palette [data-v="7"]');
  await ben.click('.av-base [data-v="fig"]');
  await kind(ben, 'figur');
  await kind(ben, 'mensch');
  await kind(ben, 'malen');
  const av = await finish(ben, tv, 'Ben');
  assert.deepEqual(av.fig.human, { skin: 4, hair: 'iro', hc: 6, beard: 'voll' });
  assert.equal(av.strokes.length, 4, 'zwei Striche und der Stern (Fläche und Kontur)');
  assert.deepEqual(Object.keys(av.strokes[0]).sort(), ['c', 'p', 'w']);
  assert.equal((await stored(ben)).draft.strokes.length, 1, 'das leere Blatt ist gemerkt');
  // Handys: bemalte Figur als Bild samt Ring, der Kopf ragt über das Gesicht hinaus
  for (const p of [anna, ben]) {
    const img = p.locator('.pchip:has-text("Ben") .face.fig img.ring');
    await img.waitFor();
    const [i, f] = await Promise.all([img.boundingBox(), p.locator('.pchip:has-text("Ben") .face').boundingBox()]);
    assert.ok(i.y < f.y - f.height * 0.3, 'Bild beginnt über dem Ring');
  }
  // Leeres Blatt nehmen: bisheriges Format, Hintergrund bleibt
  await open(ben);
  await kind(ben, 'malen');
  await ben.click('.av-base [data-v="blank"]');
  const drawn = await finish(ben, tv, 'Ben');
  assert.deepEqual([drawn.strokes.length, drawn.bg, drawn.fig], [1, '#26305e', undefined]);
  // … und das nächste Öffnen landet wieder dort; die bemalte Figur ist auch noch da
  await open(ben);
  assert.equal(await ben.locator('.avatar-board.blank').count(), 1);
  assert.equal((await stored(ben)).draft.strokes.length, 4);
  await ben.click('#cancel');
  await ben.waitForSelector('.av-btn');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Alter Speicher (nur Striche), Zurück-Taste mit Rückfrage, Spielstart mitten im Aussuchen', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`${server.base}/`);
  await p.evaluate(() => localStorage.setItem('sa.avatar', JSON.stringify({ strokes: [{ c: '#1d1d24', w: 0.02, p: [0.2, 0.2, 0.8, 0.8] }, { c: '#fff', w: 0.03, p: [0.5, 0.5], e: 1 }], bg: '#d6efff' })));
  await p.reload();
  await p.fill('#name', 'Cleo');
  await p.click('#go');
  await p.waitForSelector('.av-btn');
  assert.equal((await avatarAtTv(tv, 'Cleo')).strokes.length, 2, 'altes Bild kommt mit');
  await open(p);
  assert.equal(await p.locator('.avatar-board.blank').count(), 1);
  assert.equal(await p.getAttribute('.av-kind [data-v="malen"]', 'aria-pressed'), 'true');
  // Zurück ohne Änderung schließt nur den Editor
  const url = p.url();
  const back = async () => {
    await p.waitForFunction(() => history.state?.saSheet > 0);
    await p.goBack({ waitUntil: 'commit', timeout: 3000 }).catch(() => null);
  };
  await back();
  await p.waitForSelector('.av-btn');
  assert.equal(p.url(), url);
  // Mit Gemaltem fragt es nach: abbrechen → Editor bleibt samt Strich
  await open(p);
  await stroke(p, [0.3, 0.3], [0.6, 0.7]);
  await back();
  await p.click('.modal button:text-is("Abbrechen")');
  assert.equal(await p.locator('.avatar-board.blank').count(), 1);
  // Beim Blättern in den Figuren startet das Spiel: das Gemalte ist gespeichert
  await kind(p, 'figur');
  await startGame(anna, 'Schätzeisen');
  await p.waitForSelector('.av-page', { state: 'detached', timeout: 10000 });
  assert.equal((await avatarAtTv(tv, 'Cleo')).strokes.length, 3);
  assert.equal((await stored(p)).strokes.length, 3);
  assert.deepEqual(errors, []);
  for (const x of [tv, anna, p]) await x.context().close();
});

for (const [w, h] of [[360, 640], [390, 780], [844, 390], [320, 568]]) {
  test(`Bedienbar auf ${w}×${h}: alles im Bild, Tippflächen ≥ 44 px, nichts überdeckt`, async () => {
    const errors = [];
    const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
    const p = await openPhone(browser, server.base, 'Dave', errors);
    await p.setViewportSize({ width: w, height: h });
    await open(p);
    const check = async (what) => {
      const bad = await p.evaluate(() => {
        const out = [];
        for (const b of document.querySelectorAll('.av-page button')) {
          if (!b.offsetParent) continue;
          const r = b.getBoundingClientRect();
          const name = b.getAttribute('aria-label') || b.textContent;
          if (r.width < 43.5 || r.height < 43.5) out.push(`${name} ${r.width}×${r.height}`);
          if (b.closest('.av-pane, .av-subs')) continue; // scrollen
          if (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`${name} außerhalb`);
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          if (!b.disabled && !b.contains(hit)) out.push(`${name} verdeckt von ${hit?.className}`);
        }
        const pane = document.querySelector('.av-pane');
        if (pane.clientHeight < 90) out.push(`Auswahl nur ${pane.clientHeight} px hoch`);
        if (pane.scrollWidth > pane.clientWidth + 1) out.push('Auswahl läuft seitlich über');
        return out;
      });
      assert.deepEqual(bad, [], what);
    };
    for (const [k, subs] of [['figur', ['id', 'color', 'look', 'hat', 'glasses']], ['mensch', ['hair', 'skin', 'beard', 'look', 'hat', 'glasses']], ['malen', ['pen', 'stickers']]]) {
      await kind(p, k);
      for (const s of subs) {
        await tab(p, s);
        await check(`${k}/${s}`);
      }
    }
    await p.click('.av-base [data-v="blank"]');
    for (const s of ['pen', 'stickers', 'bg']) {
      await tab(p, s);
      await check(`Blatt/${s}`);
    }
    assert.deepEqual(errors, []);
    for (const x of [tv, p]) await x.context().close();
  });
}
