import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, players } from './stub-game.mjs';

const games = {};
for (const name of ['estimate', 'fib', 'confess', 'emoji', 'whowould', 'timing', 'blei']) games[name] = (await import(`../web/games/${name}/tv.js`)).default;

test('Rundenspiele: Nachrichten von Nicht-Mitspielenden werden ignoriert (kein Absturz, keine Stimme)', () => {
  const values = { estimate: 42, fib: { pick: true, bet: 'sure' }, confess: { self: true, guess: 1 }, whowould: 'p1' };
  for (const name of ['estimate', 'fib', 'confess', 'emoji', 'whowould']) {
    const g = run(games[name], players(3));
    g.advance(3000); // Intro → Antwortphase
    assert.equal(g.game.phase, 'answer', name);
    const value = name === 'emoji' ? g.game.round.a : values[name];
    g.msg('p9-zuschauer', { action: 'answer', round: 0, value });
    assert.equal('p9-zuschauer' in g.game.answers, false, `${name}: fremde Antwort angenommen`);
    if (name === 'whowould') {
      g.msg('p1', { action: 'answer', round: 0, value: 'p2' });
      g.msg('p2', { action: 'answer', round: 0, value: 'p1' });
      g.msg('p3', { action: 'answer', round: 0, value: 'p3' });
    }
    g.advance(70000);
    assert.equal(g.error, null, `${name}: ${g.error}`);
    if (name === 'whowould') assert.deepEqual(g.game.scores, { p1: 0, p2: 0, p3: 0 }, '1:1:1 bleibt ohne Mehrheit');
  }
});

test('Stoppuhr: „gestartet“ von Fremden verlängert nichts; Bleigießen: fremde Entwürfe landen nicht im Stimmzettel', () => {
  const t = run(games.timing, players(2));
  t.advance(3000);
  assert.equal(t.game.phase, 'answer');
  const deadline = t.game.deadline;
  t.msg('p9', { action: 'started', round: 0 });
  assert.equal(t.game.running.has('p9'), false);
  assert.equal(t.game.deadline, deadline);

  const b = run(games.blei, players(3));
  b.advance(3000);
  assert.equal(b.game.round.kind, 'write');
  b.msg('p9', { action: 'draft', round: 0, value: 'Ein fremdes Schaf' });
  b.msg('p9', { action: 'answer', round: 0, value: 'Ein fremdes Schaf' });
  assert.equal('p9' in b.game.drafts, false);
  assert.equal('p9' in b.game.answers, false);
});
