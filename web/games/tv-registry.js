// Alle Spiele der Sammlung (TV-Seite). Neues Spiel: Modul anlegen und hier eintragen.
//
// Ein Spielmodul exportiert:
//   id, title, blurb, minPlayers, maxPlayers,
//   (Emblem und Akzentfarbe kommen über die id: badge(id) in shared/art.js, --g-<id> in shared/theme.css)
//   options: [{ key, label, choices: [{ value, label }], default }]
//   create(ctx) → { start(), onMessage(id,msg), syncPlayer(id), hasPlayer(id),
//                   onPlayerLeft?(id), onPlayerReturned?(id), pause?(), resume?(), destroy() }
//
// ctx: players, stage (DOM), options, send(id,data), sound, toast(html),
//      customWords(), isConnected(id), now(), after(ms,fn), every(ms,fn), loop(fn), finish(ranking|null)
// Optional: onSkip() (Spielleitung überspringt), onResume(), onPlayerLeft/Returned(id).
// Optional: mood ('think' | 'action' | 'groove' | 'calm' | 'none') = Grundstimmung der Musik;
//      zur Laufzeit ctx.sound.mood?.(name) und ctx.sound.tension?.(true|false).
// Rundenspiele (Frage → Antworten → Auflösung): von games/kit/rounds.js erben.
//      ranking = [{ id, place, scoreLabel, score? }]  (score: optionale vergleichbare Zahl → Rekorde in der Ruhmeshalle)
import draw from './draw/tv.js';
import golf from './golf/tv.js';
import estimate from './estimate/tv.js';
import emoji from './emoji/tv.js';
import confess from './confess/tv.js';
import whowould from './whowould/tv.js';
import timing from './timing/tv.js';
import blei from './blei/tv.js';
import tiel from './tiel/tv.js';
import kork from './kork/tv.js';
import fib from './fib/tv.js';
import slk from './slk/tv.js';

export const GAMES = [golf, tiel, kork, draw, estimate, emoji, fib, confess, whowould, timing, blei, slk];

export const gameById = (id) => GAMES.find((g) => g.id === id);
