import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accuracyPoints, scoreRound } from '../web/games/estimate/logic.js';
import { QUESTIONS } from '../web/games/estimate/questions.js';

test('Genauigkeit: relativ und mit festen Toleranzen', () => {
  const q = { a: 100 };
  assert.equal(accuracyPoints(q, 104), 3);
  assert.equal(accuracyPoints(q, 88), 2);
  assert.equal(accuracyPoints(q, 129), 1);
  assert.equal(accuracyPoints(q, 200), 0);
  const y = { a: 1989, year: true, tol: [0, 2, 5] };
  assert.equal(accuracyPoints(y, 1989), 3);
  assert.equal(accuracyPoints(y, 1991), 2);
  assert.equal(accuracyPoints(y, 1984), 1);
  assert.equal(accuracyPoints(y, 1980), 0);
});

test('Am nächsten: logarithmisch (Faktor zählt), Gleichstand für beide', () => {
  const q = { a: 1000 };
  // 500 ist Faktor 2 daneben, 1900 nur Faktor 1,9 → 1900 gewinnt
  const r = scoreRound(q, { a: 500, b: 1900 });
  assert.equal(r.order[0].id, 'b');
  assert.equal(r.gains.b, 2);
  const tie = scoreRound(q, { a: 900, b: 900 });
  assert.ok(tie.order.every((o) => o.closest));
});

test('Allein spielen: kein Bonus fürs Nächste', () => {
  const r = scoreRound({ a: 50 }, { a: 50 });
  assert.equal(r.gains.a, 3);
});

test('Fragenkatalog ist sauber', () => {
  assert.ok(QUESTIONS.length >= 180, `nur ${QUESTIONS.length}`);
  assert.equal(new Set(QUESTIONS.map((q) => q.q)).size, QUESTIONS.length, 'doppelte Frage');
  for (const q of QUESTIONS) {
    assert.ok(q.q.endsWith('?'), q.q);
    assert.ok(Number.isFinite(q.a) && q.a >= 0, `Antwort muss ≥ 0 sein (Handy-Tastatur): ${q.q}`);
    assert.ok(q.year || q.u, `Einheit fehlt: ${q.q}`);
    if (q.year) assert.ok(Number.isInteger(q.a) && q.a <= 2100, q.q);
    if (q.tol) assert.ok(q.tol.length === 3 && q.tol[0] <= q.tol[1] && q.tol[1] <= q.tol[2], q.q);
    // Längen, die auf dem TV (70 px; Auflösung mit vier Spielern) und am 360-px-Handy passen –
    // geprüft in e2e/content-fit.e2e.mjs
    assert.ok(q.q.length <= 96, `Frage zu lang: ${q.q}`);
    assert.ok(!q.n || q.n.length <= 70, `Hinweis zu lang: ${q.n}`);
    assert.ok(!q.u || q.u.length <= 18, `Einheit zu lang: ${q.u}`);
    assert.ok(!/\u00c3|  /.test(q.q + (q.n ?? '')), `Kodierung/Leerzeichen: ${q.q}`);
  }
  // Kalender-, Sekt- und Schmelzpunkt-Fragen sind allgemein (kein s) – Silvester bleibt trotzdem gut bestückt
  assert.ok(QUESTIONS.filter((q) => q.s).length >= 15);
  // genug normale Fragen für viele Abende ohne Wiederholung
  assert.ok(QUESTIONS.filter((q) => !q.s).length >= 150);
  // Mischung: nicht nur Jahreszahlen
  assert.ok(QUESTIONS.filter((q) => q.year).length <= QUESTIONS.length / 3);
});

test('Kleine Zählfragen haben feste Toleranzen (sonst gibt es nur Volltreffer)', () => {
  for (const q of QUESTIONS) if (!q.year && Number.isInteger(q.a) && q.a <= 20) assert.ok(q.tol, q.q);
});

test('Alle tippen 0 bei einer Größenfrage → niemand „am nächsten“', async () => {
  const { scoreRound } = await import('../web/games/estimate/logic.js');
  const { gains, order } = scoreRound({ a: 384400 }, { a: 0, b: 0 });
  assert.ok(order.every((o) => !o.closest));
  assert.deepEqual(gains, { a: 0, b: 0 });
});

test('Zollstock: Fähnchen weit außerhalb, vier gleiche Tipps – nichts liegt übereinander', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const { default: def } = await import('../web/games/estimate/tv.js');
  const { game } = run(def, players(4));
  const place = (guesses) => {
    const order = guesses.map((g, i) => ({ id: `p${i + 1}`, guess: g, closest: false }));
    const html = game.ruler({ a: 8891, u: 'km' }, order);
    const labels = [...html.matchAll(/left:([\d.]+)px;bottom:(\d+)px/g)].map((m) => ({ x: Number(m[1]), bottom: Number(m[2]) }));
    assert.equal(labels.length, new Set(guesses).size);
    assert.equal((html.match(/class="avatar /g) ?? []).length, guesses.length);
    for (const [i, label] of labels.entries()) {
      assert.ok(label.x >= 68 && label.x <= 1340 - 68);
      if (i) assert.ok(label.x - labels[i - 1].x >= 135);
    }
    return labels;
  };
  place([42, 120, 300]);
  place([1e9, 5e9, 1e10, 9e11]);
  assert.equal(place([9000, 9000, 9000, 9000]).length, 1);
  assert.equal(new Set(place([8891, 8892, 8893, 8894]).map((f) => f.bottom)).size, 2);
});

test('Schätzen statt Wissensquiz: nur wenige Fragen geben volle Punkte allein für den exakten Wert', () => {
  const exact = QUESTIONS.filter((q) => !q.year && q.tol && q.tol[0] === 0);
  const plain = QUESTIONS.filter((q) => !q.year);
  assert.ok(exact.length <= plain.length * 0.1, `${exact.length} von ${plain.length}: ${exact.map((q) => q.q).join(' | ')}`);
  // sinngleiche Dubletten: gleiche Frage bis auf Satzzeichen/Groß-Klein
  const norm = (s) => s.toLowerCase().replace(/[^a-zäöüß0-9]/g, '');
  assert.equal(new Set(QUESTIONS.map((q) => norm(q.q))).size, QUESTIONS.length);
  // die Silvester-Saison hat genug eigenen Stoff (bis zu 3 je Partie)
  assert.ok(QUESTIONS.filter((q) => q.s).length >= 30);
});

test('Tipp 0 bringt bei positiven Größen keine Punkte (z. B. New York: 0 Uhr statt 6 Uhr)', async () => {
  const { accuracyPoints } = await import('../web/games/estimate/logic.js');
  const bad = QUESTIONS.filter((q) => !q.year && q.a > 0 && accuracyPoints(q, 0) > 0).map((q) => q.q);
  assert.deepEqual(bad, []);
  const ny = QUESTIONS.find((q) => q.q.includes('beginnt in New York'));
  assert.equal(accuracyPoints(ny, 6), 3);
  assert.equal(accuracyPoints(ny, 0), 0);
  assert.equal(accuracyPoints(ny, 10), 0);
});

test('Silvester-Fragen: keine Uhrzeit-Schablone, meist echtes Schätzen', () => {
  const sil = QUESTIONS.filter((q) => q.s);
  assert.ok(sil.length >= 30, `nur ${sil.length} Silvester-Fragen`);
  const clock = sil.filter((q) => /^Um wie viel Uhr/.test(q.q));
  assert.ok(clock.length <= 3, `${clock.length} Uhrzeit-Fragen`);
  // volle Punkte nur für den exakten Wert: höchstens ein Drittel
  const step = (q) => (q.year || Number.isInteger(q.a) ? 1 : 0.1);
  const exact = sil.filter((q) => (q.tol ? q.tol[0] : 0.05 * q.a) < step(q));
  assert.ok(exact.length <= sil.length / 3, `${exact.length} von ${sil.length} nur exakt: ${exact.map((q) => q.q).join(' | ')}`);
});

test('Zollstock gruppiert gleiche Tipps und trennt Messpunkte von den Etiketten', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const { default: estimate } = await import('../web/games/estimate/tv.js');
  const { game } = run(estimate, players(4));
  const result = (q, values) => game.score(q, Object.fromEntries(values.map((value, i) => [`p${i + 1}`, { value }])));
  const q = { q: 'Temperatur?', a: 232, u: '°C' };
  const { html, lines } = result(q, [232, 232, 300, 999999]);
  assert.equal((html.match(/class="est-flag best"/g) ?? []).length, 1);
  assert.equal((html.match(/class="est-faces"/g) ?? []).length, 3);
  assert.equal((html.match(/class="avatar /g) ?? []).length, 4);
  assert.match(html, /rows-2/);
  const anchors = [...html.matchAll(/<circle cx="([\d.]+)" cy="\d+" r="6"/g)].map((m) => Number(m[1]));
  assert.equal(anchors[0], 670);
  assert.ok(Math.abs(anchors[1] - (670 + 1340 * .44 * Math.log10(300 / 232) / Math.log10(999999 / 232))) < .001);
  assert.equal(lines.p3.rows[2][1], '68 °C zu hoch');
  assert.equal(result(q, [0]).lines.p1.rows[2][1], '232 °C zu niedrig');
  assert.equal(result({ ...q, a: 12, u: 'Uhr' }, [10.5]).lines.p1.rows[2][1], '1,5 Stunden');
  assert.equal(result({ ...q, a: 12, u: 'Uhr' }, [11]).lines.p1.rows[2][1], '1 Stunde');
});

test('Zeitplan: erst stehen alle Fähnchen, dann sucht der Zeiger, dann steht die Lösung', async () => {
  const { revealPlan, MARCH } = await import('../web/games/estimate/logic.js');
  for (const n of [1, 2, 3, 4]) {
    const plan = revealPlan(n);
    assert.equal(plan.march.length, n);
    assert.ok(plan.march[n - 1] + MARCH <= plan.solve + 1e-9 && plan.solve < plan.land && plan.land < plan.endAt);
    assert.ok(plan.endAt <= 4.4);
  }
  assert.ok(revealPlan(0).endAt < 2, 'ohne Tipps kurz');
});

test('Absurd ist nur, was meilenweit daneben liegt', async () => {
  const { absurd } = await import('../web/games/estimate/logic.js');
  assert.equal(absurd({ a: 504 }, 90000), true);
  assert.equal(absurd({ a: 504 }, 2000), false);
  assert.equal(absurd({ a: 504 }, 0), true);
  assert.equal(absurd({ a: 504 }, undefined), false);
  assert.equal(absurd({ a: 1969, year: true }, 1950), false);
});

test('TV: Marschfolge der Fähnchen richtet sich nach dem Platz, nicht danach, wer gut liegt oder zuerst getippt hat', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const { default: estimate } = await import('../web/games/estimate/tv.js');
  const { game } = run(estimate, players(4));
  const cues = (values, order) => JSON.stringify(game.score({ q: 'Strecke?', a: 504, u: 'km' }, Object.fromEntries(order.map((i) => [`p${i + 1}`, { value: values[i] }]))).cues.map(([ms, what]) => [ms, String(what)]));
  assert.equal(cues([300, 400, 700, 900], [0, 1, 2, 3]), cues([300, 400, 700, 900], [2, 0, 3, 1]));
});
