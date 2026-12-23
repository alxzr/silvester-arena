// Lage der Fähnchen und Namensschilder an den Bällen (reine Rechnung in Bühnen-px, ohne DOM).

const TILT_X = 26; // Fähnchen sitzt schräg über dem Ball
const TILT_Y = 44;
const NAME_Y = 70;

/** Vier Plätze: [rechts/links, über/unter dem Ball]; der erste ist der gewohnte. */
export const SPOTS = [[1, -1], [-1, -1], [1, 1], [-1, 1]];

const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/** Rechtecke von Fähnchen (tw × tw) und Namensschild (nw × nh) an Platz spot, ins Bild geschoben. */
export function tagRects(x, y, spot, { tw, nw, nh, bounds }) {
  const [sx, sy] = SPOTS[spot];
  const clampX = (v, w) => Math.max(bounds.x0, Math.min(bounds.x1 - w, v));
  const clampY = (v, h) => Math.max(bounds.y0, Math.min(bounds.y1 - h, v));
  const tx = clampX(x + sx * TILT_X - tw / 2, tw);
  const ty = clampY(y + sy * TILT_Y - tw / 2, tw);
  const tag = { x0: tx, y0: ty, x1: tx + tw, y1: ty + tw };
  if (!nw) return { tag, name: null };
  // Name auf der anderen Seite des Fähnchens; ist dort der Bildrand, direkt daneben
  let nx = sx > 0 ? x - nw + 6 : x - 6;
  if (nx < bounds.x0) nx = tag.x1 + 2;
  if (nx + nw > bounds.x1) nx = tag.x0 - nw - 2;
  const ny = clampY(y + sy * NAME_Y - nh / 2, nh);
  return { tag, name: { x0: nx, y0: ny, x1: nx + nw, y1: ny + nh } };
}

/**
 * Platz wählen, der Loch, Bälle und Zielpfeil frei lässt. Der bisherige Platz (prev) bleibt, solange er nichts
 * verdeckt – sonst spränge das Schild beim Rollen hin und her.
 * @param {{x:number, y:number, tw:number, nw?:number, nh?:number, bounds:object, prev?:number|null,
 *   avoid:{x0:number,y0:number,x1:number,y1:number,weight?:number}[]}} o
 * @returns {{spot:number, tag:object, name:object|null, cost:number}}
 */
export function placeTag({ x, y, tw, nw = 0, nh = 0, bounds, prev = null, avoid }) {
  const rate = (spot) => {
    const r = tagRects(x, y, spot, { tw, nw, nh, bounds });
    let cost = 0;
    for (const a of avoid) cost += (overlap(r.tag, a) + (r.name ? overlap(r.name, a) : 0)) * (a.weight ?? 1);
    return { spot, cost, ...r };
  };
  const all = SPOTS.map((_, i) => rate(i));
  if (prev !== null && all[prev].cost === 0) return all[prev];
  let best = all[0];
  for (const c of all) if (c.cost < best.cost - 1) best = c;
  return prev !== null && all[prev].cost <= best.cost * 1.3 ? all[prev] : best;
}
