import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreRound, validTip, pickFacts, breakStreaks, chooseFacts } from '../web/games/fib/logic.js';
import { markUsed, resetUsed } from '../web/core/used-store.js';
import { FACTS, CATEGORIES } from '../web/games/fib/facts.js';
import { MIX_OPTIONS } from '../web/core/mix.js';

const tip = (pick, bet, at) => ({ value: { pick, bet }, at });
const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

test('Einsatz: sicher +3/−1, vorsichtig +1/0, Schnellster richtig +1', () => {
  const lie = { t: false };
  const { gains, order } = scoreRound(lie, {
    a: tip(false, 'sure', 4000),
    b: tip(false, 'safe', 2500), // schnellster Richtiger
    c: tip(true, 'sure', 1000), // schnell, aber falsch → kein Bonus
    d: tip(true, 'safe', 3000),
  }, 4);
  assert.deepEqual(gains, { a: 3, b: 2, c: -1, d: 0 });
  assert.deepEqual(order.map((o) => o.id), ['b', 'a', 'c', 'd'], 'richtige zuerst, nach Tempo');
  assert.equal(order.find((o) => o.id === 'b').fast, true);
  assert.equal(order.find((o) => o.id === 'c').fast, false);
});

test('Tempo-Bonus: Gleichstand → beide, allein im Spiel → keiner', () => {
  const truth = { t: true };
  const tie = scoreRound(truth, { a: tip(true, 'sure', 1200), b: tip(true, 'safe', 1200), c: tip(true, 'safe', 1800) }, 3);
  assert.deepEqual(tie.gains, { a: 4, b: 2, c: 1 });
  assert.deepEqual(scoreRound(truth, { a: tip(true, 'sure', 500) }, 1).gains, { a: 3 });
  // Zwei Mitspielende, aber nur einer tippt → Bonus trotzdem (er war der Schnellste)
  assert.deepEqual(scoreRound(truth, { a: tip(true, 'safe', 500) }, 2).gains, { a: 2 });
  // Niemand richtig → niemand bekommt einen Bonus
  assert.deepEqual(scoreRound(truth, { a: tip(false, 'safe', 500), b: tip(false, 'sure', 600) }, 2).gains, { a: 0, b: -1 });
});

test('ungültige Tipps zählen nicht, fehlender Einsatz = vorsichtig', () => {
  assert.equal(validTip(null), null);
  assert.equal(validTip({ pick: 'ja' }), null);
  assert.equal(validTip('wahr'), null);
  assert.deepEqual(validTip({ pick: true }), { pick: true, bet: 'safe' });
  assert.deepEqual(validTip({ pick: false, bet: 'all-in' }), { pick: false, bet: 'safe' });
  const { gains } = scoreRound({ t: true }, { a: { value: 'quatsch', at: 1 }, b: tip(true, 'sure', 9) }, 2);
  assert.deepEqual(gains, { b: 4 });
});

test('Aussagen: Struktur, Längen, Eindeutigkeit, Verhältnis wahr/gelogen', () => {
  assert.ok(FACTS.length >= 160, `nur ${FACTS.length} Aussagen`);
  const seen = new Set();
  for (const f of FACTS) {
    assert.equal(typeof f.s, 'string');
    assert.equal(typeof f.x, 'string');
    assert.equal(typeof f.t, 'boolean', f.s);
    assert.ok(f.c in CATEGORIES, `Kategorie ${f.c}`);
    assert.ok(f.s.length >= 15 && f.s.length <= 110, `Aussage zu lang/kurz: ${f.s}`);
    assert.ok(f.x.length >= 15 && f.x.length <= 140, `Erklärung zu lang/kurz: ${f.x}`);
    assert.equal(f.s, f.s.trim());
    assert.ok(/[.!“]$/.test(f.s), `Aussage endet nicht mit Satzzeichen: ${f.s}`);
    const key = f.s.toLowerCase();
    assert.ok(!seen.has(key), `doppelt: ${f.s}`);
    seen.add(key);
  }
  const share = FACTS.filter((f) => f.t).length / FACTS.length;
  assert.ok(share >= 0.4 && share <= 0.6, `Anteil wahr: ${share}`);
  // Jede Kategorie hat beides
  for (const c of Object.keys(CATEGORIES)) {
    const inCat = FACTS.filter((f) => f.c === c);
    assert.ok(inCat.some((f) => f.t) && inCat.some((f) => !f.t), c);
  }
});

test('Auswahl: richtige Anzahl, keine Doppelten, ausgewogen, keine langen Serien', () => {
  for (let seed = 1; seed < 40; seed++) {
    for (const n of [8, 12, 16]) {
      const list = pickFacts(FACTS, n, { season: seed % 2 === 0, rng: seeded(seed) });
      assert.equal(list.length, n);
      assert.equal(new Set(list).size, n);
      const t = list.filter((f) => f.t).length;
      assert.ok(t <= Math.ceil(n * 0.6) && n - t <= Math.ceil(n * 0.6), `unausgewogen: ${t}/${n}`);
      for (let i = 3; i < list.length; i++) assert.ok(!list.slice(i - 3, i + 1).every((f) => f.t === list[i].t), 'vier gleiche hintereinander');
    }
  }
  const season = pickFacts(FACTS, 12, { season: true, rng: seeded(7) });
  assert.ok(season.filter((f) => f.c === 'silvester').length >= 3);
  // Kleiner Pool (Wiederholungsschutz) → nimmt, was da ist
  assert.equal(pickFacts(FACTS.slice(0, 5), 8).length, 5);
  assert.deepEqual(breakStreaks([]), []);
});

test('Party-Mix kennt Flunkerfakten', () => {
  assert.deepEqual(MIX_OPTIONS.fib, { rounds: 8, time: 15 });
});

test('Auch nachdem alle Fakten einmal dran waren: ausgewogen (höchstens einer über ~60 %), höchstens 3 in Folge', () => {
  // Nach dem ersten Durchlauf ist der frische Pool manchmal einseitig; pickFacts gleicht dann nur so weit aus,
  // wie es geht (nachgerechnet mit 40 Startwerten: 5 von 72.000 Partien mit 6 zu 2 statt 5 zu 3, nie mehr).
  // Darum hier mehrere Startwerte, eine Toleranz von einem Fakt und eine Obergrenze für solche Ausreißer –
  // so hängt der Test weder am Startwert noch an der nächsten Inhaltsänderung.
  let over = 0;
  let games = 0;
  for (const start of [7, 1234, 99991]) {
    let seed = start;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const season of [false, true]) for (const count of [8, 12, 16]) {
      resetUsed();
      for (let g = 0; g < 120; g++) {
        const picked = chooseFacts(FACTS, count, { season, rng });
        assert.equal(new Set(picked).size, count);
        const t = picked.filter((f) => f.t).length;
        const limit = Math.ceil(count * 0.6);
        assert.ok(Math.max(t, count - t) <= limit + 1, `Start ${start}, Partie ${g} (${count}, Saison ${season}): ${t} wahr`);
        if (Math.max(t, count - t) > limit) over++;
        games++;
        let run = 1;
        for (let i = 1; i < picked.length; i++) {
          run = picked[i].t === picked[i - 1].t ? run + 1 : 1;
          assert.ok(run <= 3, `Start ${start}, Partie ${g}: ${run} gleiche in Folge`);
        }
        markUsed('fib', picked.map((f) => f.s)); // wie im Spiel
      }
    }
  }
  assert.ok(over <= games * 0.01, `${over} von ${games} Partien über ~60 %`);
  resetUsed();
});

test('Keine doppelte Verneinung: höchstens ein Verneinungswort je Aussage', () => {
  const NEG = /\b(nicht|kein\w*|nie|niemals|weder)\b/gi;
  const bad = FACTS.filter((f) => (f.s.match(NEG) || []).length > 1).map((f) => f.s);
  assert.deepEqual(bad, []);
  // sinngleiche Dubletten: gleicher Satz bis auf Satzzeichen
  const norm = (s) => s.toLowerCase().replace(/[^a-zäöüß0-9]/g, '');
  assert.equal(new Set(FACTS.map((f) => norm(f.s))).size, FACTS.length);
  assert.ok(FACTS.filter((f) => f.c === 'silvester').length >= 30);
});

test('Formulierung verrät nichts: Verneinungen und Absolutwörter sind mal wahr, mal gelogen', () => {
  // Wortgrenzen mit u-Flag und Buchstaben-Klassen: \b kennt ohne u keine Umlaute („überall“ fiele sonst raus)
  const word = (list) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`, 'iu');
  const groups = {
    Verneinung: word('nicht|kein|keine|keinen|keinem|keiner|nie|niemals|ohne|weder'),
    Absolutwort: word('genau|immer|nur|ausnahmslos|höchstens|vollständig|völlige?|nachweislich|überall|mühelos'),
  };
  assert.ok(groups.Absolutwort.test('Das gibt es überall.') && !groups.Absolutwort.test('Die Nurflügler'), 'Wortgrenzen mit Umlauten');
  for (const [name, re] of Object.entries(groups)) {
    const hit = FACTS.filter((f) => re.test(f.s));
    const share = hit.filter((f) => f.t).length / hit.length;
    assert.ok(hit.length >= 20, `${name}: nur ${hit.length} Aussagen – Messung zu dünn`);
    assert.ok(share >= 0.35 && share <= 0.65, `${name}: ${Math.round(share * 100)} % wahr (${hit.length} Aussagen)`);
  }
});
