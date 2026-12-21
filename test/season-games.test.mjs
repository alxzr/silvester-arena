// Spiele mit Silvester-Modus „Aus“ (ctx.season = false, ctx.seasonMode = 'off') und Review-D-Kleinkram –
// TV-Spiele im Stub laufen lassen (test/stub-game.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, players } from './stub-game.mjs';
import { SILVESTER_CATS, autoSilvesterChance } from '../web/games/slk/categories.js';
import { SILVESTER_WORDS } from '../web/games/draw/words.js';

const games = {};
for (const name of ['estimate', 'fib', 'confess', 'emoji', 'whowould', 'timing', 'blei', 'slk', 'draw', 'golf', 'tiel']) {
  games[name] = (await import(`../web/games/${name}/tv.js`)).default;
}
const OFF = { season: false, seasonMode: 'off' };
const SEASON = { season: true, seasonMode: 'auto' };

test('Modus „Aus“: keine Silvester-Runden in Schätzeisen, Emoji, Hand aufs Herz, Wer von uns, Flunkerfakten', () => {
  const opts = { estimate: { rounds: 12 }, emoji: { rounds: 15 }, confess: { rounds: 15 }, whowould: { rounds: 15 }, fib: { rounds: 16 } };
  for (const [name, o] of Object.entries(opts)) {
    for (let i = 0; i < 25; i++) {
      const g = run(games[name], players(2), o, { ctx: OFF });
      const sil = g.game.rounds.filter((r) => r.s === true || r.c === 'silvester');
      assert.deepEqual(sil, [], `${name}: Silvester-Runde bei Modus „Aus“`);
    }
  }
});

test('Saison: weiterhin Silvester-Runden', () => {
  const g = run(games.estimate, players(2), { rounds: 12 }, { ctx: SEASON });
  assert.ok(g.game.rounds.filter((r) => r.s).length >= 1);
});

test('Stadt, Land, Knall und Malen & Raten bei „Aus“: keine Silvester-Kategorien/-Begriffe', () => {
  const sil = new Set(SILVESTER_WORDS.split(/\s+/).filter(Boolean));
  for (let i = 0; i < 20; i++) {
    const s = run(games.slk, players(2), { rounds: 8 }, { ctx: OFF });
    const labels = s.game.games.flatMap((x) => x.cats.map((c) => c.label));
    assert.ok(labels.every((l) => !SILVESTER_CATS.has(l)), labels.join(' / '));
    const d = run(games.draw, players(2), { words: 'standard' }, { ctx: OFF });
    const words = (d.game.logic.words ?? d.game.logic.pool ?? []).map((w) => w.word);
    assert.ok(words.length > 100, 'Wortpool gefunden');
    assert.ok(words.every((w) => !sil.has(w)), 'Silvesterwort im Standardpool');
  }
});

test('Stadt, Land, Knall in der Saison: genau eine Silvester-Kategorie je Partie', () => {
  for (let i = 0; i < 30; i++) {
    const rounds = 3 + (i % 3);
    const s = run(games.slk, players(2), { rounds }, { ctx: SEASON });
    const labels = s.game.games.flatMap((x) => x.cats.map((c) => c.label));
    assert.equal(labels.length, rounds * 3);
    assert.equal(new Set(labels).size, labels.length, 'nichts doppelt');
    assert.equal(labels.filter((l) => SILVESTER_CATS.has(l)).length, 1, labels.join(' / '));
  }
  assert.ok(SILVESTER_CATS.size >= 15, `nur ${SILVESTER_CATS.size} Silvester-Kategorien`);
});

test('Stadt, Land, Knall außerhalb der Saison („Auto“): höchstens eine Silvester-Kategorie, nie häufiger als früher', () => {
  // Früher: 5 Silvester- unter 104 Party-Kategorien, je Runde zwei Party-Felder ohne Zurücklegen gezogen
  const before = (rounds) => {
    let none = 1;
    for (let i = 0; i < 2 * rounds; i++) none *= (99 - i) / (104 - i);
    return 1 - none;
  };
  for (let rounds = 1; rounds <= 8; rounds++) {
    const p = autoSilvesterChance(rounds);
    assert.ok(p > 0 && p <= before(rounds), `${rounds} Runden: ${p.toFixed(3)} > früher ${before(rounds).toFixed(3)}`);
  }
  const AUTO = { season: false, seasonMode: 'auto' };
  let withSil = 0;
  for (let i = 0; i < 150; i++) {
    const s = run(games.slk, players(2), { rounds: 5 }, { ctx: AUTO });
    const labels = s.game.games.flatMap((x) => x.cats.map((c) => c.label));
    assert.equal(labels.length, 15);
    assert.equal(new Set(labels).size, labels.length, 'nichts doppelt');
    const sil = labels.filter((l) => SILVESTER_CATS.has(l)).length;
    assert.ok(sil <= 1, `außerhalb der Saison ${sil} Silvester-Kategorien: ${labels.join(' / ')}`);
    withSil += sil;
  }
  // erwartet ≈ 39 % (58 von 150); Grenzen weit genug, dass der Zufall den Test nicht kippt
  assert.ok(withSil >= 25 && withSil <= 95, `${withSil} von 150 Partien mit Silvester-Kategorie`);
});

test('Stadt, Land, Knall bei „Aus“ und in der Saison: keine bzw. genau eine, auch mit nur einer Runde', () => {
  for (let i = 0; i < 40; i++) {
    const count = (ctx) => run(games.slk, players(2), { rounds: 1 }, { ctx }).game.games.flatMap((x) => x.cats.map((c) => c.label)).filter((l) => SILVESTER_CATS.has(l)).length;
    assert.equal(count(OFF), 0);
    assert.equal(count(SEASON), 1);
  }
});

test('Zeitgefühl: Countdown-Runde nur in der Saison mit Mitternacht', () => {
  const r = { mode: 'down', target: 5, visible: 0 };
  const off = run(games.timing, players(1), {}, { ctx: OFF }).game;
  assert.doesNotMatch(off.introHtml(r) + off.promptHtml(r), /Mitternacht|🎆/);
  assert.match(off.promptHtml(r), /tippe genau bei<\/div><div class="tm-goal"><b class="tnum">0<\/b>/);
  const on = run(games.timing, players(1), {}, { ctx: SEASON }).game;
  assert.match(on.introHtml(r) + on.promptHtml(r), /Countdown-Runde[\s\S]*Mitternacht/);
});

test('Minigolf und Bleigießen: neutrale Texte außerhalb der Saison', () => {
  const course = { name: 'Mitternachts-Finale', neutral: 'Finale bei Nacht' };
  assert.equal(run(games.golf, players(1), {}, { ctx: OFF }).game.courseName(course), 'Finale bei Nacht');
  assert.equal(run(games.golf, players(1), {}, { ctx: SEASON }).game.courseName(course), 'Mitternachts-Finale');
  const b = run(games.blei, players(3), {}, { ctx: OFF });
  b.advance(3000);
  assert.equal(b.game.round.kind, 'write');
  assert.match(b.game.promptHtml(b.game.round), /Zukunft\?/);
  const bs = run(games.blei, players(3), {}, { ctx: SEASON });
  bs.advance(3000);
  assert.match(bs.game.promptHtml(bs.game.round), /neues Jahr\?/);
});

test('Haubenalarm: Platz auf dem Handy nur unter Menschen – wie auf dem Ergebnisbildschirm (Review D Nr. 5)', () => {
  const t = run(games.tiel, players(1), { bots: 2 });
  const birds = t.game.logic.birds;
  assert.equal(birds.filter((b) => b.bot).length, 2);
  for (const b of birds) b.score = b.bot ? 20 : 1;
  t.game.stage = 'break';
  t.sent.length = 0;
  t.game.syncPlayer('p1');
  const text = t.sent.at(-1)[1].text;
  assert.match(text, /1 Korn – Platz 1$/, text);
});

test('Rundenspiele: „1 Punkt“ und „−1 Punkt“ in der Endwertung', () => {
  const g = run(games.fib, players(2), { rounds: 8 });
  g.game.scores = { p1: 1, p2: -1 };
  g.game.end();
  const labels = g.finished?.ranking.map((r) => r.scoreLabel) ?? [];
  assert.deepEqual(labels.sort(), ['1 Punkt', '−1 Punkt'].sort());
});
