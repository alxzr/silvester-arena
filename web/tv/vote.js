// Abstimmung über das nächste Spiel – TV-Seite: Ablauf, Uhren, Anzeige am Fernseher und Ansicht für die Handys.
// Reine Logik (Auswahl, Auszählung): web/core/vote.js. Eingehängt in web/tv/main.js an wenigen Stellen:
// Nachricht `vote`, Lobby-/Ergebnis-Ansicht (`canVote`), syncPlayer (Ansicht `vote`), syncAll (check), render,
// Fernbedienung (Zurück bricht ab).
//
// Die Abstimmung liegt über der Lobby (state.mode bleibt 'lobby'; vom Ergebnis aus wechselt der TV erst in die Lobby).
// So gelten Aussetzen, Gehen, Spielleitung und Mitternacht unverändert; nach jeder Änderung prüft check() den Stand.
import { Vote, VOTE_MS, REVEAL_MS, canVote, pickCandidates, fitsCount } from '../core/vote.js';
import { KINDS, gameMinutes, cleanOptions } from '../core/game-meta.js';
import { MIX_SPICY, mixSettings } from '../core/mix.js';
import { badge } from '../shared/art.js';
import { icon } from '../shared/icons.js';
import { avatarHtml } from './avatar.js';
import { esc } from './dom.js';

export class VoteHost {
  /**
   * @param {object} o
   * @param {import('../core/room.js').Room} o.room
   * @param {{id:string,title:string,kind?:string,minPlayers:number,maxPlayers:number}[]} o.games
   * @param {object} o.state TV-Zustand (mode, mix, midnight, playedGames, gameOpts, page, fame)
   * @param {(id:string, options:object)=>boolean} o.start Spiel starten wie per `startGame` der Spielleitung
   * @param {()=>void} o.toLobby zur Lobby (rendert und synct)
   * @param {()=>void} o.closeRemote Fernbedienungs-Menü schließen
   * @param {(seat:string)=>void} o.syncPlayer
   * @param {()=>void} o.syncAll
   * @param {()=>void} o.redraw Bildschirm der TV-Seite neu zeichnen (render)
   * @param {(html:string)=>void} o.toast
   * @param {{tick?:Function, ding?:Function}} [o.sound]
   * @param {()=>number} [o.rng]
   * @param {()=>string[]} [o.mixOff] im Party-Mix abgewählte Spiele (am TV gemerkt)
   * @param {()=>string} [o.mixTone] zuletzt am TV gestarteter Mix-Ton ('mild' | 'spicy'), Rückfall ohne Angabe vom Handy
   */
  constructor(o) {
    // Abhängigkeiten als Felder (Namen dürfen keine Methode verdecken – siehe Liste oben)
    Object.assign(this, { rng: Math.random, now: () => Date.now(), mixOff: () => [], mixTone: () => null }, o);
    /** @type {Vote|null} */
    this.vote = null;
    this.timer = null; // Wahlende bzw. Spielstart nach dem Sieger
    this.ticker = null; // Countdown am TV
    this.soonTimer = null; // aufgeschobene Prüfung (check läuft innerhalb von syncAll)
    this.painted = null; // { key, el } – zuletzt aufgebaute Anzeige
    if (typeof location !== 'undefined' && /[?&]debug\b/.test(location.search)) globalThis.__arenaVote = this; // Tests
  }

  get active() {
    return !!this.vote;
  }

  // ---- Abfragen ---------------------------------------------------------------------------------------

  activeIds() {
    return this.room.active().map((p) => p.id);
  }

  fits(id) {
    return fitsCount(this.games.find((g) => g.id === id), this.room.active().length);
  }

  /** Darf die Leitung gerade „Abstimmen lassen“ tippen? (Lobby oder Ergebnis, kein Party-Mix, nicht um Mitternacht) */
  offer() {
    const s = this.state;
    return !this.vote && (s.mode === 'lobby' || s.mode === 'results') && !s.mix && !s.midnight && canVote(this.games, this.room.active().length);
  }

  // ---- Nachrichten vom Handy -----------------------------------------------------------------------

  /**
   * { type:'vote', action:'start'|'cancel'|'pick', game?, options?, tone?, id? }
   * `pick`/`cancel` tragen die Kennung der Abstimmung (`id` aus der Ansicht): Ein nachgeschickter Tipp aus einer
   * früheren Abstimmung wirkt so nicht in der nächsten. Ohne `id` (ältere Handy-Seite) gilt die laufende.
   */
  onMessage(player, msg) {
    const leader = this.room.leader?.id === player.id;
    const stale = msg.id != null && msg.id !== this.vote?.id;
    if (msg.action === 'start') {
      if (!leader || !this.offer()) return this.syncPlayer(player.id);
      return this.begin(msg.options, msg.tone);
    }
    if (msg.action === 'cancel') {
      if (!leader || !this.vote || stale) return this.syncPlayer(player.id);
      return this.cancel('leader');
    }
    if (msg.action === 'pick') {
      const v = this.vote;
      if (!v || stale || !this.room.isActive(player.id) || typeof msg.game !== 'string') return this.syncPlayer(player.id);
      if (!this.fits(msg.game) || !v.choose(player.id, msg.game)) return this.syncPlayer(player.id);
      this.sound?.tick?.();
      if (v.allIn(this.activeIds())) return this.conclude();
      this.paint();
      return this.syncAll();
    }
  }

  // ---- Ablauf --------------------------------------------------------------------------------------

  /**
   * Zwei oder drei passende Spiele ziehen und die Wahl öffnen – ohne die im Party-Mix abgewählten, solange noch zwei passende bleiben.
   * leaderOptions: am Handy der Leitung selbst gewählte Einstellungen je Spiel; tone: Mix-Schalter am Handy der Leitung.
   */
  begin(leaderOptions, tone) {
    const n = this.room.active().length;
    const ids = pickCandidates(this.games, n, this.state.playedGames, this.rng, undefined, this.mixOff() ?? []);
    if (ids.length < 2) return this.syncAll();
    // Einstellungen, Vorrang von oben: heute am TV gewählte → am Handy der Leitung gemerkte → Mix-Schalter
    // Harmlos/Frech (nur die Schärfe; vom Handy, sonst der zuletzt am TV gestartete Mix) → Standard des Spiels
    const mixTone = tone === 'mild' || tone === 'spicy' ? tone : this.mixTone();
    const options = {};
    for (const id of ids) {
      const def = this.games.find((g) => g.id === id);
      const mine = leaderOptions && typeof leaderOptions === 'object' ? leaderOptions[id] : null;
      const mix = MIX_SPICY.includes(id) && mixTone ? cleanOptions(def, { spice: mixSettings({ tone: mixTone }).tone }) : {};
      options[id] = { ...mix, ...cleanOptions(def, mine), ...(this.state.gameOpts?.[id] ?? {}) };
    }
    this.closeRemote();
    this.state.page = null;
    this.state.fame = false;
    this.vote = new Vote(ids, { now: this.now(), options });
    this.arm(VOTE_MS, () => this.conclude());
    clearInterval(this.ticker);
    this.ticker = setInterval(() => this.tick(), 250);
    this.toLobby(); // rendert die Abstimmung (über der Lobby) und schickt allen die Ansicht
  }

  arm(ms, fn) {
    clearTimeout(this.timer);
    this.timer = setTimeout(fn, ms);
  }

  stopTimers() {
    clearTimeout(this.timer);
    clearInterval(this.ticker);
    clearTimeout(this.soonTimer);
    this.timer = this.ticker = this.soonTimer = null;
  }

  /** Wahl schließen: auszählen, Sieger zeigen, danach starten. */
  conclude({ redraw = false } = {}) {
    const v = this.vote;
    if (!v) return;
    clearInterval(this.ticker);
    this.ticker = null;
    const winner = v.close(this.activeIds(), (id) => this.fits(id), this.rng, { redraw });
    if (!winner) return this.cancel('unfit');
    this.sound?.ding?.();
    this.arm(REVEAL_MS, () => this.launch());
    this.redraw(); // neuer Abschnitt: Sieger-Ansicht aufbauen
    this.syncAll();
  }

  /** Sieger starten – genau wie `startGame` der Spielleitung (gleiche Einstellungen, Regelkarte usw.). */
  launch() {
    const v = this.vote;
    if (!v) return;
    const id = v.result?.winner;
    if (!id || !this.fits(id)) return this.conclude({ redraw: true }); // passt nicht mehr: neues Los
    const options = { ...(v.options[id] ?? {}) };
    this.finish();
    if (!this.start(id, options)) {
      this.toast(`${icon('lock')} Das Spiel passt gerade nicht zur Spielerzahl`);
      this.toLobby();
    }
  }

  /** Abstimmung still beenden (ohne zur Lobby zu wechseln). */
  finish() {
    this.stopTimers();
    this.vote = null;
    this.painted = null;
  }

  /** Abbrechen und zurück zur Lobby. why: 'leader' | 'remote' | 'midnight' | 'nobody' | 'unfit' */
  cancel(why) {
    if (!this.vote) return;
    this.finish();
    const text = {
      leader: `${icon('close')} Abstimmung abgebrochen`,
      remote: `${icon('tv')} Abstimmung per Fernbedienung abgebrochen`,
      nobody: `${icon('pause2')} Gerade spielt niemand mit – Abstimmung abgebrochen`,
      unfit: `${icon('people')} Keins der Spiele zur Wahl passt mehr zur Spielerzahl – sucht euch was Neues aus`,
    }[why];
    if (text && !this.state.midnight) this.toast(text);
    this.toLobby();
  }

  /**
   * Nach jeder Änderung (aus syncAll): Stimmen Inaktiver streichen; sofortiges Ende, Abbruch oder neues Los
   * aufschieben (syncAll läuft gerade – nicht mittendrin neu zeichnen und synchronisieren).
   */
  check() {
    const v = this.vote;
    if (!v) return;
    // Spiel lief inzwischen über einen anderen Weg an (z. B. nachgeschicktes `startGame`): Abstimmung ist erledigt
    if (this.state.mode !== 'lobby') return this.finish();
    v.prune(this.activeIds());
    const ids = this.activeIds();
    let next = null;
    if (this.state.midnight) next = () => this.cancel('midnight');
    else if (!ids.length) next = () => this.cancel('nobody');
    else if (v.phase === 'open') {
      if (!v.candidates.some((id) => this.fits(id))) next = () => this.cancel('unfit');
      else if (v.allIn(ids)) next = () => this.conclude();
    } else if (v.phase === 'reveal' && !this.fits(v.result?.winner)) next = () => this.conclude({ redraw: true });
    if (next) {
      clearTimeout(this.soonTimer);
      this.soonTimer = setTimeout(() => {
        this.soonTimer = null;
        if (this.vote === v) next();
      }, 0);
    }
    this.paint();
  }

  /** Countdown am TV (die Handys zählen selbst aus `left`). */
  tick() {
    const el = this.painted?.el?.querySelector('.vt-left');
    if (!el || !this.vote) return;
    const s = String(Math.ceil(this.vote.left(this.now()) / 1000));
    if (el.textContent !== s) {
      el.textContent = s;
      el.closest('.vt-clock')?.classList.toggle('hot', Number(s) <= 5);
    }
  }

  // ---- Handy-Ansicht -------------------------------------------------------------------------------

  /** Ansicht `vote` für einen Platz (auch nach Neuladen: eigener Stand steckt in `mine`). */
  view(seat) {
    const v = this.vote;
    const n = this.room.active().length;
    const res = v.phase === 'reveal' ? v.result : null;
    return {
      type: 'view',
      view: 'vote',
      id: v.id,
      phase: v.phase,
      left: v.phase === 'open' ? v.left(this.now()) : 0,
      total: VOTE_MS,
      mine: v.votes.get(seat) ?? null,
      choices: v.candidates.map((id) => {
        const def = this.games.find((g) => g.id === id);
        return { id, title: def?.title ?? id, facts: facts(def, v.options[id], n), fits: this.fits(id), count: res ? res.counts[id] ?? 0 : null };
      }),
      voters: this.room.active().map((p) => ({ id: p.id, name: p.name, color: p.color, done: v.votes.has(p.id) })),
      result: res && { winner: res.winner, tie: res.tie, empty: res.empty, redraw: !!res.redraw },
    };
  }

  // ---- Anzeige am TV ---------------------------------------------------------------------------------

  /** Abstimmung in den Bildschirm zeichnen (aus render() der TV-Seite). Baut nur bei neuem Abschnitt neu auf. */
  draw(screen) {
    const v = this.vote;
    if (!v) return;
    const res = v.phase === 'reveal' ? v.result : null;
    const key = `${v.id}|${v.phase}|${res?.winner ?? ''}|${res?.redraw ? 1 : 0}`;
    if (this.painted?.key !== key || !screen.contains(this.painted.el)) {
      screen.innerHTML = this.html();
      this.painted = { key, el: screen.querySelector('.vote-screen') };
    }
    this.paint();
  }

  /** Veränderliches nachziehen: wer schon gewählt hat, was nicht mehr passt, Restzeit. */
  paint() {
    const v = this.vote;
    const el = this.painted?.el;
    if (!v || !el?.isConnected) return;
    const who = el.querySelector('.vt-who');
    const html = this.room.active().map((p) => {
      const done = v.votes.has(p.id);
      return `<span class="vt-voter ${done ? 'done' : ''}" style="--pc:${esc(p.color)}">${avatarHtml(p, 72, { festive: false })}<span class="vt-mark">${icon(done ? 'check' : 'clock')}</span><span class="vt-name">${esc(p.name)}</span></span>`;
    }).join('');
    if (who && who.dataset.v !== html) {
      who.dataset.v = html;
      who.innerHTML = html;
    }
    for (const card of el.querySelectorAll('.vt-card[data-id]')) card.classList.toggle('unfit', !this.fits(card.dataset.id));
    if (v.phase === 'open') this.tick();
  }

  html() {
    const v = this.vote;
    const n = this.room.active().length;
    const res = v.phase === 'reveal' ? v.result : null;
    const two = v.candidates.length === 2;
    const tilts = two ? [-1.5, 1.5] : [-2, 1, -1];
    const top = new Set(res?.tie ? res.top ?? [] : []);
    const cards = v.candidates.map((id, i) => {
      const def = this.games.find((g) => g.id === id);
      const win = res?.winner === id;
      const count = res ? res.counts[id] ?? 0 : 0;
      const act = ACTS[id] ?? '';
      return `<li class="vt-card ${res ? (win ? 'win' : 'lose') : ''} ${!win && top.has(id) ? 'tied' : ''}" data-id="${esc(id)}" style="--g:var(--g-${esc(id)}, var(--accent));--tilt:${tilts[i % tilts.length]}deg;animation-delay:${0.1 + i * 0.14}s">
        <span class="vt-n">${i + 1}</span>
        ${badge(id)}
        <span class="vt-title">${esc(def?.title ?? id)}</span>
        ${act ? `<span class="vt-act">${esc(act)}</span>` : ''}
        <span class="vt-facts">${esc(facts(def, v.options[id], n))}</span>
        <span class="vt-unfit">${icon('lock')} passt gerade nicht</span>
        ${res ? `<span class="vt-count tnum">${count} ${count === 1 ? 'Stimme' : 'Stimmen'}</span>` : ''}
        ${!win && top.has(id) ? '<span class="vt-tied">Gleichauf</span>' : ''}
        ${win ? `<span class="stamp slam vt-stamp">${res.tie || res.empty || res.redraw ? 'Gezogen!' : 'Gewonnen!'}</span>` : ''}
      </li>`;
    }).join('');
    const winner = res && this.games.find((g) => g.id === res.winner);
    let head;
    if (res) {
      const o = outcome(res, (id) => this.games.find((g) => g.id === id)?.title ?? id, n);
      head = `<span class="stamp vt-kicker">Abstimmung</span>
        <h1>${o.lot ? `<span class="vt-lot">${icon('dice')} ${esc(o.title)}</span>` : esc(o.title)}</h1>
        <p class="vt-sub vt-why vt-why-${o.kind}">${esc(o.line)}</p>`;
    } else {
      head = `<span class="stamp vt-kicker">Abstimmung</span><h1>Was spielen wir als Nächstes?</h1>
         <p class="vt-sub">Tippt am Handy auf euer Spiel – die meisten Stimmen gewinnen</p>`;
    }
    const foot = res
      ? `<div class="vt-go">${icon('play')} Gleich geht’s los mit <b>${esc(winner?.title ?? '')}</b></div>`
      : `<div class="vt-who"></div>
         <div class="vt-clock"><b class="vt-left tnum">${Math.ceil(v.left(this.now()) / 1000)}</b><span>Sek.</span></div>`;
    return `<div class="vote-screen ${res ? 'reveal' : 'open'} ${two ? 'two' : ''}">
      <div class="vt-head">${head}</div>
      <ol class="vt-cards">${cards}</ol>
      <div class="vt-foot">${foot}</div>
      <div class="vt-hint">${icon('tv')} Zurück auf der Fernbedienung bricht ab</div>
    </div>`;
  }
}

/**
 * „Quiz · ca. 8 Min“ – Art und Dauer zur Spielerzahl und den Einstellungen (wie die Spielkarte). Spiele mit Schärfe
 * zeigen sie dazu („Harmlos“), damit vor dem Start alle sehen, wie frech es wird.
 */
export function facts(def, options, n) {
  if (!def) return '';
  const min = gameMinutes(def, options ?? {}, n || 3);
  const spiceOpt = (def.options ?? []).find((o) => o.key === 'spice');
  const spice = spiceOpt ? spiceOpt.choices.find((c) => c.value === (options?.spice ?? spiceOpt.default))?.label ?? '' : '';
  return [KINDS[def.kind] ?? '', spice, min ? `ca. ${min} Min` : ''].filter(Boolean).join(' · ');
}

/** Kurze Tätigkeit je Spiel für das Plakat am TV (was man dort tut – Art und Dauer stehen darunter). */
export const ACTS = {
  golf: 'Zielen, ziehen, einlochen',
  tiel: 'Hirse fangen, Böllern ausweichen',
  kork: 'Korken auf Ballons schießen',
  draw: 'Einer malt, alle raten',
  estimate: 'Schätzen, wer am nächsten dran ist',
  emoji: 'Emoji-Rätsel entschlüsseln',
  fib: 'Wahr oder gelogen tippen',
  confess: 'Geheim beichten, Ja-Stimmen schätzen',
  whowould: 'Geheim auf jemanden zeigen',
  timing: 'Blind die Zielzeit stoppen',
  blei: 'Bleifiguren fürs neue Jahr deuten',
  slk: 'Kategorien zum Buchstaben füllen',
};

/**
 * Wie die Wahl ausging – für Überschrift und Erklärzeile am TV. Unterscheidet meiste Stimmen, Gleichstand, keine
 * Stimme (alle enthalten) und ungültig gewordene Auswahl (Sieger bzw. alle Stimmen passen nicht mehr → neues Los).
 * @param {{winner:string, counts:Record<string,number>, tie:boolean, empty:boolean, redraw?:boolean, top?:string[]}} res
 * @param {(id:string)=>string} title Spieltitel zur ID
 * @param {number} voters aktive Plätze
 * @returns {{kind:'most'|'tie'|'empty'|'redraw', lot:boolean, title:string, line:string}}
 */
export function outcome(res, title, voters) {
  const stimmen = (k) => `${k} ${k === 1 ? 'Stimme' : 'Stimmen'}`;
  if (res.redraw) {
    return { kind: 'redraw', lot: true, title: 'Auswahl passt nicht mehr – neu gelost', line: 'Gewählt wurde ein Spiel, das nicht mehr zur Spielerzahl passt' };
  }
  if (res.empty) return { kind: 'empty', lot: true, title: 'Niemand hat gewählt – das Los entscheidet', line: 'Keine Stimme abgegeben – gezogen wird unter den Spielen zur Wahl' };
  const k = res.counts?.[res.winner] ?? 0;
  if (res.tie) {
    const names = (res.top ?? []).map(title);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}` : names.join('');
    return { kind: 'tie', lot: true, title: 'Gleichstand – das Los entscheidet', line: `${list} mit je ${stimmen(k)}` };
  }
  return { kind: 'most', lot: false, title: 'Die meisten Stimmen entscheiden', line: `${title(res.winner)} · ${k} von ${voters} ${voters === 1 ? 'Stimme' : 'Stimmen'}` };
}
