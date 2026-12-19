// Relay-Server (server/dev-server.mjs) – dieselben Fälle wie GameServerTest.kt in der App.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import {
  startDevServer, assetPath, isLocalNetwork, isSafeHostHeader, isSameOrigin, isValidPlayerId, TokenBucket, LIMITS,
} from '../server/dev-server.mjs';

let srv;
let base;
before(async () => {
  srv = await startDevServer({ port: 0, build: 'b1' });
  base = `http://127.0.0.1:${srv.port}`;
});
after(() => srv.close());

function get(p, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: srv.port, path: p, headers }, (res) => { // roher Pfad, ohne URL-Normalisierung
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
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

test('liefert Dateien ohne Cache, mit MIME-Typ und /api/info mit build', async () => {
  const r = await get('/shared/net.js');
  assert.equal(r.status, 200);
  assert.match(r.headers['cache-control'], /no-store/);
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.match(r.headers['content-type'], /^text\/javascript/);
  assert.match((await get('/')).headers['content-type'], /^text\/html/);
  assert.equal((await get('/fehlt.js')).status, 404);
  const info = JSON.parse((await get('/api/info')).body);
  assert.equal(info.build, 'b1');
  assert.ok(info.phoneUrl.endsWith(`:${srv.port}/`));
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
