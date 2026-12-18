import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wifiQrText, shortUrl, offlineTv } from '../web/tv/screens.js';

test('WLAN-QR: Sonderzeichen werden maskiert, offenes WLAN ohne Passwort', () => {
  assert.equal(wifiQrText('Fritz;Box', 'pa:ss"1\\'), 'WIFI:T:WPA;S:Fritz\\;Box;P:pa\\:ss\\"1\\\\;;');
  assert.equal(wifiQrText('Gäste', ''), 'WIFI:T:nopass;S:Gäste;;');
});

test('Adresse kurz anzeigen, TV ohne Netz erkennen', () => {
  assert.equal(shortUrl('http://192.168.1.5:8080/'), '192.168.1.5:8080');
  assert.equal(offlineTv('http://127.0.0.1:8080/'), true);
  assert.equal(offlineTv('http://192.168.1.5:8080/'), false);
});
