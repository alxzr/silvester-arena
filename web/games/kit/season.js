// Silvester-Inhalte in den Spielen: wie viel davon darf es heute sein?
// Der Spiel-Kontext liefert ctx.season (boolean) und ctx.seasonMode ('auto' | 'on' | 'off').
// Fehlt etwas (ältere Shell, Tests), gilt isSilvesterSeason() bzw. 'auto'.
import { isSilvesterSeason } from '../../tv/midnight.js';

/**
 * @typedef {{season:boolean, level:'season'|'auto'|'off', xmas:boolean}} SeasonInfo
 * level: 'season' = Saison oder Modus „An“ (mehrere Silvester-Inhalte),
 *        'auto'   = außerhalb der Saison (höchstens gelegentlich einer),
 *        'off'    = Modus „Aus“ außerhalb der Saison (keine Silvester-Inhalte und -Wörter).
 * xmas: Weihnachts-Inhalte erlaubt (Saison oder Dezember).
 */

/** @returns {SeasonInfo} */
export function seasonInfo(ctx, now = new Date()) {
  const season = typeof ctx?.season === 'boolean' ? ctx.season : isSilvesterSeason(now);
  const mode = ['auto', 'on', 'off'].includes(ctx?.seasonMode) ? ctx.seasonMode : 'auto';
  const level = season ? 'season' : mode === 'off' ? 'off' : 'auto';
  return { season, level, xmas: season || new Date(now).getMonth() === 11 };
}

/** Auch Aufrufer, die nur ein boolean kennen (true = Saison, false = 'auto'). */
export const levelOf = (season) => (season === true ? 'season' : season === false || season == null ? 'auto' : season);

/**
 * Wie viele Silvester-Inhalte in eine Partie kommen.
 * @param {'season'|'auto'|'off'|boolean} level
 * @param {number} inSeason Anzahl in der Saison
 * @param {number} chance Wahrscheinlichkeit für genau einen außerhalb der Saison
 */
export function silvesterQuota(level, inSeason, chance, rng = Math.random) {
  const l = levelOf(level);
  if (l === 'season') return inSeason;
  if (l === 'off') return 0;
  return rng() < chance ? 1 : 0;
}

/** Liste für den Modus vorfiltern: bei 'off' fliegen Silvester-Einträge raus, Weihnachten nur mit xmas. */
export function seasonPool(list, info, isSil = (x) => x.s, isXmas = (x) => x.xmas) {
  return list.filter((x) => (info.level !== 'off' || !isSil(x)) && (info.xmas || !isXmas(x)));
}
