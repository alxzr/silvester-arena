// Mitternachts-Overlay (ui-plan 6A) und „Abend fortgesetzt“ (6B): reine Darstellungsbausteine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameLines, countdownHtml, celebrateHtml, MIDNIGHT_CALM } from '../web/tv/midnight-view.js';
import { restoreInfo, restoreHtml, savedLabel } from '../web/tv/restore-note.js';

test('Namen: kurz in einer Zeile, lang ausgewogen in zwei, nie mitten im Namen', () => {
  assert.deepEqual(nameLines(['Anna', 'Ben', 'Cleo', 'Dave']), [['Anna', 'Ben', 'Cleo', 'Dave']]);
  assert.deepEqual(nameLines(['Konstantinos', 'Maximilianus', 'Bartholomäus', 'Kunigundchen']),
    [['Konstantinos', 'Maximilianus'], ['Bartholomäus', 'Kunigundchen']]);
  assert.deepEqual(nameLines(['Maximilianus']), [['Maximilianus']]);
  assert.deepEqual(nameLines([]), []);
  const three = nameLines(['Konstantinos', 'Maximilianus', 'Bartholomäus']);
  assert.equal(three.length, 2);
  assert.deepEqual(three.flat(), ['Konstantinos', 'Maximilianus', 'Bartholomäus']);
});

test('Feier: Namen escapt, je Name ein Block ohne Umbruch; Countdown „10“ und „1“ im Ring, Probe beschriftet', () => {
  const html = celebrateHtml(2027, ['<b>x', 'Ben']);
  assert.match(html, /&lt;b&gt;x/);
  assert.equal((html.match(/class="nm"/g) ?? []).length, 2);
  assert.match(countdownHtml(10, 9500, { year: 2027, rehearsal: false }), /final-count[^]*>10<\/div>[^]*bis 2027/);
  assert.match(countdownHtml(1, 500, { year: 2027, rehearsal: true }), />1<\/div>[^]*>Probe</);
  assert.match(countdownHtml(19, 18_200, { year: 2027, rehearsal: true }), /Probe-Countdown/);
  assert.ok(MIDNIGHT_CALM.x0 < 0.5 && MIDNIGHT_CALM.x1 > 0.5 && MIDNIGHT_CALM.top < 0.2);
});

test('Abend fortgesetzt: nur mit gespeicherten Plätzen; Datum, Personen, Punkte; keine Zusage für Bilder', () => {
  assert.equal(restoreInfo(null, { players: [] }), null);
  assert.equal(restoreInfo({ players: [{}] }, { players: [] }), null);
  // Plätze ohne Punkte: Hinweis trotzdem, nur ohne Punktezeile
  const bare = restoreInfo({ players: [{}], savedAt: 1 }, { players: [{ total: 0 }, { total: 0 }] });
  assert.deepEqual(bare, { savedAt: 1, people: 2, points: 0 });
  const bareHtml = restoreHtml(bare, 'Anna');
  assert.match(bareHtml, /Abend fortgesetzt/);
  assert.match(bareHtml, /2 Personen<\/p>/);
  assert.doesNotMatch(bareHtml, /Abendpunkt|Punkte und/);
  const at = new Date(2026, 11, 31, 20, 5).getTime();
  const info = restoreInfo({ players: [{}, {}], savedAt: at }, { players: [{ total: 4 }, { total: 3 }] });
  assert.deepEqual(info, { savedAt: at, people: 2, points: 7 });
  assert.equal(savedLabel(at), '31.12., 20:05 Uhr');
  const html = restoreHtml(info, 'Anna');
  assert.match(html, /31\.12\., 20:05 Uhr.*2 Personen.*7 Abendpunkte/s);
  assert.match(html, /gemalte Bilder nicht/);
  assert.match(html, /Neuer Abend.*alle Plätze frei/s);
});
