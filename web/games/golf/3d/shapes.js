// Vielecke in Feldkoordinaten (x nach rechts, y nach unten) – reine Rechnung, ohne three.js und ohne DOM.
import { HOLE_R, PORTAL_R } from '../physics.js';
import { courseAreas } from '../render.js';

export const TAU = Math.PI * 2;

/** Doppelte Fläche mit Vorzeichen (Umlaufsinn). */
export function area2(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a;
}

export function boundsOf(points) {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [x, y] of points) {
    b.x0 = Math.min(b.x0, x);
    b.y0 = Math.min(b.y0, y);
    b.x1 = Math.max(b.x1, x);
    b.y1 = Math.max(b.y1, y);
  }
  return b;
}

export const circle = (x, y, r, n = 40) => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * TAU) * r, y + Math.sin((i / n) * TAU) * r]);

/** Umriss um d nach außen schieben (d < 0: nach innen), Ecken auf Gehrung. */
export function offset(poly, d) {
  const s = area2(poly) > 0 ? 1 : -1;
  const n = poly.length;
  const normals = poly.map((p, i) => {
    const q = poly[(i + 1) % n];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(s * (q[1] - p[1])) / l, (-s * (q[0] - p[0])) / l];
  });
  return poly.map((p, i) => {
    const a = normals[(i + n - 1) % n];
    const b = normals[i];
    const k = d / Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]);
    return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k];
  });
}

export function inside(x, y, poly) {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r;
  }
  return r;
}

/** Abstand eines Punkts zum Umriss. */
export function edgeDist(x, y, poly) {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1)));
    d = Math.min(d, Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t));
  }
  return d;
}

/** Vieleck an der Halbebene n·p ≥ c abschneiden. */
export function clipHalf(poly, nx, ny, c) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = a[0] * nx + a[1] * ny - c;
    const db = b[0] * nx + b[1] * ny - c;
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

const real = (poly) => poly.length >= 3 && Math.abs(area2(poly)) > 2;

/** Kanten eines gewölbten Vielecks als Halbebenen [nx, ny, c] (innen: n·p ≥ c), senkrechte Kanten zuerst. */
function halfPlanes(convex) {
  const s = area2(convex) > 0 ? 1 : -1;
  return convex.map((p, i) => {
    const q = convex[(i + 1) % convex.length];
    const nx = -(q[1] - p[1]) * s;
    const ny = (q[0] - p[0]) * s;
    return [nx, ny, p[0] * nx + p[1] * ny];
  }).sort((a, b) => Math.abs(a[1]) - Math.abs(b[1]));
}

/** Schnitt eines beliebigen Vielecks mit einem gewölbten. */
export function clipConvex(poly, convex) {
  let r = poly;
  for (const [nx, ny, c] of halfPlanes(convex)) r = clipHalf(r, nx, ny, c);
  return r;
}

/** Vieleck ohne den gewölbten Teil – als Liste von Stücken. */
export function subtractConvex(poly, convex) {
  const out = [];
  let rest = poly;
  for (const [nx, ny, c] of halfPlanes(convex)) {
    const cut = clipHalf(rest, -nx, -ny, -c);
    if (real(cut)) out.push(cut);
    rest = clipHalf(rest, nx, ny, c);
    if (!real(rest)) break;
  }
  return out;
}

const within = (hole, poly, gap = 1) => hole.every(([x, y]) => inside(x, y, poly) && edgeDist(x, y, poly) > gap);

const touches = (convex, poly) => real(clipConvex(poly, convex));

/**
 * Fläche mit Aussparungen in Stücke zerlegen, die sich sicher in Dreiecke teilen lassen: Aussparungen ganz im
 * Inneren bleiben Löcher, solche am Rand werden abgeschnitten. Zerteilt so ein Schnitt ein Loch mit, wird
 * auch dieses abgeschnitten – sonst läge dort Rasen über dem Wasser.
 * @returns {{poly:number[][], holes:number[][][]}[]}
 */
export function pieces(poly, cutouts) {
  let list = [poly];
  let holes = cutouts;
  for (;;) {
    const split = holes.find((h) => !list.some((p) => within(h, p)));
    if (!split) break;
    holes = holes.filter((h) => h !== split);
    list = list.flatMap((p) => (touches(split, p) ? subtractConvex(p, split) : [p]));
  }
  return list.filter(real).map((p) => ({ poly: p, holes: holes.filter((h) => within(h, p, 0)) }));
}

/** Alles, was ein Loch in den Rasen schneidet: Wasserbecken, Lochbecher, Kaminöffnungen. */
export function cutoutsOf(course) {
  const water = (course.zones ?? []).filter((z) => z.type === 'water').map((z) => z.poly);
  const shafts = (course.portals ?? []).flatMap((p) => [p.a, p.b].map((q) => circle(q[0], q[1], p.r ?? PORTAL_R, 32)));
  return [...water, circle(course.hole[0], course.hole[1], HOLE_R), ...shafts];
}

/** Sichtbarer Teil einer Zone je Spielfläche (Zonen dürfen über die Bande hinausragen). */
export function zoneParts(course, zone) {
  return courseAreas(course).map((a) => clipConvex(a, zone.poly)).filter(real);
}

/** Bandenstücke: rings = äußere Umrisse, blocks = Inseln im Feld, beams = offene Zwischenwände (Stücke [a, b]). */
export function wallParts(course) {
  const rings = courseAreas(course);
  const blocks = [];
  const beams = [];
  for (const w of course.walls) {
    const points = w.points ?? w;
    if (w.closed) {
      if (!rings.includes(points)) blocks.push(points);
    } else for (let i = 0; i < points.length - 1; i++) beams.push([points[i], points[i + 1]]);
  }
  return { rings, blocks, beams };
}
