import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchGuess, normalizeAnswer, acceptedForms, tolerance, hintText, hintStage, scoreRound, placePoints } from '../web/games/emoji/logic.js';
import { PUZZLES, CATEGORIES } from '../web/games/emoji/puzzles.js';
import { levenshtein, makeRng } from '../web/shared/util.js';

const lion = { e: '🦁👑', a: 'Der König der Löwen', alt: ['The Lion King'], c: 'Film' };

test('Artikel am Anfang werden ignoriert, Umlaute egal', () => {
  assert.equal(normalizeAnswer('Der König der Löwen'), 'koenigderloewen');
  assert.equal(matchGuess(lion, 'könig der löwen'), 'right');
  assert.equal(matchGuess(lion, 'Der Koenig der Loewen'), 'right');
  assert.equal(matchGuess(lion, 'die König der Löwen'), 'right');
  assert.equal(matchGuess(lion, 'the lion king'), 'right');
  assert.equal(matchGuess(lion, 'Lion King'), 'right');
});

test('Kleine Tippfehler gehen durch, kurze Wörter müssen stimmen', () => {
  assert.equal(matchGuess(lion, 'Könik der Löwn'), 'right');
  const oben = PUZZLES.find((p) => p.a === 'Oben');
  assert.equal(matchGuess(oben, 'oben'), 'right');
  assert.equal(matchGuess(oben, 'Up'), 'right');
  assert.equal(matchGuess(oben, 'open'), 'wrong');
  assert.equal(matchGuess(oben, 'ob'), 'wrong');
  const sekt = PUZZLES.find((p) => p.a === 'Sekt');
  assert.equal(matchGuess(sekt, 'Sext'), 'wrong');
  assert.equal(tolerance(4), 0);
  assert.equal(tolerance(7), 1);
});

test('Alternative Antworten und Satzzeichen', () => {
  const kevin = PUZZLES.find((p) => p.a.startsWith('Kevin'));
  assert.equal(matchGuess(kevin, 'Kevin allein zu Haus'), 'right');
  assert.equal(matchGuess(kevin, 'Home alone'), 'right');
  const et = PUZZLES.find((p) => p.a.startsWith('E.T.'));
  assert.equal(matchGuess(et, 'ET'), 'right');
  assert.equal(matchGuess(et, 'e.t.'), 'right');
  const ende = PUZZLES.find((p) => p.a.startsWith('Ende gut'));
  assert.equal(matchGuess(ende, 'ende gut alles gut'), 'right');
});

test('Feedback: nah dran, teilweise, falsch – ohne falsche Treffer', () => {
  assert.equal(matchGuess(lion, 'König der Tiger'), 'close');
  assert.equal(matchGuess(lion, 'Löwen'), 'partial');
  assert.equal(matchGuess(lion, 'Tiger'), 'wrong');
  assert.equal(matchGuess(lion, ''), 'wrong');
  assert.equal(matchGuess(lion, 'der'), 'wrong');
  const paris = PUZZLES.find((p) => p.a === 'Paris');
  assert.notEqual(matchGuess(paris, 'Pisa'), 'right');
});

test('Keine zwei Rätsel akzeptieren dieselbe Antwort (auch nicht per Tippfehler)', () => {
  const all = PUZZLES.map((p) => ({ p, forms: acceptedForms(p) }));
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      for (const f of all[i].forms) {
        for (const g of all[j].forms) {
          const tol = Math.max(tolerance(f.length), tolerance(g.length));
          assert.ok(levenshtein(f, g) > tol, `${all[i].p.a} ≈ ${all[j].p.a} (${f} / ${g})`);
        }
      }
    }
  }
});

test('Tipps: Muster mit Anfangsbuchstaben, dann mehr', () => {
  assert.equal(hintText('Der König der Löwen', 0), '___ _____ ___ _____');
  assert.equal(hintText('Der König der Löwen', 1), 'D__ K____ d__ L____');
  assert.equal(hintText('Der König der Löwen', 2), 'D_r K_n__ d_r L_w__');
  assert.equal(hintText('Reden ist Silber, Schweigen ist Gold', 1), 'R____ i__ S_____, S________ i__ G___');
  assert.equal(hintText('99 Luftballons', 1), '9_ L__________');
  assert.equal(hintStage(0.1), 0);
  assert.equal(hintStage(0.5), 1);
  assert.equal(hintStage(0.8), 2);
});

test('Wertung: schneller = mehr Punkte, Gleichstand teilt den Platz', () => {
  const r = scoreRound({
    a: { ok: true, at: 9000, tries: 2 },
    b: { ok: true, at: 4000, tries: 1 },
    c: { ok: false, at: 3000, tries: 3 },
    d: { ok: true, at: 12000, tries: 1 },
  });
  assert.deepEqual(r.order.map((o) => o.id), ['b', 'a', 'd']);
  assert.deepEqual(r.gains, { a: 4, b: 5, c: 0, d: 3 });
  const tie = scoreRound({ a: { ok: true, at: 5000 }, b: { ok: true, at: 5000 } });
  assert.equal(tie.gains.a, 5);
  assert.equal(tie.gains.b, 5);
  assert.equal(placePoints(4), 2);
  assert.equal(placePoints(7), 2);
});

test('Rätselsammlung ist sauber', () => {
  assert.ok(PUZZLES.length >= 260, `nur ${PUZZLES.length}`);
  // Emoji-Folge ist der Schlüssel für „heute schon gespielt“ – muss eindeutig sein
  assert.equal(new Set(PUZZLES.map((p) => p.e)).size, PUZZLES.length, 'doppelte Emoji-Folge');
  const seg = new Intl.Segmenter('de', { granularity: 'grapheme' });
  for (const p of PUZZLES) {
    const n = [...seg.segment(p.e)].length;
    // TV-Bühne und 360-px-Handy: höchstens sechs Symbole, Lösung passt in eine Zeile
    assert.ok(n >= 2 && n <= 6, `${n} Symbole: ${p.e} (${p.a})`);
    assert.ok(p.a.length <= 34, `Lösung zu lang: ${p.a}`);
    assert.ok(!/\s{2}|\u00c3/.test(p.a + (p.alt ?? []).join('')), p.a);
  }
  const seen = new Set();
  for (const p of PUZZLES) {
    assert.ok(p.e && p.a && p.c, JSON.stringify(p));
    assert.ok(p.c in CATEGORIES, `Kategorie ${p.c}`);
    const key = normalizeAnswer(p.a);
    assert.ok(!seen.has(key), `doppelt: ${p.a}`);
    seen.add(key);
    assert.equal(matchGuess(p, p.a), 'right', p.a);
    for (const alt of p.alt ?? []) assert.equal(matchGuess(p, alt), 'right', alt);
    // Keine Buchstaben/Ziffern im Emoji-Text (außer Tastenkappen wie 1️⃣)
    assert.ok(!/[A-Za-zÄÖÜäöüß]/.test(p.e), `Text in Emojis: ${p.e}`);
  }
  const sil = PUZZLES.filter((p) => p.s);
  // Raclette, Fondue, Konfetti & Co. sind allgemeine Party-Rätsel (kein s) – Review D Nr. 10
  assert.ok(sil.length >= 25);
  assert.ok(sil.every((p) => p.c === 'Silvester'));
  assert.ok(PUZZLES.filter((p) => p.c === 'Silvester').every((p) => p.s));
  for (const a of ['Raclette', 'Fondue', 'Konfetti', 'Polonaise']) assert.ok(!PUZZLES.find((p) => p.a === a).s, a);
  // Weihnachten eigenes Kennzeichen, nie zugleich Silvester
  const xmas = PUZZLES.filter((p) => p.xmas);
  assert.ok(xmas.length >= 8 && xmas.every((p) => !p.s));
  for (const p of PUZZLES) assert.ok(p.xmas || !/🎄|Christmas|Weihnacht|Navidad|Jingle/.test(p.e + p.a), `Weihnachten ohne Kennzeichen: ${p.a}`);
  for (const c of ['Film', 'Song', 'Sprichwort']) assert.ok(PUZZLES.filter((p) => p.c === c).length >= 40, c);
  for (const c of Object.keys(CATEGORIES)) if (c !== 'Party') assert.ok(PUZZLES.filter((p) => p.c === c).length >= 20, c);
  // Lösungen kurz halten: höchstens 4 Wörter (führender Artikel zählt nicht) – lange Sprichwörter dauern zu lange
  const words = (s) => s.replace(/[–,.!?()]/g, ' ').trim().replace(/^(der|die|das|ein|eine|the)\s+/i, '').split(/\s+/).length;
  for (const p of PUZZLES) assert.ok(words(p.a) <= 4, `zu lang: ${p.a}`);
});

test('Nur Emojis bis Emoji 11 (Android 9 auf älteren TVs)', async () => {
  const { needsNewEmoji } = await import('../web/games/emoji/compat.js');
  assert.equal(needsNewEmoji('🧊'), true);
  assert.equal(needsNewEmoji('🧑‍🚀'), true);
  assert.equal(needsNewEmoji('👨‍🚀🦁'), false);
  for (const p of PUZZLES) assert.ok(!needsNewEmoji(p.e), `zu neues Emoji: ${p.e} (${p.a})`);
});

test('Sprichwörter: Schlüsselwörter reichen, Varianten gehen durch', () => {
  const find = (a) => PUZZLES.find((p) => p.a.startsWith(a));
  assert.equal(matchGuess(find('Nur Bahnhof'), 'ich versteh nur bahnhof'), 'right');
  assert.equal(matchGuess(find('Tomaten auf'), 'Tomaten vor den Augen'), 'right');
  assert.equal(matchGuess(find('Kalte Füße'), 'kalte Füße haben'), 'right');
  assert.equal(matchGuess(find('Eulen nach'), 'Eulen nach Athen bringen'), 'right');
  assert.notEqual(matchGuess(find('Unter einer Decke'), 'Decke'), 'right');
});

test('Auswahl: Anzahl, Themenfilter, Silvester in der Saison', async () => {
  const { pickPuzzles } = await import('../web/games/emoji/tv.js').catch(() => ({}));
  if (!pickPuzzles) return; // tv.js braucht ggf. Browser-Module
  const rng = makeRng(7);
  assert.equal(pickPuzzles(10, 'all', false, rng).length, 10);
  assert.ok(pickPuzzles(15, 'music', false, rng).every((p) => p.c === 'Song'));
  const season = pickPuzzles(10, 'all', true, rng);
  assert.ok(season.filter((p) => p.s).length >= 3);
});

test('Erwachsenen-Stoff: genug Party-, Musik- und Sprichwort-Rätsel für mehrere Abende', () => {
  const n = (c) => PUZZLES.filter((p) => p.c === c).length;
  assert.ok(n('Party') >= 25, `Party: ${n('Party')}`);
  assert.ok(n('Song') >= 60, `Song: ${n('Song')}`);
  assert.ok(n('Sprichwort') >= 50, `Sprichwort: ${n('Sprichwort')}`);
  assert.ok(n('Serie') >= 35, `Serie: ${n('Serie')}`);
});

test('Keine überflüssigen alt: jede Alternative bringt eine neue Vergleichsform', async () => {
  const { PUZZLES } = await import('../web/games/emoji/puzzles.js');
  const { acceptedForms } = await import('../web/games/emoji/logic.js');
  const extra = [];
  for (const p of PUZZLES) {
    const base = new Set(acceptedForms({ ...p, alt: [] }));
    for (const x of p.alt ?? []) if (acceptedForms({ a: x }).every((f) => base.has(f))) extra.push(`${p.a} ← ${x}`);
  }
  assert.deepEqual(extra, []);
});
