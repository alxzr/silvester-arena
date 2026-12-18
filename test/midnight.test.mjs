import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newYearTarget, phaseAt, formatLeft, FINAL_MS, CELEBRATE_MS, clockCorrection, isSilvesterSeason } from '../web/tv/midnight.js';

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
});

test('Uhrabgleich: nur bei mind. zwei übereinstimmenden Handys und > 2 s Abweichung', () => {
  assert.equal(clockCorrection([]), 0);
  assert.equal(clockCorrection([45_000]), 0, 'ein einzelnes Handy reicht nicht');
  assert.equal(clockCorrection([45_000, 44_000]), 44_500);
  assert.equal(clockCorrection([500, -300, 800]), 0, 'TV geht genau genug');
  assert.equal(clockCorrection([45_000, 44_500, -3_600_000]), 44_500, 'Ausreißer stört nicht');
  assert.equal(clockCorrection([45_000, -3_600_000]), 0, 'keine Einigkeit');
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
