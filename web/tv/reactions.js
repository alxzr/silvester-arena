// Reaktionen am TV: Emoji-Blasen in Spielerfarbe mit kleinem Avatar steigen vom unteren Rand auf.
// Läuft neben der Spiel-Shell (auch während Pause und Regelkarte). Nur CSS transform/opacity,
// höchstens MAX_BUBBLES gleichzeitig – darüber verschwindet die älteste sofort.
import { ReactLimiter, reactionById } from '../core/reactions.js';
import { avatarHtml } from './avatar.js';
import { esc } from './dom.js';

export const MAX_BUBBLES = 8; // höchstens so viele gleichzeitig (ui-plan 6B: Deko begrenzt)
const LANES = 12; // Startpositionen über die Breite
// Nur die Randzonen (je drei Bahnen links und rechts): Fragen, Uhr und Antworten in der Mitte bleiben frei;
// in der Lobby fallen zudem die Bahnen über dem QR-Zettel weg (avoid)
const EDGE_LANES = [0, 1, 2, 9, 10, 11];
const SOUND_GAP_MS = 160; // viele Reaktionen auf einmal → nicht jede klingt
const LANE_W = (1920 - 220) / LANES;
const HALF_W = 115; // halbe Blasenbreite samt Namensschild (max. 230 px)
const LIFE_MS = 4000; // länger als jede Animation: Blase geht auch weg, wenn keine Animation läuft

/** x-Spanne (1920er Koordinaten), die eine Blase dieser Bahn überdecken kann. */
export function laneSpan(lane) {
  return { left: 110 + (lane + 0.2) * LANE_W - HALF_W, right: 110 + (lane + 0.8) * LANE_W + HALF_W };
}

/** Randbahnen, deren Blasen keine der freizuhaltenden Spannen ({left, right}) berühren; nie leer. */
export function clearLanes(keep = []) {
  const ok = EDGE_LANES.filter((i) => {
    const s = laneSpan(i);
    return !keep.some((k) => s.left < k.right && k.left < s.right);
  });
  return ok.length ? ok : EDGE_LANES;
}

export class ReactionHub {
  /**
   * @param {HTMLElement} parent  meist #app (1920×1080)
   * @param {{ sound?: {react?: (id:string)=>void}, now?: () => number, eco?: () => boolean, avoid?: () => Iterable<Element> }} o
   *   avoid: Elemente, über die keine Blase steigen soll (Lobby: QR-Zettel)
   */
  constructor(parent, { sound = null, now = () => performance.now(), eco = () => false, avoid = () => [] } = {}) {
    this.sound = sound;
    this.now = now;
    this.eco = eco;
    this.avoid = avoid;
    this.limiter = new ReactLimiter();
    this.recentLanes = [];
    this.lastSound = -Infinity;
    this.layer = null;
    if (parent && typeof document !== 'undefined') {
      this.layer = document.createElement('div');
      this.layer.id = 'reactions';
      this.layer.setAttribute('aria-hidden', 'true');
      parent.append(this.layer);
    }
  }

  /**
   * Reaktion eines Platzes annehmen (oder drosseln).
   * @returns {{ok:boolean, until:number, reaction?:object}} until = Ende der Sperre (gleiche Uhr wie now())
   */
  react(seat, id, player) {
    const reaction = reactionById(id);
    if (!reaction || !player) return { ok: false, until: 0 };
    const res = this.limiter.hit(seat, this.now());
    if (!res.ok) return res;
    this.bubble(reaction, player);
    const t = this.now();
    if (t - this.lastSound >= SOUND_GAP_MS) {
      this.lastSound = t;
      try { this.sound?.react?.(reaction.id); } catch { /* Ton ist Nebensache */ }
    }
    return { ...res, reaction };
  }

  bubble(reaction, player) {
    if (!this.layer) return;
    const max = this.eco() ? MAX_BUBBLES / 2 : MAX_BUBBLES;
    while (this.layer.childElementCount >= max) this.layer.firstElementChild.remove();
    const lane = this.pickLane(clearLanes(this.keepClear()));
    const x = 110 + (lane + 0.2 + Math.random() * 0.6) * LANE_W;
    const el = document.createElement('div');
    el.className = 'react-bubble';
    el.style.cssText = `left:${Math.round(x)}px;--pc:${player.color};--drift:${Math.round((Math.random() - 0.5) * 160)}px;--tilt:${Math.round((Math.random() - 0.5) * 24)}deg`;
    el.innerHTML = `<span class="rb-emoji">${reaction.emoji}</span><span class="rb-who">${avatarHtml(player, 56, { festive: false })}</span><span class="rb-name">${esc(player.name)}</span>`;
    el.addEventListener('animationend', () => el.remove());
    setTimeout(() => el.remove(), LIFE_MS); // ohne Animation (abgeschaltet, Hintergrund) feuert animationend nie
    this.layer.append(el);
  }

  /** x-Spannen der freizuhaltenden Elemente, umgerechnet auf die 1920er Bühne (#app ist skaliert). */
  keepClear() {
    const box = this.layer.getBoundingClientRect();
    if (!box.width) return [];
    const k = 1920 / box.width;
    const out = [];
    for (const el of this.avoid() ?? []) {
      const r = el.getBoundingClientRect();
      if (r.width) out.push({ left: (r.left - box.left) * k, right: (r.right - box.left) * k });
    }
    return out;
  }

  /** Bahn wählen, die zuletzt nicht benutzt wurde (sonst steigen Blasen übereinander). */
  pickLane(lanes = EDGE_LANES) {
    let free = lanes.filter((i) => !this.recentLanes.includes(i));
    // wenige erlaubte Bahnen (Lobby): wenigstens nicht dieselbe wie eben
    if (!free.length) free = lanes.filter((i) => i !== this.recentLanes[this.recentLanes.length - 1]);
    if (!free.length) free = lanes;
    const lane = free[Math.floor(Math.random() * free.length)];
    this.recentLanes.push(lane);
    if (this.recentLanes.length > 3) this.recentLanes.shift();
    return lane;
  }

  get count() {
    return this.layer?.childElementCount ?? 0;
  }

  clear() {
    if (this.layer) this.layer.textContent = '';
  }

  forget(seat) {
    this.limiter.forget(seat);
  }
}
