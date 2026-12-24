// Nach der Ehrung bleibt die Bühne lebendig: Alle paar Sekunden rührt sich eine einzelne Figur. Nur transform auf einem fertigen
// Bild (3D: ausgeschnittene Schicht des Endbilds, 2D: die Pappfigur selbst) – dazwischen wird nichts gerechnet oder gezeichnet.

export const FIRST = 2200; // ms nach dem Endbild
export const PAUSE = [4200, 7500];

const hop = (h, r) => [{ offset: 0.14, transform: 'scale(1.05, 0.93)' }, { offset: 0.36, transform: `translateY(${-h}px) rotate(${r}deg) scale(0.98, 1.04)` }, { offset: 0.56, transform: 'scale(1.04, 0.95)' }];
/** Bewegungen je Stimmung; Anfang und Ende sind immer die Ruhelage. */
export const MOVES = {
  jubel: [
    { ms: 1100, frames: [...hop(26, -4), { offset: 0.76, transform: 'translateY(-14px) rotate(4deg)' }, { offset: 0.9, transform: 'scale(1.02, 0.98)' }] },
    { ms: 1300, frames: [0.2, 0.4, 0.6, 0.8].map((offset, i) => ({ offset, transform: `rotate(${i % 2 ? 6 : -6}deg)` })) }, // winkt
  ],
  normal: [
    { ms: 750, frames: hop(16, 2) },
    { ms: 1500, frames: [0.25, 0.65].map((offset, i) => ({ offset, transform: `rotate(${i ? 3 : -3.5}deg)` })) }, // wippt
  ],
  autsch: [
    { ms: 1500, frames: [{ offset: 0.3, transform: 'rotate(7deg)' }, { offset: 0.5, transform: 'rotate(-3deg)' }, { offset: 0.7, transform: 'rotate(1.5deg)' }] }, // fast wieder umgekippt
    { ms: 900, frames: [{ offset: 0.35, transform: 'scale(1.04, 0.92)' }, { offset: 0.7, transform: 'scale(0.99, 1.02)' }] }, // seufzt
  ],
};

/** Wer rührt sich als Nächstes? Nie zweimal dieselbe Figur, wenn es mehrere gibt. @param {()=>number} rnd 0…1 */
export function pickMove(moods, last, rnd = Math.random) {
  const free = moods.map((_, i) => i).filter((i) => i !== last || moods.length === 1);
  const who = free[Math.floor(rnd() * free.length)];
  const list = MOVES[moods[who]] ?? MOVES.normal;
  return { who, move: list[Math.floor(rnd() * list.length)] };
}

/**
 * @param {(ms:number, fn:()=>void)=>void} later Uhr des Bildschirms: Wird sie geleert, ist auch hier Schluss
 * @param {string[]} moods Stimmung je Figur @param {()=>Element[]} figures ihre Bilder; leer = noch nicht so weit
 * @param {()=>boolean} quiet gerade stillhalten (Sparmodus, abgedunkelt, im Hintergrund)
 */
export function keepLively(later, moods, figures, quiet) {
  let last = -1;
  const tick = () => {
    const list = figures();
    if (list.length === moods.length && !quiet()) {
      const { who, move } = pickMove(moods, last);
      last = who;
      list[who].animate([{ transform: 'none' }, ...move.frames, { transform: 'none' }], { duration: move.ms, easing: 'ease-in-out' });
    }
    later(PAUSE[0] + Math.random() * (PAUSE[1] - PAUSE[0]), tick);
  };
  later(FIRST, tick);
}
