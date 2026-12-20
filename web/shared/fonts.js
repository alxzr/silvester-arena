// Schriften der Bastelparty vor dem ersten Bild laden (kein Layout-Sprung, Messungen stimmen).
// Die Dateien liegen lokal (web/shared/fonts) und werden in index.html per <link rel=preload> angestoßen;
// hier warten TV und Handy höchstens `maxMs`, damit ein kaputter Font nie den Start blockiert.

export const FONT_FACES = ['800 1em "Bricolage Grotesque"', '700 1em "Nunito"', '400 1em "Caveat Brush"'];

export function fontsReady(maxMs = 1500, doc = globalThis.document) {
  const fonts = doc?.fonts;
  if (!fonts?.load) return Promise.resolve(false);
  const all = Promise.all(FONT_FACES.map((f) => fonts.load(f, 'Ää„…12'))).then(() => true, () => false);
  return Promise.race([all, new Promise((res) => setTimeout(() => res(false), maxMs))]);
}
