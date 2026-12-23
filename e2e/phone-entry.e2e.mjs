// Paket 1B (Gestaltungsplan): vom Scan bis zur ersten eigenen Figur – Beitritt, „Als … zurück“, Avatar-Editor und
// Verbindungsblatt. Handy gegen einen nachgebauten TV (wie phone-client.e2e.mjs), dazu ein Lauf gegen den echten Raum.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import WebSocket from 'ws';
import { startDevServer } from '../server/dev-server.mjs';
import { launch, watchErrors, startServer, openTv, openPhone } from './harness.mjs';

let srv;
let browser;
before(async () => {
  srv = await startDevServer({ port: 0 });
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await srv?.close();
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ME = { name: 'Ben', color: '#5ab0ff', leader: false, hasAvatar: false };
const CTL = { muted: false, paused: false, canSkip: true };
const LOBBY = {
  view: 'lobby', pages: 0, page: null, fame: false, display: {}, seasonMode: 'auto', audio: {}, selection: null,
  leaderName: 'Anna', leaderId: 's1', myId: 's2',
  players: [{ id: 's1', name: 'Anna', color: '#ff5f6d', connected: true }, { id: 's2', name: 'Ben', color: '#5ab0ff', connected: true }],
  games: [], mix: [], hasPoints: false, wifiSsid: '', myWords: [], customCount: 0, total: 0,
};
const NET_NOISE = /WebSocket|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_REFUSED|Failed to load resource|Failed to fetch|NetworkError|net::ERR/i;

/** Nachgebauter TV: beantwortet Herzschläge, sammelt alles andere; answer(msg, tv) darf antworten. */
async function fakeTv(answer = () => {}) {
  const ws = new WebSocket(`ws://localhost:${srv.port}/ws?role=host`);
  const tv = { ws, device: null, inbox: [] };
  tv.send = (data) => ws.send(JSON.stringify({ to: tv.device, data }));
  tv.view = (data) => tv.send({ type: 'view', me: ME, ctl: CTL, paused: null, react: true, ...data });
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.type === 'open') tv.device = m.id;
    if (m.type !== 'msg') return;
    if (m.data.type === 'hb') return ws.send(JSON.stringify({ to: m.from, data: { type: 'hb' } }));
    tv.inbox.push(m.data);
    answer(m.data, tv);
  });
  await new Promise((r) => ws.on('open', r));
  return tv;
}

async function phone(errors, { size = [360, 640], init, arg } = {}) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  if (init) await p.addInitScript(init, arg);
  watchErrors(p, 'phone', errors);
  await p.goto(`http://localhost:${srv.port}/?debug=1`);
  await p.waitForSelector('#name');
  return p;
}

const rect = (p, sel) => p.locator(sel).first().evaluate((el) => {
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right };
});
const overlap = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
/** Element ganz im sichtbaren Bereich und an seiner Mitte nicht verdeckt. */
async function reachable(p, sel) {
  return p.locator(sel).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    const vh = window.visualViewport?.height ?? innerHeight;
    if (r.top < 0 || r.bottom > vh + 0.5 || r.left < 0 || r.right > innerWidth + 0.5 || !r.height) return false;
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!hit && (hit === el || el.contains(hit));
  });
}

test('Beitritt: sichtbares Feldlabel, Zähler rechts, „Mitspielen“; leerer Name zeigt einen Fehler mit Text', async () => {
  const errors = [];
  const tv = await fakeTv((m, t) => { if (m.type === 'hello') t.send({ type: 'view', view: 'join', claimable: [], me: null }); });
  const p = await phone(errors);
  const label = p.locator('label.join-label[for="name"]');
  assert.equal((await label.innerText()).trim(), 'Wie heißt du?');
  assert.ok(await label.isVisible());
  assert.equal(await p.locator('#name').evaluate((el) => el.labels?.[0]?.textContent), 'Wie heißt du?', 'Label gehört zum Feld');
  assert.equal((await p.locator('#go').innerText()).trim(), 'Mitspielen');
  const field = await rect(p, '.name-field input');
  const count = await rect(p, '.name-field .count');
  assert.ok(count.left >= field.right - 1, 'Zähler rechts neben dem Namen');
  await p.fill('#name', 'Ben');
  assert.equal(await p.locator('.name-field .count').innerText(), '3/12');
  // Leer abschicken: Fehler mit Symbol und Text, nichts geht an den TV
  await p.fill('#name', '');
  tv.inbox.length = 0;
  await p.click('#go');
  await p.waitForSelector('#join-err:not([hidden])');
  assert.match(await p.locator('#join-err').innerText(), /Namen/);
  assert.equal(await p.locator('#join-err .ico').count(), 1, 'Fehler mit Symbol');
  assert.ok(await p.locator('.name-field.bad').count(), 'Feld rot umrandet');
  await sleep(200);
  assert.equal(tv.inbox.filter((m) => m.type === 'join').length, 0);
  // Tippen nimmt den Fehler weg
  await p.fill('#name', 'B');
  assert.equal(await p.locator('#join-err').isHidden(), true);
  assert.deepEqual(errors, []);
  tv.ws.close();
  await p.context().close();
});

for (const [w, hgt] of [[390, 420], [320, 300]]) {
  test(`Beitritt bei wenig Höhe ${w}×${hgt} (Tastatur-Ersatz): Name, Fehler und „Mitspielen“ zusammen sichtbar, Deko weicht zuerst`, async () => {
    const errors = [];
    const tv = await fakeTv((m, t) => { if (m.type === 'hello') t.send({ type: 'view', view: 'join', claimable: [], me: null }); });
    const p = await phone(errors, { size: [w, hgt] });
    await p.focus('#name');
    await p.click('#go');
    await p.waitForSelector('#join-err:not([hidden])');
    await sleep(350);
    assert.ok(await p.locator('.join-page.tight').count(), 'kompakte Form');
    assert.equal(await p.locator('.join-page .confetti-bits').isVisible(), false, 'Konfetti weg');
    for (const sel of ['#name', '#join-err', '#go']) assert.ok(await reachable(p, sel), `${sel} sichtbar und frei`);
    const parts = await Promise.all(['.name-field', '#join-err', '#go'].map((s) => rect(p, s)));
    assert.ok(!overlap(parts[0], parts[1]) && !overlap(parts[1], parts[2]) && !overlap(parts[0], parts[2]), 'nichts überlappt');
    // Schild überdeckt nichts: entweder weg oder oberhalb des Feldes
    if (await p.locator('.join-page .sign').isVisible()) assert.ok((await rect(p, '.join-page .sign')).bottom <= parts[0].top);
    assert.ok(hgt >= 440 || !(await p.locator('.join-page .sign').isVisible()), 'bei sehr wenig Höhe ganz ohne Schild');
    // Normale Höhe → wieder groß (kein Zustand bleibt hängen)
    await p.setViewportSize({ width: w, height: 780 });
    await p.waitForFunction(() => !document.querySelector('.join-page.tight'));
    assert.ok(await p.locator('.join-page .sign').isVisible());
    assert.deepEqual(errors, []);
    tv.ws.close();
    await p.context().close();
  });
}

// Schild „Die große Silvester-Arena“: auch schmal ganz im Bild (12 px Rand) – mit und ohne „Als Ben zurück“, vor und
// während der Rückfrage. Bildschirmfotos der Korrekturrunde: ENTRY_SHOTS=/pfad.
for (const w of [320, 360, 390]) {
  for (const own of [false, true]) {
    test(`Beitrittsschild ganz im Bild bei ${w} px ${own ? 'mit' : 'ohne'} Rückkehrkarte`, async () => {
      const errors = [];
      const claimable = [{ id: 's2', name: 'Ben', color: '#5ab0ff' }, { id: 's3', name: 'Cleo', color: '#3ddc84' }];
      const tv = await fakeTv((m, t) => { if (m.type === 'hello') t.send({ type: 'view', view: 'join', claimable, me: null }); });
      const hgt = { 320: 568, 360: 640, 390: 780 }[w];
      const p = await phone(errors, { size: [w, hgt], init: (o) => { if (o && !sessionStorage.getItem('x')) { localStorage.setItem('sa.lastName', 'Ben'); sessionStorage.setItem('x', '1'); } }, arg: own });
      if (own) await p.waitForSelector('.join-back');
      const inside = async (label) => {
        await sleep(300);
        if (!(await p.locator('.join-page .sign').isVisible())) return;
        const r = await rect(p, '.join-page .sign');
        assert.ok(r.left >= 12 - 0.5 && r.right <= w - 12 + 0.5, `${label}: Schild ${Math.round(r.left)}–${Math.round(r.right)} bei ${w} px`);
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: kein seitliches Scrollen`);
      };
      await inside('leer');
      await p.focus('#name');
      await p.fill('#name', 'cleo');
      await p.click('#go');
      await p.waitForSelector('.join-ask');
      await inside('Rückfrage');
      if (process.env.ENTRY_SHOTS) {
        fs.mkdirSync(process.env.ENTRY_SHOTS, { recursive: true });
        await p.screenshot({ path: `${process.env.ENTRY_SHOTS}/join-ask-${own ? 'back-' : ''}${w}x${hgt}.png` });
        // dasselbe nach oben gescrollt: das Schild
        await p.evaluate(() => { for (const e of document.querySelectorAll('.join-page *')) if (e.scrollTop) e.scrollTop = 0; });
        await sleep(200);
        await p.screenshot({ path: `${process.env.ENTRY_SHOTS}/join-sign-${own ? 'back-' : ''}${w}x${hgt}.png` });
      }
      assert.deepEqual(errors, []);
      tv.ws.close();
      await p.context().close();
    });
  }
}

test('„Als Ben zurück“: eigene Karte mit Gesicht, getrennt vom Neubeitritt; fremder Platz nur nach Rückfrage', async () => {
  const errors = [];
  const claimable = [{ id: 's2', name: 'Ben', color: '#5ab0ff' }, { id: 's3', name: 'Cleo', color: '#3ddc84' }];
  const tv = await fakeTv((m, t) => { if (m.type === 'hello') t.send({ type: 'view', view: 'join', claimable, me: null }); });
  const p = await phone(errors, { init: () => { if (!sessionStorage.getItem('x')) { localStorage.setItem('sa.lastName', 'Ben'); sessionStorage.setItem('x', '1'); } } });
  await p.waitForSelector('.join-back');
  const card = p.locator('.join-back #claim-me');
  assert.match(await card.innerText(), /Als\s+Ben\s+zurück/);
  assert.equal(await card.locator('.face').count(), 1, 'mit Gesicht');
  assert.equal(await p.locator('.join-new .join-back').count(), 0, 'nicht im Feld für Neue');
  assert.ok(!overlap(await rect(p, '.join-back'), await rect(p, '.join-new')), 'eigene Karte, eigener Platz');
  assert.ok(await p.locator('.join-new.as-new .join-or').isVisible(), 'Feld darunter heißt „Oder neu mitspielen“');
  // Übrige freie Plätze: nur Cleo, Wortwahl „zurückholen“
  assert.deepEqual(await p.locator('.claim-list button').allInnerTexts(), ['Ich bin Cleo']);
  assert.match(await p.locator('.claim-h').innerText(), /zurück/);
  assert.equal(await p.locator('.join-page').getByText(/übernehmen/).count(), 0, '„übernehmen“ gehört zur Spielleitung');
  // Fremden Namen tippen → Rückfrage statt Übernahme
  tv.inbox.length = 0;
  await p.fill('#name', 'cleo');
  await p.click('#go');
  await p.waitForSelector('.join-ask');
  assert.match(await p.locator('#join-err').innerText(), /Cleo hat hier schon einen Platz/);
  await sleep(200);
  assert.deepEqual(tv.inbox.filter((m) => m.type === 'join' || m.type === 'claim'), [], 'nichts übernommen');
  // Rückfrage ist kein Fehler: Fragezeichen und Goldkontur statt Rot; „Mitspielen“ ist aus, bis eine Antwort kommt
  assert.equal(await p.locator('#join-err .ico-question').count(), 1, 'Fragezeichen');
  assert.equal(await p.locator('#join-err .ico-cross').count(), 0, 'kein rotes ✕');
  assert.equal(await p.locator('.name-field.bad').count(), 0, 'Feld nicht rot');
  assert.equal(await p.locator('#go').isDisabled(), true, '„Mitspielen“ keine dritte Antwort');
  // „Anderer Name“ leert das Feld, fokussiert es und gibt „Mitspielen“ wieder frei
  await p.click('#ask-no');
  assert.equal(await p.locator('#join-err').isHidden(), true);
  assert.equal(await p.evaluate(() => document.activeElement?.id), 'name');
  assert.equal(await p.inputValue('#name'), '');
  assert.equal(await p.locator('#go').isDisabled(), false);
  await p.fill('#name', 'cleo');
  await p.click('#go');
  await p.click('#ask-yes');
  await sleep(200);
  assert.deepEqual(tv.inbox.filter((m) => m.type === 'join' || m.type === 'claim'), [{ type: 'claim', seat: 's3' }], 'erst auf „Ja“ zurückgeholt');
  // Eigener Platz: Karte schickt claim; eigener Name im Feld geht ohne Rückfrage durch (wie bisher)
  tv.inbox.length = 0;
  await p.evaluate(() => localStorage.removeItem('sa.name')); // „Ja“ hat Cleo gemerkt – hier wieder als Gerät ohne Platz
  await p.reload();
  await p.waitForSelector('.join-back');
  await p.click('#claim-me');
  await sleep(200);
  assert.deepEqual(tv.inbox.filter((m) => m.type === 'claim'), [{ type: 'claim', seat: 's2' }]);
  assert.deepEqual(errors, []);
  tv.ws.close();
  await p.context().close();
});

test('Echter Raum: neues Handy mit dem Namen eines getrennten Platzes übernimmt ihn nicht ungefragt', async () => {
  const server = await startServer();
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  let ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForFunction(() => window.__arena?.players?.filter((x) => x.connected).length === 2);
  await ben.context().close();
  await tv.waitForFunction(() => window.__arena.players.find((x) => x.name === 'Ben')?.connected === false, null, { timeout: 20_000 });
  ben = await openPhone(browser, server.base, '', errors);
  await ben.waitForSelector('.claim-list button:has-text("Ich bin Ben")');
  assert.equal(await ben.locator('.join-back').count(), 0, 'neues Handy kennt Ben nicht → keine „Als Ben zurück“-Karte');
  await ben.fill('#name', 'Ben');
  await ben.click('#go');
  await ben.waitForSelector('.join-ask');
  await sleep(500);
  assert.equal(await tv.evaluate(() => window.__arena.players.find((x) => x.name === 'Ben').connected), false, 'Platz bleibt frei');
  await ben.click('#ask-yes');
  await tv.waitForFunction(() => window.__arena.players.find((x) => x.name === 'Ben')?.connected === true);
  assert.equal(await tv.evaluate(() => window.__arena.players.length), 2, 'kein „Ben 2“');
  assert.deepEqual(errors.filter((e) => !NET_NOISE.test(e)), []);
  for (const pg of [tv, anna, ben]) await pg.context().close();
  server.stop();
});

test('Echter Raum: Beitrittsseite offen, Ben trennt erst danach → „Ben“ fragt trotz alter Platzliste nach', async (t) => {
  const server = await startServer();
  const pages = [];
  t.after(async () => {
    await Promise.all(pages.map((pg) => pg.context().close().catch(() => {})));
    server.stop();
  });
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  pages.push(tv, anna, ben);
  await tv.waitForFunction(() => window.__arena?.players?.filter((x) => x.connected).length === 2);
  // Gast öffnet die Beitrittsseite, solange Ben noch verbunden ist: keine freien Plätze
  const guest = await openPhone(browser, server.base, '', errors);
  pages.push(guest);
  await guest.waitForSelector('.join-page #name');
  await sleep(800); // Antwort des TV mit den freien Plätzen ist da
  assert.equal(await guest.locator('.claim-list button').count(), 0, 'Ben war beim Öffnen noch da');
  await ben.context().close();
  await tv.waitForFunction(() => window.__arena.players.find((x) => x.name === 'Ben')?.connected === false, null, { timeout: 20_000 });
  // Liste des Gasts ist jetzt veraltet – „Ben“ darf den Platz trotzdem nicht ungefragt übernehmen
  await guest.fill('#name', 'Ben');
  await guest.click('#go');
  await guest.waitForSelector('.join-ask');
  await sleep(500);
  assert.equal(await tv.evaluate(() => window.__arena.players.find((x) => x.name === 'Ben').connected), false, 'Platz bleibt frei');
  await guest.click('#ask-no');
  await guest.fill('#name', 'Cleo');
  await guest.click('#go');
  await tv.waitForFunction(() => window.__arena.players.some((x) => x.name === 'Cleo' && x.connected));
  assert.deepEqual(errors.filter((e) => !NET_NOISE.test(e)), []);
});

test('Beitritt ohne Antwort des TV: kein Beitritt aufs Geratewohl, sondern Hinweis', async () => {
  const errors = [];
  let answer = true;
  const tv = await fakeTv((m, t) => { if (m.type === 'hello' && answer) t.send({ type: 'view', view: 'join', claimable: [], me: null }); });
  const p = await phone(errors);
  await sleep(300);
  answer = false; // TV hängt
  tv.inbox.length = 0;
  await p.fill('#name', 'Ben');
  await p.click('#go');
  await p.waitForSelector('#join-err:not([hidden])', { timeout: 5000 });
  assert.match(await p.locator('#join-err').innerText(), /antwortet gerade nicht/);
  assert.deepEqual(tv.inbox.filter((m) => m.type === 'join' || m.type === 'claim'), [], 'nichts geschickt');
  // TV wieder da: nächster Versuch geht durch
  answer = true;
  await p.click('#go');
  await p.waitForFunction(() => document.querySelector('#join-err')?.hidden);
  await sleep(300);
  assert.deepEqual(tv.inbox.filter((m) => m.type === 'join'), [{ type: 'join', name: 'Ben' }]);
  assert.deepEqual(errors, []);
  tv.ws.close();
  await p.context().close();
});

const AVATAR = JSON.stringify({ strokes: [{ c: '#1B1630', w: 0.022, p: [0.3, 0.3, 0.7, 0.3, 0.7, 0.7] }, { c: '#FF5FA2', w: 0.01, p: [0.35, 0.6, 0.65, 0.6] }], bg: null });

/** Editor offen, Reiter „Malen“ mit leerem Blatt. */
async function openEditor(p, tv) {
  await p.fill('#name', 'Ben');
  await p.click('#go');
  await p.waitForFunction(() => window.__phone.online);
  tv.view(LOBBY);
  await p.click('.avatar-nudge');
  await p.click('.av-kind [data-v="malen"]');
  await p.click('.av-base [data-v="blank"]');
  await sleep(250);
}
/** Gemalte Pixel auf der Zeichenfläche (alles, was nicht Hintergrund ist). */
const inked = (p) => p.evaluate(() => {
  const c = document.querySelector('.av-ink');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const [r0, g0, b0] = [d[0], d[1], d[2]];
  let n = 0;
  for (let i = 0; i < d.length; i += 16) if (Math.abs(d[i] - r0) + Math.abs(d[i + 1] - g0) + Math.abs(d[i + 2] - b0) > 60) n++;
  return { n, w: c.width, cw: c.clientWidth, density: n / ((c.width * c.height) / 4) };
});

test('Avatar-Editor: Vorschau in Spielerleistengröße, Werkzeuge gruppiert, leer und mit vorhandenem Bild', async () => {
  // Die Vorschau nimmt dieselbe Größe wie die Kopfleiste am TV (BAR_FACE)
  const stage = fs.readFileSync(new URL('../web/tv/stage.js', import.meta.url), 'utf8');
  assert.match(stage, /avatarHtml\(p, BAR_FACE, \{ festive: false \}\)/, 'TV-Spielerleiste nutzt BAR_FACE');
  const BAR_FACE = Number(/export const BAR_FACE = (\d+)/.exec(fs.readFileSync(new URL('../web/tv/avatar.js', import.meta.url), 'utf8'))[1]);
  for (const saved of [null, AVATAR]) {
    const errors = [];
    const tv = await fakeTv();
    const p = await phone(errors, { size: [390, 780], init: saved ? (a) => localStorage.setItem('sa.avatar', a) : undefined, arg: saved });
    await openEditor(p, tv);
    const shots = p.locator('.av-preview .avatar');
    assert.equal(await shots.count(), 1, 'eine kleine Vorschau');
    const pv = await rect(p, '.av-preview .avatar');
    assert.equal(Math.round(pv.w), BAR_FACE, 'Breite wie in der Spielerleiste');
    assert.equal(Math.round(pv.h), BAR_FACE);
    await p.waitForFunction((drawn) => !!document.querySelector(drawn ? '.av-preview .av-drawn' : '.av-preview .av-face'), !!saved);
    assert.equal((await p.locator('#save').innerText()).trim(), saved ? 'Fertig' : 'Figur nehmen');
    if (saved) assert.ok((await inked(p)).n > 20, 'vorhandenes Bild geladen');
    else assert.equal((await inked(p)).n, 0, 'leere Zeichnung');
    // Gruppen: Zeichnen (Pinsel, Radierer) im Stift-Reiter, Rückgängig und Löschen getrennt neben der Fläche
    assert.equal(await p.locator('.tools [data-size]').count(), 4);
    assert.equal(await p.locator('.tools #erase').count(), 1);
    assert.equal(await p.locator('.tools #undo, .tools #clear').count(), 0);
    const undo = await rect(p, '#undo');
    const clear = await rect(p, '#clear');
    const board = await rect(p, '.avatar-board');
    assert.ok(undo.right < board.left + board.w * 0.2 && clear.left > board.right - board.w * 0.2, 'links und rechts der Fläche');
    for (const r of [undo, clear]) assert.ok(r.w >= 44 && r.h >= 44, 'Tippfläche ≥ 44 px');
    for (const tab of ['stickers', 'bg', 'pen']) {
      await p.click(`.av-subs [data-v="${tab}"]`);
      assert.ok(await reachable(p, '#undo') && await reachable(p, '#clear'), `Rückgängig/Löschen im Reiter ${tab}`);
    }
    assert.deepEqual(errors, []);
    tv.ws.close();
    await p.context().close();
  }
});

test('Avatar-Editor: Zeichnung übersteht Größenwechsel (Tastatur zu, Drehen); „Fertig“ bei 320×568 erreichbar; Format unverändert', async () => {
  const errors = [];
  const tv = await fakeTv();
  const p = await phone(errors, { size: [320, 568] });
  await openEditor(p, tv);
  for (const tab of ['pen', 'stickers', 'bg']) {
    await p.click(`.av-subs [data-v="${tab}"]`);
    assert.ok(await reachable(p, '#save'), `„Fertig“ erreichbar (${tab})`);
    const save = await rect(p, '#save');
    assert.ok(save.h >= 52 && save.h <= 60, `Haupttaste ${save.h} px`);
  }
  await p.click('.av-subs [data-v="pen"]');
  const c = await rect(p, '.av-ink');
  await p.mouse.move(c.x + c.w * 0.25, c.y + c.h * 0.4);
  await p.mouse.down();
  await p.mouse.move(c.x + c.w * 0.75, c.y + c.h * 0.6, { steps: 6 });
  await p.mouse.up();
  const before = await inked(p);
  assert.ok(before.n > 10);
  for (const [w, hgt] of [[320, 360], [568, 320], [390, 780], [320, 568]]) {
    await p.setViewportSize({ width: w, height: hgt });
    await sleep(250);
    const now = await inked(p);
    assert.equal(now.w, Math.round(now.cw * 2), `Fläche neu berechnet (${w}×${hgt})`);
    // gleicher Anteil bemalter Fläche (die Strichbreite ist relativ zur Fläche) – nichts gelöscht
    assert.ok(now.density > before.density * 0.6, `Zeichnung noch da (${w}×${hgt}: ${now.density} statt ${before.density})`);
  }
  tv.inbox.length = 0;
  await p.click('#save');
  await sleep(200);
  const av = tv.inbox.find((m) => m.type === 'avatar');
  assert.equal(av?.strokes?.length, 1, 'ein Strich');
  assert.deepEqual(Object.keys(av.strokes[0]).sort(), ['c', 'p', 'w'], 'Strich wie bisher {c, w, p}');
  assert.ok(av.strokes[0].p.every((v) => v >= 0 && v <= 1), 'Punkte normiert 0..1 (unabhängig von der Flächengröße)');
  const stored = JSON.parse(await p.evaluate(() => localStorage.getItem('sa.avatar')));
  assert.equal(stored.strokes.length, 1);
  assert.ok('bg' in stored && !('fig' in stored), 'gemaltes Blatt wie bisher gespeichert');
  assert.deepEqual(errors, []);
  tv.ws.close();
  await p.context().close();
});

test('Verbindung: Leiste während des Versuchs, Hilfe bei Scheitern, „Nochmal versuchen“ ohne Neuladen; danach Blatt zu, Eingabe da', async () => {
  const errors = [];
  const tv = await fakeTv();
  const p = await phone(errors);
  await p.fill('#name', 'Ben');
  await p.click('#go');
  await p.waitForFunction(() => window.__phone.online);
  const TEXT = { view: 'kit.text', theme: 'emoji', game: 'Emoji-Orakel', round: 1, rounds: 5, prompt: 'Welcher Film?', remaining: 60000, total: 60000, score: 0 };
  tv.view(TEXT);
  await p.waitForSelector('.kit-t #t');
  await p.fill('#t', 'Titanic');
  await p.evaluate(() => { window.__same = 1; });
  // Verbindung weg
  await p.context().setOffline(true);
  await p.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await p.waitForSelector('#conn[data-state="retry"]');
  assert.equal((await p.locator('#conn').innerText()).trim(), 'Verbindung wird wiederhergestellt …', 'genau eine Aussage');
  assert.equal(await p.locator('#conn button').count(), 0, 'keine Handlung während des Versuchs');
  assert.equal(await p.inputValue('#t'), 'Titanic');
  // Scheitern (15 s): konkrete Hilfe und genau eine Handlung
  await p.waitForSelector('#conn[data-state="failed"]', { timeout: 20_000 });
  assert.equal((await p.locator('#conn h2').innerText()).trim(), 'Fernseher nicht erreichbar');
  assert.equal(await p.locator('#conn .conn-sheet > p').count(), 1);
  assert.equal(await p.locator('#conn .conn-steps li').count(), 2);
  assert.match(await p.locator('#conn .conn-steps').innerText(), /WLAN/);
  assert.deepEqual(await p.locator('#conn button').allInnerTexts(), ['Nochmal versuchen']);
  await p.click('#conn #reconnect');
  await p.waitForSelector('#conn[data-state="retry"]');
  assert.equal(await p.evaluate(() => window.__same), 1, 'kein Neuladen');
  // Wieder da → Leiste/Blatt zu, Eingabe erhalten (TV schickt dieselbe Runde erneut)
  await p.context().setOffline(false);
  await p.waitForSelector('#conn', { state: 'hidden', timeout: 15_000 });
  assert.equal(await p.locator('body.is-offline').count(), 0);
  tv.view(TEXT);
  await sleep(300);
  assert.equal(await p.inputValue('#t'), 'Titanic', 'Eingabe erhalten');
  assert.equal(await p.evaluate(() => window.__same), 1);
  assert.deepEqual(errors.filter((e) => !NET_NOISE.test(e)), []);
  tv.ws.close();
  await p.context().close();
});

test('Verbindung: offline abgeschickt ist nicht grün „Abgeschickt“, sondern wartet; nach Neuverbindung geht die Antwort raus', async () => {
  const errors = [];
  const tv = await fakeTv();
  const p = await phone(errors);
  await p.fill('#name', 'Ben');
  await p.click('#go');
  await p.waitForFunction(() => window.__phone.online);
  tv.view({ view: 'kit.number', theme: 'estimate', game: 'Schätzeisen', round: 2, rounds: 5, prompt: 'Wie viele Stufen?', unit: 'Stufen', remaining: 60000, total: 60000, score: 0 });
  await p.waitForSelector('.kit-keys');
  for (const k of ['1', '6', '6', '5']) await p.click(`.kit-keys button:text-is("${k}")`);
  await p.context().setOffline(true);
  await p.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await p.waitForSelector('#conn[data-state="retry"]');
  tv.inbox.length = 0;
  await p.click('.kit-send');
  const look = () => p.locator('.kit-send').evaluate((b) => ({ bg: getComputedStyle(b).backgroundColor, after: getComputedStyle(b, '::after').content }));
  const good = await p.evaluate(() => { const d = document.createElement('i'); d.style.color = 'var(--good)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  const off = await look();
  assert.notEqual(off.bg, good, 'nicht grün, solange die Verbindung fehlt');
  assert.match(off.after, /Wartet auf Verbindung/);
  await p.context().setOffline(false);
  await p.waitForSelector('#conn', { state: 'hidden', timeout: 15_000 });
  await p.waitForFunction(() => true);
  await sleep(300);
  assert.ok(tv.inbox.some((m) => m.type === 'game' && m.action === 'answer' && m.value === 1665), 'Antwort nachgeschickt');
  assert.equal((await look()).bg, good, 'wieder verbunden: grün wie bisher');
  assert.deepEqual(errors.filter((e) => !NET_NOISE.test(e)), []);
  tv.ws.close();
  await p.context().close();
});
