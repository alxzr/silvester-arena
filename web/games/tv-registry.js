// Alle Spiele der Sammlung (TV-Seite). Neues Spiel: Modul anlegen und hier eintragen.
//
// Ein Spielmodul exportiert:
//   id, title, icon, blurb, minPlayers, maxPlayers,
//   options: [{ key, label, choices: [{ value, label }], default }]
//   create(ctx) → { start(), onMessage(id,msg), syncPlayer(id), hasPlayer(id),
//                   onPlayerLeft?(id), onPlayerReturned?(id), pause?(), resume?(), destroy() }
//
// ctx: players, stage (DOM), options, send(id,data), sound, toast(html),
//      customWords(), isConnected(id), now(), after(ms,fn), every(ms,fn), loop(fn), finish(ranking|null)
// Optional: onSkip() (Spielleitung überspringt), onResume(), onPlayerLeft/Returned(id).
// Rundenspiele (Frage → Antworten → Auflösung): von games/kit/rounds.js erben.
//      ranking = [{ id, place, scoreLabel }]
import draw from './draw/tv.js';
import golf from './golf/tv.js';
import estimate from './estimate/tv.js';
import emoji from './emoji/tv.js';
import confess from './confess/tv.js';
import whowould from './whowould/tv.js';
import timing from './timing/tv.js';
import blei from './blei/tv.js';
import tiel from './tiel/tv.js';

export const GAMES = [golf, tiel, draw, estimate, emoji, confess, whowould, timing, blei];

export const gameById = (id) => GAMES.find((g) => g.id === id);
