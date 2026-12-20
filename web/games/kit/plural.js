// Ein- und Mehrzahl: plural(1, 'Punkt', 'Punkte') → „1 Punkt“, plural(-3, …) → „−3 Punkte“.

/** Nur das Wort (ohne Zahl). */
export const pluralWord = (n, one, many) => (Math.abs(n) === 1 ? one : many);

/** Zahl + Wort; negative Zahlen mit echtem Minuszeichen (−). */
export function plural(n, one, many) {
  return `${String(n).replace('-', '−')} ${pluralWord(n, one, many)}`;
}
