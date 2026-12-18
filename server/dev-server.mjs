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
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 8080);
const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) return a.address;
    }
  }
  return 'localhost';
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/info') {
    res.writeHead(200, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
    res.end(JSON.stringify({ phoneUrl: `http://${lanAddress()}:${PORT}/` }));
    return;
  }
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end(); return; }
  if (rel === '/') rel = '/phone/index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(WEB_ROOT, rel);
  if (!file.startsWith(WEB_ROOT)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(data);
  });
});

// ---- WebSocket-Relay -------------------------------------------------------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1 << 20 }); // wie die App: max. 1 MiB je Nachricht
let host = null;
const players = new Map(); // id -> ws

function sendHost(obj) {
  if (host && host.readyState === 1) host.send(JSON.stringify(obj));
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  const role = url.searchParams.get('role');

  if (role === 'host') {
    // wie in der App: Host nur vom Gerät selbst (sonst könnte ein Gast im WLAN den TV verdrängen)
    const addr = String(req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
    // ALLOW_REMOTE_HOST=1: TV-Seite von einem anderen Rechner öffnen (nur zum Entwickeln)
    if (!(addr.startsWith('127.') || addr === '::1') && process.env.ALLOW_REMOTE_HOST !== '1') { ws.close(4001, 'host only local'); return; }
    if (host) host.close(4000, 'replaced');
    host = ws;
    for (const id of players.keys()) sendHost({ type: 'open', id });
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (!msg || typeof msg !== 'object' || msg.data === undefined) return;
      const text = JSON.stringify(msg.data);
      if (msg.to === '*') {
        for (const p of players.values()) if (p.readyState === 1) p.send(text);
      } else {
        const p = players.get(msg.to);
        if (p && p.readyState === 1) p.send(text);
      }
    });
    ws.on('close', () => { if (host === ws) host = null; });
    return;
  }

  const id = (url.searchParams.get('id') || '').slice(0, 64);
  if (role !== 'player' || !id) { ws.close(4001, 'bad request'); return; }
  const old = players.get(id);
  if (old) old.close(4000, 'replaced');
  players.set(id, ws);
  sendHost({ type: 'open', id });
  ws.on('message', (raw) => {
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

server.listen(PORT, '0.0.0.0', () => {
  console.log(`TV:    http://localhost:${PORT}/tv/`);
  console.log(`Handy: http://${lanAddress()}:${PORT}/`);
});
