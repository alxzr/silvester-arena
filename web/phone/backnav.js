/**
 * Zurück-Taste/-Geste des Browsers schließt das oberste offene Blatt, statt die Seite zu verlassen.
 *
 * Jedes offene Blatt hält einen eigenen Verlaufseintrag (nur ein State-Objekt, URL und Query bleiben gleich – das
 * Wiederverbinden liest sie unverändert). Wird ein Blatt anders geschlossen (✕, daneben tippen, neue Ansicht), räumt
 * sync() den Eintrag wieder ab, damit sich nichts stapelt und ein späteres Zurück nicht ins Leere läuft.
 *
 * Der Abgleich läuft gesammelt im nächsten Takt: Schließt ein Menü und öffnet sofort das nächste Blatt (Menü →
 * Einstellungen), wird der Eintrag einfach weiterverwendet. Während ein eigenes history.go() unterwegs ist, wartet
 * sync() auf dessen popstate – so überholt kein pushState eine laufende Rücknavigation.
 */
const KEY = 'saSheet';
const ok = typeof window !== 'undefined' && typeof history !== 'undefined' && typeof history.pushState === 'function'; // Node-Tests laden ui.js ohne Browser
const depthOf = (state) => (state && typeof state === 'object' && Number(state[KEY])) || 0;

/** Nach Neuladen mit offenem Blatt: die alten Einträge gehören zum vorigen Dokument – ab hier zählen wir weiter. */
let base = ok ? depthOf(history.state) : 0;
let depth = base; // Tiefe des aktuellen Verlaufseintrags
let busy = false; // eigenes history.go() läuft, popstate steht noch aus
let timer = 0;
/** @type {{el: Element, close: () => (boolean|void)}[]} offene Blätter, das oberste zuletzt */
let stack = [];
const watch = typeof MutationObserver === 'function' ? new MutationObserver(() => {
  if (stack.some((s) => !s.el.isConnected)) schedule();
}) : null;
let watching = false;

function schedule() {
  if (!timer) timer = setTimeout(sync, 0);
}

function sync() {
  timer = 0;
  stack = stack.filter((s) => s.el.isConnected);
  setWatch(stack.length > 0);
  if (busy) return;
  const want = base + stack.length;
  while (depth < want) {
    depth++;
    const state = history.state && typeof history.state === 'object' ? { ...history.state } : {};
    state[KEY] = depth;
    history.pushState(state, '');
  }
  if (depth > want) {
    busy = true;
    history.go(want - depth);
  }
}

function setWatch(on) {
  if (!watch || on === watching) return;
  watching = on;
  if (on) watch.observe(document.body, { childList: true, subtree: true });
  else watch.disconnect();
}

if (ok) addEventListener('popstate', (e) => {
  const d = depthOf(e.state);
  depth = d;
  if (d < base) base = d;
  if (busy) {
    // Unsere eigene Rücknavigation ist angekommen – inzwischen geöffnete Blätter bleiben offen
    busy = false;
    schedule();
    return;
  }
  // Zurück gedrückt: oberste Blätter schließen, bis die Zahl zum Eintrag passt
  stack = stack.filter((s) => s.el.isConnected);
  while (base + stack.length > depth) {
    const top = stack.pop();
    if (top.close() === false) {
      stack.push(top); // Blatt will offen bleiben (z. B. eine Frage, die eine Antwort braucht) → Eintrag neu anlegen
      break;
    }
  }
  schedule(); // vorwärts gegangen oder Blatt blieb offen → Verlauf wieder angleichen
});

/**
 * Blatt anmelden: Zurück ruft close() auf (liefert close() false, bleibt das Blatt offen und Zurück wird geschluckt).
 * Abmelden passiert von selbst, sobald el aus dem Dokument verschwindet.
 * @param {Element} el
 * @param {() => (boolean|void)} close
 */
export function backCloses(el, close) {
  if (!ok) return;
  stack.push({ el, close });
  setWatch(true);
  schedule();
}
