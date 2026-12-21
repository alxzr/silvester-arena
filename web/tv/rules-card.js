// Regelkarte am TV (vor dem ersten Spiel einer Sorte und auf Wunsch der Spielleitung mitten im Spiel):
// links Emblem und Titel, rechts oben das Ziel, darunter So geht’s, Punkte und Sonderfälle (games/kit/howto.js),
// unten Start-Hinweis mit Fortschritt und Restzeit bzw. „Das Spiel wartet“.
import { badge } from '../shared/art.js';
import { icon } from '../shared/icons.js';
import { esc } from './dom.js';
import { howtoOf, howtoHtml } from '../games/kit/howto.js';

/** Regeltext ab so vielen Zeichen: Karte enger setzen (passt sonst nicht unter die Kopfleiste). */
export const RULES_DENSE_AT = 440;

/** Titel: lange Einzelwörter („Flunkerfakten“) kleiner setzen, statt sie mitten im Wort zu brechen. */
export function titleFit(title) {
  const longest = Math.max(...String(title).split(/[\s-]+/).map((w) => w.length));
  return longest >= 13 ? 'fit-s' : longest >= 11 ? 'fit-m' : '';
}

/**
 * Inhalt der Regelkarte (in ein .rules-card-Element).
 * @param {object} def  Spielmodul (howto(n))
 * @param {{n?:number, again?:boolean, leader?:{name:string}|null, ms?:number}} o
 *   n: Spielerzahl der Partie; again: mitten im Spiel (kein Zeitbalken, „Weiter“ statt „Los geht’s“);
 *   leader: Spielleitung (oder null); ms: Zeit bis zum Selbststart (erste Karte)
 */
export function rulesCardHtml(def, { n = 0, again = false, leader = null, ms = 30000 } = {}) {
  const [start, step] = again ? [0.2, 0.15] : [0.3, 0.45];
  const side = `<div class="rules-side">
        <div class="rules-icon">${badge(def.id)}</div>
        <h1 class="${titleFit(def.title)}">${esc(def.title)}</h1>
        <div class="rules-label stamp">Spielregeln</div>
      </div>
      <div class="rules-steps">${howtoHtml(howtoOf(def, n), { delay: { start, step }, denseAt: RULES_DENSE_AT })}</div>`;
  if (again) {
    return `<div class="rules-inner">
      ${side}
      <div class="rules-foot again">
        <span class="rf-ic">${icon('pause')}</span>
        <div class="rf-txt"><b>Das Spiel wartet</b>
          <span class="rules-hint">Weiter: ${leader ? `${esc(leader.name)} am Handy oder ` : ''}OK auf der Fernbedienung.</span></div>
      </div>
    </div>`;
  }
  return `<div class="rules-inner">
      ${side}
      <div class="rules-foot">
        <span class="rf-ic">${icon('megaphone')}</span>
        <div class="rf-txt"><b>${leader ? `${esc(leader.name)} startet am Handy` : 'Gleich geht’s los'}</b>
          <span class="rules-hint">„Los geht’s“ am Handy oder OK – sonst geht’s in <b class="rules-left tnum">${Math.round(ms / 1000)}</b> s von selbst los.</span></div>
        <div class="rules-bar"><div style="animation-duration:${ms}ms"></div></div>
      </div>
    </div>`;
}
