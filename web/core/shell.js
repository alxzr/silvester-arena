// Spiel-Gerüst: virtuelle, pausierbare Uhr + Timer + Fehlerschutz.
//
// Jedes Spiel bekommt über ctx eine Uhr, die bei Pause (Mitternacht, zu wenige Spieler,
// Spielleitung drückt Pause) einfach stehen bleibt. Spiele brauchen deshalb keinen eigenen
// Pause-Code: Zeitlimits, Animationen und Verzögerungen laufen über ctx.now/after/every/loop.

export class GameClock {
  constructor(realNow = () => performance.now()) {
    this.realNow = realNow;
    this.start = realNow();
    this.pausedTotal = 0;
    this.pauseStart = null;
    this.reasons = new Set();
    this.timers = [];
    this.timerSeq = 0;
  }

  /** Virtuelle Zeit in ms seit Spielstart (steht während der Pause). */
  now() {
    const t = this.pauseStart ?? this.realNow();
    return t - this.start - this.pausedTotal;
  }

  get paused() {
    return this.reasons.size > 0;
  }

  pause(reason) {
    if (this.reasons.has(reason)) return false;
    const wasPaused = this.paused;
    this.reasons.add(reason);
    if (!wasPaused) this.pauseStart = this.realNow();
    return !wasPaused;
  }

  /** @returns {boolean} true, wenn die Uhr dadurch wieder läuft */
  resume(reason) {
    if (!this.reasons.delete(reason)) return false;
    if (this.paused) return false;
    this.pausedTotal += this.realNow() - this.pauseStart;
    this.pauseStart = null;
    return true;
  }

  /** fn nach ms virtueller Zeit; gibt eine Abbruch-Funktion zurück. */
  after(ms, fn) {
    const timer = { id: ++this.timerSeq, at: this.now() + ms, fn, every: null };
    this.timers.push(timer);
    return () => this.cancel(timer.id);
  }

  every(ms, fn) {
    const timer = { id: ++this.timerSeq, at: this.now() + ms, fn, every: ms };
    this.timers.push(timer);
    return () => this.cancel(timer.id);
  }

  cancel(id) {
    this.timers = this.timers.filter((t) => t.id !== id);
  }

  clear() {
    this.timers = [];
  }

  /** Fällige Timer ausführen (vom Gerüst regelmäßig aufgerufen). */
  pump() {
    if (this.paused) return;
    const now = this.now();
    // in Fälligkeitsreihenfolge, auch wenn Timer weitere Timer anlegen
    for (let guard = 0; guard < 1000; guard++) {
      const due = this.timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) return;
      if (due.every) due.at += due.every;
      else this.cancel(due.id);
      due.fn();
      if (this.paused) return;
    }
  }
}

/**
 * Hält eine laufende Spielinstanz. Fängt Fehler ab, verwaltet Pausen und Spielerwechsel.
 *
 * host: { send(id,data), sound, toast(html), customWords(), isConnected(id) (= spielt gerade mit: verbunden und setzt
 *         nicht aus), isAway?(id),
 *         finish(ranking|null), onError(err), onPauseChange(reasons:Set), onBegin?() }
 */
export class GameShell {
  constructor(def, { players, stage, options, host, intro = null, clock = new GameClock(), raf = globalThis.requestAnimationFrame ? (f) => globalThis.requestAnimationFrame(f) : null, perf = null, season = false, seasonMode = 'auto' }) {
    this.def = def;
    /** Regelkarte vor dem Spiel: { ms, html (TV-Overlay), view (Handy-Ansicht) } oder null */
    this.intro = intro;
    this.inIntro = false;
    this.stage = stage;
    this.host = host;
    this.clock = clock;
    this.frames = new Set();
    this.dead = false;
    this.raf = raf;
    /** Grafik-Qualität (web/tv/perf.js): misst die Bildabstände, gibt ggf. den 30-FPS-Takt vor */
    this.perf = perf;
    this.playerIds = players.map((p) => p.id);

    const shell = this;
    this.ctx = {
      players,
      stage,
      options,
      /** Silvester-Optik/-Inhalte aktiv (Saison bzw. Einstellung der Spielleitung) – beim Spielstart festgelegt */
      season: !!season,
      /** Einstellung der Spielleitung: 'auto' | 'on' | 'off' (bei 'off' keine Silvester-Inhalte einstreuen) */
      seasonMode: ['auto', 'on', 'off'].includes(seasonMode) ? seasonMode : 'auto',
      send: (id, data) => host.send(id, data),
      sound: host.sound,
      toast: host.toast,
      customWords: host.customWords,
      isConnected: host.isConnected,
      /** Setzt der Platz gerade aus? isConnected meldet ihn dann schon als weg – das hier ist nur für die Anzeige. */
      isAway: (id) => !!host.isAway?.(id),
      now: () => clock.now(),
      after: (ms, fn) => clock.after(ms, () => shell.guard(fn)),
      every: (ms, fn) => clock.every(ms, () => shell.guard(fn)),
      /** Pro Bildschirmframe: fn(dt in s – 0 während Pause, virtuelle Zeit in ms) */
      loop: (fn) => {
        shell.frames.add(fn);
        return () => shell.frames.delete(fn);
      },
      get paused() {
        return clock.paused;
      },
      /** ranking: [{id, place, scoreLabel}]; highlights (optional): [{id, icon, title, text}] */
      finish: (ranking, highlights) => shell.finish(ranking, highlights),
    };
    this.game = this.guard(() => def.create(this.ctx));
  }

  guard(fn) {
    if (this.dead) return undefined;
    try {
      return fn();
    } catch (err) {
      this.fail(err);
      return undefined;
    }
  }

  fail(err) {
    if (this.dead) return;
    this.destroy();
    this.host.onError(err);
  }

  start() {
    if (this.dead) return;
    this.timer = setInterval(() => this.guard(() => this.clock.pump()), 50);
    let last = null;
    const perf = this.perf;
    perf?.beginGame(globalThis.performance?.now() ?? 0);
    const frame = (t) => {
      if (this.dead) return;
      const paused = this.clock.paused;
      if (paused) perf?.pause();
      else perf?.tick(t);
      // Sparstufe 3: nur jedes zweite Bild zeichnen (30-FPS-Takt). dt ist dann ~1/30 s – die Spiele
      // rechnen intern in festen kleinen Schritten (bis 0,1 s je Aufruf), laufen also gleich schnell.
      if (!paused && last !== null && perf?.fps === 30 && t - last < 1000 / 30 - 4) {
        this.raf?.(frame);
        return;
      }
      // Höchstens 0,1 s pro Bild nachholen: auch bei 10 FPS vergeht die Spielzeit wie die echte Zeit
      const dt = last === null || paused ? 0 : Math.min(0.1, (t - last) / 1000);
      last = t;
      const now = this.clock.now();
      const w0 = perf ? performance.now() : 0;
      for (const fn of this.frames) {
        this.guard(() => fn(dt, now));
        if (this.dead) return;
      }
      if (perf && !paused) perf.frame(t, performance.now() - w0);
      this.raf?.(frame);
    };
    this.raf?.(frame);
    if (this.intro) {
      // Erst die Regeln zeigen (pausierbar über die Spieluhr), dann das eigentliche Spiel starten
      this.inIntro = true;
      this.introEl = globalThis.document?.createElement('div') ?? null;
      if (this.introEl && this.stage) {
        this.introEl.className = 'rules-card';
        this.introEl.innerHTML = this.intro.html;
        this.stage.append(this.introEl);
      }
      for (const id of this.playerIds) if (this.host.isConnected(id)) this.syncPlayer(id);
      this.introEnd = this.clock.now() + this.intro.ms;
      this.cancelIntro = this.clock.after(this.intro.ms, () => this.guard(() => this.begin()));
    } else this.begin();
    if (!this.dead) this.checkPlayers();
  }

  /** Regelkarte vorbei → Spiel starten. */
  begin() {
    if (this.started || this.dead) return;
    this.started = true;
    this.inIntro = false;
    this.cancelIntro?.();
    this.introEl?.remove();
    this.introEl = null;
    this.intro?.onBegin?.();
    this.guard(() => this.game?.start());
    this.host.onBegin?.();
    // Wer während der Regelkarte gegangen ist, muss das Spiel trotzdem erfahren
    if (this.intro && !this.dead) for (const id of this.playerIds) if (!this.host.isConnected(id)) this.guard(() => this.game?.onPlayerLeft?.(id));
    // Handys von der Regelansicht auf das Spiel umschalten (Spiele syncen beim Start nicht immer alle)
    if (this.intro && !this.dead) for (const id of this.playerIds) if (this.host.isConnected(id)) this.syncPlayer(id);
  }

  message(id, msg) {
    if (this.clock.paused || this.inIntro) return; // Eingaben während der Pause / Regelkarte verwerfen
    if (!this.hasPlayer(id)) return; // Zuschauer (später dazugekommen) spielen nicht mit
    this.guard(() => this.game?.onMessage(id, msg));
  }

  hasPlayer(id) {
    return this.playerIds.includes(id);
  }

  syncPlayer(id) {
    if (this.inIntro) return this.host.send(id, this.intro.view);
    this.guard(() => this.game?.syncPlayer(id));
  }

  pause(reason) {
    if (this.clock.pause(reason) && !this.inIntro) this.guard(() => this.game?.onPause?.());
    this.host.onPauseChange(this.clock.reasons);
  }

  resume(reason) {
    if (this.clock.resume(reason)) {
      if (!this.inIntro) this.guard(() => this.game?.onResume?.());
      // Handys neu synchronisieren (Restzeiten haben sich verschoben)
      for (const id of this.playerIds) if (this.host.isConnected(id)) this.syncPlayer(id);
    }
    this.host.onPauseChange(this.clock.reasons);
  }

  get pauseReasons() {
    return this.clock.reasons;
  }

  /** Restzeit der Regelkarte in ms (Spieluhr – steht in der Pause); 0 außerhalb der Regelkarte. */
  get introLeft() {
    return this.inIntro ? Math.max(0, (this.introEnd ?? 0) - this.clock.now()) : 0;
  }

  /** Spielleitung überspringt den aktuellen Zug (falls das Spiel das kann). */
  get canSkip() {
    return this.inIntro || typeof this.game?.onSkip === 'function';
  }

  skip() {
    if (this.clock.paused) return;
    if (this.inIntro) return this.begin();
    this.guard(() => this.game?.onSkip?.());
  }

  playerLeft(id) {
    if (!this.inIntro) this.guard(() => this.game?.onPlayerLeft?.(id));
    this.checkPlayers();
  }

  playerReturned(id) {
    if (!this.inIntro) this.guard(() => this.game?.onPlayerReturned?.(id));
    this.checkPlayers();
    this.syncPlayer(id);
  }

  /** Zu wenige verbundene Mitspieler → Pause statt das Spiel „durchlaufen“ zu lassen. */
  checkPlayers() {
    if (this.dead) return; // z. B. in onPlayerLeft abgestürzt – keine Pause mehr melden
    const online = this.playerIds.filter((id) => this.host.isConnected(id)).length;
    if (online < Math.max(1, this.def.minPlayers)) this.pause('players');
    else this.resume('players');
  }

  finish(ranking, highlights = []) {
    if (this.dead) return;
    this.destroy();
    this.host.finish(ranking, highlights);
  }

  destroy() {
    if (this.dead) return;
    this.dead = true;
    this.perf?.endGame();
    clearInterval(this.timer);
    this.clock.clear();
    this.frames.clear();
    try {
      this.game?.destroy?.();
    } catch {
      /* beim Aufräumen egal */
    }
  }
}
