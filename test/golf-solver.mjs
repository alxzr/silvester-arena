// Hilfen für die Minigolf-Tests: Lösungssuche (Beam-Search über Winkel/Kraft/Zeitpunkt) und
// Stichproben mit Zufallsschlägen. Kein eigener Test – wird von test/golf*.test.mjs importiert.
import {
  simulateShot, segmentsOf, zoneAt, pointInPoly, inSweep, BALL_R, HOLE_R, PORTAL_R, MAX_ROLL,
} from '../web/games/golf/physics.js';

export function distToSeg([px, py], [ax, ay], [bx, by]) {
  const ex = bx - ax;
  const ey = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey || 1)));
  return Math.hypot(px - (ax + ex * t), py - (ay + ey * t));
}

/** Zeitabhängige Teile einer Bahn: Kreisfrequenzen von Spinnern, beweglichen Hindernissen, Böen. */
export function speedsOf(c) {
  return [
    ...(c.spinners ?? []).map((s) => s.speed),
    ...(c.movers ?? []).map((m) => m.speed),
    ...(c.zones ?? []).filter((z) => z.gust).map((z) => z.gust),
  ].map(Math.abs);
}

/**
 * Abschlagzeitpunkte, die der Bot ausprobiert. Alle zeitabhängigen Teile einer Bahn laufen mit
 * ganzzahligen Vielfachen einer Grundfrequenz – der Zustand wiederholt sich also mit der Periode P,
 * und ein Spieler kann jeden dieser Zeitpunkte abwarten.
 */
export function phasesOf(c, n = 6) {
  const sp = speedsOf(c);
  if (!sp.length) return [0];
  const P = (Math.PI * 2) / Math.min(...sp);
  return Array.from({ length: n }, (_, i) => (i / n) * P);
}

/** Wegdistanz zum Loch auf einem Raster (Banden, Bumper und Wasser sperren; Kamine verbinden). */
export function distanceField(c, cell = 10) {
  const W = 1600 / cell;
  const H = 900 / cell;
  const segs = segmentsOf(c);
  const blocked = new Uint8Array(W * H);
  const center = (i) => [(i % W) * cell + cell / 2, Math.floor(i / W) * cell + cell / 2];
  for (let i = 0; i < W * H; i++) {
    const p = center(i);
    if (segs.some(([a, b]) => distToSeg(p, a, b) < BALL_R + 2)) blocked[i] = 1;
    else if ((c.bumpers ?? []).some((b) => Math.hypot(p[0] - b.x, p[1] - b.y) < b.r + BALL_R)) blocked[i] = 1;
    else if (zoneAt(c, ...p)?.type === 'water') blocked[i] = 1;
  }
  // Kamin-Ein-/Ausgänge: Zellen innerhalb des Radius
  const ends = [];
  for (const p of c.portals ?? []) {
    const r = p.r ?? PORTAL_R;
    const cellsNear = ([x, y]) => {
      const out = [];
      for (let i = 0; i < W * H; i++) {
        const q = center(i);
        if (!blocked[i] && Math.hypot(q[0] - x, q[1] - y) < r) out.push(i);
      }
      return out;
    };
    const A = cellsNear(p.a);
    const B = cellsNear(p.b);
    ends.push([new Set(A), B], [new Set(B), A]);
  }
  const dist = new Float64Array(W * H).fill(Infinity);
  const start = Math.floor(c.hole[1] / cell) * W + Math.floor(c.hole[0] / cell);
  dist[start] = 0;
  // 0-1-BFS: Nachbarn kosten eine Zelle, ein Kamin nichts
  const deque = [start];
  let head = 0;
  while (head < deque.length) {
    const i = deque[head++];
    const x = i % W;
    const y = (i - x) / W;
    for (const [from, to] of ends) {
      if (!from.has(i)) continue;
      for (const j of to) if (dist[j] > dist[i]) { dist[j] = dist[i]; deque.splice(head, 0, j); }
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (blocked[j] || dist[j] <= dist[i] + cell) continue;
      dist[j] = dist[i] + cell;
      deque.push(j);
    }
  }
  return ([px, py]) => dist[Math.floor(py / cell) * W + Math.floor(px / cell)] ?? Infinity;
}

const ANGLES = 96;
const POWERS = [0.1, 0.16, 0.22, 0.29, 0.37, 0.46, 0.56, 0.68, 0.82, 1];

/**
 * Beam-Search: je Schlag die `width` vielversprechendsten Ruhepositionen (kleinste Wegdistanz) weiterverfolgen.
 * @returns {{strokes:number, shots:{angle:number,power:number,t0:number}[]}|null}
 */
export function solve(c, maxStrokes, { width = 4 } = {}) {
  const field = distanceField(c);
  const phases = phasesOf(c, c.movers?.length || c.zones?.some((z) => z.gust) || c.spinners?.length ? 4 : 1);
  let beam = [{ pos: c.tee, shots: [] }];
  for (let s = 1; s <= maxStrokes; s++) {
    const next = [];
    for (const node of beam) {
      const results = [];
      const tryShot = (angle, power, t0) => {
        const { ball, event } = simulateShot(c, node.pos, angle, power, 14, t0);
        const shot = { angle, power, t0 };
        if (event === 'sunk') return { sunk: true, shots: [...node.shots, shot] };
        if (event === 'water') return null;
        results.push({ d: field([ball.x, ball.y]), pos: [ball.x, ball.y], shots: [...node.shots, shot] });
        return null;
      };
      for (const t0 of phases) {
        for (let ai = 0; ai < ANGLES; ai++) {
          for (const power of POWERS) {
            const r = tryShot((ai / ANGLES) * Math.PI * 2, power, t0);
            if (r) return { strokes: s, shots: r.shots };
          }
        }
      }
      // Verfeinern um die besten Schläge herum (schmale Stege, Kamine)
      results.sort((a, b) => a.d - b.d);
      for (const best of results.slice(0, 6)) {
        const { angle, power, t0 } = best.shots[best.shots.length - 1];
        for (const da of [-0.024, -0.016, -0.008, 0.008, 0.016, 0.024]) {
          for (const dp of [-0.04, 0, 0.04]) {
            const r = tryShot(angle + da, Math.max(0.05, Math.min(1, power + dp)), t0);
            if (r) return { strokes: s, shots: r.shots };
          }
        }
      }
      next.push(...results);
    }
    next.sort((a, b) => a.d - b.d);
    beam = [];
    for (const n of next) {
      if (beam.length >= width) break;
      if (n.d === Infinity) continue;
      if (beam.some((b) => Math.hypot(b.pos[0] - n.pos[0], b.pos[1] - n.pos[1]) < 40)) continue;
      beam.push(n);
    }
    if (!beam.length) return null;
  }
  return null;
}

/** Spielflächen der Bahn (geschlossene Banden). */
export function roomsOf(c) {
  return c.walls.filter((w) => w.closed).map((w) => w.points);
}

/**
 * Stichprobe: `n` zufällige Schläge (Zufallsweg ab dem Abschlag, gelegentlich neu am Abschlag,
 * zufälliger Abschlagzeitpunkt). Jeder Ball muss von selbst zur Ruhe kommen und regelkonform liegen.
 * @returns {string[]} Probleme (leer = alles gut)
 */
export function robustness(c, n = 300, seed = 1) {
  let s = seed * 7919;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const problems = [];
  const rooms = roomsOf(c);
  const segs = segmentsOf(c);
  let pos = c.tee;
  for (let i = 0; i < n && problems.length < 5; i++) {
    if (i % 6 === 0) pos = c.tee;
    const angle = rnd() * Math.PI * 2;
    const power = 0.05 + rnd() * 0.95;
    const t0 = rnd() * 40;
    const { ball, event, seconds } = simulateShot(c, pos, angle, power, MAX_ROLL + 1, t0);
    const at = `Schlag ${i} von ${pos.map(Math.round)} (${angle.toFixed(2)}, ${power.toFixed(2)}, t0=${t0.toFixed(2)})`;
    if (seconds >= MAX_ROLL - 0.01) problems.push(`${at}: Ball kommt nicht von selbst zur Ruhe`);
    const p = [ball.x, ball.y];
    if (event === 'sunk') continue;
    if (!rooms.some((r) => pointInPoly(p, r))) problems.push(`${at}: Ball liegt außerhalb bei ${p.map(Math.round)}`);
    if (zoneAt(c, ...p)?.type === 'water') problems.push(`${at}: Ball liegt im Wasser`);
    if (segs.some(([a, b]) => distToSeg(p, a, b) < BALL_R - 0.5)) problems.push(`${at}: Ball steckt in der Bande bei ${p.map(Math.round)}`);
    if ((c.bumpers ?? []).some((b) => Math.hypot(p[0] - b.x, p[1] - b.y) < b.r + BALL_R - 0.5)) problems.push(`${at}: Ball steckt im Bumper`);
    if ((c.movers ?? []).some((m) => inSweep(m, ...p, 0))) problems.push(`${at}: Ball liegt im Fahrweg bei ${p.map(Math.round)}`);
    if (Math.hypot(p[0] - c.hole[0], p[1] - c.hole[1]) < HOLE_R - 1) problems.push(`${at}: Ball liegt auf dem Loch`);
    pos = p;
  }
  return problems;
}
