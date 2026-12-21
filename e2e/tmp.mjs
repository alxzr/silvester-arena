// Temp-Ordner aller Tests und Skripte an EINER Stelle: <System-Temp>/silvester-arena/.
//
// - tmpDir('ab')            eigener Ordner, wird beim Prozessende (auch Fehler, SIGINT, SIGTERM) gelöscht
// - keepTmp(dir) / tmpDir('wav', { keep }) bleibt liegen (Ausgabe zum Ansehen) – der Aufrufer sagt, wo; nach 6 h räumt sweepStale() ihn weg
// - useForBrowsers()        leitet Chromium/Playwright (Profile, Artefakte) per TMPDIR in einen Lauf-Ordner dieses Prozesses
// - sweepStale()            löscht Reste im Elternordner, die älter als 6 h sind; nie jüngere (parallele Läufe)
//   und nie Ordner eines noch laufenden Prozesses (PID im Namen).
// Gelöscht wird ausschließlich unterhalb des Elternordners; jeder Pfad wird vorher geprüft.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// useForBrowsers() verbiegt TMPDIR – den ursprünglichen Ort merken (auch für Kindprozesse)
const BASE = process.env.ARENA_TMP_BASE || os.tmpdir();
export const TMP_ROOT = path.join(BASE, 'silvester-arena');
export const MAX_AGE_MS = 6 * 60 * 60 * 1000;

const owned = new Set();
let hooked = false;
let browserDir = null;

/** Liegt p echt unterhalb von root (nicht root selbst, kein ../-Ausbruch)? */
export function isInside(root, p) {
  const rel = path.relative(path.resolve(root), path.resolve(p));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** Löscht einen Ordner – nur wenn er unterhalb von root liegt, sonst Fehler. */
export function removeTmp(dir, root = TMP_ROOT) {
  if (!isInside(root, dir)) throw new Error(`Temp-Aufräumen verweigert: ${dir} liegt nicht in ${root}`);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  owned.delete(dir);
}

// Bleiben registriert: beim Signal wird schon geräumt, beim 'exit' noch einmal – Chromium legt sein Profil beim
// Schließen (Playwrights eigener Signal-Handler) ggf. neu an.
function cleanup() {
  for (const dir of owned) {
    try {
      if (isInside(TMP_ROOT, dir)) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    } catch { /* best effort beim Beenden */ }
  }
}

/** exit/SIGINT/SIGTERM räumen auf. Gibt es weitere Signal-Handler (z. B. Playwright), beenden die den Prozess. */
function hook() {
  if (hooked) return;
  hooked = true;
  process.on('exit', cleanup);
  for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
    process.once(sig, () => {
      cleanup();
      if (process.listenerCount(sig) === 0) process.exit(code);
    });
  }
}

/**
 * Neuer Ordner <TMP_ROOT>/<prefix>-<pid>-XXXXXX.
 * keep: true → bleibt nach Prozessende liegen (nur für Ausgaben, die jemand ansehen will).
 */
export function tmpDir(prefix, { keep = false, root = TMP_ROOT } = {}) {
  fs.mkdirSync(root, { recursive: true });
  const dir = fs.mkdtempSync(path.join(root, `${prefix}-${process.pid}-`));
  if (!keep && root === TMP_ROOT) {
    owned.add(dir);
    hook();
  }
  return dir;
}

/** Ordner doch behalten (z. B. erst nach erfolgreichem Lauf): beim Prozessende nicht mehr löschen. */
export function keepTmp(dir) {
  owned.delete(dir);
}

const pidAlive = (pid) => {
  if (!pid || pid === process.pid) return pid === process.pid;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};

/**
 * Löscht Einträge direkt in root, deren Änderungszeit älter als maxAgeMs ist und deren Prozess (PID im Namen)
 * nicht mehr läuft. Symlinks werden als Link gelöscht, nie ihr Ziel. Gibt die gelöschten Pfade zurück.
 */
export function sweepStale({ root = TMP_ROOT, maxAgeMs = MAX_AGE_MS, now = Date.now() } = {}) {
  let names;
  try { names = fs.readdirSync(root); } catch { return []; }
  const removed = [];
  for (const name of names) {
    const p = path.join(root, name);
    let st;
    try { st = fs.lstatSync(p); } catch { continue; }
    if (now - st.mtimeMs <= maxAgeMs) continue;
    const pid = Number(name.match(/-(\d+)-[^-]+$/)?.[1]);
    if (pidAlive(pid)) continue;
    try {
      removeTmp(p, root);
      removed.push(p);
    } catch { /* gleichzeitig von einem anderen Lauf gelöscht o. Ä. */ }
  }
  return removed;
}

let swept = false;
/** Einmal je Prozess: alte Reste wegräumen (Start von e2e, soak, shots, Report-Skripten). */
export function sweepOnce() {
  if (swept) return;
  swept = true;
  const removed = sweepStale();
  if (removed.length) console.log(`# Temp: ${removed.length} alte Reste in ${TMP_ROOT} gelöscht`);
}

/**
 * Chromium und Playwright legen Profile/Artefakte in os.tmpdir() bzw. $TMPDIR ab und lassen sie bei abgebrochenen
 * Läufen liegen. Ab hier landen sie in einem Lauf-Ordner dieses Prozesses, der beim Ende mitgelöscht wird.
 */
export function useForBrowsers() {
  sweepOnce();
  if (!browserDir) {
    browserDir = tmpDir('run');
    process.env.ARENA_TMP_BASE = BASE;
    process.env.TMPDIR = browserDir;
  }
  return browserDir;
}
