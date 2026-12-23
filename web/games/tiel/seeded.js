/** Kleiner Zufallsgenerator mit Startwert: gleiche Kulisse und Effekte bei jedem Lauf, nie Math.random. */
export function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
