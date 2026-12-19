// Minigolf-Physik – deterministisch, feste Zeitschritte, ohne DOM.
//
// Spielfeld-Koordinaten: 1600 × 900 Einheiten.
// Bahn-Daten (siehe courses.js):
//   walls:    Polylinien [[x,y],…] (geschlossen, wenn closed:true) – Banden
//   bumpers:  {x,y,r}                 – runde Hindernisse (prallen stärker ab)
//   spinners: {x,y,len,speed}         – rotierender Balken (Sektkorken-Propeller)
//   zones:    {type:'ice'|'snow'|'water'|'boost', poly:[[x,y],…], dir?:[dx,dy]}
//   portals:  {a:[x,y], b:[x,y], r?}  – Kamin-Portal: wer in a rollt, kommt bei b mit gleichem Schwung heraus (und umgekehrt)
//   Erweiterung (Bahnen 13–24, alte Bahnen unverändert):
//   bumpers:  {…, kick:true}          – Gummi-Bumper: stößt mit festem Mindestschwung zurück (Ereignis 'kick')
//   zones:    {type:'boost', accel?}  – Gefälle/Rampe mit eigener Beschleunigung (Standard BOOST_ACCEL)
//             {type:'belt', dir, speed}   – Förderband: zieht den Ball auf die Bandgeschwindigkeit
//             {type:'wind', dir, accel, gust?} – Windzone: Schub, in Böen periodisch (gust = Kreisfrequenz); Ball darf liegen bleiben
//   movers:   {kind:'pendulum', x, y, len, amp, speed, r, phase?} – Pendel: Gewicht (Kreis r) schwingt um den Drehpunkt
//             {kind:'slider', a:[x,y], b:[x,y], len, angle, speed, w?, phase?} – Schieber: Balken (Länge len, Dicke w)
//             pendelt gleichmäßig zwischen a und b. Beide Bewegungen hängen nur von der Zeit ab (deterministisch).
//             Ein Ball, der im Fahrweg liegen bleibt, wird regelkonform an den nächsten freien Punkt gelegt.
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
const BELT_GRIP = 3.2; // wie schnell das Band den Ball mitnimmt (1/s)
const KICK_SPEED = 520; // Mindest-Rückstoß eines Gummi-Bumpers
const MOVER_BOUNCE = 0.8;
const SPEED_CAP = 1800; // nach Stößen beweglicher Teile/Bumper nie schneller (kein Tunneln durch Banden)
export const MAX_ROLL = 30; // Sicherheitsnetz: nach so vielen Sekunden bleibt jeder Ball liegen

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
  ball.restLock = ball.portalLock ?? null; // lag der Ball im Kamin-Ausgang, gilt die Sperre nach Wasser wieder
  ball.rollTime = 0;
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
    const acc = zone.accel ?? BOOST_ACCEL;
    ball.vx += dx * acc * dt;
    ball.vy += dy * acc * dt;
  } else if (zone?.type === 'belt') {
    const k = 1 - Math.exp(-BELT_GRIP * dt);
    ball.vx += (zone.dir[0] * zone.speed - ball.vx) * k;
    ball.vy += (zone.dir[1] * zone.speed - ball.vy) * k;
  } else if (zone?.type === 'wind') {
    const acc = windAccel(zone, t);
    ball.vx += zone.dir[0] * acc * dt;
    ball.vy += zone.dir[1] * acc * dt;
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
  for (const b of course.bumpers ?? []) {
    if (!collideCircle(ball, b, BUMPER_BOUNCE)) continue;
    event = 'bump';
    if (b.kick) {
      // Gummi-Bumper: mindestens KICK_SPEED vom Mittelpunkt weg
      const d = Math.hypot(ball.x - b.x, ball.y - b.y) || 1;
      const nx = (ball.x - b.x) / d;
      const ny = (ball.y - b.y) / d;
      const vn = ball.vx * nx + ball.vy * ny;
      if (vn < KICK_SPEED) {
        ball.vx += (KICK_SPEED - vn) * nx;
        ball.vy += (KICK_SPEED - vn) * ny;
      }
      capSpeed(ball);
      event = 'kick';
    }
  }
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

  for (const m of course.movers ?? []) {
    if (collideMover(ball, m, t)) event = 'mover';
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
    ball.portalLock = ball.restLock ?? null; // sonst beamt der nächste Schlag sofort zurück
    ball.vx = ball.vy = 0;
    ball.moving = false;
    return 'water';
  }

  ball.rollTime = (ball.rollTime ?? 0) + dt;
  if ((speed < STOP_SPEED && zoneAt(course, ball.x, ball.y)?.type !== 'boost') || ball.rollTime > MAX_ROLL) {
    ball.vx = ball.vy = 0;
    ball.moving = false;
    if (course.movers?.length) clearOfMovers(course, ball);
    return 'stopped';
  }
  return event;
}

function capSpeed(ball) {
  const v = Math.hypot(ball.vx, ball.vy);
  if (v > SPEED_CAP) {
    ball.vx *= SPEED_CAP / v;
    ball.vy *= SPEED_CAP / v;
  }
}

/** Aktuelle Windbeschleunigung (Böen: 15–100 % der Stärke, periodisch). */
export function windAccel(z, t) {
  return z.gust ? z.accel * (0.575 + 0.425 * Math.sin(z.gust * t + (z.phase ?? 0))) : z.accel;
}

// ---------- Bewegliche Hindernisse ----------

/**
 * Lage eines beweglichen Hindernisses zur Zeit t.
 * Pendel: {kind, x, y, vx, vy, r, px, py} (Gewicht x/y mit Radius r, Drehpunkt px/py)
 * Schieber: {kind, seg:[[x,y],[x,y]], x, y, vx, vy, r} (Balken als Kapsel mit Halbdicke r)
 */
export function moverState(m, t) {
  const ph = m.speed * t + (m.phase ?? 0);
  if (m.kind === 'pendulum') {
    const th = m.amp * Math.sin(ph);
    const om = m.amp * m.speed * Math.cos(ph);
    return {
      kind: 'pendulum', px: m.x, py: m.y, r: m.r, angle: th,
      x: m.x + Math.sin(th) * m.len,
      y: m.y + Math.cos(th) * m.len,
      vx: Math.cos(th) * m.len * om,
      vy: -Math.sin(th) * m.len * om,
    };
  }
  const f = 0.5 - 0.5 * Math.cos(ph);
  const df = 0.5 * Math.sin(ph) * m.speed;
  const [ax, ay] = m.a;
  const [bx, by] = m.b;
  const x = ax + (bx - ax) * f;
  const y = ay + (by - ay) * f;
  const hx = (Math.cos(m.angle) * m.len) / 2;
  const hy = (Math.sin(m.angle) * m.len) / 2;
  return { kind: 'slider', x, y, vx: (bx - ax) * df, vy: (by - ay) * df, r: (m.w ?? 22) / 2, seg: [[x - hx, y - hy], [x + hx, y + hy]] };
}

function closestOnSeg(px, py, [a, b]) {
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const len2 = ex * ex + ey * ey || 1;
  const t = Math.max(0, Math.min(1, ((px - a[0]) * ex + (py - a[1]) * ey) / len2));
  return [a[0] + ex * t, a[1] + ey * t];
}

/** Abstand vom Ballmittelpunkt zur Oberfläche des Hindernisses (negativ = Überlappung mit dem Ball). */
function moverGap(st, x, y) {
  const [cx, cy] = st.kind === 'pendulum' ? [st.x, st.y] : closestOnSeg(x, y, st.seg);
  return { cx, cy, d: Math.hypot(x - cx, y - cy) - st.r };
}

function collideMover(ball, m, t) {
  const st = moverState(m, t);
  const { cx, cy, d } = moverGap(st, ball.x, ball.y);
  if (d >= BALL_R) return false;
  const dist = d + st.r;
  let nx = ball.x - cx;
  let ny = ball.y - cy;
  if (dist < 1e-9) { nx = st.vx || 1; ny = st.vy; }
  const n = Math.hypot(nx, ny) || 1;
  nx /= n;
  ny /= n;
  ball.x = cx + nx * (st.r + BALL_R);
  ball.y = cy + ny * (st.r + BALL_R);
  // Stoß im mitbewegten System: relative Normalgeschwindigkeit umkehren
  const vn = (ball.vx - st.vx) * nx + (ball.vy - st.vy) * ny;
  if (vn < 0) {
    ball.vx -= (1 + MOVER_BOUNCE) * vn * nx;
    ball.vy -= (1 + MOVER_BOUNCE) * vn * ny;
  }
  capSpeed(ball);
  return true;
}

const SWEEP_SAMPLES = 120;

/** Vorab abgetastete Lagen über eine Periode (für „liegt im Fahrweg?“). */
function sweepOf(m) {
  if (m._sweep) return m._sweep;
  const period = (Math.PI * 2) / Math.abs(m.speed);
  const pts = Array.from({ length: SWEEP_SAMPLES }, (_, i) => moverState(m, (i / SWEEP_SAMPLES) * period));
  Object.defineProperty(m, '_sweep', { value: pts, enumerable: false });
  return pts;
}

/** Liegt ein ruhender Ball (Mittelpunkt x,y) irgendwann im Weg dieses Hindernisses? */
export function inSweep(m, x, y, margin = 3) {
  return sweepOf(m).some((st) => moverGap(st, x, y).d < BALL_R + margin);
}

function segsCross([ax, ay], [bx, by], [cx, cy], [dx, dy]) {
  const o = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return o(ax, ay, bx, by, cx, cy) !== o(ax, ay, bx, by, dx, dy) && o(cx, cy, dx, dy, ax, ay) !== o(cx, cy, dx, dy, bx, by);
}

/** Freier Ruheplatz? (kein Fahrweg, kein Wasser, nicht an Banden/Bumpern, ohne eine Bande zu überqueren) */
export function restSpotOk(course, from, [x, y]) {
  if (course.movers?.some((m) => inSweep(m, x, y))) return false;
  const z = zoneAt(course, x, y)?.type;
  if (z === 'water' || z === 'boost' || z === 'belt') return false;
  for (const [a, b] of segmentsOf(course)) {
    const [cx, cy] = closestOnSeg(x, y, [a, b]);
    if (Math.hypot(x - cx, y - cy) < BALL_R + 3) return false;
    if (segsCross(from, [x, y], a, b)) return false;
  }
  for (const b of course.bumpers ?? []) if (Math.hypot(x - b.x, y - b.y) < b.r + BALL_R + 3) return false;
  return true;
}

/**
 * Bleibt der Ball im Fahrweg eines beweglichen Hindernisses liegen, wird er wie beim echten Minigolf
 * an die nächste freie Stelle gelegt (Spiralsuche, deterministisch).
 */
function clearOfMovers(course, ball) {
  if (!course.movers.some((m) => inSweep(m, ball.x, ball.y, 0))) return;
  const from = [ball.x, ball.y];
  for (let r = 8; r <= 400; r += 8) {
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      const p = [ball.x + Math.cos(a) * r, ball.y + Math.sin(a) * r];
      if (restSpotOk(course, from, p)) {
        ball.x = p[0];
        ball.y = p[1];
        ball.moved = true;
        return;
      }
    }
  }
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
export function simulateShot(course, start, angle, power, maxSeconds = 20, t0 = 0) {
  const ball = makeBall(start);
  shoot(ball, angle, power);
  let t = t0;
  maxSeconds += t0;
  let last = null;
  while (ball.moving && t < maxSeconds) {
    const e = step(course, ball, t);
    if (e) last = e;
    t += STEP;
  }
  if (ball.moving) { ball.moving = false; ball.vx = ball.vy = 0; }
  return { ball, event: last, seconds: t - t0 };
}
