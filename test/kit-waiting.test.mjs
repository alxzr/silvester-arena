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
