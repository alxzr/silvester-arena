// Relay-Server (server/dev-server.mjs) – dieselben Fälle wie GameServerTest.kt in der App.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import fs from 'node:fs';
import { WebSocket } from 'ws';
import {
  startDevServer, assetPath, isLocalNetwork, isSafeHostHeader, isSameOrigin, isValidPlayerId, TokenBucket, LIMITS,
  etagMatches, acceptsGzip, etagFor,
} from '../server/dev-server.mjs';

let srv;
before(async () => {
  srv = await startDevServer({ port: 0, build: 'b1' });
});
after(() => srv.close());

function get(p, headers = {}, port = srv.port) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p, headers }, (res) => { // roher Pfad, ohne URL-Normalisierung
      const chunks = [];
      res.on('data', (d) => { chunks.push(d); });
      res.on('end', () => {
        const raw = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, body: raw.toString(), raw });
      });
    }).on('error', reject);
  });
}

/** WebSocket mit Nachrichten-Warteschlange. */
function ws(query, opts) {
  const sock = new WebSocket(`ws://127.0.0.1:${srv.port}/ws?${query}`, opts);
  sock.inbox = [];
  sock.waiters = [];
  sock.on('message', (d) => {
    const m = JSON.parse(String(d));
    const w = sock.waiters.shift();
    if (w) w(m); else sock.inbox.push(m);
  });
  sock.closed = new Promise((r) => sock.on('close', (code) => r(code)));
  sock.opened = new Promise((r, j) => { sock.on('open', r); sock.on('error', j); });
  return sock;
}
const next = (s, ms = 2000) => (s.inbox.length ? Promise.resolve(s.inbox.shift()) : new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('keine Nachricht')), ms);
  s.waiters.push((m) => { clearTimeout(t); resolve(m); });
}));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('liefert Dateien mit MIME-Typ, HTML und /api/info ohne Cache, /api/info mit build', async () => {
  const r = await get('/shared/net.js');
  assert.equal(r.status, 200);
  assert.equal(r.headers['cache-control'], 'no-cache'); // nur mit Nachfrage (ETag), siehe unten
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.match(r.headers['content-type'], /^text\/javascript/);
  const html = await get('/');
  assert.match(html.headers['content-type'], /^text\/html/);
  assert.match(html.headers['cache-control'], /no-store/);
  assert.equal(html.headers.etag, undefined);
  assert.match((await get('/tv/')).headers['cache-control'], /no-store/);
  assert.match((await get('/api/info')).headers['cache-control'], /no-store/);
  assert.equal((await get('/fehlt.js')).status, 404);
  const info = JSON.parse((await get('/api/info')).body);
  assert.equal(info.build, 'b1');
  assert.equal(info.version, JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  assert.ok(info.phoneUrl.endsWith(`:${srv.port}/`));
});

test('ETag + 304: JS/CSS/Schriften werden nur bei Änderung neu übertragen', async () => {
  for (const p of ['/shared/net.js', '/shared/theme.css', '/vendor/qrcode.js']) {
    const r = await get(p);
    assert.equal(r.headers['cache-control'], 'no-cache', p);
    assert.match(r.headers.etag, /^"b1-/, p);
    const again = await get(p, { 'if-none-match': r.headers.etag });
    assert.equal(again.status, 304, p);
    assert.equal(again.raw.length, 0);
    assert.equal(again.headers.etag, r.headers.etag);
    assert.equal((await get(p, { 'if-none-match': `W/${r.headers.etag}, "x"` })).status, 304, 'Liste und schwaches ETag');
    assert.equal((await get(p, { 'if-none-match': '"anders"' })).status, 200);
  }
  const font = (await get('/shared/fonts/')).status; // Ordner ohne index.html → 404, nicht 304
  assert.equal(font, 404);
  // HTML bekommt nie 304 – sonst bliebe nach einem Update die alte Seite
  assert.equal((await get('/', { 'if-none-match': '*' })).status, 200);
});

test('nach App-Update (neue Build-Kennung) gilt das alte ETag nicht mehr – und der Build-Abgleich greift', async () => {
  const neu = await startDevServer({ port: 0, build: 'b2' });
  try {
    const alt = await get('/shared/net.js');
    const r = await get('/shared/net.js', { 'if-none-match': alt.headers.etag }, neu.port);
    assert.equal(r.status, 200, 'Handy mit altem Code bekommt die neue Datei');
    assert.notEqual(r.headers.etag, alt.headers.etag);
    assert.match(r.headers.etag, /^"b2-/);
    // /api/info meldet den neuen Build → das Handy (shared/net.js) lädt die Seite neu; HTML ist no-store
    assert.equal(JSON.parse((await get('/api/info', {}, neu.port)).body).build, 'b2');
    assert.match((await get('/', {}, neu.port)).headers['cache-control'], /no-store/);
  } finally {
    await neu.close();
  }
  assert.equal(etagFor('b 1"x'), '"b_1_x"', 'ETag bleibt gültig, auch bei seltsamer Build-Kennung');
});

test('gzip für Text, wenn der Client es annimmt; eigenes ETag je Variante', async () => {
  const plain = await get('/shared/net.js');
  const gz = await get('/shared/net.js', { 'accept-encoding': 'gzip, deflate, br' });
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.equal(gz.headers.vary, 'Accept-Encoding');
  assert.ok(gz.raw.length < plain.raw.length);
  assert.equal(zlib.gunzipSync(gz.raw).toString(), plain.body);
  assert.notEqual(gz.headers.etag, plain.headers.etag);
  assert.equal((await get('/shared/net.js', { 'accept-encoding': 'gzip', 'if-none-match': gz.headers.etag })).status, 304);
  assert.equal((await get('/shared/net.js', { 'if-none-match': gz.headers.etag })).status, 200, 'ohne gzip passt das gzip-ETag nicht');
  assert.equal((await get('/shared/net.js', { 'accept-encoding': 'gzip;q=0' })).headers['content-encoding'], undefined);
  // HTML wird auch komprimiert (bleibt aber no-store)
  const html = await get('/tv/', { 'accept-encoding': 'gzip' });
  assert.equal(html.headers['content-encoding'], 'gzip');
  assert.match(zlib.gunzipSync(html.raw).toString(), /<html/);
  // Schriften/Bilder nicht (schon komprimiert)
  const woff = (await get('/shared/theme.css')).body.match(/url\(["']?([^"')]+\.woff2)/)?.[1];
  if (woff) {
    const f = await get(new URL(woff, 'http://x/shared/theme.css').pathname, { 'accept-encoding': 'gzip' });
    assert.equal(f.status, 200);
    assert.equal(f.headers['content-encoding'], undefined);
    assert.equal(f.headers['cache-control'], 'no-cache');
  }
  assert.ok(acceptsGzip('br, gzip;q=0.5'));
  assert.ok(!acceptsGzip('identity'));
  assert.ok(etagMatches('*', '"x"'));
  assert.ok(!etagMatches('', '"x"'));
});

test('Pfad-Ausbruch wird abgewiesen', async () => {
  for (const p of ['/..%2f..%2fetc/passwd', '/%2e%2e/x', '/phone/..%5c..%5cx', '/a//b', '/%00x']) {
    assert.equal((await get(p)).status, 403, p);
  }
  assert.equal(assetPath('/'), 'phone/index.html');
  assert.equal(assetPath('/tv/'), 'tv/index.html');
  assert.equal(assetPath('/a%20b.css'), 'a b.css');
  assert.equal(assetPath('/x/%2E%2E/y'), null);
  assert.equal(assetPath('/%zz'), null);
});

test('fremder Hostname (DNS-Rebinding) wird abgewiesen', async () => {
  assert.equal((await get('/', { host: `evil.example:${srv.port}` })).status, 403);
  assert.equal((await get('/', { host: `192.168.1.5:${srv.port}` })).status, 200);
  assert.ok(isSafeHostHeader('[fe80::1]:8080'));
  assert.ok(isSafeHostHeader('tv.local'));
  assert.ok(!isSafeHostHeader('192.168.1.5.evil.com'));
  // Gerätenamen im Heimnetz (Router-DNS, mDNS) und IPv6 mit Zonen-ID
  for (const h of ['android-tv:8080', 'android-tv.fritz.box:8080', 'TV.Local.', 'wohnzimmer.lan', 'tv.home.arpa', '[fd00::1]:8080', '[fe80::1%25wlan0]:8080']) assert.ok(isSafeHostHeader(h), h);
  for (const h of ['evil.com', 'fritz.box.evil.com', 'evil.com:8080', 'a..local', 'x_y.local', 'tv.local.evil.com']) assert.ok(!isSafeHostHeader(h), h);
});

test('WebSocket von fremder Seite wird abgewiesen', async () => {
  const s = ws('role=player&id=x', { origin: 'http://evil.example' });
  await assert.rejects(s.opened);
  assert.ok(isSameOrigin(undefined, '1.2.3.4:8080'));
  assert.ok(isSameOrigin('http://192.168.1.5:8080', '192.168.1.5:8080'));
  assert.ok(!isSameOrigin('http://192.168.1.5:8081', '192.168.1.5:8080'));
  assert.ok(!isSameOrigin('null', '192.168.1.5:8080'));
});

test('nur Adressen im lokalen Netz', () => {
  for (const a of ['127.0.0.1', '192.168.178.20', '10.0.0.3', '172.20.1.1', '169.254.3.4', '100.72.1.2', 'fe80::1', 'fd12::3', '::ffff:192.168.1.2']) assert.ok(isLocalNetwork(a), a);
  for (const a of ['8.8.8.8', '172.32.0.1', '2a00:1450::1', '::ffff:8.8.8.8', '100.128.0.1']) assert.ok(!isLocalNetwork(a), a);
});

test('Relay zwischen TV und Handys, Ersetzen bei gleicher ID', async () => {
  const host = ws('role=host');
  await host.opened;
  const phone = ws('role=player&id=p1');
  assert.deepEqual(await next(host), { type: 'open', id: 'p1' });
  phone.send(JSON.stringify({ type: 'join', name: 'Anna' }));
  assert.deepEqual(await next(host), { type: 'msg', from: 'p1', data: { type: 'join', name: 'Anna' } });
  phone.send('kein json');
  phone.send('[1,2]');
  host.send(JSON.stringify({ to: 'p1', data: { type: 'view', view: 'lobby' } }));
  assert.equal((await next(phone)).view, 'lobby');
  const again = ws('role=player&id=p1');
  assert.equal(await phone.closed, 4000);
  assert.equal((await next(host)).type, 'open');
  again.close();
  assert.deepEqual(await next(host), { type: 'close', id: 'p1' });
  host.close();
});

test('ungültige ID → 4001, Host nur lokal ersetzt alten Host', async () => {
  assert.equal(await ws('role=player&id=a%0Ab').closed, 4001);
  assert.equal(await ws('role=player').closed, 4001);
  assert.ok(!isValidPlayerId(''));
  const h1 = ws('role=host');
  await h1.opened;
  const h2 = ws('role=host');
  assert.equal(await h1.closed, 4000);
  h2.close();
});

test('Grenze je Adresse lässt 4 Spieler hinter einem NAT samt Zuschauern/alten Tabs zu', () => {
  assert.ok(LIMITS.maxConnectionsPerAddress >= 8 && LIMITS.maxConnectionsPerAddress < LIMITS.maxPlayerConnections);
});

test('höchstens 16 Handy-Verbindungen', async () => {
  const socks = [];
  for (let i = 0; i < LIMITS.maxPlayerConnections; i++) socks.push(ws(`role=player&id=m${i}`));
  await Promise.all(socks.map((s) => s.opened));
  assert.equal(await ws('role=player&id=extra').closed, 4003);
  const again = ws('role=player&id=m0'); // bekanntes Gerät darf zurück
  assert.equal(await socks[0].closed, 4000);
  again.close();
  for (const s of socks) s.close();
  await sleep(100);
});

test('Nachrichtenflut eines Handys wird gedrosselt', async () => {
  const host = ws('role=host');
  await host.opened;
  const phone = ws('role=player&id=flood');
  await next(host); // open
  for (let i = 0; i < 2000; i++) phone.send(JSON.stringify({ type: 'game', n: i }));
  await sleep(700);
  const got = host.inbox.length;
  assert.ok(got >= 150 && got <= 600, `${got} durchgelassen`);
  host.inbox.length = 0;
  await sleep(300);
  phone.send(JSON.stringify({ type: 'hb' }));
  assert.equal((await next(host)).data.type, 'hb');
  phone.close();
  host.close();
});

test('Token-Eimer füllt sich wieder auf', () => {
  let t = 0;
  const b = new TokenBucket(3, 2, () => t);
  assert.ok(b.take() && b.take() && b.take());
  assert.ok(!b.take());
  t += 500;
  assert.ok(b.take());
  assert.ok(!b.take());
});

test('halboffene Verbindung wird nach verpassten Pongs getrennt', async () => {
  const s2 = await startDevServer({ port: 0, limits: { pingMs: 100 } });
  try {
    const sock = new WebSocket(`ws://127.0.0.1:${s2.port}/ws?role=player&id=z`, { autoPong: false });
    const closed = new Promise((r) => sock.on('close', (c) => r(c)));
    await new Promise((r) => sock.on('open', r));
    assert.equal(await closed, 1006); // hart getrennt
  } finally {
    await s2.close();
  }
});

test('Handy-Rückoff: wächst, streut leicht, wartet bei „zu viele Geräte“ länger', async () => {
  const { nextDelay, CLOSE_TOO_MANY } = await import('../web/shared/net.js');
  assert.equal(nextDelay(1000, 1006, () => 0.5), 1000);
  assert.equal(nextDelay(1000, 1006, () => 0), 850);
  assert.equal(nextDelay(1000, 1006, () => 1), 1150);
  assert.equal(nextDelay(400, CLOSE_TOO_MANY, () => 0.5), 10_000);
});
