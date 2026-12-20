// Haubenalarm – TV-Seite: Nymphensittiche fangen Futter (Echtzeit), danach das Pfeif-Finale.
import { plural } from '../kit/plural.js';
import { TielGame, BIRD_SCALE, W, H, DURATIONS, MELODY_LENGTHS, WHISTLE_POINTS, ARENAS, ARENA_IDS, BOTS, makeMelody, growMelody, matchMelody, melodyMs, resolveArena, botCount } from './logic.js';
import { drawBird, drawItem, drawSay, textSprite, Fx, WindowFireworks, NOTE_COLORS, NOTE_ICONS, POWER_COLORS } from './render.js';
import { perf, sizeCanvas } from '../../tv/perf.js';
import { paintArena, ArenaFx } from './scenes.js';
import { topOf } from '../../core/highlights.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml } from '../../tv/avatar.js';
import { seasonInfo } from '../kit/season.js';

const READY_MS = 3200;
const BREAK_MS = 2600;
const FINALE_INTRO_MS = 5200;
const NOTE_STEP = 520;
const JUDGE_MS = 3200;
const repeatMs = (len) => 4000 + len * 900;
const POWER_TEXT = { cob: 'Riesenkolben! 🌾', bell: 'Glöckchen: doppelte Körner! 🔔', feather: 'Feder: extra Flattern! 🪶' };
const POWER_ICON = { bell: '🔔', feather: '🪶' };
const POWER_GLOW = { bell: 'rgba(255, 211, 77, 0.2)', feather: 'rgba(127, 216, 255, 0.2)' };
const LABEL_FONT = '800 28px "Segoe UI", Roboto, sans-serif';
let lastArena = null; // „Zufall“ nimmt möglichst nicht zweimal hintereinander dieselbe Arena

export default {
  id: 'tiel',
  title: 'Haubenalarm',
  icon: '🐦',
  mood: 'action', // Musik: treibend (Pfeif-Finale: still, damit man die Melodie hört)
  blurb: 'Nymphensittiche im Futterrausch: Hirse fangen, Böllern ausweichen, anderen auf den Kopf hüpfen – mit Pfeif-Finale!',
  rules: [
    'Am Handy mit ◀ ▶ laufen, HÜPF zum Springen – in der Luft nochmal tippen zum Flattern, gedrückt halten zum Segeln.',
    'Körner 1 · Kolbenhirse 3 · Goldhirse 5 · 🌾 Riesenkolben · 🔔 doppelte Körner · 🪶 Extra-Flattern. Böller betäuben, ein Kopfsprung klaut ein Korn.',
    'Staubsauger-Alarm? Ab nach oben! Danach das Pfeif-Finale: Melodie nachtippen – jede richtige bringt +3.',
  ],
  minPlayers: 1,
  maxPlayers: 4,
  options: [
    { key: 'time', label: 'Spielzeit', choices: DURATIONS.map((s) => ({ value: s, label: `${s} s` })), default: 90 },
    { key: 'arena', label: 'Arena', choices: [{ value: 'random', label: '🎲 Zufall' }, ...ARENA_IDS.map((id) => ({ value: id, label: `${ARENAS[id].icon} ${ARENAS[id].name}` }))], default: 'random' },
    { key: 'bots', label: 'Computer-Sittiche', choices: [{ value: 'auto', label: 'Auto' }, { value: 0, label: 'Keine' }, { value: 1, label: 'Einer 🤖' }, { value: 2, label: 'Zwei 🤖' }], default: 'auto' },
  ],
  create: (ctx) => new TielTv(ctx),
};

class TielTv {
  constructor(ctx) {
    this.ctx = ctx;
    this.arenaId = resolveArena(ctx.options.arena, Math.random, lastArena);
    lastArena = this.arenaId;
    this.arena = ARENAS[this.arenaId];
    const bots = botCount(ctx.options.bots ?? 'auto', ctx.players.length);
    this.logic = new TielGame({ players: ctx.players, duration: Number(ctx.options.time) || 90, arena: this.arenaId, bots });
    this.byId = Object.fromEntries(ctx.players.map((p) => [p.id, p]));
    // Darstellung aller Vögel (Menschen + Computer-Sittiche)
    this.look = Object.fromEntries(this.logic.birds.map((b, i) => {
      const p = this.byId[b.id] ?? BOTS.find((x) => x.id === b.id);
      return [b.id, { name: p.name, color: p.color, variant: i, bot: b.bot }];
    }));
    this.season = seasonInfo(ctx).season;
    this.stage = 'ready'; // ready | play | break | finaleIntro | listen | repeat | judge | done
    this.fx = new Fx();
    this.windowFw = this.season && this.arenaId === 'room' ? new WindowFireworks() : null;
    this.arenaFx = new ArenaFx(this.arenaId, { season: this.season });
    this.bonus = {};
    this.out = new Set();
    this.answers = {};
    this.bestMelody = {};
    this.melody = [];
    this.round = -1;
    this.lastHead = '';
    this.lastSecond = null;
  }

  hasPlayer(id) {
    return id in this.byId;
  }

  start() {
    this.buildDom();
    this.ctx.loop((dt, now) => this.frame(dt, now / 1000));
    this.banner(`${this.arena.icon} ${this.arena.name}`);
    this.ctx.after(1300, () => this.stage === 'ready' && this.banner('3 … 2 … 1 …'));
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
    this.banner('Los! 🐦', '#ffd34d');
    this.ctx.sound.ding();
    this.syncEveryone();
  }

  onSkip() {
    if (this.stage === 'ready') return this.beginPlay();
    if (this.stage === 'play') {
      this.logic.t = this.logic.duration;
      return this.endMain();
    }
    if (this.stage === 'break') return this.startFinale();
    if (this.stage === 'finaleIntro') return this.nextMelody();
    if (this.stage === 'listen') return this.openRepeat();
    if (this.stage === 'repeat') return this.judge();
    if (this.stage === 'judge') return this.nextMelody();
  }

  onPause() {
    this.logic.releaseAll();
  }

  onPlayerLeft(id) {
    // Kein sofortiges Auswerten: vielleicht kommt das Handy gleich wieder (die Frist läuft ohnehin)
    this.logic.setAway(id, true);
    this.renderHead();
  }

  onPlayerReturned(id) {
    this.logic.setAway(id, false);
    this.renderHead();
  }

  // ---- Hauptspiel ----
  frame(dt, t) {
    if (this.stage === 'play') {
      for (const e of this.logic.update(dt)) this.onEvent(e);
      if (this.logic.over) this.endMain();
      const sec = Math.ceil(this.logic.left);
      if (sec !== this.lastSecond) {
        this.lastSecond = sec;
        this.refs.timer.textContent = sec;
        this.refs.timer.classList.toggle('rush', this.logic.finalRush);
        if (sec === 10) {
          this.banner('Endspurt! Hirse-Regen! 🌾', '#ffd34d');
          this.ctx.sound.fanfare();
          this.ctx.sound.tension?.(true);
        }
        if (sec <= 5 && sec > 0) this.ctx.sound.tick();
      }
    }
    this.draw(dt, t);
    if (this.stage === 'listen' || this.stage === 'repeat' || this.stage === 'judge' || this.stage === 'finaleIntro') this.drawSinger(t);
  }

  onEvent(e) {
    const s = this.ctx.sound;
    const color = (id) => this.look[id]?.color ?? '#fff';
    if (e.type === 'eat') {
      if (e.kind === 'gold') { s.golden?.(); this.fx.sparkle(e.x, e.y); } else s.crunch?.();
      if (e.kind !== 'seed') s.chirp?.();
      this.fx.popup(e.x, e.y - 40, `+${e.points}${e.double ? ' 🔔' : ''}`, color(e.id));
      this.notify(e.id, e.kind === 'gold' ? 'gold' : 'eat');
    } else if (e.type === 'stomp') {
      s.boing?.();
      this.fx.feathers(e.x, e.y, 7);
      if (e.lost) this.fx.popup(e.x, e.y - 30, '−1', '#ff8a8a');
      this.notify(e.id, 'stomp');
      this.notify(e.victim, 'stunned');
    } else if (e.type === 'boom') {
      s.boom();
      this.fx.boom(e.x, e.y - 20);
      for (const h of e.hit) {
        const b = this.logic.byId[h.id];
        if (!b) continue;
        this.fx.feathers(b.x, b.y - 60 * BIRD_SCALE, 10);
        if (h.lost) this.fx.popup(b.x, b.y - 150 * BIRD_SCALE, `−${h.lost}`, '#ff8a8a');
        this.notify(h.id, 'boom');
      }
    } else if (e.type === 'flap') s.flap?.();
    else if (e.type === 'bounce') s.boing?.();
    else if (e.type === 'power') {
      s.golden?.();
      this.fx.sparkle(e.x, e.y, POWER_COLORS[e.kind]);
      this.fx.popup(e.x, e.y - 50, POWER_TEXT[e.kind], POWER_COLORS[e.kind]);
      this.notify(e.id, e.kind);
    } else if (e.type === 'munch') {
      s.crunch?.();
      this.fx.popup(e.x, e.y, `+${e.points}`, color(e.id));
    } else if (e.type === 'say') s.chirp?.();
    else if (e.type === 'splash') {
      s.splash?.();
      this.notify(e.id, 'splash');
    } else if (e.type === 'fizzle') {
      s.splash?.();
      this.fx.popup(e.x, e.y - 50, 'Zisch! 💧', '#8fd3ff');
    } else if (e.type === 'drip') s.plop?.(0.15);
    else if (e.type === 'vacWarn') {
      s.wrong?.();
      s.whistle?.();
      this.banner('⚠️ Staubsauger! Ab nach oben!', '#ff8a7a', 84);
      for (const p of this.ctx.players) this.notify(p.id, 'vac');
    } else if (e.type === 'vacStart') s.hit?.(0.9);
    else if (e.type === 'suck') {
      s.wall?.();
      this.fx.feathers(e.x, e.y, 8);
      if (e.lost) this.fx.popup(e.x, e.y - 90, `−${e.lost}`, '#ff8a8a');
      this.notify(e.id, 'sucked');
    }
    if (e.type === 'eat' || e.type === 'stomp' || e.type === 'boom' || e.type === 'munch' || e.type === 'suck') this.renderHead();
  }

  /** Kurzes Signal ans Handy (Vibration + Punktestand), ohne die Ansicht neu aufzubauen. */
  notify(id, what) {
    const b = this.logic.byId[id];
    if (!b || !this.ctx.isConnected(id)) return;
    this.ctx.send(id, { type: 'event', event: 'tiel', what, score: b.score });
  }

  endMain() {
    if (this.stage !== 'play') return;
    this.stage = 'break';
    this.logic.releaseAll();
    this.refs.timer.textContent = '0';
    const top = this.logic.ranking()[0];
    const botWin = top && this.look[top.id]?.bot && this.logic.ranking().filter((r) => r.score === top.score).length === 1;
    this.banner(botWin ? `Zeit um! ${this.look[top.id].name} 🤖 war am gierigsten` : 'Zeit um! ⏰');
    this.ctx.sound.fanfare();
    this.ctx.sound.tension?.(false);
    this.ctx.sound.mood?.('none');
    this.renderHead();
    this.syncEveryone();
    this.later(BREAK_MS, () => this.startFinale());
  }

  // ---- Pfeif-Finale ----
  startFinale() {
    const ranking = this.logic.ranking({}, { humans: true });
    this.singer = ranking[0]?.id ?? this.ctx.players[0].id;
    this.stage = 'finaleIntro';
    this.refs.finale.hidden = false;
    this.refs.timer.hidden = true;
    this.refs.fTitle.innerHTML = '🎵 Pfeif-Finale';
    this.refs.fSub.innerHTML = `<b style="color:${this.byId[this.singer].color}">${esc(this.byId[this.singer].name)}</b> war der Vielfraß und pfeift vor.<br>Hört gut zu und tippt die Melodie am Handy nach – jede richtige bringt <b class="gold">+${WHISTLE_POINTS}</b>. Wer sich verpfeift, fliegt raus.`;
    this.renderPads(-1);
    this.renderStatus();
    this.ctx.sound.chirp?.();
    this.syncEveryone();
    this.later(FINALE_INTRO_MS, () => this.nextMelody());
  }

  nextMelody() {
    this.round++;
    const alive = this.ctx.players.filter((p) => !this.out.has(p.id));
    if (this.round >= MELODY_LENGTHS.length || !alive.length) return this.finishGame();
    const len = MELODY_LENGTHS[this.round];
    this.melody = this.round === 0 ? makeMelody(len) : growMelody(this.melody, len);
    this.answers = {};
    this.stage = 'listen';
    this.listenAt = this.ctx.now();
    this.refs.fTitle.innerHTML = `🎵 Melodie ${this.round + 1}/${MELODY_LENGTHS.length} · ${len} Töne`;
    this.refs.fSub.innerHTML = `Hört gut zu … <b style="color:${this.byId[this.singer].color}">${esc(this.byId[this.singer].name)}</b>s Sittich pfeift`;
    this.refs.fBar.style.setProperty('--p', '0');
    this.renderStatus();
    this.syncEveryone();
    const round = this.round;
    const live = () => this.stage === 'listen' && this.round === round; // übersprungene Runden pfeifen nicht nach
    this.melody.forEach((n, i) => {
      this.ctx.after(600 + i * NOTE_STEP, () => {
        if (!live()) return;
        this.ctx.sound.note?.(n);
        this.renderPads(n);
        this.singing = 0.4;
        this.ctx.after(380, () => live() && this.renderPads(-1));
      });
    });
    this.later(600 + melodyMs(len, NOTE_STEP) + 300, () => this.openRepeat());
  }

  openRepeat() {
    if (this.stage !== 'listen') return;
    this.renderPads(-1);
    this.stage = 'repeat';
    const ms = repeatMs(this.melody.length);
    this.deadline = this.ctx.now() + ms;
    this.refs.fSub.innerHTML = 'Jetzt ihr! Am Handy nachtippen 📱';
    this.refs.fBar.style.setProperty('--p', '1');
    this.refs.fBar.style.setProperty('--ms', `${ms}ms`);
    void this.refs.fBar.offsetWidth;
    this.refs.fBar.classList.add('run');
    this.ctx.sound.bigTick();
    this.renderStatus();
    this.syncEveryone();
    this.later(ms, () => this.judge());
  }

  onMessage(id, msg) {
    if (msg.action === 'in') {
      if (this.stage === 'play' || this.stage === 'ready') this.logic.setInput(id, msg);
      return;
    }
    if (msg.action === 'whistle') {
      if (this.stage !== 'repeat' || msg.round !== this.round || this.out.has(id) || this.answers[id]) return;
      const notes = Array.isArray(msg.notes) ? msg.notes.slice(0, 12).map(Number) : [];
      const ok = matchMelody(this.melody, notes) === this.melody.length && notes.length === this.melody.length;
      this.answers[id] = { ok };
      this.ctx.sound[ok ? 'ding' : 'wrong']();
      this.renderStatus();
      this.syncPlayer(id);
      this.checkAllAnswered();
    }
  }

  checkAllAnswered() {
    const waiting = this.ctx.players.filter((p) => !this.out.has(p.id) && !this.answers[p.id] && this.ctx.isConnected(p.id));
    if (this.stage === 'repeat' && !waiting.length) this.judge();
  }

  judge() {
    if (this.stage !== 'repeat') return;
    this.stage = 'judge';
    this.refs.fBar.classList.remove('run');
    const winners = [];
    for (const p of this.ctx.players) {
      if (this.out.has(p.id)) continue;
      if (this.answers[p.id]?.ok) {
        this.bonus[p.id] = (this.bonus[p.id] ?? 0) + WHISTLE_POINTS;
        this.bestMelody[p.id] = this.melody.length;
        winners.push(p.id);
      } else {
        this.answers[p.id] = { ok: false, late: !this.answers[p.id] };
        this.out.add(p.id);
      }
    }
    const names = winners.map((id) => `<b style="color:${this.byId[id].color}">${esc(this.byId[id].name)}</b>`);
    this.refs.fSub.innerHTML = names.length ? `${names.join(', ')} ${names.length > 1 ? 'pfeifen' : 'pfeift'} richtig mit! +${WHISTLE_POINTS}` : 'Alle haben sich verpfiffen! 🙊';
    if (names.length) this.ctx.sound.sunk(); else this.ctx.sound.wrong();
    this.renderStatus();
    this.renderHead();
    this.syncEveryone();
    this.later(JUDGE_MS, () => this.nextMelody());
  }

  finishGame() {
    if (this.stage === 'done') return;
    this.stage = 'done';
    // Computer-Sittiche zählen nicht für die Abendwertung
    const ranking = this.logic.ranking(this.bonus, { humans: true }).map((r) => ({ id: r.id, place: r.place, score: r.score, scoreLabel: plural(r.score, 'Korn', 'Körner') }));
    this.ctx.finish(ranking, this.highlights());
  }

  highlights() {
    const name = (id) => this.byId[id]?.name ?? '?';
    const st = (k) => Object.fromEntries(this.logic.birds.filter((b) => !b.bot).map((b) => [b.id, b.stats[k]]));
    const out = [];
    out.push(...topOf(st('gold')).map((id) => ({ id, icon: '🌟', title: 'Goldschnabel', text: `${name(id)} schnappte sich ${st('gold')[id]}× Goldhirse` })));
    out.push(...topOf(st('stomps')).map((id) => ({ id, icon: '🦶', title: 'Kopf-Hüpfer', text: `${name(id)} landete ${st('stomps')[id]}× auf fremden Köpfen` })));
    out.push(...topOf(st('powers'), { min: 2 }).map((id) => ({ id, icon: '🔔', title: 'Power-Sittich', text: `${name(id)} schnappte sich ${st('powers')[id]} Power-ups` })));
    out.push(...topOf(this.bestMelody, { min: 5 }).map((id) => ({ id, icon: '🎵', title: 'Pfeifkönig', text: `${name(id)} pfiff ${this.bestMelody[id]} Töne fehlerfrei nach` })));
    return out;
  }

  // ---- Handys ----
  syncEveryone() {
    for (const p of this.ctx.players) if (this.ctx.isConnected(p.id)) this.syncPlayer(p.id);
  }

  syncPlayer(id) {
    const b = this.logic.byId[id];
    if (!b) return;
    const base = { type: 'view', score: b.score, bonus: this.bonus[id] ?? 0 };
    if (this.stage === 'ready' || this.stage === 'play') {
      return this.ctx.send(id, { ...base, view: 'tiel.pad', left: Math.round(this.logic.left * 1000), total: this.logic.duration * 1000, ready: this.stage === 'ready', arena: this.arena.name });
    }
    if (this.stage === 'break' || this.stage === 'finaleIntro' || this.stage === 'done') {
      // Platz unter Menschen – wie auf dem Ergebnisbildschirm (Computer-Sittiche zählen nicht)
      const all = this.logic.ranking(this.bonus, { humans: true });
      const place = all.find((r) => r.id === id)?.place;
      const text = this.stage === 'break' ? `Zeit um! ${plural(b.score, 'Korn', 'Körner')} – Platz ${place}${all.length > 1 ? ` von ${all.length}` : ''}` : `Pfeif-Finale! ${this.byId[this.singer]?.name ?? ''} pfeift gleich vor – hör gut zu.`;
      return this.ctx.send(id, { ...base, view: 'tiel.wait', text });
    }
    // Wer in einer früheren Runde rausflog, hat in dieser Runde keine Antwort
    const a = this.answers[id];
    const status = a ? (a.ok ? 'ok' : 'bad') : this.out.has(id) ? 'out' : 'in';
    const remaining = this.stage === 'repeat' ? this.deadline - this.ctx.now() : 0;
    return this.ctx.send(id, {
      ...base,
      view: 'tiel.whistle',
      round: this.round,
      rounds: MELODY_LENGTHS.length,
      len: this.melody.length,
      phase: this.stage,
      melody: this.stage === 'judge' ? null : this.melody,
      step: NOTE_STEP,
      since: this.stage === 'listen' ? this.ctx.now() - this.listenAt : 0,
      remaining,
      total: repeatMs(this.melody.length),
      status,
    });
  }

  // ---- Darstellung ----
  buildDom() {
    this.ctx.stage.innerHTML = `
      <div class="tiel">
        <div class="game-head">
          <span class="title">🐦 Haubenalarm <small class="tiel-arena">${this.arena.icon} ${esc(this.arena.name)}</small></span>
          <span class="right" data-ref="players"></span>
        </div>
        <canvas class="tiel-bg" width="${W}" height="${H}"></canvas>
        <canvas class="tiel-fg" width="${W}" height="${H}"></canvas>
        <div class="tiel-timer" data-ref="timer">${this.logic.duration}</div>
        <div class="tiel-banners" data-ref="banners"></div>
        <div class="tiel-finale" data-ref="finale" hidden>
          <div class="tf-left"><canvas class="tf-singer" width="420" height="420"></canvas></div>
          <div class="tf-main">
            <h2 data-ref="fTitle"></h2>
            <p data-ref="fSub"></p>
            <div class="tf-pads" data-ref="pads"></div>
            <div class="tf-bar" data-ref="fBar"><div></div></div>
          </div>
          <div class="tf-status" data-ref="status"></div>
        </div>
      </div>`;
    const root = this.ctx.stage.querySelector('.tiel');
    root.dataset.arena = this.arenaId;
    if (globalThis.location?.search.includes('debug')) globalThis.__tiel = this; // Test-Haken (Screenshots)
    this.refs = Object.fromEntries([...root.querySelectorAll('[data-ref]')].map((e) => [e.dataset.ref, e]));
    this.fgCanvas = root.querySelector('.tiel-fg');
    this.fg = this.fgCanvas.getContext('2d');
    this.singerG = root.querySelector('.tf-singer').getContext('2d');
    // Statische Kulisse in Anzeige-Auflösung (nie über 1920×900), einmal gemalt; deckt alles ab →
    // alpha:false (der Compositor muss darunter nichts mehr mischen)
    const bg = root.querySelector('.tiel-bg');
    paintArena(sizeCanvas(bg, W, H, perf.resolution({ scaled: false }), bg.getContext('2d', { alpha: false })), this.arenaId, { season: this.season });
    this.renderHead();
  }

  draw(dt, t) {
    // Auflösung nach Anzeige und Grafik-Stufe (web/tv/perf.js); gezeichnet wird in 1920×900-Koordinaten
    const g = sizeCanvas(this.fgCanvas, W, H, perf.resolution(), this.fg);
    g.clearRect(0, 0, W, H);
    const eco = document.body.classList.contains('eco');
    this.windowFw?.draw(g, dt);
    this.arenaFx.back(g, this.logic, t, dt, eco);
    this.arenaFx.vacuum(g, this.logic, t);
    for (const it of this.logic.items) drawItem(g, it, t);
    const all = this.logic.ranking();
    const lead = all[0];
    const leadId = lead && lead.score > 0 && all.filter((r) => r.score === lead.score).length === 1 ? lead.id : null;
    for (const b of this.logic.birds) {
      const p = this.look[b.id];
      const away = b.away;
      const pow = b.pow.bell > 0 ? 'bell' : b.pow.feather > 0 ? 'feather' : null;
      g.globalAlpha = away ? 0.4 : 1;
      drawBird(g, b, p.color, t, { variant: p.variant, hat: this.season, scale: BIRD_SCALE, glow: pow ? POWER_GLOW[pow] : false });
      g.globalAlpha = 1;
      // Name + Krone für die Führung, Power-up-Symbol (blinkt kurz vor Ablauf) – als Sprite (Text mit
      // Kontur jedes Bild neu zu rastern ist teuer, die Schilder ändern sich selten)
      const icons = ['bell', 'feather'].filter((k) => b.pow[k] > 0 && (b.pow[k] > 2 || Math.floor(t * 6) % 2)).map((k) => POWER_ICON[k]).join('');
      const label = `${b.id === leadId ? '👑 ' : ''}${p.name}${p.bot ? ' 🤖' : ''}${away ? ' 📵' : ''}${icons ? ` ${icons}` : ''}`;
      const ly = b.y - (this.season ? 172 : 150) * BIRD_SCALE;
      const tag = textSprite(label, p.color, LABEL_FONT, 6, 'rgba(10, 8, 24, 0.75)');
      const half = tag.mw / 2 + 8;
      const lx = Math.max(half, Math.min(W - half, b.x)); // Namen am Rand nicht abschneiden
      g.drawImage(tag.c, lx - tag.ax, ly - tag.ay);
    }
    for (const b of this.logic.birds) drawSay(g, b, BIRD_SCALE);
    this.fx.draw(g, dt);
  }

  drawSinger(t) {
    const g = this.singerG;
    g.clearRect(0, 0, 420, 420);
    this.singing = Math.max(0, (this.singing ?? 0) - 1 / 60);
    const b = { x: 236, y: 404, facing: 1, vx: 0, vy: 0, ground: true, stun: 0, happy: this.singing > 0 ? 1 : 0.4, eat: 0, walk: 0, flap: 0, whistle: this.singing > 0 };
    drawBird(g, b, this.byId[this.singer].color, t, { variant: this.look[this.singer]?.variant ?? 0, scale: 2.35, hat: this.season });
    g.fillStyle='#9894ac';
    g.fillRect(351,215,8,189);
    g.fillRect(322,398,66,8);
    g.beginPath(); g.ellipse(355,202,18,26,-.45,0,Math.PI*2); g.fill();
    g.fillStyle='#302847';
    for (let i=0;i<5;i++) g.fillRect(341,192+i*5,27,2);
    if (b.whistle) {
      g.font='bold 54px sans-serif';
      g.fillStyle=NOTE_COLORS[Math.floor(t*4)%4];
      g.fillText('♫',333,106+Math.sin(t*12)*12);
    }
  }

  renderPads(active) {
    this.refs.pads.innerHTML = NOTE_COLORS.map((c, i) => `<div class="tf-pad ${i === active ? 'on' : ''}" style="--c:${c}">${NOTE_ICONS[i]}</div>`).join('');
  }

  renderStatus() {
    this.refs.status.innerHTML = this.ctx.players.map((p) => {
      const a = this.answers[p.id];
      let s;
      if (this.out.has(p.id) && !a) s = '<span class="out">raus</span>';
      else if (a) s = a.ok ? (this.stage === 'judge' ? `<span class="ok">✓ +${WHISTLE_POINTS}</span>` : '<span class="ok">fertig ✓</span>') : `<span class="bad">${a.late ? '⌛ zu spät' : '✗ verpfiffen'}</span>`;
      else s = this.stage === 'repeat' ? '<span class="busy">tippt …</span>' : '<span class="muted">hört zu</span>';
      return `<div class="tf-row">${avatarHtml(p, 56)}<span class="n">${esc(p.name)}</span>${s}</div>`;
    }).join('');
  }

  renderHead() {
    const rows = this.logic.ranking(this.bonus);
    const key = rows.map((r) => `${r.id}:${r.score}:${this.ctx.isConnected(r.id)}`).join('|');
    if (key === this.lastHead) return;
    this.lastHead = key;
    this.refs.players.innerHTML = this.logic.birds.map((b) => {
      const score = rows.find((r) => r.id === b.id)?.score ?? 0;
      const p = this.byId[b.id];
      if (!p) return `<span class="chip tiel-chip tiel-bot" style="--pc:${this.look[b.id].color}" title="${esc(this.look[b.id].name)}"><span class="tiel-bot-ic">🤖</span><b>${score}</b></span>`;
      const away = !this.ctx.isConnected(p.id);
      return `<span class="chip tiel-chip ${away ? 'away' : ''}" style="--pc:${p.color}">${avatarHtml(p, 44)}<b>${score}</b></span>`;
    }).join('');
  }

  banner(text, color = null, size = null) {
    const b = document.createElement('div');
    b.className = 'banner';
    b.textContent = text;
    if (color) b.style.color = color;
    if (size) b.style.fontSize = `${size}px`;
    this.refs.banners.appendChild(b);
    setTimeout(() => b.remove(), 1900);
  }
}
