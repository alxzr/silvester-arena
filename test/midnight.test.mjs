import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newYearTarget, phaseAt, formatLeft, addOffsetSample, deviceOffset, FINAL_MS, CELEBRATE_MS, clockCorrection, isSilvesterSeason, setSeasonMode, MidnightClock, REHEARSAL } from '../web/tv/midnight.js';

const at = (y, m, d, h = 0, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s).getTime();

test('Ziel ist der nächste Jahreswechsel', () => {
  assert.equal(newYearTarget(at(2026, 12, 31, 22)), at(2027, 1, 1));
  assert.equal(newYearTarget(at(2026, 12, 18, 15)), at(2027, 1, 1));
});

test('Kurz nach Mitternacht bleibt das gerade erreichte Jahr das Ziel (Feier)', () => {
  assert.equal(newYearTarget(at(2027, 1, 1, 0, 0, 30)), at(2027, 1, 1));
  assert.equal(newYearTarget(at(2027, 1, 1, 0, 5)), at(2028, 1, 1));
});

test('Phasen: normal → final (letzte Minute) → celebrate → normal', () => {
  const t = at(2027, 1, 1);
  assert.equal(phaseAt(t - FINAL_MS - 1, t), 'normal');
  assert.equal(phaseAt(t - FINAL_MS, t), 'final');
  assert.equal(phaseAt(t - 1, t), 'final');
  assert.equal(phaseAt(t, t), 'celebrate');
  assert.equal(phaseAt(t + CELEBRATE_MS - 1, t), 'celebrate');
  assert.equal(phaseAt(t + CELEBRATE_MS, t), 'normal');
});

test('Restzeit-Format', () => {
  assert.equal(formatLeft(65_000), '1:05');
  assert.equal(formatLeft(3_725_000), '1:02:05');
  assert.equal(formatLeft(3 * 86400_000), '3 Tage');
  assert.equal(formatLeft(30 * 3600_000), '1 Tag', 'am 30. Dezember');
  assert.equal(formatLeft(48 * 3600_000), '2 Tage');
});

test('Uhrabgleich: nur bei mind. zwei übereinstimmenden Handys und > 2 s Abweichung', () => {
  assert.equal(clockCorrection([]), 0);
  assert.equal(clockCorrection([45_000]), 0, 'ein einzelnes Handy reicht nicht');
  assert.equal(clockCorrection([45_000, 44_000]), 44_500);
  assert.equal(clockCorrection([500, -300, 800]), 0, 'TV geht genau genug');
  assert.equal(clockCorrection([45_000, 44_500, -3_600_000]), 44_500, 'Ausreißer stört nicht');
  assert.equal(clockCorrection([45_000, -3_600_000]), 0, 'keine Einigkeit');
});

test('Uhrkorrektur: uneinige oder fehlende Handys behalten die bisherige Korrektur, Hysterese gegen Flattern', () => {
  // TV geht 40 s nach; ein Herzschlag kommt 5 s verspätet → keine Einigkeit, aber kein Sprung auf 0
  assert.equal(clockCorrection([40_000, 35_000], 40_000), 40_000, 'uneinig → bleibt');
  assert.equal(clockCorrection([40_000], 40_000), 40_000, 'nur ein Handy → bleibt');
  assert.equal(clockCorrection([400], 40_000), 0, 'ein Handy mit genauer Uhr hebt eine alte Korrektur auf');
  assert.equal(clockCorrection([1500], 40_000), 40_000, 'aber nur bei weniger als 1 s Abweichung');
  assert.equal(clockCorrection([], 40_000), 40_000);
  assert.equal(clockCorrection([40_300, 39_900], 40_000), 40_000, 'kleine Schwankung ändert nichts');
  assert.equal(clockCorrection([41_000, 41_200], 40_000), 41_100, 'echte Änderung wird übernommen');
  // TV geht knapp 2 s falsch: Werte um die Schwelle lassen die Korrektur nicht hin- und herspringen
  let c = 0;
  const seen = [];
  for (const o of [2100, 1900, 2050, 1950, 2100, 1800]) seen.push((c = clockCorrection([o, o + 50], c)));
  assert.deepEqual(new Set(seen.slice(1)).size, 1, `kein Flattern (${seen})`);
  assert.equal(clockCorrection([300, -200], 2100), 0, 'TV wieder genau → zurück auf 0');
});

test('Silvester-Modus vom 26.12. bis 1.1., per URL übersteuerbar', () => {
  assert.equal(isSilvesterSeason(at(2026, 12, 18), ''), false);
  assert.equal(isSilvesterSeason(at(2026, 12, 26), ''), true);
  assert.equal(isSilvesterSeason(at(2026, 12, 31, 23), ''), true);
  assert.equal(isSilvesterSeason(at(2027, 1, 1, 18), ''), true);
  assert.equal(isSilvesterSeason(at(2027, 1, 2), ''), false);
  assert.equal(isSilvesterSeason(at(2026, 7, 1), '?season=on'), true);
  assert.equal(isSilvesterSeason(at(2026, 12, 31), '?season=off'), false);
  assert.equal(isSilvesterSeason(at(2026, 7, 1), '?silvester=60'), true);
});

test('Silvester-Modus lässt sich fest ein- und ausschalten', () => {
  const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
  assert.equal(isSilvesterSeason(at(2026, 7, 4), '', 'on'), true);
  assert.equal(isSilvesterSeason(at(2026, 12, 31, 23), '', 'off'), false);
  assert.equal(isSilvesterSeason(at(2026, 12, 31, 23), '', 'auto'), true);
  assert.equal(isSilvesterSeason(at(2026, 7, 4), '', 'auto'), false);
  // URL-Parameter (Testmodus) gewinnen gegen die Einstellung
  assert.equal(isSilvesterSeason(at(2026, 7, 4), '?season=on', 'off'), true);
});

test('Einstellung der Spielleitung gilt auch für Spiele, die nur isSilvesterSeason(now) fragen', () => {
  const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
  try {
    setSeasonMode('off');
    assert.equal(isSilvesterSeason(at(2026, 12, 28), ''), false, 'Aus: keine Silvester-Inhalte im Dezember');
    setSeasonMode('on');
    assert.equal(isSilvesterSeason(at(2026, 7, 4), ''), true, 'An: Silvester-Inhalte im Juli');
    setSeasonMode('quatsch');
    assert.equal(isSilvesterSeason(at(2026, 7, 4), ''), false, 'Unsinn → Automatisch');
  } finally {
    setSeasonMode('auto');
  }
});

test('Uhr mit Silvester-Modus aus meldet schon beim ersten Takt keinen Countdown', () => {
  globalThis.location ??= { search: '' };
  const realNow = Date.now;
  const phases = [];
  // eine Sekunde vor 23:59:30 → mitten im Countdown-Fenster
  Date.now = () => new Date(new Date(realNow()).getFullYear() + 1, 0, 1).getTime() - 30_000;
  try {
    const off = new MidnightClock({ enabled: false, onPhase: (p) => phases.push(`aus:${p}`), onTick() {} });
    clearInterval(off.timer);
    const on = new MidnightClock({ onPhase: (p) => phases.push(`an:${p}`), onTick() {} });
    clearInterval(on.timer);
  } finally {
    Date.now = realNow;
  }
  assert.deepEqual(phases, ['aus:normal', 'an:final']);
});

test('Uhrabgleich je Handy: Maximum der letzten Herzschläge – ein verspäteter Herzschlag wackelt nicht', () => {
  let a;
  for (const o of [3000, 3000, 0, 3000, 3000]) a = addOffsetSample(a, o); // ein Herzschlag 3 s verspätet
  assert.equal(a.length, 4);
  assert.equal(deviceOffset(a), 3000);
  let c = 3000;
  let b = [3000];
  b = addOffsetSample(b, 0);
  c = clockCorrection([deviceOffset(a), deviceOffset(b)], c);
  assert.equal(c, 3000, 'kein Sprung auf 1500');
  assert.equal(deviceOffset([]), undefined);
});

test('Mitternacht proben: Countdown, Feuerwerk, dann zurück – echte Uhr und Korrektur bleiben unberührt', () => {
  globalThis.location ??= { search: '' };
  const realNow = Date.now;
  let t = new Date(2026, 6, 14, 21, 14).getTime(); // mitten im Jahr, Silvester-Modus aus
  Date.now = () => t;
  const phases = [];
  const ticks = [];
  try {
    const clock = new MidnightClock({ enabled: false, onPhase: (p, i) => phases.push(`${i.rehearsal ? 'probe' : 'echt'}:${p}`), onTick: (i) => ticks.push(i) });
    clearInterval(clock.timer);
    clock.setCorrection(4000);
    const before = clock.now();
    assert.equal(clock.rehearse(), true, 'auch mit Silvester-Modus aus');
    assert.equal(clock.rehearse(), false, 'nicht doppelt');
    let last = ticks.at(-1);
    assert.equal(last.show.phase, 'final');
    assert.equal(last.show.left, REHEARSAL.countdown);
    assert.equal(last.phase, 'normal', 'echte Phase bleibt');
    assert.equal(clock.now(), before, 'Uhrzeit unverändert');
    t += REHEARSAL.countdown;
    clock.tick();
    assert.equal(ticks.at(-1).show.phase, 'celebrate');
    t += REHEARSAL.celebrate;
    clock.tick();
    last = ticks.at(-1);
    assert.equal(last.show.rehearsal, false);
    assert.equal(clock.rehearsal, null);
    assert.equal(clock.correction, 4000, 'Uhrkorrektur unverändert');
    assert.deepEqual(phases, ['echt:normal', 'probe:final', 'probe:celebrate', 'echt:normal']);
    // Abbrechen
    clock.rehearse();
    clock.stopRehearsal();
    assert.deepEqual(phases.slice(-2), ['probe:final', 'echt:normal']);
  } finally {
    Date.now = realNow;
  }
});

test('Mitternacht proben: nicht während der echten Mitternacht, und die echte löst eine laufende Probe ab', () => {
  globalThis.location ??= { search: '' };
  const realNow = Date.now;
  const midnight = new Date(new Date(realNow()).getFullYear() + 1, 0, 1).getTime();
  let t = midnight - 70_000; // 23:58:50
  Date.now = () => t;
  const phases = [];
  try {
    const clock = new MidnightClock({ onPhase: (p, i) => phases.push(`${i.rehearsal ? 'probe' : 'echt'}:${p}`), onTick() {} });
    clearInterval(clock.timer);
    assert.equal(clock.rehearse(), true);
    t += 15_000; // 23:59:05 → echter Countdown
    clock.tick();
    assert.equal(clock.rehearsal, null);
    assert.equal(clock.rehearse(), false, 'während des echten Countdowns keine Probe');
    assert.deepEqual(phases, ['echt:normal', 'probe:final', 'echt:final']);
  } finally {
    Date.now = realNow;
  }
});
