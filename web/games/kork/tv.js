// Korkenknall – TV-Seite: alle schießen gleichzeitig Sektkorken auf Ballons, Sterne & Co.
// Die Handys schicken nur Schüsse (Winkel, Kraft) – simuliert wird ausschließlich hier.
import { KorkGame, W, H, DURATIONS, RELOAD, JAM, LUCKY_TIME, muzzle } from './logic.js';
import { paintScene, sprites, bottleSprite, drawTarget, drawTray, drawCork, drawBottle, Fx, SkyFireworks, BALLOON_COLORS, roundRect } from './render.js';
import { topOf } from '../../core/highlights.js';
import { avatarHtml } from '../../tv/avatar.js';
import { isSilvesterSeason } from '../../tv/midnight.js';
import { perf, sizeCanvas } from '../../tv/perf.js';

const READY_MS = 3200;
const END_MS = 2400;

export default {
  id: 'kork',
  title: 'Korkenknall',
  icon: '🍾',
  mood: 'action', // Musik: treibend (Actionspiel, nicht die ruhige Rätselmusik)
  blurb: 'Alle schießen gleichzeitig Sektkorken: Ballons platzen lassen, Sterne und Glücksschweine treffen – aber bloß keine Böller!',
  rules: [
    'Am Handy wie eine Schleuder zurückziehen und loslassen – Plopp! Weiter ziehen = kräftiger.',
    'Ballon 1 · Sektglas 2 · Stern 3 · Glücksschwein 5 · Kleeblatt = doppelte Punkte. Schnelle Treffer geben Kombo-Bonus.',
    'Böller kosten 3 Punkte und blockieren kurz die Flasche. Die letzten 10 Sekunden: Sternenregen!',
  ],
  minPlayers: 1,
  maxPlayers: 4,
  options: [
    { key: 'time', label: 'Spielzeit', choices: DURATIONS.map((s) => ({ value: s, label: `${s} s` })), default: 60 },
  ],
  create: (ctx) => new KorkTv(ctx),
};

const bestKey = (d) => `silvester-arena.kork.best.${d}`;
function loadBest(d) {
  try { return Number(localStorage.getItem(bestKey(d))) || 0; } catch { return 0; }
}
function saveBest(d, v) {
  try { localStorage.setItem(bestKey(d), String(v)); } catch { /* egal */ }
}

class KorkTv {
  constructor(ctx) {
    this.ctx = ctx;
    this.logic = new KorkGame({ players: ctx.players, duration: Number(ctx.options.time) || 60 });
    this.byId = Object.fromEntries(ctx.players.map((p) => [p.id, p]));
    this.season = isSilvesterSeason(new Date());
    this.stage = 'ready'; // ready | play | over | done
    this.fx = new Fx();
    this.sky = this.season ? new SkyFireworks() : null;
    this.lastHead = '';
    this.lastSecond = null;
    this.solo = ctx.players.length === 1;
    this.best = this.solo ? loadBest(this.logic.duration) : 0;
  }

  hasPlayer(id) {
    return id in this.byId;
  }

  start() {
    this.buildDom();
    this.ctx.loop((dt, now) => this.frame(dt, now / 1000));
    this.banner('3 … 2 … 1 …');
    this.ctx.sound.bigTick();
    this.syncEveryone();
    this.later(READY_MS, () => this.beginPlay());
  }

  destroy() {}

  later(ms, fn) {
    this.cancelStage?.();
    this.cancelStage = this.ctx.after(ms, fn);
  }

  beginPlay() {
    if (this.stage !== 'ready') return;
    this.cancelStage?.();
    this.stage = 'play';
    this.banner('Feuer frei! 🍾', '#ffd34d');
    this.ctx.sound.plop?.(0.8);
    this.ctx.sound.ding();
    this.syncEveryone();
  }

  onSkip() {
    if (this.stage === 'ready') return this.beginPlay();
    if (this.stage === 'play') {
      this.logic.t = this.logic.duration;
      return this.endPlay();
    }
    if (this.stage === 'over') return this.finishGame();
  }

  onPause() {
    for (const b of this.logic.bottles) b.aim = null;
  }

  onPlayerLeft(id) {
    this.logic.setAway(id, true);
    this.renderHead();
  }

  onPlayerReturned(id) {
    this.logic.setAway(id, false);
    this.renderHead();
  }

  onMessage(id, msg) {
    if (this.stage !== 'play') return;
    if (msg.action === 'aim') {
      this.logic.setAim(id, msg.angle, msg.power);
      return;
    }
    if (msg.action === 'shoot') {
      const c = this.logic.shoot(id, msg.angle, msg.power);
      const b = this.logic.byId[id];
      if (!c) {
        this.notify(id, 'denied');
        return;
      }
      const p = this.byId[id];
      const m = muzzle(b.x, b.angle);
      this.fx.foam(m.x, m.y, b.angle, p.color);
      this.ctx.sound.plop?.(Number(msg.power) || 0.5);
      this.notify(id, 'shot');
      this.root.dataset.shots = this.logic.bottles.reduce((n, x) => n + x.stats.shots, 0);
    }
  }

  // ---- Spiel ----
  frame(dt, t) {
    if (this.stage === 'play') {
      for (const e of this.logic.update(dt)) this.onEvent(e);
      for (const c of this.logic.corks) {
        c.trail.push([c.x, c.y]);
        if (c.trail.length > 9) c.trail.shift();
      }
      if (this.logic.over) this.endPlay();
      const sec = Math.ceil(this.logic.left);
      if (sec !== this.lastSecond) {
        this.lastSecond = sec;
        this.refs.timer.textContent = sec;
        this.refs.timer.classList.toggle('rush', this.logic.rush);
        if (sec === 10 && this.stage === 'play') {
          this.banner('Schluss-Sprint! ⭐ Sternenregen', '#ffd34d');
          this.ctx.sound.fanfare();
        }
        if (sec <= 5 && sec > 0) this.ctx.sound.tick();
      }
    }
    this.draw(dt, t);
  }

  onEvent(e) {
    const s = this.ctx.sound;
    const color = (id) => this.byId[id]?.color ?? '#fff';
    if (e.type === 'hit') {
      if (e.kind === 'balloon' || e.kind === 'goldBalloon') {
        s.pop?.();
        this.fx.pop(e.x, e.y, e.kind === 'goldBalloon' ? '#ffc83a' : BALLOON_COLORS[e.color % 5]);
        if (e.kind === 'goldBalloon') this.fx.sparkle(e.x, e.y);
      } else if (e.kind === 'glass') {
        s.clink?.();
        this.fx.shards(e.x, e.y);
      } else if (e.kind === 'star') {
        s.golden?.();
        this.fx.sparkle(e.x, e.y, '#ffd34d', 20);
      } else if (e.kind === 'clover') {
        s.golden?.();
        this.fx.sparkle(e.x, e.y, '#7dff6a', 20);
        this.fx.popup(e.x, e.y + 60, `Glück! ×2 für ${LUCKY_TIME} s`, '#9dff8a', 34);
      } else if (e.kind === 'pig') {
        s.oink?.();
        this.fx.confetti(e.x, e.y, 30);
        this.fx.sparkle(e.x, e.y, '#ff9db8', 18);
      }
      this.fx.popup(e.x, e.y - 30, `+${e.points}`, e.double ? '#9dff8a' : color(e.id), e.points >= 5 ? 60 : 48);
      // Höchstens ein Zusatz pro Treffer: Mehrfachtreffer schlägt Kombo
      if (e.multi >= 2) this.fx.popup(e.x, e.y + 22, e.multi === 2 ? 'Doppeltreffer!' : `${e.multi}er-Spieß!`, '#ffffff', 34);
      else if (e.combo >= 3) this.fx.popup(e.x, e.y + 22, `Kombo ×${e.combo}`, '#ffd34d', 30 + Math.min(4, e.combo - 3) * 5);
      if (e.combo >= 3) s.combo?.(e.combo);
      this.notify(e.id, 'hit', { points: e.points, combo: e.combo, kind: e.kind });
    } else if (e.type === 'pyramid') {
      s.fanfare();
      this.fx.confetti(e.x, e.y, 40);
      this.fx.popup(e.x, e.y - 40, `Pyramide! +${e.points}`, '#ffe28a', 56);
      this.notify(e.id, 'pyramid', { points: e.points });
    } else if (e.type === 'boom') {
      s.boom();
      this.fx.boom(e.x, e.y);
      for (const p of e.popped) {
        if (p.kind === 'glass') this.fx.shards(p.x, p.y);
        else this.fx.pop(p.x, p.y, p.kind === 'goldBalloon' ? '#ffc83a' : BALLOON_COLORS[(p.color ?? 0) % 5]);
      }
      this.fx.popup(e.x, e.y - 50, e.lost ? `−${e.lost}` : 'BUMM!', '#ff8a8a', 58);
      const b = this.logic.byId[e.id];
      this.fx.puff(b.x, 640);
      this.notify(e.id, 'boom', { lost: e.lost });
    } else if (e.type === 'miss') {
      this.fx.puff(e.x, H - 20);
    }
    if (e.type === 'hit' || e.type === 'boom' || e.type === 'pyramid') this.renderHead();
  }

  /** Kurzes Signal ans Handy (Vibration, Punktestand, Nachladezeit), ohne die Ansicht neu aufzubauen. */
  notify(id, what, extra = {}) {
    const b = this.logic.byId[id];
    if (!b || !this.ctx.isConnected(id)) return;
    this.ctx.send(id, { type: 'event', event: 'kork', what, score: b.score, cooldown: Math.round(this.logic.cooldown(id) * 1000), jam: b.jam > 0, ...extra });
  }

  endPlay() {
    if (this.stage !== 'play') return;
    this.stage = 'over';
    this.onPause();
    this.refs.timer.textContent = '0';
    this.refs.timer.classList.remove('rush');
    const top = this.logic.ranking()[0];
    if (this.solo && top && top.score > this.best) {
      this.banner(this.best ? `Neuer Rekord! ${top.score} 🏆` : `Rekord aufgestellt: ${top.score}! 🏆`, '#ffd34d');
      this.newBest = top.score;
      saveBest(this.logic.duration, top.score);
    } else this.banner('Zeit um! ⏰');
    this.ctx.sound.fanfare();
    this.renderHead();
    this.syncEveryone();
    this.later(END_MS, () => this.finishGame());
  }

  finishGame() {
    if (this.stage === 'done') return;
    this.cancelStage?.();
    this.stage = 'done';
    const ranking = this.logic.ranking().map((r) => ({ id: r.id, place: r.place, scoreLabel: `${r.score} ${r.score === 1 ? 'Punkt' : 'Punkte'}`, score: r.score })); // score: Rekorde der Ruhmeshalle
    this.ctx.finish(ranking, this.highlights());
  }

  highlights() {
    const name = (id) => this.byId[id]?.name ?? '?';
    const bottles = this.logic.bottles;
    const st = (k) => Object.fromEntries(bottles.map((b) => [b.id, b.stats[k]]));
    const acc = Object.fromEntries(bottles.filter((b) => b.stats.shots >= 5).map((b) => [b.id, Math.round(this.logic.accuracy(b.id) * 100)]));
    const out = [];
    // höchstens drei Karten; ein Titel mit Gleichstand kommt nur ganz oder gar nicht
    const add = (list) => {
      if (list.length && out.length + list.length <= 3) out.push(...list);
    };
    add(topOf(acc, { min: 1 }).map((id) => ({ id, icon: '🎯', title: 'Scharfschütze', text: `${name(id)} traf mit ${acc[id]} % der Korken` })));
    add(topOf(st('bombs')).map((id) => ({ id, icon: '💥', title: 'Böllerkönig', text: `${name(id)} erwischte ${st('bombs')[id]}× einen Böller` })));
    add(topOf(st('lucky')).map((id) => ({ id, icon: '🍀', title: 'Glückspilz', text: `${name(id)} traf ${st('lucky')[id]}× Glücksschwein oder Kleeblatt` })));
    add(topOf(st('bestCombo'), { min: 4 }).map((id) => ({ id, icon: '🔥', title: 'Kombo-Kanone', text: `${name(id)} schaffte eine ${st('bestCombo')[id]}er-Kombo` })));
    return out;
  }

  // ---- Handys ----
  syncEveryone() {
    for (const p of this.ctx.players) if (this.ctx.isConnected(p.id)) this.syncPlayer(p.id);
  }

  syncPlayer(id) {
    const b = this.logic.byId[id];
    if (!b) return;
    const base = { type: 'view', theme: 'kork', score: b.score, color: this.byId[id].color };
    if (this.stage === 'ready' || this.stage === 'play') {
      return this.ctx.send(id, {
        ...base,
        view: 'kork.pad',
        ready: this.stage === 'ready',
        left: Math.round(this.logic.left * 1000),
        total: this.logic.duration * 1000,
        cooldown: Math.round(this.logic.cooldown(id) * 1000),
        jam: b.jam > 0,
        reloadMs: RELOAD * 1000,
        jamMs: JAM * 1000,
        best: this.solo ? this.best : null,
      });
    }
    const r = this.logic.ranking();
    const place = r.find((x) => x.id === id)?.place;
    const acc = Math.round(this.logic.accuracy(id) * 100);
    const text = this.solo ? (this.newBest ? 'Neuer Rekord! 🏆' : 'Zeit um!') : `Zeit um! Platz ${place}`;
    return this.ctx.send(id, { ...base, view: 'kork.wait', text, shots: b.stats.shots, acc, hits: b.stats.hits });
  }

  // ---- Darstellung ----
  buildDom() {
    this.ctx.stage.innerHTML = `
      <div class="kork">
        <div class="game-head">
          <span class="title">🍾 Korkenknall</span>
          <span class="right" data-ref="players"></span>
        </div>
        <canvas class="kork-bg" width="${W}" height="${H}"></canvas>
        <canvas class="kork-fg" width="${W}" height="${H}"></canvas>
        <div class="kork-timer" data-ref="timer">${this.logic.duration}</div>
        <div class="kork-banners" data-ref="banners"></div>
      </div>`;
    const root = this.ctx.stage.querySelector('.kork');
    this.root = root;
    root.dataset.shots = 0;
    this.refs = Object.fromEntries([...root.querySelectorAll('[data-ref]')].map((e) => [e.dataset.ref, e]));
    this.fgCanvas = root.querySelector('.kork-fg');
    this.fg = this.fgCanvas.getContext('2d');
    paintScene(root.querySelector('.kork-bg').getContext('2d', { alpha: false }), { season: this.season }); // deckend
    sprites();
    this.bottleImg = Object.fromEntries(this.ctx.players.map((p) => [p.id, bottleSprite(p.color, p.name)]));
    this.nameTag = Object.fromEntries(this.ctx.players.map((p) => [p.id, nameTagSprite(p.name, p.color)]));
    this.renderHead();
  }

  draw(dt, t) {
    const g = sizeCanvas(this.fgCanvas, W, H, perf.resolution(), this.fg); // Auflösung nach Anzeige/Grafik-Stufe
    const eco = document.body.classList.contains('eco');
    g.clearRect(0, 0, W, H);
    // Bildschirmwackeln bei Böllern (nur Vordergrund, per transform)
    const sh = eco || !dt ? 0 : this.fx.shake;
    this.fgCanvas.style.transform = sh > 0 ? `translate(${(Math.random() - 0.5) * 18 * sh}px, ${(Math.random() - 0.5) * 18 * sh}px)` : '';
    if (!eco) this.sky?.draw(g, dt);
    for (const tr of this.logic.trays) drawTray(g, tr);
    for (const tg of this.logic.targets) drawTarget(g, tg, t);
    for (const c of this.logic.corks) drawCork(g, c);
    const lead = this.logic.ranking()[0];
    const leadId = !this.solo && lead && lead.score > 0 && this.logic.bottles.filter((b) => b.score === lead.score).length === 1 ? lead.id : null;
    for (const b of this.logic.bottles) {
      const p = this.byId[b.id];
      drawBottle(g, b, this.bottleImg[b.id], p.color, t, { reloadMax: RELOAD });
      // Name über der Flasche, gut lesbar aus der Ferne (Etikett allein ist zu klein)
      const tag = this.nameTag[b.id];
      g.globalAlpha = b.away ? 0.45 : 1;
      g.drawImage(tag, b.x - tag.width / 2, 572 - tag.height / 2);
      g.globalAlpha = 1;
      if (b.jam > 0 || b.away || b.id === leadId || b.combo >= 3) {
        const label = b.away ? '📵' : b.jam > 0 ? 'Ladehemmung!' : b.combo >= 3 ? `🔥 ×${b.combo}` : '👑';
        g.font = `900 ${b.jam > 0 ? 30 : 38}px "Segoe UI", Roboto, sans-serif`;
        g.textAlign = 'center';
        g.lineWidth = 7;
        g.strokeStyle = 'rgba(10, 6, 20, 0.8)';
        const y = 528 - (b.jam > 0 ? Math.sin(t * 12) * 4 : 0);
        g.strokeText(label, b.x, y);
        g.fillStyle = b.jam > 0 ? '#ff8a8a' : b.combo >= 3 ? '#ffd34d' : p.color;
        g.fillText(label, b.x, y);
      }
    }
    this.fx.draw(g, dt);
  }

  renderHead() {
    const rows = this.logic.ranking();
    const key = rows.map((r) => `${r.id}:${r.score}:${this.ctx.isConnected(r.id)}`).join('|') + (this.newBest ?? '');
    if (key === this.lastHead) return;
    this.lastHead = key;
    const chips = this.ctx.players.map((p) => {
      const score = rows.find((r) => r.id === p.id)?.score ?? 0;
      const away = !this.ctx.isConnected(p.id);
      return `<span class="chip kork-chip ${away ? 'away' : ''}" style="--pc:${p.color}">${avatarHtml(p, 44)}<b>${score}</b></span>`;
    }).join('');
    const best = this.solo ? `<span class="kork-best">🏆 Rekord <b>${Math.max(this.best, this.newBest ?? 0)}</b></span>` : '';
    this.refs.players.innerHTML = best + chips;
  }

  banner(text, color = null) {
    const b = document.createElement('div');
    b.className = 'banner';
    b.textContent = text;
    if (color) b.style.color = color;
    this.refs.banners.appendChild(b);
    setTimeout(() => b.remove(), 1900);
  }
}

/** Namensschild über einer Flasche: einmal vorab gezeichnet (kein Text-Rendering pro Frame). */
function nameTagSprite(name, color) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const font = '800 30px "Segoe UI", Roboto, sans-serif';
  g.font = font;
  const label = String(name ?? '');
  c.width = Math.ceil(g.measureText(label).width) + 40;
  c.height = 50;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(10, 8, 26, 0.72)';
  roundRect(g, 2, 4, c.width - 4, c.height - 8, 20);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = '#fff';
  g.fillText(label, c.width / 2, c.height / 2 + 1);
  return c;
}
