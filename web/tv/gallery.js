import { esc } from './dom.js';

// Flüchtige Vorschaubilder, keine Zeichnungen im persistenten Spielstand.
export const gallery = [];
export function rememberDrawing(canvas, word, name) {
  const tile = document.createElement('canvas');
  tile.width = 480;
  tile.height = Math.round(tile.width * canvas.height / canvas.width);
  const g = tile.getContext('2d');
  g.fillStyle = '#fff9ee';
  g.fillRect(0,0,tile.width,tile.height);
  g.drawImage(canvas,0,0,tile.width,tile.height);
  gallery.unshift({ image: tile.toDataURL('image/jpeg',.84), word, name });
  if (gallery.length > 24) gallery.pop();
}

export function showGallery(screen, page) {
  const entries = gallery.slice(page*6,page*6+6);
  screen.innerHTML = `<section class="exhibition"><h1>Galerie des Abends · ${page+1} / ${Math.ceil(gallery.length/6)}</h1>
    <div>${entries.map(item => `<figure><img alt="" src="${item.image}"><figcaption>${esc(item.word)} · ${esc(item.name)}</figcaption></figure>`).join('')}</div>
    <p>Die Spielleitung blättert am Handy weiter – OK auf der Fernbedienung schließt die Galerie.</p></section>`;
}
