// Gemeinsame Hilfen für die Browser-Tests: Dev-Server auf freiem Port, TV + Handys.
// Chromium-Pfad: CHROMIUM=/pfad/zu/chromium (Standard: /usr/bin/chromium)
// Minigolf und Korkenknall in 3D: E2E_GL=1 startet mit Software-WebGL und hängt am TV ?golf=3d&kork=3d an. Dafür braucht es ein Chromium
// mit SwiftShader (z. B. das von Playwright); das von Debian hat kein WebGL und prüft so die 2D-Fassung.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { chromium } from 'playwright-core';
import { useForBrowsers } from './tmp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SHOTS = path.join(ROOT, 'e2e', 'shots');

async function freePort() {
  const probe = createServer().listen(0, '0.0.0.0');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve, reject) => {
    probe.close((error) => { if (error) reject(error); else resolve(); });
  });
  return port;
}

async function startOnPort(port) {
  const proc = spawn(process.execPath, ['server/dev-server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: 'pipe' });
  let stdout = '';
  let stderr = '';
  let cleanup;
  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Server startet nicht auf Port ${port}`)), 8000);
    const onData = (chunk) => {
      stdout += chunk;
      if (stdout.includes('TV:')) resolve();
    };
    const onStderr = (chunk) => { stderr += chunk; };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onStderr);
    proc.once('error', reject);
    // 'close' folgt nach dem Lesen von stderr, auch wenn der Prozess bereits beendet ist.
    proc.once('close', (code, signal) => {
      const error = new Error(`Server auf Port ${port} beendet (${signal ?? code}): ${stderr.trim()}`);
      if (stderr.includes('EADDRINUSE')) error.code = 'EADDRINUSE';
      reject(error);
    });
    cleanup = () => {
      clearTimeout(timeout);
      proc.stdout.off('data', onData);
      proc.stderr.off('data', onStderr);
      proc.stdout.resume();
      proc.stderr.resume();
    };
  });
  try {
    await ready;
    return { base: `http://localhost:${port}`, stop: () => proc.kill() };
  } catch (error) {
    proc.kill();
    throw error;
  } finally {
    cleanup();
  }
}

export async function startServer({ initialPort } = {}) {
  const attempts = 5;
  for (let attempt = 1; ; attempt++) {
    const port = (attempt === 1 ? initialPort : undefined) ?? await freePort();
    try {
      return await startOnPort(port);
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || attempt >= attempts) throw error;
    }
  }
}

/** Startargumente für WebGL ohne Grafikkarte. */
export const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader'];
const GL = process.env.E2E_GL === '1';

export async function launch({ gl = GL } = {}) {
  useForBrowsers(); // alte Temp-Reste weg; Chromium-Profile in den Lauf-Ordner (e2e/tmp.mjs)
  return chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', ...(gl ? GL_ARGS : [])],
  });
}

/** Sammelt Seitenfehler; am Ende muss die Liste leer sein. */
export function watchErrors(page, tag, list) {
  page.on('pageerror', (e) => list.push(`${tag}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('favicon')) list.push(`${tag} console: ${m.text()}`);
  });
}

export async function openTv(browser, base, query = '', errors = []) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await ctx.newPage();
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${base}/tv/${GL ? `${query || '?'}${query ? '&' : ''}golf=3d&kork=3d` : query}`);
  return tv;
}

/** Neues Handy (eigener Browser-Kontext = eigenes Gerät) tritt mit Namen bei (joinAs). */
export async function openPhone(browser, base, name, errors = []) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  watchErrors(p, name, errors);
  await p.goto(`${base}/`);
  if (name) await joinAs(p, name);
  return p;
}

/**
 * Namen tippen und „Mitspielen“. Gibt es schon einen getrennten Platz mit diesem Namen, fragt die Beitrittsseite
 * „Bist du das?“ – der Test-Gast ist dann dieselbe Person mit neuem Handy und holt sich den Platz zurück (früher
 * geschah das ohne Rückfrage).
 */
export async function joinAs(p, name) {
  await p.fill('#name', name);
  await p.click('#go');
  const asked = await p.waitForFunction(() => !document.querySelector('.join-page') || document.querySelector('.join-ask'), null, { timeout: 5000 })
    .then(() => p.locator('.join-ask #ask-yes').count(), () => 0);
  if (asked) await p.click('.join-ask #ask-yes');
}

export async function shot(page, name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

/** Lobby der Leitung: Startweg „Einzelspiel“ wählen (falls noch nicht) – erst dann steht die Spielliste da. */
export async function singleGames(leader) {
  const tile = leader.locator('#mode-single');
  await tile.waitFor();
  if (await tile.getAttribute('aria-pressed') !== 'true') await tile.click();
  await leader.locator('.catalog').waitFor();
}

/** Party-Mix der Leitung: „Mix anpassen“ aufklappen (Ton, Länge, Spiele), falls noch zu. */
export async function mixOptions(leader) {
  const btn = leader.locator('.mix-adjust');
  await btn.waitFor();
  if (await btn.getAttribute('aria-expanded') !== 'true') await btn.click();
  await leader.locator('.mix-more').waitFor();
}

export async function startGame(leader, title, optionLabels = []) {
  await singleGames(leader);
  const card = leader.locator('.catalog .game-card', { hasText: title });
  if (await card.locator('.head').getAttribute('aria-expanded') !== 'true') await card.locator('.head').click();
  // nur Optionsknöpfe: der Kartenkopf enthält auch Zahlen („ca. 5 Min“)
  for (const label of optionLabels) await card.locator('.seg button', { hasText: label }).first().click();
  await leader.click('#party-start'); // Fußknopf folgt der offenen Karte
  await skipRules(leader);
}

/** Ergebnis: warten, bis die Ehrung steht. Vorher führt „Weiter“ erst zum Endbild (web/tv/screens.js, skipResultsShow). */
export const ceremonyDone = (tv) => tv.waitForSelector('.results.replay', { timeout: 15_000 });

/** Regelkarte (erstes Spiel einer Sorte am Abend) per „Los geht’s!“ überspringen, falls sie kommt. */
export async function skipRules(leader) {
  const go = leader.locator('.rules-phone #go');
  try {
    await go.waitFor({ timeout: 2500 });
    await go.click();
  } catch { /* keine Regelkarte */ }
}

/** Einstellungsblatt der Spielleitung öffnen (falls noch zu) und das Blatt zurückgeben. */
export async function openSettings(leader) {
  const sheet = leader.locator('.settings-sheet');
  if (!(await sheet.count())) await leader.click('#settings-open');
  await sheet.waitFor();
  return sheet;
}

/** Segment im Einstellungsblatt wählen, z. B. setting(anna, 'Musik', 'Normal'). */
export async function setting(leader, group, choice) {
  const sheet = await openSettings(leader);
  await openPick(sheet, group);
  await sheet.locator(`.seg[aria-label="${group}"] button:text-is("${choice}")`).click();
}

/** Geschlossene Einstellungszeile (zeigt nur den aktuellen Wert) aufklappen, z. B. openPick(sheet, 'Musik'). */
export async function openPick(sheet, label) {
  const row = sheet.locator('.set-pick', { hasText: label });
  if (await row.count() && await row.getAttribute('aria-expanded') !== 'true') await row.click();
}

/** Spielleitung über das Einstellungsblatt abgeben. */
export async function handOver(leader, name) {
  const sheet = await openSettings(leader);
  await sheet.locator('button', { hasText: 'Spielleitung abgeben' }).click();
  await leader.click(`.modal .hand-to[data-name="${name}"]`);
}

export async function leaderMenu(leader, item) {
  await leader.click('#menu-btn');
  // Rundenspiele heißen „Überspringen“, Spiele mit Zügen (Minigolf, Malen & Raten) „Zug überspringen“
  if (item === 'Zug überspringen') return leader.click('.sheet >> text=/^(Zug überspringen|Überspringen)$/');
  await leader.click(`.sheet >> text=${item}`);
}

/** Golf: Schlag per Ziehen auf dem Pad (angle in rad, power 0..1). */
export async function golfShot(phone, angle = 0, power = 0.5) {
  await phone.waitForSelector('.pad');
  const pad = await phone.locator('.pad').boundingBox();
  const x0 = pad.x + pad.width / 2;
  const y0 = pad.y + pad.height / 2;
  const len = power * Math.min(pad.width, pad.height) * 0.45;
  await phone.mouse.move(x0, y0);
  await phone.mouse.down();
  await phone.mouse.move(x0 + Math.cos(angle) * len, y0 + Math.sin(angle) * len, { steps: 6 });
  await phone.mouse.up();
}

/**
 * Endzustand einer Auflösung (alle endlichen Animationen fertig, keine fliegenden Punkte mehr): Münzen, Stempel und
 * Stimm-Pins liegen auf keiner Textzeile und keinem fremden Stimm-Pin (Review-Befund C10).
 */
export async function settledOverlaps(tv, { text, marks, pins = '' }) {
  await tv.waitForFunction(() => !document.querySelector('.fly-pt')
    && document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity), null, { timeout: 15_000, polling: 200 });
  return tv.evaluate(({ text, marks, pins }) => {
    const hit = (a, b, pad = 2) => a.left < b.right - pad && b.left < a.right - pad && a.top < b.bottom - pad && b.top < a.bottom - pad;
    const lines = [];
    for (const el of document.querySelectorAll(text)) {
      const range = document.createRange();
      range.selectNodeContents(el);
      for (const r of range.getClientRects()) if (r.width > 4) lines.push({ r, what: `Text „${el.textContent.slice(0, 30)}“` });
    }
    const deco = [...document.querySelectorAll(marks)].map((el) => ({ el, r: el.getBoundingClientRect(), what: `${el.className} „${el.textContent.trim()}“` }));
    const heads = [...(pins ? document.querySelectorAll(pins) : [])].map((el) => ({ el, r: el.getBoundingClientRect(), what: `Pin ${el.title || el.className}` }));
    const out = [];
    for (const d of deco) {
      for (const l of lines) if (hit(d.r, l.r)) out.push(`${d.what} liegt auf ${l.what}`);
      for (const p of heads) if (!p.el.contains(d.el) && hit(d.r, p.r, 6)) out.push(`${d.what} liegt auf ${p.what}`);
    }
    return out;
  }, { text, marks, pins });
}

/** Wichtige Schrift innerhalb der 3-%-Randschablone (57,6 px / 32,4 px der 1920er-Bühne)? */
export const outsideSafe = (tv, root = 'body') => tv.evaluate((root) => {
  const app = document.getElementById('app').getBoundingClientRect();
  const s = app.width / 1920;
  const box = { left: app.left + 57.6 * s, right: app.right - 57.6 * s, top: app.top + 32.4 * s, bottom: app.bottom - 32.4 * s };
  const out = [];
  const walk = document.createTreeWalker(document.querySelector(root), NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.data.trim()) continue;
    const el = n.parentElement;
    if (el.closest('#debug, #perf-badge, [hidden], .sh-p .cn') || getComputedStyle(el).visibility === 'hidden' || Number(getComputedStyle(el).opacity) === 0) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width < 2) continue;
      if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) out.push(`„${n.data.trim().slice(0, 30)}“ ${Math.round(r.left / s)},${Math.round(r.top / s)}–${Math.round(r.right / s)},${Math.round(r.bottom / s)}`);
    }
  }
  return out;
}, root);

/** Scrollbalken? (Dokument größer als das Fenster) */
export const scrollbars = (page) => page.evaluate(() => {
  const d = document.documentElement;
  return d.scrollWidth > innerWidth + 0.5 || d.scrollHeight > innerHeight + 0.5 || document.body.scrollWidth > innerWidth + 0.5;
});
