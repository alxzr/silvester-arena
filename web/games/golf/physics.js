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
//
// Ball-Modell:
//   • Nach dem Schlag gleitet der Ball kurz, die Reibung dreht ihn an, dann rollt er (v = Tempo, r = Rolltempo).
//   • Der Rollwiderstand bremst gleichmäßig; Eis, Schnee, Gefälle und Band haben eigene Werte (SURFACE).
//   • Banden: Je härter der Aufprall, desto mehr Schwung geht verloren; Reibung bremst längs der Bande.
//   • Loch: echte Kante mit Schwerkraft. Langsame Bälle fallen hinein, schnelle streifen die Kante (Ereignis 'rim')
//     und verlieren Schwung. z ist die Höhe des Balls über dem Rasen (im Loch negativ).
//   • Bälle untereinander (collideBalls): gleiche Masse, der Schwung längs der Stoßlinie geht samt Drall auf den anderen
//     über. Es kommt nie Energie dazu, auch nicht bei Kettenstößen. Wer mit wem stoßen darf, entscheidet logic.js.
//   • Einzelne Zwischenwände haben die halbe Dicke BEAM, geschlossene Banden liegen genau auf ihrer Linie.

export const FIELD = { w: 1600, h: 900 };
export const BALL_R = 11;
export const HOLE_R = 19;
export const STEP = 1 / 240;

/** Fallbeschleunigung: echt wären rund 5000 (1 Einheit ≈ 1,95 mm) – bewusst höher, damit das Loch verzeiht. */
const G = 9500;
/** Halbe Dicke der Zwischenwände (offene Linienzüge in walls). */
export const BEAM = 5;
const SPINNER_HALF = 7; // halbe Dicke des Propeller-Balkens
// mu: Haftung beim Gleiten · a, b: Rollwiderstand a + b·v (Einheiten/s²)
const SURFACE = {
  normal: { mu: 1500, a: 430, b: 0 },
  ice: { mu: 130, a: 26, b: 0.1 },
  snow: { mu: 1800, a: 800, b: 2.2 },
  boost: { mu: 1500, a: 70, b: 0.9 },
  belt: { mu: 1700, a: 430, b: 0 }, // rollt wie auf Rasen, nur fährt der Boden mit
};
const STOP_SPEED = 6;
const BOOST_ACCEL = 1400;
const KICK_SPEED = 520; // Mindest-Rückstoß eines Gummi-Bumpers
const CONTACT = 12; // sanftere Berührungen sind kein Aufprall (kein Ereignis, kein Ton)
/** Rückprall Ball gegen Ball (1 = verlustfrei). */
export const BALL_BOUNCE = 0.9;
const SPEED_CAP = 1800; // nie schneller (7,5 Einheiten je Schritt < Ballradius: kein Tunneln durch Banden)
// Kommt der Ball in STUCK_S Sekunden nicht STUCK_DIST weit, liegt er: Band oder Gefälle drückt ihn gegen eine
// Bande, oder er tänzelt mit Drall an der Bandkante hin und her.
const STUCK_S = 1;
const STUCK_DIST = 8;
export const MAX_ROLL = 30; // Sicherheitsnetz: nach so vielen Sekunden bleibt jeder Ball liegen

/**
 * Rollweite eines freien Schlags auf Rasen (Einheiten) für eine Schlagstärke 0..1. Die Formel stammt vom
 * früheren Reibungsmodell – so reicht jede Stärke am Handy so weit, wie es alle gewohnt sind.
 */
export function reach(power) {
  const p = Math.max(0, Math.min(1, power));
  const v = 1500 * (0.04 + 0.96 * p * p ** 0.35); // feinere Kontrolle bei kleinen Schlägen
  return v / 1.15 - (60 / 1.15 ** 2) * Math.log(1 + (1.15 * v) / 60);
}

/** Abschlagtempo, das auf Rasen genau reach(power) ergibt: Gleiten bis 5/7 des Tempos, dann Rollen. */
export function launchSpeed(power) {
  const { mu, a } = SURFACE.normal;
  return Math.sqrt(reach(power) / (12 / 49 / mu + 25 / 98 / a));
}

/** Erzeugt einen Ball an Position p. vx/vy: Tempo, rx/ry: Rolltempo, z/vz: Höhe, hit: Härte des letzten Aufpralls. */
export function makeBall([x, y]) {
  return { x, y, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, hit: 0, moving: false, sunk: false, lastRest: [x, y] };
}

/** Ball sofort anhalten und auf den Boden legen. */
export function halt(ball) {
  ball.vx = ball.vy = ball.vz = ball.rx = ball.ry = ball.z = 0;
  ball.moving = false;
}

export function shoot(ball, angle, power) {
  const speed = launchSpeed(power);
  halt(ball);
  ball.vx = Math.cos(angle) * speed;
  ball.vy = Math.sin(angle) * speed;
  ball.moving = true;
  markRest(ball);
}

/** Ruheplatz vor einem Schlag merken: Von hier geht es nach Wasser weiter, und MAX_ROLL zählt neu. */
export function markRest(ball) {
  ball.lastRest = [ball.x, ball.y];
  ball.restLock = ball.portalLock ?? null; // lag der Ball im Kamin-Ausgang, gilt die Sperre nach Wasser wieder
  ball.rollTime = 0;
  ball.still = null;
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

/** Alle Bandenstücke der Bahn mit ihrer halben Dicke: {seg:[[x,y],[x,y]], half}. Wird gecacht. */
export function wallsOf(course) {
  if (course._walls) return course._walls;
  const list = [];
  for (const w of course.walls) {
    const pts = w.points ?? w;
    const half = w.closed ? 0 : BEAM;
    for (let i = 0; i < pts.length - 1; i++) list.push({ seg: [pts[i], pts[i + 1]], half });
    if (w.closed) list.push({ seg: [pts[pts.length - 1], pts[0]], half });
  }
  Object.defineProperty(course, '_walls', { value: list, enumerable: false });
  return list;
}

/** Nur die Mittellinien der Banden (ohne Spinner). */
export function segmentsOf(course) {
  return wallsOf(course).map((w) => w.seg);
}

// ---------- Stöße ----------

/**
 * Stoß an einer Fläche mit Normale n (zum Ball) und Flächengeschwindigkeit s.
 * e0: Rückprall bei sanfter Berührung, f: Reibung längs der Fläche.
 * @returns {number} Aufpralltempo (0 = Ball entfernt sich schon)
 */
function bounce(ball, nx, ny, sx, sy, e0, f) {
  const rvx = ball.vx - sx;
  const rvy = ball.vy - sy;
  const hit = -(rvx * nx + rvy * ny);
  if (hit <= 0) return 0;
  const e = e0 - 0.14 * Math.min(1, hit / 1200); // harter Aufprall verliert anteilig mehr
  const vt = -rvx * ny + rvy * nx;
  const rest = vt - Math.sign(vt) * Math.min(Math.abs(vt) * 0.28, f * (1 + e) * hit);
  ball.vx = sx + e * hit * nx - rest * ny;
  ball.vy = sy + e * hit * ny + rest * nx;
  // Drall: die Rollbewegung dreht an der Bande nur teilweise um – der Ball „zieht“ kurz nach
  const rn = ball.rx * nx + ball.ry * ny;
  if (rn < 0) {
    ball.rx -= 1.4 * rn * nx;
    ball.ry -= 1.4 * rn * ny;
  }
  ball.hit = hit;
  return hit;
}

/** Ball aus einem runden Körper (Mittelpunkt/nächster Punkt cx,cy, Radius r) schieben und abprallen lassen. -1 = keine Berührung. */
function collideRound(ball, cx, cy, r, e, f, sx = 0, sy = 0) {
  let nx = ball.x - cx;
  let ny = ball.y - cy;
  let d = Math.hypot(nx, ny);
  if (d >= BALL_R + r) return -1;
  if (d < 1e-9) { // genau in der Mitte: in Laufrichtung des Hindernisses hinaus
    nx = sx || (sy ? 0 : 1);
    ny = sy;
    d = Math.hypot(nx, ny);
  }
  nx /= d;
  ny /= d;
  ball.x = cx + nx * (BALL_R + r);
  ball.y = cy + ny * (BALL_R + r);
  return bounce(ball, nx, ny, sx, sy, e, f);
}

/** Banden, Bumper, Propeller und bewegliche Hindernisse. */
function stepObstacles(course, ball, t) {
  let event = null;
  for (const { seg, half } of wallsOf(course)) {
    const [cx, cy] = closestOnSeg(ball.x, ball.y, seg);
    if (collideRound(ball, cx, cy, half, 0.84, 0.16) > CONTACT) event = 'wall';
  }
  for (const b of course.bumpers ?? []) {
    const hit = collideRound(ball, b.x, b.y, b.r, 0.9, 0.12);
    if (hit < 0) continue;
    if (hit > CONTACT) event = 'bump';
    if (b.kick) {
      // Gummi-Bumper: mindestens KICK_SPEED vom Mittelpunkt weg
      const nx = (ball.x - b.x) / (b.r + BALL_R);
      const ny = (ball.y - b.y) / (b.r + BALL_R);
      const vn = ball.vx * nx + ball.vy * ny;
      if (vn < KICK_SPEED) {
        ball.vx += (KICK_SPEED - vn) * nx;
        ball.vy += (KICK_SPEED - vn) * ny;
      }
      event = 'kick';
    }
  }
  for (const s of course.spinners ?? []) {
    // der Balken nimmt den Ball mit dem Tempo der Berührstelle mit
    const [cx, cy] = closestOnSeg(ball.x, ball.y, spinnerSegment(s, t));
    if (collideRound(ball, cx, cy, SPINNER_HALF, 0.8, 0.2, -(cy - s.y) * s.speed, (cx - s.x) * s.speed) > CONTACT) event = 'bump';
  }
  for (const m of course.movers ?? []) {
    const st = moverState(m, t);
    const { cx, cy } = moverGap(st, ball.x, ball.y);
    if (collideRound(ball, cx, cy, st.r, 0.84, 0.12, st.vx, st.vy) > CONTACT) event = 'mover';
  }
  capSpeed(ball);
  return event;
}

function capSpeed(ball) {
  const v = Math.hypot(ball.vx, ball.vy);
  if (v > SPEED_CAP) {
    ball.vx *= SPEED_CAP / v;
    ball.vy *= SPEED_CAP / v;
  }
}

/** Ball verschieben, aber nie durch eine Bande. */
function nudge(course, ball, dx, dy) {
  const to = [ball.x + dx, ball.y + dy];
  if (wallsOf(course).some(({ seg }) => segsCross([ball.x, ball.y], to, ...seg))) return;
  [ball.x, ball.y] = to;
}

/**
 * Zwei Bälle auseinanderschieben und abprallen lassen. Ein liegender Ball rollt erst ab einem richtigen Aufprall los
 * (über CONTACT); sonst ist er ein Hindernis – ein Band, das einen Ball dagegendrückt, weckt ihn also nicht ewig neu.
 * @returns {number} Aufpralltempo (0 = keine oder nur sanfte Berührung)
 */
export function collideBalls(course, a, b) {
  if (!a.moving && !b.moving) return 0;
  let nx = b.x - a.x;
  let ny = b.y - a.y;
  const dz = b.z - a.z;
  const reach2 = 4 * BALL_R * BALL_R - dz * dz; // hüpft einer, berühren sie sich erst näher
  const d2 = nx * nx + ny * ny;
  if (reach2 <= 0 || d2 >= reach2) return 0;
  let d = Math.sqrt(d2);
  const gap = Math.sqrt(reach2) - d;
  if (d < 1e-6) { // genau aufeinander (Kamin-Ausgang): in Laufrichtung stoßen
    nx = a.vx - b.vx;
    ny = a.vy - b.vy;
    d = Math.hypot(nx, ny);
    if (d < 1e-6) nx = d = 1;
  }
  nx /= d;
  ny /= d;
  const both = a.moving && b.moving;
  const hit = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  const spin = (a.rx - b.rx) * nx + (a.ry - b.ry) * ny;
  if (both) {
    nudge(course, a, (-nx * gap) / 2, (-ny * gap) / 2);
    nudge(course, b, (nx * gap) / 2, (ny * gap) / 2);
  } else if (a.moving) nudge(course, a, -nx * gap, -ny * gap);
  else nudge(course, b, nx * gap, ny * gap);
  const push = (key, k, j) => {
    a[`${key}x`] -= k * nx;
    a[`${key}y`] -= k * ny;
    b[`${key}x`] += j * nx;
    b[`${key}y`] += j * ny;
  };
  if (!both && hit <= CONTACT) {
    // an einem liegenden Ball bleibt der andere einfach stehen
    const share = (v) => (v > 0 ? [a.moving ? v : 0, a.moving ? 0 : v] : [0, 0]);
    push('v', ...share(hit));
    push('r', ...share(spin));
    return 0;
  }
  const k = (1 + BALL_BOUNCE) / 2;
  if (hit > 0) push('v', k * hit, k * hit);
  if (spin > 0) push('r', k * spin, k * spin); // der Drall geht mit: Der Getroffene rollt gleich satt los
  for (const ball of [a, b]) {
    capSpeed(ball);
    if (ball.moving) continue;
    ball.moving = true;
    ball.still = null;
  }
  return hit > CONTACT ? hit : 0;
}

/** Läge ein Ball bei (x, y) auf einem der anderen? margin: gewünschte Luft */
export function onBall(others, ball, x, y, margin = 0) {
  return !!others?.some((o) => o !== ball && !o.sunk && !o.off && Math.hypot(o.x - x, o.y - y) < 2 * BALL_R + margin);
}

// ---------- Rasen und Loch ----------

/** Hangkraft eines Gefälles läuft am Rand weich an (gewölbter Übergang statt Kante). */
function slopeFactor(z, x, y) {
  let d = Infinity;
  for (let i = 0, j = z.poly.length - 1; i < z.poly.length; j = i++) {
    const [cx, cy] = closestOnSeg(x, y, [z.poly[j], z.poly[i]]);
    d = Math.min(d, Math.hypot(x - cx, y - cy));
  }
  const k = Math.min(1, d / 45);
  return 0.25 + 0.75 * k * k * (3 - 2 * k);
}

/** Schub, Gleitreibung und Rollwiderstand, solange der Ball auf dem Boden liegt. */
function stepGround(ball, zone, t, dt) {
  const sf = SURFACE[zone?.type] ?? SURFACE.normal;
  let bx = 0; // Tempo des Untergrunds (Förderband)
  let by = 0;
  let acc = 0;
  if (zone?.type === 'boost') acc = (zone.accel ?? BOOST_ACCEL) * (zone.look === 'slope' ? slopeFactor(zone, ball.x, ball.y) : 1);
  else if (zone?.type === 'wind') acc = windAccel(zone, t);
  else if (zone?.type === 'belt') {
    bx = zone.dir[0] * zone.speed;
    by = zone.dir[1] * zone.speed;
  }
  if (acc) {
    const ax = zone.dir[0] * acc * dt;
    const ay = zone.dir[1] * acc * dt;
    ball.vx += ax;
    ball.vy += ay;
    ball.rx += ax;
    ball.ry += ay;
  }
  // Gleiten: die Unterseite rutscht mit s über den Boden; Reibung bremst v und dreht den Ball an (Kugel: Faktor 5/2)
  const sx = ball.vx - bx - ball.rx;
  const sy = ball.vy - by - ball.ry;
  const s = Math.hypot(sx, sy);
  if (s > 1e-6) {
    const dv = Math.min(sf.mu * dt, s / 3.5) / s;
    ball.vx -= sx * dv;
    ball.vy -= sy * dv;
    ball.rx += sx * dv * 2.5;
    ball.ry += sy * dv * 2.5;
  }
  if (s >= 2) return;
  // Rollwiderstand gegen den Boden bzw. das Band
  const wx = ball.vx - bx;
  const wy = ball.vy - by;
  const w = Math.hypot(wx, wy);
  if (w === 0) return;
  const k = Math.max(0, w - (sf.a + sf.b * w) * dt) / w;
  ball.vx = bx + wx * k;
  ball.vy = by + wy * k;
  ball.rx *= k;
  ball.ry *= k;
}

/** Lochkante und Boden: der Ball stützt sich an der Kante ab, bis sein Mittelpunkt darunter liegt. */
function stepHole([hx, hy], ball) {
  const dh = Math.hypot(ball.x - hx, ball.y - hy);
  if (dh >= HOLE_R) {
    if (ball.z < 0) {
      ball.z = 0;
      ball.vz = ball.vz < -90 ? -0.3 * ball.vz : 0;
    } else if (ball.vz <= 0 && ball.z < 0.05) ball.z = ball.vz = 0;
    return null;
  }
  let event = null;
  const ux = dh ? (ball.x - hx) / dh : 1;
  const uy = dh ? (ball.y - hy) / dh : 0;
  const h = HOLE_R - dh; // waagerechter Abstand zur Kante
  const v = ball.z + BALL_R; // Höhe des Mittelpunkts über der Kante
  const d = Math.hypot(h, v);
  if (d < BALL_R && v > -BALL_R) {
    // Normale: weg von der Kante (nach innen und oben)
    const nh = h / d;
    const nv = v / d;
    ball.x -= ux * nh * (BALL_R - d);
    ball.y -= uy * nh * (BALL_R - d);
    ball.z += nv * (BALL_R - d);
    const vn = -(ball.vx * ux + ball.vy * uy) * nh + ball.vz * nv;
    if (vn < 0) {
      const j = -1.12 * vn;
      ball.vx -= ux * nh * j;
      ball.vy -= uy * nh * j;
      ball.vz += nv * j;
      if (vn < -60) {
        event = 'rim';
        ball.hit = -vn;
      }
    }
  }
  if (ball.z < -BALL_R) {
    halt(ball);
    ball.sunk = true;
    return 'sunk';
  }
  return event;
}

/**
 * Ein Physikschritt für einen Ball. t = Simulationszeit (für alles Bewegliche); others: Bälle, auf die er beim
 * Aufräumen aus dem Fahrweg nicht gelegt werden darf (Stöße untereinander rechnet collideBalls).
 * @returns {null|'sunk'|'water'|'stopped'|'wall'|'bump'|'kick'|'mover'|'portal'|'rim'} Ereignis dieses Schritts
 */
export function step(course, ball, t, dt = STEP, others = null) {
  if (!ball.moving || ball.sunk) return null;
  const [hx, hy] = course.hole;
  if (ball.z <= 0 && Math.hypot(ball.x - hx, ball.y - hy) >= HOLE_R) stepGround(ball, zoneAt(course, ball.x, ball.y), t, dt);
  else ball.vz -= G * dt;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;

  let event = stepHole(course.hole, ball);
  if (event === 'sunk') return event;
  event = stepObstacles(course, ball, t) ?? event;
  event = stepPortals(course, ball) ?? event;

  const here = zoneAt(course, ball.x, ball.y)?.type;
  if (here === 'water' && ball.z <= 0) {
    ball.splashAt = [ball.x, ball.y];
    [ball.x, ball.y] = ball.lastRest;
    ball.portalLock = ball.restLock ?? null; // sonst beamt der nächste Schlag sofort zurück
    halt(ball);
    return 'water';
  }

  ball.rollTime = (ball.rollTime ?? 0) + dt;
  const onGround = ball.z === 0 && Math.hypot(ball.x - hx, ball.y - hy) >= HOLE_R;
  const driven = here === 'boost' || here === 'belt'; // dort schiebt der Untergrund auch einen stehenden Ball wieder an
  const slow = !driven && Math.hypot(ball.vx, ball.vy) < STOP_SPEED;
  if ((onGround && (slow || isStuck(ball))) || ball.rollTime > MAX_ROLL) {
    halt(ball);
    if (course.movers?.length) clearOfMovers(course, ball, others);
    return 'stopped';
  }
  return event;
}

/** Kommt der Ball nicht mehr vom Fleck? */
function isStuck(ball) {
  const s = ball.still;
  if (s && Math.hypot(ball.x - s.x, ball.y - s.y) < STUCK_DIST) return ball.rollTime - s.at > STUCK_S;
  ball.still = { x: ball.x, y: ball.y, at: ball.rollTime };
  return false;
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

/** Freier Ruheplatz? (kein Fahrweg, kein Wasser, nicht an Banden/Bumpern, Loch oder Kamin, ohne eine Bande zu überqueren) */
export function restSpotOk(course, from, [x, y]) {
  if (course.movers?.some((m) => inSweep(m, x, y))) return false;
  const z = zoneAt(course, x, y)?.type;
  if (z === 'water' || z === 'boost' || z === 'belt') return false;
  for (const { seg, half } of wallsOf(course)) {
    const [cx, cy] = closestOnSeg(x, y, seg);
    if (Math.hypot(x - cx, y - cy) < half + BALL_R + 3) return false;
    if (segsCross(from, [x, y], ...seg)) return false;
  }
  if (Math.hypot(x - course.hole[0], y - course.hole[1]) < HOLE_R + 3) return false;
  for (const p of course.portals ?? []) {
    for (const q of [p.a, p.b]) if (Math.hypot(x - q[0], y - q[1]) < (p.r ?? PORTAL_R) + 3) return false;
  }
  for (const b of course.bumpers ?? []) if (Math.hypot(x - b.x, y - b.y) < b.r + BALL_R + 3) return false;
  return true;
}

/** Nächste freie Stelle um from (Spiralsuche, deterministisch), auf der auch keiner der anderen Bälle liegt; null = keine. */
export function freeSpot(course, from, ball = null, others = null, max = 400) {
  for (let r = 8; r <= max; r += 8) {
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      const p = [from[0] + Math.cos(a) * r, from[1] + Math.sin(a) * r];
      if (!onBall(others, ball, ...p, 1) && restSpotOk(course, from, p)) return p;
    }
  }
  return null;
}

/** Bleibt der Ball im Fahrweg eines beweglichen Hindernisses liegen, wird er wie beim echten Minigolf an die nächste freie Stelle gelegt. */
function clearOfMovers(course, ball, others) {
  if (!course.movers.some((m) => inSweep(m, ball.x, ball.y, 0))) return;
  const p = freeSpot(course, [ball.x, ball.y], ball, others);
  if (!p) return;
  [ball.x, ball.y] = p;
  ball.moved = true;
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
  if (ball.moving) halt(ball);
  return { ball, event: last, seconds: t - t0 };
}
