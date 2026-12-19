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
