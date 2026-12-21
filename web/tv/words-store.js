// Eigene Begriffe für Malen & Raten – gespeichert im TV (localStorage der WebView).
import { normalizeGuess } from '../shared/util.js';

const KEY = 'silvester-arena.customWords';
const MAX_WORD = 32;
const MAX_TOTAL = 500;

export class WordStore {
  constructor() {
    try {
      // beschädigter Speicher: nur Einträge mit Text, Autor nur als Text (sonst stürzt byAuthor ab)
      this.list = JSON.parse(localStorage.getItem(KEY) || '[]')
        .filter((w) => w && typeof w.word === 'string')
        .map((w) => (typeof w.author === 'string' ? { word: w.word, author: w.author } : { word: w.word }));
    } catch {
      this.list = [];
    }
  }

  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.list)); } catch { /* Speicher nicht verfügbar */ }
  }

  all() {
    return [...this.list];
  }

  byAuthor(name) {
    const n = name.toLowerCase();
    return this.list.filter((w) => w.author?.toLowerCase() === n).map((w) => w.word);
  }

  /** @returns {number} Anzahl neu hinzugefügter Begriffe */
  add(words, author) {
    const incoming = (Array.isArray(words) ? words : [words])
      .flatMap((w) => String(w ?? '').split(/[\n,;]+/))
      .map((w) => w.replace(/\s+/g, ' ').trim().slice(0, MAX_WORD))
      .filter((w) => normalizeGuess(w).length >= 2);
    const known = new Set(this.list.map((w) => normalizeGuess(w.word)));
    let added = 0;
    for (const word of incoming) {
      const key = normalizeGuess(word);
      if (known.has(key) || this.list.length >= MAX_TOTAL) continue;
      known.add(key);
      this.list.push({ word, author });
      added++;
    }
    if (added) this.save();
    return added;
  }

  /** Nach einer Umbenennung: eigene Begriffe gehören weiter derselben Person. */
  renameAuthor(oldName, newName) {
    const o = oldName.toLowerCase();
    let changed = false;
    for (const w of this.list) if (w.author?.toLowerCase() === o) { w.author = newName; changed = true; }
    if (changed) this.save();
  }

  /** Spielleitung räumt auf: Begriff löschen, egal von wem (Groß-/Kleinschreibung und Akzente egal). */
  removeAny(word) {
    const key = normalizeGuess(String(word ?? ''));
    const before = this.list.length;
    this.list = this.list.filter((w) => normalizeGuess(w.word) !== key);
    if (this.list.length !== before) this.save();
    return before - this.list.length;
  }

  /** Alle eigenen Begriffe löschen. */
  clear() {
    const n = this.list.length;
    this.list = [];
    this.save();
    return n;
  }

  remove(word, author) {
    const key = normalizeGuess(word);
    const a = author.toLowerCase();
    this.list = this.list.filter((w) => !(normalizeGuess(w.word) === key && w.author?.toLowerCase() === a));
    this.save();
  }
}
