// Handy-Client gegen einen nachgebauten TV (Host-Socket im Test): Grenzfälle aus dem Handy-Review vor 2.0.0.
// Ohne echten TV lassen sich Ansichten gezielt und mit genauem Zeitablauf schicken (Doppeltipp, Reconnect, Sync-Wellen).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import WebSocket from 'ws';
import { startDevServer } from '../server/dev-server.mjs';
import { launch, watchErrors, shot } from './harness.mjs';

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
const ME = { name: 'Anna', color: '#ff5f6d', leader: true, hasAvatar: false };
const CTL = { muted: false, paused: false, canSkip: true };
const LOBBY = {
  view: 'lobby', pages: 0, page: null, fame: false, display: {}, seasonMode: 'auto', audio: {}, selection: null,
  leaderName: 'Anna', leaderId: 's1', myId: 's1', players: [{ id: 's1', name: 'Anna', color: '#ff5f6d', connected: true }],
  games: [], mix: [], hasPoints: false, wifiSsid: '', myWords: ['Onkel Herbert'], customCount: 1, total: 0,
};

/** Nachgebauter TV: beantwortet Herzschläge, sammelt alles andere; answer(msg) darf antworten. */
async function fakeTv(answer = () => {}) {
  const ws = new WebSocket(`ws://localhost:${srv.port}/ws?role=host`);
  const tv = { ws, device: null, inbox: [] };
  tv.send = (data) => ws.send(JSON.stringify({ to: tv.device, data }));
  tv.view = (data) => tv.send({ type: 'view', me: ME, ctl: CTL, paused: null, react: true, ...data });
  tv.types = () => tv.inbox.map((m) => (m.type === 'game' ? `game:${m.action}` : m.type));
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

async function phone(errors, { init } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  if (init) await p.addInitScript(init);
  watchErrors(p, 'phone', errors);
  await p.goto(`http://localhost:${srv.port}/?debug=1`);
  return p;
}

const box = (p, sel) => p.locator(sel).first().boundingBox();

test('Beitreten: halb getippter Name übersteht Reconnect; freie Plätze kommen auch ohne Fehlversuch', async () => {
  const errors = [];
  const claimable = [{ id: 's2', name: 'Bea', color: '#5ab0ff' }];
  // Wie der echte TV: jede Nachricht eines Geräts ohne Platz → Beitrittsseite mit freien Plätzen
  const tv = await fakeTv((m, t) => { if (m.type !== 'join') t.send({ type: 'view', view: 'join', claimable, me: null }); });
  const p = await phone(errors);
  await p.waitForSelector('.claim-list button:has-text("Ich bin Bea")');
  await p.fill('#name', 'Ann');
  await p.focus('#name');
  await p.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await p.waitForFunction(() => window.__phone.online);
  await sleep(500);
  assert.equal(await p.inputValue('#name'), 'Ann', 'Name bleibt');
  assert.equal(await p.evaluate(() => document.activeElement?.id), 'name', 'Fokus bleibt');
  assert.equal(await p.locator('.claim-list button').count(), 1);
  // TV neu geladen → rejoin: ebenfalls nicht neu aufbauen
  tv.send({ type: 'rejoin' });
  await sleep(300);
  assert.equal(await p.inputValue('#name'), 'Ann');
  assert.deepEqual(errors, []);
  tv.ws.close();
  await p.context().close();
});

test('Reaktionsleiste: Doppeltipp auf „Abschicken“ schickt keine Reaktion; „Deine Antwort“ nur aus diesem Spiel', async () => {
  const errors = [];
  const tv = await fakeTv();
  const p = await phone(errors);
  await p.fill('#name', 'Anna');
  await p.click('#go');
  await p.waitForFunction(() => window.__phone.online);
  // Schätzeisen Runde 5: Antwort 1.500 km
  const kit = { round: 4, rounds: 6, label: 'Runde 5 / 6', score: 0, remaining: 20000, total: 30000 };
  tv.view({ ...kit, view: 'kit.number', prompt: 'Wie weit?', unit: 'km', theme: 'estimate' });
  await p.waitForSelector('.kit-keys');
  for (const k of ['1', '5', '0', '0']) await p.click(`.kit-keys button:text-is("${k}")`);
  await p.click('.kit-send');
  tv.view({ ...kit, view: 'kit.wait', kind: 'sent', title: 'Antwort ist drin', text: 'Warte', theme: 'estimate' });
  await p.waitForSelector('.kw-mine b:has-text("1.500 km")');
  // Danach Hand aufs Herz, ebenfalls Runde 5 – „Deine Antwort“ darf nicht die alte zeigen
  tv.view({ view: 'results', game: 'Schätzeisen', place: 1, award: 3, scoreLabel: '3 Punkte', total: 3, mix: null, highlights: [] });
  tv.view({ ...kit, view: 'confess.answer', statement: 'Ich habe schon mal …', n: 3, double: false, theme: 'confess' });
  await p.waitForSelector('.cf-send');
  await p.click('.cf-opt[data-self="1"]');
  await p.click('.cf-g[data-g="2"]');
  const r = await box(p, '.cf-send');
  tv.inbox.length = 0;
  const x = r.x + r.width / 2;
  const y = r.y + r.height - 8; // unteres Drittel – dort erscheint gleich die Leiste
  await p.touchscreen.tap(x, y);
  await sleep(120);
  await p.touchscreen.tap(x, y);
  await sleep(250);
  assert.deepEqual(tv.types(), ['game:answer'], 'zweiter Tipp landet nicht als Reaktion am TV');
  assert.equal(await p.locator('#reactbar').isHidden(), false, 'Leiste ist danach da');
  await p.waitForSelector('#reactbar:not(.arming)');
  await p.click('#reactbar .rx[data-r="laugh"]');
  assert.deepEqual(tv.types(), ['game:answer', 'react'], 'nach der Schonfrist geht es');
  tv.view({ ...kit, view: 'kit.wait', kind: 'sent', title: 'Antwort ist drin', text: 'Warte', theme: 'confess' });
  await p.waitForSelector('.kw');
  assert.equal(await p.locator('.kw-mine b').textContent(), 'Tipp: 2× Ja');
  // Neue Runde (intro) → nichts Altes mehr; „sent“ ohne eigene Antwort (automatisch abgeschlossen) zeigt nichts
  tv.view({ ...kit, round: 5, view: 'kit.wait', kind: 'intro', title: 'Runde 6 / 6', text: 'TV', theme: 'confess' });
  await sleep(100);
  tv.view({ ...kit, view: 'kit.wait', kind: 'sent', title: 'Antwort ist drin', text: 'Warte', theme: 'confess' });
  await sleep(150);
  assert.equal(await p.locator('.kw-mine').count(), 0);
  assert.deepEqual(errors, []);
  tv.ws.close();
  await p.context().close();
});

test('Lobby: ungespeicherter Avatar wird beim Spielstart gespeichert; WLAN-Felder ohne Autokorrektur', async () => {
  const errors = [];
  const tv = await fakeTv();
  const p = await phone(errors);
  await p.fill('#name', 'Anna');
  await p.click('#go');
  await p.waitForFunction(() => window.__phone.online);
  tv.view(LOBBY);
  // WLAN-Dialog
  await p.click('#settings-open');
  await p.click('[data-a="wifi"]');
  const field = p.locator('.modal-back:not(.sheet-back) input');
  for (const [a, v] of [['autocapitalize', 'off'], ['autocorrect', 'off'], ['spellcheck', 'false']]) assert.equal(await field.getAttribute(a), v, a);
  await p.click('.modal-back:not(.sheet-back) button:text-is("Abbrechen")');
  await p.click('.set-close');
  // Avatar malen, dann startet die Spielleitung das Spiel
  await p.click('.avatar-nudge');
  await p.click('.av-kind [data-v="malen"]');
  await p.click('.av-base [data-v="blank"]');
  const c = await box(p, '.av-ink');
  await p.mouse.move(c.x + c.width * 0.3, c.y + c.height * 0.4);
  await p.mouse.down();
  await p.mouse.move(c.x + c.width * 0.7, c.y + c.height * 0.6, { steps: 5 });
  await p.mouse.up();
  tv.inbox.length = 0;
  tv.view({ view: 'rules', gameId: 'timing', game: 'Zeitgefühl', rules: ['Stoppen'] });
  await p.waitForSelector('.rules-phone');
  await sleep(150);
  const av = tv.inbox.find((m) => m.type === 'avatar');
  assert.ok(av?.strokes?.length === 1, 'Avatar ging an den TV');
  assert.ok(JSON.parse(await p.evaluate(() => localStorage.getItem('sa.avatar'))).strokes.length === 1, 'und ist gemerkt');
  assert.deepEqual(errors, []);
  tv.ws.close();
  await p.context().close();
});

test('Kopfzeile, Pausenleiste und Regelkarte bleiben bei Sync-Wellen stehen; Tippflächen ≥ 44 px', async () => {
  const errors = [];
  const tv = await fakeTv();
  const p = await phone(errors);
  await p.fill('#name', 'Anna');
  await p.click('#go');
  await p.waitForFunction(() => window.__phone.online);
  const rules = { view: 'rules', gameId: 'timing', game: 'Zeitgefühl', rules: ['Stoppen'], paused: 'Pause', pauseReason: 'leader', ctl: { ...CTL, paused: true } };
  tv.view(rules);
  await p.waitForSelector('.rules-phone #go');
  await p.waitForSelector('#pausebar button');
  await p.evaluate(() => {
    document.querySelector('#bar-right button').__mark = 1;
    document.querySelector('#pausebar button').__mark = 1;
    document.querySelector('.rules-phone #go').__mark = 1;
  });
  const renders = await p.evaluate(() => window.__phone.renders);
  tv.view(rules);
  tv.send({ type: 'event', event: 'tick', me: ME, ctl: rules.ctl, paused: 'Pause', pauseReason: 'leader', react: true });
  await sleep(300);
  assert.deepEqual(await p.evaluate(() => ['#bar-right button', '#pausebar button', '.rules-phone #go'].map((s) => document.querySelector(s)?.__mark)), [1, 1, 1], 'Knöpfe nicht ersetzt');
  assert.equal(await p.evaluate(() => window.__phone.renders), renders);
  // Tippflächen
  for (const sel of ['#bar-right button', '#pausebar button']) assert.ok((await box(p, sel)).height >= 44, sel);
  // Weiter → TV hebt die Pause auf
  tv.view({ ...rules, paused: null, ctl: CTL });
  await p.waitForSelector('#pausebar', { state: 'detached' });
  // Lobby: Begriff löschen, Avatar-Farben und -Hintergründe, eingeklappte Reaktionsleiste
  tv.view(LOBBY);
  await p.click('.words-btn');
  const del = await box(p, '.wordlist .w button');
  assert.ok(del.width >= 44 && del.height >= 44, `✕ ${del.width}×${del.height}`);
  await p.click('#back');
  await p.click('.avatar-nudge');
  await p.click('.av-kind [data-v="malen"]');
  await p.click('.av-base [data-v="blank"]');
  for (const [tab, sel] of [['pen', '.palette .c'], ['bg', '.palette .c'], ['stickers', '.av-stickers button']]) {
    await p.click(`.av-subs [data-v="${tab}"]`);
    const b = await box(p, sel);
    assert.ok(b.width >= 44 && b.height >= 44, `${sel} ${b.width}×${b.height}`);
  }
  await p.click('#cancel');
  await p.waitForSelector('#reactbar:not([hidden]):not(.arming)');
  await p.click('#reactbar .rx-toggle');
  assert.ok((await box(p, '#reactbar .rx-toggle')).height >= 44);
  await p.click('#reactbar .rx-toggle');
  assert.deepEqual(errors, []);
  tv.ws.close();
  await p.context().close();
});

test('Ergebnis und Siegerehrung: Einzahl, Gleichstand, „Weiter“ nur einmal, Mix-Text; Regelkarte gibt „Los“ wieder frei (Review D/F)', async () => {
  const errors = [];
  const tv = await fakeTv();
  const p = await phone(errors);
  await p.fill('#name', 'Anna');
  await p.click('#go');
  await p.waitForFunction(() => window.__phone.online);
  // Ergebnis: +1 Abendpunkt (Einzahl), Mix wartet auf alle (away)
  tv.view({ view: 'results', game: 'Zeitgefühl', place: 3, award: 1, scoreLabel: '3 Punkte', total: 1, highlights: [], away: [],
    mix: { index: 1, total: 3, next: '🎯 Schätzeisen', remaining: 0, hold: false, blocked: 'away', waiting: [] } });
  await p.waitForSelector('.result-phone');
  assert.match(await p.innerText('.pts-line'), /\+1 Abendpunkt ·/);
  assert.match(await p.innerText('#mixcount'), /wartet, bis alle zurück sind/);
  // „Nächstes Spiel“: Doppeltipp schickt nur ein continue, gebunden an den Ergebnis-Bildschirm
  await p.locator('#next').evaluate((b) => { b.click(); b.click(); });
  await sleep(300);
  assert.deepEqual(tv.inbox.filter((m) => m.type === 'continue'), [{ type: 'continue', from: 'results' }]);
  // Siegerehrung mit Gleichstand
  tv.view({ view: 'finale', place: 1, total: 1, count: 3, winners: 2, awards: [] });
  await p.waitForSelector('.finale-phone');
  assert.equal(await p.innerText('.finale-phone h1'), 'Ihr teilt euch den Sieg!');
  assert.match(await p.innerText('.finale-phone .pts-line'), /^1 Abendpunkt$/);
  tv.view({ view: 'finale', place: 1, total: 12, count: 3, winners: 1, awards: [] });
  await p.waitForFunction(() => document.querySelector('.finale-phone h1')?.textContent === 'Du gewinnst den Abend!');
  await p.click('#next');
  await sleep(200);
  assert.deepEqual(tv.inbox.filter((m) => m.type === 'continue').at(-1), { type: 'continue', from: 'finale' });
  // Regelkarte: vom TV verworfenes „Los geht’s!“ ist nach 1,5 s wieder antippbar
  tv.view({ view: 'rules', gameId: 'timing', game: 'Zeitgefühl', rules: ['Stoppen'] });
  await p.click('.rules-phone #go');
  assert.equal(await p.locator('.rules-phone #go').isDisabled(), true);
  await p.waitForFunction(() => !document.querySelector('.rules-phone #go').disabled, null, { timeout: 2500 });
  // Menü im Rundenspiel: „Überspringen“ statt „Zug überspringen“; Ton mit Zielzustand
  tv.view({ view: 'timing.play', theme: null });
  await p.click('#menu-btn');
  await p.waitForSelector('.sheet >> text=/^Überspringen$/');
  await p.click('.sheet >> text=Ton am TV aus');
  await sleep(200);
  assert.deepEqual(tv.inbox.filter((m) => m.type === 'mute').at(-1), { type: 'mute', on: true });
  // Silvester-Modus aus → Titel und Kopfzeile „Party-Arena“
  tv.send({ type: 'view', view: 'replaced', me: null, season: false });
  await p.waitForFunction(() => document.title === 'Party-Arena' && document.querySelector('#me .name')?.textContent === 'Party-Arena');
  tv.send({ type: 'view', view: 'join', claimable: [], me: null, season: true });
  await p.waitForFunction(() => document.title === 'Silvester-Arena' && document.querySelector('.hero-kicker')?.textContent === 'Silvester-Arena');
  assert.deepEqual(errors, []);
  tv.ws.close();
  await p.context().close();
});

test('Avatar wird nach Verlust des Platzes nicht mehr automatisch gespeichert (Review E, N3)', async () => {
  const errors = [];
  const tv = await fakeTv();
  const p = await phone(errors);
  await p.fill('#name', 'Anna');
  await p.click('#go');
  await p.waitForFunction(() => window.__phone.online);
  tv.view(LOBBY);
  await p.click('.avatar-nudge');
  await p.click('.av-kind [data-v="malen"]');
  await p.click('.av-base [data-v="blank"]');
  const c = await box(p, '.av-ink');
  await p.mouse.move(c.x + 30, c.y + 30);
  await p.mouse.down();
  await p.mouse.move(c.x + 120, c.y + 90, { steps: 5 });
  await p.mouse.up();
  // anderes Handy übernimmt den Platz
  tv.send({ type: 'view', view: 'replaced', me: null });
  await p.waitForSelector('text=Platz übernommen');
  await sleep(300);
  assert.equal(tv.inbox.filter((m) => m.type === 'avatar').length, 0);
  assert.deepEqual(errors, []);
  tv.ws.close();
  await p.context().close();
});

test('Verbindungsbanner und Hinweise fangen keine Tipps ab; Ton wird auch beim Loslassen entsperrt', async () => {
  const errors = [];
  const tv = await fakeTv();
  const p = await phone(errors, {
    init: () => {
      window.__acs = 0;
      const AC = window.AudioContext;
      window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__acs++; } };
    },
  });
  // touchend/pointerup/click zählen auf Touch-Geräten als Nutzeraktion (pointerdown nicht)
  await p.evaluate(() => document.body.dispatchEvent(new Event('touchend', { bubbles: true })));
  assert.equal(await p.evaluate(() => window.__acs), 1, 'AudioContext beim Loslassen angelegt');
  await p.fill('#name', 'Anna');
  await p.click('#go');
  await p.waitForFunction(() => window.__phone.online);
  tv.view(LOBBY);
  await p.waitForSelector('.lobby-phone');
  const hit = (sel) => p.evaluate((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!el?.closest(s);
  }, sel);
  tv.send({ type: 'event', event: 'toast', text: 'Noch 10 Minuten bis Mitternacht', me: ME, ctl: CTL, paused: null, react: true });
  await p.waitForSelector('.phone-toast');
  assert.equal(await hit('.phone-toast'), false, 'Hinweis lässt Tipps durch');
  await p.evaluate(() => { document.getElementById('conn').hidden = false; });
  assert.equal(await hit('#conn'), false, 'Banner ohne Knopf lässt Tipps durch');
  await p.evaluate(() => { document.getElementById('conn').innerHTML = 'x <button class="small" id="reconnect">Neu</button>'; });
  assert.equal(await hit('#conn #reconnect'), true, 'Knopf im Banner bleibt bedienbar');
  assert.deepEqual(errors, []);
  tv.ws.close();
  await p.context().close();
});

test('Ältere Handys: Rückfall für color-mix() und dvh', () => {
  const css = fs.readFileSync(new URL('../web/phone/phone.css', import.meta.url), 'utf8');
  assert.match(css, /max-height: 92vh; max-height: min\(92vh, 92dvh\)/);
  // Klebestreifen in Spielfarbe: einfarbiger Grundwert, color-mix() nur hinter @supports – und nirgends sonst
  assert.match(css, /\.kit \{ --tape-c: var\(--tape-alpha\);/);
  assert.match(css, /\.kit-page \{ --tape-c: var\(--tape-alpha\);/);
  const guarded = /@supports \(color: color-mix\([^)]*\)\) \{[^\n]*\}\n/g;
  assert.ok(css.match(guarded)?.length, 'color-mix()-Variante hinter @supports fehlt');
  assert.doesNotMatch(css.replace(guarded, '').replace(/\/\*[\s\S]*?\*\//g, ''), /color-mix\(/, 'color-mix() ohne Rückfall');
  // Haubenalarm-Tasten brauchen keinen Rückfall mehr: flache Farbe ohne color-mix()
  const tiel = fs.readFileSync(new URL('../web/games/tiel/phone.css', import.meta.url), 'utf8');
  assert.doesNotMatch(tiel, /color-mix/);
});

test('Lizenzen: „Zurück zur Arena“ schließt den Tab statt die Arena ein zweites Mal zu öffnen (Review 5-C K6)', async () => {
  const errors = [];
  const tv = await fakeTv();
  const p = await phone(errors);
  await p.fill('#name', 'Anna');
  await p.click('#go');
  await p.waitForFunction(() => window.__phone.online);
  tv.view(LOBBY);
  await p.click('#settings-open');
  const [lic] = await Promise.all([p.context().waitForEvent('page'), p.click('.set-version a')]);
  await lic.waitForSelector('#back');
  const opened = tv.inbox.length;
  await Promise.all([lic.waitForEvent('close'), lic.click('#back')]);
  await sleep(300);
  assert.equal(await p.evaluate(() => window.__phone.online), true, 'Arena-Tab bleibt verbunden');
  assert.equal(await p.locator('#conn.sheet').count(), 0, 'kein „in einem anderen Tab offen“');
  assert.ok(tv.inbox.slice(opened).every((m) => m.type !== 'join' && m.type !== 'hello'), 'keine zweite Sitzung');
  // Direkt geöffnet (kein Tab zum Schließen): Hinweis statt stiller Knopf
  const direct = await p.context().newPage();
  await direct.goto(`http://localhost:${srv.port}/licenses.html`);
  await direct.evaluate(() => {
    Object.defineProperty(history, 'length', { get: () => 1 }); // nichts zum Zurückgehen
    window.close = () => {}; // und der Browser verweigert das Schließen
  });
  await direct.click('#back');
  await direct.waitForSelector('#back-note:not([hidden])');
  assert.deepEqual(errors, []);
  tv.ws.close();
  await p.context().close();
});

test('Leitung weg bei offenem Menü, Rückfrage zählt in der Pause, kaputter Avatar-Speicher (Review 5-C K2, K7, K8)', async () => {
  const errors = [];
  const tv = await fakeTv();
  // K7: Speicher enthält JSON im falschen Format – das Handy darf nicht bei „Verbinde …“ hängen bleiben
  const p = await phone(errors, { init: () => localStorage.setItem('sa.avatar', '{"strokes":[null,{"c":"#fff"}],"bg":null}') });
  await p.fill('#name', 'Anna');
  await p.click('#go');
  await p.waitForFunction(() => window.__phone.online);
  tv.view({ ...LOBBY, me: { ...ME, hasAvatar: false } });
  await p.waitForSelector('.lobby-card');
  tv.view({ ...LOBBY, me: { ...ME, hasAvatar: true } });
  await sleep(200);
  await p.evaluate(() => localStorage.setItem('sa.avatar', '7'));
  tv.view({ ...LOBBY, me: { ...ME, name: 'Anna', hasAvatar: false }, total: 3 });
  await p.waitForSelector('.lobby-card');
  await p.click('.avatar-nudge');
  await p.waitForSelector('.av-page .avatar-board');
  await p.click('#cancel');
  // K2: Vertretung öffnet ihr Menü, dann kommt die feste Leitung zurück → Menü schließt, kein Fehler
  tv.view({ view: 'timing.play', ctl: { ...CTL, standIn: true, id: 's1' } });
  await p.click('#menu-btn');
  await p.waitForSelector('.menu-sheet >> text=Leitung behalten');
  tv.view({ view: 'timing.play', me: { ...ME, leader: false }, ctl: null });
  await p.waitForSelector('.menu-sheet', { state: 'detached' });
  assert.equal(tv.inbox.filter((m) => m.type === 'setLeader').length, 0);
  // K8: Rückfrage an die Leitung zählt weiter, auch wenn das Handy „pausiert“ zeigt
  tv.view({ ...LOBBY, view: 'results', game: 'Zeitgefühl', place: 1, award: 2, total: 5, highlights: [], paused: 'Pause', ctl: { ...CTL, paused: true }, ask: { name: 'Ben', color: '#5ab0ff', left: 15_000 } });
  await p.waitForSelector('.ask-left');
  const first = parseInt(await p.innerText('.ask-left'), 10);
  await sleep(2300);
  const later = parseInt(await p.innerText('.ask-left'), 10);
  assert.ok(later <= first - 2, `Restzeit läuft (${first} → ${later})`);
  assert.deepEqual(errors.filter((e) => !e.includes('clientError')), []);
  tv.ws.close();
  await p.context().close();
});

test('Optik (Review 5-D): Name im Kopf ganz lesbar, Platz-Sticker mit Zahl, ein Startknopf, Spielplan ohne „Pause“, „Aussetzen lassen“', async () => {
  const errors = [];
  const tv = await fakeTv();
  const p = await phone(errors); // 360×640
  await p.fill('#name', 'Maximilianus');
  await p.click('#go');
  await p.waitForFunction(() => window.__phone.online);
  const MAX = { ...ME, name: 'Maximilianus' };
  const truncated = () => p.evaluate(() => { const n = document.querySelector('#me .name'); return n.scrollWidth > n.clientWidth; });
  const players = [{ id: 's1', name: 'Maximilianus', color: '#ff5f6d', connected: true }, { id: 's2', name: 'Ben', color: '#5ab0ff', connected: true }];
  const games = [{ id: 'estimate', title: 'Schätzeisen', blurb: 'Schätzen.', playable: true, minPlayers: 1, maxPlayers: 4, options: [] }];
  for (const width of [390, 360]) {
    await p.setViewportSize({ width, height: 700 });
    // A3: Spielleitung im Spiel mit „?“ und Abendpunkten – „Maximilianus“ bleibt ganz
    tv.view({ ...LOBBY, me: MAX, players, games, total: 120 });
    await p.waitForSelector('#pts');
    assert.equal(await truncated(), false, `Lobby ${width}`);
    tv.view({ view: 'timing.play', me: MAX });
    await p.waitForSelector('#help-btn');
    assert.equal(await truncated(), false, `im Spiel ${width}`);
    assert.equal(await p.locator('#me .badge[aria-label="Spielleitung"]').count(), 1, 'Leitung als Stern am Gesicht');
    const help = await box(p, '#help-btn');
    assert.ok(help.width >= 44 && help.height >= 44, `? ${help.width}×${help.height}`);
  }
  // B2: Platz-Sticker zeigt die Zahl in Tinte, nicht in Stickerfarbe
  tv.view({ view: 'results', me: MAX, game: 'Schätzeisen', place: 1, award: 10, total: 20, highlights: [] });
  await p.waitForSelector('.res-place');
  const [fg, sticker] = await p.evaluate(() => {
    const el = document.querySelector('.res-place');
    return [getComputedStyle(el).color, getComputedStyle(el, '::after').backgroundColor];
  });
  assert.notEqual(fg, sticker, 'Zahl hebt sich vom Sticker ab');
  // B3: offene Spielkarte hat keinen eigenen Startknopf – der Fußknopf startet
  tv.view({ ...LOBBY, me: MAX, players, games, total: 0 });
  await p.click('#mode-single'); // Startweg Einzelspiel: erst dann steht die Liste da
  await p.click('.catalog .game-card .head');
  assert.equal(await p.locator('.catalog .game-card button.pbtn').count(), 0);
  assert.equal(await p.innerText('#party-start'), 'Schätzeisen starten');
  // B5: Spielleitung stellt jemanden auf „setzt aus“ – Knopf und Zustand heißen verschieden
  assert.equal(await p.locator('.sitout-card button').innerText(), 'Aussetzen lassen');
  // B4: Spielplan nach dem Mix-Start – kein „Pause“, kein Pausenzeichen, kein „Weiter“ (auch nicht für die Leitung)
  for (const who of [{ me: { ...MAX, leader: false }, ctl: null }, { me: MAX, ctl: { ...CTL, paused: false } }]) {
    tv.view({ ...LOBBY, ...who, players, games, paused: 'Gleich geht’s los', pauseReason: 'plan' });
    await p.waitForSelector('#pausebar .plan-card');
    const t = await p.innerText('#pausebar');
    assert.doesNotMatch(t, /pause/i);
    assert.match(t, /Gleich geht’s los/);
    assert.equal(await p.locator('#pausebar button').count(), 0, 'kein „Weiter“ im Spielplan');
    tv.view({ ...LOBBY, ...who, players, games, paused: null, pauseReason: null });
    await p.waitForSelector('#pausebar', { state: 'detached' });
  }
  // Jeder Grund (pauseReason) bekommt seinen Text – unabhängig vom Anzeigetext in `paused`
  const reasons = [
    ['players', 'Warte auf Ben …', false, /Warte auf Ben/, /sobald alle wieder da sind/],
    ['background', 'egal', false, /zeigt gerade was anderes/, /wieder auf dem Fernseher/],
    ['rules', 'egal', true, /Regeln am Fernseher/, /Alle lesen am Fernseher mit/],
    ['rules', 'egal', false, /Regeln am Fernseher/, /Lies mit/],
    ['leader', 'egal', true, /Du hast pausiert/, /Alle warten auf dich/],
    ['leader', 'egal', false, /\S hat pausiert/, /Du musst nichts tun/],
    ['newYear', 'egal', true, /Frohes Neues!/, /anstoßen – tipp auf „Weiter“/],
    ['newYear', 'egal', false, /Frohes Neues!/, /anstoßen – .+ macht weiter, wenn alle wieder da sind/],
  ];
  for (const [reason, text, mine, title, hint] of reasons) {
    const who = mine ? { me: MAX, ctl: { ...CTL, paused: true } } : { me: { ...MAX, leader: false }, ctl: null };
    tv.view({ view: 'timing.play', ...who, paused: text, pauseReason: reason });
    await p.waitForSelector(`#pausebar[data-reason="${reason}"]`);
    await p.waitForFunction((m) => !!document.querySelector('#pausebar button') === m, mine);
    const t = await p.innerText('#pausebar');
    assert.match(t, title, `${reason}/${mine}: ${t}`);
    assert.match(t, hint, `${reason}/${mine}: ${t}`);
    assert.equal(await p.locator('#pausebar .plan-card').count(), 0);
    tv.view({ view: 'timing.play', ...who, paused: null, pauseReason: null });
    await p.waitForSelector('#pausebar', { state: 'detached' });
  }
  // Leitung hält nicht selbst an (wartet auf Mitspieler) → kein „Weiter“, auch wenn zugleich ihre Pause gilt
  tv.view({ view: 'timing.play', me: MAX, ctl: { ...CTL, paused: true }, paused: 'Warte auf Ben …', pauseReason: 'players' });
  await p.waitForSelector('#pausebar[data-reason="players"]');
  assert.equal(await p.locator('#pausebar button').count(), 0);
  tv.view({ view: 'timing.play', me: MAX, ctl: CTL, paused: null, pauseReason: null });
  await p.waitForSelector('#pausebar', { state: 'detached' });
  assert.deepEqual(errors, []);
  tv.ws.close();
  await p.context().close();
});

test('Ergebnis und Siegerehrung (ui-plan 3A): ganze Tabelle bei 390 × 780, Knopf nach Ziel, Solo nebeneinander, getrennte neue Wertung', async () => {
  const errors = [];
  const tv = await fakeTv();
  const p = await phone(errors);
  await p.setViewportSize({ width: 390, height: 780 });
  await p.fill('#name', 'Anna');
  await p.click('#go');
  await p.waitForFunction(() => window.__phone.online);
  const board = [
    { id: 's3', name: 'Cleo', color: '#ff7ac8', total: 10, place: 1, award: 10 },
    { id: 's4', name: 'Dave', color: '#b18cff', total: 6, place: 2, award: 6 },
    { id: 's1', name: 'Anna', color: '#ff5f6d', total: 3, place: 3, award: 3 },
    { id: 's2', name: 'Ben', color: '#5ab0ff', total: 3, place: 3, award: 3 },
  ];
  const res = { view: 'results', game: 'Schätzeisen', gameId: 'estimate', place: 3, award: 3, scoreLabel: '0 Punkte', total: 3, mix: null, away: [], sitOut: [], canVote: true,
    highlights: [{ title: 'Augenmaß des Abends', icon: 'target' }], board };
  // Leitung, kein Mix: Kopfzeile, alle vier Zeilen ohne Scrollen sichtbar, dann erst Auszeichnung; Knopf „Zur Spielauswahl“
  tv.view(res);
  await p.waitForSelector('.result-phone .rank-board');
  await sleep(800);
  const fit = await p.evaluate(() => {
    const body = document.querySelector('.result-phone .page-body').getBoundingClientRect();
    const rows = [...document.querySelectorAll('.rank-board .board-row')].map((r) => r.getBoundingClientRect());
    const order = [...document.querySelector('.result-phone .page-body').children].map((c) => c.className.split(' ')[0]);
    return { rows: rows.length, hidden: rows.filter((r) => r.bottom > body.bottom + 1 || r.top < body.top - 1).length, order };
  });
  assert.equal(fit.rows, 4);
  assert.equal(fit.hidden, 0, 'ganze Tabelle bei 390 × 780 sichtbar');
  assert.ok(fit.order.indexOf('card') < fit.order.indexOf('award-pill'), `Tabelle vor Auszeichnung: ${fit.order}`);
  assert.equal(await p.innerText('.result-phone h1'), 'Platz 3');
  assert.match(await p.innerText('.result-phone .pts-line'), /^\+3 Abendpunkte · im Spiel: 0 Punkte$/);
  assert.match(await p.innerText('.rank-board .board-h'), /Gesamt heute\s*Dazu\s*Gesamt/i);
  assert.equal((await p.innerText('#next')).trim(), 'Zur Spielauswahl');
  // Party-Mix: „Nächstes Spiel“ bzw. „Zur Siegerehrung“; Gast erfährt, worauf gewartet wird
  tv.view({ ...res, mix: { index: 1, total: 3, next: 'Zeitgefühl', remaining: 0, hold: true, blocked: null, waiting: [] } });
  await p.waitForFunction(() => document.querySelector('#next')?.textContent.trim() === 'Nächstes Spiel');
  tv.view({ ...res, mix: { index: 3, total: 3, next: null, remaining: 0, hold: true, blocked: null, waiting: [] } });
  await p.waitForFunction(() => document.querySelector('#next')?.textContent.trim() === 'Zur Siegerehrung');
  tv.view({ ...res, me: { ...ME, leader: false }, leaderName: 'Cleo' });
  await p.waitForSelector('.result-phone .wait-pill');
  assert.match(await p.innerText('.result-phone .foot'), /geht gleich zur Spielauswahl/);
  // Solo: Heute und Rekord nebeneinander, gleiche Einheit, fremder Halter mit Namen; keine Ein-Zeilen-Tabelle
  const solo = { status: 'kept', title: 'Rekord: 15 Punkte', line: 'Heute: 3 Punkte · Rekord hält Ben, 3. Dez. 2026', head: 'Der Rekord bleibt stehen', today: '3 Punkte', best: { label: 'Rekord', value: '15 Punkte', by: 'Ben, 3. Dez. 2026' }, note: '' };
  tv.view({ ...res, place: 1, scoreLabel: '3 Punkte', board: [board[2]], solo, highlights: [] });
  await p.waitForSelector('.solo-card .sc-cell.best');
  const cells = await p.evaluate(() => [...document.querySelectorAll('.solo-card .sc-cell')].map((c) => ({ text: c.innerText, top: Math.round(c.getBoundingClientRect().top) })));
  assert.match(cells[0].text, /Heute\s*3 Punkte/i);
  assert.match(cells[1].text, /Rekord\s*15 Punkte\s*Ben, 3\. Dez\. 2026/i);
  assert.equal(cells[0].top, cells[1].top, 'nebeneinander');
  assert.equal(await p.locator('.result-phone .rank-board').count(), 0, 'keine Tabelle mit nur einer Zeile');
  assert.equal(await p.innerText('.result-phone h1'), 'Solo-Partie');
  assert.doesNotMatch(await p.innerText('.result-phone .pts-line'), /im Spiel/, 'Heute steht schon im Zettel');
  // Älterer TV ohne die neuen Felder: Titel und Zeile wie bisher
  tv.view({ ...res, place: 1, board: [board[2]], solo: { status: 'first', title: 'Erster Solo-Rekord!', line: '3 Punkte – ab jetzt die Marke' }, highlights: [] });
  await p.waitForFunction(() => /ab jetzt die Marke/.test(document.querySelector('.solo-card')?.innerText ?? ''));
  // Siegerehrung: Weiterspielen und abgesetzt darunter die neue Wertung mit ihren Folgen
  tv.view({ view: 'finale', place: 3, total: 3, count: 4, winners: 1, awards: [], board: board.map(({ award, ...x }) => x) });
  await p.waitForSelector('.finale-phone .fresh-block');
  assert.match(await p.innerText('.fresh-block'), /Neue Wertung starten\s*Alle auf 0/);
  const fin = await p.evaluate(() => {
    const body = document.querySelector('.finale-phone .page-body').getBoundingClientRect();
    return [...document.querySelectorAll('.rank-board .board-row')].filter((r) => r.getBoundingClientRect().bottom > body.bottom + 1).length;
  });
  assert.equal(fin, 0, 'Abendwertung im Finale ganz sichtbar');
  // Drei teilen sich den Sieg, Leitung mit beiden Knöpfen und Reaktionsleiste: alle vier Zeilen sichtbar
  const tied = [
    { id: 's1', name: 'Anna', color: '#ff5f6d', total: 13, place: 1 }, { id: 's2', name: 'Ben', color: '#5ab0ff', total: 13, place: 1 },
    { id: 's3', name: 'Cleo', color: '#ff7ac8', total: 13, place: 1 }, { id: 's4', name: 'Dave', color: '#b18cff', total: 7, place: 4 },
  ];
  tv.view({ view: 'finale', place: 1, total: 13, count: 4, winners: 3, awards: [], board: tied });
  await p.waitForSelector('.finale-phone.win .co-win');
  await sleep(900);
  const won = await p.evaluate(() => {
    const body = document.querySelector('.finale-phone .page-body').getBoundingClientRect();
    return { rx: !document.querySelector('#reactbar')?.hidden, hidden: [...document.querySelectorAll('.rank-board .board-row')].filter((r) => r.getBoundingClientRect().bottom > body.bottom + 1).length };
  });
  assert.equal(won.rx, true, 'Reaktionsleiste ist da');
  assert.equal(won.hidden, 0, 'Abendwertung bei drei Siegern ganz sichtbar (390 × 780, Leitung)');
  await shot(p, 'phone-client-3a-finale-tied-leader');
  assert.deepEqual(errors, []);
  tv.ws.close();
  await p.context().close();
});
