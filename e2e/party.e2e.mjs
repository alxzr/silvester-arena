// Party-Funktionen: Reaktionen vom Handy (😂 👏 …) und die Ruhmeshalle über alle Abende.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer, launch, openTv, openPhone, shot, startGame, openSettings, ceremonyDone } from './harness.mjs';

let server;
let browser;
before(async () => {
  server = await startServer();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  server?.stop();
});

/** Zählt am TV jede neu aufsteigende Blase (die Blasen verschwinden nach ~3 s wieder). */
async function countBubbles(tv) {
  await tv.evaluate(() => {
    window.__bubbles = [];
    new MutationObserver((list) => {
      for (const m of list) for (const n of m.addedNodes) if (n.classList?.contains('react-bubble')) window.__bubbles.push(n.querySelector('.rb-emoji').textContent + n.querySelector('.rb-name').textContent);
    }).observe(document.getElementById('reactions'), { childList: true });
  });
}
const bubbles = (tv) => tv.evaluate(() => window.__bubbles);

/** Handy ohne Browser (rohe WebSocket) – kann schneller senden, als die Handy-Oberfläche erlaubt. */
async function rawPhone(base, name) {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?role=player&id=raw-${name}`);
  const inbox = [];
  ws.on('message', (d) => inbox.push(JSON.parse(String(d))));
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  ws.send(JSON.stringify({ type: 'join', name }));
  const wait = async (fn, ms = 5000) => {
    const end = Date.now() + ms;
    for (;;) {
      const hit = inbox.find(fn);
      if (hit) return hit;
      if (Date.now() > end) throw new Error('keine passende Nachricht');
      await new Promise((r) => setTimeout(r, 50));
    }
  };
  await wait((m) => m.type === 'view' && m.view === 'lobby');
  return { ws, inbox, wait, send: (m) => ws.send(JSON.stringify(m)) };
}

test('Reaktionen in der Lobby: nie über dem QR-Zettel; reduzierte Bewegung/Sparmodus: ortsfest, verschwinden auch ohne Animation', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  await tv.waitForSelector('.lobby .join-card');
  const cem = await rawPhone(server.base, 'Cem');
  await tv.waitForSelector('.slot.filled');
  await tv.evaluate(() => {
    window.__spans = [];
    new MutationObserver((list) => {
      for (const m of list) for (const n of m.addedNodes) if (n.classList?.contains('react-bubble')) {
        const r = n.getBoundingClientRect();
        window.__spans.push({ left: r.left, right: r.right });
      }
    }).observe(document.getElementById('reactions'), { childList: true });
  });
  const react = async (r) => {
    cem.send({ type: 'react', r });
    await tv.waitForTimeout(760); // Drossel: eine je 700 ms
  };
  for (let i = 0; i < 6; i++) await react('clap');
  const card = await tv.locator('.lobby .join-card').evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right }; });
  const spans = await tv.evaluate(() => window.__spans);
  assert.ok(spans.length >= 5, `Blasen: ${spans.length}`);
  for (const b of spans) assert.ok(b.left >= card.right || b.right <= card.left, `Blase ${Math.round(b.left)}–${Math.round(b.right)} über dem QR-Zettel (${Math.round(card.left)}–${Math.round(card.right)})`);
  await tv.waitForFunction(() => !document.querySelector('#reactions .react-bubble'), null, { timeout: 6000 });

  // Reduzierte Bewegung: kein Aufsteigen, kurz an Ort und Stelle, dann weg
  await tv.emulateMedia({ reducedMotion: 'reduce' });
  await react('fire');
  const bubble = tv.locator('#reactions .react-bubble').last();
  assert.equal(await bubble.evaluate((el) => getComputedStyle(el).animationName), 'react-still');
  const y1 = (await bubble.boundingBox()).y;
  await tv.waitForTimeout(700);
  const y2 = (await bubble.boundingBox()).y;
  assert.ok(Math.abs(y2 - y1) < 2, `ortsfest (${y1} → ${y2})`);
  await shot(tv, 'party-4-reaction-still');
  await tv.waitForFunction(() => !document.querySelector('#reactions .react-bubble'), null, { timeout: 3000 });
  await tv.emulateMedia({ reducedMotion: 'no-preference' });
  // Sparmodus: gleiche ruhige Einblendung
  await tv.evaluate(() => document.body.classList.add('eco'));
  cem.send({ type: 'react', r: 'laugh' });
  await tv.waitForSelector('#reactions .react-bubble');
  assert.equal(await tv.locator('#reactions .react-bubble').last().evaluate((el) => getComputedStyle(el).animationName), 'react-still');
  await tv.waitForFunction(() => !document.querySelector('#reactions .react-bubble'), null, { timeout: 3000 });
  await tv.evaluate(() => document.body.classList.remove('eco'));
  // Ganz ohne Animation (kein animationend): die Blase geht trotzdem wieder weg
  await tv.addStyleTag({ content: '.react-bubble { animation: none !important; }' });
  await tv.waitForTimeout(760);
  cem.send({ type: 'react', r: 'shock' });
  await tv.waitForSelector('#reactions .react-bubble');
  await tv.waitForFunction(() => !document.querySelector('#reactions .react-bubble'), null, { timeout: 5000 });
  assert.deepEqual(errors, []);
  cem.ws.close();
  await tv.context().close();
});

test('Reaktionen: erscheinen am TV in Lobby und Spiel, werden gedrosselt, Schalter aus', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await countBubbles(tv);

  // Lobby: Leiste sichtbar, Antippen → Blase in Annas Farbe am TV
  await anna.waitForSelector('#reactbar:not([hidden]):not(.arming) .rx[data-r="laugh"]'); // nach der Schonfrist
  await anna.click('#reactbar .rx[data-r="laugh"]');
  await tv.waitForSelector('#reactions .react-bubble');
  assert.deepEqual(await bubbles(tv), ['😂Anna']);
  assert.equal(await tv.locator('#reactions .react-bubble .avatar').count(), 1, 'mit Avatar');
  await tv.waitForTimeout(700); // aufgestiegen
  await shot(tv, 'party-1-reaction-lobby');
  await shot(anna, 'party-1-phone-lobby');

  // Doppeltippen: das Handy selbst lässt nur eine je 700 ms durch
  await anna.waitForTimeout(750);
  await anna.click('#reactbar .rx[data-r="fire"]');
  await anna.click('#reactbar .rx[data-r="fire"]');
  await tv.waitForTimeout(400);
  assert.equal((await bubbles(tv)).filter((b) => b === '🔥Anna').length, 1);

  // Der TV drosselt verbindlich – auch wer an der Oberfläche vorbei sendet
  const cem = await rawPhone(server.base, 'Cem');
  for (let i = 0; i < 5; i++) cem.send({ type: 'react', r: 'poo' });
  cem.send({ type: 'react', r: 'gibtsnicht' });
  await cem.wait((m) => m.type === 'event' && m.event === 'reactCool' && m.ms > 0);
  await tv.waitForTimeout(400);
  assert.equal((await bubbles(tv)).filter((b) => b.endsWith('Cem')).length, 1);
  // Dauerfeuer im Takt → Abklingzeit, die das Handy als Füllbalken zeigt
  await ben.waitForSelector('#reactbar:not([hidden]):not(.arming)');
  for (let i = 0; i < 10; i++) {
    await ben.click('#reactbar .rx[data-r="cheers"]');
    await ben.waitForTimeout(730);
  }
  await ben.waitForSelector('#reactbar.cool-long .rx-cool:not([hidden])');
  await shot(ben, 'party-2-phone-cooldown');
  const benCount = (await bubbles(tv)).filter((b) => b === '🥂Ben').length;
  assert.ok(benCount >= 9 && benCount <= 10, `Ben: ${benCount}`);
  await ben.click('#reactbar .rx[data-r="cheers"]');
  await tv.waitForTimeout(300);
  assert.equal((await bubbles(tv)).filter((b) => b === '🥂Ben').length, benCount, 'in der Abklingzeit kommt nichts an');
  assert.ok(await tv.evaluate(() => document.querySelectorAll('#reactions .react-bubble').length <= 12));
  cem.ws.close();
  await ben.waitForSelector('#reactbar:not(.cooling)', { timeout: 7000 }); // Abklingzeit vorbei

  // Laufendes Spiel (Minigolf): wer zielt, hat keine Leiste; wer wartet, kann reagieren
  await startGame(anna, 'Minigolf', ['3 (kurz)']);
  const [aimer, waiter] = await Promise.race([
    anna.waitForSelector('.pad').then(() => [anna, ben]),
    ben.waitForSelector('.pad').then(() => [ben, anna]),
  ]);
  await waiter.waitForSelector('#reactbar:not([hidden])');
  assert.equal(await aimer.locator('#reactbar').isHidden(), true, 'Zielende Person: keine Leiste');
  await waiter.waitForTimeout(800);
  await waiter.click('#reactbar .rx[data-r="shock"]');
  await tv.waitForFunction(() => window.__bubbles.some((b) => b.startsWith('😱')));
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'game');
  await tv.waitForTimeout(700);
  await shot(tv, 'party-3-reaction-game');
  await shot(waiter, 'party-3-phone-wait');
  await shot(aimer, 'party-3-phone-aim');
  // auch während der Pause
  await anna.click('#menu-btn');
  await anna.click('.sheet >> text=Pause');
  await tv.waitForSelector('#pause:not([hidden])');
  await waiter.waitForTimeout(800);
  await waiter.click('#reactbar .rx[data-r="clap"]');
  await tv.waitForFunction(() => window.__bubbles.filter((b) => b.startsWith('👏')).length >= 1);
  await tv.evaluate(() => window.__arena.finishGame());
  await anna.waitForSelector('.result-phone #next');
  await ceremonyDone(tv);
  await anna.click('.result-phone #next');

  // Schalter aus: Leiste verschwindet, TV ignoriert Reaktionen; Einstellung bleibt nach TV-Neustart
  const sheet = await openSettings(anna);
  assert.equal(await sheet.locator('.set-switch[data-k="react"]').getAttribute('aria-pressed'), 'true');
  await sheet.locator('.set-switch[data-k="react"]').click();
  await ben.waitForSelector('#reactbar', { state: 'hidden' });
  await tv.waitForFunction(() => JSON.parse(localStorage.getItem('arena.display')).react === false);
  await tv.reload();
  await tv.waitForSelector('.slot.filled >> nth=1');
  await anna.waitForTimeout(800);
  assert.equal(await ben.locator('#reactbar').isHidden(), true);
  assert.equal(await anna.locator('.set-switch[data-k="react"]').getAttribute('aria-pressed'), 'false');
  await sheet.locator('.set-switch[data-k="react"]').click();
  await ben.waitForSelector('#reactbar:not([hidden]):not(.arming)');
  await anna.click('.set-close');

  // Einklappen: bleibt eingeklappt (gemerkt), kleiner Knopf statt Leiste
  await ben.click('#reactbar .rx-toggle');
  await ben.waitForSelector('#reactbar.closed');
  await ben.reload();
  await ben.waitForSelector('#reactbar.closed:not([hidden])');
  await shot(ben, 'party-4-phone-closed');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Ruhmeshalle: füllt sich nach einem Spiel, übersteht TV-Neuladen, öffnen/schließen/zurücksetzen', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  // Altbestand: Anna hat schon 4 Siege (anders geschrieben), dazu kaputte Einträge
  await tv.evaluate(() => {
    localStorage.setItem('silvester-arena.fame', JSON.stringify({
      v: 1, since: Date.parse('2025-12-31T20:00:00'), games: 6,
      players: [{ name: 'ANNA', games: 6, wins: 4, evenings: 1, lastAt: Date.now() - 3600_000, byGame: { golf: { played: 6, wins: 4 } } }, null, { name: 'Zoe', games: 'x' }],
      records: 'kaputt',
    }));
  });
  await tv.reload();
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');

  await startGame(anna, 'Minigolf', ['3 (kurz)']);
  await tv.waitForFunction(() => window.__arena.mode === 'game');
  await tv.evaluate(() => window.__arena.finishGame());
  // fünfter Sieg → kleiner Toast, Ergebnis-Layout bleibt
  await tv.waitForFunction(() => document.getElementById('toast').textContent.includes('5. Sieg für Anna'), null, { timeout: 6000 });
  const fame = await tv.evaluate(() => JSON.parse(localStorage.getItem('silvester-arena.fame')));
  const a = fame.players.find((p) => p.name === 'Anna');
  assert.equal(a.wins, 5);
  assert.equal(a.games, 7);
  assert.equal(a.byGame.golf.wins, 5);
  assert.deepEqual(a.awards, [{ title: 'Testsieger', icon: 'star', n: 1 }]);
  assert.equal(fame.players.find((p) => p.name === 'Ben').games, 1);
  await ceremonyDone(tv);
  await anna.click('.result-phone #next');
  await anna.waitForSelector('.lobby-phone');

  // Öffnen vom Handy der Spielleitung (Mitspieler haben den Knopf nicht)
  assert.equal(await ben.locator('#fame-open').count(), 0);
  await anna.click('#fame-open');
  await tv.waitForSelector('.fame .fame-list li.here');
  assert.match(await tv.locator('.fame-list li').first().innerText(), /Anna[\s\S]*5\s*Siege/);
  assert.equal(await tv.locator('.fame-list li').count(), 2, 'nur wer gespielt hat');
  assert.match(await tv.locator('.fame-tiles').innerText(), /minigolf[\s\S]*Anna/i);
  await shot(tv, 'party-5-fame');
  await anna.waitForSelector('#fame-open:text("schließen")');
  await shot(anna, 'party-5-phone-fame');

  // TV neu laden: Daten bleiben, Seite ist zu und lässt sich wieder öffnen
  await tv.reload();
  await tv.waitForSelector('.slot.filled >> nth=1');
  await anna.waitForSelector('#fame-open:text-is("Ruhmeshalle")');
  await anna.click('#fame-open');
  await tv.waitForSelector('.fame .fame-list li.here');
  assert.match(await tv.locator('.fame-list li').first().innerText(), /5\s*Siege/);
  await anna.click('#fame-open');
  await tv.waitForSelector('.fame', { state: 'detached' });
  await tv.waitForSelector('.lobby');

  // Zurücksetzen mit Sicherheitsabfrage
  const sheet = await openSettings(anna);
  await sheet.locator('[data-a="fame"]').click();
  await anna.click('.modal button:text-is("Abbrechen")');
  await anna.waitForTimeout(300);
  assert.ok(await tv.evaluate(() => JSON.parse(localStorage.getItem('silvester-arena.fame')).players.length > 0), 'Abbrechen löscht nichts');
  await sheet.locator('[data-a="fame"]').click();
  await anna.click('.modal button:text-is("Alles löschen")');
  await tv.waitForFunction(() => JSON.parse(localStorage.getItem('silvester-arena.fame')).players.length === 0);
  await anna.click('.set-close');
  await anna.click('#fame-open');
  await tv.waitForSelector('.fame .fame-empty');
  await shot(tv, 'party-6-fame-empty');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});
