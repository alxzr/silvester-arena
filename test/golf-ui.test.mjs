// Minigolf-Darstellung (UI-Plan Kapitel 11): Stärketafel im freien Quadranten mit Hysterese, ruhige Randzone
// für das Bahnschild, Anzeige über dem Finger am Handy – und die Darstellung rechnet nie eine zweite Bahn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  placePowerPlate, firstWallDistance, fitView, courseBounds, aimLength, AIM_DOTS, PLATE_W, PLATE_H, LABEL_ZONE,
} from '../web/games/golf/render.js';
import { COURSES } from '../web/games/golf/courses.js';

const BOUNDS = { x0: 12, y0: 12, x1: 1908, y1: 902 };

/** kleinster Abstand der Zielhilfe (Ball → reach) zur Tafel; negativ = Linie läuft durch die Tafel */
function lineClear(p, bx, by, angle, reach) {
  let m = Infinity;
  for (let d = 18; d <= reach; d += 2) {
    const x = bx + Math.cos(angle) * d;
    const y = by + Math.sin(angle) * d;
    const dx = Math.abs(x - p.cx) - p.w / 2;
    const dy = Math.abs(y - p.cy) - p.h / 2;
    m = Math.min(m, dx > 0 || dy > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) : Math.max(dx, dy));
  }
  return m;
}

test('Stärketafel: Start am Rand – Tafel liegt neben dem Ball, nicht auf der Flugrichtung, ganz im Bild', () => {
  // Abschlag oben links wie in tv-golf.jpg, Ziel schräg nach oben rechts zur ersten Bande
  for (const angle of [-0.75, -0.3, 0, 0.4, 1.2, 2.4, -2.6, Math.PI]) {
    const bx = 240;
    const by = 330;
    const reach = (aimLength(0.6) + AIM_DOTS) * 1.0;
    const p = placePowerPlate({ bx, by, angle, reach, bounds: BOUNDS });
    assert.ok(lineClear(p, bx, by, angle, reach) >= 12, `Winkel ${angle}: Tafel auf der Linie`);
    assert.ok(p.cx - PLATE_W / 2 >= BOUNDS.x0 && p.cx + PLATE_W / 2 <= BOUNDS.x1, `Winkel ${angle}: x im Bild`);
    assert.ok(p.cy - PLATE_H / 2 >= BOUNDS.y0 && p.cy + PLATE_H / 2 <= BOUNDS.y1, `Winkel ${angle}: y im Bild`);
    assert.ok(Math.hypot(p.cx - bx, p.cy - by) < 220, 'Tafel bleibt neben dem Ball');
  }
});

test('Stärketafel: Hysterese – kleine Richtungsänderung lässt sie stehen, deutliche Überschneidung springt um', () => {
  const o = { bx: 900, by: 450, reach: 500, bounds: BOUNDS };
  // Ziel nach rechts oben → Tafel unten rechts (erste Wahl)
  const a = placePowerPlate({ ...o, angle: -0.6 });
  assert.equal(a.q, 0);
  // die Linie dreht Richtung Tafel, streift sie aber nur → bleibt
  let last = a;
  let jumps = 0;
  let clearAtJump = null;
  for (let ang = -0.6; ang <= 1.2; ang += 0.02) {
    const p = placePowerPlate({ ...o, angle: ang, prev: last.q });
    if (p.q !== last.q) {
      jumps++;
      clearAtJump ??= lineClear(last, 900, 450, ang, 500); // wie tief die Linie in die alte Tafel ragte
    }
    last = p;
    assert.ok(lineClear(p, 900, 450, ang, 500) >= -10, `bei ${ang.toFixed(2)} ragt die Linie zu tief in die Tafel`);
  }
  assert.equal(jumps, 1, 'genau ein Wechsel beim Überstreichen');
  // gesprungen wird erst, wenn die Linie wirklich hineinragt (nicht schon bei bloßer Nähe)
  assert.ok(clearAtJump < 0, `zu früh umgesprungen (Abstand ${clearAtJump.toFixed(1)})`);
  // ohne Vorgänger: freier Platz mit Abstand
  const fresh = placePowerPlate({ ...o, angle: 0.9 });
  assert.ok(lineClear(fresh, 900, 450, 0.9, 500) >= 16);
});

test('Stärketafel: Fähnchen und Namensschild werden freigehalten', () => {
  // Namensschild unten rechts (gespiegelt) → Tafel weicht in einen anderen Quadranten aus
  const avoid = [{ cx: 900 + 140, cy: 450 + 70, w: 200, h: 50 }];
  const p = placePowerPlate({ bx: 900, by: 450, angle: -2.4, reach: 400, bounds: BOUNDS, avoid });
  assert.notEqual(p.q, 0);
  assert.equal(p.hidden, false);
});

test('Erste Bande: Abstand entlang der Zielrichtung (nur Geometrie)', () => {
  const c = { walls: [{ points: [[100, 100], [1500, 100], [1500, 800], [100, 800]], closed: true }] };
  assert.equal(Math.round(firstWallDistance(c, 400, 450, 0)), 1100);
  assert.equal(Math.round(firstWallDistance(c, 400, 450, -Math.PI / 2)), 350);
  assert.equal(Math.round(firstWallDistance(c, 400, 450, Math.PI)), 300);
});

test('Bahnschild: ruhige Randzone unten mittig liegt auf keiner der 24 Bahnen', () => {
  for (const [W, H] of [[1920, 992], [1600, 900]]) {
    for (const c of COURSES) {
      const v = fitView(c, W, H);
      const b = courseBounds(c);
      // unterste Bande (courseBounds rechnet 14 Feldeinheiten Rand dazu) samt Tintenrand (10 px) in Bildschirm-px
      const bottom = (b.y1 - 14) * v.s + v.oy + 10;
      const left = b.x0 * v.s + v.ox;
      const right = b.x1 * v.s + v.ox;
      const zone = { x0: W / 2 - LABEL_ZONE.w / 2, x1: W / 2 + LABEL_ZONE.w / 2, y0: H - 14 - 62 };
      const overlaps = bottom > zone.y0 && right > zone.x0 && left < zone.x1;
      assert.ok(!overlaps, `${c.name} (${W}×${H}): Bahn reicht bis ${bottom.toFixed(0)}, Schild ab ${zone.y0}`);
    }
  }
});

test('Darstellung rechnet keine zweite Bahn und keinen eigenen Zufall (physics.js nur für Geometrie)', () => {
  for (const f of ['web/games/golf/render.js', 'web/games/golf/phone.js']) {
    const src = fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /Math\.random/, `${f}: Zufall in der Darstellung`);
    assert.doesNotMatch(src, /\bstepBall\b|\bsimulate\b|\bnew GolfGame\b/, `${f}: Simulation in der Darstellung`);
  }
  const imp = fs.readFileSync(new URL('../web/games/golf/render.js', import.meta.url), 'utf8').match(/import \{([^}]*)\} from '\.\/physics\.js'/)[1];
  assert.deepEqual(imp.split(',').map((s) => s.trim()).filter(Boolean).sort(), ['FIELD', 'HOLE_R', 'PORTAL_R', 'moverState', 'spinnerSegment', 'windAccel']);
});

test('Handy: Richtung/Stärke über dem Finger, am oberen Rand seitlich daneben, immer im Pad', async () => {
  const { tipSpot, TIP_LIFT } = await import('../web/games/golf/phone.js');
  const W = 340;
  const H = 420;
  const tw = 110;
  const th = 44;
  const inside = (p) => p.x - tw / 2 >= 0 && p.x + tw / 2 <= W && p.y - th / 2 >= 0 && p.y + th / 2 <= H;
  // Mitte: genau über dem Finger
  let p = tipSpot(170, 300, W, H, tw, th);
  assert.deepEqual([p.x, p.y, p.side], [170, 300 - TIP_LIFT, false]);
  // Finger fast oben: seitlich, Unterkante noch über der Fingerspitze
  p = tipSpot(100, 40, W, H, tw, th);
  assert.ok(p.side && inside(p));
  assert.ok(Math.abs(p.x - 100) >= tw / 2, 'nicht unter dem Finger');
  // an den Rändern ins Pad geschoben
  for (const [fx, fy] of [[2, 200], [338, 200], [2, 2], [338, 2], [170, 419]]) assert.ok(inside(tipSpot(fx, fy, W, H, tw, th)), `${fx}/${fy}`);
});
