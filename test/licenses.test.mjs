// Lizenzseite (web/licenses.html) passt zu den tatsächlich mitgelieferten Versionen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const page = read('web/licenses.html');

test('Lizenzseite nennt die Versionen aus den Build-Dateien', () => {
  const app = read('android-tv/app/build.gradle.kts');
  const root = read('android-tv/build.gradle.kts');
  const ktor = /val ktor = "([^"]+)"/.exec(app)[1];
  const core = /androidx\.core:core-ktx:([^"]+)"/.exec(app)[1];
  const slf4j = /slf4j-nop:([^"]+)"/.exec(app)[1];
  const kotlin = /org\.jetbrains\.kotlin\.android"\) version "([^"]+)"/.exec(root)[1];
  const qr = JSON.parse(read('package-lock.json')).packages['node_modules/qrcode-generator'].version;
  const twemoji = /@twemoji\/svg (\d+\.\d+\.\d+)/.exec(read('web/vendor/puzzle-art.js').slice(0, 400))[1];
  // three.js nennt in der Datei nur die Ausgabe („160“ = Paket 0.160.x)
  const three = /^const t="(\d+)"/m.exec(read('web/vendor/three.module.min.js').slice(0, 400))[1];
  assert.match(page, new RegExp(`three\\.js</a> 0\\.${three}\\.\\d+ \\(r${three}\\)`), `three.js r${three} fehlt in web/licenses.html`);
  for (const [name, v] of [['Ktor', ktor], ['AndroidX Core', core], ['SLF4J', slf4j], ['Kotlin', kotlin], ['qrcode-generator', qr], ['Twemoji', twemoji]]) {
    assert.ok(page.includes(v), `${name} ${v} fehlt in web/licenses.html`);
  }
  for (const m of read('web/shared/fonts/LICENSES.md').matchAll(/`(@fontsource[^`]+)` (\d+\.\d+\.\d+)/g)) {
    assert.ok(page.includes(`${m[1]} ${m[2]}`), `${m[1]} ${m[2]} fehlt`);
  }
  assert.ok(qr.length && twemoji.length);
});

test('Lizenztexte und Hinweise sind vollständig', () => {
  assert.match(page, /CC BY 4\.0/);
  assert.match(page, /creativecommons\.org\/licenses\/by\/4\.0/);
  assert.match(page, /END OF TERMS AND CONDITIONS/); // Apache 2.0 im Volltext
  assert.match(page, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.equal((page.match(/Permission is hereby granted/g) || []).length, 4); // OFL + MIT (qrcode) + MIT (three.js) + MIT (SLF4J)
  assert.match(page, /Kazuhiko Arase/);
  assert.match(page, /Three\.js Authors/);
  // reine Textseite – bis auf den kleinen Zurück-Knopf (schließt den Tab statt die Arena ein zweites Mal zu öffnen)
  assert.deepEqual(page.match(/<script[^>]*>/g), ['<script id="back-script">']);
  assert.doesNotMatch(page, /href="\/"[^>]*class="[^"]*back|class="[^"]*back[^"]*"[^>]*href="\/"/, 'Zurück-Knopf öffnet keine zweite Arena');
});
