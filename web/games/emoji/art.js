import { art } from '../../vendor/puzzle-art.js';

// Auch ältere TV-WebViews ohne Intl.Segmenter verstehen die vorab ermittelten Sequenzen.
const symbols = Object.keys(art).sort((a,b) => b.length-a.length);
export function puzzleArt(text) {
  let html = '';
  for (let i=0;text.length && i<16;i++) {
    const symbol = symbols.find(s => text.startsWith(s));
    if (!symbol) return '';
    html += `<span role="img" aria-label="${symbol}" style="display:inline-block;width:1em;height:1em;vertical-align:middle;animation-delay:${i*.13}s">${art[symbol]}</span>`;
    text = text.slice(symbol.length);
  }
  return html;
}
