// Minigolf: Jede der 24 Bahnen ist nachweislich lösbar (Suche über Winkel, Kraft und Abschlagzeitpunkt)
// und robust (Zufallsschläge kommen immer regelkonform zur Ruhe). Eigene Datei, damit die längere
// Suche parallel zu den übrigen Tests läuft.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COURSES } from '../web/games/golf/courses.js';
import { solve, robustness } from './golf-solver.mjs';

for (const [i, c] of COURSES.entries()) {
  test(`Bahn ${i + 1} „${c.name}“ (Par ${c.par}): lösbar in höchstens Par + 2 Schlägen`, (t) => {
    const r = solve(c, c.par + 2);
    assert.ok(r, 'Suche findet keinen Weg ins Loch');
    assert.ok(r.strokes <= c.par + 2);
    t.diagnostic(`gelöst in ${r.strokes} Schlägen: ${r.shots.map((s) => `${(s.angle * 180 / Math.PI).toFixed(1)}°/${Math.round(s.power * 100)} %${s.t0 ? ` @${s.t0.toFixed(2)} s` : ''}`).join(' → ')}`);
  });

  test(`Bahn ${i + 1} „${c.name}“: 500 Zufallsschläge kommen regelkonform zur Ruhe`, () => {
    assert.deepEqual(robustness(c, 500, i + 1), []);
  });
}
