import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreVotes, revealPlan } from '../web/games/whowould/logic.js';
import { PROMPTS } from '../web/games/whowould/prompts.js';

const ids = ['a', 'b', 'c', 'd'];

test('Mehrheit: +2 für alle, die mit ihr stimmen; eindeutiger Sieger +1', () => {
  const r = scoreVotes({ a: 'b', b: 'b', c: 'b', d: 'a' }, ids);
  assert.deepEqual(r.top, ['b']);
  assert.equal(r.counts.b, 3);
  assert.equal(r.gains.a, 2);
  assert.equal(r.gains.b, 2 + 1);
  assert.equal(r.gains.c, 2);
  assert.equal(r.gains.d, undefined);
});

test('Gleichstand an der Spitze: +1 für alle, die mit einer der Spitzen stimmen, kein Ehrenpunkt', () => {
  const r = scoreVotes({ a: 'b', b: 'a', c: 'a', d: 'b' }, ids);
  assert.deepEqual(r.top, ['a', 'b']);
  assert.deepEqual(r.gains, { a: 1, b: 1, c: 1, d: 1 });
  assert.equal(r.honor, null);
});

test('Jeder tippt anders: keine Mehrheit, keine Punkte', () => {
  const r = scoreVotes({ a: 'b', b: 'c', c: 'a' }, ['a', 'b', 'c']);
  assert.deepEqual(r.top, []);
  assert.deepEqual(r.gains, {});
  assert.equal(r.total, 3);
});

test('Einzelstimme ist keine Mehrheit', () => {
  const r = scoreVotes({ a: 'b' }, ids);
  assert.deepEqual(r.top, []);
  assert.deepEqual(r.gains, {});
});

test('Selbststimme zählt nicht für den Ehrenpunkt', () => {
  const self = scoreVotes({ a: 'a', b: 'a', c: 'c' }, ['a', 'b', 'c']);
  assert.deepEqual(self.top, ['a']);
  assert.equal(self.honor, null);
  assert.equal(self.gains.a, 2);
  const others = scoreVotes({ a: 'b', b: 'c', c: 'b' }, ['a', 'b', 'c']);
  assert.equal(others.honor, 'b');
  assert.equal(others.gains.b, 1);
});

test('Geerbte Schlüssel wie „constructor“ sind keine Stimmen', () => {
  const r = scoreVotes({ a: 'constructor', b: 'toString' }, ids);
  assert.equal(r.total, 0);
});

test('Ungültige Stimmen zählen nicht, niemand gestimmt → keine Punkte', () => {
  const r = scoreVotes({ a: 'zzz' }, ids);
  assert.equal(r.total, 0);
  assert.deepEqual(r.top, []);
  assert.deepEqual(r.gains, {});
});

test('Satzkatalog ist sauber', () => {
  assert.ok(PROMPTS.length >= 200, `nur ${PROMPTS.length}`);
  assert.equal(new Set(PROMPTS.map((p) => p.t)).size, PROMPTS.length);
  // auch fast gleiche Sätze (nur Satzzeichen/Groß-Klein anders) sind Dubletten
  const norm = (t) => t.toLowerCase().replace(/[^a-zäöüß0-9]/g, '');
  assert.equal(new Set(PROMPTS.map((p) => norm(p.t))).size, PROMPTS.length);
  for (const p of PROMPTS) {
    assert.ok(p.t.startsWith('… ') && p.t.endsWith('?'), p.t);
    // TV: „Wer von uns würde am ehesten“ + Satz in 64 px, höchstens zwei Zeilen (e2e/content-fit.e2e.mjs)
    assert.ok(p.t.length <= 80, `zu lang: ${p.t}`);
    assert.ok(!/\s{2}|\u00c3/.test(p.t), p.t);
    for (const k of Object.keys(p)) assert.ok(['t', 's', 'spicy'].includes(k), `${k}: ${p.t}`);
  }
  assert.ok(PROMPTS.filter((p) => p.s).length >= 30);
  assert.ok(PROMPTS.filter((p) => p.s && !p.spicy).length >= 20, 'Silvester auch für „Harmlos“');
  assert.ok(PROMPTS.filter((p) => !p.spicy).length >= 150);
  assert.ok(PROMPTS.filter((p) => p.spicy).length >= 40);
});

test('Zeitplan: Stimmen fallen Ebene für Ebene, die letzte liegt bei der Spitze', () => {
  const plan = revealPlan({ a: 1, b: 3, c: 0, d: 0 }, ids);
  assert.deepEqual(plan.drops.map((d) => d.id), ['a', 'b', 'b', 'b']);
  assert.ok(plan.drops.every((d, i, all) => !i || d.at > all[i - 1].at));
  assert.ok(plan.sumAt > plan.drops[3].at && plan.late > plan.sumAt && plan.endAt > plan.late);
  assert.ok(plan.endAt <= 4.55, 'höchstens rund 1 s länger als früher');
  assert.deepEqual(revealPlan({ a: 0, b: 0, c: 0, d: 0 }, ids).drops, []);
});

test('TV: Auflösung verrät nur die Auszählung – egal, wer wen gewählt und wer zuerst abgestimmt hat', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/whowould/tv.js')).default;
  const { game } = run(def, players(4));
  const show = (votes) => {
    const r = game.score({ t: '… zuerst einschlafen?' }, Object.fromEntries(votes.map(([id, value], i) => [id, { value, at: i * 900 }])));
    return JSON.stringify([r.html, r.cues.map(([ms, what, ...args]) => [ms, String(what), args]), r.revealDelayMs]);
  };
  const a = show([['p1', 'p2'], ['p3', 'p2'], ['p4', 'p1'], ['p2', 'p1']]);
  assert.equal(show([['p2', 'p1'], ['p3', 'p1'], ['p4', 'p2'], ['p1', 'p2']]), a);
  const b = show([['p1', 'p2'], ['p2', 'p1'], ['p3', 'p2'], ['p4', 'p2']]);
  assert.equal(show([['p4', 'p2'], ['p3', 'p2'], ['p2', 'p1'], ['p1', 'p2']]), b);
  assert.match(b, /Eindeutig/);
  assert.match(show([['p1', 'p2'], ['p2', 'p2'], ['p3', 'p2'], ['p4', 'p2']]), /Einstimmig/);
  assert.match(a, /ww-tug/);
});
