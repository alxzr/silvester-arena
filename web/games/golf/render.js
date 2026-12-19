// Neujahrs-Minigolf – Grafik. Statisches wird einmal pro Bahn vorgezeichnet (paintCourse),
// pro Frame kommen nur Lichterketten, Fahne, Bälle, Spuren und Schneefall dazu.
// Bewusst ohne shadowBlur im Frame-Loop: der TV ist ein schwaches Android-WebView.
import { FIELD, BALL_R, HOLE_R, PORTAL_R, spinnerSegment } from './physics.js';

const TAU = Math.PI * 2;

// ---------- Hilfen ----------
export function seeded(seed) {
  let s = (seed * 9301 + 49297) % 233280;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function path(g, pts, closed) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  if (closed) g.closePath();
}

function bounds(poly) {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segDist(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function wallSegments(c) {
  const segs = [];
  for (const w of c.walls) {
    const pts = w.points ?? w;
    for (let i = 0; i < pts.length - 1; i++) segs.push([pts[i], pts[i + 1]]);
    if (w.closed) segs.push([pts[pts.length - 1], pts[0]]);
  }
  return segs;
}

/** Spielflächen: normalerweise die erste Bande; bei rooms:true alle geschlossenen (getrennte Räume). */
export function courseAreas(c) {
  return c.rooms ? c.walls.filter((w) => w.closed).map((w) => w.points) : [c.walls[0].points ?? c.walls[0]];
}

function areaPath(g, areas) {
  g.beginPath();
  for (const a of areas) {
    g.moveTo(a[0][0], a[0][1]);
    for (const [x, y] of a.slice(1)) g.lineTo(x, y);
    g.closePath();
  }
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v) => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f);
  const r = ch((n >> 16) & 255);
  const gg = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return `rgb(${r},${gg},${b})`;
}

// ---------- Statische Ebene ----------
/**
 * Zeichnet Umgebung, Rasen, Zonen, Loch, Abschlag, Banden, Hindernisse und Deko.
 * Gibt die Positionen der Lichterkette zurück (werden pro Frame funkelnd gezeichnet).
 */
export function paintCourse(g, c, holeNo) {
  const rnd = seeded(holeNo * 31 + 7);
  const areas = courseAreas(c);
  const segs = wallSegments(c);
  g.clearRect(0, 0, FIELD.w, FIELD.h);

  paintSurroundings(g, rnd);

  const world = Math.floor((holeNo-1)/3);
  paintLandscape(g, world, holeNo);
  // Schlagschatten der ganzen Anlage
  g.save();
  g.shadowColor = 'rgba(0, 0, 10, 0.6)';
  g.shadowBlur = 40;
  g.shadowOffsetY = 18;
  areaPath(g, areas);
  g.fillStyle = '#123b27';
  g.fill();
  g.restore();

  // Rasen
  g.save();
  areaPath(g, areas);
  g.clip();
  paintLawn(g, rnd);
  for (const z of c.zones ?? []) paintZone(g, z, rnd);
  // dunkle Kante an den Banden (Rasen liegt etwas tiefer)
  g.save();
  g.strokeStyle = 'rgba(0, 20, 8, 0.28)';
  g.lineJoin = 'round';
  for (const [w, a] of [[46, 0.5], [26, 0.7], [14, 1]]) {
    g.globalAlpha = a * 0.5;
    g.lineWidth = w;
    for (const wl of c.walls) path(g, wl.points ?? wl, wl.closed ?? false), g.stroke();
  }
  g.restore();
  // Flutlicht von oben
  const light = g.createRadialGradient(FIELD.w / 2, FIELD.h * 0.42, 80, FIELD.w / 2, FIELD.h / 2, FIELD.w * 0.62);
  light.addColorStop(0, 'rgba(255, 244, 214, 0.10)');
  light.addColorStop(1, 'rgba(0, 6, 20, 0.34)');
  g.fillStyle = light;
  g.fillRect(0, 0, FIELD.w, FIELD.h);
  g.restore();

  paintTee(g, c);
  paintCup(g, c.hole);

  // Innere Blöcke (Hecken mit Schneehaube)
  for (const w of c.rooms ? [] : c.walls.slice(1)) if (w.closed) paintBlock(g, w.points, rnd);

  paintWalls(g, c);
  for (const b of c.bumpers ?? []) paintBumper(g, b);

  // Schatten des Fahnenmasts
  const [hx, hy] = c.hole;
  g.save();
  g.strokeStyle = 'rgba(0, 10, 0, 0.32)';
  g.lineWidth = 5;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(hx + 4, hy + 2);
  g.lineTo(hx + 52, hy + 40);
  g.stroke();
  g.restore();

  // Deko außen herum: vorgegebene + zufällig verteilte Tannen, Büsche und Laternen
  const free = (x, y, r) => {
    if (x < 40 || x > FIELD.w - 40 || y - r * 3.6 < 4 || y > FIELD.h - 20) return false;
    for (const [px, py] of [[x, y], [x - r, y], [x + r, y], [x, y - r * 2.2], [x, y - r * 3.4], [x - r * 0.6, y - r], [x + r * 0.6, y - r]]) {
      if (areas.some((a) => inPoly(px, py, a))) return false;
      if (segs.some(([a, b]) => segDist(px, py, a, b) < 22)) return false;
    }
    return true;
  };
  const items = (c.decor ?? []).map((d) => ({ kind: 'tree', x: d.x, y: d.y, s: 1 }));
  for (let i = 0; i < 260 && items.length < 16; i++) {
    const x = 50 + rnd() * (FIELD.w - 100);
    const y = 60 + rnd() * (FIELD.h - 80);
    const roll = rnd();
    const kind = roll < 0.55 ? 'tree' : roll < 0.85 ? 'bush' : 'lantern';
    const s = kind === 'tree' ? 0.55 + rnd() * 0.4 : 0.8 + rnd() * 0.4;
    const r = kind === 'tree' ? 42 * s : kind === 'bush' ? 30 * s : 24;
    if (!free(x, y, r)) continue;
    if (items.some((o) => Math.hypot(o.x - x, o.y - y) < 90)) continue;
    items.push({ kind, x, y, s });
  }
  items.sort((a, b) => a.y - b.y);
  const lanterns = [];
  const chimneys = [];
  for (const it of items) {
    if (it.kind === 'tree' && (world === 1 || world === 3 || (world === 0 && it === items.find(o => o.kind === 'tree')))) {
      winterHouse(g, it, world);
      if (world===1) chimneys.push([it.x+20*it.s,it.y-96*it.s]);
    } else if (it.kind === 'tree') paintTree(g, it.x, it.y, it.s, rnd);
    else if (it.kind === 'bush') paintBush(g, it.x, it.y, it.s, rnd);
    else lanterns.push(paintLantern(g, it.x, it.y));
  }

  return { lights: lightChain(c, rnd), lanterns, world, chimneys };
}

export function winterSky(g, deco, time) {
  g.save();
  for (const [x,y] of deco.chimneys) {
    for(let i=0;i<4;i++) {
      const t=(time*.48+i/4+x)%1;
      g.fillStyle='#d5efff';
      g.globalAlpha=(1-t)*.26;
      g.beginPath();
      g.ellipse(x+Math.sin(7*t)*5+16*t,y-t*55,5+8*t,6+7*t,0,0,TAU);
      g.fill();
    }
  }
  g.restore();
}

function paintLandscape(g, world, hole) {
  const {w,h} = FIELD;
  g.save();
  const sky = g.createLinearGradient(0,0,0,h);
  sky.addColorStop(0,['#192f55','#652546','#264975','#381e5c'][world]);
  sky.addColorStop(.65,'#09162a00');
  g.fillStyle=sky;
  g.fillRect(0,0,w,h);
  const rnd=seeded(hole*71);
  if (world===2) {
    for(let i=0;i<13;i++) {
      const x=i*w/12, y=8+rnd()*90;
      g.fillStyle='#192847';
      path(g,[[x-200,170],[x,y],[x+200,170]],true); g.fill();
      g.fillStyle='#b8d5ee';
      path(g,[[x-55,y+(170-y)*.275],[x,y],[x+55,y+(170-y)*.275],[x,y+18]],true); g.fill();
    }
    g.fillStyle='#548dbc55'; g.fillRect(0,170,w,h-170);
    for(let i=0;i<180;i++) g.fillRect(rnd()*w,170+rnd()*(h-170),rnd()*90,2);
  } else if (world===3) {
    for(let x=0;x<w;x+=66) {
      const y=12+rnd()*110;
      g.fillStyle='#11132a'; g.fillRect(x,y,64,200-y);
      g.fillStyle='#fab772';
      for(let j=0;j<20;j++) if(rnd()<.42) g.fillRect(x+8+j%4*14,y+10+Math.floor(j/4)*18,6,9);
    }
  } else {
    for(let i=0;i<26;i++) {
      g.fillStyle='#d5efff44';g.beginPath();
      g.ellipse(45+i*29,h-45+Math.sin(i*.25)*16+i%2*13,9,5,.2,0,TAU);g.fill();
    }
  }
  g.restore();
}

function winterHouse(g, it, world) {
  g.save(); g.translate(it.x,it.y); g.scale(it.s,it.s);
  if (world===0) {
    for (const [y,r] of [[-25,25],[-61,17]]) {
      g.fillStyle='#e7f2ff';g.beginPath();g.arc(0,y,r,0,TAU);g.fill();
    }
    g.fillStyle='#13243b';g.fillRect(-21,-76,42,6);g.fillRect(-13,-93,26,18);
    g.fillRect(-8,-66,4,4);g.fillRect(5,-66,4,4);
    g.fillStyle='#f77a33';g.fillRect(-2,-59,18,4);
    g.fillStyle='#bd294f';g.fillRect(-18,-49,36,9);
  } else {
    if (world===1) {
      g.fillStyle='#704052';g.fillRect(14,-96,12,30);
      g.fillStyle='#fff';g.fillRect(12,-100,16,5);
    }
    g.fillStyle=world===1?'#864237':'#3e456c';g.fillRect(-34,-65,68,65);
    g.fillStyle='#ffcb73';g.fillRect(-27,-50,54,30);
    g.fillStyle='#542936';g.fillRect(-3,-51,6,33);
    g.fillStyle='#e1ecff';path(g,[[-41,-59],[0,-97],[41,-59]],true);g.fill();
    for(let i=0;i<8;i++){g.fillStyle=i%2?'#f7dd9c':'#b5354c';g.fillRect(-36+9*i,-62,9,10);}
  }
  g.restore();
}

function paintSurroundings(g, rnd) {
  // verschneiter Garten bei Nacht, zu den Rändern hin ausgeblendet
  const tmp = document.createElement('canvas');
  tmp.width = FIELD.w;
  tmp.height = FIELD.h;
  const s = tmp.getContext('2d');
  const base = s.createLinearGradient(0, 0, 0, FIELD.h);
  base.addColorStop(0, '#26304f');
  base.addColorStop(1, '#353f63');
  s.fillStyle = base;
  s.fillRect(0, 0, FIELD.w, FIELD.h);
  // Schneeverwehungen
  for (let i = 0; i < 26; i++) {
    const x = rnd() * FIELD.w;
    const y = rnd() * FIELD.h;
    const r = 80 + rnd() * 180;
    const d = s.createRadialGradient(x, y, 0, x, y, r);
    d.addColorStop(0, 'rgba(190, 205, 240, 0.16)');
    d.addColorStop(1, 'rgba(190, 205, 240, 0)');
    s.fillStyle = d;
    s.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Glitzern
  for (let i = 0; i < 700; i++) {
    s.fillStyle = `rgba(230, 240, 255, ${0.15 + rnd() * 0.45})`;
    const z = rnd() < 0.85 ? 1.5 : 2.5;
    s.fillRect(rnd() * FIELD.w, rnd() * FIELD.h, z, z);
  }
  // Rand weich ausblenden
  s.globalCompositeOperation = 'destination-in';
  // elliptisch, damit alle vier Ränder sicher auf 0 auslaufen
  s.translate(FIELD.w / 2, FIELD.h / 2);
  s.scale(1, FIELD.h / FIELD.w);
  const fade = s.createRadialGradient(0, 0, FIELD.w * 0.3, 0, 0, FIELD.w * 0.5);
  fade.addColorStop(0, 'rgba(0,0,0,1)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  s.fillStyle = fade;
  s.fillRect(-FIELD.w, -FIELD.w, FIELD.w * 2, FIELD.w * 2);
  g.drawImage(tmp, 0, 0);
}

function paintLawn(g, rnd) {
  const grad = g.createLinearGradient(0, 0, 0, FIELD.h);
  grad.addColorStop(0, '#2a8a55');
  grad.addColorStop(1, '#1b6a40');
  g.fillStyle = grad;
  g.fillRect(0, 0, FIELD.w, FIELD.h);
  // Mähstreifen (leicht schräg)
  g.save();
  g.translate(FIELD.w / 2, FIELD.h / 2);
  g.rotate(-0.12);
  for (let x = -FIELD.w; x < FIELD.w; x += 120) {
    g.fillStyle = 'rgba(255, 255, 220, 0.045)';
    g.fillRect(x, -FIELD.h, 60, FIELD.h * 2);
  }
  g.restore();
  // Halme
  g.lineWidth = 1.4;
  g.lineCap = 'round';
  for (let i = 0; i < 9000; i++) {
    const x = rnd() * FIELD.w;
    const y = rnd() * FIELD.h;
    const light = rnd() < 0.5;
    g.strokeStyle = light ? 'rgba(170, 230, 150, 0.10)' : 'rgba(0, 40, 15, 0.14)';
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 3, y - 3 - rnd() * 4);
    g.stroke();
  }
  // Raureif-Flecken
  for (let i = 0; i < 18; i++) {
    const x = rnd() * FIELD.w;
    const y = rnd() * FIELD.h;
    const r = 30 + rnd() * 70;
    const d = g.createRadialGradient(x, y, 0, x, y, r);
    d.addColorStop(0, 'rgba(220, 240, 255, 0.07)');
    d.addColorStop(1, 'rgba(220, 240, 255, 0)');
    g.fillStyle = d;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

function paintZone(g, z, rnd) {
  const b = bounds(z.poly);
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  g.save();
  if (z.type === 'ice') {
    path(g, z.poly, true);
    const ice = g.createLinearGradient(b.x0, b.y0, b.x1, b.y1);
    ice.addColorStop(0, '#d9f1ff');
    ice.addColorStop(0.5, '#9fd3f2');
    ice.addColorStop(1, '#c6e7fb');
    g.fillStyle = ice;
    g.globalAlpha = 0.9;
    g.fill();
    g.globalAlpha = 1;
    g.clip();
    // Tiefe: dunklere Schlieren
    for (let i = 0; i < 8; i++) {
      const x = b.x0 + rnd() * w;
      const y = b.y0 + rnd() * h;
      const r = 40 + rnd() * 90;
      const d = g.createRadialGradient(x, y, 0, x, y, r);
      d.addColorStop(0, 'rgba(60, 140, 200, 0.22)');
      d.addColorStop(1, 'rgba(60, 140, 200, 0)');
      g.fillStyle = d;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Risse
    g.strokeStyle = 'rgba(255,255,255,0.75)';
    g.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      let x = b.x0 + rnd() * w;
      let y = b.y0 + rnd() * h;
      let a = rnd() * TAU;
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        a += (rnd() - 0.5) * 1.2;
        x += Math.cos(a) * (14 + rnd() * 20);
        y += Math.sin(a) * (14 + rnd() * 20);
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // Spiegelung (diagonale Glanzstreifen)
    g.translate(cx, cy);
    g.rotate(-0.7);
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.fillRect(-w, -h * 0.18, w * 2, 16);
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.fillRect(-w, -h * 0.18 + 30, w * 2, 7);
    g.setTransform(1, 0, 0, 1, 0, 0);
    // Frostkante
    path(g, z.poly, true);
    g.strokeStyle = 'rgba(255,255,255,0.8)';
    g.lineWidth = 5;
    g.stroke();
  } else if (z.type === 'snow') {
    // weiche, aufgeworfene Schneefläche
    g.shadowColor = 'rgba(0, 10, 40, 0.35)';
    g.shadowBlur = 16;
    g.shadowOffsetY = 6;
    path(g, z.poly, true);
    const sn = g.createLinearGradient(b.x0, b.y0, b.x0, b.y1);
    sn.addColorStop(0, '#ffffff');
    sn.addColorStop(1, '#d6e2f5');
    g.fillStyle = sn;
    g.fill();
    g.shadowColor = 'transparent';
    g.clip();
    for (let i = 0; i < 22; i++) {
      const x = b.x0 + rnd() * w;
      const y = b.y0 + rnd() * h;
      const r = 18 + rnd() * 30;
      const d = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
      d.addColorStop(0, 'rgba(255,255,255,0.9)');
      d.addColorStop(0.7, 'rgba(235,242,255,0.4)');
      d.addColorStop(1, 'rgba(160,180,215,0.25)');
      g.fillStyle = d;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
    for (let i = 0; i < 120; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(150,175,215,0.45)' : 'rgba(255,255,255,0.9)';
      g.fillRect(b.x0 + rnd() * w, b.y0 + rnd() * h, 2, 2);
    }
  } else if (z.type === 'water') {
    // Uferkante aus Schnee/Steinen, dann tiefes Wasser
    path(g, z.poly, true);
    g.strokeStyle = '#e8eef8';
    g.lineWidth = 12;
    g.lineJoin = 'round';
    g.stroke();
    g.strokeStyle = 'rgba(80, 90, 110, 0.7)';
    g.setLineDash([6, 9]);
    g.lineWidth = 5;
    g.stroke();
    g.setLineDash([]);
    path(g, z.poly, true);
    const r = Math.max(w, h) / 2;
    const wa = g.createRadialGradient(cx, cy, 4, cx, cy, r);
    wa.addColorStop(0, '#08284f');
    wa.addColorStop(0.7, '#0f4680');
    wa.addColorStop(1, '#1e6aa8');
    g.fillStyle = wa;
    g.fill();
    g.clip();
    // Spiegelung des Himmels
    g.fillStyle = 'rgba(160, 210, 255, 0.16)';
    g.beginPath();
    g.ellipse(cx - w * 0.15, cy - h * 0.2, w * 0.35, h * 0.14, -0.3, 0, TAU);
    g.fill();
  } else if (z.type === 'boost') {
    path(g, z.poly, true);
    const bo = g.createLinearGradient(b.x0, b.y0, b.x1, b.y1);
    bo.addColorStop(0, 'rgba(255, 196, 64, 0.28)');
    bo.addColorStop(1, 'rgba(255, 120, 40, 0.22)');
    g.fillStyle = bo;
    g.fill();
    g.strokeStyle = 'rgba(255, 210, 90, 0.55)';
    g.lineWidth = 3;
    g.setLineDash([16, 10]);
    g.stroke();
    g.setLineDash([]);
  }
  g.restore();
}

function paintTee(g, c) {
  const [tx, ty] = c.tee;
  const [hx, hy] = c.hole;
  const ang = Math.atan2(hy - ty, hx - tx);
  g.save();
  g.translate(tx, ty);
  g.rotate(ang);
  // Kunstrasen-Matte
  g.fillStyle = 'rgba(0, 20, 8, 0.35)';
  roundRect(g, -40, -32, 80, 70, 10);
  g.fill();
  const mat = g.createLinearGradient(0, -34, 0, 34);
  mat.addColorStop(0, '#2f9e63');
  mat.addColorStop(1, '#1f7a49');
  g.fillStyle = mat;
  roundRect(g, -42, -34, 84, 68, 10);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 2;
  g.stroke();
  // Abschlagmarker
  for (const y of [-24, 24]) {
    g.fillStyle = '#c7202e';
    g.beginPath();
    g.arc(30, y, 6, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.beginPath();
    g.arc(28.5, y - 1.5, 2, 0, TAU);
    g.fill();
  }
  g.restore();
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function paintCup(g, [hx, hy]) {
  // gemähter Ring ums Loch
  const ring = g.createRadialGradient(hx, hy, HOLE_R, hx, hy, HOLE_R * 3.2);
  ring.addColorStop(0, 'rgba(120, 220, 140, 0.22)');
  ring.addColorStop(1, 'rgba(120, 220, 140, 0)');
  g.fillStyle = ring;
  g.beginPath();
  g.arc(hx, hy, HOLE_R * 3.2, 0, TAU);
  g.fill();
  // Becher
  g.fillStyle = '#05060a';
  g.beginPath();
  g.arc(hx, hy, HOLE_R, 0, TAU);
  g.fill();
  // Innenwand: oben sichtbar heller (Licht fällt hinein)
  g.save();
  g.beginPath();
  g.arc(hx, hy, HOLE_R, 0, TAU);
  g.clip();
  const wall = g.createLinearGradient(hx, hy - HOLE_R, hx, hy + HOLE_R);
  wall.addColorStop(0, '#000');
  wall.addColorStop(0.45, '#15181f');
  wall.addColorStop(1, '#5a6070');
  g.fillStyle = wall;
  g.beginPath();
  g.arc(hx, hy + 5, HOLE_R, 0, TAU);
  g.fill();
  g.fillStyle = '#020203';
  g.beginPath();
  g.arc(hx, hy - 3, HOLE_R * 0.82, 0, TAU);
  g.fill();
  g.restore();
  // weißer Becherrand
  g.strokeStyle = '#f3f5f8';
  g.lineWidth = 2.5;
  g.beginPath();
  g.arc(hx, hy, HOLE_R - 1, 0, TAU);
  g.stroke();
}

function paintBlock(g, pts, rnd) {
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.5)';
  g.shadowBlur = 18;
  g.shadowOffsetY = 10;
  path(g, pts, true);
  g.fillStyle = '#163d2a';
  g.fill();
  g.restore();
  g.save();
  path(g, pts, true);
  g.clip();
  const b = bounds(pts);
  // Heckenstruktur
  for (let i = 0; i < ((b.x1 - b.x0) * (b.y1 - b.y0)) / 90; i++) {
    const x = b.x0 + rnd() * (b.x1 - b.x0);
    const y = b.y0 + rnd() * (b.y1 - b.y0);
    g.fillStyle = rnd() < 0.5 ? 'rgba(40, 110, 60, 0.6)' : 'rgba(5, 30, 15, 0.5)';
    g.beginPath();
    g.arc(x, y, 3 + rnd() * 5, 0, TAU);
    g.fill();
  }
  // Schneehaube
  g.fillStyle = 'rgba(240, 246, 255, 0.85)';
  for (let i = 0; i < ((b.x1 - b.x0) * (b.y1 - b.y0)) / 260; i++) {
    const x = b.x0 + rnd() * (b.x1 - b.x0);
    const y = b.y0 + rnd() * (b.y1 - b.y0) * 0.7;
    g.beginPath();
    g.arc(x, y, 3 + rnd() * 6, 0, TAU);
    g.fill();
  }
  g.restore();
}

function paintWalls(g, c) {
  const all = c.walls.map((w) => [w.points ?? w, w.closed ?? false]);
  const strokeAll = (dx = 0, dy = 0) => {
    for (const [pts, closed] of all) {
      g.beginPath();
      g.moveTo(pts[0][0] + dx, pts[0][1] + dy);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0] + dx, pts[i][1] + dy);
      if (closed) g.closePath();
      g.stroke();
    }
  };
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // Schlagschatten
  g.strokeStyle = 'rgba(0, 8, 4, 0.45)';
  g.lineWidth = 20;
  g.shadowColor = 'rgba(0,0,0,0.5)';
  g.shadowBlur = 12;
  strokeAll(5, 8);
  g.shadowColor = 'transparent';
  // Holzbalken: dunkle Kante, Holz, Maserung, Lichtkante
  g.strokeStyle = '#4a2b17';
  g.lineWidth = 18;
  strokeAll();
  g.strokeStyle = '#8a5a33';
  g.lineWidth = 13;
  strokeAll();
  g.strokeStyle = 'rgba(60, 30, 10, 0.45)';
  g.lineWidth = 1.5;
  g.setLineDash([40, 14, 8, 22]);
  strokeAll(0, 2.5);
  g.setLineDash([]);
  g.strokeStyle = 'rgba(255, 214, 160, 0.45)';
  g.lineWidth = 3;
  strokeAll(0, -3);
  // Schneehaube (unregelmäßig)
  g.strokeStyle = 'rgba(248, 251, 255, 0.92)';
  g.lineWidth = 6;
  g.setLineDash([26, 58, 14, 90, 40, 70]);
  strokeAll(0, -3);
  g.lineWidth = 3.5;
  g.setLineDash([8, 80, 16, 120]);
  g.lineDashOffset = 37;
  strokeAll(1, -5);
  g.setLineDash([]);
  g.restore();
}

function paintBumper(g, b) {
  const { x, y, r } = b;
  g.save();
  // weicher Schatten
  const sh = g.createRadialGradient(x + 6, y + 9, r * 0.4, x + 6, y + 9, r * 1.35);
  sh.addColorStop(0, 'rgba(0,0,0,0.5)');
  sh.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = sh;
  g.beginPath();
  g.arc(x + 6, y + 9, r * 1.35, 0, TAU);
  g.fill();

  if (b.look === 'bottle') {
    // Sektflasche von oben: grünes Glas, goldene Folie am Hals, Korken
    const glass = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    glass.addColorStop(0, '#5fc48a');
    glass.addColorStop(0.5, '#1f6f3a');
    glass.addColorStop(1, '#0b3219');
    g.fillStyle = glass;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
    // Schulter
    g.strokeStyle = 'rgba(160, 255, 190, 0.25)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(x, y, r * 0.72, 0, TAU);
    g.stroke();
    // Folie
    const foil = g.createRadialGradient(x - 4, y - 5, 1, x, y, r * 0.48);
    foil.addColorStop(0, '#fff3b0');
    foil.addColorStop(0.55, '#e0b23a');
    foil.addColorStop(1, '#8c6414');
    g.fillStyle = foil;
    g.beginPath();
    g.arc(x, y, r * 0.48, 0, TAU);
    g.fill();
    // Korken mit Drahtkreuz
    g.fillStyle = '#c99a5b';
    g.beginPath();
    g.arc(x, y, r * 0.26, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(230,230,230,0.9)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x - r * 0.26, y);
    g.lineTo(x + r * 0.26, y);
    g.moveTo(x, y - r * 0.26);
    g.lineTo(x, y + r * 0.26);
    g.stroke();
    specular(g, x - r * 0.45, y - r * 0.5, r * 0.32);
  } else if (b.look === 'star') {
    const star = () => {
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const rr = i % 2 ? r * 0.5 : r * 1.05;
        const a = (i / 10) * TAU - Math.PI / 2;
        g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      g.closePath();
    };
    star();
    const gold = g.createLinearGradient(x - r, y - r, x + r, y + r);
    gold.addColorStop(0, '#fff1a6');
    gold.addColorStop(0.45, '#ffc933');
    gold.addColorStop(1, '#b77a0c');
    g.fillStyle = gold;
    g.fill();
    g.strokeStyle = '#8a5a06';
    g.lineWidth = 2;
    g.stroke();
    // Facetten
    g.strokeStyle = 'rgba(255,255,255,0.4)';
    g.lineWidth = 1.5;
    g.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU - Math.PI / 2;
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    g.stroke();
  } else if (b.look === 'clock') {
    // Taschenuhr: Messinggehäuse, Zifferblatt, Striche, Zeiger kurz vor zwölf
    const brass = g.createLinearGradient(x - r, y - r, x + r, y + r);
    brass.addColorStop(0, '#ffe39a');
    brass.addColorStop(0.5, '#c8952e');
    brass.addColorStop(1, '#6e4a10');
    g.fillStyle = brass;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
    const face = g.createRadialGradient(x - r * 0.2, y - r * 0.25, 2, x, y, r * 0.84);
    face.addColorStop(0, '#ffffff');
    face.addColorStop(1, '#e6dcc6');
    g.fillStyle = face;
    g.beginPath();
    g.arc(x, y, r * 0.84, 0, TAU);
    g.fill();
    g.strokeStyle = '#1c1146';
    g.lineCap = 'round';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const r0 = i % 3 ? r * 0.68 : r * 0.6;
      g.lineWidth = i % 3 ? 1.5 : 3;
      g.beginPath();
      g.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
      g.lineTo(x + Math.cos(a) * r * 0.76, y + Math.sin(a) * r * 0.76);
      g.stroke();
    }
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - r * 0.06, y - r * 0.45);
    g.stroke();
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - r * 0.12, y - r * 0.66);
    g.stroke();
    g.fillStyle = '#c7202e';
    g.beginPath();
    g.arc(x, y, 3.5, 0, TAU);
    g.fill();
    specular(g, x - r * 0.4, y - r * 0.45, r * 0.28);
  } else {
    const p = g.createRadialGradient(x - r * 0.35, y - r * 0.4, 2, x, y, r);
    p.addColorStop(0, '#ffb3d1');
    p.addColorStop(0.6, '#ff5fa2');
    p.addColorStop(1, '#a02060');
    g.fillStyle = p;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
    specular(g, x - r * 0.4, y - r * 0.45, r * 0.3);
  }
  g.restore();
}

function specular(g, x, y, r) {
  const s = g.createRadialGradient(x, y, 0, x, y, r);
  s.addColorStop(0, 'rgba(255,255,255,0.75)');
  s.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = s;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}

function paintTree(g, x, y, s, rnd) {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  // Schatten am Boden
  g.fillStyle = 'rgba(0, 0, 20, 0.35)';
  g.beginPath();
  g.ellipse(14, 4, 46, 12, 0, 0, TAU);
  g.fill();
  // Stamm
  g.fillStyle = '#3b2414';
  g.fillRect(-6, -14, 12, 18);
  // drei Etagen, jeweils mit Schneekante
  for (let i = 0; i < 3; i++) {
    const w = 84 - i * 20;
    const base = -10 - i * 40;
    const top = base - 62;
    const tg = g.createLinearGradient(-w / 2, 0, w / 2, 0);
    tg.addColorStop(0, '#1f5a3a');
    tg.addColorStop(0.55, '#123f28');
    tg.addColorStop(1, '#0a2a1a');
    g.fillStyle = tg;
    g.beginPath();
    g.moveTo(0, top);
    g.quadraticCurveTo(w * 0.18, base - 26, w / 2, base);
    g.quadraticCurveTo(0, base + 8, -w / 2, base);
    g.quadraticCurveTo(-w * 0.18, base - 26, 0, top);
    g.fill();
    // Schnee auf der Etage
    g.fillStyle = 'rgba(245, 249, 255, 0.92)';
    g.beginPath();
    g.moveTo(-w / 2 + 2, base - 1);
    for (let k = 0; k <= 6; k++) {
      const px = -w / 2 + 2 + (k / 6) * (w - 4);
      g.lineTo(px, base - 4 - (k % 2 ? 6 : 1) - rnd() * 3);
    }
    g.quadraticCurveTo(0, base + 6, -w / 2 + 2, base - 1);
    g.fill();
    g.beginPath();
    g.moveTo(0, top);
    g.lineTo(w * 0.09, top + 14);
    g.lineTo(-w * 0.12, top + 16);
    g.fill();
  }
  // Stern
  g.fillStyle = '#ffd34d';
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? 4 : 10;
    const a = (i / 10) * TAU - Math.PI / 2;
    g.lineTo(Math.cos(a) * rr, -144 + Math.sin(a) * rr);
  }
  g.fill();
  g.restore();
}

function paintBush(g, x, y, s, rnd) {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.fillStyle = 'rgba(0, 0, 20, 0.3)';
  g.beginPath();
  g.ellipse(8, 4, 38, 10, 0, 0, TAU);
  g.fill();
  for (const [dx, dy, r] of [[-18, -10, 18], [16, -10, 18], [0, -22, 22]]) {
    const bg = g.createRadialGradient(dx - 6, dy - 8, 2, dx, dy, r);
    bg.addColorStop(0, '#2c6b45');
    bg.addColorStop(1, '#0d2e1d');
    g.fillStyle = bg;
    g.beginPath();
    g.arc(dx, dy, r, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(245, 249, 255, 0.92)';
    g.beginPath();
    g.ellipse(dx - 2, dy - r * 0.62, r * 0.75, r * 0.38, 0, Math.PI, TAU);
    g.fill();
  }
  // ein paar rote Beeren
  g.fillStyle = '#d8283a';
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.arc(-20 + rnd() * 40, -16 + rnd() * 12, 2.6, 0, TAU);
    g.fill();
  }
  g.restore();
}

function paintLantern(g, x, y) {
  g.save();
  g.fillStyle = 'rgba(0, 0, 20, 0.35)';
  g.beginPath();
  g.ellipse(x + 6, y + 2, 16, 5, 0, 0, TAU);
  g.fill();
  g.fillStyle = '#20242e';
  g.fillRect(x - 3, y - 54, 6, 56);
  g.fillRect(x - 10, y - 4, 20, 6);
  g.fillStyle = '#2b303c';
  g.beginPath();
  g.moveTo(x - 13, y - 66);
  g.lineTo(x + 13, y - 66);
  g.lineTo(x, y - 80);
  g.fill();
  g.fillStyle = '#ffe2a0';
  g.fillRect(x - 9, y - 66, 18, 14);
  g.fillStyle = 'rgba(245, 249, 255, 0.9)';
  g.beginPath();
  g.ellipse(x, y - 72, 9, 4, 0, Math.PI, TAU);
  g.fill();
  g.restore();
  return { x, y: y - 59 };
}

// ---------- Lichterkette ----------
const LIGHT_COLORS = ['#ffd75e', '#ff5f6d', '#6dff9e', '#6fb8ff', '#ffd75e', '#ff9ff3'];

function lightChain(c, rnd) {
  const lights = [];
  const outer = courseAreas(c);
  for (const pts of outer) {
    const ring = [...pts, pts[0]];
    let carry = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[i + 1];
      const len = Math.hypot(bx - ax, by - ay);
      for (let d = carry; d < len; d += 44) {
        const t = d / len;
        lights.push({
          x: ax + (bx - ax) * t,
          y: ay + (by - ay) * t - 2,
          color: LIGHT_COLORS[lights.length % LIGHT_COLORS.length],
          phase: rnd() * TAU,
          speed: 1.2 + rnd() * 2,
        });
        carry = d + 44 - len;
      }
    }
  }
  return lights;
}

const glowCache = new Map();
function glowSprite(color, size = 30) {
  const key = color + size;
  if (glowCache.has(key)) return glowCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = cv.height = size * 2;
  const s = cv.getContext('2d');
  const gr = s.createRadialGradient(size, size, 0, size, size, size);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.12, color);
  gr.addColorStop(0.35, color + '66');
  gr.addColorStop(1, color + '00');
  s.fillStyle = gr;
  s.fillRect(0, 0, size * 2, size * 2);
  glowCache.set(key, cv);
  return cv;
}

export function drawLights(g, deco, t) {
  if (!deco) return;
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (const l of deco.lights) {
    const a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * l.speed + l.phase));
    g.globalAlpha = a;
    g.drawImage(glowSprite(l.color, 22), l.x - 22, l.y - 22);
  }
  g.globalCompositeOperation = 'source-over';
  for (const l of deco.lights) {
    g.globalAlpha = 1;
    g.fillStyle = '#1a1a1a';
    g.fillRect(l.x - 1, l.y - 6, 2, 3);
    g.fillStyle = l.color;
    g.beginPath();
    g.ellipse(l.x, l.y, 3.2, 4.2, 0, 0, TAU);
    g.fill();
  }
  g.globalCompositeOperation = 'lighter';
  for (const p of deco.lanterns) {
    g.globalAlpha = 0.75 + 0.1 * Math.sin(t * 7 + p.x);
    g.drawImage(glowSprite('#ffc861', 60), p.x - 60, p.y - 60);
  }
  g.restore();
}

// ---------- Dynamisches ----------
export function drawFlag(g, [hx, hy], t, holeNo) {
  const top = hy - 96;
  // Mast
  const pole = g.createLinearGradient(hx - 3, 0, hx + 3, 0);
  pole.addColorStop(0, '#9aa1ad');
  pole.addColorStop(0.5, '#ffffff');
  pole.addColorStop(1, '#7d8491');
  g.fillStyle = pole;
  g.fillRect(hx - 2.5, top, 5, 96);
  g.fillStyle = '#ffd34d';
  g.beginPath();
  g.arc(hx, top - 2, 5, 0, TAU);
  g.fill();
  // Tuch, das im Wind weht
  const w1 = Math.sin(t * 3.1) * 7;
  const w2 = Math.sin(t * 3.1 + 1.4) * 8;
  const fw = 64;
  const fh = 40;
  g.beginPath();
  g.moveTo(hx + 2, top + 2);
  g.bezierCurveTo(hx + fw * 0.35, top - 4 + w1, hx + fw * 0.65, top + 6 + w2, hx + fw, top + 4 + w2 * 0.6);
  g.lineTo(hx + fw - 2, top + fh + w2 * 0.6);
  g.bezierCurveTo(hx + fw * 0.65, top + fh + 2 + w2, hx + fw * 0.35, top + fh - 6 + w1, hx + 2, top + fh);
  g.closePath();
  const cloth = g.createLinearGradient(hx, 0, hx + fw, 0);
  cloth.addColorStop(0, '#d8306f');
  cloth.addColorStop(0.5 + w1 / 40, '#ff6fae');
  cloth.addColorStop(1, '#c42462');
  g.fillStyle = cloth;
  g.fill();
  g.fillStyle = '#fff';
  g.font = 'bold 24px Segoe UI, Roboto, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(holeNo), hx + fw * 0.5, top + fh / 2 + (w1 + w2) * 0.3);
  g.textBaseline = 'alphabetic';
}

const ballCache = new Map();
function ballSprite(color) {
  if (ballCache.has(color)) return ballCache.get(color);
  const R = BALL_R;
  const S = 4; // Überabtastung für weiche Kanten
  const size = (R + 2) * 2 * S;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const s = cv.getContext('2d');
  s.scale(S, S);
  const c = R + 2;
  const body = s.createRadialGradient(c - R * 0.4, c - R * 0.45, R * 0.1, c, c, R);
  body.addColorStop(0, shade(color, 0.75));
  body.addColorStop(0.45, color);
  body.addColorStop(1, shade(color, -0.45));
  s.fillStyle = body;
  s.beginPath();
  s.arc(c, c, R, 0, TAU);
  s.fill();
  // Dellen
  s.fillStyle = 'rgba(0,0,0,0.12)';
  for (let i = 0; i < 14; i++) {
    const a = i * 2.39996;
    const d = Math.sqrt((i + 0.5) / 14) * R * 0.82;
    s.beginPath();
    s.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, 1.1, 0, TAU);
    s.fill();
  }
  // Glanzpunkt
  s.fillStyle = 'rgba(255,255,255,0.9)';
  s.beginPath();
  s.ellipse(c - R * 0.38, c - R * 0.42, R * 0.28, R * 0.2, -0.6, 0, TAU);
  s.fill();
  s.strokeStyle = 'rgba(255,255,255,0.85)';
  s.lineWidth = 1.6;
  s.beginPath();
  s.arc(c, c, R - 0.4, 0, TAU);
  s.stroke();
  const out = { cv, size: size / S };
  ballCache.set(color, out);
  return out;
}

export function drawBall(g, x, y, color, alpha = 1, scale = 1) {
  g.save();
  g.globalAlpha = alpha * 0.5;
  g.fillStyle = '#000a05';
  g.beginPath();
  g.ellipse(x + 4, y + 5, BALL_R * 1.05 * scale, BALL_R * 0.8 * scale, 0.5, 0, TAU);
  g.fill();
  g.globalAlpha = alpha;
  const { cv, size } = ballSprite(color);
  const s = size * scale;
  g.drawImage(cv, x - s / 2, y - s / 2, s, s);
  g.restore();
}

export function drawTrail(g, pts, color) {
  if (pts.length < 2) return;
  g.save();
  g.lineCap = 'round';
  g.strokeStyle = color;
  for (let i = 1; i < pts.length; i++) {
    const f = i / pts.length;
    g.globalAlpha = f * 0.35;
    g.lineWidth = BALL_R * 1.6 * f;
    g.beginPath();
    g.moveTo(pts[i - 1][0], pts[i - 1][1]);
    g.lineTo(pts[i][0], pts[i][1]);
    g.stroke();
  }
  g.restore();
}

export function drawSpinner(g, s, time) {
  const [a, b] = spinnerSegment(s, time);
  g.save();
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.lineWidth = 18;
  g.beginPath();
  g.moveTo(a[0] + 5, a[1] + 8);
  g.lineTo(b[0] + 5, b[1] + 8);
  g.stroke();
  // Korkbalken
  g.strokeStyle = '#7a5230';
  g.lineWidth = 18;
  g.beginPath();
  g.moveTo(a[0], a[1]);
  g.lineTo(b[0], b[1]);
  g.stroke();
  g.strokeStyle = '#c8955a';
  g.lineWidth = 13;
  g.stroke();
  g.strokeStyle = 'rgba(255, 230, 190, 0.5)';
  g.lineWidth = 3;
  g.setLineDash([4, 9]);
  g.stroke();
  g.setLineDash([]);
  // Nabe
  g.fillStyle = '#8c6414';
  g.beginPath();
  g.arc(s.x, s.y, 11, 0, TAU);
  g.fill();
  g.fillStyle = '#ffd34d';
  g.beginPath();
  g.arc(s.x - 1.5, s.y - 1.5, 7, 0, TAU);
  g.fill();
  g.restore();
}

export function drawBoost(g, z, t) {
  const b = bounds(z.poly);
  const [dx, dy] = z.dir;
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const span = Math.abs(dx) > Math.abs(dy) ? b.x1 - b.x0 : b.y1 - b.y0;
  const ang = Math.atan2(dy, dx);
  g.save();
  path(g, z.poly, true);
  g.clip();
  g.translate(cx, cy);
  g.rotate(ang);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const offset = (t * 90) % 60;
  for (let x = -span / 2 - 60 + offset; x < span / 2 + 30; x += 60) {
    const f = Math.max(0, Math.min(1, (x + span / 2) / span));
    g.strokeStyle = `rgba(255, ${Math.round(220 - f * 110)}, 60, ${0.35 + f * 0.55})`;
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(x - 18, -26);
    g.lineTo(x + 6, 0);
    g.lineTo(x - 18, 26);
    g.stroke();
  }
  g.restore();
}

export const PORTAL_COLORS = ['#b46bff', '#38d9ff'];

export function drawPortal(g, x, y, r = PORTAL_R, color, t) {
  g.save();
  g.translate(x, y);
  // Kaminöffnung: Backsteinring
  g.fillStyle = '#7a2f22';
  g.beginPath();
  g.arc(0, 0, r * 1.12, 0, TAU);
  g.fill();
  g.strokeStyle = 'rgba(30, 10, 5, 0.6)';
  g.lineWidth = 1.5;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    g.beginPath();
    g.moveTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
    g.lineTo(Math.cos(a) * r * 1.12, Math.sin(a) * r * 1.12);
    g.stroke();
  }
  const glow = g.createRadialGradient(0, 0, 2, 0, 0, r * 0.95);
  glow.addColorStop(0, '#05081a');
  glow.addColorStop(0.6, color);
  glow.addColorStop(1, '#111');
  g.fillStyle = glow;
  g.beginPath();
  g.arc(0, 0, r * 0.92, 0, TAU);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 3;
  g.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    const a = t * 4 + (k * TAU) / 3;
    g.beginPath();
    g.arc(0, 0, r * 0.62, a, a + 1.1);
    g.stroke();
  }
  g.globalAlpha = 0.5;
  for (let k = 0; k < 3; k++) {
    const a = -t * 2.6 + (k * TAU) / 3;
    g.beginPath();
    g.arc(0, 0, r * 0.35, a, a + 0.9);
    g.stroke();
  }
  g.restore();
}

/** Ring-Effekte (Einlochen, Platsch): {x, y, t0, color} – endet nach 0,9 s. */
export function drawRipples(g, fx, t) {
  for (const f of fx) {
    const k = (t - f.t0) / 0.9;
    if (k < 0 || k > 1) continue;
    g.save();
    g.globalAlpha = 1 - k;
    g.fillStyle = f.color;
    for (let i=0;i<14;i++) {
      const a=i*TAU/14;
      g.beginPath();
      g.arc(f.x+Math.cos(a)*k*82,f.y+Math.sin(a)*k*34-240*k*(1-k),3+i%3,0,TAU);
      g.fill();
    }
    g.strokeStyle = f.color;
    g.lineWidth = 5 * (1 - k) + 1;
    for (const d of [0, 0.25]) {
      const kk = Math.max(0, k - d);
      g.beginPath();
      g.arc(f.x, f.y, 14 + kk * 70, 0, TAU);
      g.stroke();
    }
    g.restore();
  }
}

/** Leiser Schneefall über der Bahn – deterministisch aus der Zeit, ohne Zustand. */
const FLAKES = Array.from({ length: 70 }, (_, i) => {
  const r = seeded(i + 101);
  return { x: r() * FIELD.w, y: r() * FIELD.h, v: 18 + r() * 30, s: 1.2 + r() * 2.2, ph: r() * TAU };
});
export function drawSnow(g, t) {
  g.save();
  g.fillStyle = '#fff';
  for (const f of FLAKES) {
    const y = (f.y + t * f.v) % (FIELD.h + 20) - 10;
    const x = (f.x + Math.sin(t * 0.7 + f.ph) * 18 + t * 6) % FIELD.w;
    g.globalAlpha = 0.35 + f.s * 0.12;
    g.beginPath();
    g.arc(x, y, f.s, 0, TAU);
    g.fill();
  }
  g.restore();
}
