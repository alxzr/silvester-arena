// Podest in 3D an der Ergebnisseite: öffnet die Fläche, hält sie über Neuaufbauten der Seite hinweg, führt die Schilder
// (gewöhnlicher Text aus screens.js) mit der Kamera mit und fällt sonst auf die flache Fassung zurück. Ohne three.js –
// das kommt erst mit view.js, und nur wenn das Gerät WebGL kann.
//
// Ablauf: wait (lädt, Bühne noch leer) → live (Kartons fallen) → still (fertiges Bild als gewöhnliche Leinwände, WebGL ist
// schon freigegeben; im Ergebnis liegt jede Figur auf einer eigenen, damit idle.js sie ab und zu rühren kann). flat heißt: zu spät, kein WebGL oder Kontext verloren – es gilt die 2D-Fassung.
import { avatarKey } from '../../shared/avatar-art.js';
import { endAt, labelAt } from './plan.js';
import { closeSurface, deadline, eco, noteLoss, noteSlow, openSurface, podiumQuality } from './support.js';

/** So viel Vorlauf bekommt der erste Karton, wenn 3D geladen wird. Ist die Bühne bei LATE nicht bereit, kommt sofort 2D. */
export const LEAD = 800;
export const LATE = LEAD + 330;
const SMOOTH_MS = 26; // im Schnitt länger je Bild: beim übernächsten Mal nur noch das fertige Bild

let current = null;
let module = null;
const load = () => {
  if (!module) module = import('./view.js').catch((e) => { module = null; throw e; });
  return module;
};
const visible = () => document.visibilityState !== 'hidden';

/** Beim Spielstart (Regelkarte): three.js schon holen, damit es beim Ergebnis bereitliegt. */
export function preloadPodium() {
  const quality = !module && podiumQuality();
  if (!quality) return;
  const probe = openSurface({ aa: false });
  if (!probe) return;
  closeSurface(probe);
  load().catch(() => {});
}

/**
 * Bühne für eine neue Ehrung öffnen. @param {unknown} id  woran die Ehrung wiederzuerkennen ist
 * @returns {Podium|null} null: 2D zeigen
 */
export function openPodium(id, { moving = false } = {}) {
  closePodium();
  const quality = podiumQuality();
  if (!quality || (moving && quality.still)) return null;
  const surface = openSurface(quality);
  if (!surface) return null;
  current = new Podium(id, quality, surface);
  return current;
}

/** Läuft oder steht die Bühne dieser Ehrung noch? (Neuaufbau der Seite) */
export function keptPodium(id) {
  if (current && current.id !== id) closePodium();
  return current && current.phase !== 'flat' ? current : null;
}

export function closePodium() {
  current?.close();
  current = null;
}

/** Für Tests und Fehlersuche. */
export const currentPodium = () => current;

class Podium {
  constructor(id, quality, surface) {
    Object.assign(this, { id, quality, surface, phase: 'wait', figures: [], hurry: false, view: null, raf: 0, job: 0, frames: 0 });
    this.t0 = performance.now();
    this.host = document.createElement('div');
    this.host.className = 'podium-3d';
    this.host.setAttribute('aria-hidden', 'true');
    this.lost = (e) => {
      e.preventDefault();
      noteLoss();
      this.flat('Grafikkontext verloren');
    };
  }

  get elapsed() {
    return performance.now() - this.t0;
  }

  /**
   * An die (neu aufgebaute) Seite hängen.
   * @param {HTMLElement} root bekommt die Klasse d3, solange 3D gilt @param {HTMLElement[]} labels Schild je Eintrag
   * @param {{order:object[], winnerAt:number, drumAt?:number, drum?:number, season:boolean, solo?:boolean, top:number, unit?:number, lively?:boolean, onFlat?:()=>void}} o
   *   order: Einträge mit place, win, at (ms) · top: so hoch darf die Krone (Bühnen-px)
   *   lively: Figuren im Endbild einzeln (figures)
   */
  mount(root, labels, o) {
    if (this.phase === 'flat') return;
    root.classList.add('d3');
    if (this.sign) this.host.classList.remove('fade'); // Neuaufbau blendet nicht noch einmal ein
    root.prepend(this.host);
    Object.assign(this, { root, labels, end: endAt(o.winnerAt), onFlat: o.onFlat, lively: !!o.lively });
    const strip = 50 * (o.unit ?? 1); // vor den Kartons ist noch ein Stück Bühne, darunter hängen die Schilder
    const frame = { cols: labels.map((l) => place(l, root)[0]), base: Math.min(...labels.map((l) => place(l, root)[1])) - strip, top: o.top, unit: o.unit ?? 1 };
    const scene = { order: o.order, frame, winnerAt: o.winnerAt, drumAt: o.drumAt ?? 0, drum: o.drum ?? 0, season: o.season, solo: !!o.solo };
    const sign = JSON.stringify([frame, o.season, o.order.map((e) => [e.id, e.place, avatarKey(e), e.avatar?.hat])]);
    const first = !this.sign;
    if (first || sign !== this.sign) {
      this.sign = sign;
      this.opts = scene;
      if (first) this.start();
      else this.rebuild();
    }
    this.moveLabels(this.phase === 'still' || this.quality.still || this.hurry ? Infinity : this.elapsed);
  }

  start() {
    this.late = setTimeout(() => {
      if (visible()) noteSlow();
      this.flat('nicht rechtzeitig bereit');
    }, deadline(LATE));
    this.build(this.surface, this.quality).then((ok) => {
      if (!ok) return;
      clearTimeout(this.late);
      this.phase = 'live';
      this.last = null;
      this.took = [];
      if (this.quality.still || this.hurry) return void this.finish({ fade: true });
      this.show([this.surface.canvas], true);
      this.frame();
    }, (e) => this.flat(e));
  }

  show(nodes, fade = false) {
    this.host.classList.toggle('fade', fade);
    this.host.replaceChildren(...nodes);
  }

  /** Gleich zum Endbild („Weiter“ mitten in der Bewegung). */
  skip() {
    if (this.hurry || !['wait', 'live'].includes(this.phase)) return;
    this.hurry = true;
    if (this.phase === 'live') {
      cancelAnimationFrame(this.raf);
      this.finish();
    } else if (this.labels) this.moveLabels(Infinity);
  }

  /** @returns {Promise<boolean>} false: inzwischen überholt */
  async build(surface, quality) {
    const job = ++this.job;
    surface.canvas.addEventListener('webglcontextlost', this.lost);
    const { PodiumView } = await load();
    const alive = () => job === this.job;
    if (!alive()) return false;
    this.view = new PodiumView({ surface, quality, ...this.opts });
    return await this.view.prepare(() => new Promise((next) => { requestAnimationFrame(() => next(alive())); })) && alive();
  }

  /** Anderes Gesicht, anderer Name, jemand weg: gleich das neue Endbild. Bis dahin bleibt das alte stehen. */
  rebuild() {
    clearTimeout(this.late);
    if (this.phase === 'live') this.freeze(this.elapsed);
    this.release();
    this.phase = 'still';
    this.quality = { ...this.quality, still: true };
    this.surface = openSurface(this.quality);
    if (!this.surface) return void this.flat('keine Grafikfläche');
    this.build(this.surface, this.quality).then((ok) => { if (ok) this.finish(); }, (e) => this.flat(e));
  }

  frame() {
    if (!this.root.isConnected) return void this.close(); // Seite ist weg, ohne dass uns jemand geschlossen hat
    const now = performance.now();
    if (this.last !== null && now - this.last < 250) this.took.push(now - this.last);
    this.last = now;
    const t = eco() ? Infinity : this.elapsed;
    if (t >= this.end) return void this.finish();
    try {
      this.view.draw(t);
    } catch (e) {
      return void this.flat(e);
    }
    this.frames++;
    this.moveLabels(t);
    this.raf = requestAnimationFrame(() => this.frame());
  }

  /** Letztes Bild: ab hier steht eine gewöhnliche Leinwand da, die Grafikfläche ist frei für das nächste Spiel. */
  finish({ fade = false } = {}) {
    if (this.took?.length > 30 && this.took.reduce((a, b) => a + b, 0) / this.took.length > SMOOTH_MS) noteSlow();
    try {
      if (this.lively) {
        const { base, figures } = this.view.layers(this.end);
        for (const c of figures) c.className = 'fig';
        this.show([base, ...figures], fade);
        this.figures = figures;
      } else this.freeze(this.end, fade);
    } catch (e) {
      return void this.flat(e);
    }
    this.feet = this.view.feet();
    this.phase = 'still';
    this.release();
    this.moveLabels(Infinity);
  }

  freeze(t, fade = false) {
    this.figures = [];
    this.view.draw(t);
    const c = document.createElement('canvas');
    this.view.copyTo(c);
    this.show([c], fade);
  }

  /** Schilder: erscheinen, wenn der Karton steht, und kleben an seinem Fuß, solange die Kamera fährt. */
  moveLabels(t) {
    const feet = this.phase === 'live' ? this.view.feet() : this.feet;
    this.labels.forEach((l, i) => {
      l.classList.toggle('in', t >= labelAt(this.opts.order[i].at));
      if (!feet) return;
      const [x, y, s] = feet[i];
      const { cols, base } = this.opts.frame;
      l.style.transform = `translate(${(x - cols[i]).toFixed(1)}px,${(y - base).toFixed(1)}px) scale(${s.toFixed(4)})`;
    });
  }

  release() {
    this.job++;
    cancelAnimationFrame(this.raf);
    const { surface, view } = this;
    this.surface = this.view = null;
    if (!surface) return;
    surface.canvas.removeEventListener('webglcontextlost', this.lost);
    try {
      if (view) view.dispose();
      else closeSurface(surface);
    } catch { /* Kontext ist schon weg */ }
  }

  /** Ab hier 2D. Die Animationen der flachen Fassung setzen dort ein, wo die Uhr gerade steht. */
  flat(why) {
    if (this.phase === 'flat' || this.phase === 'closed') return;
    globalThis.console?.warn('Podest: weiter in 2D –', why);
    clearTimeout(this.late);
    this.release();
    this.phase = 'flat';
    this.host.remove();
    this.root.classList.remove('d3');
    this.labels.forEach((l) => {
      l.style.transform = '';
      l.classList.remove('in');
    });
    this.figures = [];
    // Nur was jetzt erst sichtbar wird, fängt neu an – der Zettel daneben läuft auf seiner alten Uhr weiter
    for (const el of this.root.querySelectorAll('.podium, .solo-stage')) el.style.setProperty('--gone', `${Math.round(this.elapsed)}ms`);
    this.onFlat?.();
  }

  close() {
    if (this.phase === 'closed') return;
    clearTimeout(this.late);
    this.release();
    this.phase = 'closed';
    this.host.remove();
    for (const c of this.host.querySelectorAll('canvas')) c.width = c.height = 1;
  }
}

/** Mitte und Oberkante eines Elements in root, ungedreht und unverschoben. */
function place(el, root) {
  let [x, y] = [el.offsetWidth / 2, 0];
  for (let e = el; e && e !== root; e = e.offsetParent) {
    x += e.offsetLeft;
    y += e.offsetTop;
  }
  return [x, y];
}
