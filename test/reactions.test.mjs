import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReactLimiter, REACTIONS, reactionById, REACT_GAP_MS, BURST_MAX, COOLDOWN_MS } from '../web/core/reactions.js';

test('Reaktionen: sechs feste, eindeutige Einträge', () => {
  assert.equal(REACTIONS.length, 6);
  assert.deepEqual(REACTIONS.map((r) => r.emoji), ['😂', '👏', '😱', '🔥', '💩', '🥂']);
  assert.equal(new Set(REACTIONS.map((r) => r.id)).size, 6);
  assert.equal(reactionById('clap').emoji, '👏');
  assert.equal(reactionById('__proto__'), null);
  assert.equal(reactionById(undefined), null);
});

test('Drossel: höchstens eine Reaktion je 700 ms und Absender', () => {
  const lim = new ReactLimiter();
  assert.equal(lim.hit('a', 1000).ok, true);
  const no = lim.hit('a', 1000 + REACT_GAP_MS - 1);
  assert.equal(no.ok, false);
  assert.equal(no.until, 1000 + REACT_GAP_MS);
  // andere Absender sind unabhängig
  assert.equal(lim.hit('b', 1001).ok, true);
  assert.equal(lim.hit('a', 1000 + REACT_GAP_MS).ok, true);
  // verworfene Versuche verlängern nichts
  assert.equal(lim.hit('a', 1000 + 2 * REACT_GAP_MS).ok, true);
});

test('Drossel: Dauerfeuer löst eine Abklingzeit aus, danach geht es wieder', () => {
  const lim = new ReactLimiter();
  let t = 0;
  let last;
  for (let i = 0; i < BURST_MAX; i++) {
    last = lim.hit('a', t);
    assert.equal(last.ok, true, `Reaktion ${i + 1}`);
    t += REACT_GAP_MS;
  }
  // die auslösende Reaktion geht noch durch und meldet das Ende der Abklingzeit
  const coolEnd = t - REACT_GAP_MS + COOLDOWN_MS;
  assert.equal(last.until, coolEnd);
  assert.equal(lim.blockedUntil('a', t), coolEnd);
  assert.deepEqual(lim.hit('a', t), { ok: false, until: coolEnd });
  assert.equal(lim.hit('a', coolEnd - 1).ok, false);
  assert.equal(lim.hit('a', coolEnd).ok, true);
  assert.equal(lim.blockedUntil('a', coolEnd + REACT_GAP_MS), 0);
});

test('Drossel: gemächliches Reagieren löst nie die Abklingzeit aus', () => {
  const lim = new ReactLimiter();
  for (let i = 0; i < 100; i++) assert.equal(lim.hit('a', i * 1400).ok, true);
  lim.forget('a');
  assert.equal(lim.blockedUntil('a', 0), 0);
});

test('Reaktionsleiste: alle Antwort-Ansichten der Spiele blenden sie aus, bis abgeschickt ist', async () => {
  const { reactBarBusy } = await import('../web/phone/reactions.js');
  // Minimaler #view-Ersatz: hat eine bedienbare Schaltfläche, bis „abgeschickt“ markiert ist
  const root = (sent) => ({
    querySelector: (sel) => (sel === '[data-sent]' ? (sent ? {} : null) : sel.startsWith('button') ? (sent ? null : {}) : null),
    contains: () => false,
  });
  // Antwort-Ansichten aller zwölf Spiele (Rundenspiele über kit.*)
  for (const view of ['kit.choice', 'kit.number', 'kit.text', 'blei.write', 'confess.answer', 'fib.answer', 'slk.write', 'slk.judge', 'draw.choose', 'draw.guess']) {
    assert.equal(reactBarBusy(view, {}, root(false)), true, `${view}: beim Antworten aus`);
    assert.equal(reactBarBusy(view, {}, root(true)), false, `${view}: nach dem Abschicken an`);
  }
  for (const view of ['draw.canvas', 'golf.aim', 'kork.pad', 'tiel.pad', 'tiel.whistle', 'timing.play']) assert.equal(reactBarBusy(view, {}, root(true)), true, `${view}: Gesten`);
  for (const view of ['kit.wait', 'kit.result', 'fib.result', 'kork.wait', 'golf.wait', 'tiel.wait', 'draw.wait', 'draw.reveal', 'lobby', 'results', 'rules', 'spectate']) assert.equal(reactBarBusy(view, {}, root(false)), false, `${view}: an`);
});

test('Reaktionsbahnen: freizuhaltende Fläche (Lobby-QR-Zettel) sperrt die Bahnen darüber, nie alle', async () => {
  const { clearLanes, laneSpan } = await import('../web/tv/reactions.js');
  assert.deepEqual(clearLanes([]), [0, 1, 2, 9, 10, 11]);
  // QR-Zettel beim Ankommen (x≈72, 640 breit) und beim Auswählen (x=56, 450 breit): links keine Bahn mehr
  for (const card of [{ left: 72, right: 712 }, { left: 56, right: 506 }]) {
    const lanes = clearLanes([card]);
    assert.deepEqual(lanes, [9, 10, 11]);
    for (const l of lanes) assert.ok(laneSpan(l).left >= card.right, `Bahn ${l} frei`);
  }
  // Alles gesperrt → lieber Randbahnen als gar keine Reaktion
  assert.deepEqual(clearLanes([{ left: 0, right: 1920 }]), [0, 1, 2, 9, 10, 11]);
});
