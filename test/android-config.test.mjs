// Android-App: Konfigurationswechsel (HDMI-/Display-Modus, Schriftgröße, Sprache) dürfen die Activity nicht
// neu erzeugen – das lädt die WebView neu und beendet ein laufendes Spiel (Review A, Befund 8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const manifest = fs.readFileSync(new URL('../android-tv/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');

test('MainActivity behandelt Display- und Systemwechsel selbst', () => {
  const changes = manifest.match(/android:configChanges="([^"]+)"/)?.[1].split('|') ?? [];
  for (const c of ['density', 'fontScale', 'locale', 'layoutDirection', 'screenSize', 'smallestScreenSize', 'screenLayout', 'uiMode', 'orientation', 'keyboard', 'keyboardHidden', 'navigation']) {
    assert.ok(changes.includes(c), `configChanges enthält ${c}`);
  }
});

test('Klartext nur zum eigenen Server auf dem Gerät (Network-Security-Config)', () => {
  assert.doesNotMatch(manifest, /usesCleartextTraffic="true"/);
  assert.match(manifest, /android:networkSecurityConfig="@xml\/network_security_config"/);
  const cfg = fs.readFileSync(new URL('../android-tv/app/src/main/res/xml/network_security_config.xml', import.meta.url), 'utf8');
  assert.match(cfg, /<base-config cleartextTrafficPermitted="false"/);
  const allowed = [...cfg.matchAll(/<domain[^>]*>([^<]+)<\/domain>/g)].map((m) => m[1]).sort();
  assert.deepEqual(allowed, ['127.0.0.1', 'localhost']); // die WebView lädt http://127.0.0.1:<port>/tv/ (MainActivity.tvUrl)
  const activity = fs.readFileSync(new URL('../android-tv/app/src/main/java/de/silvesterarena/tv/MainActivity.kt', import.meta.url), 'utf8');
  assert.match(activity, /"http:\/\/127\.0\.0\.1:\$\{app\.server\.port\}\/tv\/"/);
});
