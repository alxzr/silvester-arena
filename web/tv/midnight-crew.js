// Mitternacht: Eure Figuren stehen links und rechts auf zwei Dächern vor der Skyline – beim Countdown schauen sie hoch,
// ab null jubeln sie mit Sektglas (geschaltet allein über #midnight.celebrate in tv.css).
//
// Reine Zugabe: Countdown, Feuerwerk und Text hängen an nichts von hier. show() und hide() werfen nie; gebaut wird
// außerhalb des Uhrtakts, ein Bild je Schritt. Klappt etwas nicht, verschwinden die Dächer und die Namen stehen wie
// früher unter der Jahreszahl (#midnight ohne .has-crew).
import { esc } from './dom.js';
import { avatarKey, figureOf, isDrawn } from '../shared/avatar-art.js';
import { standeeHtml } from './standee.js';

const WIDTH = 270; // Breite einer Figur (px); die Mitte des Bildes bleibt frei für Zahl, Ring und Jahreszahl
/** Standplätze (Mitte, px) je Personenzahl; bei ungerader Zahl füllt der Sektkühler die Lücke. */
export const ROOF_PLACES = [
  { at: [], prop: null },
  { at: [470], prop: 1450 },
  { at: [470, 1450], prop: null },
  { at: [205, 490, 1430], prop: 1715 },
  { at: [205, 490, 1430, 1715], prop: null },
];

/**
 * Arm mit Sektglas im Maß der Figuren (web/shared/figures.js, FRAMES.cutout: 200er-Feld, unten bei 197).
 * from = wo er an der Figur ansetzt, to = Hand. Ohne Pulli sitzt der Ansatz am Körper selbst.
 */
const ARM = { from: [158, 176], to: [200, 116] };
const ARMS = {
  oktopus: { from: [178, 164], to: [202, 108] }, // am äußeren Fangarm
  geist: { from: [146, 152], to: [200, 108] },
  kaktus: { from: [178, 108], to: [186, 62] }, // am eigenen Arm
  avocado: { from: [150, 162], to: [202, 114] },
  toast: { from: [144, 152], to: [200, 108] },
  pizza: { from: [137, 110], to: [192, 92] },
  ananas: { from: [144, 146], to: [200, 104] },
  gemalt: { from: [150, 110], to: [204, 88] }, // runde Scheibe am Stiel
};

/**
 * Ärmel in Spielerfarbe, Papphandschuh und Glas als ein ausgeschnittenes Stück: Die gemeinsame Kontur (back) liegt hinter
 * der Figur und geht in deren Cremerand über, das Bunte (front) davor.
 */
export function arm(p) {
  const { from: [x, y], to: [hx, hy] } = isDrawn(p) ? ARMS.gemalt : ARMS[figureOf(p).id] ?? ARM;
  const sleeve = `M${x} ${y}Q${(x + hx) / 2 + 14} ${(y + hy) / 2 + 12} ${hx} ${hy}`;
  const bowl = 'M-17 -92H17L12 -46Q0 -32 -12 -46Z';
  const stem = 'M0 -38V0';
  const held = (inner) => `<g transform="translate(${hx} ${hy}) rotate(12)">${inner}</g>`;
  const contour = (color, extra) => `<g stroke="${color}" fill="${color}"><path d="${sleeve}" fill="none" stroke-width="${32 + extra}"/>${held(`<path d="${bowl}" stroke-width="${5 + extra}"/><path d="${stem}" stroke-width="${13 + extra}"/><circle r="17" stroke-width="${5 + extra}"/>`)}</g>`;
  const svg = (inner) => `<svg class="cr-arm" viewBox="-14 -64 270 261" style="transform-origin:${(((x + 14) / 270) * 100).toFixed(1)}% ${(((y + 64) / 261) * 100).toFixed(1)}%" aria-hidden="true"><g stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`;
  return {
    back: svg(contour('#1B1630', 26) + contour('#FFF4DC', 17)),
    front: svg(`<path d="${sleeve}" fill="none" stroke="#1B1630" stroke-width="32"/><path d="${sleeve}" fill="none" stroke="${p.color}" stroke-width="22"/>${held(`
      <path d="${stem}" stroke="#1B1630" stroke-width="13"/><path d="${stem}" stroke="#FFF4DC" stroke-width="5"/>
      <path d="${bowl}" fill="#FFF4DC"/><path d="M-14.5 -72H14.5L11.5 -47Q0 -34 -11.5 -47Z" fill="#F2C14E"/>
      <g fill="#fff"><circle cx="5" cy="-62" r="2.4"/><circle cx="-4" cy="-54" r="2"/><circle cx="1" cy="-46" r="1.8"/></g>
      <path d="${bowl}" fill="none" stroke="#1B1630" stroke-width="5"/>
      <circle r="17" fill="#FFF4DC" stroke="#1B1630" stroke-width="5"/><path d="M-9 -5H9M-8 5H9" stroke="#1B1630" stroke-width="4"/>`)}`),
  };
}

const bucket = `<svg class="cr-prop" viewBox="0 0 200 250" aria-hidden="true"><g stroke-linejoin="round" stroke-linecap="round">
  <g fill="#FFF4DC" stroke="#FFF4DC" stroke-width="30"><path d="M40 130H160L146 246H54Z"/><path d="M88 130L74 72L82 24H106L112 70L130 130Z"/></g>
  <g stroke="#1B1630" stroke-width="6"><path d="M80 150L74 76Q84 62 84 24H108Q108 62 122 74L132 150Z" fill="#2F7D55"/><path d="M83 24H109L111 52H82Z" fill="#F2C14E"/>
  <path d="M77 92L124 90L127 122L80 124Z" fill="#FFF4DC"/><path d="M40 132H160L146 246H54Z" fill="#AEB6DC"/><path d="M32 122H168V144H32Z" fill="#D5DAF2"/><path d="M66 164L72 226" fill="none" stroke="#fff"/></g></g></svg>`;

const roof = (side) => `<div class="cr-roof ${side}"><i></i><i></i><i></i></div>`;

export class MidnightCrew {
  /**
   * @param {HTMLElement} host #midnight @param {HTMLElement} before davor einhängen (der Text bleibt obenauf)
   * @param {(err:unknown)=>void} [onError]
   */
  constructor(host, before, onError = () => {}) {
    this.host = host;
    this.before = before;
    this.onError = onError;
    this.el = null;
    this.key = null;
    this.run = 0; // laufender Aufbau; ein neuer oder hide() überholt den alten
  }

  /** Figuren hinstellen bzw. auf den neuesten Stand bringen. Darf beliebig oft kommen; ohne Änderung passiert nichts. */
  show(players) {
    this.guard(() => {
      const list = players.slice(0, ROOF_PLACES.length - 1).map((p) => ({ ...p }));
      const key = list.map((p) => `${p.id}|${p.name}|${avatarKey(p)}`).join('\n');
      if (key === this.key) return;
      this.key = key;
      this.build(list, ++this.run);
    });
  }

  hide() {
    this.guard(() => this.clear());
  }

  clear() {
    this.run++;
    this.key = null;
    this.host.classList.remove('has-crew');
    this.el?.remove();
    this.el = null;
  }

  /** Neben dem Bild aufbauen – je Schritt eine Figur in einer Stimmung – und erst fertig einsetzen. */
  build(list, run) {
    const { at, prop } = ROOF_PLACES[list.length];
    const box = document.createElement('div');
    box.className = 'crew';
    const steps = [() => { if (list.length) box.innerHTML = roof('l') + roof('r') + (prop ? `<div class="cr-spot" style="left:${prop}px">${bucket}</div>` : ''); }];
    list.forEach((p, i) => {
      let art = '';
      steps.push(() => { art = standeeHtml(p, WIDTH, { mood: 'dran', cls: 'cr-up' }); });
      steps.push(() => {
        const spot = document.createElement('div');
        spot.className = 'cr-spot';
        spot.style.left = `${at[i]}px`;
        const { back, front } = arm(p);
        spot.innerHTML = `<div class="cr-fig" style="animation-delay:${(i * 0.37).toFixed(2)}s">${back}${art}${standeeHtml(p, WIDTH, { mood: 'jubel', cls: 'cr-joy' })}${front}</div><div class="cr-name">${esc(p.name)}</div>`;
        box.append(spot);
      });
    });
    steps.push(() => {
      this.el?.remove();
      this.el = box;
      this.host.insertBefore(box, this.before);
      this.host.classList.toggle('has-crew', list.length > 0);
    });
    const next = () => this.guard(() => {
      if (run !== this.run) return;
      steps.shift()();
      if (steps.length) setTimeout(next, 30);
    });
    setTimeout(next, 0);
  }

  guard(fn) {
    try {
      fn();
    } catch (err) {
      try { this.clear(); } catch { /* dann bleibt eben stehen, was steht */ }
      try { this.onError(err); } catch { /* egal */ }
    }
  }
}
