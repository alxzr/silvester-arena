// Andenken am TV: sammelt Bilder (Malen & Raten) und Sprüche (Bleigießen, Stadt, Land, Knall), zeigt sie in der
// Galerie des Abends und beantwortet die Anfragen der Handys. Logik und Grenzen: web/core/keepsakes.js.
import { KeepsakeBook, MAX_PIC_CHARS, quoteContext, GAME_TITLES, makeLimiter } from '../core/keepsakes.js';
import { esc } from './dom.js';
import { icon } from '../shared/icons.js';

const KEY = 'silvester-arena.keepsakes'; // nur Sprüche – Bilder sind zu groß für die Abend-Sicherung (backup.js)
const PIC_W = 720; // Breite der gemerkten Bilder (TV-Galerie und Handy)

const storage = () => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

export const book = new KeepsakeBook({
  load: () => JSON.parse(storage()?.getItem(KEY) || 'null'),
  save: (data) => {
    const s = storage();
    if (!s) return;
    if (data) s.setItem(KEY, JSON.stringify(data));
    else s.removeItem(KEY);
  },
});

/** Zeichnung als verkleinertes JPEG merken (Malen & Raten, nach jeder Auflösung). */
export function rememberDrawing(canvas, word, name) {
  const tile = document.createElement('canvas');
  tile.width = PIC_W;
  tile.height = Math.round(PIC_W * (canvas.height || 1) / (canvas.width || 1)) || Math.round(PIC_W * 0.6);
  const g = tile.getContext('2d');
  g.fillStyle = '#fff9ee';
  g.fillRect(0, 0, tile.width, tile.height);
  if (canvas.width && canvas.height) g.drawImage(canvas, 0, 0, tile.width, tile.height);
  // Sehr wildes Bild: lieber etwas gröber als über die Grenze je Nachricht
  let image = tile.toDataURL('image/jpeg', 0.84);
  for (const q of [0.7, 0.55, 0.4]) if (image.length > MAX_PIC_CHARS) image = tile.toDataURL('image/jpeg', q);
  book.addPic({ image, word, name });
}

/** Sprüche merken (Listen aus bleiQuotes/slkQuotes). */
export function rememberQuotes(list) {
  book.addQuotes(list);
}

export const keepsakeCounts = () => book.counts();
export const galleryPages = () => book.pages();
export const clearKeepsakes = () => book.clear();

/** Galerie des Abends am TV: erst Bilder, dann Sprüche – die Spielleitung blättert am Handy. */
export function showGallery(screen, page) {
  const p = book.page(page);
  if (!p) return;
  const head = p.kind === 'pics' ? 'Galerie des Abends' : 'Sprüche des Abends';
  const body = p.kind === 'pics'
    ? `<div class="ex-pics">${p.items.map((item) => `<figure><img alt="" src="${item.image}"><figcaption>${esc(item.word)} · ${esc(item.name)}</figcaption></figure>`).join('')}</div>`
    : `<div class="ex-quotes">${p.items.map((q, i) => `<blockquote class="ex-quote g-${q.game}" style="--i:${i}"><p>„${esc(q.text)}“</p>
        <footer><b>${esc(q.by)}</b><span>${esc(quoteContext(q))}</span><small>${q.game === 'slk' ? icon('party') : icon('star')}${esc(GAME_TITLES[q.game])}</small></footer></blockquote>`).join('')}</div>`;
  screen.innerHTML = `<section class="exhibition ex-${p.kind}"><h1>${head} · ${p.page + 1} / ${p.pages}</h1>
    ${body}
    <p>Die Spielleitung blättert am Handy weiter – unter „Andenken“ holt sich jeder Bilder und Sprüche aufs Handy. OK auf der Fernbedienung schließt die Galerie.</p></section>`;
}

// Höchstens 40 Bild- und 12 Listen-Anfragen je Gerät in 10 s (24 Bilder lädt ein Handy einmal nacheinander)
const picLimit = makeLimiter(40, 10_000);
const listLimit = makeLimiter(12, 10_000);

/**
 * Anfrage eines Handys mit Platz (auch wer aussetzt oder nur zuschaut): `keepsakes` → Übersicht,
 * `keepsakePic {id}` → ein Bild. open = false (Spiel läuft, Mitternacht): nichts schicken – das Handy hat die
 * Andenken dann ohnehin zu.
 * @param {(data: object) => void} reply  direkt an dieses Gerät
 */
export function answerKeepsakes(device, msg, reply, open = true) {
  if (!open) return;
  if (msg.type === 'keepsakes') {
    if (listLimit(device)) reply({ type: 'keepsakes', ...book.list() });
    return;
  }
  if (msg.type !== 'keepsakePic' || !picLimit(device)) return;
  const pic = Number.isInteger(msg.id) ? book.pic(msg.id) : null;
  if (msg.epoch !== book.epoch || !pic) return reply({ type: 'keepsakePic', id: msg.id, epoch: book.epoch, missing: true });
  reply({ type: 'keepsakePic', id: pic.id, epoch: book.epoch, image: pic.image });
}
