// Screenshots für die README erzeugen: inszenierte Szenen mit vier Handys (npm run shots).
// Ergebnis: docs/screenshots/*.jpg (TV 1280×720, Handys 780×1560).
import fs from 'node:fs';
import path from 'node:path';
import { startServer, launch, openPhone, startGame, leaderMenu, golfShot } from '../e2e/harness.mjs';
import { tmpDir } from '../e2e/tmp.mjs';

// SHOTS_OUT=… für Probeläufe; SHOTS_OUT=tmp → Ordner unter <Temp>/silvester-arena/ (nach 6 h automatisch weg)
const OUT = process.env.SHOTS_OUT === 'tmp' ? tmpDir('shots', { keep: true }) : path.resolve(process.env.SHOTS_OUT || 'docs/screenshots');
fs.mkdirSync(OUT, { recursive: true });

const server = await startServer();
const browser = await launch();
const errors = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function snap(page, name) {
  await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 80 });
  console.log('📸', name);
}

async function openTv(query) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 / 3 });
  const tv = await ctx.newPage();
  tv.on('pageerror', (e) => errors.push(`tv: ${e.message}`));
  await tv.goto(`${server.base}/tv/${query}`);
  return tv;
}

/** Strich auf einer Zeichenfläche (Koordinaten 0…1). */
async function stroke(p, sel, pts) {
  const c = await p.locator(sel).boundingBox();
  const at = ([x, y]) => [c.x + x * c.width, c.y + y * c.height];
  await p.mouse.move(...at(pts[0]));
  await p.mouse.down();
  for (const q of pts.slice(1)) await p.mouse.move(...at(q), { steps: 3 });
  await p.mouse.up();
}
const circle = (cx, cy, rx, ry = rx, n = 28) => Array.from({ length: n + 1 }, (_, i) => [cx + Math.cos((i / n) * 2 * Math.PI) * rx, cy + Math.sin((i / n) * 2 * Math.PI) * ry]);

async function abort(leader) {
  await leaderMenu(leader, 'Spiel beenden');
  await leader.click('.modal-buttons >> text=Beenden');
  await wait(1200);
}

async function typeNumber(p, digits) {
  await p.waitForSelector('.kit-keys');
  for (const d of digits) await p.click(`.kit-keys button:text-is("${d}")`);
  await p.click('.kit-send');
}

try {
  const tv = await openTv('?season=on');
  const names = ['Anna', 'Ben', 'Cleo', 'Dave'];
  const phones = [];
  for (const n of names) phones.push(await openPhone(browser, server.base, n, errors));
  const [anna, ben, cleo, dave] = phones;
  await tv.waitForSelector('.slot.filled >> nth=3');

  // Avatare: drei Figuren und ein Mensch, mit Hut, Brille und Blick
  const looks = [['figur', { id: 'fuchs', hat: 'kopfhoerer' }], ['figur', { id: 'oktopus', glasses: 'sonne' }], ['mensch', { hair: 'locken', look: 'froh' }], ['figur', { id: 'toast', hat: 'cowboy' }]];
  for (const [i, p] of phones.entries()) {
    const [kind, parts] = looks[i];
    await p.click('.avatar-nudge');
    await p.click(`.av-kind [data-v="${kind}"]`);
    for (const [part, value] of Object.entries(parts)) {
      await p.click(`.av-subs [data-v="${part}"]`);
      await p.click(`.av-tile[data-v="${value}"]`);
    }
    await wait(400);
    if (i === 0) await snap(p, 'phone-avatar');
    await p.click('#save');
  }
  await tv.waitForSelector('.slot .avatar[data-hat="cowboy"]');
  await wait(800);
  await snap(tv, 'tv-lobby');
  await snap(anna, 'phone-lobby');

  // ---- Minigolf ----
  await startGame(anna, 'Minigolf', ['3 (kurz)']);
  let golfer = null;
  for (let i = 0; i < 40 && !golfer; i++) {
    for (const p of phones) if (await p.locator('.pad').count()) golfer = p;
    if (!golfer) await wait(300);
  }
  await golfShot(golfer, 0.2, 0.5);
  await wait(2500);
  let next = null;
  for (let i = 0; i < 40 && !next; i++) {
    for (const p of phones) if (p !== golfer && (await p.locator('.pad').count())) next = p;
    if (!next) await wait(300);
  }
  // Zielen (gedrückt halten) → TV zeigt die Vorschau
  const pad = await next.locator('.pad').boundingBox();
  const x0 = pad.x + pad.width / 2;
  const y0 = pad.y + pad.height / 2;
  await next.mouse.move(x0, y0);
  await next.mouse.down();
  await next.mouse.move(x0 + pad.width * 0.22, y0 - pad.height * 0.12, { steps: 8 });
  await wait(600);
  await snap(tv, 'tv-golf');
  await snap(next, 'phone-golf');
  await next.mouse.up();
  await wait(1500);
  await abort(anna);

  // ---- Haubenalarm ----
  await startGame(anna, 'Haubenalarm', ['60 s']);
  for (const p of phones) await p.waitForSelector('.tp-j', { timeout: 10000 });
  await wait(3500);
  const moves = [['ArrowRight', ' '], ['ArrowLeft'], [' ', 'ArrowRight'], ['ArrowLeft', ' ']];
  for (let k = 0; k < 6; k++) {
    for (const [i, p] of phones.entries()) {
      const keys = moves[(i + k) % moves.length];
      for (const key of keys) await p.keyboard.down(key);
    }
    await wait(700);
    for (const [i, p] of phones.entries()) for (const key of moves[(i + k) % moves.length]) await p.keyboard.up(key);
  }
  await snap(tv, 'tv-tiel');
  await snap(phones[1], 'phone-tiel');
  await leaderMenu(anna, 'Zug überspringen');
  await phones[0].waitForSelector('.tw-pad:not([disabled])', { timeout: 20000 });
  const notes = (await phones[0].locator('.tiel-wh').getAttribute('data-melody')).split(',').map(Number);
  await phones[0].locator(`.tw-pad[data-n="${notes[0]}"]`).dispatchEvent('pointerdown');
  await wait(400);
  await snap(tv, 'tv-tiel-finale');
  await snap(phones[0], 'phone-tiel-finale');
  await abort(anna);

  // ---- Korkenknall ----
  await startGame(anna, 'Korkenknall', ['60 s']);
  for (const p of phones) await p.waitForSelector('.kp-pad', { timeout: 10000 });
  await wait(3500);
  const sling = async (p, angle, power, release = true) => {
    const pad = await p.locator('.kp-pad').boundingBox();
    const x0 = pad.x + pad.width / 2;
    const y0 = pad.y + pad.height * 0.4;
    const len = power * Math.min(pad.width, pad.height) * 0.42;
    await p.mouse.move(x0, y0);
    await p.mouse.down();
    await p.mouse.move(x0 - Math.cos(angle) * len, y0 - Math.sin(angle) * len, { steps: 5 });
    if (release) await p.mouse.up();
  };
  for (let k = 0; k < 9; k++) {
    for (const [i, p] of phones.entries()) await sling(p, -Math.PI / 2 + (i - 1.5) * 0.22 + Math.sin(k * 1.7 + i) * 0.3, 0.6 + 0.3 * ((k + i) % 3) / 2);
    await wait(450);
  }
  await sling(phones[2], -1.25, 0.8, false);
  await wait(400);
  await snap(tv, 'tv-kork');
  await snap(phones[2], 'phone-kork');
  await phones[2].mouse.up();
  await abort(anna);

  // ---- Malen & Raten ----
  await startGame(anna, 'Malen');
  await anna.waitForSelector('.choice');
  await anna.locator('.choice').first().click();
  await anna.waitForSelector('.board canvas');
  const board = '.board canvas';
  const color = (i) => anna.locator('.palette .c').nth(i).click();
  // Schneemann mit Hut und Möhrennase, dazu Rakete im Hintergrund
  await color(0);
  await stroke(anna, board, circle(0.32, 0.72, 0.11, 0.15));
  await stroke(anna, board, circle(0.32, 0.43, 0.08, 0.11));
  await stroke(anna, board, [[0.24, 0.31], [0.4, 0.31]]);
  await stroke(anna, board, [[0.27, 0.31], [0.27, 0.2], [0.37, 0.2], [0.37, 0.31]]);
  await color(1);
  await stroke(anna, board, [[0.32, 0.44], [0.38, 0.46], [0.32, 0.47]]);
  await color(4);
  await stroke(anna, board, [[0.7, 0.8], [0.7, 0.35], [0.75, 0.22], [0.8, 0.35], [0.8, 0.8], [0.7, 0.8]]);
  await color(2);
  await stroke(anna, board, [[0.72, 0.82], [0.7, 0.92]]);
  await stroke(anna, board, [[0.75, 0.82], [0.75, 0.95]]);
  await stroke(anna, board, [[0.78, 0.82], [0.8, 0.92]]);
  await ben.waitForSelector('#g');
  for (const [p, g] of [[ben, 'Rakete'], [cleo, 'Schneemann'], [dave, 'Silvester']]) {
    await p.fill('#g', g);
    await p.click('#send');
  }
  await wait(1200);
  await snap(tv, 'tv-draw');
  await snap(ben, 'phone-draw-guess');
  await snap(anna, 'phone-draw-canvas');
  await abort(anna);

  // ---- Schätzeisen (komplett – für Ergebnis und Siegerehrung) ----
  await startGame(anna, 'Schätzeisen', ['5']);
  for (let round = 0; round < 5; round++) {
    await anna.waitForSelector('.kit-keys', { timeout: 20000 });
    const tips = ['120', '95', '300', '42'];
    for (const [i, p] of phones.entries()) await typeNumber(p, String(Number(tips[i]) * (round + 1)));
    await tv.waitForSelector('.rounds-reveal', { timeout: 10000 });
    if (round === 0) {
      await wait(4500);
      await snap(tv, 'tv-estimate');
      await snap(cleo, 'phone-estimate-result');
    }
    await tv.waitForFunction(() => !document.querySelector('.rounds-reveal'), null, { timeout: 20000 });
  }
  await tv.waitForSelector('.results, .result-screen, .podium, .rank', { timeout: 20000 }).catch(() => {});
  await wait(7500); // Ehrung samt Konfetti
  await snap(tv, 'tv-results');
  await snap(anna, 'phone-results');
  await anna.click('#next');
  await wait(1500);

  // ---- Emoji-Orakel ----
  await startGame(anna, 'Emoji-Orakel', ['6']);
  await tv.waitForSelector('.emo-q');
  await ben.waitForSelector('#t');
  await ben.fill('#t', 'Quatsch mit Soße');
  await ben.click('#s');
  await wait(800);
  await snap(tv, 'tv-emoji');
  await snap(ben, 'phone-emoji');
  await abort(anna);

  // ---- Hand aufs Herz ----
  await startGame(anna, 'Hand aufs Herz', ['6']);
  await anna.waitForSelector('.cf-yn');
  await anna.click('.cf-opt[data-self="1"]');
  await anna.click('.cf-g[data-g="2"]');
  await snap(anna, 'phone-confess');
  await anna.click('.cf-send');
  for (const [p, self, g] of [[ben, false, 1], [cleo, true, 2], [dave, false, 3]]) {
    await p.waitForSelector('.cf-yn');
    await p.click(`.cf-opt[data-self="${self ? 1 : 0}"]`);
    await p.click(`.cf-g[data-g="${g}"]`);
    await p.click('.cf-send');
  }
  await tv.waitForSelector('.rounds-reveal .cf-count', { timeout: 8000 });
  await wait(4500);
  await snap(tv, 'tv-confess');
  await abort(anna);

  // ---- Wer von uns …? ----
  await startGame(anna, 'Wer von uns');
  await anna.waitForSelector('.kit-choice');
  await snap(anna, 'phone-whowould');
  const votes = ['Ben', 'Ben', 'Anna', 'Ben'];
  for (const [i, p] of phones.entries()) {
    await p.waitForSelector('.kit-choice');
    await p.click(`.kit-choice:has-text("${votes[i]}")`);
  }
  await tv.waitForSelector('.rounds-reveal', { timeout: 8000 });
  await wait(4000);
  await snap(tv, 'tv-whowould');
  await abort(anna);

  // ---- Zeitgefühl ----
  await startGame(anna, 'Zeitgefühl', ['5']);
  for (const p of phones) await p.waitForSelector('.tm-btn', { timeout: 10000 });
  await snap(tv, 'tv-timing-prompt');
  for (const p of phones) await p.locator('.tm-btn').dispatchEvent('pointerdown');
  await wait(1500);
  await snap(anna, 'phone-timing');
  const target = Number((await tv.locator('.tm-goal').textContent()).match(/\d+/)?.[0] ?? 7);
  const offsets = [-0.4, 0.15, 0.9, -1.4];
  const t0 = Date.now() - 1500;
  for (const [i, p] of [...phones.entries()].sort((a, b) => offsets[a[0]] - offsets[b[0]])) {
    const at = t0 + (target + offsets[i]) * 1000;
    await wait(Math.max(0, at - Date.now()));
    await p.locator('.tm-btn').dispatchEvent('pointerdown');
  }
  await tv.waitForSelector('.rr-list .rr >> nth=3', { timeout: 15000 });
  await wait(4000); // Zeilen fahren nacheinander ein
  await snap(tv, 'tv-timing');
  await abort(anna);

  // ---- Bleigießen ----
  await startGame(anna, 'Bleigießen');
  await tv.waitForSelector('.blei-pour', { timeout: 10000, state: 'attached' });
  const texts = ['Ein Dackel auf Diät – weniger Chips im neuen Jahr', 'Ein Hirsch mit Hexenschuss – endlich Yoga!', 'Eine Gans mit Sonnenbrille – Urlaub ist gebucht', 'Ein Drache mit Schluckauf – die Beförderung kommt'];
  for (const [i, p] of phones.entries()) {
    await p.waitForSelector('.blei-phone textarea', { timeout: 10000 });
    await p.fill('.blei-phone textarea', texts[i]);
  }
  await tv.waitForSelector('.blei-write');
  await wait(800);
  await snap(tv, 'tv-blei-write');
  await snap(ben, 'phone-blei');
  for (const p of phones) await p.click('.blei-phone #s');
  for (const p of phones) await p.waitForSelector('.kit-choice', { timeout: 10000 });
  await wait(800);
  await snap(tv, 'tv-blei-vote');
  const picks = ['Gans', 'Gans', 'Dackel', 'Gans'];
  for (const [i, p] of phones.entries()) {
    const opt = p.locator(`.kit-choice:has-text("${picks[i]}")`);
    await (await opt.count() ? opt : p.locator('.kit-choice').first()).click();
  }
  await tv.waitForSelector('.blei-res.top', { timeout: 10000 });
  await wait(4500);
  await snap(tv, 'tv-blei-reveal');
  await abort(anna);

  // ---- Flunkerfakten ----
  await startGame(anna, 'Flunkerfakten', ['8']);
  for (const p of phones) await p.waitForSelector('.fib-btn', { timeout: 10000 });
  await wait(600);
  await snap(tv, 'tv-fib-prompt');
  const fibTips = [[true, 'sure'], [false, 'safe'], [false, 'sure'], [true, 'safe']];
  for (const [i, p] of phones.entries()) {
    const [pick, bet] = fibTips[i];
    await p.click(`.fib-btn.${pick ? 'w' : 'l'}`);
    await p.click(`.fib-bet-opt.${bet}`);
    if (i === 0) await snap(anna, 'phone-fib');
    await p.click('.fib-send');
    await wait(300);
  }
  await tv.waitForSelector('.fib-rows .rr >> nth=3', { timeout: 10000 });
  await wait(5000); // Stempel, Zeilen und verbuchte Punkte in der Kopfzeile abwarten
  await snap(tv, 'tv-fib');
  await cleo.waitForSelector('.fib-res', { timeout: 8000 });
  await snap(cleo, 'phone-fib-result');
  await abort(anna);

  // ---- Stadt, Land, Knall ----
  await startGame(anna, 'Stadt, Land, Knall');
  await tv.waitForSelector('.slk-letter b', { timeout: 15000 });
  const L = (await tv.locator('.slk-letter b').textContent()).trim();
  const slkTexts = [
    [`${L}ackierte Bananen`, `${L}aut gähnen`, `${L}ieber nicht`],
    [`${L}ebkuchen mit Senf`, `${L}ustige Socken`, ''],
    [`${L}akritz`, `${L}aut gähnen`, `${L}ampenfieber`],
    [`${L}achs-Nutella`, `${L}ieblingsserie`, `${L}ass mich`],
  ];
  for (const [i, p] of phones.entries()) {
    await p.waitForSelector('.slk-write input', { timeout: 10000 });
    for (const [k, t] of slkTexts[i].entries()) if (t) await p.locator('.slk-write input').nth(k).fill(t);
  }
  await wait(900);
  await snap(ben, 'phone-slk-write');
  await anna.click('.slk-go');
  await wait(2600);
  await snap(tv, 'tv-slk-write');
  for (const p of [ben, cleo, dave]) await p.click('.slk-go').catch(() => {});
  await tv.waitForSelector('.rounds[data-phase="answer"] .rounds-prompt .slk-cards', { timeout: 20000 });
  for (const [i, p] of phones.entries()) {
    try { await p.waitForSelector('.slk-judge .slk-item', { timeout: 3000 }); } catch { continue; }
    const rows = p.locator('.slk-item');
    for (let k = 0; k < await rows.count(); k++) await rows.nth(k).locator(i === 2 && k === 0 ? '.slk-down' : '.slk-up').click();
    if (await p.locator('.slk-lolb').count()) await rows.first().locator('.slk-lolb').click();
    if (i === 0) await snap(anna, 'phone-slk-judge');
    await p.click('.slk-vsend');
  }
  await tv.waitForSelector('.rounds-reveal .slk-stamp.hit', { timeout: 15000 });
  await wait(3500);
  await snap(tv, 'tv-slk-reveal');
  await abort(anna);

  // ---- Siegerehrung ----
  await anna.click('text=Siegerehrung jetzt zeigen');
  // Erst baut sich das Podest von Platz 4 bis 1 auf, dann kommt die Urkunde mit dem Namen
  await tv.waitForFunction(() => {
    const n = document.querySelector('.cert-name');
    return n && getComputedStyle(n).visibility === 'visible' && getComputedStyle(n).opacity === '1';
  }, null, { timeout: 40000 });
  await wait(2500);
  await snap(tv, 'tv-finale');
  await snap(anna, 'phone-finale');
  await anna.click('#next');
  await wait(1000);

  // ---- Mitternacht (Testmodus: Mitternacht in 14 s) ----
  await tv.goto(`${server.base}/tv/?silvester=14&final=12&celebrate=30`);
  await tv.waitForSelector('.slot.filled >> nth=3', { timeout: 15000 });
  await wait(7000);
  await snap(tv, 'tv-midnight-countdown');
  await wait(9000);
  await snap(tv, 'tv-midnight-fireworks');
  await snap(cleo, 'phone-midnight');
} finally {
  if (errors.length) console.log('Fehler:', errors);
  await browser.close();
  server.stop();
  console.log('Screenshots:', OUT);
}
