import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, players } from './stub-game.mjs';

const estimate = (await import('../web/games/estimate/tv.js')).default;

/** Letzte Warte-Karte („Antwort ist drin“) an id: { name: fertig? } */
function lastWho(g, id) {
  const v = g.sent.filter(([to, d]) => to === id && d.view === 'kit.wait' && d.kind === 'sent').at(-1)?.[1];
  return v ? Object.fromEntries(v.who.map((w) => [w.name, w.done])) : null;
}

test('Warte-Karte: Verbindungsverlust und Rückkehr erreichen die Handys, die schon abgegeben haben', () => {
  const online = new Set(['p1', 'p2', 'p3']);
  const g = run(estimate, players(3), {}, { connected: (id) => online.has(id) });
  g.advance(3000);
  assert.equal(g.game.phase, 'answer');
  g.msg('p1', { action: 'answer', round: 0, value: 42 });
  assert.deepEqual(lastWho(g, 'p1'), { Anna: true, Ben: false, Cem: false });

  // Ben fällt aus → Anna sieht ihn nicht mehr als „tippt noch“
  online.delete('p2');
  g.game.onPlayerLeft('p2');
  assert.deepEqual(lastWho(g, 'p1'), { Anna: true, Cem: false });

  // Cem gibt ab → alle Verbliebenen fertig, Runde schließt
  g.msg('p3', { action: 'answer', round: 0, value: 50 });
  assert.equal(g.game.phase, 'closing');

  // Ben kommt zurück → zurück in die Antwortphase, Anna und Cem sehen ihn wieder als offen
  online.add('p2');
  g.game.onPlayerReturned('p2');
  assert.equal(g.game.phase, 'answer');
  assert.deepEqual(lastWho(g, 'p1'), { Anna: true, Ben: false, Cem: true });
  assert.deepEqual(lastWho(g, 'p3'), { Anna: true, Ben: false, Cem: true });
  assert.equal(g.error, null);
});

// ---- Nachzügler-Bremse (web/games/kit/rounds.js) ----

const left = (g) => g.game.deadline - g.ctx.now();

test('Bremse: ab drei Aktiven bleiben dem Letzten höchstens 20 s – TV-Frist und sein Handy', () => {
  const g = run(estimate, players(4));
  g.advance(3000);
  assert.equal(g.game.phase, 'answer');
  assert.ok(left(g) > 39_000);
  g.msg('p1', { action: 'answer', round: 0, value: 1 });
  g.msg('p2', { action: 'answer', round: 0, value: 2 });
  assert.ok(left(g) > 39_000, 'zwei fehlen noch → keine Bremse');
  const before = g.sent.length;
  g.msg('p3', { action: 'answer', round: 0, value: 3 });
  assert.equal(left(g), 20_000);
  const phone = g.sent.slice(before).filter(([to, d]) => to === 'p4' && d.view === 'kit.number');
  assert.equal(phone.length, 1, 'Handy des Letzten bekommt die verkürzte Uhr');
  assert.equal(phone[0][1].remaining, 20_000);
  assert.equal(phone[0][1].total, 40_000, 'Gesamtzeit bleibt – die Leiste springt auf die Hälfte');
  g.advance(19_000);
  assert.equal(g.game.phase, 'answer');
  g.advance(1500);
  assert.equal(g.game.phase, 'reveal', 'Frist abgelaufen');
  assert.equal(g.error, null);
});

test('Bremse: zu zweit und zu dritt mit einem Aussetzer greift sie nicht', () => {
  const duo = run(estimate, players(2));
  duo.advance(3000);
  duo.msg('p1', { action: 'answer', round: 0, value: 1 });
  assert.ok(left(duo) > 39_000);

  const away = new Set(['p3']);
  const g = run(estimate, players(3), {}, { connected: (id) => !away.has(id) });
  g.advance(3000);
  g.msg('p1', { action: 'answer', round: 0, value: 1 });
  assert.ok(left(g) > 39_000, 'nur zwei Aktive');
  assert.equal(duo.error ?? g.error, null);
});

test('Bremse: nie verlängern – ist die Restzeit schon kürzer, bleibt sie', () => {
  const g = run(estimate, players(3));
  g.advance(3000);
  g.msg('p1', { action: 'answer', round: 0, value: 1 });
  g.advance(30_000);
  const was = g.game.deadline;
  g.msg('p2', { action: 'answer', round: 0, value: 2 });
  assert.equal(g.game.deadline, was);
  assert.ok(left(g) < 20_000);
  assert.equal(g.error, null);
});

test('Bremse: Aussetzen/Verbindungsverlust – löst aus, Rückkehr stellt die ursprüngliche Frist wieder her, schließt ab', () => {
  const online = new Set(['p1', 'p2', 'p3', 'p4']);
  const g = run(estimate, players(4), {}, { connected: (id) => online.has(id) });
  g.advance(3000);
  const full = g.game.deadline;
  g.msg('p1', { action: 'answer', round: 0, value: 1 });
  g.msg('p2', { action: 'answer', round: 0, value: 2 });
  // p4 ist kurz weg → drei Aktive, nur noch p3 offen → Bremse, mit Hinweis am TV
  online.delete('p4');
  g.game.onPlayerLeft('p4');
  assert.equal(left(g), 20_000);
  // Hinweis am TV steht in der reservierten Zeile über der Rampe (kein Toast mehr), solange nur Cem offen ist
  const hint = () => g.game.hurryText().replace(/<[^>]+>/g, '');
  assert.match(hint(), /Nur noch Cem fehlt – Zeit auf 20 Sekunden verkürzt/);
  assert.equal(g.toasts.length, 0, 'kein zusätzlicher Toast');
  g.advance(5000);
  assert.match(hint(), /Nur noch Cem fehlt/, 'bleibt stehen, solange die Lage gleich ist');
  // p4 kommt zurück → wieder zwei offen: die ursprüngliche Frist gilt wieder (nicht mehr), der Hinweis verschwindet
  online.add('p4');
  const sent = g.sent.length;
  g.game.onPlayerReturned('p4');
  assert.equal(hint(), '', 'zwei offen → kein Hinweis');
  assert.equal(g.game.deadline, full, 'zurück auf die ursprüngliche Frist');
  assert.ok(g.sent.slice(sent).some(([to, d]) => to === 'p3' && d.remaining === full - g.ctx.now()), 'Uhr des anderen Offenen springt zurück');
  // p3 gibt ab → p4 ist der Letzte: Bremse greift erneut
  g.msg('p3', { action: 'answer', round: 0, value: 3 });
  assert.equal(left(g), 20_000);
  assert.match(hint(), /Nur noch Dana fehlt/, 'neuer Letzter, neuer Hinweis');
  // der Nachzügler geht → alle Aktiven fertig, Runde schließt
  online.delete('p4');
  g.game.onPlayerLeft('p4');
  assert.equal(g.game.phase, 'closing');
  assert.equal(hint(), '', 'Runde schließt → kein Hinweis');
  assert.equal(g.error, null);
});

test('Bremse zurücknehmen nur bei zwei Offenen und nie über die ursprüngliche Frist', () => {
  const online = new Set(['p1', 'p2', 'p3', 'p4']);
  const g = run(estimate, players(4), {}, { connected: (id) => online.has(id) });
  g.advance(3000);
  const full = g.game.deadline;
  g.msg('p1', { action: 'answer', round: 0, value: 1 });
  g.msg('p2', { action: 'answer', round: 0, value: 2 });
  g.msg('p3', { action: 'answer', round: 0, value: 3 }); // p4 ist der Letzte → Bremse
  assert.equal(left(g), 20_000);
  // Ein Fertiger kommt zurück (war nie weg) – weiter nur einer offen: bleibt gekürzt
  g.game.onPlayerReturned('p1');
  assert.equal(left(g), 20_000);
  // Zweimal gebremst (erst p4 weg, dann zurück, dann wieder allein) – Ziel bleibt die erste Frist
  online.delete('p4');
  g.game.onPlayerLeft('p4');
  online.add('p4');
  g.game.onPlayerReturned('p4');
  assert.ok(g.game.deadline <= full);
  assert.equal(g.error, null);

  // Hat das Spiel die Frist nach der Bremse selbst gekürzt (wie ein Knall), stellt die Rückkehr nichts zurück
  const on2 = new Set(['p1', 'p2', 'p3', 'p4']);
  const h = run(estimate, players(4), {}, { connected: (id) => on2.has(id) });
  h.advance(3000);
  h.msg('p1', { action: 'answer', round: 0, value: 1 });
  h.msg('p2', { action: 'answer', round: 0, value: 2 });
  on2.delete('p4');
  h.game.onPlayerLeft('p4'); // Bremse für p3
  h.game.deadline = h.ctx.now() + 8000; // Spiel kürzt selbst
  on2.add('p4');
  h.game.onPlayerReturned('p4');
  assert.equal(h.game.deadline - h.ctx.now(), 8000);
  assert.equal(h.error, null);
});

test('Bremse je Spiel: Zeitgefühl und Emoji-Orakel ohne, Bleigießen 30 s beim Deuten und 20 s beim Abstimmen, SLK nur beim Abstimmen', async () => {
  const load = async (id) => (await import(`../web/games/${id}/tv.js`)).default;
  const timing = run(await load('timing'), players(3));
  assert.equal(timing.game.finishMs(timing.game.rounds[0]), 0);
  timing.advance(3000);
  const tWas = timing.game.deadline;
  timing.msg('p1', { action: 'answer', round: 0, value: 5000 });
  timing.msg('p2', { action: 'answer', round: 0, value: 5000 });
  assert.equal(timing.game.deadline, tWas, 'Zeitgefühl: Frist unverändert');

  const emoji = run(await load('emoji'), players(3));
  assert.equal(emoji.game.finishMs(emoji.game.rounds[0]), 0);

  const blei = run(await load('blei'), players(3), { per: 1 });
  blei.advance(3000);
  assert.equal(blei.game.round.kind, 'write');
  blei.msg('p1', { action: 'answer', round: 0, value: 'Ein Hut voller Glück' });
  blei.msg('p2', { action: 'answer', round: 0, value: 'Ein Schiff auf Reisen' });
  assert.equal(left(blei), 30_000, 'Deuten: 30 s für den Letzten');
  blei.msg('p3', { action: 'answer', round: 0, value: 'Ein Drache mit Schluckauf' });
  blei.advance(6000);
  assert.equal(blei.game.round.kind, 'vote');
  assert.equal(blei.game.phase, 'answer');
  const ballot = blei.game.round.fig.ballot;
  const pick = (id) => ballot.find((b) => !b.authors.includes(id)).key;
  const voters = blei.game.players.map((p) => p.id);
  blei.msg(voters[0], { action: 'answer', round: blei.game.index, value: pick(voters[0]) });
  blei.msg(voters[1], { action: 'answer', round: blei.game.index, value: pick(voters[1]) });
  assert.equal(left(blei), 20_000, 'Abstimmen: 20 s');

  const slk = run(await load('slk'), players(3));
  assert.equal(slk.game.finishMs(slk.game.rounds.find((r) => r.kind === 'write')), 0);
  assert.equal(slk.game.finishMs(slk.game.rounds.find((r) => r.kind === 'judge')), 20_000);
  for (const x of [timing, emoji, blei, slk]) assert.equal(x.error, null);
});

test('Bremse ändert keine Punkte: gleiche Antworten, gleiche Gewinne wie ohne Bremse', async () => {
  const { QUESTIONS } = await import('../web/games/estimate/questions.js');
  const q = QUESTIONS.find((x) => !x.year);
  const play = (finish) => {
    let gains = null;
    const g = run(estimate, players(3), {}, {
      patch: (game) => {
        game.cfg.finishMs = finish;
        game.buildRounds = () => [q];
        const score = game.score.bind(game);
        game.score = (r, a) => { const res = score(r, a); gains = res.gains; return res; };
      },
    });
    g.advance(3000);
    g.msg('p1', { action: 'answer', round: 0, value: q.a });
    g.advance(1000);
    g.msg('p2', { action: 'answer', round: 0, value: q.a * 2 });
    g.advance(41_000);
    assert.equal(g.error, null);
    return gains;
  };
  const withBrake = play(20_000);
  assert.ok(withBrake && Object.keys(withBrake).length, 'Runde gewertet');
  assert.deepEqual(withBrake, play(0));
});

test('Hand aufs Herz: zu dritt keine Bremse (ohne die dritte Antwort gäbe es für niemanden Punkte), zu viert schon', async () => {
  const confess = (await import('../web/games/confess/tv.js')).default;
  const three = run(confess, players(3));
  three.advance(3000);
  const was = three.game.deadline;
  three.msg('p1', { action: 'answer', round: 0, value: { self: true, guess: 1 } });
  three.msg('p2', { action: 'answer', round: 0, value: { self: false, guess: 1 } });
  assert.ok(three.game.answers.p2?.final, 'Antworten angenommen');
  assert.equal(three.game.deadline, was, 'zu dritt: Frist unverändert');
  const four = run(confess, players(4));
  assert.ok(four.game.finishMs(four.game.rounds[0]) > 0, 'zu viert: Bremse wie überall');
  assert.equal(three.error, null);
});

test('Überspringen in einer laufenden Auflösung (staged): erst Endbild und Punkte, dann weiter', async () => {
  const { run: runGame, players: some } = await import('./stub-game.mjs');
  const def = (await import('../web/games/whowould/tv.js')).default;
  const g = runGame(def, some(3), { rounds: 6 });
  g.advance(4000);
  for (const id of ['p1', 'p2', 'p3']) g.game.answers[id] = { value: 'p1', at: 10, ok: true, final: true, tries: 1 };
  g.game.reveal();
  g.advance(500);
  assert.equal(Object.values(g.game.scores).some(Boolean), false, 'Punkte noch offen');
  g.game.onSkip();
  assert.equal(g.game.phase, 'reveal');
  assert.equal(g.game.scores.p2, 2);
  g.advance(3000);
  assert.equal(g.game.scores.p2, 2, 'nur einmal verbucht');
  g.game.lastSkip = 0; // Doppeltipp-Sperre läuft über die echte Uhr
  g.game.onSkip();
  assert.notEqual(g.game.phase, 'reveal');
  assert.equal(g.error, null);
});
