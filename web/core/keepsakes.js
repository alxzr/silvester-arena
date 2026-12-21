// Andenken des Abends: Bilder aus Malen & Raten und Sprüche aus Bleigießen / Stadt, Land, Knall (ohne DOM, testbar).
//
// Lebensdauer: nur der laufende Abend. Bilder liegen im Arbeitsspeicher des Fernsehers (zu groß für die
// Abend-Sicherung), Sprüche zusätzlich im localStorage – die Sicherung (web/tv/backup.js) nimmt sie so mit, und ein
// Neuladen der TV-Seite verliert sie nicht. „Abendwertung zurücksetzen“ und „Neuer Abend“ leeren beides.
//
// Welche Sprüche? Nichts Neues erfinden, nur vorhandene Signale nutzen:
//  - Bleigießen: die Deutung(en) mit den meisten Stimmen („Beste Deutung“), nie die des Orakels.
//  - Stadt, Land, Knall: Antworten, die in einer Party-Kategorie mindestens einen Lacher (😂) bekamen.

/** So viele Bilder bleiben (die neuesten). */
export const MAX_PICS = 24;
/** So viele Sprüche bleiben (die neuesten; ältere fallen raus). */
export const MAX_QUOTES = 40;
/** Bilder je TV-Galerieseite bzw. Sprüche je Spruchseite. */
export const PICS_PER_PAGE = 6;
export const QUOTES_PER_PAGE = 6;
/** Längster gespeicherter Spruch (Bleigießen erlaubt 90, Stadt-Land-Knall 40 Zeichen). */
export const MAX_TEXT = 120;
/** Ein Bild als data-URL darf höchstens so lang sein – weit unter der Relay-Grenze von 1 MiB je Nachricht. */
export const MAX_PIC_CHARS = 400_000;
export const GAME_TITLES = { blei: 'Bleigießen', slk: 'Stadt, Land, Knall' };

const clip = (s, n) => [...String(s ?? '').replace(/\s+/g, ' ').trim()].slice(0, n).join('');

/** Spruch aufräumen (auch aus dem Speicher – der kann kaputt oder von einer älteren Version sein); null = unbrauchbar. */
export function cleanQuote(q) {
  if (!q || typeof q !== 'object' || !GAME_TITLES[q.game]) return null;
  const text = clip(q.text, MAX_TEXT);
  const by = clip(q.by, 60);
  if (!text || !by) return null;
  const out = { id: Number.isInteger(q.id) && q.id > 0 ? q.id : 0, game: q.game, text, by };
  if (q.game === 'blei') out.about = clip(q.about, 30);
  else {
    out.cat = clip(q.cat, 60);
    out.letter = /^[A-Z]$/.test(q.letter) ? q.letter : '';
    out.lols = Number.isInteger(q.lols) && q.lols > 0 ? Math.min(q.lols, 9) : 1;
  }
  return out;
}

/** Namen mehrerer Autoren („Anna & Ben“, „Anna, Ben & Cleo“). */
export function joinNames(names) {
  const list = names.filter(Boolean);
  return list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} & ${list[list.length - 1]}`;
}

/** Genitiv für „Bens Figur“ (wie im Spiel: Namen auf s/ß/x/z bekommen nur einen Apostroph). */
export function genitiveOf(name) {
  const n = String(name ?? '');
  return /[sßxz]$/i.test(n) ? `${n}’` : `${n}s`;
}

/**
 * Bleigießen: Gewinner-Deutungen einer Figur.
 * @param {{key:string, text:string, authors:string[]}[]} ballot  Stimmzettel (Orakel: authors leer)
 * @param {string[]} top  Schlüssel mit den meisten Stimmen
 * @param {string} ownerName  wem die Figur gehört
 * @param {(id:string) => string} nameOf
 */
export function bleiQuotes(ballot, top, ownerName, nameOf) {
  const out = [];
  for (const key of top ?? []) {
    const b = (ballot ?? []).find((x) => x.key === key);
    if (!b || !b.authors?.length) continue; // Orakel gewinnt → kein Spruch eines Gastes
    const q = cleanQuote({ game: 'blei', text: b.text, by: joinNames(b.authors.map(nameOf)), about: ownerName });
    if (q) out.push(q);
  }
  return out;
}

/**
 * Stadt, Land, Knall: Antworten mit mindestens einem Lacher (nur Party-Kategorien vergeben welche).
 * @param {{text:string, authors:string[], lols:string[]}[]} items  ausgewertete Einträge (judge)
 * @param {{label:string, letter:string}} cat
 */
export function slkQuotes(items, { label, letter }, nameOf) {
  const out = [];
  for (const it of items ?? []) {
    if (!it?.lols?.length || !it.authors?.length) continue;
    const q = cleanQuote({ game: 'slk', text: it.text, by: joinNames(it.authors.map(nameOf)), cat: label, letter, lols: it.lols.length });
    if (q) out.push(q);
  }
  // die mit den meisten Lachern zuerst (ältere Sprüche fallen bei der Grenze zuerst raus)
  return out.sort((a, b) => b.lols - a.lols);
}

/** Wo stammt der Spruch her? „Deutung für Bens Figur“ bzw. „Ausrede fürs Fitnessstudio (B) · 2 Lacher“. */
export function quoteContext(q) {
  if (q.game === 'blei') return q.about ? `Deutung für ${genitiveOf(q.about)} Figur` : 'Deutung';
  return `${q.cat}${q.letter ? ` (${q.letter})` : ''} · ${q.lols} Lacher`;
}

/** Text zum Teilen/Kopieren: „„Du wirst reich.“ – Anna, Deutung für Bens Figur (Bleigießen)“. */
export function quoteText(q) {
  return `„${q.text}“ – ${q.by}, ${quoteContext(q)} (${GAME_TITLES[q.game]})`;
}

/**
 * Sammlung des Abends. Sprüche gehen über save() in den Speicher (load() liest sie beim Start), Bilder nicht.
 * @param {{load?: () => any, save?: (data: object|null) => void}} io
 */
export class KeepsakeBook {
  constructor({ load = () => null, save = () => {} } = {}) {
    this.save = save;
    this.pics = []; // neueste zuerst: { id, image, word, name }
    this.quotes = []; // neueste zuerst
    this.nextId = 1;
    // Kennung dieser Sammlung: Bild-Nummern gelten nur zusammen mit ihr (nach einem Neuladen des TV beginnen sie neu –
    // ein Handy darf dann kein altes Bild unter derselben Nummer aus seinem Zwischenspeicher zeigen)
    this.epoch = Math.random().toString(36).slice(2, 10);
    let data = null;
    try { data = load(); } catch { /* kaputt → leer */ }
    if (data && Array.isArray(data.quotes)) {
      for (const raw of data.quotes) {
        const q = cleanQuote(raw);
        if (q && q.id && !this.quotes.some((x) => x.id === q.id)) this.quotes.push(q);
        if (this.quotes.length >= MAX_QUOTES) break;
      }
    }
    const top = this.quotes.reduce((m, q) => Math.max(m, q.id), 0);
    this.nextId = Math.max(top + 1, Number.isInteger(data?.next) ? data.next : 1);
  }

  /** Bild merken (image = data-URL eines JPEG). Liefert den Eintrag oder null (zu groß/kaputt). */
  addPic({ image, word, name }) {
    if (typeof image !== 'string' || !image.startsWith('data:image/') || image.length > MAX_PIC_CHARS) return null;
    const pic = { id: this.nextId++, image, word: clip(word, 40), name: clip(name, 30) };
    this.pics.unshift(pic);
    if (this.pics.length > MAX_PICS) this.pics.length = MAX_PICS;
    return pic;
  }

  /** Sprüche merken (schon aufgeräumt oder roh). Älteste fallen über MAX_QUOTES raus. */
  addQuotes(list) {
    let n = 0;
    for (const raw of [...(list ?? [])].reverse()) { // Reihenfolge der Liste bleibt oben erhalten
      const q = cleanQuote(raw);
      if (!q) continue;
      q.id = this.nextId++;
      this.quotes.unshift(q);
      n++;
    }
    if (this.quotes.length > MAX_QUOTES) this.quotes.length = MAX_QUOTES;
    if (n) this.persist();
    return n;
  }

  clear() {
    this.pics.length = 0;
    this.quotes.length = 0;
    this.persist();
  }

  /** Nur Sprüche gehen in den Speicher; ohne Sprüche wird der Eintrag gelöscht (save(null)). */
  persist() {
    try { this.save(this.quotes.length ? { v: 1, next: this.nextId, quotes: this.quotes } : null); } catch { /* nur Sitzung */ }
  }

  counts() {
    return { pics: this.pics.length, quotes: this.quotes.length };
  }

  /** Übersicht fürs Handy (ohne Bilddaten – die kommen einzeln, siehe pic()). */
  list() {
    return {
      epoch: this.epoch,
      pics: this.pics.map(({ id, word, name }) => ({ id, word, name })),
      quotes: this.quotes.map((q) => ({ ...q })),
    };
  }

  pic(id) {
    return this.pics.find((p) => p.id === id) ?? null;
  }

  /** Seiten der TV-Galerie: erst die Bilder, dann die Sprüche. */
  pages() {
    return Math.ceil(this.pics.length / PICS_PER_PAGE) + Math.ceil(this.quotes.length / QUOTES_PER_PAGE);
  }

  /** Inhalt einer TV-Galerieseite: { kind: 'pics'|'quotes', items, page, pages } oder null. */
  page(n) {
    const pages = this.pages();
    if (!Number.isInteger(n) || n < 0 || n >= pages) return null;
    const picPages = Math.ceil(this.pics.length / PICS_PER_PAGE);
    if (n < picPages) return { kind: 'pics', items: this.pics.slice(n * PICS_PER_PAGE, (n + 1) * PICS_PER_PAGE), page: n, pages };
    const k = n - picPages;
    return { kind: 'quotes', items: this.quotes.slice(k * QUOTES_PER_PAGE, (k + 1) * QUOTES_PER_PAGE), page: n, pages };
  }
}

/**
 * Drossel je Gerät für Andenken-Anfragen (Bilder sind groß – ein klemmender Knopf soll das WLAN nicht fluten).
 * @returns {(key: string) => boolean} true = annehmen
 */
export function makeLimiter(max, windowMs, now = Date.now) {
  const hits = new Map();
  return (key) => {
    const t = now();
    const list = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (list.length >= max) {
      hits.set(key, list);
      return false;
    }
    list.push(t);
    hits.set(key, list);
    if (hits.size > 64) for (const k of hits.keys()) { if (k !== key) { hits.delete(k); break; } }
    return true;
  };
}
