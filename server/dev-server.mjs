// Entwicklungs-Server: verhält sich wie der Server in der Android-TV-App
// (siehe PROTOCOL.md), damit TV-Seite und Handy-Seite im Desktop-Browser
// entwickelt werden können.
//
//   npm run dev  →  TV:    http://localhost:8080/tv/
//                   Handy: http://<LAN-IP>:8080/
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web');

// Grenzen – dieselben Werte wie GameServer.kt
export const LIMITS = {
  maxMessageBytes: 1 << 20,
  pingMs: 15_000, // halboffene Verbindungen: nach 2 verpassten Pongs (30 s) trennen
  maxPlayerConnections: 16,
  maxConnectionsPerAddress: 8, // Handys hinter einem NAT/Hotspot teilen sich eine Adresse – 4 Spieler + Zuschauer/alte Tabs
  rateBurst: 200,
  ratePerSecond: 100,
  rateBytesPerToken: 16384,
  maxBufferedBytes: 4 << 20, // Sendepuffer je Verbindung – wer nicht liest, wird getrennt
};

export const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
};

export function lanAddress() {
  const rank = (name, ip) => {
    const n = name.toLowerCase();
    const bad = ['p2p', 'tun', 'ppp', 'rmnet', 'docker', 'veth', 'br-', 'dummy', 'utun', 'vboxnet', 'vmnet'].some((p) => n.startsWith(p));
    return (bad ? 4 : 0) + (isLocalNetwork(ip) ? 0 : 2);
  };
  const all = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) all.push([name, a.address]);
  }
  all.sort((a, b) => rank(...a) - rank(...b));
  return all[0]?.[1] ?? 'localhost';
}

export function isLoopback(addr) {
  const a = String(addr ?? '').replace(/^::ffff:/, '');
  return a === 'localhost' || a.startsWith('127.') || a === '::1';
}

/** Nur Geräte im lokalen Netz (wie GameServer.isLocalNetwork). */
export function isLocalNetwork(addr) {
  const a = String(addr ?? '').replace(/^::ffff:/i, '').replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (isLoopback(a)) return true;
  if (net.isIPv4(a)) {
    const [x, y] = a.split('.').map(Number);
    return x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 169 && y === 254) || (x === 100 && (y & 0xc0) === 64);
  }
  if (net.isIPv6(a)) return /^fe[89ab]/.test(a) || /^f[cd]/.test(a);
  return false;
}

/** Namen, die nur im eigenen Netz aufgelöst werden (Router-DNS, mDNS) – eine fremde Webseite kann sie nicht besitzen. */
export const LOCAL_NAME_SUFFIXES = ['.local', '.lan', '.home', '.home.arpa', '.internal', '.localdomain', '.fritz.box'];

/**
 * Host-Kopfzeile: nur IP-Adresse, localhost, ein einteiliger Gerätename (z. B. „android-tv“) oder ein Name
 * unter einer nur lokal gültigen Endung (z. B. „tv.local“, „android.fritz.box“) – gegen DNS-Rebinding.
 */
export function isSafeHostHeader(host) {
  if (!host) return true;
  const h = host.trim().toLowerCase();
  let bare = h;
  if (h.startsWith('[')) bare = h.slice(1, h.indexOf(']'));
  else if ((h.match(/:/g) || []).length === 1) bare = h.split(':')[0];
  bare = bare.replace(/\.$/, ''); // „tv.local.“ (absoluter Name)
  if (bare === 'localhost' || net.isIP(bare.split('%')[0]) !== 0) return true;
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(bare)) return false;
  return !bare.includes('.') || LOCAL_NAME_SUFFIXES.some((s) => bare.endsWith(s));
}

export function isSameOrigin(origin, host) {
  if (origin === undefined || origin === null) return true;
  const o = String(origin).split('://')[1] ?? '';
  return o !== '' && !!host && o.toLowerCase() === host.toLowerCase();
}

export function isValidPlayerId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 64 && /^[\x21-\x7e]+$/.test(id);
}

/** URL-Pfad → relativer Pfad unter web/ oder null (wie GameServer.assetPath). */
export function assetPath(rawPath) {
  let p;
  try { p = decodeURIComponent(rawPath); } catch { return null; }
  if (/[\\\x00-\x1f]/.test(p)) return null;
  p = p.replace(/^\/+/, '');
  if (p === '') p = 'phone/index.html';
  if (p.endsWith('/')) p += 'index.html';
  if (p.split('/').some((s) => s === '..' || s === '.' || s === '')) return null;
  return p;
}

export class TokenBucket {
  constructor(capacity, perSecond, clock = () => performance.now()) {
    this.capacity = capacity;
    this.perSecond = perSecond;
    this.clock = clock;
    this.tokens = capacity;
    this.last = clock();
  }

  take(cost = 1) {
    const now = this.clock();
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.perSecond);
    this.last = now;
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
}

/**
 * Startet den Server. Gibt { server, port, close() } zurück, sobald er lauscht.
 * @param {{port?: number, webRoot?: string, build?: string, allowRemoteHost?: boolean, limits?: object}} opts
 */
export function startDevServer({ port = 8080, webRoot = DEFAULT_ROOT, build = `dev-${Date.now().toString(36)}`, allowRemoteHost = false, limits = {} } = {}) {
  const L = { ...LIMITS, ...limits };
  const root = path.resolve(webRoot);
  let actualPort = port;

  const forbidden = (req) => !isLocalNetwork(req.socket.remoteAddress) || !isSafeHostHeader(req.headers.host);

  const server = http.createServer((req, res) => {
    if (forbidden(req)) { res.writeHead(403).end('Forbidden'); return; }
    if (req.method !== 'GET') { res.writeHead(404).end('Not found'); return; } // wie Ktor: nur GET-Routen
    const rawPath = String(req.url).split('?')[0].split('#')[0]; // roh – new URL() würde „..“ schon wegnormalisieren
    if (rawPath === '/api/info') {
      res.writeHead(200, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
      res.end(JSON.stringify({ phoneUrl: `http://${lanAddress()}:${actualPort}/`, build }));
      return;
    }
    const rel = assetPath(rawPath);
    if (rel === null) { res.writeHead(403).end('Forbidden'); return; }
    const file = path.join(root, rel);
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end('Forbidden'); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end('Not found'); return; }
      res.writeHead(200, {
        'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        // nichts zwischenspeichern: nach einem Update sofort die neuen Dateien
        'cache-control': 'no-store, max-age=0',
        'x-content-type-options': 'nosniff',
      });
      res.end(data);
    });
  });

  // ---- WebSocket-Relay -------------------------------------------------------
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: L.maxMessageBytes, // wie die App: max. 1 MiB je Nachricht
    verifyClient: ({ req, origin }, done) => {
      if (forbidden(req) || !isSameOrigin(origin, req.headers.host)) done(false, 403, 'Forbidden');
      else done(true);
    },
  });
  let host = null;
  const players = new Map(); // id -> ws

  const send = (ws, text) => {
    if (ws.readyState !== 1) return;
    if (ws.bufferedAmount > L.maxBufferedBytes) { ws.terminate(); return; } // hängt fest → hart trennen
    ws.send(text);
  };
  const sendHost = (obj) => { if (host) send(host, JSON.stringify(obj)); };

  // Ping/Pong: wer zwei Runden nicht antwortet, ist weg (Handy ohne Abmelden aus dem WLAN)
  const pinger = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.missedPongs >= 2) { ws.terminate(); continue; }
      ws.missedPongs = (ws.missedPongs ?? 0) + 1;
      try { ws.ping(); } catch { /* egal */ }
    }
  }, L.pingMs);
  pinger.unref?.();

  wss.on('connection', (ws, req) => {
    ws.missedPongs = 0;
    ws.on('pong', () => { ws.missedPongs = 0; });
    ws.on('error', () => {});
    const url = new URL(req.url, 'http://x');
    const role = url.searchParams.get('role');
    const addr = String(req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');

    if (role === 'host') {
      // wie in der App: Host nur vom Gerät selbst (sonst könnte ein Gast im WLAN den TV verdrängen)
      // ALLOW_REMOTE_HOST=1: TV-Seite von einem anderen Rechner öffnen (nur zum Entwickeln)
      if (!isLoopback(addr) && !allowRemoteHost) { ws.close(4001, 'host only local'); return; }
      if (host) host.close(4000, 'replaced');
      host = ws;
      for (const id of players.keys()) sendHost({ type: 'open', id });
      ws.on('message', (raw, isBinary) => {
        if (isBinary) return;
        let msg;
        try { msg = JSON.parse(raw); } catch { return; }
        if (!msg || typeof msg !== 'object' || msg.data === undefined || msg.data === null) return;
        const text = JSON.stringify(msg.data);
        if (msg.to === '*') {
          for (const p of players.values()) send(p, text);
        } else {
          const p = players.get(msg.to);
          if (p) send(p, text);
        }
      });
      ws.on('close', () => { if (host === ws) host = null; });
      return;
    }

    const id = (url.searchParams.get('id') || '').slice(0, 64);
    if (role !== 'player' || !isValidPlayerId(id)) { ws.close(4001, 'bad request'); return; }
    const others = [...players].filter(([k]) => k !== id).map(([, v]) => v);
    if (others.length >= L.maxPlayerConnections || (!isLoopback(addr) && others.filter((p) => p.addr === addr).length >= L.maxConnectionsPerAddress)) {
      ws.close(4003, 'too many devices');
      return;
    }
    ws.addr = addr;
    const old = players.get(id);
    if (old) old.close(4000, 'replaced');
    players.set(id, ws);
    sendHost({ type: 'open', id });
    const bucket = new TokenBucket(L.rateBurst, L.ratePerSecond);
    ws.on('message', (raw, isBinary) => {
      if (isBinary) return;
      // Flut-Schutz wie in der App: Überschuss wird verworfen
      if (!bucket.take(1 + raw.length / L.rateBytesPerToken)) return;
      let data;
      try { data = JSON.parse(raw); } catch { return; }
      if (!data || typeof data !== 'object' || Array.isArray(data)) return; // wie die App: nur JSON-Objekte
      sendHost({ type: 'msg', from: id, data });
    });
    ws.on('close', () => {
      if (players.get(id) === ws) {
        players.delete(id);
        sendHost({ type: 'close', id });
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => {
      actualPort = server.address().port;
      resolve({
        server,
        port: actualPort,
        build,
        close: () => new Promise((r) => {
          clearInterval(pinger);
          for (const ws of wss.clients) ws.terminate();
          wss.close();
          server.close(() => r());
        }),
      });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { port } = await startDevServer({
    port: Number(process.env.PORT || 8080),
    allowRemoteHost: process.env.ALLOW_REMOTE_HOST === '1',
  });
  console.log(`TV:    http://localhost:${port}/tv/`);
  console.log(`Handy: http://${lanAddress()}:${port}/`);
}
