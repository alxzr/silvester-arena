// Minigolf-Physik – deterministisch, feste Zeitschritte, ohne DOM.
//
// Spielfeld-Koordinaten: 1600 × 900 Einheiten.
// Bahn-Daten (siehe courses.js):
//   walls:    Polylinien [[x,y],…] (geschlossen, wenn closed:true) – Banden
//   bumpers:  {x,y,r}                 – runde Hindernisse (prallen stärker ab)
//   spinners: {x,y,len,speed}         – rotierender Balken (Sektkorken-Propeller)
//   zones:    {type:'ice'|'snow'|'water'|'boost', poly:[[x,y],…], dir?:[dx,dy]}
//   portals:  {a:[x,y], b:[x,y], r?}  – Kamin-Portal: wer in a rollt, kommt bei b mit gleichem Schwung heraus (und umgekehrt)
//   tee:      [x,y]   hole: [x,y]   par: n

export const FIELD = { w: 1600, h: 900 };
export const BALL_R = 11;
export const HOLE_R = 19;
export const MAX_SPEED = 1500; // Einheiten/s bei voller Schlagkraft
export const STEP = 1 / 240;

const FRICTION = { normal: 1.15, ice: 0.18, snow: 3.6 }; // exponentieller Abrieb pro Sekunde
const ROLL_DRAG = { normal: 60, ice: 8, snow: 160 }; // konstante Verzögerung (Einheiten/s²)
const WALL_BOUNCE = 0.72;
const BUMPER_BOUNCE = 1.05;
const STOP_SPEED = 6;
const SINK_SPEED = 560; // schneller rollt der Ball über das Loch hinweg
const BOOST_ACCEL = 1400;

/** Erzeugt einen Ball an Position p. */
export function makeBall([x, y]) {
  return { x, y, vx: 0, vy: 0, moving: false, sunk: false, lastRest: [x, y] };
}

export function shoot(ball, angle, power) {
  const p = Math.max(0, Math.min(1, power));
  const speed = MAX_SPEED * (0.04 + 0.96 * p * p ** 0.35); // feinere Kontrolle bei kleinen Schlägen
  ball.vx = Math.cos(angle) * speed;
  ball.vy = Math.sin(angle) * speed;
  ball.moving = speed > 0;
  ball.lastRest = [ball.x, ball.y];
}

export function pointInPoly([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function zoneAt(course, x, y) {
  // spätere Zonen liegen „oben“
  for (let i = (course.zones?.length ?? 0) - 1; i >= 0; i--) {
    const z = course.zones[i];
    if (pointInPoly([x, y], z.poly)) return z;
  }
  return null;
}

export function spinnerSegment(s, t) {
  const a = (s.phase ?? 0) + s.speed * t;
  const dx = (Math.cos(a) * s.len) / 2;
  const dy = (Math.sin(a) * s.len) / 2;
  return [[s.x - dx, s.y - dy], [s.x + dx, s.y + dy]];
}

/** Alle Wandsegmente der Bahn (ohne Spinner). Wird gecacht. */
export function segmentsOf(course) {
  if (course._segs) return course._segs;
  const segs = [];
  for (const w of course.walls) {
    const pts = w.points ?? w;
    const closed = w.closed ?? false;
    for (let i = 0; i < pts.length - 1; i++) segs.push([pts[i], pts[i + 1]]);
    if (closed) segs.push([pts[pts.length - 1], pts[0]]);
  }
  Object.defineProperty(course, '_segs', { value: segs, enumerable: false });
  return segs;
}

function collideSegment(ball, [a, b], bounce) {
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const len2 = ex * ex + ey * ey || 1;
  let t = ((ball.x - a[0]) * ex + (ball.y - a[1]) * ey) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = a[0] + ex * t;
  const cy = a[1] + ey * t;
  let nx = ball.x - cx;
  let ny = ball.y - cy;
  const d = Math.hypot(nx, ny);
  if (d >= BALL_R || d === 0) return false;
  nx /= d;
  ny /= d;
  ball.x = cx + nx * BALL_R;
  ball.y = cy + ny * BALL_R;
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    ball.vx -= (1 + bounce) * vn * nx;
    ball.vy -= (1 + bounce) * vn * ny;
  }
  return true;
}

function collideCircle(ball, c, bounce) {
  let nx = ball.x - c.x;
  let ny = ball.y - c.y;
  const d = Math.hypot(nx, ny);
  const min = BALL_R + c.r;
  if (d >= min || d === 0) return false;
  nx /= d;
  ny /= d;
  ball.x = c.x + nx * min;
  ball.y = c.y + ny * min;
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    ball.vx -= (1 + bounce) * vn * nx;
    ball.vy -= (1 + bounce) * vn * ny;
  }
  return true;
}

/**
 * Ein Physikschritt. t = Simulationszeit (für Spinner).
 * @returns {null|'sunk'|'water'|'stopped'|'bump'|'wall'} Ereignis dieses Schritts
 */
export function step(course, ball, t, dt = STEP) {
  if (!ball.moving || ball.sunk) return null;
  let event = null;

  const zone = zoneAt(course, ball.x, ball.y);
  const surface = zone && (zone.type === 'ice' || zone.type === 'snow') ? zone.type : 'normal';
  if (zone?.type === 'boost') {
    const [dx, dy] = zone.dir;
    ball.vx += dx * BOOST_ACCEL * dt;
    ball.vy += dy * BOOST_ACCEL * dt;
  }

  // Reibung
  let speed = Math.hypot(ball.vx, ball.vy);
  if (speed > 0) {
    const after = Math.max(0, speed * Math.exp(-FRICTION[surface] * dt) - ROLL_DRAG[surface] * dt);
    ball.vx *= after / speed;
    ball.vy *= after / speed;
  }

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  for (const seg of segmentsOf(course)) if (collideSegment(ball, seg, WALL_BOUNCE)) event = 'wall';
  for (const b of course.bumpers ?? []) if (collideCircle(ball, b, BUMPER_BOUNCE)) event = 'bump';
  for (const s of course.spinners ?? []) {
    if (collideSegment(ball, spinnerSegment(s, t), 0.9)) {
      // der Balken schiebt den Ball zusätzlich in Drehrichtung an
      const rx = ball.x - s.x;
      const ry = ball.y - s.y;
      ball.vx += -ry * s.speed * 0.5;
      ball.vy += rx * s.speed * 0.5;
      event = 'bump';
    }
  }

  // Portale
  const portalEvent = stepPortals(course, ball);
  if (portalEvent) event = portalEvent;

  // Loch
  const [hx, hy] = course.hole;
  const dh = Math.hypot(ball.x - hx, ball.y - hy);
  speed = Math.hypot(ball.vx, ball.vy);
  if (dh < HOLE_R) {
    if (speed < SINK_SPEED) {
      ball.sunk = true;
      ball.moving = false;
      ball.x = hx;
      ball.y = hy;
      ball.vx = ball.vy = 0;
      return 'sunk';
    }
    // zu schnell: der Rand lenkt leicht ab und bremst
    const pull = 1 - dh / HOLE_R;
    ball.vx += ((hx - ball.x) / (dh || 1)) * pull * 900 * dt;
    ball.vy += ((hy - ball.y) / (dh || 1)) * pull * 900 * dt;
    ball.vx *= 0.995;
    ball.vy *= 0.995;
  }

  if (zoneAt(course, ball.x, ball.y)?.type === 'water') {
    ball.x = ball.lastRest[0];
    ball.y = ball.lastRest[1];
    ball.vx = ball.vy = 0;
    ball.moving = false;
    return 'water';
  }

  if (speed < STOP_SPEED && zoneAt(course, ball.x, ball.y)?.type !== 'boost') {
    ball.vx = ball.vy = 0;
    ball.moving = false;
    return 'stopped';
  }
  return event;
}

export const PORTAL_R = 26;

function stepPortals(course, ball) {
  const portals = course.portals;
  if (!portals?.length) return null;
  // Sperre aufheben, sobald der Ball das Portal, aus dem er kam, verlassen hat
  if (ball.portalLock) {
    const [lx, ly, lr] = ball.portalLock;
    if (Math.hypot(ball.x - lx, ball.y - ly) > lr + BALL_R) ball.portalLock = null;
    else return null;
  }
  for (const p of portals) {
    const r = p.r ?? PORTAL_R;
    for (const [from, to] of [[p.a, p.b], [p.b, p.a]]) {
      if (Math.hypot(ball.x - from[0], ball.y - from[1]) < r) {
        ball.x = to[0];
        ball.y = to[1];
        ball.portalLock = [to[0], to[1], r];
        return 'portal';
      }
    }
  }
  return null;
}

/** Simuliert einen ganzen Schlag bis zum Stillstand (für Tests/Bots). */
export function simulateShot(course, start, angle, power, maxSeconds = 20) {
  const ball = makeBall(start);
  shoot(ball, angle, power);
  let t = 0;
  let last = null;
  while (ball.moving && t < maxSeconds) {
    const e = step(course, ball, t);
    if (e) last = e;
    t += STEP;
  }
  if (ball.moving) { ball.moving = false; ball.vx = ball.vy = 0; }
  return { ball, event: last, seconds: t };
}
