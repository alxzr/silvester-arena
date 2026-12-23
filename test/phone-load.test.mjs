// Was das Handy beim Öffnen lädt: statischer Modulgraph ab phone/main.js (dynamische import() zählen nicht mit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web');

function staticGraph(entry) {
  const seen = new Map();
  const walk = (p) => {
    if (seen.has(p)) return;
    const src = fs.readFileSync(path.join(WEB, p), 'utf8');
    seen.set(p, Buffer.byteLength(src));
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const m of code.matchAll(/^\s*(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm)) {
      walk(path.posix.normalize(path.posix.join(path.posix.dirname(p), m[1] ?? m[2])));
    }
  };
  walk(entry);
  return seen;
}

test('Handy lädt die Twemoji-Grafiken (vendor/puzzle-art.js) nicht beim Start', () => {
  const graph = staticGraph('phone/main.js');
  assert.ok(graph.has('phone/kit.js'));
  assert.ok(!graph.has('vendor/puzzle-art.js'), 'puzzle-art.js hängt wieder statisch am Handy');
  assert.ok(!graph.has('games/emoji/art.js'));
  assert.ok(!graph.has('phone/avatar-editor.js') && !graph.has('phone/sketch.js'), 'Avatar-Editor kommt erst bei Bedarf');
  // rund 50 KB davon sind die Figuren (shared/figure-art.js) – die braucht schon die Kopfzeile
  const bytes = [...graph.values()].reduce((a, b) => a + b, 0);
  assert.ok(bytes < 560_000, `Handy-JavaScript beim Start: ${bytes} Bytes`);
});

test('kit.js holt die Rätsel-Grafik per import() nach', () => {
  const src = fs.readFileSync(path.join(WEB, 'phone/kit.js'), 'utf8');
  assert.match(src, /import\('\.\.\/games\/emoji\/art\.js'\)/);
});
