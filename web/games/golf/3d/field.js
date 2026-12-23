// Die Bahn selbst: Rasen, Untergründe (Zonen), Loch, Abschlag und Banden. Lage und Maße kommen aus denselben
// Bahndaten wie die Physik; was hier gezeichnet wird, liegt genau dort, wo der Ball es spürt.
import * as T from '../../../vendor/three.module.min.js';
import { BEAM, HOLE_R } from '../physics.js';
import { Builder, X, Z, box, capsule, faceUp, flatDisc, merge, snowLump, sweep } from './geometry.js';
import { coat, decal, lacquered, matte, painted } from './materials.js';
import { boundsOf, circle, clipHalf, edgeDist, inside, offset, pieces, wallParts, zoneParts } from './shapes.js';
import {
  BELT_TILE, WAVE_TILE, beltTexture, boostTexture, feltTexture, iceTexture, plankTexture, sandTexture, scrolling, snowTexture, tileTexture, waterTexture, woodTexture,
} from './textures.js';

export const RAIL_H = 19; // Höhe der Bande
export const RAIL_W = 25; // Breite der äußeren Bande (nach außen, die Spielkante liegt genau auf der Linie)
const DROP = 74; // Höhenunterschied einer Rampe (Zone mit look 'slope')
const RAMP_STEPS = 22;

// Undurchsichtiges von vorn nach hinten zeichnen: Was Bälle, Banden und Rasen verdecken, rechnet die Grafikkarte dann
// gar nicht erst aus. Das Gelände liegt unter allem und kommt deshalb zuletzt.
export const BELOW = { lawn: 1, ground: 2 };

const DOUBLE = { side: T.DoubleSide };
const WHITE = '#fff4dc';
export const DRIFT = { name: 'schnee', tile: 170, depth: 0.6, step: 2 }; // Schneewehen und Sand

// ---------- Höhe des Bodens ----------
/** Lage der Rampe einer Bahn: Richtung n (bergab) und ihr Anfang/Ende entlang n. null = Bahn ist eben. */
export function rampOf(course) {
  const z = (course.zones ?? []).find((q) => q.look === 'slope');
  if (!z) return null;
  const [p0, p1, , p3] = z.poly;
  const e = [p3[0] - p0[0], p3[1] - p0[1]];
  const l = Math.hypot(e[0], e[1]);
  let n = [e[1] / l, -e[0] / l];
  if (n[0] * z.dir[0] + n[1] * z.dir[1] < 0) n = [-n[0], -n[1]];
  const s = [p0, p1].map((p) => p[0] * n[0] + p[1] * n[1]);
  return { n, a: Math.min(...s) - 14, b: Math.max(...s) + 14 };
}

/** Bodenhöhe an einer Stelle – überall 0 außer auf und oberhalb einer Rampe. */
export function heightOf(ramp) {
  if (!ramp) return () => 0;
  const { n, a, b } = ramp;
  return (x, y) => {
    const t = Math.max(0, Math.min(1, (x * n[0] + y * n[1] - a) / (b - a)));
    return DROP * (1 - t * t * (3 - 2 * t));
  };
}

// ---------- Flächen ----------
/** Ein Vieleck an der Rampe in schmale Streifen teilen, damit es sich der Wölbung anpasst. */
function rampStrips(ramp, poly) {
  if (!ramp) return [poly];
  const { n, a, b } = ramp;
  const cut = (lo, hi) => {
    let q = poly;
    if (lo !== null) q = clipHalf(q, n[0], n[1], lo);
    if (hi !== null) q = clipHalf(q, -n[0], -n[1], -hi);
    return q;
  };
  const at = (i) => a + ((b - a) * i) / RAMP_STEPS;
  const list = [cut(null, a)];
  for (let i = 0; i < RAMP_STEPS; i++) list.push(cut(at(i), at(i + 1)));
  list.push(cut(b, null));
  return list.filter((p) => p.length >= 3);
}

/** Bodenfläche (UV = Feldkoordinaten oder uv(x, y)) mit Aussparungen, der Bodenhöhe folgend. */
function surface(s, polys, cutouts, lift, uv = (x, y) => [x, y]) {
  const g = new Builder();
  const put = (x, y) => {
    const [u, v] = uv(x, y);
    g.vertex(X(x), s.height(x, y) + lift, Z(y), u, v);
  };
  for (const poly of polys) {
    for (const piece of pieces(poly, cutouts)) {
      for (const part of rampStrips(s.ramp, piece.poly)) {
        const holes = piece.holes.filter((h) => h.every(([x, y]) => inside(x, y, part)));
        g.polygon(part, holes, put);
      }
    }
  }
  return faceUp(g.build());
}

/** UV für Bänder und Rampen: u läuft in Fahrtrichtung, v quer in ganzen Spuren. */
function alongUv(zone, tile) {
  const b = boundsOf(zone.poly);
  const [dx, dy] = zone.dir;
  const across = dx ? b.y1 - b.y0 : b.x1 - b.x0;
  const lanes = Math.max(1, Math.round(across / 105));
  return (x, y) => [(x * dx + y * dy) / tile, ((dx ? y - b.y0 : x - b.x0) / across) * lanes];
}

const ZONES = {
  ice(s, zone, lift) {
    const map = s.season ? iceTexture(s.pool) : tileTexture(s.pool);
    const parts = zoneParts(s.course, zone);
    const m = matte(s.pool, `Eis ${s.season}`, () => ({ map, color: s.season ? '#d9ecfa' : '#ffffff', gloss: 0.6, mirror: s.season ? 1.1 : 0.45, relief: { name: 'wellen', tile: 420, depth: 0.12, step: 1 }, ...DOUBLE }));
    s.mesh(surface(s, parts, s.cutouts, lift), m, { cast: false });
    curb(s, parts, s.season ? '#f2f8ff' : '#7e8db0', 2.2, true);
  },

  snow(s, zone) {
    const g = new Builder();
    const put = (h) => (x, y) => g.vertex(X(x), s.height(x, y) + h, Z(y), x, y);
    const levels = [[0, 0.4], [2.5, 2.8], [7, 4.4], [14, 5]];
    for (const poly of zoneParts(s.course, zone)) {
      const loops = levels.map(([d, h]) => offset(poly, -d).map(([x, y]) => put(h)(x, y)));
      // liegt das Loch in der Wehe, läuft sie zum Becher hin flach aus
      const [hx, hy] = s.course.hole;
      const cup = inside(hx, hy, poly);
      const rim = (d) => circle(hx, hy, HOLE_R + 1 + d, 32);
      if (cup) loops.push(...[...levels].map(([d, h]) => rim(d).map(([x, y]) => put(h)(x, y))));
      for (let k = 0; k < loops.length - 1; k++) {
        if (k === levels.length - 1) continue;
        for (let i = 0; i < loops[k].length; i++) {
          const j = (i + 1) % loops[k].length;
          g.quad(loops[k][i], loops[k][j], loops[k + 1][j], loops[k + 1][i]);
        }
      }
      g.polygon(offset(poly, -14), cup ? [rim(14)] : [], put(5));
    }
    const m = s.season
      ? matte(s.pool, 'Wehe', () => ({ map: snowTexture(s.pool), relief: DRIFT, ...DOUBLE }))
      : matte(s.pool, 'Sand', () => ({ map: sandTexture(s.pool), relief: DRIFT, ...DOUBLE }));
    s.mesh(faceUp(g.build()), m, { cast: false });
  },

  water(s, zone) {
    const parts = zoneParts(s.course, zone);
    const walls = new Builder();
    for (const poly of parts) sweep(walls, poly, [[0, 0.5], [0, -26]], s.height);
    s.mesh(walls.build(), matte(s.pool, `Becken ${s.season}`, () => ({ color: s.season ? '#9fd0e6' : '#7d8aa0', ...DOUBLE })), { cast: false });
    s.mesh(surface(s, parts, [], -26), matte(s.pool, 'Grund', () => ({ color: '#062a45', ...DOUBLE })), { cast: false });
    const water = matte(s.pool, 'Wasser', () => ({
      map: (baked) => baked && waterTexture(s.pool, '#1f8fd0', baked), plain: '#1f8fd0', transparent: true, opacity: 0.8,
      gloss: 0.8, mirror: 1.8, relief: { name: 'wellen', tile: WAVE_TILE, depth: 0.36, step: 1, scroll: true }, ...DOUBLE,
    }));
    s.mesh(surface(s, parts, [], -8), water, { cast: false });
    const waves = water.normalMap ?? water.map;
    s.anim((t) => { waves.offset.set((t * 0.05) % 1, (t * 0.032) % 1); });
    curb(s, parts, s.season ? '#f4faff' : '#b9b4a6', 3.2);
    glints(s, parts);
  },

  boost(s, zone, lift) {
    if (zone.look === 'slope') return arrows(s, zone, { color: '#d9ffd2', step: 88, pulse: () => 0.5 });
    const map = scrolling(s.pool, boostTexture(s.pool));
    s.mesh(surface(s, zoneParts(s.course, zone), s.cutouts, lift, alongUv(zone, 130)), s.pool.add(coat(s.pool, { map, emissive: '#4a2c00', ...DOUBLE })), { cast: false });
    edging(s, zone, '#2a1c4a');
    s.anim((t) => { map.offset.x = -((t * 1.1) % 1); });
    return undefined;
  },

  belt(s, zone, lift) {
    const map = scrolling(s.pool, beltTexture(s.pool));
    s.mesh(surface(s, zoneParts(s.course, zone), s.cutouts, lift, alongUv(zone, BELT_TILE)), s.pool.add(coat(s.pool, { map, ...DOUBLE })), { cast: false });
    edging(s, zone, '#a7adc4');
    // Spielzeit statt Bilduhr: das Band steht mit der Physik still und läuft genau so schnell, wie es den Ball zieht
    s.anim((t, time) => { map.offset.x = -(((time * zone.speed) / BELT_TILE) % 1); });
  },

  wind(s, zone) {
    s.wind(zone); // Pfeile, Windfahnen und Ventilator: obstacles.js
  },
};
export const ZONE_TYPES = Object.keys(ZONES);

/** Niedriger Wulst am Rand (Reif, Uferkante). Kanten an der Bande oder unter einem Steg bleiben frei. */
function curb(s, polys, color, height, flat = false) {
  const g = new Builder();
  const w = flat ? 3.5 : 5;
  const covered = (x, y) => s.areas.some((a) => edgeDist(x, y, a) < 3) || (s.course.decks ?? []).some((d) => edgeDist(x, y, d) < 3);
  for (const poly of polys) {
    sweep(g, poly, [[-w, 0.6], [-w * 0.5, height], [w * 0.4, height], [w, 0.4]], s.height, {
      skip: (a, b) => covered((a[0] + b[0]) / 2, (a[1] + b[1]) / 2),
    });
  }
  if (g.count) s.mesh(g.build(), matte(s.pool, `Kante ${color}`, () => ({ color, ...DOUBLE })), { cast: false });
}

/** Lichtreflexe, die langsam übers Wasser wandern. */
function glints(s, polys) {
  const g = new Builder();
  for (const poly of polys) {
    const b = boundsOf(poly);
    for (let i = 0; i < Math.max(3, ((b.x1 - b.x0) * (b.y1 - b.y0)) / 4200); i++) {
      const x = b.x0 + s.rnd() * (b.x1 - b.x0);
      const y = b.y0 + s.rnd() * (b.y1 - b.y0);
      const w = 12 + s.rnd() * 14;
      if (!inside(x - w - 10, y, poly) || !inside(x + w + 10, y, poly) || !inside(x, y - 5, poly) || !inside(x, y + 5, poly)) continue;
      const v = [[-w, 0], [0, -1.6], [w, 0], [0, 1.6]].map(([dx, dy]) => g.vertex(X(x + dx), -7.2, Z(y + dy)));
      g.quad(v[0], v[3], v[2], v[1]);
    }
  }
  if (!g.count) return;
  const m = decal(s.pool, 'Glanz', { color: '#d9f3ff', opacity: 0.55 });
  const o = s.mesh(g.build(), m, { cast: false, recv: false, order: 1 });
  s.anim((t) => { o.position.x = Math.sin(t * 0.8) * 6; });
}

/** Schmale Leisten an den Längsseiten eines Bands/einer Rampe und Walzen an den Enden. */
function edging(s, zone, color) {
  const b = boundsOf(zone.poly);
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  const cx = X((b.x0 + b.x1) / 2);
  const cz = Z((b.y0 + b.y1) / 2);
  const parts = [];
  const bar = (len, alongX, x, z) => parts.push([alongX ? box(len, 1.8, 5, x, 0.4, z) : box(5, 1.8, len, x, 0.4, z), color]);
  bar(w, true, cx, Z(b.y0) + 2.5);
  bar(w, true, cx, Z(b.y1) - 2.5);
  bar(h, false, X(b.x0) + 2.5, cz);
  bar(h, false, X(b.x1) - 2.5, cz);
  s.mesh(merge(parts), painted(s.pool), { cast: false });
}

/**
 * Pfeile auf dem Boden in Richtung einer Zone. pulse(time) liefert die Deckkraft.
 * @returns {void}
 */
export function arrows(s, zone, { color, step = 88, size = 19, pulse }) {
  const [dx, dy] = zone.dir;
  const a = Math.atan2(dy, dx);
  const g = new Builder();
  const polys = zoneParts(s.course, zone);
  const blocks = wallParts(s.course).blocks;
  const water = (s.course.zones ?? []).filter((z) => z.type === 'water').map((z) => z.poly);
  for (const poly of polys) {
    const b = boundsOf(poly);
    const mx = (b.x0 + b.x1) / 2;
    const my = (b.y0 + b.y1) / 2;
    const n = Math.ceil(Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / step);
    for (let i = -n; i <= n; i++) {
      for (let k = -n; k <= n; k++) {
        const x = mx + dx * i * step - dy * k * step * 1.18;
        const y = my + dy * i * step + dx * k * step * 1.18;
        if (!inside(x, y, poly) || edgeDist(x, y, poly) < size) continue;
        if ([...blocks, ...water].some((p) => inside(x, y, p))) continue;
        for (const side of [2.45, -2.45]) {
          const e = [x + Math.cos(a + side) * size, y + Math.sin(a + side) * size];
          const w = [Math.cos(a) * -size * 0.37, Math.sin(a) * -size * 0.37];
          const put = ([px, py]) => g.vertex(X(px), s.height(px, py) + 1.6, Z(py));
          g.quad(put([x, y]), put(e), put([e[0] + w[0], e[1] + w[1]]), put([x + w[0], y + w[1]]));
        }
      }
    }
  }
  if (!g.count) return;
  const m = s.pool.add(new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, side: T.DoubleSide, depthWrite: false }));
  s.mesh(g.build(), m, { cast: false, recv: false, order: 1 });
  s.anim((t, time) => { m.opacity = pulse(time, t); });
}

// ---------- Loch, Abschlag, Banden ----------
function cup(s) {
  const [hx, hy] = s.course.hole;
  const y = s.height(hx, hy);
  const parts = [
    [new T.CylinderGeometry(HOLE_R, HOLE_R, 44, 36, 1, true).translate(0, -22.2, 0), (x, py) => (py > -8 ? '#8f9aa8' : '#2b333d')],
    [flatDisc(HOLE_R, 28).translate(0, -40, 0), '#04070a'],
    [new T.TorusGeometry(HOLE_R + 0.8, 1.5, 6, 40).rotateX(Math.PI / 2).translate(0, 0.4, 0), [1.6, 1.6, 1.6], 0.5],
  ];
  s.mesh(merge(parts).translate(X(hx), y, Z(hy)), lacquered(s.pool), { cast: false });
}

function tee(s) {
  const [x, y] = s.course.tee;
  const parts = [[box(84, 3, 64, 0, -1.4), '#26383a']];
  for (const [px, pz, w, d] of [[0, -22.8, 68, 2.4], [0, 22.8, 68, 2.4], [-32.8, 0, 2.4, 48], [32.8, 0, 2.4, 48]]) parts.push([box(w, 0.8, d, px, 1.3, pz), WHITE]);
  s.mesh(merge(parts).translate(X(x), s.height(x, y), Z(y)), painted(s.pool), { cast: false });
}

/** Weiche Schattenkante des Rasens an der äußeren Bande. */
function contactShade(s) {
  const g = new Builder();
  const steps = s.ramp ? 14 : 1;
  for (const area of s.areas) {
    const inner = offset(area, -26);
    for (let i = 0; i < area.length; i++) {
      const j = (i + 1) % area.length;
      const put = (ring, t, alpha) => {
        const x = ring[i][0] + (ring[j][0] - ring[i][0]) * t;
        const y = ring[i][1] + (ring[j][1] - ring[i][1]) * t;
        return g.vertex(X(x), s.height(x, y) + 1.1, Z(y), 0, 0, [0, 0.05, 0.03, alpha]);
      };
      for (let k = 0; k < steps; k++) {
        const [t0, t1] = [k / steps, (k + 1) / steps];
        g.quad(put(area, t0, 0.42), put(area, t1, 0.42), put(inner, t1, 0), put(inner, t0, 0));
      }
    }
  }
  s.mesh(g.build(4), decal(s.pool, 'Kontaktschatten', { vertexColors: true }), { cast: false, recv: false, order: 1 });
}

function rails(s) {
  const { rings, blocks, beams } = wallParts(s.course);
  const g = new Builder();
  const top = [[0, -3], [0, RAIL_H - 2.5], [2.5, RAIL_H], [RAIL_W - 2.5, RAIL_H], [RAIL_W, RAIL_H - 2.5], [RAIL_W + 3, -44]];
  for (const ring of rings) sweep(g, ring, top, s.height, { step: s.ramp ? 18 : Infinity });
  const wood = matte(s.pool, 'Bande', () => ({ map: woodTexture(s.pool), ...DOUBLE }));
  // Inseln: gleiche Bande, nach innen gebaut
  const beds = [];
  for (const p of blocks) {
    const b = boundsOf(p);
    const w = Math.min(RAIL_W - 5, Math.min(b.x1 - b.x0, b.y1 - b.y0) * 0.3);
    sweep(g, p, [[0, -3], [0, RAIL_H - 2.5], [-2.5, RAIL_H], [-w, RAIL_H], [-w, RAIL_H - 6]], s.height);
    beds.push(offset(p, -w));
  }
  s.mesh(g.build(), wood);
  if (beds.length) {
    const bed = new Builder();
    for (const p of beds) bed.polygon(p, [], (x, y) => bed.vertex(X(x), RAIL_H - 4, Z(y), x, y));
    s.mesh(faceUp(bed.build()), s.world.bed(s), { cast: false });
  }
  if (beams.length) {
    // Zwischenwände: runde Enden und Dicke 2 × BEAM wie in der Physik
    const parts = beams.map(([a, b]) => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const beam = capsule(l, BEAM, RAIL_H + 5).rotateY(-Math.atan2(b[1] - a[1], b[0] - a[0]));
      return [beam.translate(X((a[0] + b[0]) / 2), -2, Z((a[1] + b[1]) / 2)), (x, y) => (y > RAIL_H + 1 ? '#e0a05c' : '#a9672f')];
    });
    s.mesh(merge(parts), painted(s.pool));
  }
  if (s.world.railSnow) snowCaps(s, rings, blocks, beams);
}

/** Schneehauben auf allen Banden – ein einziges Netz. */
function snowCaps(s, rings, blocks, beams) {
  const g = new Builder();
  const r = s.rnd;
  const lay = (a, b, width, base, heightOver) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ca = (b[0] - a[0]) / (l || 1);
    const sa = (b[1] - a[1]) / (l || 1);
    let t = r() * 30;
    while (t < l - 26) {
      const len = Math.min(l - t - 4, 80 + r() * 240);
      const mid = t + len / 2;
      snowLump(g, len, width, heightOver + r() * heightOver * 0.4, r, (along, across, up) => {
        const x = a[0] + ca * (mid + along) - sa * across;
        const y = a[1] + sa * (mid + along) + ca * across;
        return [X(x), base + up + s.height(x, y), Z(y)];
      });
      t += len + 14 + r() * 60;
    }
  };
  for (const ring of rings) {
    const o = offset(ring, RAIL_W * 0.58);
    ring.forEach((_, i) => lay(o[i], o[(i + 1) % o.length], 18, RAIL_H - 1, 9));
  }
  for (const p of blocks) {
    const o = offset(p, -8);
    p.forEach((_, i) => lay(o[i], o[(i + 1) % o.length], 11, RAIL_H - 1, 6));
  }
  for (const [a, b] of beams) lay(a, b, 9, RAIL_H + 2, 6);
  s.mesh(g.build(), matte(s.pool, 'Schnee', () => ({ color: '#f5f9ff', ...DOUBLE })));
}

/** Holzstege über dem Wasser (reine Optik, die Physik rollt auf ebenem Rasen). */
function decks(s) {
  if (!s.course.decks) return;
  s.mesh(surface(s, s.course.decks, [], 1), matte(s.pool, 'Planken', () => ({ map: plankTexture(s.pool), ...DOUBLE })), { cast: false });
  const parts = [];
  for (const d of s.course.decks) {
    const b = boundsOf(d);
    for (const y of [b.y0, b.y1]) parts.push([box(b.x1 - b.x0, 22, 4, X((b.x0 + b.x1) / 2), -20, Z(y)), '#6e4322']);
  }
  s.mesh(merge(parts), painted(s.pool), { cast: false });
}

export function buildField(s) {
  const { course } = s;
  const felt = matte(s.pool, 'Rasen', () => ({ map: feltTexture(s.pool), ...DOUBLE }));
  s.mesh(surface(s, s.areas, s.cutouts, 0), felt, { cast: false, order: BELOW.lawn });
  (course.zones ?? []).forEach((z, i) => ZONES[z.type](s, z, 0.6 + i * 0.12));
  decks(s);
  contactShade(s);
  cup(s);
  tee(s);
  rails(s);
}

