// Temp-Helfer der Tests/Skripte (e2e/tmp.mjs): ein Elternordner, Aufräumen beim Prozessende,
// Alters-Grenze für Reste und nie etwas außerhalb des Elternordners löschen.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TMP_ROOT, MAX_AGE_MS, tmpDir, removeTmp, sweepStale, isInside } from '../e2e/tmp.mjs';

const HELPER = fileURLToPath(new URL('../e2e/tmp.mjs', import.meta.url));

// Spielwiese: eigener Elternordner unter TMP_ROOT, am Ende weg
const sandbox = tmpDir('unit');
after(() => removeTmp(sandbox));

const HOUR = 60 * 60 * 1000;
const age = (p, ms) => { const t = new Date(Date.now() - ms); fs.utimesSync(p, t, t); };

test('Elternordner liegt im System-Temp und heißt silvester-arena', () => {
  assert.equal(TMP_ROOT, path.join(process.env.ARENA_TMP_BASE || os.tmpdir(), 'silvester-arena'));
  assert.equal(MAX_AGE_MS, 6 * HOUR);
  assert.ok(isInside(TMP_ROOT, sandbox));
  assert.match(path.basename(sandbox), new RegExp(`^unit-${process.pid}-`));
});

test('isInside: nur echte Unterpfade', () => {
  assert.ok(isInside('/a/b', '/a/b/c'));
  assert.ok(isInside('/a/b', '/a/b/c/d'));
  assert.ok(!isInside('/a/b', '/a/b'));
  assert.ok(!isInside('/a/b', '/a/bc'));
  assert.ok(!isInside('/a/b', '/a/b/../c'));
  assert.ok(!isInside('/a/b', '/x'));
});

test('tmpDir legt an, removeTmp löscht, aber nichts außerhalb', () => {
  const root = path.join(sandbox, 'root1');
  const d = tmpDir('x', { root });
  assert.ok(fs.statSync(d).isDirectory());
  fs.writeFileSync(path.join(d, 'f'), 'x');
  removeTmp(d, root);
  assert.ok(!fs.existsSync(d));
  const outside = path.join(sandbox, 'outside');
  fs.mkdirSync(outside);
  assert.throws(() => removeTmp(outside, root), /verweigert/);
  assert.throws(() => removeTmp(root, root), /verweigert/);
  assert.throws(() => removeTmp(path.join(root, '..', 'outside'), root), /verweigert/);
  assert.ok(fs.existsSync(outside));
});

test('Prozessende räumt eigene Ordner weg – normal, bei Fehler und bei SIGTERM; keep bleibt', () => {
  const script = (body) => `import { tmpDir } from ${JSON.stringify(HELPER)};
const a = tmpDir('gone'); const b = tmpDir('kept', { keep: true });
console.log(JSON.stringify([a, b]));
${body}`;
  const cases = {
    normal: '',
    fehler: "throw new Error('kaputt');",
    sigterm: "process.kill(process.pid, 'SIGTERM'); setTimeout(() => {}, 5000);",
    sigint: "process.kill(process.pid, 'SIGINT'); setTimeout(() => {}, 5000);",
  };
  for (const [name, body] of Object.entries(cases)) {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script(body)], { encoding: 'utf8' });
    const [gone, kept] = JSON.parse(r.stdout.split('\n')[0]);
    if (name === 'normal') assert.equal(r.status, 0);
    else assert.notEqual(r.status, 0, name);
    if (name === 'sigterm') assert.equal(r.status, 143);
    assert.ok(!fs.existsSync(gone), `${name}: ${gone} bleibt liegen`);
    assert.ok(fs.existsSync(kept), `${name}: keep wurde gelöscht`);
    removeTmp(kept);
  }
});

test('sweepStale: nur älter als 6 h, nie laufende Prozesse, nichts außerhalb', () => {
  const root = path.join(sandbox, 'root2');
  fs.mkdirSync(root);
  const mk = (name, ms) => { const p = path.join(root, name); fs.mkdirSync(p); fs.writeFileSync(path.join(p, 'f'), 'x'); age(p, ms); return p; };
  const old = mk('audio-999999999-abc', 7 * HOUR);
  const oldNoPid = mk('arena-all', 7 * HOUR);
  const young = mk('audio-999999998-abc', 5 * HOUR);
  const mine = mk(`run-${process.pid}-abc`, 7 * HOUR); // eigener (laufender) Prozess
  const oldFile = path.join(root, 'rest.wav');
  fs.writeFileSync(oldFile, 'x');
  age(oldFile, 7 * HOUR);
  // Symlink auf einen alten Ordner außerhalb: nur der Link geht, das Ziel bleibt
  const outside = path.join(sandbox, 'outside2');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'wichtig'), 'x');
  age(outside, 9 * HOUR);
  const link = path.join(root, 'link');
  fs.symlinkSync(outside, link);
  const t = new Date(Date.now() - 7 * HOUR);
  fs.lutimesSync(link, t, t);

  const removed = sweepStale({ root }).sort();
  assert.deepEqual(removed, [old, oldNoPid, link, oldFile].sort());
  assert.ok(fs.existsSync(young));
  assert.ok(fs.existsSync(mine));
  assert.ok(fs.existsSync(path.join(outside, 'wichtig')));
  assert.ok(fs.existsSync(root));

  // Grenze: knapp unter 6 h bleibt, knapp darüber geht
  const edge = mk('edge', 6 * HOUR - 60_000);
  assert.deepEqual(sweepStale({ root }), []);
  assert.deepEqual(sweepStale({ root, now: Date.now() + 2 * 60_000 }), [edge]);
  assert.deepEqual(sweepStale({ root: path.join(sandbox, 'gibt-es-nicht') }), []);
});
