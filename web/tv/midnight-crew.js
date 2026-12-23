// Mitternacht: Eure Figuren stehen links und rechts auf zwei Dächern vor der Skyline – beim Countdown schauen sie hoch,
// ab null jubeln sie mit Sektglas (geschaltet allein über #midnight.celebrate in tv.css).
//
// Reine Zugabe: Countdown, Feuerwerk und Text hängen an nichts von hier. show() und hide() werfen nie; gebaut wird
// außerhalb des Uhrtakts, ein Bild je Schritt. Klappt etwas nicht, verschwinden die Dächer und die Namen stehen wie
// früher unter der Jahreszahl (#midnight ohne .has-crew).
import { esc } from './dom.js';
import { avatarKey } from '../shared/avatar-art.js';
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

/** Erhobener Arm mit Sektglas: Ärmel in Spielerfarbe, Papphandschuh, Glas. Liegt vor der Figur. */
const arm = (color) => `<svg class="cr-arm" viewBox="0 -30 150 240" aria-hidden="true"><g fill="none" stroke-linecap="round" stroke-linejoin="round">
  <path d="M34 196L70 120" stroke="#1B1630" stroke-width="54"/><path d="M34 196L70 120" stroke="#FFF4DC" stroke-width="46"/>
  <path d="M34 196L70 120" stroke="#1B1630" stroke-width="37"/><path d="M34 196L70 120" stroke="${color}" stroke-width="27"/>
  <g transform="translate(78 112) rotate(12) scale(1.45) translate(-78 -112)" stroke="#1B1630" stroke-width="5">
    <path d="M62 14H94L89 66Q78 80 67 66Z" fill="#FFF4DC"/><path d="M64.5 34H91.5L88 63Q78 74 68 63Z" fill="#F2C14E" stroke="none"/>
    <path d="M78 76V122M64 124H92"/><path d="M62 14H94L89 66Q78 80 67 66Z"/>
  </g>
  <circle cx="75" cy="106" r="19" fill="#FFF4DC" stroke="#1B1630" stroke-width="5"/><path d="M64 100h20M65 110h19" stroke="#1B1630" stroke-width="4"/></g>
  <g fill="#fff"><circle cx="96" cy="26" r="3.5"/><circle cx="86" cy="42" r="3"/><circle cx="103" cy="10" r="2.6"/></g></svg>`;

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
        spot.innerHTML = `<div class="cr-fig" style="animation-delay:${(i * 0.37).toFixed(2)}s">${art}${standeeHtml(p, WIDTH, { mood: 'jubel', cls: 'cr-joy' })}${arm(p.color)}</div><div class="cr-name">${esc(p.name)}</div>`;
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
