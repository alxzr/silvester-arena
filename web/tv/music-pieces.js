// Musikstücke der Arena als kompakte Notendaten (Schreibweise: siehe sequencer.js).
// Alles eigene Kompositionen; nur nach Mitternacht klingt das gemeinfreie „Auld Lang Syne“ an.
// Ein Takt = 16 Sechzehntel. Jede Spur eines Stücks muss gleich lang sein (prüft ein Unit-Test).
// `key` (z. B. 'f major', 'a minor', 'chromatic') ist die notierte Tonart; ein Unit-Test prüft, dass alle
// Töne in die Tonart passen und Melodietöne auf betonten Zählzeiten Akkordtöne oder Durchgänge sind.

const rep = (s, n) => Array(n).fill(s).join(' | ');
const rest = (bars) => `-/${bars * 16}`;

/**
 * Lobby: entspannt, festlich, F-Dur, 24 Takte (≈ 63 s) – nervt auch nach 10 Minuten nicht.
 * Teil A (8 Takte) nur Begleitung, A' dieselbe Harmonik mit Glockenmelodie, Teil B eine eigene
 * Akkordfolge (B♭ – C7 – Am7 – Dm7 – Gm7 – C7 – F – C7) mit ruhigerer, absteigender Melodie.
 */
const lobbyChords = ['f3+a3+c4+e4', 'd3+f3+a3+c4', 'g3+bb3+d4+f4', 'g3+bb3+c4+e4', 'f3+a3+c4+e4', 'e3+a3+c4+g4', 'f3+bb3+d4+a4', 'g3+bb3+c4+e4'];
const lobbyArp = [['f4', 'a4', 'c5', 'e5'], ['d4', 'f4', 'a4', 'c5'], ['g4', 'bb4', 'd5', 'f5'], ['g4', 'bb4', 'c5', 'e5'], ['f4', 'a4', 'c5', 'e5'], ['e4', 'a4', 'c5', 'g5'], ['f4', 'bb4', 'd5', 'a5'], ['e4', 'g4', 'bb4', 'c5']];
const lobbyBass = ['f2/6 c3/2 f3/4 c3/4', 'd2/6 a2/2 d3/4 a2/4', 'g2/6 d3/2 g2/4 d3/4', 'c2/6 g2/2 c3/4 bb2/4', 'f2/6 c3/2 f3/4 c3/4', 'a1/6 e2/2 a2/4 e2/4', 'bb1/6 f2/2 bb2/4 f2/4', 'c2/6 g2/2 c3/4 e2/4'];
const lobbyChordsB = ['f3+bb3+d4+a4', 'g3+bb3+c4+e4', 'e3+a3+c4+g4', 'd3+f3+a3+c4', 'g3+bb3+d4+f4', 'g3+bb3+c4+e4', 'f3+a3+c4+e4', 'g3+bb3+c4+e4'];
const lobbyArpB = [['f4', 'a4', 'bb4', 'd5'], ['e4', 'g4', 'bb4', 'c5'], ['e4', 'g4', 'a4', 'c5'], ['d4', 'f4', 'a4', 'c5'], ['d4', 'f4', 'g4', 'bb4'], ['e4', 'g4', 'bb4', 'c5'], ['f4', 'a4', 'c5', 'e5'], ['e4', 'g4', 'bb4', 'c5']];
const lobbyBassB = ['bb1/6 f2/2 bb2/4 f2/4', 'c2/6 g2/2 c3/4 g2/4', 'a1/6 e2/2 a2/4 e2/4', 'd2/6 a2/2 d3/4 a2/4', 'g2/6 d3/2 g2/4 d3/4', 'c2/6 g2/2 c3/4 bb2/4', 'f2/6 c3/2 f3/4 c3/4', 'c2/6 g2/2 c3/4 e2/4'];
const arp = ([a, b, c, d]) => `${a}/2 ${c} ${b} ${d} - ${c} ${b}/4`;
const lobby = {
  id: 'lobby',
  key: 'f major',
  bpm: 92,
  gain: 0.9,
  tracks: [
    { voice: 'pad', gain: 0.6, notes: [...lobbyChords, ...lobbyChords, ...lobbyChordsB].map((c) => `${c}/16`).join(' | ') },
    { voice: 'bass', notes: [...lobbyBass, ...lobbyBass, ...lobbyBassB].join(' | ') },
    { voice: 'pluck', gain: 0.7, notes: [...lobbyArp, ...lobbyArp, ...lobbyArpB].map(arp).join(' | ') },
    {
      voice: 'bell', gain: 0.8,
      notes: `${rest(8)} | c5/4 a4/2 c5/2 f5/6 e5/2 | d5/4 c5/2 a4/2 -/8 | bb4/4 d5/2 f5/2 g5/6 f5/2 | e5/8 -/4 g4/4
        | a4/4 c5/2 f5/2 a5/6 g5/2 | e5/4 g5/2 e5/2 c5/8 | d5/4 f5/2 a5/2 g5/4 f5/4 | e5/4 d5/2 bb4/2 c5/8
        | d5/6 c5/2 bb4/4 a4/4 | g4/6 a4/2 bb4/4 c5/4 | c5/6 d5/2 e5/8 | f5/6 e5/2 d5/4 a4/4
        | bb4/6 c5/2 d5/4 f5/4 | e5/6 d5/2 c5/4 bb4/4 | a4/4 c5/4 f5/4 e5/4 | g5/8 e5/4 -/4`,
    },
    { voice: 'drums', gain: 0.8, drums: `${rep('..t...t...t...t.', 2)} | ${rep('k...t.h.k...t.h.', 13)} | k...t.h.k.k.t.hh | ${rep('k...t.h.k...t.h.', 7)} | k...t.h.k.k.t.hh` },
  ],
};

/** Spielregeln: kurzer Jingle (2 Takte), danach ein ruhiges Klangbett in B-Dur, das bis zum Spielstart läuft. */
const intro = {
  id: 'intro',
  key: 'bb major',
  bpm: 120,
  loopStart: 32,
  tracks: [
    { voice: 'brass', notes: 'bb3+d4+f4/2 -/2 bb3+d4+f4/2 eb4+g4+bb4/2 f4+bb4+d5/8 | c4+f4+a4/8 bb3+d4+f4/8 | -/64' },
    { voice: 'lead', notes: 'f5/2 -/2 f5/2 g5/2 bb5/8 | a5/2 g5/2 f5/2 d5/2 f5/8 | -/64' },
    { voice: 'bass', notes: 'bb1/2 -/2 bb1/2 eb2/2 f2/8 | f2/8 bb1/8 | bb1/16 | g1/16 | eb2/16 | f2/16' },
    { voice: 'pad', gain: 0.7, notes: '-/32 | bb3+d4+f4/16 | g3+bb3+d4/16 | g3+bb3+eb4/16 | a3+c4+f4/16' },
    { voice: 'pluck', gain: 0.45, notes: '-/32 | bb4/4 d5 f5 d5 | g4 bb4 d5 bb4 | eb5 g4 bb4 g4 | f4 a4 c5 a4' },
    { voice: 'drums', drums: 'k...k.k.S.h.h.h. | k.h.s.h.k.h.S... | t.......t....... | t.......t....... | t.......t....... | t.......t...t...' },
  ],
};

/** Denken: ruhig, schwebend, a-Moll – für Rätsel- und Schätzspiele. */
const think = {
  id: 'think',
  key: 'a minor',
  bpm: 76,
  gain: 0.98,
  tracks: [
    { voice: 'pad', gain: 0.7, notes: 'a3+c4+e4+g4/16 | f3+a3+c4+e4/16 | g3+c4+e4+b4/16 | g3+b3+d4+e4/16 | a3+c4+e4+g4/16 | f3+a3+c4+e4/16 | d3+f3+a3+c4/16 | e3+a3+b3/8 e3+g#3+b3/8' },
    { voice: 'bass', gain: 0.8, notes: 'a2/16 | f2/16 | c3/16 | g2/16 | a2/16 | f2/16 | d3/16 | e2/16' },
    { voice: 'pluck', gain: 0.65, notes: 'a4/4 e5/2 c5/6 g4/4 | f4/4 c5/2 a4/6 e5/4 | e4/4 g4/2 c5/6 b4/4 | d4/4 g4/2 b4/6 e5/4 | a4/4 e5/2 c5/6 g4/4 | f4/4 c5/2 a4/6 e5/4 | d4/4 a4/2 f4/6 c5/4 | e4/4 b4/2 g#4/6 b4/4' },
    { voice: 'lead', gain: 0.85, notes: `${rest(4)} | c5/8 b4/4 a4/4 | c5/8 e5/8 | d5/8 c5/4 a4/4 | b4/16` },
    { voice: 'drums', gain: 0.6, drums: rep('t.......t...t...', 8) },
  ],
};

/** Action (Haubenalarm): treibend, d-Moll, 128 BPM. */
const actChord = { d: 'd4+f4+a4', bb: 'd4+f4+bb4', f: 'c4+f4+a4', c: 'c4+e4+g4' };
const actBar = (r1, r2) => `${r1}/2 ${r1} ${r2} ${r1} ${r1} ${r1} ${r2} ${r1}`;
const actStab = (c) => `-/2 ${c} - ${c} - ${c} ${c} ${c}`;
const action = {
  id: 'action',
  key: 'd minor',
  bpm: 128,
  gain: 0.79,
  tracks: [
    { voice: 'bass', notes: rep([actBar('d2', 'd3'), actBar('bb1', 'bb2'), actBar('f2', 'f3'), actBar('c2', 'c3')].join(' | '), 2) },
    { voice: 'pluck', gain: 0.6, notes: rep([actStab(actChord.d), actStab(actChord.bb), actStab(actChord.f), actStab(actChord.c)].join(' | '), 2) },
    { voice: 'lead', gain: 0.8, notes: `${rest(4)} | a4/2 d5/2 f5/2 a5/4 g5/2 f5/2 e5/2 | f5/4 d5/4 -/4 bb4/2 c5/2 | c5/2 f5/2 a5/2 c6/4 bb5/2 a5/2 g5/2 | e5/6 g5/2 e5/4 c5/4` },
    { voice: 'drums', drums: `${rep('k.h.s.h.k.hks.h.', 7)} | k.h.s.h.k.h.s.ss` },
  ],
};

/** Dezenter Groove (Minigolf): G-Dur, 100 BPM, ohne Snare. */
const groove = {
  id: 'groove',
  key: 'g major',
  bpm: 100,
  gain: 1.17,
  tracks: [
    { voice: 'bass', gain: 0.6, notes: rep('g2/6 g2/2 -/4 d2/4 | e2/6 e2/2 -/4 b1/4 | c2/6 c3/2 -/4 g1/4 | d2/6 d2/2 -/4 a1/4', 2) },
    { voice: 'pluck', gain: 1, notes: rep('-/2 g4+b4+d5/2 - g4+b4+d5 - g4+b4+d5 - g4+b4+d5 | - g4+b4+e5 - g4+b4+e5 - g4+b4+e5 - g4+b4+e5 | - g4+c5+e5 - g4+c5+e5 - g4+c5+e5 - g4+c5+e5 | - f#4+a4+d5 - f#4+a4+d5 - f#4+a4+d5 - f#4+a4+d5', 2) },
    { voice: 'bell', gain: 0.7, notes: `${rest(4)} | d5/4 b4/2 d5/2 g5/8 | e5/4 g5/4 b4/8 | c5/4 e5/2 g5/2 c6/4 b5/4 | a5/12 -/4` },
    { voice: 'drums', gain: 0.7, drums: rep('k...h.t.k.t.h...', 8) },
  ],
};

/** Spannung (letzte 10 Sekunden): chromatisch steigend über pochendem Bass. */
const tension = {
  id: 'tension',
  key: 'chromatic',
  bpm: 150,
  gain: 0.78,
  tracks: [
    { voice: 'bass', gain: 0.7, notes: 'e2/2 e2 e2 e2 e2 e2 e2 e2 | f2 f2 f2 f2 f2 f2 f2 f2 | f#2 f#2 f#2 f#2 f#2 f#2 f#2 f#2 | g2 g2 g2 g2 g2 g2 a2 b2' },
    { voice: 'pad', gain: 0.8, notes: 'e3+b3+e4/16 | f3+c4+f4/16 | f#3+c#4+f#4/16 | g3+d4+g4/16' },
    { voice: 'pluck', gain: 0.75, notes: 'e5/2 b4 e5 b4 e5 b4 e5 b4 | f5 c5 f5 c5 f5 c5 f5 c5 | f#5 c#5 f#5 c#5 f#5 c#5 f#5 c#5 | g5 d5 g5 d5 a5 e5 b5 f#5' },
    { voice: 'drums', drums: 'k.hhk.hhk.hhk.hh | k.hhk.hhk.hhk.hh | k.hhk.hhk.hhk.hh | k.hhk.hhK.rrrrrr' },
  ],
};

/** Ergebnis-Tusch – danach weiter mit der Lobbymusik. */
const tusch = {
  id: 'tusch',
  key: 'c major',
  bpm: 120,
  loop: false,
  next: 'lobby',
  gain: 0.77,
  tracks: [
    { voice: 'brass', notes: 'g4+c5+e5/1 -/1 g4+c5+e5/1 -/1 g4+c5+e5/2 a4+d5+f5/2 b4+d5+g5/8 | c5+e5+g5+c6/12 -/4' },
    { voice: 'bass', notes: 'c2/1 -/1 c2/1 -/1 c2/2 d2/2 g1/8 | c2/12 -/4' },
    { voice: 'drums', drums: 'S.S.S.S.r.r.rrrr | X...............' },
  ],
};

/** Siegerehrung, vor dem Sieg: leiser Trommelwirbel über einem schwebenden Akkord. */
const podium = {
  id: 'podium',
  key: 'c major',
  bpm: 100,
  gain: 1.61,
  tracks: [
    { voice: 'pad', notes: 'c4+f4+g4+c5/16 | d4+f4+a4+d5/16' },
    { voice: 'bass', gain: 0.4, notes: 'c2/16 | c2/16' },
    { voice: 'drums', gain: 0.9, drums: 'Krrrrrrrrrrrrrrr | Krrrrrrrrrrrrrrr' },
  ],
};

/** Siegerehrungs-Fanfare – danach Lobbymusik. */
const fanfare = {
  id: 'fanfare',
  key: 'c major',
  bpm: 112,
  loop: false,
  next: 'lobby',
  gain: 0.81,
  tracks: [
    { voice: 'brass', notes: 'g4/2 g4/1 g4/1 c5/4 e5/4 g5/4 | f5/3 e5/1 d5/4 g5/8 | a5/2 g5/2 f5/2 e5/2 d5/4 g5/4 | c6!/12 -/4' },
    { voice: 'brass', gain: 0.6, notes: 'c4+e4+g4/16 | f4+a4+c5/8 g4+b4+d5/8 | f4+a4+c5/8 g4+b4+d5/8 | c4+e4+g4+c5/12 -/4' },
    { voice: 'bass', notes: 'c2/4 c2 c2 c2 | f2/8 g2/8 | f2/8 g1/8 | c2/12 -/4' },
    { voice: 'drums', drums: 'K...s...K...s.s. | K...s...K...s... | K...s...K.s.rrrr | X...............' },
  ],
};

/** Mitternacht, letzte Minute: dunkler Klangteppich mit Herzschlag (die Sekunden-Ticks kommen als Effekt). */
const countdown = {
  id: 'countdown',
  key: 'd minor',
  bpm: 60,
  gain: 1.82,
  tracks: [
    { voice: 'pad', gain: 0.75, notes: 'd4+a4+d5/32 | bb3+f4+d5/32' },
    { voice: 'bass', gain: 0.5, notes: 'd2/32 | bb1/32' },
    { voice: 'bell', gain: 0.5, notes: 'a5/16 | -/16 | f5/16 | -/16' },
    { voice: 'drums', drums: rep('K.k.....K.k.....', 4) },
  ],
};

/** Neujahr: Glocken, dann ein feierliches Thema – zuerst „Auld Lang Syne“ (gemeinfrei), dann eigene Fortsetzung. */
const newyear = {
  id: 'newyear',
  key: 'f major',
  bpm: 96,
  loopStart: 64,
  gain: 0.71,
  tracks: [
    {
      voice: 'bell',
      notes: `f5/4 c5 a4 f4 | a4 f5 c5 f4 | c5 a4 f5 f4 | f4+c5+f5/16
        | f4/16 | -/48 | bb3/16 | -/48 | f4/16 | -/48 | c4/16 | -/32 | f4/16`,
    },
    { voice: 'pad', gain: 0.7, notes: `f3+a3+c4+f4/48 | f3+a3+c4+f4/16
        | f3+a3+c4/16 | f3+a3+c4/16 | e3+g3+c4/16 | f3+a3+c4/16 | f3+bb3+d4/16 | f3+a3+c4/16 | e3+g3+c4/16 | d3+f3+a3/8 c3+e3+g3/8
        | f3+a3+c4/16 | f3+a3+c4/16 | f3+bb3+d4/16 | e3+g3+bb3+c4/16 | e3+g3+c4/16 | f3+a3+c4/16 | g3+bb3+d4/8 e3+g3+bb3/8 | f3+a3+c4/16` },
    {
      voice: 'lead',
      notes: `${rest(4)}
        | -/12 c5/4 | f5/6 f5/2 f5/4 a5/4 | g5/6 f5/2 g5/4 a5/4 | f5/6 f5/2 a5/4 c6/4 | d6/12 -/4
        | c6/6 a5/2 a5/4 f5/4 | g5/6 f5/2 g5/4 a5/4 | f5/6 d5/2 d5/4 c5/4 | f5/12 -/4
        | a5/2 c6/2 f6/4 e6/2 d6/2 c6/4 | bb5/4 d6/4 bb5/4 f5/4 | g5/2 a5/2 bb5/4 a5/2 g5/2 f5/4 | e5/4 g5/4 c6/8
        | a5/2 c6/2 f6/4 e6/2 d6/2 c6/4 | d6/4 bb5/4 g5/4 e5/4 | f5/12 -/4`,
    },
    {
      voice: 'bass',
      notes: `f2/16 | f2/16 | f2/16 | f2/16
        | f2/8 c2/8 | f2/8 c2/8 | c2/8 g1/8 | f2/8 c2/8 | bb1/8 f2/8 | f2/8 c2/8 | c2/8 g1/8 | d2/8 c2/8
        | f2/8 c2/8 | f2/8 c2/8 | bb1/8 f2/8 | c2/8 g1/8 | c2/8 g1/8 | f2/8 c2/8 | g1/8 c2/8 | f2/8 c2/8`,
    },
    { voice: 'pluck', gain: 0.4, notes: `${rest(12)} | ${rep('f4/2 a4 c5 a4 f4 a4 c5 a4', 2)} | bb4/2 d5 f5 d5 bb4 d5 f5 d5 | c5 e5 g5 e5 c5 e5 bb4 e5 | c5 e5 g5 e5 c5 e5 g5 e5 | f4 a4 c5 a4 f4 a4 c5 a4 | g4 bb4 d5 bb4 e4 g4 bb4 c5 | f4 a4 c5 f5 c5 a4 f4/4` },
    { voice: 'drums', drums: `${rep('................', 3)} | X............... | ${rep('k...h...k...h...', 4)} | ${rep('k...h...s...h...', 3)} | k...h...s...rrrr | ${rep('k.h.s.h.k.h.s.h.', 7)} | X...............` },
  ],
};

export const PIECES = { lobby, intro, think, action, groove, tension, tusch, podium, fanfare, countdown, newyear };
