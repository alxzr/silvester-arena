// Spielkarten: Art und grobe Dauer je Spiel – für die Spielkarte am Handy und das Plakat am TV.
// Die Dauer kommt aus der Angabe `duration` der Spieldefinition (web/games/*/tv.js), nicht aus Schätzung pro Abend:
//
//   duration: { rounds, round, time?, share?, player?, turns?, base? }
//     rounds  Zahl der Runden – Optionsschlüssel (z. B. 'rounds', 'holes') oder feste Zahl
//     round   Sekunden je Runde ohne Antwortzeit (Rundenintro, Auflösung …)
//     time    Optionsschlüssel der Antwort- bzw. Spielzeit in Sekunden (z. B. 'time')
//     share   typischer Anteil dieser Zeit, der wirklich vergeht (die meisten sind früher fertig), Standard 1
//     player  zusätzliche Sekunden je Runde und Person (Züge nacheinander, z. B. Minigolf)
//     turns   true = jede Runde einmal je Person (Malen & Raten, Bleigießen)
//     base    Sekunden einmalig dazu (Startzählen, Finale)

/** Spielarten (Schlüssel → Anzeige). */
export const KINDS = { quiz: 'Quiz', action: 'Action', skill: 'Geschick', creative: 'Kreativ', social: 'Gesellig' };

/** Gewählter Wert einer Option (sonst der Standard der Definition). */
function optionValue(def, options, key) {
  const o = (def.options ?? []).find((x) => x.key === key);
  const v = options?.[key];
  if (o && o.choices.some((c) => c.value === v)) return v;
  return o ? o.default : undefined;
}

/**
 * Grobe Dauer eines Spiels in Minuten (mindestens 1) – passend zu den gewählten Optionen.
 * @param {{options?: object[], duration?: object}} def Spieldefinition bzw. Spielkarte aus der Lobby-Ansicht
 * @param {object} [options] gewählte Optionen
 * @param {number} [players] Mitspielende (ohne Angabe 3)
 * @returns {number|null} null, wenn das Spiel keine Angabe hat
 */
export function gameMinutes(def, options = {}, players = 3) {
  const l = def?.duration;
  if (!l) return null;
  const n = Math.max(1, Math.min(4, Number(players) || 3));
  const num = (x) => (typeof x === 'string' ? Number(optionValue(def, options, x)) : Number(x)) || 0;
  const rounds = num(l.rounds ?? 1) * (l.turns ? n : 1);
  const perRound = (l.round ?? 0) + (l.player ?? 0) * n + (l.time ? num(l.time) * (l.share ?? 1) : 0);
  const secs = (l.base ?? 0) + rounds * perRound;
  return Math.max(1, Math.round(secs / 60));
}

/** Kurzzeile der Spielkarte: „1–4 Leute · Quiz · ca. 8 Min“ (Teile ohne Angabe fallen weg; wie das TV-Plakat). */
export function gameFacts(def, options = {}, players = 3) {
  const who = def.minPlayers === def.maxPlayers ? `${def.minPlayers} Leute` : `${def.minPlayers}–${def.maxPlayers} Leute`;
  const min = gameMinutes(def, options, players);
  return [who, KINDS[def.kind] ?? '', min ? `ca. ${min} Min` : ''].filter(Boolean).join(' · ');
}

/**
 * Optionen auf gültige Werte der Definition beschränken (unbekannte Schlüssel und Werte fallen weg).
 * @returns {object} nur gültige, vom Standard abweichende oder ausdrücklich gewählte Werte
 */
export function cleanOptions(def, options) {
  const out = {};
  if (!def || !options || typeof options !== 'object') return out;
  for (const o of def.options ?? []) {
    if (o.choices.some((c) => c.value === options[o.key])) out[o.key] = options[o.key];
  }
  return out;
}
