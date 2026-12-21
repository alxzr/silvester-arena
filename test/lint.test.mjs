// ESLint über das ganze Repo (Regeln: eslint.config.mjs) – fängt Tippfehler, vergessene Importe und toten Code
// auch in Modulen, die kein anderer Unit-Test lädt (z. B. web/tv/main.js, web/phone/main.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('npm run lint: keine Funde', async () => {
  const eslint = new ESLint({ cwd: ROOT });
  const results = await eslint.lintFiles(['.']);
  const found = results.flatMap((r) => r.messages.map((m) => `${path.relative(ROOT, r.filePath)}:${m.line}:${m.column} ${m.message} (${m.ruleId ?? 'eslint'})`));
  assert.ok(results.length > 100, `nur ${results.length} Dateien geprüft – stimmt die Konfiguration?`);
  assert.deepEqual(found, []);
});
