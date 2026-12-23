// Haubenalarm – TV-Seite: Nymphensittiche fangen Futter (Echtzeit), danach das Pfeif-Finale.
import { icon } from '../../shared/icons.js';
import { plural } from '../kit/plural.js';
import { TielGame, BIRD_SCALE, W, H, GROUND, DURATIONS, MELODY_LENGTHS, WHISTLE_POINTS, ITEMS, POWER, COB_SEEDS, ARENAS, ARENA_IDS, BOTS, makeMelody, growMelody, matchMelody, melodyMs, resolveArena, botCount } from './logic.js';
import { SOLO_RECORD } from '../kit/howto.js';
import { drawBird, drawItem, drawSay, shadowPath, Fx, NOTE_COLORS, POWER_COLORS } from './render.js';
import { noteSvg, drawNote } from './notes.js';
import { TagCache, drawNameTag, SCENE_TOP, INK } from '../kit/bits.js';
import { stageHeadHtml, StageHead } from '../../tv/stage.js';
import { perf, sizeCanvas } from '../../tv/perf.js';
import { paintArena } from './rooms.js';
import { ArenaFx, WindowFireworks } from './scenes.js';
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
const POWER_TEXT = { cob: 'Riesenkolben!', bell: 'Glöckchen: doppelte Körner!', feather: 'Feder: extra Flattern!' };
const POWER_GLOW = { bell: 'rgba(255, 211, 77, 0.2)', feather: 'rgba(127, 216, 255, 0.2)' };
const COUNT_AT = 1300; // nach der Arena-Ansage: 3 – 2 – 1 bis „Los!“ (READY_MS)
const COUNT_STEP = 630;
/** Canvas-Höhe: Spielfeld (H) plus Kulisse darüber bis zur Kopfleiste – füllt die ganze Bühne (992 px). */
const CH = H + SCENE_TOP;
/** Stufen mit Pfeif-Finale darüber: Szene ohne Namensschilder und Sprechblasen. */
const FINALE_STAGES = new Set(['finaleIntro', 'listen', 'repeat', 'judge', 'done']);
/** Dauer, die eine Landung nachfedert (Körper ~90 ms, danach Haube ~340 ms) – nur Darstellung */
const LAND_FX = 0.4;
/** Schnabel beim Vorpfeifen: so lange klingt ein Ton (wie die gehobene Taste, NOTE_STEP − Pause) */
const NOTE_ON = 0.38;
/** Ausweichstellen für Namensschilder (Vielfache von Schildbreite/-höhe): erst seitlich, dann gestaffelt */
const TAG_SPOTS = [[0, 0], [0.55, 0], [-0.55, 0], [0, -1], [0.55, -1], [-0.55, -1], [1.05, 0], [-1.05, 0], [0, -2]];
/** Schatten-Durchgänge: 0 = steht, 1 = in der Luft, 2 = abwesend */
const SHADOW_PASSES = [{ i: 0, c: 'rgba(0,0,0,0.25)' }, { i: 1, c: 'rgba(0,0,0,0.17)' }, { i: 2, c: 'rgba(0,0,0,0.1)' }];
const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
let lastArena = null; // „Zufall“ nimmt möglichst nicht zweimal hintereinander dieselbe Arena

export default {
  id: 'tiel',
  title: 'Haubenalarm',
  mood: 'action', // Musik: treibend (Pfeif-Finale: still, damit man die Melodie hört)
  blurb: 'Nymphensittiche im Futterrausch: Hirse fangen, Böllern ausweichen, anderen auf den Kopf hüpfen – mit Pfeif-Finale!',
  howto: (n) => ({
    goal: n === 1 ? 'Schnapp dir als Sittich so viele Körner wie möglich.' : 'Schnapp dir als Sittich mehr Körner als alle anderen.',
    play: [
      'Am Handy mit ◀ ▶ laufen, HÜPF zum Springen – in der Luft nochmal tippen zum Flattern, gedrückt halten zum Segeln.',
      'Zum Schluss das Pfeif-Finale: Melodie anhören, am Handy nachtippen.',
    ],
    points: [
      `Korn ${ITEMS.seed.points} · Kolbenhirse ${ITEMS.millet.points} · Goldhirse ${ITEMS.gold.points}. Glöckchen: ${POWER.bell} s doppelt · Feder: ${POWER.feather} s höher springen · Riesenkolben: ${COB_SEEDS} Körner.`,
      `Pfeif-Finale: +${WHISTLE_POINTS} je richtig nachgetippter Melodie – wer sich verpfeift, ist raus.`,
    ],
    special: [
      'Böller betäuben und kosten 2 Körner. Hüpft dir jemand auf den Kopf, verlierst du 1 Korn.',
      'Staubsauger-Alarm? Ab nach oben – wer unten bleibt, verliert 2 Körner.',
      n === 1 ? 'Auf „Auto“ fliegen zwei Computer-Sittiche mit, die nicht mitzählen.'
        : n === 2 ? 'Auf „Auto“ fliegt ein Computer-Sittich mit, der nicht mitzählt.'
          : 'Computer-Sittiche (Einstellung) zählen nicht mit.',
      n === 1 && SOLO_RECORD,
    ],
  }),
  minPlayers: 1,
  maxPlayers: 4,
  kind: 'action', // Spielart auf Karte und Plakat (web/core/game-meta.js)
  duration: { rounds: 1, time: 'time', base: 50 }, // grobe Dauer: Spielzeit + Startzählen und Pfeif-Finale (ca. 50 s)
  options: [
    { key: 'time', label: 'Spielzeit', choices: DURATIONS.map((s) => ({ value: s, label: `${s} s` })), default: 90 },
    { key: 'arena', label: 'Arena', choices: [{ value: 'random', label: 'Zufall' }, ...ARENA_IDS.map((id) => ({ value: id, label: ARENAS[id].name }))], default: 'random' },
    { key: 'bots', label: 'Computer-Sittiche', choices: [{ value: 'auto', label: 'Auto' }, { value: 0, label: 'Keine' }, { value: 1, label: 'Einer' }, { value: 2, label: 'Zwei' }], default: 'auto' },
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
    this.tags = new TagCache();
    this.windowFw = this.season && this.arenaId === 'room' ? new WindowFireworks() : null;
    this.arenaFx = new ArenaFx(this.arenaId, { season: this.season });
    this.bonus = {};
    this.out = new Set();
    this.answers = {};
    this.bestMelody = {};
    this.melody = [];
    this.round = -1;
    this.lastSecond = null;
    // Nur Darstellung (beeinflusst die Logik nie): Landezeitpunkt und Schildposition je Vogel
    this.pose = new Map();
    this.noteAt = -1e9;
    this.singNote = 0;
  }

  hasPlayer(id) {
    return id in this.byId;
  }

  start() {
    this.buildDom();
    this.ctx.loop((dt, now) => this.frame(dt, now / 1000));
    this.call(this.arena.name, 'title', 'Haubenalarm');
    [3, 2, 1].forEach((n, i) => this.ctx.after(COUNT_AT + i * COUNT_STEP, () => this.stage === 'ready' && this.call(String(n), 'count')));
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
    this.call('Los!', 'go');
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
        this.head.setTime(this.logic.left * 1000, this.logic.duration * 1000, { keep: true });
        this.refs.timer.classList.toggle('rush', this.logic.finalRush);
        if (sec === 10) {
          this.call('Endspurt!', 'rush', 'Hirse-Regen');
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
      this.fx.popup(e.x, e.y - 40, `+${e.points}`, e.double ? POWER_COLORS.bell : color(e.id), e.points >= 5 ? 56 : 46);
      this.notify(e.id, e.kind === 'gold' ? 'gold' : 'eat');
    } else if (e.type === 'stomp') {
      s.boing?.();
      this.fx.feathers(e.x, e.y, 7);
      if (e.lost) this.fx.popup(e.x, e.y - 30, '−1', '#E8473F');
      this.notify(e.id, 'stomp');
      this.notify(e.victim, 'stunned');
    } else if (e.type === 'boom') {
      s.boom();
      this.fx.boom(e.x, e.y - 20);
      for (const h of e.hit) {
        const b = this.logic.byId[h.id];
        if (!b) continue;
        this.fx.feathers(b.x, b.y - 60 * BIRD_SCALE, 10);
        if (h.lost) this.fx.popup(b.x, b.y - 150 * BIRD_SCALE, `−${h.lost}`, '#E8473F');
        this.notify(h.id, 'boom');
      }
    } else if (e.type === 'flap') s.flap?.();
    else if (e.type === 'bounce') s.boing?.();
    else if (e.type === 'power') {
      s.golden?.();
      this.fx.sparkle(e.x, e.y, POWER_COLORS[e.kind]);
      this.fx.popup(e.x, e.y - 50, POWER_TEXT[e.kind], POWER_COLORS[e.kind], 40);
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
      this.fx.popup(e.x, e.y - 50, 'Zisch!', '#8fd3ff', 40);
    } else if (e.type === 'drip') s.plop?.(0.15);
    else if (e.type === 'vacWarn') {
      s.wrong?.();
      s.whistle?.();
      this.call('Staubsauger!', 'warn', 'Ab nach oben!');
      for (const p of this.ctx.players) this.notify(p.id, 'vac');
    } else if (e.type === 'vacStart') s.hit?.(0.9);
    else if (e.type === 'suck') {
      s.wall?.();
      this.fx.feathers(e.x, e.y, 8);
      if (e.lost) this.fx.popup(e.x, e.y - 90, `−${e.lost}`, '#E8473F');
      this.notify(e.id, 'sucked');
    }
    if (e.type === 'eat' || e.type === 'munch') this.renderHead({ [e.id]: e.points });
    else if (e.type === 'stomp') this.renderHead(e.lost ? { [e.victim]: -e.lost } : {});
    else if (e.type === 'boom') this.renderHead(Object.fromEntries(e.hit.filter((x) => x.lost).map((x) => [x.id, -x.lost])));
    else if (e.type === 'suck') this.renderHead(e.lost ? { [e.id]: -e.lost } : {});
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
    this.head.setTime(0, this.logic.duration * 1000, { keep: true });
    this.refs.timer.classList.remove('rush');
    const top = this.logic.ranking()[0];
    const botWin = top && this.look[top.id]?.bot && this.logic.ranking().filter((r) => r.score === top.score).length === 1;
    this.call('Zeit um!', 'end', botWin ? `${this.look[top.id].name} war am gierigsten` : 'Gleich: das Pfeif-Finale');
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
    for (const el of [...this.refs.banners.children]) el.remove();
    this.head.setTime(null);
    this.setHeadCall('Pfeif-Finale');
    this.refs.fKicker.textContent = 'Pfeif-Finale';
    this.refs.fTitle.innerHTML = `${this.nameHtml(this.singer)} pfeift vor`;
    this.refs.fSub.innerHTML = `Der Vielfraß der Runde. Hört gut zu und tippt die Melodie am Handy nach – jede richtige bringt <b class="plus">+${WHISTLE_POINTS}</b>. Wer sich verpfeift, fliegt raus.`;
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
    this.setHeadCall(`Melodie ${this.round + 1}/${MELODY_LENGTHS.length}`);
    this.refs.fKicker.textContent = `Melodie ${this.round + 1} von ${MELODY_LENGTHS.length} · ${len} Töne`;
    this.refs.fTitle.innerHTML = 'Hört gut zu …';
    // Genitiv: „Annas Sittich“, aber „Maximilianus’ Sittich“
    const gen = /[sßxz]$/i.test(this.byId[this.singer]?.name ?? '') ? '’' : 's';
    this.refs.fSub.innerHTML = `${this.nameHtml(this.singer)}${gen} Sittich pfeift vor.`;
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
        // Schnabel öffnet sich genau mit diesem Ton (auch bei stummem TV und bei gleichem Ton hintereinander)
        this.noteAt = this.ctx.now();
        this.singNote = n;
        this.ctx.after(NOTE_ON * 1000, () => live() && this.renderPads(-1));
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
    this.refs.fTitle.innerHTML = 'Jetzt ihr!';
    this.refs.fSub.innerHTML = `${icon('phone')} Am Handy nachtippen – in der richtigen Reihenfolge.`;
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
    const names = winners.map((id) => this.nameHtml(id));
    this.refs.fTitle.innerHTML = names.length ? 'Richtig gepfiffen!' : 'Alle verpfiffen!';
    this.refs.fSub.innerHTML = names.length ? `${names.join(', ')} ${names.length > 1 ? 'pfeifen' : 'pfeift'} richtig mit: <b class="plus">+${WHISTLE_POINTS}</b>` : 'Keiner hat die Melodie getroffen.';
    if (names.length) this.ctx.sound.sunk(); else this.ctx.sound.wrong();
    this.renderStatus();
    this.renderHead(Object.fromEntries(winners.map((id) => [id, WHISTLE_POINTS])));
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
    out.push(...topOf(st('gold')).map((id) => ({ id, icon: 'star', title: 'Goldschnabel', text: `${name(id)} schnappte sich ${st('gold')[id]}× Goldhirse` })));
    out.push(...topOf(st('stomps')).map((id) => ({ id, icon: 'bolt', title: 'Kopf-Hüpfer', text: `${name(id)} landete ${st('stomps')[id]}× auf fremden Köpfen` })));
    out.push(...topOf(st('powers'), { min: 2 }).map((id) => ({ id, icon: 'bolt', title: 'Power-Sittich', text: `${name(id)} schnappte sich ${st('powers')[id]} Power-ups` })));
    out.push(...topOf(this.bestMelody, { min: 5 }).map((id) => ({ id, icon: 'music', title: 'Pfeifkönig', text: `${name(id)} pfiff ${this.bestMelody[id]} Töne fehlerfrei nach` })));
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
        ${stageHeadHtml({ gameId: 'tiel', title: 'Haubenalarm', sub: this.arena.name, players: this.headPlayers(), cls: 'tiel-head' })}
        <div class="tiel-scene">
          <canvas class="tiel-bg" width="${W}" height="${CH}"></canvas>
          <canvas class="tiel-fg" width="${W}" height="${CH}"></canvas>
          <div class="tiel-banners" data-ref="banners"></div>
          <div class="tiel-finale" data-ref="finale" hidden>
            <div class="tf-left"><canvas class="tf-singer" width="420" height="420"></canvas></div>
            <div class="tf-main">
              <div class="tf-card paper ink">
                <span class="kicker" data-ref="fKicker"></span>
                <h2 data-ref="fTitle"></h2>
                <p data-ref="fSub"></p>
              </div>
              <div class="tf-pads" data-ref="pads"></div>
              <div class="tf-bar" data-ref="fBar"><div></div></div>
            </div>
            <div class="tf-status" data-ref="status"></div>
          </div>
        </div>
      </div>`;
    const root = this.ctx.stage.querySelector('.tiel');
    root.dataset.arena = this.arenaId;
    if (globalThis.location?.search.includes('debug')) globalThis.__tiel = this; // Test-Haken (Screenshots)
    this.refs = Object.fromEntries([...root.querySelectorAll('[data-ref]')].map((e) => [e.dataset.ref, e]));
    this.fgCanvas = root.querySelector('.tiel-fg');
    this.fg = this.fgCanvas.getContext('2d');
    this.singerG = root.querySelector('.tf-singer').getContext('2d');
    // Statische Kulisse in Anzeige-Auflösung (nie über 1920×992), einmal gemalt; deckt alles ab →
    // alpha:false (der Compositor muss darunter nichts mehr mischen). Gemalt in Spielfeld-Koordinaten,
    // darüber SCENE_TOP px Wand/Himmel bis zur Kopfleiste.
    const bg = root.querySelector('.tiel-bg');
    const bgG = sizeCanvas(bg, W, CH, perf.resolution({ scaled: false }), bg.getContext('2d', { alpha: false }));
    bgG.translate(0, SCENE_TOP);
    paintArena(bgG, this.arenaId, { season: this.season, top: SCENE_TOP });
    this.buildHead();
  }

  draw(dt, t) {
    // Auflösung nach Anzeige und Grafik-Stufe (web/tv/perf.js); gezeichnet wird in 1920×900-Koordinaten
    // (Spielfeld), das Canvas reicht SCENE_TOP px darüber bis zur Kopfleiste
    const k = perf.resolution();
    const g = sizeCanvas(this.fgCanvas, W, CH, k, this.fg);
    g.translate(0, SCENE_TOP);
    g.clearRect(0, -SCENE_TOP, W, CH);
    const eco = document.body.classList.contains('eco');
    this.fx.eco = eco;
    const calm = eco || !!reducedMotion?.matches; // Sparmodus/reduzierte Bewegung: kein Nachfedern, kein Kulissen-Feuerwerk
    if (!calm) this.windowFw?.draw(g, dt);
    this.arenaFx.back(g, this.logic, t, dt, eco, calm);
    this.arenaFx.vacuum(g, this.logic, t);
    for (const it of this.logic.items) drawItem(g, it, t);
    const all = this.logic.ranking();
    const lead = all[0];
    const leadId = lead && lead.score > 0 && all.filter((r) => r.score === lead.score).length === 1 ? lead.id : null;
    const placed = [];
    // Im Pfeif-Finale liegt die Szene gedimmt hinter den Kacheln: keine Namen, keine Sprechblasen
    const labels = !FINALE_STAGES.has(this.stage);
    // Schatten zuerst (hinter allen Vögeln), nur auf der Fläche, die wirklich darunter liegt. Gebündelt:
    // stehende Vögel kräftig, fliegende blasser, abwesende ganz blass – höchstens drei fill-Aufrufe.
    for (const pass of SHADOW_PASSES) {
      let any = false;
      for (const b of this.logic.birds) {
        if ((b.away ? 2 : b.ground ? 0 : 1) !== pass.i) continue;
        const sf = this.surfaceUnder(b);
        if (!any) g.beginPath();
        any = shadowPath(g, b.x, sf.y, BIRD_SCALE, b.facing, sf.y - b.y, sf.p ? sf.p.x1 : null, sf.p ? sf.p.x2 : null) || any;
      }
      if (any) {
        g.fillStyle = pass.c;
        g.fill();
      }
    }
    for (const b of this.logic.birds) {
      const p = this.look[b.id];
      const away = b.away;
      const pow = b.pow.bell > 0 ? 'bell' : b.pow.feather > 0 ? 'feather' : null;
      // Landung erkennen (Übergang Luft → Stange); reine Anzeige, die Logik bleibt unberührt
      let ps = this.pose.get(b.id);
      if (!ps) this.pose.set(b.id, (ps = { ground: b.ground, landT: -1e9, ox: null, oy: null, spot: 0 }));
      if (b.ground && !ps.ground) ps.landT = t;
      ps.ground = b.ground;
      const since = t - ps.landT;
      const land = !calm && b.ground && since >= 0 && since < LAND_FX ? since : null;
      g.globalAlpha = away ? 0.4 : 1;
      drawBird(g, b, p.color, t, { variant: p.variant, hat: this.season, scale: BIRD_SCALE, glow: pow ? POWER_GLOW[pow] : false, shadow: false, land });
      g.globalAlpha = 1;
      if (!labels) continue;
      // Papier-Namensschild wie in allen Action-Spielen: Krone für die Führung, Zahnrad für Computer-Sittiche,
      // „offline“, Power-up-Zeichen (blinkt kurz vor Ablauf). Als Sprite (TagCache), ändert sich selten.
      const marks = [];
      if (b.id === leadId) marks.push('crown');
      if (p.bot) marks.push('bot');
      if (away) marks.push('off');
      for (const kk of ['bell', 'feather']) if (b.pow[kk] > 0 && (b.pow[kk] > 2 || Math.floor(t * 6) % 2)) marks.push(kk);
      const tag = this.tags.get(p.name, p.color, k, { marks, size: 28 });
      placed.push({ tag, x: b.x, y: b.y - (this.season ? 166 : 144) * BIRD_SCALE, a: away ? 0.6 : 1, b, ps });
    }
    this.placeTags(placed, dt, calm);
    // Kurze Verbindung vom verschobenen Schild zur Figur (ein Pfad für alle), dann die Schilder
    let link = false;
    for (const s of placed) {
      const head = s.b.y - (this.season ? 150 : 128) * BIRD_SCALE;
      if (head - s.y < 30 && Math.abs(s.x - s.b.x) < s.tag.w / 2) continue;
      if (!link) {
        g.beginPath();
        link = true;
      }
      const half = s.tag.w / 2 - 14;
      g.moveTo(Math.max(s.x - half, Math.min(s.x + half, s.b.x)), s.y - 4);
      g.lineTo(s.b.x, head);
    }
    if (link) {
      g.strokeStyle = INK;
      g.lineWidth = 4;
      g.lineCap = 'round';
      g.stroke();
      g.lineCap = 'butt';
    }
    for (const s of placed) drawNameTag(g, s.tag, s.x, s.y, s.a);
    // Sprechblasen über dem (ggf. verschobenen) Schild, nie darauf
    for (const s of placed) drawSay(g, s.b, BIRD_SCALE, { above: s.y - (s.tag.ay - 6), minY: 8 - SCENE_TOP });
    this.fx.draw(g, dt);
  }

  /** Fläche direkt unter dem Vogel (Stange, Schaukel, Brett … oder Boden); Wäscheleinen tragen keinen Schatten. */
  surfaceUnder(b) {
    if (b.ground) return { y: b.y, p: b.on && b.on.kind !== 'line' ? b.on : null };
    let best = null;
    for (const p of this.logic.perches) {
      if (p.kind === 'line' || b.x < p.x1 || b.x > p.x2 || p.y < b.y - 0.5) continue;
      if (!best || p.y < best.y) best = p;
    }
    return best ? { y: best.y, p: best } : { y: GROUND, p: null };
  }

  /**
   * Namensschilder ohne Überlappung: Stehen Vögel dicht beisammen, weicht ein Schild erst seitlich aus, dann
   * gestaffelt nach oben – und möglichst nicht über ein Korn. Die zuletzt gewählte Stelle hat Vorrang (kein
   * Springen von Bild zu Bild); der Weg dorthin wird kurz geglättet (im Sparmodus sofort).
   */
  placeTags(placed, dt, calm) {
    const items = this.logic.items;
    const done = [];
    const boxOf = (tag, x, y) => [x - tag.w / 2 + 6, y - tag.ay + 6, x + tag.w / 2 - 6, y];
    const overlaps = (a, c) => a[0] < c[2] + 4 && c[0] < a[2] + 4 && a[1] < c[3] + 4 && c[1] < a[3] + 4;
    const hitsItem = (bx) => items.some((it) => it.x > bx[0] - 26 && it.x < bx[2] + 26 && it.y > bx[1] - 40 && it.y < bx[3] + 34);
    // untere Vögel zuerst (wie bisher): obere Schilder weichen aus
    placed.sort((a, b) => b.y - a.y);
    for (const s of placed) {
      const h = s.tag.ay - 6 + 4;
      const half = s.tag.w / 2 + 6;
      const near = done.reduce((m, o) => (Math.abs(o.b.x - s.b.x) < Math.abs(m - s.b.x) ? o.b.x : m), Infinity);
      const away = near === Infinity ? 1 : s.b.x >= near ? 1 : -1; // seitlich weg vom Nachbarn
      const spotAt = (i) => {
        const [fx, fy] = TAG_SPOTS[i];
        const x = Math.max(half, Math.min(W - half, s.x + fx * away * s.tag.w));
        const y = Math.max(-SCENE_TOP + s.tag.ay + 8, s.y + fy * h);
        return { x, y, box: boxOf(s.tag, x, y) };
      };
      const free = (c) => !done.some((o) => overlaps(c.box, o.box));
      let pick = null;
      let fallback = null;
      const order = [0, s.ps.spot, ...TAG_SPOTS.keys()]; // eigener Platz, sonst die zuletzt gewählte Stelle
      for (const i of order) {
        const c = { ...spotAt(i), i };
        if (!free(c)) continue;
        if (!fallback) fallback = c;
        if (!hitsItem(c.box)) {
          pick = c;
          break;
        }
      }
      if (!pick) pick = fallback;
      if (!pick) {
        // alles belegt: wie früher über den höchsten Nachbarn stapeln
        let y = s.y;
        for (const o of done) if (Math.abs(s.x - o.x) < (s.tag.w + o.tag.w) / 2 - 16 && Math.abs(y - o.y) < h) y = o.y - h;
        pick = { ...spotAt(0), y, box: boxOf(s.tag, spotAt(0).x, y), i: 0 };
      }
      s.ps.spot = pick.i;
      // Nur die Ausweich-Verschiebung gleitet (das Schild selbst folgt dem Vogel ohne Verzögerung)
      const ox = pick.x - s.x;
      const oy = pick.y - s.y;
      const ease = calm || s.ps.ox == null ? 1 : Math.min(1, dt * 14);
      s.ps.ox = s.ps.ox == null ? ox : s.ps.ox + (ox - s.ps.ox) * ease;
      s.ps.oy = s.ps.oy == null ? oy : s.ps.oy + (oy - s.ps.oy) * ease;
      s.x = Math.max(half, Math.min(W - half, s.x + s.ps.ox));
      s.y += s.ps.oy;
      done.push({ ...s, x: pick.x, y: pick.y, box: pick.box });
    }
  }

  drawSinger(t) {
    const g = this.singerG;
    g.clearRect(0, 0, 420, 420);
    // Schnabel im Takt des gerade gespielten Tons: öffnet in 60 ms, bleibt offen, schließt mit dem Ton
    const since = (this.ctx.now() - this.noteAt) / 1000;
    const on = this.stage === 'listen' && since >= 0 && since < NOTE_ON;
    const env = !on ? 0 : since < 0.06 ? since / 0.06 : since > NOTE_ON - 0.08 ? (NOTE_ON - since) / 0.08 : 1;
    const b = { x: 236, y: 404, facing: 1, vx: 0, vy: 0, ground: true, stun: 0, happy: on ? 1 : 0.4, eat: 0, walk: 0, flap: 0, whistle: on, beak: 7 * env };
    drawBird(g, b, this.byId[this.singer].color, t, { variant: this.look[this.singer]?.variant ?? 0, scale: 2.35, hat: this.season });
    // Mikrofon mit Tintenkontur
    g.beginPath();
    g.rect(351, 215, 8, 185);
    g.rect(322, 396, 66, 8);
    g.moveTo(371, 194);
    g.ellipse(355, 202, 18, 26, -0.45, 0, Math.PI * 2);
    g.strokeStyle = INK;
    g.lineWidth = 7;
    g.lineJoin = 'round';
    g.stroke();
    g.fillStyle = '#9894ac';
    g.fill();
    g.fillStyle='#302847';
    for (let i=0;i<5;i++) g.fillRect(341,192+i*5,27,2);
    // Note des klingenden Tons in seiner Form und Farbe (wie die Taste)
    if (on) drawNote(g, this.singNote, 352, 92 - 18 * Math.min(1, since / NOTE_ON), 64, NOTE_COLORS[this.singNote]);
  }

  /** Vier Ton-Tasten (einmal angelegt, 2 × 2 wie am Handy); active = gerade vorgespielter Ton, −1 = keiner. */
  renderPads(active) {
    if (!this.refs.pads.children.length) {
      this.refs.pads.innerHTML = NOTE_COLORS.map((c, i) => `<div class="tf-pad" data-n="${i}" style="--c:${c}">${noteSvg(i)}</div>`).join('');
    }
    [...this.refs.pads.children].forEach((el, i) => el.classList.toggle('on', i === active));
  }

  nameHtml(id) {
    const p = this.byId[id];
    return `<b class="tf-name" style="--c:${p?.color ?? '#fff'}">${esc(p?.name ?? '?')}</b>`;
  }

  renderStatus() {
    this.refs.status.innerHTML = this.ctx.players.map((p) => {
      const a = this.answers[p.id];
      let s;
      let cls = '';
      if (this.out.has(p.id) && !a) { s = '<span class="out">raus</span>'; cls = 'is-out'; }
      else if (a) {
        cls = a.ok ? 'is-ok' : 'is-bad';
        s = a.ok
          ? `<span class="ok stamp good">${icon('check')}${this.stage === 'judge' ? `+${WHISTLE_POINTS}` : 'fertig'}</span>`
          : `<span class="bad stamp">${a.late ? `${icon('clock')}zu spät` : `${icon('cross')}verpfiffen`}</span>`;
      } else s = this.stage === 'repeat' ? '<span class="busy">tippt …</span>' : '<span class="muted">hört zu</span>';
      return `<div class="tf-row paper ink ${cls}" style="--c:${p.color}">${avatarHtml(p, 56)}<span class="n ${String(p.name).length > 9 ? 'long' : ''}">${esc(p.name)}</span>${s}</div>`;
    }).join('');
  }

  leaderId(rows) {
    const lead = rows[0];
    return lead && lead.score > 0 && rows.filter((r) => r.score === lead.score).length === 1 ? lead.id : null;
  }

  /** Plätze der Kopfleiste: Menschen und Computer-Sittiche (gezeichneter Roboter statt Avatar) */
  headPlayers() {
    return this.logic.birds.map((b) => {
      const p = this.byId[b.id];
      const look = this.look[b.id];
      return { ...(p ?? {}), id: b.id, name: look.name, color: look.color, bot: !p, cls: p ? 'tiel-chip' : 'tiel-chip tiel-bot' };
    });
  }

  seats(gain = {}) {
    const rows = this.logic.ranking(this.bonus);
    const leadId = this.leaderId(rows);
    return this.logic.birds.map((b) => {
      const p = this.byId[b.id];
      return {
        id: b.id,
        score: rows.find((r) => r.id === b.id)?.score ?? 0,
        lead: b.id === leadId,
        off: p ? !this.ctx.isConnected(p.id) : false,
        gain: gain[b.id] ?? null,
      };
    });
  }

  /** Gemeinsame Kopfleiste (web/tv/stage.js) einmal anlegen; danach nur Plätze/Zeit/Ansage anfassen. */
  buildHead() {
    this.head = new StageHead(this.ctx.stage.querySelector('.stage-head'), this.headPlayers());
    this.refs.timer = this.head.ref.time;
    this.refs.timer.classList.add('tiel-timer');
    this.head.setTime(this.logic.duration * 1000, this.logic.duration * 1000, { keep: true });
    this.renderHead();
  }

  setHeadCall(text) {
    this.head.setCall({ html: esc(text) });
  }

  renderHead(gain = {}) {
    if (!this.head) return;
    this.head.setSeats(this.seats(gain));
  }

  /**
   * Große Ansage auf Papier (Arena, 3-2-1, Los!, Endspurt, Staubsauger, Zeit um).
   * Verschwindet über die Spieluhr (bei Pause bleibt sie stehen).
   */
  call(text, kind = '', sub = '') {
    for (const el of [...this.refs.banners.children]) if (kind === 'count' || kind === 'go' || el.classList.contains('count')) el.remove();
    const b = document.createElement('div');
    b.className = `tiel-call paper ink ${kind}`;
    b.innerHTML = `<span class="display">${esc(text)}</span>${sub ? `<span class="hand">${esc(sub)}</span>` : ''}`;
    this.refs.banners.appendChild(b);
    const ms = kind === 'count' ? COUNT_STEP - 20 : kind === 'title' ? COUNT_AT - 20 : kind === 'warn' ? 2400 : 1900;
    b.style.setProperty('--ms', `${ms}ms`);
    this.ctx.after(ms, () => b.remove());
  }
}
