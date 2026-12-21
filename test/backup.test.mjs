// Sicherung des TV-Speichers über die App-Brücke (web/tv/backup.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  startBackup, decide, collect, parseBackup, fit, isArenaKey, restore, portNoteText, REV_KEY, MAX_CHARS, backup, BUSY_GAP_MS, STAMP_GAP_MS,
} from '../web/tv/backup.js';

/** localStorage-Ersatz mit der echten Schnittstelle (length/key/getItem/setItem/removeItem). */
function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    dump: () => Object.fromEntries(m),
  };
}

/** Brücke wie MainActivity: eine Datei mit Text. */
function memBridge(text = '') {
  return { text, saves: 0, load() { return this.text; }, save(json) { this.saves++; this.text = json; return true; } };
}

const tick = () => { let fn; return { every: (f) => { fn = f; return () => { fn = null; }; }, run: () => fn?.() }; };

test('ohne Brücke (Browser, Dev-Server) passiert nichts', () => {
  assert.equal(backup, null); // beim Laden im Test: kein window
  assert.equal(startBackup({ bridge: undefined, storage: memStorage() }), null);
  assert.equal(startBackup({ bridge: {}, storage: memStorage() }), null);
});

test('nur Arena-Schlüssel, ohne Grafik-Messwerte und Revision', () => {
  assert.ok(isArenaKey('silvester-arena.room'));
  assert.ok(isArenaKey('silvester-arena.kork.best.2'));
  assert.ok(isArenaKey('silvester-arena.evening')); // Optionen und „heute gespielt“ des Abends
  assert.ok(isArenaKey('silvester-arena.mixSettings')); // zuletzt gestarteter Party-Mix (Fernbedienung)
  assert.ok(isArenaKey('arena.audio'));
  assert.ok(isArenaKey('arena.display'));
  assert.ok(!isArenaKey('silvester-arena.perf'));
  assert.ok(!isArenaKey(REV_KEY));
  assert.ok(!isArenaKey('sa.name'));
  assert.ok(!isArenaKey('fremd'));
  const s = memStorage({ 'silvester-arena.fame': '{"a":1}', 'arena.season': 'off', other: 'x', 'silvester-arena.perf': '{}' });
  assert.deepEqual(collect(s), { 'arena.season': 'off', 'silvester-arena.fame': '{"a":1}' });
});

test('Regel: leerer Speicher oder neuere Sicherung → einspielen, sonst behalten', () => {
  const b = { rev: 5, keys: { 'silvester-arena.room': '{}' } };
  assert.equal(decide({ rev: 0, count: 0, backup: b }), 'restore'); // neuer Port / WebView-Daten gelöscht
  assert.equal(decide({ rev: 3, count: 4, backup: b }), 'restore'); // anderer Port hat weitergespielt
  assert.equal(decide({ rev: 5, count: 4, backup: b }), 'keep'); // gleicher Stand
  assert.equal(decide({ rev: 6, count: 4, backup: b }), 'keep'); // lokal neuer (Sicherung hinkt ein paar Sekunden)
  assert.equal(decide({ rev: 0, count: 4, backup: null }), 'keep'); // noch keine Sicherung
  assert.equal(decide({ rev: 0, count: 0, backup: { rev: 2, keys: {} } }), 'keep');
});

test('kaputte oder fremde Sicherung wird ignoriert', () => {
  assert.equal(parseBackup(''), null);
  assert.equal(parseBackup('{kaputt'), null);
  assert.equal(parseBackup('{"v":2,"rev":1,"keys":{}}'), null);
  assert.equal(parseBackup('{"v":1,"rev":0,"keys":{}}'), null);
  const b = parseBackup(JSON.stringify({ v: 1, rev: 3, keys: { 'silvester-arena.room': 'r', fremd: 'x', 'arena.audio': 7 } }));
  assert.deepEqual(b, { rev: 3, keys: { 'silvester-arena.room': 'r' } });
});

test('Port-Wechsel: leerer Speicher wird aus der Sicherung gefüllt', () => {
  const bridge = memBridge(JSON.stringify({ v: 1, rev: 4, keys: { 'silvester-arena.room': 'R', 'silvester-arena.fame': 'F' } }));
  const s = memStorage({ 'silvester-arena.perf': 'P' });
  const t = tick();
  const b = startBackup({ bridge, storage: s, every: t.every });
  assert.equal(b.restored, true);
  assert.equal(s.getItem('silvester-arena.room'), 'R');
  assert.equal(s.getItem('silvester-arena.fame'), 'F');
  assert.equal(s.getItem('silvester-arena.perf'), 'P'); // Messwerte bleiben unangetastet
  assert.equal(s.getItem(REV_KEY), '4');
  t.run();
  assert.equal(bridge.saves, 0, 'unverändert → nicht neu schreiben');
});

test('zurück auf dem alten Port: veralteter Stand wird durch den neueren ersetzt', () => {
  // 8080: Stand 2 (vorgestern). Abend lief auf 8081 bis Stand 9.
  const bridge = memBridge(JSON.stringify({ v: 1, rev: 9, keys: { 'silvester-arena.fame': 'NEU' } }));
  const s = memStorage({ 'silvester-arena.fame': 'ALT', 'silvester-arena.wifi': 'W-alt', [REV_KEY]: '2' });
  const b = startBackup({ bridge, storage: s });
  assert.equal(b.restored, true);
  assert.deepEqual(collect(s), { 'silvester-arena.fame': 'NEU' }); // auch der dort gelöschte WLAN-Code bleibt gelöscht
});

test('lokal aktueller Stand bleibt und wird gespiegelt, gedrosselt nur bei Änderung', () => {
  const bridge = memBridge(JSON.stringify({ v: 1, rev: 3, keys: { 'silvester-arena.room': 'alt' } }));
  const s = memStorage({ 'silvester-arena.room': 'neu', [REV_KEY]: '3' });
  const t = tick();
  const b = startBackup({ bridge, storage: s, every: t.every });
  assert.equal(b.restored, false);
  assert.equal(s.getItem('silvester-arena.room'), 'neu');
  t.run();
  assert.equal(bridge.saves, 1);
  const saved = JSON.parse(bridge.text);
  assert.equal(saved.rev, 4);
  assert.deepEqual(saved.keys, { 'silvester-arena.room': 'neu' });
  assert.equal(s.getItem(REV_KEY), '4');
  t.run();
  t.run();
  assert.equal(bridge.saves, 1, 'nichts geändert → kein weiteres Schreiben');
  s.setItem('silvester-arena.customWords', '["Sekt"]');
  t.run();
  assert.equal(bridge.saves, 2);
  assert.equal(JSON.parse(bridge.text).rev, 5);
  b.stop();
  s.setItem('silvester-arena.room', 'x');
  t.run();
  assert.equal(bridge.saves, 2, 'gestoppt');
});

test('erster Start ohne Sicherung: nichts zu sichern → nichts schreiben; dann ab Stand 1', () => {
  const bridge = memBridge('');
  const s = memStorage({});
  const b = startBackup({ bridge, storage: s });
  assert.equal(b.flush(), false);
  assert.equal(bridge.saves, 0);
  s.setItem('arena.audio', '{"music":0.5}');
  assert.equal(b.flush(), true);
  assert.equal(JSON.parse(bridge.text).rev, 1);
});

test('abgelehntes Speichern zählt die Revision nicht hoch und wird wiederholt', () => {
  const bridge = memBridge('');
  bridge.save = function (json) { this.saves++; return this.saves > 1 && ((this.text = json), true); };
  const s = memStorage({ 'silvester-arena.room': 'R' });
  const b = startBackup({ bridge, storage: s });
  assert.equal(b.flush(), false);
  assert.equal(s.getItem(REV_KEY), null);
  assert.equal(b.flush(), true);
  assert.equal(JSON.parse(bridge.text).rev, 1);
});

test('Brücke wirft → Seite läuft weiter', () => {
  const bridge = { load() { throw new Error('weg'); }, save() { throw new Error('weg'); } };
  const s = memStorage({ 'silvester-arena.room': 'R' });
  const logs = [];
  const b = startBackup({ bridge, storage: s, log: (m) => logs.push(m) });
  assert.equal(b.restored, false);
  assert.equal(b.flush(), false);
  assert.equal(s.getItem('silvester-arena.room'), 'R');
  assert.equal(logs.length, 2);
});

test('zu große Sicherung: die größten Einträge fallen weg', () => {
  const keys = { 'silvester-arena.room': 'r', 'silvester-arena.used': 'u'.repeat(MAX_CHARS), 'silvester-arena.fame': 'f' };
  const out = fit(keys);
  assert.deepEqual(Object.keys(out).sort(), ['silvester-arena.fame', 'silvester-arena.room']);
  assert.ok(JSON.stringify({ v: 1, rev: 1, keys: out }).length < MAX_CHARS);
});

test('restore ersetzt alle Arena-Schlüssel, lässt fremde stehen', () => {
  const s = memStorage({ 'silvester-arena.a': '1', 'sa.name': 'Max', 'silvester-arena.perf': 'p' });
  restore(s, { rev: 7, keys: { 'silvester-arena.b': '2' } });
  assert.deepEqual(s.dump(), { 'sa.name': 'Max', 'silvester-arena.perf': 'p', 'silvester-arena.b': '2', [REV_KEY]: '7' });
});

test('Hinweis zum anderen Port ist verständlich', () => {
  const t = portNoteText(8080, 8081, true);
  assert.match(t, /Port 8080 ist belegt/);
  assert.match(t, /Port 8081/);
  assert.match(t, /QR-Code/);
  assert.match(t, /gesichert/);
  assert.doesNotMatch(portNoteText(8080, 8081, false), /gesichert/);
});

test('nur der Zeitstempel des Raums geändert → kein Schreiben (höchstens alle 10 Minuten)', () => {
  let t = 1_000_000;
  const room = (savedAt, total = 0) => JSON.stringify({ v: 1, savedAt, seatCounter: 1, players: [{ id: 's1', total }] });
  const bridge = memBridge('');
  const s = memStorage({ 'silvester-arena.room': room(t) });
  const b = startBackup({ bridge, storage: s, now: () => t });
  assert.equal(b.flush(), true);
  for (let i = 0; i < 5; i++) {
    t += 5000;
    s.setItem('silvester-arena.room', room(t));
    assert.equal(b.flush(), false, 'nur savedAt neu');
  }
  assert.equal(bridge.saves, 1);
  s.setItem('silvester-arena.room', room(t, 6));
  assert.equal(b.flush(), true, 'echte Änderung');
  t += STAMP_GAP_MS;
  s.setItem('silvester-arena.room', room(t, 6));
  assert.equal(b.flush(), true, 'nach 10 Minuten Zeitstempel auffrischen');
  assert.equal(bridge.saves, 3);
});

test('im laufenden Spiel höchstens alle 30 s schreiben; flush(true) (Spielende, Lobby, Verstecken) sofort', () => {
  let t = 5_000_000;
  let busy = false;
  const bridge = memBridge('');
  const s = memStorage({ 'silvester-arena.fame': '0' });
  const hide = { fn: null };
  const b = startBackup({ bridge, storage: s, now: () => t, busy: () => busy, onHide: (fn) => { hide.fn = fn; return () => {}; } });
  assert.equal(b.flush(), true);
  busy = true;
  t += 5000;
  s.setItem('silvester-arena.fame', '1');
  assert.equal(b.flush(), false, 'im Spiel: noch nicht');
  t += BUSY_GAP_MS - 5000;
  assert.equal(b.flush(), true, 'nach 30 s');
  t += 1000;
  s.setItem('silvester-arena.fame', '2');
  assert.equal(b.flush(), false);
  assert.equal(b.flush(true), true, 'Spielende/Ergebnis: sofort');
  t += 1000;
  s.setItem('silvester-arena.fame', '3');
  hide.fn();
  assert.equal(JSON.parse(bridge.text).keys['silvester-arena.fame'], '3', 'Seite versteckt: sofort');
  busy = false;
  t += 1000;
  s.setItem('silvester-arena.fame', '4');
  assert.equal(b.flush(), true, 'Lobby: sofort');
});

test('zu großer Eintrag fehlt in der Sicherung, wird beim Einspielen aber nicht gelöscht', () => {
  const big = 'u'.repeat(MAX_CHARS);
  const bridge = memBridge('');
  const s = memStorage({ 'silvester-arena.room': 'r', 'silvester-arena.fame': big });
  const logs = [];
  const b = startBackup({ bridge, storage: s, log: (m) => logs.push(m) });
  assert.equal(b.flush(), true);
  const saved = JSON.parse(bridge.text);
  assert.deepEqual(saved.keys, { 'silvester-arena.room': 'r' });
  assert.deepEqual(saved.dropped, ['silvester-arena.fame']);
  assert.match(logs.join(), /nicht gesichert: silvester-arena.fame/);
  // Neuere Sicherung (anderer Port) wird eingespielt: der lokal noch vorhandene große Eintrag bleibt stehen
  const s2 = memStorage({ 'silvester-arena.room': 'alt', 'silvester-arena.fame': big, 'silvester-arena.wifi': 'w', [REV_KEY]: '0' });
  const b2 = startBackup({ bridge, storage: s2 });
  assert.equal(b2.restored, true);
  assert.equal(s2.getItem('silvester-arena.room'), 'r');
  assert.equal(s2.getItem('silvester-arena.fame'), big);
  assert.equal(s2.getItem('silvester-arena.wifi'), null, 'andere Schlüssel wie bisher ersetzt');
});

test('Schreibzähler: ohne neues Schreiben liest flush den Speicher nicht (Spielwahl per Steuerkreuz kostet nichts)', async () => {
  const { countWrites } = await import('../web/tv/backup.js');
  // Speicher mit Prototyp wie im Browser (Storage.prototype), Lesezugriffe zählen
  class Mem {
    constructor() { this.m = new Map(); this.reads = 0; }
    get length() { this.reads++; return this.m.size; }
    key(i) { this.reads++; return [...this.m.keys()][i] ?? null; }
    getItem(k) { this.reads++; return this.m.has(k) ? this.m.get(k) : null; }
    setItem(k, v) { this.m.set(k, String(v)); }
    removeItem(k) { this.m.delete(k); }
  }
  const writes = countWrites(Mem.prototype);
  assert.equal(countWrites(Mem.prototype)(), writes(), 'zweimal einhängen zählt nicht doppelt');
  const storage = new Mem();
  storage.setItem('silvester-arena.room', '{"a":1}');
  const bridge = memBridge();
  const b = startBackup({ bridge, storage, writes });
  assert.equal(b.flush(true), true);
  storage.reads = 0;
  for (let i = 0; i < 50; i++) assert.equal(b.flush(true), false);
  assert.equal(storage.reads, 0, 'kein Lesen ohne Schreiben');
  // Lobby-Änderung schreibt weiter sofort
  storage.setItem('silvester-arena.room', '{"a":2}');
  assert.equal(b.flush(true), true);
  assert.match(bridge.text, /\\"a\\":2/);
  // Im Spiel gedrosselt: die offene Änderung holt der Takt ohne neues Schreiben nach
  let t = 1_000_000;
  const b2 = startBackup({ bridge: memBridge(), storage, writes, busy: () => true, now: () => t });
  b2.flush(true);
  storage.setItem('silvester-arena.room', '{"a":3}');
  assert.equal(b2.flush(), false, 'gedrosselt');
  t += BUSY_GAP_MS;
  assert.equal(b2.flush(), true, 'nachgeholt, obwohl nichts Neues geschrieben wurde');
});
