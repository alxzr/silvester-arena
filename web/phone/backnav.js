/**
 * Zurück-Taste/-Geste des Browsers schließt das oberste offene Blatt, statt die Seite zu verlassen.
 *
 * Jedes offene Blatt hält einen eigenen Verlaufseintrag (nur ein State-Objekt, URL und Query bleiben gleich – das
 * Wiederverbinden liest sie unverändert). Wird ein Blatt anders geschlossen (✕, daneben tippen, neue Ansicht), räumt
 * sync() den Eintrag wieder ab, damit sich nichts stapelt und ein späteres Zurück nicht ins Leere läuft.
 *
 * Der Abgleich läuft gesammelt im nächsten Takt: Schließt ein Menü und öffnet sofort das nächste Blatt (Menü →
 * Einstellungen), wird der Eintrag einfach weiterverwendet. Während ein eigenes history.go() unterwegs ist, wartet
 * sync() auf dessen popstate – so überholt kein pushState eine laufende Rücknavigation. Bleibt das popstate aus,
 * übernimmt eine Zeitgrenze den Stand aus history.state, damit die Navigation nie dauerhaft hängt.
 *
 * Neuladen mit offenem Blatt: Die Einträge darunter gehören zum vorigen Dokument und hätten kein Blatt mehr – beim
 * Start laufen wir deshalb still auf den Eintrag ohne Blatt zurück (gleiche URL, kein Neuladen).
 */
const KEY = 'saSheet';
const ok = typeof window !== 'undefined' && typeof history !== 'undefined' && typeof history.pushState === 'function'; // Node-Tests laden ui.js ohne Browser
const depthOf = (state) => (state && typeof state === 'object' && Number(state[KEY])) || 0;
/** So lange warten wir höchstens auf das popstate eines eigenen history.go(). */
export const WAIT_MS = 1500;

let base = 0; // Tiefe des Eintrags ohne offenes Blatt
let depth = ok ? depthOf(history.state) : 0; // Tiefe des aktuellen Verlaufseintrags
let target = -1; // Zieltiefe eines eigenen history.go(), dessen popstate noch aussteht (-1 = keins)
let from = 0; // Tiefe beim Start dieses Sprungs
let guard = 0; // Zeitgrenze für das ausstehende popstate
let stuck = false; // Sprung kam nie an: nicht erneut springen, bis sich der Verlauf wieder bewegt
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
  if (target >= 0) return;
  const want = base + stack.length;
  while (depth < want) {
    const state = history.state && typeof history.state === 'object' ? { ...history.state } : {};
    state[KEY] = depth + 1;
    try {
      history.pushState(state, '');
    } catch {
      break; // z. B. zu viele Aufrufe in kurzer Zeit – beim nächsten Abgleich erneut
    }
    depth++;
  }
  if (depth <= want) stuck = false;
  else if (!stuck) jump(want);
}

/** Eigener Rücksprung auf Tiefe `to`; das popstate (oder die Zeitgrenze) schließt ihn ab. */
function jump(to) {
  target = to;
  from = depth;
  clearTimeout(guard);
  guard = setTimeout(recover, WAIT_MS);
  try {
    history.go(to - depth);
  } catch {
    recover();
  }
}

function settle() {
  target = -1;
  clearTimeout(guard);
  guard = 0;
}

/** popstate blieb aus oder go() warf: Stand aus history.state übernehmen statt für immer zu warten. */
function recover() {
  if (target < 0) return;
  settle();
  const now = ok ? depthOf(history.state) : depth;
  if (now === from) stuck = true; // nichts bewegt – die übrigen Einträge stehen lassen statt endlos neu zu springen
  depth = now;
  if (depth < base) base = depth;
  schedule();
}

function setWatch(on) {
  if (!watch || on === watching) return;
  watching = on;
  if (on) watch.observe(document.body, { childList: true, subtree: true });
  else watch.disconnect();
}

function onPop(e) {
  const d = depthOf(e.state);
  stuck = false;
  let top = depth; // Tiefe vor diesem Schritt
  if (target >= 0) {
    if (d > target) {
      depth = d; // (noch) nicht unser Ziel – weiter warten, die Zeitgrenze läuft
      return;
    }
    const own = d === target;
    settle();
    if (own) {
      // Unsere eigene Rücknavigation ist angekommen – inzwischen geöffnete Blätter bleiben offen
      depth = d;
      schedule();
      return;
    }
    // Weiter zurück als unser Ziel: Der Rest ist ein Zurück des Benutzers (✕ und sofort Zurück)
    top = target;
  }
  depth = d;
  if (d < base) base = d;
  // Zurück gedrückt: oberste Blätter schließen, bis die Zahl zum Eintrag passt. Stand darüber noch der Eintrag
  // eines schon geschlossenen Blatts (Abgleich noch nicht gelaufen), schließt der Schritt trotzdem ein sichtbares
  // Blatt – sonst wäre er tot; den übrigen Eintrag räumt sync() danach ab.
  stack = stack.filter((s) => s.el.isConnected);
  let closed = 0;
  while (stack.length && (base + stack.length > depth || (top > d && !closed))) {
    const s = stack.pop();
    if (s.close() === false) {
      stack.push(s); // Blatt will offen bleiben (z. B. eine Frage, die eine Antwort braucht) → Eintrag neu anlegen
      break;
    }
    closed++;
  }
  schedule(); // vorwärts gegangen oder Blatt blieb offen → Verlauf wieder angleichen
}

if (ok) {
  addEventListener('popstate', onPop);
  // Neuladen mit offenem Blatt: verwaiste Einträge überspringen (nur wenn es sie im Verlauf auch gibt)
  if (depth > 0 && history.length > depth) jump(0);
  else if (depth > 0) base = depth;
}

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
