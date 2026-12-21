// Sicherung des TV-Speichers in der Android-App (Brücke `ArenaBackup`, siehe MainActivity.kt).
//
// Alles Gespeicherte der TV-Seite (Plätze/Punkte des Abends, Ruhmeshalle, eigene Begriffe, „schon gespielt“,
// WLAN-Code, Einstellungen) liegt im localStorage der WebView – und der hängt an der Adresse
// http://127.0.0.1:<port>. Muss die App auf einen anderen Port ausweichen (8080 belegt), wäre alles „weg“.
// Darum spiegelt diese Datei die Arena-Schlüssel gedrosselt in eine Datei der App und stellt sie beim Start
// wieder her. Ohne Brücke (Dev-Server, Browser, Tests) passiert nichts.
//
// Muss als ERSTES Modul von main.js geladen werden: Andere Module lesen den localStorage schon beim Laden.
//
// Regel fürs Wiederherstellen (siehe decide()):
//  - localStorage ohne Arena-Daten (neuer Port, WebView-Daten gelöscht) → Sicherung einspielen.
//  - Sicherung neuer als der localStorage → einspielen. „Neuer“ heißt: höhere Revisionsnummer. Jede gespeicherte
//    Änderung zählt sie hoch und merkt sie sich auch im localStorage. So erkennt die Seite den Fall
//    „Abend lief auf 8081, heute ist 8080 wieder frei, dort liegt aber der Stand von vorgestern“ – ohne Uhrzeit
//    (die TV-Uhr kann springen). Ein bloßes „nur wenn leer“ würde hier den neueren Stand mit dem alten
//    überschreiben.
//  - Sonst bleibt der localStorage (er ist höchstens ein paar Sekunden neuer als die Sicherung).

/** Schlüssel der TV-Seite: alles mit diesen Präfixen (silvester-arena.room, arena.audio, …). */
export const PREFIXES = ['silvester-arena.', 'arena.'];
/** Nicht sichern: Grafik-Messwerte gelten nur für ein Gerät/einen Build und werden ohnehin neu ermittelt. */
export const SKIP = ['silvester-arena.perf'];
/** Revision des localStorage-Stands (selbst nicht Teil der Sicherung). */
export const REV_KEY = 'silvester-arena.backupRev';
/** Obergrenze der Sicherung in Zeichen (die App lehnt größere ab, siehe BackupStore.kt). */
export const MAX_CHARS = 1_000_000;
/** So oft wird nach Änderungen geschaut (gedrosselt); beim Verstecken der Seite sofort. */
export const INTERVAL_MS = 5000;
/** Im laufenden Spiel höchstens so oft schreiben (Spielende, Ergebnis und Lobby sichern sofort, siehe flush). */
export const BUSY_GAP_MS = 30_000;
/** Ändert sich nur der Zeitstempel `savedAt` des Raums, wird höchstens so oft geschrieben (hält ihn grob aktuell). */
export const STAMP_GAP_MS = 10 * 60_000;
const ROOM_KEY = 'silvester-arena.room';

export function isArenaKey(key) {
  return typeof key === 'string' && key !== REV_KEY && !SKIP.includes(key) && PREFIXES.some((p) => key.startsWith(p));
}

function keysOf(storage) {
  const out = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (isArenaKey(k)) out.push(k);
  }
  return out.sort();
}

/** Alle Arena-Schlüssel als Objekt (sortiert – gleiche Daten ergeben denselben Text). */
export function collect(storage) {
  const keys = {};
  for (const k of keysOf(storage)) {
    const v = storage.getItem(k);
    if (v != null) keys[k] = v;
  }
  return keys;
}

/** Vergleichstext ohne den Zeitstempel des Raums – der ändert sich bei jedem Speichern, ohne dass sich etwas getan hat. */
export function comparable(keys) {
  const room = keys[ROOM_KEY];
  return JSON.stringify(typeof room === 'string' ? { ...keys, [ROOM_KEY]: room.replace(/"savedAt":-?[\d.e+]+/, '"savedAt":0') } : keys);
}

/** Passt die Sicherung nicht unter die Grenze, fallen die größten Einträge weg (statt gar nichts zu sichern). */
export function fit(keys, max = MAX_CHARS) {
  const out = { ...keys };
  const size = () => JSON.stringify(out).length + 64;
  const bySize = Object.keys(out).sort((a, b) => out[b].length - out[a].length);
  while (size() > max && bySize.length) delete out[bySize.shift()];
  return out;
}

/** Sicherungstext der App → { rev, keys } oder null, wenn leer/kaputt. */
export function parseBackup(text) {
  if (!text) return null;
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!data || data.v !== 1 || !(data.rev > 0) || !data.keys || typeof data.keys !== 'object') return null;
  const keys = {};
  for (const k of Object.keys(data.keys)) if (isArenaKey(k) && typeof data.keys[k] === 'string') keys[k] = data.keys[k];
  // dropped: zu große Einträge, die nicht in die Sicherung passten (beim Einspielen nicht löschen)
  const dropped = Array.isArray(data.dropped) ? data.dropped.filter((k) => isArenaKey(k) && !(k in keys)) : [];
  return dropped.length ? { rev: Math.floor(data.rev), keys, dropped } : { rev: Math.floor(data.rev), keys };
}

export function localRev(storage) {
  const n = Number(storage.getItem(REV_KEY));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** 'restore' oder 'keep' – Begründung oben im Dateikopf. */
export function decide({ rev, count, backup }) {
  if (!backup || !Object.keys(backup.keys).length) return 'keep';
  if (count === 0) return 'restore';
  return backup.rev > rev ? 'restore' : 'keep';
}

/** Ersetzt alle Arena-Schlüssel durch die der Sicherung (ausgenommen Einträge, die für die Sicherung zu groß waren). */
export function restore(storage, backup) {
  const keep = new Set(backup.dropped ?? []);
  for (const k of keysOf(storage)) if (!keep.has(k)) storage.removeItem(k);
  for (const k of Object.keys(backup.keys)) storage.setItem(k, backup.keys[k]);
  storage.setItem(REV_KEY, String(backup.rev));
}

/**
 * Verbindet localStorage und Brücke: stellt beim Start wieder her und spiegelt danach gedrosselt.
 * busy(): läuft gerade ein Spiel? Dann schreibt der Takt höchstens alle BUSY_GAP_MS (Schreiben kostet auf langsamen
 * TV-Speichern spürbar Zeit); flush(true) – Seite versteckt, Spielende, Lobby – schreibt sofort.
 * writes: Schreibzähler des Speichers (jedes setItem/removeItem zählt hoch). Hat sich seit dem letzten Vergleich nichts
 * geändert, liest flush den Speicher gar nicht erst (Spielwahl per Steuerkreuz ruft persist() bei jedem Schritt).
 * @param {{bridge: {load(): string, save(json: string): boolean}, storage: Storage, every?: Function, onHide?: Function, log?: Function, busy?: Function, now?: Function, writes?: () => number}} o
 * @returns {{restored: boolean, flush(force?: boolean): boolean, stop(): void} | null}
 */
export function startBackup({ bridge, storage, every = null, onHide = null, log = () => {}, busy = () => false, now = Date.now, writes = null }) {
  if (!bridge || typeof bridge.load !== 'function' || typeof bridge.save !== 'function' || !storage) return null;
  let restored = false;
  let backupRev = 0;
  try {
    const backup = parseBackup(String(bridge.load() || ''));
    backupRev = backup?.rev ?? 0;
    const rev = localRev(storage);
    if (decide({ rev, count: keysOf(storage).length, backup }) === 'restore') {
      restore(storage, backup);
      restored = true;
      log(`Sicherung eingespielt (Stand ${backup.rev}, vorher ${rev})`);
    }
  } catch (e) {
    log(`Sicherung nicht lesbar: ${e?.message || e}`);
  }

  // Text der Schlüssel, der sicher in der App liegt; null = unbekannt → beim ersten Takt einmal schreiben
  let last = null;
  let lastSame = null; // dasselbe ohne Zeitstempel des Raums (siehe comparable)
  let lastAt = -Infinity; // wann zuletzt geschrieben wurde
  let seen = null; // Schreibzähler beim letzten Vergleich, der nichts mehr offen ließ (null = unbekannt)
  const count = () => { try { return writes ? writes() : null; } catch { return null; } };
  if (restored) {
    try {
      const keys = fit(collect(storage));
      last = JSON.stringify(keys);
      lastSame = comparable(keys);
      lastAt = now();
      seen = count();
    } catch { /* gesperrt */ }
  }

  const flush = (force = false) => {
    try {
      const w = count();
      if (w != null && w === seen) return false; // seit dem letzten Vergleich nichts geschrieben → nichts zu tun
      const all = collect(storage);
      const keys = fit(all);
      const text = JSON.stringify(keys);
      if (text === last) {
        seen = w;
        return false;
      }
      if (!backupRev && !Object.keys(keys).length) {
        seen = w;
        return false; // noch nichts zu sichern
      }
      const t = now();
      const same = comparable(keys);
      if (same === lastSame && t - lastAt < STAMP_GAP_MS) {
        seen = w; // nur `savedAt` neu – das nächste echte Schreiben stößt wieder an
        return false;
      }
      // im Spiel: später (spätestens bei Spielende) – `seen` bleibt, damit der Takt es ohne neues Schreiben nachholt
      if (!force && busy() && t - lastAt < BUSY_GAP_MS) return false;
      const dropped = Object.keys(all).filter((k) => !(k in keys));
      if (dropped.length) log(`Zu groß für die Sicherung, nicht gesichert: ${dropped.join(', ')}`);
      const rev = Math.max(localRev(storage), backupRev) + 1;
      if (!bridge.save(JSON.stringify(dropped.length ? { v: 1, rev, keys, dropped } : { v: 1, rev, keys }))) return false;
      storage.setItem(REV_KEY, String(rev));
      backupRev = rev;
      last = text;
      lastSame = same;
      lastAt = t;
      seen = count(); // nach dem eigenen setItem (Revision)
      return true;
    } catch (e) {
      log(`Sicherung fehlgeschlagen: ${e?.message || e}`);
      return false;
    }
  };

  const stopTimer = every ? every(() => flush()) : null;
  const stopHide = onHide ? onHide(() => flush(true)) : null;
  return {
    restored,
    flush,
    stop() { stopTimer?.(); stopHide?.(); },
  };
}

// ---- Hinweis „anderer Port“ (bleibt in der Lobby stehen statt eines kurzen Toasts) ----------------

/** Text des Hinweises – `saved`: ob die Sicherung läuft (dann ist nichts verloren). */
export function portNoteText(preferred, actual, saved) {
  return `Port ${preferred} ist belegt (andere App?) – heute läuft die Arena auf Port ${actual}. `
    + 'Verbindet eure Handys neu per QR-Code.'
    + (saved ? ' Euer Stand ist gesichert.' : '');
}

/** Kurzfassung für den schmalen QR-Zettel der Auswahl-Lobby (die lange Fassung steht beim Ankommen). */
export function portNoteShort(preferred, actual, saved) {
  return `Port ${preferred} belegt, heute ${actual}: Handys neu per QR-Code verbinden`
    + (saved ? ' – euer Stand ist gesichert.' : '.');
}

/**
 * Hinweis „anderer Port“: { preferred, actual, saved } oder null. Die Lobby zeichnet ihn selbst (web/tv/screens.js) –
 * je nach Lobby-Zustand an einer freien Stelle; außerhalb der Lobby (auch Ruhmeshalle und Galerie) gibt es ihn nicht.
 */
export let portNote = null;

function showPortNote(preferred, actual, saved) {
  if (!(preferred > 0) || !(actual > 0) || preferred === actual) return;
  portNote = { preferred, actual, saved };
  backupHooks.portNote();
}

// ---- Laufzeit im TV ----------------------------------------------------------------------------

/**
 * Schreibzähler für localStorage: zählt jedes setItem/removeItem/clear dieser Seite (alle Module, die speichern).
 * Billige Änderungs-Erkennung für flush – ohne jeden Aufrufer einzeln anfassen zu müssen.
 */
export function countWrites(proto) {
  let n = 0;
  if (!proto || proto.__arenaWrites) return () => (proto?.__arenaWrites ? proto.__arenaWrites() : null);
  for (const name of ['setItem', 'removeItem', 'clear']) {
    const orig = proto[name];
    if (typeof orig !== 'function') continue;
    proto[name] = function counted(...args) {
      n++;
      return orig.apply(this, args);
    };
  }
  Object.defineProperty(proto, '__arenaWrites', { value: () => n, configurable: true });
  return () => n;
}

/** Setzt main.js: läuft gerade ein Spiel? (Dieses Modul lädt vor main.js, darum als nachträglicher Haken.) */
export const backupHooks = { busy: () => false, portNote: () => {} };

function boot() {
  if (typeof window === 'undefined') return null;
  let storage = null;
  try { storage = window.localStorage; } catch { /* gesperrt */ }
  const b = startBackup({
    bridge: window.ArenaBackup,
    storage,
    every: (fn) => { const t = setInterval(fn, INTERVAL_MS); return () => clearInterval(t); },
    onHide: (fn) => {
      const vis = () => { if (document.visibilityState === 'hidden') fn(); };
      document.addEventListener('visibilitychange', vis);
      addEventListener('pagehide', fn);
      return () => { document.removeEventListener('visibilitychange', vis); removeEventListener('pagehide', fn); };
    },
    log: (m) => console.info(`[backup] ${m}`),
    busy: () => backupHooks.busy(),
    writes: typeof Storage === 'undefined' ? null : countWrites(Storage.prototype),
  });
  // Die App meldet nach dem Laden, wenn sie auf einen anderen Port ausweichen musste (MainActivity.kt)
  window.__arenaPortNote = (preferred, actual) => showPortNote(preferred, actual, !!b);
  // „Beenden“ in der App: erst sofort sichern, dann stoppt sie den Server (MainActivity.quit)
  window.__arenaFlush = () => { b?.flush(true); return true; };
  return b;
}

export const backup = boot();
