// Stadt, Land, Knall – Stadt-Land-Fluss als Party-Variante (TV-Seite).
//
// Je Runde vier Kit-Schritte: „write“ (Buchstabe würfeln, alle tippen drei Antworten; wer zuerst alles hat,
// zündet den Knall → die anderen haben nur noch 10 s) und dreimal „judge“ (eine Kategorie: alle Antworten
// nebeneinander, die Handys stimmen dafür/dagegen ab und vergeben Lacher, dann knallen die Stempel GILT / GILT NICHT).
// Am TV: eine Schultafel. Die Zündschnur unten ist die einzige Zeitanzeige (die Zeit-Kapsel bleibt aus).
import { RoundGame } from '../kit/rounds.js';
import { resultLines } from '../kit/result-lines.js';
import { CLASSIC, FUNNY, SILVESTER_CATS, XMAS_CATS, autoSilvesterChance } from './categories.js';
import { seasonInfo, seasonPool, silvesterQuota } from '../kit/season.js';
import { buildBallot, choicesFor, cleanTexts, cleanVote, allFilled, judge, upCount, pickLetters, pickCategories, drumStrip, limitDowns, downsOf, POINTS, MAX_LEN, KNALL_MS, SLOTS, DUO_VETOS } from './logic.js';
import { freshPool, markUsed } from '../../core/used-store.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml } from '../../tv/avatar.js';
import { topOf } from '../../core/highlights.js';
import { icon } from '../../shared/icons.js';
import { slkQuotes } from '../../core/keepsakes.js';
import { scrapsHtml, calm } from '../kit/scraps.js';
import { rememberQuotes } from '../../tv/keepsakes.js';

const ROUNDS = [3, 4, 5];
const TIMES = [45, 60];
const DRUM_MS = 2600; // so lange rollt die Trommel
const STAMP_STEP = 0.6; // s zwischen zwei Stempeln
const BOOM_MS = 1900; // so lange läuft der Knall; Kategorien und Buchstabe sind schon nach gut 1,2 s wieder frei
const BOOM_CALM_MS = 1200; // ohne Bewegung: stehendes Schild
const REASON = { empty: 'leer', article: 'nur ein Artikel', letter: 'falscher Buchstabe' };
const KEY = (s) => s;

export default {
  id: 'slk',
  title: 'Stadt, Land, Knall',
  blurb: 'Stadt-Land-Fluss als Partyknaller: Buchstabe, eine klassische und zwei schräge Kategorien – wer zuerst fertig ist, zündet den Knall. Dann wird gnadenlos abgestimmt.',
  howto: (n) => ({
    goal: 'Find zum Buchstaben gültige Antworten, auf die sonst keiner kommt.',
    play: [
      'Der Fernseher würfelt einen Buchstaben und drei Kategorien – tipp am Handy alle drei Antworten.',
      `Wer zuerst alles ausgefüllt hat, drückt KNALL! – dann bleiben den anderen nur noch ${KNALL_MS / 1000} Sekunden.`,
      'Danach stimmt ihr über jede fremde Antwort ab: gilt oder gilt nicht.',
    ],
    points: [
      `Gültig und einzigartig: ${POINTS.unique}, doppelt: ${POINTS.double}. Als Einziger gültig: ${POINTS.solo} – wenn alle anderen leer oder mit falschem Buchstaben abgegeben haben.`,
      `In den zwei Party-Kategorien kannst du der witzigsten fremden Antwort einen Lacher geben: +${POINTS.lol} für sie.`,
    ],
    special: [
      'Leer oder falscher Buchstabe ist sofort ungültig. Mehr „gilt nicht“ als „gilt“ kippt eine Antwort, bei Gleichstand gilt sie.',
      n === 2 && `Zu zweit hat jeder pro Runde nur ${DUO_VETOS === 1 ? 'ein' : DUO_VETOS} „gilt nicht“.`,
    ],
  }),
  minPlayers: 2,
  maxPlayers: 4,
  kind: 'creative', // Spielart auf Karte und Plakat (web/core/game-meta.js)
  duration: { rounds: 'rounds', round: 87, time: 'time', share: 0.7 }, // grobe Dauer: je Buchstabe: Trommel + Auflösung ca. 11 s, drei Abstimmungen à ca. 25 s, Schreibzeit meist zu 70 % (Knall)
  options: [
    { key: 'rounds', label: 'Runden', choices: ROUNDS.map((n) => ({ value: n, label: String(n) })), default: 3 },
    { key: 'time', label: 'Zeit je Runde', choices: TIMES.map((n) => ({ value: n, label: `${n} s` })), default: 60 },
  ],
  create: (ctx) => new SlkTv(ctx),
};

class SlkTv extends RoundGame {
  constructor(ctx) {
    const seconds = TIMES.includes(ctx.options.time) ? ctx.options.time : 60;
    super(ctx, { title: 'Stadt, Land, Knall', answerMs: seconds * 1000, revealMs: 6000, introMs: DRUM_MS + 1900, className: 'slk' });
    const n = Number(ctx.options.rounds);
    this.count = Number.isInteger(n) && n >= 1 && n <= 8 ? n : 3; // Party-Mix spielt kürzer
    this.stats = { knall: {}, lol: {}, unique: {} };
    this.drafts = {}; // id → [drei Texte] (laufender Zwischenstand vom Handy)
    this.voteDrafts = {}; // id → {votes, lol}
    this.downOrder = {}; // id → Schlüssel mit „gilt nicht“ in der Reihenfolge, in der sie gesetzt wurden (Zurücknehmen)
    this.withdrawn = {}; // id → so viele „gilt nicht“ hat der TV in dieser Kategorie zurückgenommen (Grenze gesunken)
    this.seed = Math.floor(Math.random() * 2 ** 31); // trennt Handy-Entwürfe verschiedener Partien
  }

  // ---- Aufbau ----
  /** Schultafel mit Holzrahmen und Kreideablage: einmal gebaut, bleibt über alle Phasen. */
  buildDom() {
    super.buildDom();
    this.refs.root.insertAdjacentHTML('afterbegin', boardHtml(seasonInfo(this.ctx).season));
  }

  buildRounds() {
    const classic = freshPool('slk', CLASSIC, KEY, this.count);
    const info = seasonInfo(this.ctx);
    const funnyAll = seasonPool(FUNNY, info, (c) => SILVESTER_CATS.has(c), (c) => XMAS_CATS.has(c));
    // Silvester-Kategorien kommen nie zufällig aus dem Party-Topf, sondern höchstens eine fest eingeplant:
    // in der Saison genau eine je Partie, außerhalb („Auto“) nur mit autoSilvesterChance(), bei „Aus“ keine
    const isSil = (c) => SILVESTER_CATS.has(c);
    const want = silvesterQuota(info.level, 1, autoSilvesterChance(this.count));
    const funny = freshPool('slk', funnyAll.filter((c) => !isSil(c)), KEY, this.count * 2 - want);
    const sil = want ? freshPool('slk', funnyAll.filter(isSil), KEY, 1) : [];
    const fixed = sil.length ? sil[Math.floor(Math.random() * sil.length)] : null;
    const letters = pickLetters(this.count);
    const cats = pickCategories(this.count, classic, funny, Math.random, fixed);
    this.games = letters.map((letter, n) => ({ n, letter, cats: cats[n], strip: drumStrip(letter), texts: {}, knaller: null, vetoes: {} }));
    return this.games.flatMap((g) => [{ kind: 'write', g }, ...g.cats.map((cat, k) => ({ kind: 'judge', g, k, cat, ballot: null }))]);
  }

  get step() {
    return this.rounds[Math.max(0, Math.min(this.index, this.rounds.length - 1))];
  }

  roundLabel() {
    return `Runde ${this.step.g.n + 1} / ${this.games.length}`;
  }

  introTitle() {
    const r = this.round;
    return r.kind === 'write' ? `Runde ${r.g.n + 1}` : `Kategorie ${r.k + 1} / ${SLOTS}`;
  }

  introIcon() {
    return '';
  }

  introPips() {
    if (this.round.kind !== 'write' || this.games.length < 2) return '';
    const n = this.round.g.n;
    return `<div class="ri-pips">${this.games.map((_, i) => `<i class="${i < n ? 'past' : i === n ? 'now' : ''}"></i>`).join('')}</div>`;
  }

  introHtml(r) {
    if (r.kind === 'write') {
      const cells = r.g.strip.map((l) => `<b>${l}</b>`).join('');
      return `<div class="slk-drum" style="--n:${r.g.strip.length};--drum:${DRUM_MS}ms">
          <div class="slk-barrel l"></div>
          <div class="slk-window"><div class="slk-strip">${cells}</div></div>
          <div class="slk-barrel r"></div>
        </div>
        <div class="sub slk-drum-sub">Der Buchstabe ist …</div>`;
    }
    const first = r.k === 0 ? `<div class="slk-pens">${r.g.knaller ? `${icon('bolt')}Knall von ${this.name(r.g.knaller)}!` : 'Stifte weg!'}</div>` : '';
    return `${first}<div class="slk-icat ${r.cat.funny ? 'funny' : ''}"><span class="slk-l">${r.g.letter}</span><span>${esc(r.cat.label)}</span></div>
      <div class="sub slk-isub">Gilt das? Am Handy abstimmen${r.cat.funny ? ' – und Lacher verteilen' : ''}</div>
      ${r.k === 0 && this.duo() ? `<div class="sub slk-isub slk-veto">Zu zweit: pro Runde nur ein „gilt nicht“</div>` : ''}`;
  }

  next() {
    super.next();
    if (this.phase !== 'intro') return;
    const r = this.round;
    if (r.kind === 'judge') {
      // Kategorie-Wechsel: kurze Einblendung statt der langen Trommel
      this.clearTimers();
      this.later(2000, () => this.openAnswers());
      return;
    }
    markUsed('slk', r.g.cats.map((c) => c.label));
    // Trommelwirbel: erst schnell, dann immer langsamer, zum Schluss der Schlag
    const ticks = [0, 120, 240, 360, 480, 620, 780, 960, 1180, 1440, 1740, 2080];
    for (const t of ticks) this.later(t, () => this.ctx.sound.tick());
    this.later(DRUM_MS, () => this.ctx.sound.hit?.());
  }

  openAnswers() {
    const r = this.round;
    this.drafts = {};
    this.voteDrafts = {};
    this.downOrder = {};
    this.withdrawn = {};
    if (r.kind === 'write') {
      r.g.knaller = null;
      this.refs.root.classList.remove('knalled');
      return super.openAnswers();
    }
    const texts = Object.fromEntries(this.players.map((p) => [p.id, r.g.texts[p.id]?.[r.k] ?? '']));
    r.ballot = buildBallot(texts, r.g.letter);
    // Wer über nichts abstimmen kann (nur die eigene oder gar keine gültige Antwort), ist sofort fertig
    for (const p of this.players) {
      if (!choicesFor(r.ballot.items, p.id).length) this.answers[p.id] = { value: null, at: 0, ok: true, final: true, tries: 0, auto: true };
    }
    super.openAnswers();
    if (Object.keys(this.answers).length) this.checkAllIn();
  }

  /** Schreiben: der Knall kürzt schon (10 s). Abstimmen: Nachzügler-Bremse des Gerüsts (20 s). */
  finishMs(r) {
    return r.kind === 'write' ? 0 : super.finishMs(r);
  }

  answerMs(r) {
    if (r.kind === 'write') return this.cfg.answerMs;
    const n = r.ballot?.items.length ?? 3;
    return Math.min(40000, Math.max(20000, 14000 + n * 6000));
  }

  /**
   * Stimmen gerade genau zwei ab? Zählt die Aktiven, nicht die Startaufstellung: setzt in einer 3er-Partie
   * jemand aus, könnten sich die beiden anderen sonst gegenseitig jede Antwort wegstimmen.
   */
  duo() {
    return this.players.filter((p) => this.ctx.isConnected(p.id)).length === 2;
  }

  /** Zu zweit: wie viele „gilt nicht“ hat jemand in dieser Runde noch? (null = keine Grenze, ab drei Aktiven) */
  vetoLeft(r, id) {
    if (!this.duo()) return null;
    return Math.max(0, DUO_VETOS - (r.g.vetoes[id] ?? 0));
  }

  // ---- Eingaben ----
  onMessage(id, msg) {
    const r = this.round;
    if (!r || !this.hasPlayer(id)) return;
    if (msg.action === 'draft') {
      if (this.phase !== 'answer' || msg.round !== this.index || this.answers[id]?.final) return;
      if (r.kind === 'write') {
        const texts = cleanTexts(msg.value);
        if (texts) {
          this.drafts[id] = texts;
          this.renderStatus();
        }
      } else {
        const v = cleanVote(msg.value, r.ballot.items, id, r.cat.funny);
        if (v) {
          this.voteDrafts[id] = v;
          this.noteDowns(id, v);
        }
      }
      return;
    }
    const before = this.answers[id];
    const phase = this.phase;
    super.onMessage(id, msg);
    const a = this.answers[id];
    if (r.kind === 'judge' && a !== before && a?.final) this.noteDowns(id, cleanVote(a.value, r.ballot.items, id, r.cat.funny));
    if (r.kind !== 'write' || a === before || !a?.final) return;
    this.drafts[id] = cleanTexts(a.value?.texts) ?? this.drafts[id];
    this.renderStatus(); // Haken an der Tafel erst mit dem abgegebenen Stand (Entwürfe kommen gedrosselt)
    if (a.value?.knall && !r.g.knaller && allFilled(this.drafts[id])) this.knall(id, phase);
  }

  checkAnswer(r, id, value) {
    if (r.kind === 'write') return value && typeof value === 'object' && cleanTexts(value.texts) ? { ok: true, final: true } : null;
    return cleanVote(value, r.ballot.items, id, r.cat.funny) ? { ok: true, final: true } : null;
  }

  /** Jemand zündet: die anderen haben nur noch 10 Sekunden. */
  knall(id, phase) {
    const g = this.round.g;
    g.knaller = id;
    this.stats.knall[id] = (this.stats.knall[id] ?? 0) + 1;
    this.ctx.sound.pop?.();
    this.ctx.sound.boom?.();
    if (phase !== 'answer' || this.phase !== 'answer') return; // war ohnehin der Letzte
    this.deadline = Math.min(this.deadline, this.ctx.now() + KNALL_MS);
    if (!this.tense) {
      this.tense = true;
      this.ctx.sound.tension?.(true);
    }
    const root = this.refs.root;
    root.classList.add('knalled');
    const fuse = this.refs.main.querySelector('.slk-fuse');
    if (fuse) fuse.querySelector('.slk-fuse-who').innerHTML = this.fuseWho(this.round);
    const boom = document.createElement('div');
    boom.className = 'slk-boom';
    boom.innerHTML = `<span class="slk-boom-flash"></span>${scrapsHtml({ bits: 16, dust: 5, rx: 820, ry: 330, fall: 330, size: 46, puff: 460, at: 0.06, dur: 1.75, colors: ['#E8473F', '#FFF4DC', '#FFD34D', '#E8473F', '#FF9EC4'] })}<span class="slk-boom-burst">${BURST}</span><span class="slk-boom-word">KNALL!</span><span class="slk-boom-who">${avatarHtml(this.byId[id], 96, { mood: 'jubel' })}<span>${this.name(id)}</span></span>`;
    this.refs.main.append(boom);
    this.refs.main.querySelector('.slk-board')?.classList.add('jolt');
    this.ctx.after(calm() ? BOOM_CALM_MS : BOOM_MS, () => boom.remove());
    this.renderTimer(this.deadline - this.ctx.now());
    this.syncEveryone();
  }

  /** Keine Zeit-Kapsel: die Zündschnur brennt ab, die Sekunden stehen erst ab 10 s am Funken. */
  renderTimer(left) {
    this.head.setTime(null);
    const fuse = this.refs?.main.querySelector('.slk-fuse');
    if (!fuse || this.phase !== 'answer') return;
    const frac = Math.max(0, Math.min(1, left / this.answerMs(this.round)));
    fuse.style.setProperty('--burn', frac.toFixed(3));
    const secs = Math.max(0, Math.ceil(left / 1000));
    const box = fuse.querySelector('.slk-fuse-secs');
    box.textContent = String(secs);
    box.hidden = secs > 10;
    fuse.classList.toggle('hot', secs <= 10);
  }

  /** Rampe wie im Kit – dazu an der Tafel je Kategorie ein Kreidekringel pro Spieler, sobald etwas drinsteht. */
  renderStatus() {
    super.renderStatus();
    if (this.round?.kind !== 'write' || !this.refs) return;
    for (const el of this.refs.main.querySelectorAll('.slk-dots')) {
      const k = Number(el.dataset.k);
      if (!el.childElementCount) el.innerHTML = this.players.map((p) => `<i style="--pc:${p.color}"></i>`).join('');
      this.players.forEach((p, i) => {
        const dot = el.children[i];
        const filled = !!this.drafts[p.id]?.[k];
        dot.classList.toggle('on', filled);
        dot.textContent = filled && this.answers[p.id]?.final ? '✓' : '';
      });
    }
  }

  /** Schreibrunde: keine Auflösung – Antworten (auch nicht abgeschickte Entwürfe) einsammeln und abstimmen. */
  reveal() {
    const r = this.round;
    if (r?.kind !== 'write' || this.phase === 'reveal' || this.phase === 'done') return super.reveal();
    this.clearTimers();
    if (this.tense) this.ctx.sound.tension?.(false);
    this.tense = false;
    for (const p of this.players) {
      const a = this.answers[p.id];
      r.g.texts[p.id] = (a?.final ? cleanTexts(a.value?.texts) : null) ?? this.drafts[p.id] ?? Array(SLOTS).fill('');
    }
    this.next();
  }

  statusMark(id) {
    if (this.round?.kind !== 'write') return null;
    const n = (this.drafts[id] ?? []).filter(Boolean).length;
    return n ? `<span class="tries">${n}/${SLOTS}</span>` : null;
  }

  // ---- Handys ----
  inputView(r, id) {
    const g = r.g;
    if (r.kind === 'write') {
      return {
        view: 'slk.write',
        seed: this.seed,
        letter: g.letter,
        cats: g.cats.map((c) => ({ label: c.label, funny: c.funny })),
        values: this.drafts[id] ?? null,
        knaller: g.knaller ? this.byId[g.knaller].name : null,
        maxLength: MAX_LEN,
      };
    }
    const b = r.ballot;
    const own = b.itemOf[id];
    return {
      view: 'slk.judge',
      letter: g.letter,
      cat: r.cat.label,
      funny: r.cat.funny,
      items: choicesFor(b.items, id).map((it) => ({ key: it.key, text: it.text, n: it.authors.length })),
      mine: own != null ? b.items[own].text : g.texts[id]?.[r.k] || '',
      mineBad: b.invalid[id] ? REASON[b.invalid[id]] : null,
      draft: this.voteDrafts[id] ?? null,
      vetoLeft: this.vetoLeft(r, id),
      withdrawn: this.withdrawn[id] ?? 0, // vom TV zurückgenommene „gilt nicht“ (Grenze gesunken)
    };
  }

  /** Reihenfolge der „gilt nicht“ mitschreiben (jeder Tipp kommt als Entwurf an) – fürs Zurücknehmen der zuletzt gesetzten. */
  noteDowns(id, vote) {
    const now = Object.keys(vote?.votes ?? {}).filter((k) => vote.votes[k] === false);
    const order = (this.downOrder[id] ?? []).filter((k) => now.includes(k));
    for (const k of now) if (!order.includes(k)) order.push(k);
    this.downOrder[id] = order;
  }

  /** Stimmzettel, der gerade gilt: abgegeben oder Entwurf. */
  currentVote(r, id) {
    const a = this.answers[id];
    if (a?.auto) return null;
    return a?.final ? cleanVote(a.value, r.ballot.items, id, r.cat.funny) : this.voteDrafts[id] ?? null;
  }

  /**
   * Veto-Grenze ist mitten in der Abstimmung gesunken (jemand setzt aus): überzählige „gilt nicht“ sichtbar zurücknehmen –
   * die zuletzt gesetzten. Ein schon abgegebener Stimmzettel geht dafür wieder auf. @returns {string[]} betroffene Plätze
   */
  trimVetoes() {
    const r = this.round;
    if (r?.kind !== 'judge' || this.phase !== 'answer') return [];
    const changed = [];
    for (const p of this.players) {
      const vote = this.currentVote(r, p.id);
      const left = this.vetoLeft(r, p.id);
      if (!vote || left == null || downsOf(vote) <= left) continue;
      const next = limitDowns(vote, left, this.downOrder[p.id]);
      this.withdrawn[p.id] = (this.withdrawn[p.id] ?? 0) + downsOf(vote) - downsOf(next);
      this.voteDrafts[p.id] = next;
      this.noteDowns(p.id, next);
      if (this.answers[p.id]?.final) delete this.answers[p.id]; // abgegeben → wieder offen, das Handy zeigt den neuen Stand
      changed.push(p.id);
    }
    if (changed.length) this.renderStatus();
    return changed;
  }

  /** Aktive ändern sich beim Abstimmen → die Veto-Grenze am Handy nachziehen. */
  onPlayerLeft(id) {
    super.onPlayerLeft(id);
    this.trimVetoes();
    this.syncVoters();
  }

  onPlayerReturned(id) {
    super.onPlayerReturned(id);
    this.syncVoters(id);
  }

  syncVoters(except) {
    if (this.round?.kind !== 'judge' || this.phase !== 'answer') return;
    for (const p of this.players) if (p.id !== except && this.ctx.isConnected(p.id) && !this.answers[p.id]?.final) this.syncPlayer(p.id);
  }

  syncPlayer(id) {
    const r = this.round;
    if (r?.kind === 'judge' && (this.phase === 'answer' || this.phase === 'closing') && this.answers[id]?.auto) {
      return this.ctx.send(id, {
        type: 'view', view: 'kit.wait', kind: 'idle', round: this.index, rounds: this.rounds.length, label: this.roundLabel(), score: this.scores[id], theme: 'slk', game: this.cfg.title ?? null,
        title: 'Nichts abzustimmen', text: 'Die anderen entscheiden über deine Antwort.',
      });
    }
    return super.syncPlayer(id);
  }

  // ---- TV ----
  fuseWho(r) {
    if (r.kind === 'judge') return `<span>Am Handy: ${icon('handYes')} gilt · ${icon('handNo')} gilt nicht${r.cat.funny ? ` · ${icon('party')} Lacher` : ''}</span>`;
    const g = r.g;
    return g.knaller ? `${avatarHtml(this.byId[g.knaller], 52)}<span><b>${this.name(g.knaller)}</b> hat gezündet!</span>` : '<span>Wer zuerst alle drei hat, zündet den Knall!</span>';
  }

  fuseHtml(r) {
    return `<div class="slk-fuse" style="--burn:1"><span class="slk-fuse-who">${this.fuseWho(r)}</span>
      <span class="slk-rope"><i></i><span class="slk-spark">${SPARKS}<b class="slk-fuse-secs" hidden></b></span></span>
      <span class="slk-cracker" aria-hidden="true">${CRACKER}</span></div>`;
  }

  promptHtml(r) {
    const g = r.g;
    if (r.kind === 'write') {
      const cards = g.cats.map((c, i) => `<div class="slk-cat ${c.funny ? 'funny' : ''}" style="--k:${i}"><span class="slk-tag">${tagText(c.funny)}</span><span class="slk-ct">${esc(c.label)}</span><span class="slk-dots" data-k="${i}"></span></div>`).join('');
      return `<div class="slk-board">
          <div class="slk-letter"><small>Buchstabe</small><b>${g.letter}</b></div>
          <div class="slk-cats">${cards}</div>
        </div>${this.fuseHtml(r)}`;
    }
    return `${this.table(r, this.players.map((p, i) => this.card(r, p.id, i)).join(''))}${this.fuseHtml(r)}`;
  }

  judgeHead(r) {
    return `<div class="slk-jhead"><span class="slk-jcat">${esc(r.cat.label)}</span><span class="slk-tag">${tagText(r.cat.funny)}</span></div>`;
  }

  /** Tafel-Tabelle: Kategorien × Spieler. Erledigte Kategorien zeigen ihr Ergebnis, die aktuelle die Karten. */
  table(r, cards) {
    const g = r.g;
    const n = this.players.length;
    const head = `<div class="slk-th"><span class="slk-l">${g.letter}</span>${this.players.map((p) => `<span class="slk-pl" data-mood-for="${esc(p.id)}" style="--pc:${p.color}">${avatarHtml(p, 56)}<span class="nm">${esc(p.name)}</span></span>`).join('')}</div>`;
    const rows = g.cats.map((c, k) => {
      if (k === r.k) return `<div class="slk-row now">${this.judgeHead(r)}<div class="slk-cards n${n}">${cards}</div></div>`;
      const step = this.rounds.find((x) => x.kind === 'judge' && x.g === g && x.k === k);
      const cells = this.players.map((p) => {
        const res = k < r.k ? step?.res?.[p.id] : null;
        if (!res) return `<span class="slk-cell ${k < r.k ? 'past' : 'later'}">${k < r.k ? '–' : '?'}</span>`;
        return `<span class="slk-cell past ${res.ok ? 'ok' : 'no'}"><span class="t">${res.text ? esc(res.text) : '–'}</span><b>${res.ok ? `+${res.pts}` : icon('cross')}</b></span>`;
      }).join('');
      return `<div class="slk-row ${k < r.k ? 'past' : 'later'}"><span class="slk-rcat">${esc(c.label)}</span>${cells}</div>`;
    }).join('');
    return `<div class="slk-table n${n}">${head}${rows}</div>`;
  }

  /** Antwort-Zelle; res = ausgewertetes Item, reveal = Auflösung (Stempel knallen ab `at` s). */
  card(r, id, i, { reveal = false, res = null, at = 0 } = {}) {
    const p = this.byId[id];
    const b = r.ballot;
    const text = r.g.texts[id]?.[r.k] ?? '';
    const bad = b.invalid[id];
    const item = b.items[b.itemOf[id]];
    const group = item?.authors.length > 1 ? `<b class="slk-group">=${Number(item.key) + 1}</b>` : '';
    const shown = text ? `<span class="slk-ans${text.length > 18 ? ' long' : ''}">${group}${esc(text)}</span>` : '<span class="slk-ans none">– nichts –</span>';
    let stamp = '';
    let foot = '';
    let gain = '';
    if (bad) {
      stamp = `<span class="slk-stamp no ${reveal ? 'hit' : 'pre'}" style="--at:${at}s"><b>GILT NICHT</b><small>${REASON[bad]}</small></span>`;
    } else if (res) {
      const kind = !res.valid ? 'abgelehnt' : res.kind === 'solo' ? 'als Einziger!' : res.kind === 'unique' ? 'einzigartig' : res.kind === 'double' ? 'doppelt' : '';
      stamp = `<span class="slk-stamp ${res.valid ? 'ok' : 'no'} hit" style="--at:${at}s"><b>${res.valid ? 'GILT' : 'GILT NICHT'}</b>${kind ? `<small>${kind}</small>` : ''}</span>`;
      const ups = upCount(res); // Mitautoren zählen als Ja-Stimme (sonst stünde unter GILT nur eine Gegenstimme)
      const tally = [ups ? `<span class="up">${icon('handYes')}<b>${ups}</b></span>` : '', res.downs.length ? `<span class="down">${icon('handNo')}<b>${res.downs.length}</b></span>` : ''].join('');
      const lols = res.lols.length ? `<span class="slk-lol">${icon('party')}<b>+${res.lolPts}</b></span>` : '';
      foot = `<span class="slk-tally" style="--at:${(at + 0.3).toFixed(2)}s">${tally}${lols}</span>`;
      const pts = res.pts + res.lolPts;
      if (pts) gain = `<span class="slk-gain" style="--at:${(at + 0.35).toFixed(2)}s" data-gain-for="${esc(id)}" data-gain-pts="${pts}">+${pts}</span>`;
    }
    return `<div class="slk-card ${reveal ? 'res' : ''} ${bad ? 'bad' : ''}" style="--pc:${p.color};--i:${i}">
        ${shown}<span class="slk-mid">${stamp}</span><span class="slk-foot">${foot}${gain}</span>
      </div>`;
  }

  score(r, answers) {
    const b = r.ballot;
    const votes = {};
    for (const p of this.players) {
      const a = answers[p.id];
      if (a?.auto) continue;
      const v = limitDowns(a?.final ? cleanVote(a.value, b.items, p.id, r.cat.funny) : this.voteDrafts[p.id], this.vetoLeft(r, p.id), this.downOrder[p.id]);
      if (v) votes[p.id] = v;
    }
    // Veto verbraucht (zu zweit): zählt für die restlichen Kategorien dieser Runde
    const duo = this.duo();
    if (duo) for (const [id, v] of Object.entries(votes)) r.g.vetoes[id] = (r.g.vetoes[id] ?? 0) + downsOf(v);
    const res = judge(b, votes, r.cat.funny);
    // Andenken: Antworten mit Lacher kommen zu den „Sprüchen des Abends“
    rememberQuotes(slkQuotes(res.items, { label: r.cat.label, letter: r.g.letter }, (id) => this.byId[id]?.name ?? ''));
    const byItem = Object.fromEntries(res.items.map((it) => [it.key, it]));
    for (const it of res.items) {
      for (const a of it.authors) {
        if (it.kind === 'unique' || it.kind === 'solo') this.stats.unique[a] = (this.stats.unique[a] ?? 0) + 1;
        if (it.lols.length) this.stats.lol[a] = (this.stats.lol[a] ?? 0) + it.lols.length;
      }
    }
    const order = this.players.map((p) => p.id);
    const stampAt = (i) => 0.5 + i * STAMP_STEP;
    const cards = order.map((id, i) => this.card(r, id, i, { reveal: true, res: byItem[b.itemOf[id]] ?? null, at: stampAt(i) })).join('');
    // Stempel-Knall genau beim Aufschlag
    order.forEach((_, i) => this.later(stampAt(i) * 1000 + 180, () => this.ctx.sound.hit?.()));
    const lines = {};
    for (const id of order) {
      const text = r.g.texts[id]?.[r.k] ?? '';
      if (b.invalid[id]) {
        lines[id] = resultLines(text ? [['Deine Antwort', text]] : [], text ? `Gilt nicht – ${REASON[b.invalid[id]]}.` : 'Keine Antwort – keine Punkte.');
        continue;
      }
      const it = byItem[b.itemOf[id]];
      const veto = duo && it.downs.length ? ` – Veto von ${this.byId[it.downs[0]].name}` : '';
      lines[id] = resultLines([['Deine Antwort', text], it.lols.length && ['Lacher', `×${it.lols.length}`]],
        it.valid ? `Gilt${it.kind === 'solo' ? ' – als Einziger!' : it.kind === 'double' ? ' – aber doppelt.' : ' – einzigartig!'}` : `Abgelehnt (${it.downs.length} dagegen, ${upCount(it)} dafür)${veto}.`);
    }
    const revealDelayMs = Math.round((stampAt(order.length) + 0.4) * 1000);
    const nobody = !res.items.some((it) => it.valid);
    r.res = Object.fromEntries(order.map((id) => {
      const it = byItem[b.itemOf[id]];
      const ok = !b.invalid[id] && !!it?.valid;
      return [id, { text: r.g.texts[id]?.[r.k] ?? '', ok, pts: ok ? (res.gains[id] ?? 0) : 0 }];
    }));
    const html = `${this.table(r, cards)}
      ${nobody ? `<div class="note slk-late" style="--at:${(revealDelayMs / 1000).toFixed(2)}s">Niemand punktet hier</div>` : ''}`;
    this.cfg.revealMs = r.k === SLOTS - 1 ? 7000 : 5500;
    return { gains: res.gains, html, lines, revealDelayMs };
  }

  /** Hier zählt die eigene Antwort, nicht die Stimme: abgelehnt → autsch, nichts geschrieben → normal. */
  revealMood(id) {
    if ((Number(this.result?.gains?.[id]) || 0) > 0) return 'jubel';
    return this.round.res?.[id]?.text ? 'autsch' : 'normal';
  }

  highlights() {
    const { knall, lol, unique } = this.stats;
    const n = (id) => this.byId[id].name;
    return [
      ...topOf(knall, { min: 2 }).map((id) => ({ id, icon: 'flame', title: 'Schnellzünder', text: `${n(id)} hat ${knall[id]}× den Knall gezündet` })),
      ...topOf(lol, { min: 2 }).map((id) => ({ id, icon: 'party', title: 'Spaßvogel', text: `${n(id)} bekam ${lol[id]} Lacher für die witzigste Antwort` })),
      ...topOf(unique, { min: 3 }).map((id) => ({ id, icon: 'star', title: 'Einzelgänger', text: `${n(id)} hatte ${unique[id]} Antworten, auf die sonst niemand kam` })),
    ];
  }
}

function tagText(funny) {
  return funny ? `${icon('party')}Party` : 'Klassiker';
}

/** Funken, die von der brennenden Lunte wegspringen (Richtung je Funke, der Rest ist CSS). */
const SPARKS = [[-46, -30], [-20, -50], [16, -44], [-54, 6], [-30, 38], [12, 34]].map(([x, y], i) => `<i style="--x:${x}px;--y:${y}px;--d:${(-0.17 * i).toFixed(2)}s"></i>`).join('');

/** Papierböller: rote Rolle mit Banderole, gefaltete Enden, links die Lunte. */
const CRACKER = `<svg viewBox="0 0 270 130" focusable="false">
    <path d="M58 12H240a16 53 0 0 1 0 106H58z" transform="translate(6 8)" fill="#0E0C22"/>
    <path d="M58 12H240a16 53 0 0 1 0 106H58z" fill="#E8473F" stroke="#1B1630" stroke-width="5" stroke-linejoin="round"/>
    <path d="M60 94H250a16 53 0 0 1-10 22H60z" fill="#B8322B"/>
    <path d="M78 26H226" stroke="#FFF4DC" stroke-width="7" stroke-linecap="round" opacity=".55"/>
    <path d="M88 12h122a16 53 0 0 1 0 106H88a16 53 0 0 0 0-106z" fill="#FFF4DC" stroke="#1B1630" stroke-width="4"/>
    <path d="M100 26h118M100 104h118" stroke="#FFD34D" stroke-width="7"/>
    <text x="162" y="77" text-anchor="middle" font-family="'Bricolage Grotesque',sans-serif" font-size="32" font-weight="800" fill="#B8322B">KNALL</text>
    <ellipse cx="58" cy="65" rx="16" ry="53" fill="#B8322B" stroke="#1B1630" stroke-width="5"/>
    <ellipse cx="58" cy="65" rx="7" ry="26" fill="#1B1630"/>
    <path d="M0 45C24 44 36 52 56 65" stroke="#1B1630" stroke-width="16" stroke-linecap="round" fill="none"/>
    <path d="M0 45C24 44 36 52 56 65" stroke="#D9B27A" stroke-width="9" stroke-linecap="round" fill="none"/>
  </svg>`;

/** Papier-Stern für den Knall (flach, harte Tinte). */
const BURST = (() => {
  const pts = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 ? 128 : 250;
    pts.push(`${(260 + Math.cos(a) * r).toFixed(1)},${(260 + Math.sin(a) * r).toFixed(1)}`);
  }
  return `<svg viewBox="0 0 520 520" focusable="false"><polygon points="${pts.join(' ')}" fill="#FFD34D" stroke="#1B1630" stroke-width="10" stroke-linejoin="round"/><polygon points="${pts.join(' ')}" fill="#FF6A3D" stroke="#1B1630" stroke-width="8" stroke-linejoin="round" transform="translate(260 260) scale(.62) rotate(7.5) translate(-260 -260)"/></svg>`;
})();

/** Kulisse: Klassenzimmer-Wand, Tafel mit Holzrahmen, Kreideablage mit Kreide und Schwamm. */
function boardHtml(season) {
  return `<div class="slk-scene" aria-hidden="true">
    <div class="slk-slate"><i class="smudge a"></i><i class="smudge b"></i><i class="smudge c"></i></div>
    <div class="slk-tray"><i class="chalk w"></i><i class="chalk y"></i><i class="chalk p"></i><i class="sponge"></i></div>
    ${season ? '<div class="confetti-bits"></div>' : ''}
  </div>`;
}
