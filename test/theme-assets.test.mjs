// Bastelparty-Grundlage: Schriften, Theme und Spiel-CSS werden ausgeliefert und eingebunden –
// vom Dev-Server direkt, von der Android-App über dieselben Dateien in assets/web (Sync in build.gradle.kts).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { startDevServer } from '../server/dev-server.mjs';
import { GAMES } from '../web/games/tv-registry.js';
import { badge, EMBLEM_IDS, lights, partyWindow } from '../web/shared/art.js';
import { icon, ICON_NAMES } from '../web/shared/icons.js';

const web = (p) => new URL(`../web/${p}`, import.meta.url);
const FONTS = ['bricolage-grotesque', 'nunito', 'caveat-brush'];

let srv;
let base;
before(async () => {
  srv = await startDevServer({ port: 0, build: 't1' });
  base = `http://127.0.0.1:${srv.port}`;
});
after(() => srv.close());

function get(p) {
  return new Promise((resolve, reject) => {
    http.get(base + p, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

test('Dev-Server liefert Schriften als font/woff2 und Theme/Spiel-CSS als text/css', async () => {
  for (const f of FONTS) {
    const r = await get(`/shared/fonts/${f}.woff2`);
    assert.equal(r.status, 200, f);
    assert.equal(r.type, 'font/woff2', f);
    assert.equal(r.body.subarray(0, 4).toString('latin1'), 'wOF2', `${f} ist echtes WOFF2`);
  }
  const theme = await get('/shared/theme.css');
  assert.equal(theme.status, 200);
  assert.match(theme.type, /^text\/css/);
  for (const g of GAMES) {
    for (const side of ['tv', 'phone']) {
      const r = await get(`/games/${g.id}/${side}.css`);
      assert.equal(r.status, 200, `${g.id}/${side}.css`);
      assert.match(r.type, /^text\/css/);
    }
  }
});

test('Theme: @font-face mit font-display:block, Saison-Schicht an <html>, Lizenzhinweis vorhanden', () => {
  const css = fs.readFileSync(web('shared/theme.css'), 'utf8');
  for (const f of FONTS) assert.match(css, new RegExp(`url\\('fonts/${f}\\.woff2'\\)`), f);
  assert.equal((css.match(/font-display:\s*block/g) ?? []).length, 3);
  assert.match(css, /html\.season\s*\{/);
  assert.doesNotMatch(css, /backdrop-filter|filter:\s*blur/);
  assert.match(fs.readFileSync(web('shared/fonts/LICENSES.md'), 'utf8'), /SIL Open Font License/);
});

test('TV und Handy: Schriften vorladen, Theme vor der eigenen CSS, alle Spiel-CSS danach', () => {
  for (const [file, own, side] of [['tv/index.html', 'tv.css', 'tv'], ['phone/index.html', '/phone/phone.css', 'phone']]) {
    const html = fs.readFileSync(web(file), 'utf8');
    for (const f of FONTS) assert.match(html, new RegExp(`rel="preload" href="[^"]*fonts/${f}\\.woff2" as="font" type="font/woff2" crossorigin`), `${file}: ${f}`);
    const at = (s) => html.indexOf(`href="${s}"`);
    const theme = at(side === 'tv' ? '../shared/theme.css' : '/shared/theme.css');
    assert.ok(theme > 0 && theme < at(own), `${file}: theme.css vor ${own}`);
    for (const g of GAMES) {
      const href = side === 'tv' ? `../games/${g.id}/tv.css` : `/games/${g.id}/phone.css`;
      assert.ok(at(href) > at(own), `${file}: ${href} nach ${own}`);
    }
  }
});

test('Android baut web/ komplett in die Assets (nur dev/ bleibt draußen) und kennt font/woff2', () => {
  const gradle = fs.readFileSync(new URL('../android-tv/app/build.gradle.kts', import.meta.url), 'utf8');
  const sync = gradle.match(/val copyWeb[\s\S]*?\n\}/)?.[0] ?? '';
  assert.match(sync, /from\(rootProject\.file\("\.\.\/web"\)\)/);
  assert.deepEqual([...sync.matchAll(/exclude\("([^"]+)"\)/g)].map((m) => m[1]), ['dev/**']);
  const kt = fs.readFileSync(new URL('../android-tv/app/src/main/java/de/silvesterarena/tv/GameServer.kt', import.meta.url), 'utf8');
  assert.match(kt, /"woff2" -> ContentType\("font", "woff2"\)/);
  assert.match(kt, /"css" -> ContentType\.Text\.CSS/);
});

test('Embleme und Systemzeichen: alle Spiele haben ein eigenes Emblem, kein Verlauf', () => {
  assert.deepEqual([...EMBLEM_IDS].sort(), GAMES.map((g) => g.id).sort());
  for (const id of EMBLEM_IDS) {
    const svg = badge(id);
    assert.match(svg, new RegExp(`class="game-art emblem emblem-${id}"`));
    assert.doesNotMatch(svg, /Gradient|filter/);
  }
  assert.match(badge('gibtsnicht'), /emblem-emoji/);
  for (const n of ['crown', 'trophy', 'medal1', 'medal2', 'medal3', 'check', 'cross', 'pause', 'offline', 'mute', 'megaphone', 'star', 'clock', 'handYes', 'handNo', 'bot']) {
    assert.ok(ICON_NAMES.includes(n), n);
    assert.match(icon(n), /^<svg class="ico ico-/);
  }
  assert.match(icon('check', { title: 'fertig' }), /role="img" aria-label="fertig"/);
  assert.doesNotMatch(lights(false), /Gradient|<circle/);
  assert.equal(partyWindow(false), '', 'Skyline nur in der Saison');
});
