// Reaktionsleiste am Handy: 😂 👏 😱 🔥 💩 🥂 schicken – in jeder Ansicht, ohne Spielbedienung zu verdecken.
//
// Die Leiste steht im normalen Seitenfluss unter #view (kein Überlagern): Wenn sie sichtbar ist, wird
// die Ansicht darüber um ihre Höhe kürzer. Wann sie ganz verschwindet, regelt eine feste Regel:
//
//   1. Ohne Platz, ohne Freigabe vom TV (Schalter „Reaktionen am TV“, Mitternacht) → aus.
//   2. Ansicht liefert selbst `busy` (boolean oder Funktion) → das gilt.
//   3. Ansichten mit Vollflächen-Gesten (Zeichnen, Ziehen, Steuerkreuz, Stoppuhr) → aus,
//      solange sie angezeigt werden (dort ist man immer gerade am Zug).
//   4. Antwort-Ansichten (Auswahl, Zahl, Text …) → aus, bis die Antwort abgeschickt ist
//      (Element mit data-sent oder keine bedienbare Schaltfläche/Eingabe mehr).
//   5. Avatar-Editor offen oder Texteingabe fokussiert (Bildschirmtastatur) → aus.
//   Sonst (Lobby, Regelkarte, Warten, Zuschauen, Ergebnis, Siegerehrung) → an.
import { REACTIONS, ReactLimiter } from '../core/reactions.js';
import { esc, h, store, vibrate } from './ui.js';
import { icon } from '../shared/icons.js';

/** So lange nach dem Erscheinen nimmt die Leiste keine Tipps an (Doppeltipp auf „Abschicken“, Pad-Gehämmer). */
export const GRACE_MS = 600;

const OFF_VIEWS = new Set(['join', 'full', 'nameTaken', 'replaced', 'midnight']);
const GESTURE_VIEWS = new Set(['draw.canvas', 'golf.aim', 'kork.pad', 'tiel.pad', 'tiel.whistle', 'timing.play']);
const ANSWER_VIEWS = new Set(['draw.choose', 'draw.guess', 'kit.choice', 'kit.number', 'kit.text', 'blei.write', 'confess.answer', 'fib.answer', 'slk.write', 'slk.judge']);

/** Regel als reine Funktion (siehe oben) – root = #view, focused = aktives Element. */
export function reactBarBusy(view, inst, root, focused = null) {
  if (OFF_VIEWS.has(view)) return true;
  const own = inst?.busy;
  if (typeof own === 'function') return !!own();
  if (typeof own === 'boolean') return own;
  if (GESTURE_VIEWS.has(view)) return true;
  if (root?.querySelector('.av-editor')) return true;
  if (focused?.matches?.('input, textarea') && root?.contains(focused)) return true;
  if (ANSWER_VIEWS.has(view)) {
    if (root.querySelector('[data-sent]')) return false;
    return !!root.querySelector('button:not(:disabled), input:not(:disabled), textarea:not(:disabled)');
  }
  return false;
}

export class ReactionBar {
  /** @param {{root: HTMLElement, send: (data:object)=>void}} o */
  constructor({ root, send }) {
    this.root = root;
    this.send = send;
    this.view = null;
    this.inst = null;
    this.seated = false;
    this.enabled = true;
    this.coolUntil = 0;
    this.shownAt = 0; // wann die Leiste zuletzt erschien (Schonfrist gegen Tipps, die ihr galten, was vorher dort lag)
    this.limiter = new ReactLimiter();
    this.open = store.get('reactOpen') !== '0';
    this.el = h(`<nav id="reactbar" aria-label="Reaktionen an den Fernseher" hidden>
      <div class="rx-row">${REACTIONS.map((r) => `<button class="rx" data-r="${r.id}" aria-label="${esc(r.label)}">${r.emoji}</button>`).join('')}</div>
      <button class="rx-toggle" aria-label="Reaktionen einklappen" aria-expanded="true"><span class="rx-toggle-ic">😂</span><span class="rx-chev">${icon('chevronDown')}</span></button>
      <div class="rx-cool" hidden><i></i><span>Kurz durchatmen …</span></div>
    </nav>`);
    root.after(this.el);
    for (const b of this.el.querySelectorAll('.rx')) b.addEventListener('click', () => this.fire(b));
    this.el.querySelector('.rx-toggle').addEventListener('click', () => { if (!this.arming()) this.setOpen(!this.open); });
    this.setOpen(this.open, false);
    // Ansicht ändert sich (abgeschickt, Editor geöffnet …) → Regel neu prüfen, höchstens einmal je Frame
    this.queued = false;
    const later = () => this.schedule();
    new MutationObserver(later).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'data-sent'] });
    document.addEventListener('focusin', later);
    document.addEventListener('focusout', later);
  }

  schedule() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.refresh();
    });
  }

  /** Neue Ansicht (aus show() in main.js). */
  setView(name, inst) {
    this.view = name;
    this.inst = inst;
    this.refresh();
  }

  /**
   * Vor dem Aufbau einer neuen Ansicht: Ist die Leiste dort sicher aus (Gesten-/Sperr-Ansicht), schon jetzt
   * ausblenden – sonst misst die Ansicht (z. B. die Zeichenfläche) ihren Platz noch mit Leiste und springt danach.
   */
  prepare(name) {
    if (this.el.hidden || !(OFF_VIEWS.has(name) || GESTURE_VIEWS.has(name))) return;
    this.view = name;
    this.inst = null;
    this.el.hidden = true;
    document.body.classList.remove('rx-on');
    this.measure();
  }

  setSeated(on) {
    if (this.seated === !!on) return;
    this.seated = !!on;
    this.refresh();
  }

  setEnabled(on) {
    if (this.enabled === !!on) return;
    this.enabled = !!on;
    this.refresh();
  }

  refresh() {
    let busy = true;
    try {
      busy = !this.seated || !this.enabled || reactBarBusy(this.view, this.inst, this.root, document.activeElement);
    } catch { /* lieber aus als im Weg */ }
    if (this.el.hidden === busy) return;
    this.el.hidden = busy;
    if (!busy) {
      // sichtbar abgeblendet, solange die Schonfrist läuft
      this.shownAt = Date.now();
      this.el.classList.add('arming');
      clearTimeout(this.armTimer);
      this.armTimer = setTimeout(() => this.el.classList.remove('arming'), GRACE_MS);
    }
    document.body.classList.toggle('rx-on', !busy);
    this.measure();
  }

  measure() {
    document.body.style.setProperty('--rx-h', `${this.el.hidden ? 0 : this.el.offsetHeight}px`);
  }

  setOpen(open, remember = true) {
    this.open = open;
    this.el.classList.toggle('closed', !open);
    const t = this.el.querySelector('.rx-toggle');
    t.setAttribute('aria-expanded', String(open));
    t.setAttribute('aria-label', open ? 'Reaktionen einklappen' : 'Reaktionen ausklappen');
    if (remember) store.set('reactOpen', open ? '1' : '0');
    this.measure();
  }

  /** Gerade erst erschienen? Dann lag dort eben noch ein Knopf der Ansicht (Abschicken, Pad …) – Tipp ignorieren. */
  arming() {
    return Date.now() - this.shownAt < GRACE_MS;
  }

  fire(btn) {
    if (this.arming()) return;
    const now = Date.now();
    if (now < this.coolUntil) return this.nudge();
    const res = this.limiter.hit('me', now);
    if (!res.ok) return this.nudge();
    this.send({ type: 'react', r: btn.dataset.r });
    vibrate(12);
    btn.classList.remove('pop');
    void btn.offsetWidth;
    btn.classList.add('pop');
    this.cool(res.until - now);
  }

  nudge() {
    vibrate([20, 30, 20]);
    const c = this.el.querySelector('.rx-cool');
    c.classList.remove('shake');
    void c.offsetWidth;
    c.classList.add('shake');
  }

  /** Sperre anzeigen: kurze (Mindestabstand) dezent, lange (Abklingzeit) mit Füllbalken und Text. */
  cool(ms) {
    if (!(ms > 0)) return;
    const until = Date.now() + ms;
    if (until <= this.coolUntil) return;
    this.coolUntil = until;
    const long = ms > 1000;
    this.el.classList.add('cooling');
    this.el.classList.toggle('cool-long', long);
    const c = this.el.querySelector('.rx-cool');
    const bar = c.querySelector('i');
    c.hidden = false;
    bar.style.transition = 'none';
    bar.style.transform = 'scaleX(0)';
    void bar.offsetWidth;
    bar.style.transition = `transform ${ms}ms linear`;
    bar.style.transform = 'scaleX(1)';
    clearTimeout(this.coolTimer);
    this.coolTimer = setTimeout(() => {
      this.el.classList.remove('cooling', 'cool-long');
      c.hidden = true;
    }, ms);
  }
}
