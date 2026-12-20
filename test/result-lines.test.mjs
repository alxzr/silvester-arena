// Rundenergebnis am Handy: Freitext der Spieler wird nicht mehr an „:“ oder „·“ zerlegt,
// gefärbt werden nur Namen, die der TV ausdrücklich als Namen schickt (web/games/kit/result-lines.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resultCard, resultParts } from '../web/phone/kit.js';
import { rememberPeople } from '../web/phone/ui.js';
import { resultLines, nameOf, namesOf } from '../web/games/kit/result-lines.js';

const text = (html) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

test('Antwort mit Doppelpunkt bleibt eine Antwort (SLK „Köln: Dom“)', () => {
  const html = resultCard(resultLines([['Deine Antwort', 'Köln: Dom']], 'Gilt – einzigartig!'));
  assert.match(html, /<dt>Deine Antwort<\/dt><dd>Köln: Dom<\/dd>/);
  assert.equal((html.match(/<dt>/g) ?? []).length, 1);
});

test('Antwort mit „·“ wird nicht in Absätze gerissen („Rom · Paris“)', () => {
  const html = resultCard(resultLines([['Deine Antwort', 'Rom · Paris']]));
  assert.match(html, /<dd>Rom · Paris<\/dd>/);
  assert.doesNotMatch(html, /kr-text|kr-note/);
  // auch ein schlichter Text (älteres Spiel) bleibt ganz
  const plain = resultParts('„Rom · Paris“ gilt – aber doppelt.');
  assert.deepEqual(plain, { rows: [], notes: ['„Rom · Paris“ gilt – aber doppelt.'] });
});

test('Spielername mit Doppelpunkt („A: B“) bleibt ein Name im Satz', () => {
  const html = resultCard(resultLines([], ['Du hast auf ', nameOf({ name: 'A: B', color: '#2ED3E6' }), ' getippt – wie die Mehrheit!']));
  assert.doesNotMatch(html, /<dt>/);
  assert.match(html, /<b class="kr-name" style="--pc:#2ED3E6">A: B<\/b>/);
  assert.equal(text(html), 'Du hast auf A: B getippt – wie die Mehrheit!');
});

test('Heißt jemand „Du“ oder „Alle“, werden diese Wörter im Text nicht gefärbt', () => {
  rememberPeople([{ id: 'p1', name: 'Du', color: '#FF7A3D' }, { id: 'p2', name: 'Alle', color: '#FF5FA2' }]);
  const html = resultCard(resultLines([], 'Du hast nicht abgestimmt.', 'Alle haben abgegeben.'));
  assert.doesNotMatch(html, /kr-name/);
  // nur der ausdrücklich markierte Name ist farbig
  const voted = resultCard(resultLines([], ['Du hast für die Deutung von ', ...namesOf([{ name: 'Du', color: '#FF7A3D' }, { name: 'Ben', color: '#2ED3E6' }]), ' gestimmt.']));
  assert.equal((voted.match(/kr-name/g) ?? []).length, 2);
  assert.equal(text(voted), 'Du hast für die Deutung von Du & Ben gestimmt.');
});

test('Alles bleibt escaped; leere Zeilen und Notizen fallen weg', () => {
  const html = resultCard(resultLines([['Deine Antwort', '<img src=x onerror=alert(1)>'], null, ['Lacher', '']], '', ['<b>', nameOf({ name: '<i>', color: '"><x' })]));
  assert.doesNotMatch(html, /<img|<i>|"><x/);
  assert.equal((html.match(/<dt>/g) ?? []).length, 1);
  assert.equal(resultCard(resultLines([], '')), '');
});

test('Spiele schicken das Ergebnis strukturiert (Schätzeisen, Wer von uns)', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const estimate = (await import('../web/games/estimate/tv.js')).default;
  const g = run(estimate, players(2));
  g.advance(3000);
  g.msg('p1', { action: 'answer', round: 0, value: 1 });
  g.msg('p2', { action: 'answer', round: 0, value: 2 });
  g.advance(12000);
  const res = g.sent.filter(([, d]) => d.view === 'kit.result').map(([, d]) => d.text);
  assert.ok(res.length, 'kein kit.result');
  for (const t of res) assert.deepEqual(t.rows.map(([k]) => k), ['Du', 'Richtig', 'Abstand']);

  const whowould = (await import('../web/games/whowould/tv.js')).default;
  const w = run(whowould, players(3));
  w.advance(3000);
  w.msg('p1', { action: 'answer', round: 0, value: 'p2' });
  w.msg('p2', { action: 'answer', round: 0, value: 'p2' });
  w.msg('p3', { action: 'answer', round: 0, value: 'p1' });
  w.advance(12000);
  const mine = w.sent.find(([id, d]) => id === 'p1' && d.view === 'kit.result')?.[1].text;
  assert.deepEqual(mine.notes[0][1], { name: 'Ben', color: '#f00' });
});
