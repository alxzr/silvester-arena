// Reaktionen am TV: Emoji-Blasen in Spielerfarbe mit kleinem Avatar steigen vom unteren Rand auf.
// Läuft neben der Spiel-Shell (auch während Pause und Regelkarte). Nur CSS transform/opacity,
// höchstens MAX_BUBBLES gleichzeitig – darüber verschwindet die älteste sofort.
import { ReactLimiter, reactionById } from '../core/reactions.js';
import { avatarHtml } from './avatar.js';
import { esc } from './dom.js';

export const MAX_BUBBLES = 8; // höchstens so viele gleichzeitig (ui-plan 6B: Deko begrenzt)
const LANES = 12; // Startpositionen über die Breite
// Nur die Randzonen (je drei Bahnen links und rechts): Fragen, Uhr, Antworten und QR in der Mitte bleiben frei
const EDGE_LANES = [0, 1, 2, 9, 10, 11];
const SOUND_GAP_MS = 160; // viele Reaktionen auf einmal → nicht jede klingt

export class ReactionHub {
  /**
   * @param {HTMLElement} parent  meist #app (1920×1080)
   * @param {{ sound?: {react?: (id:string)=>void}, now?: () => number, eco?: () => boolean }} o
   */
  constructor(parent, { sound = null, now = () => performance.now(), eco = () => false } = {}) {
    this.sound = sound;
    this.now = now;
    this.eco = eco;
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
    const lane = this.pickLane();
    const x = 110 + (lane + 0.2 + Math.random() * 0.6) * ((1920 - 220) / LANES);
    const el = document.createElement('div');
    el.className = 'react-bubble';
    el.style.cssText = `left:${Math.round(x)}px;--pc:${player.color};--drift:${Math.round((Math.random() - 0.5) * 160)}px;--tilt:${Math.round((Math.random() - 0.5) * 24)}deg`;
    el.innerHTML = `<span class="rb-emoji">${reaction.emoji}</span><span class="rb-who">${avatarHtml(player, 56, { festive: false })}</span><span class="rb-name">${esc(player.name)}</span>`;
    el.addEventListener('animationend', () => el.remove());
    this.layer.append(el);
  }

  /** Bahn wählen, die zuletzt nicht benutzt wurde (sonst steigen Blasen übereinander). */
  pickLane() {
    const free = EDGE_LANES.filter((i) => !this.recentLanes.includes(i));
    const lane = free[Math.floor(Math.random() * free.length)] ?? EDGE_LANES[0];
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
