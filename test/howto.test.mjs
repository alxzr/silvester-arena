// Spielregeln gegliedert (web/games/kit/howto.js): jedes Spiel hat Ziel, So geht’s, Punkte und Sonderfälle,
// und zu zweit bzw. allein stehen nur die Varianten da, die der Code auch so wertet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES, gameById } from '../web/games/tv-registry.js';
import { SECTIONS, SOLO_RECORD, howtoOf, rulesLines, parseRules, rulesListHtml, howtoHtml, hasRules, orList } from '../web/games/kit/howto.js';
import { VOTE_POINTS, OWNER_POINTS, MATCH_POINTS } from '../web/games/blei/logic.js';
import { ORDER_BONUS, guessPoints, drawerPoints } from '../web/games/draw/logic.js';
import { BETS, FAST_BONUS } from '../web/games/fib/logic.js';
import { TARGETS, BOMB_PENALTY, PYRAMID_BONUS, DURATIONS as KORK_TIMES } from '../web/games/kork/logic.js';
import { PRECISION, scoreTimes } from '../web/games/timing/logic.js';
import { accuracyPoints, distance } from '../web/games/estimate/logic.js';
import { POINTS as SLK_POINTS, KNALL_MS } from '../web/games/slk/logic.js';
import { EXACT, NEAR } from '../web/games/confess/logic.js';
import { EXTRA_STROKES } from '../web/games/golf/logic.js';
import { placePoints } from '../web/games/emoji/logic.js';

const counts = (g) => Array.from({ length: g.maxPlayers - g.minPlayers + 1 }, (_, i) => g.minPlayers + i);
const text = (id, n) => rulesLines(howtoOf(gameById(id), n)).join('\n');
const section = (id, n, key) => howtoOf(gameById(id), n)[key].join('\n');

test('alle zwölf Spiele: Ziel in einem Satz, dann So geht’s, Punkte und Sonderfälle – für jede Spielerzahl', () => {
  assert.equal(GAMES.length, 12);
  for (const g of GAMES) {
    assert.ok(hasRules(g), `${g.id}: howto(n)`);
    for (const n of [0, ...counts(g)]) {
      const h = howtoOf(g, n);
      const at = `${g.id} zu ${n || '?'}`;
      assert.ok(h.goal.length >= 15, `${at}: Ziel`);
      assert.ok(!/[.!?]\s+\S/.test(h.goal), `${at}: Ziel ist ein Satz („${h.goal}“)`);
      assert.match(h.goal, /[.!?]$/, `${at}: Ziel endet mit Satzzeichen`);
      for (const key of ['play', 'points', 'special']) {
        assert.ok(h[key].length >= 1, `${at}: Abschnitt ${key}`);
        for (const t of h[key]) assert.ok(t.trim().length > 5 && !/undefined|NaN|null|false/.test(t), `${at}: ${key} „${t}“`);
      }
      // Netzform: jede Zeile trägt ihren Abschnitt, Reihenfolge Ziel → So geht’s → Punkte → Sonderfälle
      const lines = rulesLines(h);
      assert.match(lines[0], /^Ziel: /);
      const order = lines.map((l) => SECTIONS.findIndex((s) => l.startsWith(`${s.label}: `)));
      assert.ok(order.every((x) => x >= 0), `${at}: Präfix`);
      assert.deepEqual(order, [...order].sort((a, b) => a - b), `${at}: Reihenfolge`);
      assert.deepEqual(parseRules(lines), h, `${at}: Hin- und Rückweg`);
    }
  }
});

test('Ton: per du, kein Gendern', () => {
  for (const g of GAMES) for (const n of counts(g)) {
    const t = text(g.id, n);
    assert.ok(!/\*innen|:innen|_innen|Innen\b|\bSie\b|\bIhnen\b/.test(t), `${g.id} zu ${n}: ${t}`);
  }
});

test('allein: Solo-Rekord und keine Boni, die erst ab zwei gelten', () => {
  for (const g of GAMES) {
    for (const n of counts(g)) assert.equal(text(g.id, n).includes(SOLO_RECORD), n === 1, `${g.id} zu ${n}: Solo-Rekord`);
  }
  assert.ok(!section('fib', 1, 'points').includes('Tempo-Bonus'));
  assert.ok(!section('estimate', 1, 'points').includes('2 extra'));
  assert.ok(!section('timing', 1, 'points').includes('+1'));
  assert.equal(section('emoji', 1, 'points'), `Richtig gelöst: ${placePoints(1)} Punkte.`);
  assert.match(section('golf', 1, 'special'), /Nach 60 Sekunden/);
  assert.ok(!text('golf', 1).includes('reihum'));
  assert.match(section('tiel', 1, 'special'), /zwei Computer-Sittiche/);
});

test('zu zweit: nur die Varianten, die zu zweit gewertet werden', () => {
  // Bleigießen: „Welche ist echt?“ statt Stimmen sammeln, kein Volltreffer
  const blei2 = text('blei', 2);
  assert.match(blei2, /Welche ist echt\?/);
  assert.match(blei2, /fürs Orakel hält/);
  assert.match(blei2, /Nicht abgestimmt zählt wie reingefallen/);
  assert.ok(blei2.includes(`${VOTE_POINTS}, als Besitzer der Figur ${OWNER_POINTS}`));
  assert.ok(!blei2.includes(`+${MATCH_POINTS}`), 'kein Volltreffer zu zweit');
  const blei3 = text('blei', 3);
  assert.ok(blei3.includes(`+${MATCH_POINTS}`));
  assert.ok(!/Nicht abgestimmt/.test(blei3), 'ab drei kein Duo-Ballast');
  // Malen & Raten: Bonus und Maler-Faktor hängen an der Zahl der Ratenden – zu zweit rät nur einer (kein
  // Reihenfolge-Bonus, Maler ×3), sonst nennt der Text die Fälle mit zwei bzw. einem Ratenden
  assert.ok(!section('draw', 2, 'points').includes('erster Treffer'));
  assert.match(section('draw', 2, 'points'), /dreifach: 75 \+ bis zu 225/);
  assert.ok(section('draw', 3, 'points').includes(`erster Treffer +${ORDER_BONUS[0]}, zweiter +${ORDER_BONUS[1]}`));
  // Stadt, Land, Knall: ein „gilt nicht“ je Runde nur zu zweit
  assert.match(section('slk', 2, 'special'), /Zu zweit hat jeder pro Runde nur ein „gilt nicht“/);
  assert.ok(!text('slk', 3).includes('Zu zweit'));
  // Nachzügler-Bremse greift erst ab drei (Hand aufs Herz erst zu viert)
  assert.ok(!text('estimate', 2).includes('höchstens 20 Sekunden'));
  assert.ok(text('estimate', 3).includes('höchstens 20 Sekunden'));
  assert.ok(!text('confess', 3).includes('Zu viert'));
  assert.match(section('confess', 4, 'special'), /Zu viert: Fehlt nur noch eine Antwort/);
  // Boni ab zwei
  assert.ok(section('fib', 2, 'points').includes(`+${FAST_BONUS} Tempo-Bonus`));
  assert.match(section('estimate', 2, 'points'), /2 extra/);
  assert.match(section('timing', 2, 'points'), /\+1/);
  assert.match(section('golf', 2, 'special'), /Nach 40 Sekunden/);
  assert.match(text('golf', 2), /reihum/);
  assert.match(section('golf', 2, 'special'), /stoßen sich weg/);
  assert.ok(!text('golf', 1).includes('stoßen sich weg'));
  assert.match(section('tiel', 2, 'special'), /ein Computer-Sittich/);
  assert.match(howtoOf(gameById('draw'), 2).goal, /dein Gegenüber/);
});

test('Malen & Raten: Bonus und Faktoren je Zahl der Ratenden stimmen mit der Wertung', () => {
  const fmt = (x) => String(x).replace('.', ',');
  // Raten ohne Restzeit, leichtes Wort: 50 + Bonus; mit dem Bonus nur ab zwei Ratenden
  assert.equal(guessPoints(0, 0, 1, 1), 50);
  assert.equal(guessPoints(0, 0, 1, 2), 50 + ORDER_BONUS[0]);
  assert.equal(guessPoints(0, 1, 1, 2), 50 + ORDER_BONUS[1]);
  assert.match(section('draw', 3, 'points'), /wenn mindestens zwei mitraten/);
  // Maler: 25 + bis zu 75, mal 3 / Ratende
  const weight = (raters) => drawerPoints(1, 1, raters) / 100;
  assert.equal(drawerPoints(0, 1, 3), 25);
  const general = section('draw', 4, 'points');
  assert.ok(general.includes('25 + bis zu 75'));
  assert.ok(general.includes(`Raten nur zwei mit: ×${fmt(weight(2))}`));
  assert.equal(weight(1), 3);
  assert.ok(general.includes('rät nur einer: dreifach'));
  assert.equal(section('draw', 3, 'points'), general, 'zu dritt und zu viert derselbe Text – es zählt, wer miträt');
  assert.match(section('draw', 2, 'points'), new RegExp(`dreifach: ${drawerPoints(0, 1, 1)} \\+ bis zu ${drawerPoints(1, 1, 1) - drawerPoints(0, 1, 1)}`));
  // Runden auf 5
  assert.equal(guessPoints(0.33, 1, 2, 3) % 5, 0);
  for (const n of [2, 3, 4]) assert.match(section('draw', n, 'points'), /auf 5 Punkte gerundet/);
});

test('Regeltexte decken Randfälle der Wertung ab', () => {
  // Korkenknall: Kleeblatt verdoppelt nur die Grundpunkte der Ziele
  assert.match(section('kork', 3, 'points'), /doppelte Punkte für jedes Ziel \(Kombo und Pyramide zählen einfach\)/);
  // Schätzeisen: außerhalb aller Toleranzen 0; „am nächsten“ meist nach Verhältnis
  assert.equal(accuracyPoints({ a: 100 }, 1000), 0);
  assert.match(section('estimate', 3, 'points'), /Zu weit daneben: 0/);
  assert.equal(distance({ a: 100 }, 50), distance({ a: 100 }, 200));
  assert.match(section('estimate', 3, 'points'), /Ist 100 richtig, liegen 50 und 200 gleich weit daneben/);
  assert.ok(!text('estimate', 1).includes('Verhältnis'), 'allein kein Nächster-Bonus');
  // Zeitgefühl: +1 nur mit mindestens zwei gültigen Zeiten
  assert.equal(scoreTimes(10, { a: 10 }).order[0].best, false);
  assert.equal(scoreTimes(10, { a: 10, b: Number.NaN }).order[0].best, false);
  assert.match(section('timing', 3, 'points'), /mindestens zwei eine Zeit gestoppt/);
  // Stadt, Land, Knall: Lacher freiwillig
  assert.match(section('slk', 3, 'points'), /kannst du .*Lacher/);
  // Emoji-Orakel: gekürzt wird nur, wenn mehr als ~21 s übrig sind
  assert.match(section('emoji', 3, 'special'), /höchstens noch rund 20 Sekunden/);
});

test('Zahlen in den Regeln stammen aus der Wertung', () => {
  assert.ok(section('fib', 3, 'points').includes(`richtig +${BETS.sure.right}, falsch −${-BETS.sure.wrong}`));
  assert.ok(section('kork', 3, 'points').includes(`Glücksschwein ${TARGETS.pig.points}`));
  assert.ok(section('kork', 3, 'points').includes(`+${PYRAMID_BONUS}`));
  assert.ok(section('kork', 3, 'special').includes(`bis zu ${BOMB_PENALTY} Punkte`));
  assert.ok(text('kork', 3).includes(`${orList(KORK_TIMES)} Sekunden`));
  for (const [max, pts] of PRECISION) assert.ok(section('timing', 3, 'points').includes(`${String(max).replace('.', ',')}\u00a0s`) && section('timing', 3, 'points').includes(String(pts)));
  assert.ok(section('slk', 3, 'points').includes(`einzigartig: ${SLK_POINTS.unique}, doppelt: ${SLK_POINTS.double}`));
  assert.ok(section('slk', 3, 'points').includes(`gültig: ${SLK_POINTS.solo}`));
  assert.ok(text('slk', 3).includes(`${KNALL_MS / 1000} Sekunden`));
  assert.ok(section('confess', 3, 'points').includes(`${EXACT} Punkte, um eins daneben: ${NEAR}`));
  assert.ok(section('golf', 3, 'special').includes(`Par + ${EXTRA_STROKES}`));
  const est = gameById('estimate').options.find((o) => o.key === 'time').choices.map((c) => c.value);
  assert.ok(text('estimate', 3).includes(`${est.join(' oder ')} Sekunden`));
  assert.ok(text('emoji', 3).includes(`${placePoints(1)} Punkte für den Ersten, dann ${placePoints(2)}, ${placePoints(3)} und ${placePoints(4)}`));
});

test('Handy: Textliste wird zu Abschnitten; alte Form bleibt nummerierte Liste', () => {
  const html = rulesListHtml(rulesLines(howtoOf(gameById('estimate'), 2)));
  assert.match(html, /class="howto"/);
  assert.match(html, /howto-goal/);
  for (const s of ['So geht’s', 'Punkte', 'Sonderfälle']) assert.ok(html.includes(`<span>${s}</span>`), s);
  assert.equal(rulesListHtml(['Stoppen']), '<ol><li>Stoppen</li></ol>');
  assert.equal(parseRules(['Ziel: x', 'irgendwas']), null);
  assert.match(rulesListHtml(['<b>']), /&lt;b&gt;/, 'escapt');
  assert.match(howtoHtml({ goal: 'a<', play: ['b&'], points: [], special: [] }), /a&lt;.*b&amp;/s);
});

test('TV: lange Regeln bekommen die enge Fassung', () => {
  const h = howtoOf(gameById('slk'), 3);
  assert.match(howtoHtml(h, { denseAt: 10 }), /class="howto dense"/);
  assert.match(howtoHtml(h), /class="howto"/);
  assert.match(howtoHtml(h, { delay: { start: 0.3, step: 0.45 } }), /animation-delay:0\.30s.*animation-delay:0\.75s/s);
});
