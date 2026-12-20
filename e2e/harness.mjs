// Gemeinsame Hilfen für die Browser-Tests: Dev-Server auf freiem Port, TV + Handys.
// Chromium-Pfad: CHROMIUM=/pfad/zu/chromium (Standard: /usr/bin/chromium)
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SHOTS = path.join(ROOT, 'e2e', 'shots');

export async function startServer() {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn(process.execPath, ['server/dev-server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: 'pipe' });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Server startet nicht')), 8000);
    proc.stdout.on('data', (d) => { if (String(d).includes('TV:')) { clearTimeout(t); resolve(); } });
  });
  return { base: `http://localhost:${port}`, stop: () => proc.kill() };
}

export async function launch() {
  return chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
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
  await tv.goto(`${base}/tv/${query}`);
  return tv;
}

/** Neues Handy (eigener Browser-Kontext = eigenes Gerät) tritt mit Namen bei. */
export async function openPhone(browser, base, name, errors = []) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  watchErrors(p, name, errors);
  await p.goto(`${base}/`);
  if (name) {
    await p.fill('#name', name);
    await p.click('#go');
  }
  return p;
}

export async function shot(page, name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

export async function startGame(leader, title, optionLabels = []) {
  const card = leader.locator('.catalog .game-card', { hasText: title });
  if (await card.locator('.head').getAttribute('aria-expanded') !== 'true') await card.locator('.head').click();
  for (const label of optionLabels) await card.locator('button', { hasText: label }).first().click();
  await card.locator('button', { hasText: 'Los geht' }).click();
  await skipRules(leader);
}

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
  await sheet.locator(`.seg[aria-label="${group}"] button:text-is("${choice}")`).click();
}

/** Spielleitung über das Einstellungsblatt abgeben. */
export async function handOver(leader, name) {
  const sheet = await openSettings(leader);
  await sheet.locator('button', { hasText: 'Spielleitung abgeben' }).click();
  await leader.click(`.modal button:text-is("${name}")`);
}

export async function leaderMenu(leader, item) {
  await leader.click('text=☰ Menü');
  // Rundenspiele heißen „Überspringen“, Spiele mit Zügen (Minigolf, Malen & Raten) „Zug überspringen“
  if (item === 'Zug überspringen') return leader.click('.sheet >> text=/^⏭️ (Zug überspringen|Überspringen)$/');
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
