// Zurück-Navigation am Handy (web/phone/backnav.js) gegen einen nachgebauten Browser-Verlauf:
// Neuladen mit offenem Blatt, ausbleibendes/werfendes popstate, ✕ und sofort Zurück.
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

const TRAVERSAL_MS = 1;
const tick = (ms = 0) => mock.timers.tick(ms);
let n = 0;

/** Verlauf wie im Browser: pushState kappt Vorwärts-Einträge, go() kommt asynchron mit popstate an. */
function fakeBrowser(states = [null], index = states.length - 1) {
  const listeners = [];
  const observers = [];
  const h = {
    entries: [...states],
    index,
    go(delta) {
      setTimeout(() => h.traverse(delta), TRAVERSAL_MS);
    },
    traverse(delta) {
      const to = Math.max(0, Math.min(h.entries.length - 1, h.index + delta));
      if (to === h.index) return;
      h.index = to;
      for (const l of listeners) l({ state: h.entries[to] });
    },
    back() {
      h.go(-1);
    },
    pushState(state) {
      h.entries.splice(h.index + 1, Infinity, structuredCloneLite(state));
      h.index++;
    },
    get state() {
      return h.entries[h.index];
    },
    get length() {
      return h.entries.length;
    },
  };
  globalThis.window = globalThis;
  globalThis.history = h;
  globalThis.addEventListener = (type, fn) => type === 'popstate' && listeners.push(fn);
  globalThis.document = { body: {} };
  globalThis.MutationObserver = class {
    constructor(cb) {
      this.cb = cb;
      observers.push(this);
    }
    observe() {}
    disconnect() {}
  };
  const sheet = (close = () => {}) => {
    const el = { isConnected: true };
    const s = { el, closed: 0, close: () => { s.closed++; el.isConnected = false; return close(); } };
    return s;
  };
  const remove = (s) => {
    s.el.isConnected = false;
    for (const o of observers) o.cb([]);
  };
  return { h, sheet, remove, depth: () => (h.state && h.state.saSheet) || 0 };
}
const structuredCloneLite = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));

async function load() {
  return import(`../web/phone/backnav.js?case=${++n}`);
}

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
  mock.timers.reset();
  for (const k of ['window', 'history', 'addEventListener', 'document', 'MutationObserver']) delete globalThis[k];
});

test('Grundfall: Blatt bekommt einen Eintrag, Zurück schließt es, ✕ räumt den Eintrag ab', async () => {
  const b = fakeBrowser();
  const { backCloses } = await load();
  const a = b.sheet();
  backCloses(a.el, a.close);
  tick();
  assert.equal(b.depth(), 1);
  b.h.back();
  tick(TRAVERSAL_MS);
  assert.equal(a.closed, 1);
  assert.equal(b.h.index, 0);
  const c = b.sheet();
  backCloses(c.el, c.close);
  tick();
  b.remove(c); // ✕
  tick();
  tick(TRAVERSAL_MS);
  assert.equal(b.h.index, 0);
  assert.equal(b.depth(), 0);
});

test('Neuladen mit zwei offenen Blättern: verwaiste Einträge werden still übersprungen, kein toter Schritt', async () => {
  const b = fakeBrowser([null, { saSheet: 1 }, { saSheet: 2 }]);
  const { backCloses } = await load();
  // während des Abgleichs öffnet schon ein Blatt
  const a = b.sheet();
  backCloses(a.el, a.close);
  tick();
  tick(TRAVERSAL_MS);
  assert.equal(b.h.index, 1, 'zurück auf den Eintrag ohne Blatt, dann einer fürs neue Blatt');
  assert.equal(b.depth(), 1);
  assert.equal(b.h.length, 2, 'alte Einträge gekappt');
  b.h.back();
  tick(TRAVERSAL_MS);
  assert.equal(a.closed, 1);
  assert.equal(b.h.index, 0, 'das nächste Zurück verlässt die Seite');
});

test('Neuladen ohne passende Einträge im Verlauf (z. B. neuer Tab): kein Sprung ins Leere', async () => {
  const b = fakeBrowser([{ saSheet: 2 }]);
  let went = 0;
  const go = b.h.go;
  b.h.go = (d) => { went++; go(d); };
  const { backCloses } = await load();
  const a = b.sheet();
  backCloses(a.el, a.close);
  tick();
  tick(TRAVERSAL_MS);
  assert.equal(went, 0);
  assert.equal(b.depth(), 3);
  b.h.back();
  tick(TRAVERSAL_MS);
  assert.equal(a.closed, 1);
});

test('✕ am oberen Blatt und sofort Zurück: das untere Blatt schließt, nichts wird neu angelegt', async () => {
  const b = fakeBrowser();
  const { backCloses } = await load();
  const a = b.sheet();
  const c = b.sheet();
  backCloses(a.el, a.close);
  backCloses(c.el, c.close);
  tick();
  assert.equal(b.depth(), 2);
  // ✕ → Abgleich startet history.go(-1); das Zurück des Benutzers landet in derselben Traversierung (ein popstate auf 0)
  b.h.go = (d) => setTimeout(() => b.h.traverse(d - 1), TRAVERSAL_MS);
  b.remove(c);
  tick();
  tick(TRAVERSAL_MS);
  assert.equal(a.closed, 1, 'unteres Blatt zu');
  assert.equal(b.h.index, 0);
  assert.equal(b.depth(), 0, 'kein neuer Eintrag');
});

test('✕ und Zurück als zwei getrennte popstate: unteres Blatt schließt ebenfalls', async () => {
  const b = fakeBrowser();
  const { backCloses } = await load();
  const a = b.sheet();
  const c = b.sheet();
  backCloses(a.el, a.close);
  backCloses(c.el, c.close);
  tick();
  b.remove(c);
  tick();
  tick(TRAVERSAL_MS);
  b.h.back();
  tick(TRAVERSAL_MS);
  assert.equal(a.closed, 1);
  assert.equal(b.h.index, 0);
});

test('popstate bleibt aus: Zeitgrenze gibt die Navigation wieder frei, kein endloses Springen', async () => {
  const b = fakeBrowser();
  const { backCloses, WAIT_MS } = await load();
  let went = 0;
  const real = b.h.go;
  b.h.go = () => { went++; }; // Aufruf verpufft
  const a = b.sheet();
  const c = b.sheet();
  backCloses(a.el, a.close);
  backCloses(c.el, c.close);
  tick();
  b.remove(c);
  tick();
  tick(WAIT_MS);
  assert.equal(went, 1, 'ein Versuch, dann Ruhe');
  b.h.go = real;
  // Navigation läuft weiter: neues Blatt nutzt den übrig gebliebenen Eintrag, Zurück schließt es
  const d = b.sheet();
  backCloses(d.el, d.close);
  tick();
  assert.equal(b.depth(), 2);
  b.h.back();
  tick(TRAVERSAL_MS);
  assert.equal(d.closed, 1);
  assert.equal(a.closed, 0);
  assert.equal(b.depth(), 1);
  b.h.back();
  tick(TRAVERSAL_MS);
  assert.equal(a.closed, 1);
  assert.equal(b.h.index, 0);
});

test('history.go wirft bzw. pushState wirft: nichts blockiert, Tiefe zählt erst nach Erfolg', async () => {
  const b = fakeBrowser();
  const { backCloses } = await load();
  const push = b.h.pushState;
  b.h.pushState = () => { throw new Error('SecurityError'); };
  const a = b.sheet();
  backCloses(a.el, a.close);
  tick();
  assert.equal(b.h.index, 0);
  b.h.pushState = push;
  const c = b.sheet();
  backCloses(c.el, c.close); // nächster Abgleich holt beide Einträge nach
  tick();
  assert.deepEqual(b.h.entries, [null, { saSheet: 1 }, { saSheet: 2 }]);
  const go = b.h.go;
  b.h.go = () => { throw new Error('nope'); };
  b.remove(c);
  tick();
  b.h.go = go;
  b.h.back(); // übriger Eintrag darüber – das Zurück schließt trotzdem das sichtbare Blatt
  tick();
  tick(TRAVERSAL_MS);
  assert.equal(a.closed, 1);
  tick(TRAVERSAL_MS); // der Abgleich traversiert auch den verbliebenen Eintrag
  assert.equal(b.h.index, 0);
});

test('Zurück, bevor der Abgleich nach ✕ läuft: schließt das sichtbare Blatt, kein toter Schritt', async () => {
  const b = fakeBrowser();
  const { backCloses } = await load();
  const a = b.sheet();
  const c = b.sheet();
  backCloses(a.el, a.close);
  backCloses(c.el, c.close);
  tick();
  c.el.isConnected = false; // ✕, MutationObserver hat sich noch nicht gemeldet
  b.h.traverse(-1); // Zurück kommt zuerst an
  tick();
  tick(TRAVERSAL_MS);
  assert.equal(a.closed, 1);
  assert.equal(b.h.index, 0);
});
