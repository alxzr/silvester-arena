// Haubenalarm – Rückmeldungen (UI-Plan Paket 5 · tiel): Pfeif-Finale in gleicher Anordnung auf TV und
// Handy, vorgespielter Ton hebt seine Taste und öffnet den Schnabel (auch stumm, auch bei gleichem Ton
// hintereinander), beim Nachspielen keine Lösung sichtbar, vier gleichzeitige Eingaben; Handy-Steuerung
// mit Lenken + Springen, Loslassen außerhalb und Unterbrechung; Namensschilder weichen aus.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, startGame, leaderMenu } from './harness.mjs';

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

/** Mittelpunkte der vier Tasten in DOM-Reihenfolge */
const centers = (page, sel) => page.$$eval(sel, (els) => els.map((e) => {
  const r = e.getBoundingClientRect();
  return [r.left + r.width / 2, r.top + r.height / 2, Number(e.dataset.n)];
}));

/** 2 × 2 in der Reihenfolge 1 2 / 3 4 */
function assertGrid(c, where) {
  assert.deepEqual(c.map((x) => x[2]), [0, 1, 2, 3], `${where}: Reihenfolge`);
  const [a, b, d, e] = c;
  assert.ok(a[0] < b[0] && Math.abs(a[1] - b[1]) < 20, `${where}: 1 links neben 2`);
  assert.ok(d[1] > a[1] + 40 && Math.abs(d[0] - a[0]) < 20, `${where}: 3 unter 1`);
  assert.ok(e[1] > b[1] + 40 && Math.abs(e[0] - b[0]) < 20, `${where}: 4 unter 2`);
}

test('Pfeif-Finale: gleiche Anordnung, Ton hebt Taste und Schnabel, keine Lösung beim Nachspielen, vier gleichzeitig', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1', errors);
  const names = ['Anna', 'Ben', 'Cleo', 'Dave'];
  const phones = [];
  for (const n of names) phones.push(await openPhone(browser, server.base, n, errors));
  const [anna] = phones;
  await tv.waitForSelector('.slot.filled >> nth=3');
  await startGame(anna, 'Haubenalarm', ['60 s']);
  for (const p of phones) await p.waitForSelector('.tp-j', { timeout: 10000 });
  await leaderMenu(anna, 'Zug überspringen'); // „Los!“ sofort
  await tv.waitForFunction(() => globalThis.__tiel?.stage === 'play');
  await leaderMenu(anna, 'Zug überspringen'); // Hauptspiel beenden → Pause → Finale
  await tv.waitForFunction(() => globalThis.__tiel?.stage === 'break');
  await tv.evaluate(() => {
    const g = globalThis.__tiel;
    // stummer Fernseher: kein Ton, die Anzeige muss trotzdem im Takt bleiben
    g.ctx.sound = new Proxy({}, { get: () => () => {} });
    // erste Melodie mit gleichem Ton hintereinander: 2, 2, 0
    const seq = [0.6, 0.6, 0.1];
    let i = 0;
    Math.random = () => seq[i++ % seq.length];
  });
  await tv.waitForSelector('.tiel-finale:not([hidden]) .tf-pad >> nth=3', { timeout: 8000 });
  // Mitschnitt: jede gehobene Taste am TV samt Ton des Sängers, jede leuchtende Taste am Handy
  await tv.evaluate(() => {
    const g = globalThis.__tiel;
    globalThis.__lifts = [];
    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.target.classList.contains('on') && !(m.oldValue ?? '').includes('on')) {
          globalThis.__lifts.push([Number(m.target.dataset.n), g.singNote, g.ctx.now() - g.noteAt]);
        }
      }
    }).observe(document.querySelector('.tf-pads'), { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  });
  await anna.evaluate(() => {
    globalThis.__lit = [];
    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.target.classList?.contains('lit') && !(m.oldValue ?? '').includes('lit')) globalThis.__lit.push(Number(m.target.dataset.n));
      }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  });
  assertGrid(await centers(tv, '.tf-pad'), 'TV');
  for (const p of phones) await p.waitForSelector('.tw-pad:not([disabled])', { timeout: 15000 });
  const melody = (await anna.locator('.tiel-wh').getAttribute('data-melody')).split(',').map(Number);
  assert.deepEqual(melody, [2, 2, 0], 'Melodie mit wiederholtem Ton');
  assertGrid(await centers(anna, '.tw-pad'), 'Handy');

  const lifts = await tv.evaluate(() => globalThis.__lifts);
  assert.deepEqual(lifts.map((x) => x[0]), melody, `TV hebt jede Taste im Takt (auch den wiederholten Ton): ${JSON.stringify(lifts)}`);
  for (const [n, sung, ago] of lifts) {
    assert.equal(sung, n, 'Sänger pfeift denselben Ton, der gerade gehoben ist');
    assert.ok(ago >= 0 && ago < 100, `Schnabel öffnet mit der Taste (${ago} ms)`);
  }
  assert.deepEqual(await anna.evaluate(() => globalThis.__lit), melody, 'Handy leuchtet dieselben Tasten');

  // Nachspielphase: nichts markiert die Lösung
  assert.equal(await tv.locator('.tf-pad.on').count(), 0, 'TV: keine Taste hervorgehoben');
  for (const p of phones) assert.equal(await p.locator('.tw-pad.lit').count(), 0, 'Handy: keine Taste leuchtet vor der eigenen Eingabe');
  assert.equal(await tv.evaluate(() => globalThis.__tiel.stage), 'repeat');

  // Vier gleichzeitige Eingaben: drei richtig, Dave verpfeift sich
  await Promise.all(phones.map(async (p, i) => {
    const notes = i === 3 ? [(melody[0] + 1) % 4] : melody;
    for (const n of notes) await p.locator(`.tw-pad[data-n="${n}"]`).dispatchEvent('pointerdown');
  }));
  await tv.waitForFunction(() => document.querySelectorAll('.tf-row .ok').length === 3 && document.querySelectorAll('.tf-row .bad').length === 1, null, { timeout: 8000 });
  assert.equal(await tv.evaluate(() => globalThis.__tiel.stage), 'judge', 'alle haben geantwortet → sofort Auswertung');
  assert.deepEqual(errors, []);
  for (const p of [tv, ...phones]) await p.context().close();
});

test('Handy-Steuerung: lenken und springen gleichzeitig, Loslassen außerhalb, Unterbrechung', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1', errors);
  const solo = await openPhone(browser, server.base, 'Solo', errors);
  await tv.waitForSelector('.slot.filled');
  await startGame(solo, 'Haubenalarm', ['60 s', 'Keine']);
  await solo.waitForSelector('.tp-j', { timeout: 10000 });
  await tv.waitForFunction(() => globalThis.__tiel?.logic);
  const input = () => tv.evaluate(() => ({ ...globalThis.__tiel.logic.birds[0].input }));
  const until = (want) => tv.waitForFunction((w) => {
    const i = globalThis.__tiel.logic.birds[0].input;
    return Object.entries(w).every(([k, v]) => i[k] === v);
  }, want, { timeout: 4000 }).catch(async () => assert.fail(`Eingabe ${JSON.stringify(want)} kommt nicht an: ${JSON.stringify(await input())}`));

  const dirs = await solo.locator('.tp-dirs').boundingBox();
  const right = { clientX: dirs.x + dirs.width * 0.75, clientY: dirs.y + dirs.height * 0.8 };
  // Lenken und Springen gleichzeitig (zwei Finger)
  await solo.locator('.tp-dirs').dispatchEvent('pointerdown', { pointerId: 1, ...right });
  await solo.locator('.tp-j').dispatchEvent('pointerdown', { pointerId: 2, clientX: 0, clientY: 0 });
  await until({ r: true, l: false, j: true });
  // gehaltene Richtung: versenkt (Taste wandert Richtung Schatten)
  const held = await solo.waitForFunction(() => getComputedStyle(document.querySelector('.tp-r')).transform === 'matrix(1, 0, 0, 1, 2, 3)', null, { timeout: 2000 }).then(() => true, () => false);
  assert.ok(held, `gehaltene Taste versenkt: ${await solo.locator('.tp-r').evaluate((e) => getComputedStyle(e).transform)}`);
  // Finger rutscht weit aus dem Feld und wird dort losgelassen: Richtung aus, Sprung bleibt
  await solo.locator('.tp-dirs').dispatchEvent('pointermove', { pointerId: 1, clientX: right.clientX, clientY: dirs.y - 200 });
  await until({ r: false, l: false, j: true });
  await solo.locator('.tp-dirs').dispatchEvent('pointerup', { pointerId: 1, clientX: right.clientX, clientY: dirs.y - 200 });
  await solo.locator('.tp-j').dispatchEvent('pointerup', { pointerId: 2 });
  await until({ r: false, l: false, j: false });
  assert.equal(await solo.locator('.tp-btn.on').count(), 0, 'keine Taste bleibt gedrückt');
  // Unterbrechung (App in den Hintergrund) mitten im Halten: nichts klemmt
  await solo.locator('.tp-dirs').dispatchEvent('pointerdown', { pointerId: 3, ...right });
  await solo.locator('.tp-j').dispatchEvent('pointerdown', { pointerId: 4, clientX: 0, clientY: 0 });
  await until({ r: true, j: true });
  await solo.evaluate(() => dispatchEvent(new Event('blur')));
  await until({ r: false, l: false, j: false });
  // abgebrochene Berührung (pointercancel) beendet ebenfalls
  await solo.locator('.tp-dirs').dispatchEvent('pointerdown', { pointerId: 5, ...right });
  await until({ r: true });
  await solo.locator('.tp-dirs').dispatchEvent('pointercancel', { pointerId: 5 });
  await until({ r: false });

  // Symbole und „HÜPF“ unten am Daumen, Flatter-Hinweis klein darüber – auch auf kleinen Handys
  for (const [w, h] of [[390, 780], [360, 640], [320, 568]]) {
    await solo.setViewportSize({ width: w, height: h });
    const m = await solo.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const btn = box('.tp-r');
      const arrow = box('.tp-r .tp-arrow');
      const j = box('.tp-j');
      const jl = document.querySelector('.tp-jl');
      const hint = document.querySelector('.tp-hint');
      return {
        arrow: (arrow.top + arrow.height / 2 - btn.top) / btn.height,
        label: (jl.getBoundingClientRect().top + jl.getBoundingClientRect().height / 2 - j.top) / j.height,
        hintAbove: hint.getBoundingClientRect().bottom <= jl.getBoundingClientRect().top,
        sizes: [parseFloat(getComputedStyle(jl).fontSize), parseFloat(getComputedStyle(hint).fontSize)],
        fits: jl.getBoundingClientRect().left >= j.left && jl.getBoundingClientRect().right <= j.right,
        btnH: btn.height,
      };
    });
    assert.ok(m.arrow > 0.6, `${w}×${h}: Pfeil im unteren Drittel (${m.arrow.toFixed(2)})`);
    assert.ok(m.label > 0.6, `${w}×${h}: HÜPF im unteren Drittel (${m.label.toFixed(2)})`);
    assert.ok(m.hintAbove, `${w}×${h}: Hinweis über HÜPF`);
    assert.ok(m.sizes[0] >= 2 * m.sizes[1], `${w}×${h}: HÜPF deutlich größer als der Hinweis ${m.sizes}`);
    assert.ok(m.fits, `${w}×${h}: HÜPF passt in die Taste`);
    assert.ok(m.btnH >= 96, `${w}×${h}: große Trefferfläche bleibt (${m.btnH})`);
  }
  assert.deepEqual(errors, []);
  for (const p of [tv, solo]) await p.context().close();
});

test('Namensschilder: dicht beisammen seitlich/gestaffelt, ohne Überlappung, Körner bleiben frei', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1', errors);
  const names = ['Anna', 'Maximilianus', 'Cleo', 'Dave'];
  const phones = [];
  for (const n of names) phones.push(await openPhone(browser, server.base, n, errors));
  await tv.waitForSelector('.slot.filled >> nth=3');
  await startGame(phones[0], 'Haubenalarm', ['60 s', 'Voliere']);
  await tv.waitForFunction(() => globalThis.__tiel?.logic);
  const r = await tv.evaluate(() => {
    const g = globalThis.__tiel;
    const L = g.logic;
    L.items = [{ id: 1, kind: 'millet', x: 600, y: 240, landed: false }];
    const tags = g.logic.birds.map((b) => g.tags.get(g.look[b.id].name, g.look[b.id].color, 1, { size: 28 }));
    const out = [];
    // vier Vögel nebeneinander auf einer Stange, zweimal (zweites Mal mit gemerkter Stelle)
    for (let round = 0; round < 2; round++) {
      const placed = L.birds.map((b, i) => {
        Object.assign(b, { x: 540 + i * 40, y: 475 });
        const ps = g.pose.get(b.id) ?? { ground: true, landT: -1e9, ox: null, oy: null, spot: 0 };
        g.pose.set(b.id, ps);
        return { tag: tags[i], x: b.x, y: b.y - 199, a: 1, b, ps };
      });
      g.placeTags(placed, 1, true);
      out.push(placed.map((s) => ({ x: s.x, y: s.y, w: s.tag.w - 17, h: s.tag.ay - 12, bx: s.b.x })));
    }
    return out;
  });
  for (const placed of r) {
    for (let i = 0; i < placed.length; i++) {
      const a = placed[i];
      const A = [a.x - a.w / 2, a.y - a.h, a.x + a.w / 2, a.y];
      assert.ok(!(600 > A[0] - 10 && 600 < A[2] + 10 && 240 > A[1] - 20 && 240 < A[3] + 20), `Schild ${i} verdeckt das Korn: ${JSON.stringify(A)}`);
      assert.ok(Math.abs(a.x - a.bx) < 260, `Schild ${i} bleibt in der Nähe seines Vogels`);
      for (let j = 0; j < i; j++) {
        const b = placed[j];
        const B = [b.x - b.w / 2, b.y - b.h, b.x + b.w / 2, b.y];
        const hit = A[0] < B[2] && B[0] < A[2] && A[1] < B[3] && B[1] < A[3];
        assert.ok(!hit, `Schilder ${i} und ${j} überlappen: ${JSON.stringify([A, B])}`);
      }
    }
  }
  assert.deepEqual(r[0], r[1], 'gleiche Lage → gleiche Schildstellen (kein Springen)');
  assert.deepEqual(errors, []);
  for (const p of [tv, ...phones]) await p.context().close();
});
