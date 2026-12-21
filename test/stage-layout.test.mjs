// Bühnenaufteilung (web/tv/stage.js stageLayout, ui-plan 2B): Flunkerfakten gibt in der Auflösung die Rampe frei,
// außer jemand ist getrennt; jede andere Phase und jedes andere Spiel bleibt bei der Standardaufteilung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, players } from './stub-game.mjs';

const { stageLayout, STAGE_PHASES, STAGE_LAYOUTS } = await import('../web/tv/stage.js');
const fib = (await import('../web/games/fib/tv.js')).default;
const estimate = (await import('../web/games/estimate/tv.js')).default;

test('stageLayout: Variante nur ohne keepFoot, sonst Standard', () => {
  const root = { dataset: {} };
  assert.equal(stageLayout(root, 'reveal-cards'), 'reveal-cards');
  assert.equal(root.dataset.layout, 'reveal-cards');
  assert.equal(stageLayout(root, 'reveal-cards', { keepFoot: true }), 'default', 'Rampe trägt Verbindungsstatus → bleibt');
  assert.equal(stageLayout(root, 'unbekannt'), 'default');
  assert.equal(root.dataset.layout, 'default');
  assert.deepEqual(STAGE_LAYOUTS, ['default', 'reveal-cards']);
  assert.deepEqual(Object.keys(STAGE_PHASES), ['input', 'reveal', 'action', 'pause']);
});

/** Spiel mit echtem refs.root (Datensatz), damit applyLayout sichtbar wird. */
function withRoot(def, n, online) {
  const root = { dataset: {} };
  const g = run(def, players(n), { rounds: 8 }, {
    connected: (id) => online.has(id),
    patch: (game) => {
      const build = game.buildDom;
      game.buildDom = function () {
        build.call(this);
        const refs = this.refs;
        this.refs = new Proxy(refs, { get: (t, k) => (k === 'root' ? root : t[k]) });
      };
    },
  });
  return { g, root };
}

test('Flunkerfakten: Auflösung mit Karten gibt die Rampe frei, nächste Runde stellt zurück', () => {
  const online = new Set(['p1', 'p2', 'p3']);
  const { g, root } = withRoot(fib, 3, online);
  g.advance(3000);
  assert.equal(g.game.phase, 'answer');
  assert.equal(root.dataset.layout, 'default', 'Eingabe: Standard');
  for (const id of ['p1', 'p2', 'p3']) g.msg(id, { action: 'answer', round: 0, value: { pick: true, bet: 'safe' } });
  g.advance(1200);
  assert.equal(g.game.phase, 'reveal');
  assert.equal(root.dataset.layout, 'reveal-cards', 'Auflösung: Rampe frei');
  // Jemand verliert die Verbindung → nur die Rampe zeigt das → Standardaufteilung
  online.delete('p2');
  g.game.onPlayerLeft('p2');
  assert.equal(root.dataset.layout, 'default');
  online.add('p2');
  g.game.onPlayerReturned('p2');
  assert.equal(root.dataset.layout, 'reveal-cards');
  g.advance(12_000);
  assert.notEqual(g.game.phase, 'reveal');
  assert.equal(root.dataset.layout, 'default', 'nächste Runde: Standard');
  assert.equal(g.error, null);
});

test('Andere Rundenspiele (Schätzeisen) bleiben in der Auflösung bei der Standardaufteilung', () => {
  const online = new Set(['p1', 'p2']);
  const { g, root } = withRoot(estimate, 2, online);
  g.advance(3000);
  g.msg('p1', { action: 'answer', round: 0, value: 1 });
  g.msg('p2', { action: 'answer', round: 0, value: 2 });
  g.advance(1200);
  assert.equal(g.game.phase, 'reveal');
  assert.equal(root.dataset.layout, 'default');
  assert.equal(g.error, null);
});
