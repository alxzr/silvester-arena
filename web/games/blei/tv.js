// Bleigießen – jede Person bekommt eine gegossene Figur, alle deuten sie, dann wird abgestimmt (TV-Seite).
//
// Je Figur zwei Kit-Runden: „write“ (Deutung schreiben) und „vote“ (anonym abstimmen).
import { seasonInfo } from '../kit/season.js';
import { RoundGame } from '../kit/rounds.js';
import { resultLines, namesOf, nameOf } from '../kit/result-lines.js';
import { shapeSvg } from './shape.js';
import { ORACLE_TEXTS } from './oracle.js';
import { genitive, buildBallot, choicesFor, scoreBallot, cleanText, planFigures, duoHasTarget, quoteKeys, VOTE_POINTS, OWNER_POINTS, MATCH_POINTS, DUO_ORACLES, MAX_LEN } from './logic.js';
import { freshPool, markUsed } from '../../core/used-store.js';
import { shuffle } from '../../shared/util.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml } from '../../tv/avatar.js';
import { topOf } from '../../core/highlights.js';
import { icon } from '../../shared/icons.js';
import { bleiQuotes } from '../../core/keepsakes.js';
import { rememberQuotes } from '../../tv/keepsakes.js';
import { hurryLine } from '../kit/howto.js';
import { perf } from '../../tv/perf.js';
import { allowed as allowed3d, noteLoss, openSurface } from './3d/support.js';

const PER = [1, 2];

/** Regeln zu zweit („Welche ist echt?“, logic.js: scoreBallot mit duo). */
const DUO_HOWTO = {
  goal: 'Find die echte Deutung deines Gegenübers – und tarn deine eigene als Orakel.',
  play: [
    'Jede Figur gehört einem von euch – ihr deutet beide am Handy, was sie für ihren Besitzer bedeutet.',
    `Schreib so, dass man dich fürs Orakel hält: Es mischt ${DUO_ORACLES} eigene Deutungen darunter. Dann tippst du: Welche ist echt?`,
  ],
  points: [
    `Findest du die Deutung deines Gegenübers, kriegst du die Punkte: ${VOTE_POINTS}, als Besitzer der Figur ${OWNER_POINTS}.`,
    'Fällst du aufs Orakel rein, kriegt die Punkte dein Gegenüber.',
  ],
  special: [
    'Nicht abgestimmt zählt wie reingefallen. Hat dein Gegenüber nichts gedeutet, kriegst du die Punkte geschenkt.',
    'Habt ihr beide dasselbe geschrieben, gibt’s nichts zu finden – und keine Punkte.',
  ],
};
/** Schreibrunde: so viel Restzeit bleibt dem Letzten (ab drei Aktiven). */
const WRITE_FINISH_MS = 30_000;
/** So lange wartet die Rundenansage auf eine noch ladende 3D-Bühne; danach läuft der Guss in 2D. */
const WAIT_3D_MS = 900;
/** Teller neben der Ansage „Abstimmung“ (Bühnen-px, Größe wie bei placeOf). */
const BESIDE = { x: 184, y: 400, size: 0.54 };
const load3d = () => import('./3d/view.js');

export default {
  id: 'blei',
  title: 'Bleigießen',
  blurb: 'Jeder bekommt eine gegossene Figur – alle deuten sie fürs neue Jahr, das Orakel schummelt mit. Welche Deutung gewinnt?',
  // Regeln ab drei; zu zweit gilt eine eigene Wertung (DUO_HOWTO)
  howto: (n) => (n === 2 ? DUO_HOWTO : {
    goal: 'Schreib die Deutung, die die meisten Stimmen holt.',
    play: [
      'Jede Figur gehört einem von euch – alle deuten am Handy, was sie für ihren Besitzer im neuen Jahr bedeutet.',
      'Das Orakel mischt eine eigene Deutung darunter. Dann stimmt ihr anonym ab – die eigene Deutung ist tabu.',
    ],
    points: [
      `Jede Stimme für deine Deutung: ${VOTE_POINTS} Punkte, die vom Besitzer der Figur ${OWNER_POINTS}.`,
      `Wählst du dieselbe Deutung wie der Besitzer: +${MATCH_POINTS}.`,
    ],
    special: [
      'Sind bei einer Figur nur noch zwei dabei, wird sie gewertet wie zu zweit: Welche Deutung ist echt?',
      `Beim Deuten: ${hurryLine(WRITE_FINISH_MS / 1000, 'Deutung')}`,
    ],
  }),
  minPlayers: 2,
  maxPlayers: 4,
  kind: 'creative', // Spielart auf Karte und Plakat (web/core/game-meta.js)
  duration: { rounds: 'per', turns: true, round: 95 }, // grobe Dauer: je Figur: Deuten ca. 50 s (von 80 s) + Abstimmen ca. 20 s, je zwei Intros und Auflösungen
  options: [
    { key: 'per', label: 'Figuren pro Person', choices: PER.map((n) => ({ value: n, label: String(n) })), default: 1 },
  ],
  create: (ctx) => new BleiTv(ctx),
};

class BleiTv extends RoundGame {
  constructor(ctx) {
    super(ctx, { title: 'Bleigießen', answerMs: 80000, revealMs: 10000, className: 'blei' });
    this.per = PER.includes(ctx.options.per) ? ctx.options.per : 1;
    this.votesFor = {}; // id → erhaltene Stimmen insgesamt
    this.fooled = {}; // id → aufs Orakel hereingefallen
    this.matched = {}; // id → Volltreffer (gleiche Wahl wie der Besitzer)
    this.found = {}; // id → zu zweit die Deutung des Mitspielers gefunden
    this.drafts = {}; // id → zuletzt getippter, noch nicht abgeschickter Text
    this.season = seasonInfo(ctx).season;
    this.open3d(); // schon hier: Die Regelkarte vor dem ersten Spiel deckt das Laden zu
  }

  destroy() {
    this.gone = true; // eine noch ladende 3D-Bühne wird gleich wieder verworfen
    this.close3d();
  }

  // ---------- 3D-Bühne (3d/view.js) ----------
  // Sie liegt hinter Text und Zetteln. Die 2D-Figuren bleiben im Dokument (unsichtbar) und halten den Platz: Geht 3D nicht
  // oder verloren, wird nur die Klasse d3 weggenommen, und alles steht da wie immer.
  open3d() {
    if (this.view3d || this.loading3d || !this.ctx.loop || !allowed3d(perf)) return;
    const probe = openSurface();
    if (!probe) return;
    probe.context.getExtension('WEBGL_lose_context')?.loseContext();
    this.loading3d = true;
    let view = null;
    load3d().then(({ BleiView }) => {
      if (this.gone || !this.loading3d) return null;
      view = this.pending3d = new BleiView({
        season: this.season,
        perf,
        onLost: () => this.drop3d('Grafikkontext verloren'),
      });
      return view.warmUp();
    }).then(() => {
      this.pending3d = null;
      if (!view || this.gone || !this.loading3d) return void view?.dispose();
      this.loading3d = false;
      this.view3d = view;
      this.stop3d = this.ctx.loop((dt, now) => this.draw3d(now / 1000));
      if (this.waits3d) this.show3d(); // Rundenansage wartet schon darauf; sonst übernimmt 3D bei der nächsten Phase
    }).catch((e) => this.drop3d(e));
  }

  close3d() {
    const views = [this.view3d, this.pending3d];
    this.view3d = this.pending3d = null;
    this.loading3d = this.waits3d = false;
    this.stop3d?.();
    this.stop3d = null;
    for (const v of views) {
      try {
        v?.dispose();
      } catch { /* Kontext ist schon weg */ }
    }
  }

  /** Zurück zur 2D-Darstellung, mitten in der Phase, ohne dass das Spiel davon etwas merkt. why: Fehler (Sparmodus: ohne) */
  drop3d(why) {
    if (this.gone) return;
    if (why) {
      noteLoss(); // nach dem zweiten Mal wird es gar nicht mehr versucht
      globalThis.console?.warn('Bleigießen: weiter in 2D –', why);
    }
    this.close3d();
    this.refs?.root.classList.remove('d3', 'wait3d');
  }

  /** Nach jedem Neuaufbau der Bühne (render): 3D zeigt dieselbe Phase. */
  show3d() {
    const { root, main, scene } = this.refs;
    this.waits3d = false;
    if (!this.view3d) {
      root.classList.remove('d3');
      this.open3d(); // z. B. Sparmodus wieder aus
      // Rundenansage: kurz auf eine noch ladende Bühne warten, statt mitten im 2D-Guss umzuschalten
      const waits = !!this.loading3d && this.phase === 'intro' && this.round.kind === 'write';
      root.classList.toggle('wait3d', waits);
      if (!waits) return;
      this.waits3d = true;
      this.later(WAIT_3D_MS, () => {
        this.waits3d = false;
        root.classList.remove('wait3d');
      });
      return;
    }
    const { view3d: v, round: r } = this;
    try {
      if (v.canvas.parentNode !== scene) scene.append(v.canvas);
      const now = this.ctx.now() / 1000;
      const disc = main.querySelector('.blei-disc');
      if (disc) v.serve(r.fig.seed, now, placeOf(disc, root), r.kind === 'write');
      else if (r.kind === 'vote') v.serve(r.fig.seed, now, BESIDE, false);
      else v.pour(r.fig.seed, now, this.cfg.introMs / 1000 - (now - this.introAt));
      const next = this.figs[r.n + 1];
      if (next) v.prepare(next.seed);
      v.draw(now);
      root.classList.remove('wait3d');
      root.classList.add('d3');
    } catch (e) {
      this.drop3d(e);
    }
  }

  draw3d(now) {
    if (!allowed3d(perf)) return void this.drop3d(); // Sparmodus an oder Automatik hat abgestuft
    try {
      this.view3d.draw(now);
    } catch (e) {
      this.drop3d(e);
    }
  }

  onMessage(id, msg) {
    if (!this.hasPlayer(id)) return;
    if (msg.action === 'draft') {
      if (this.phase === 'answer' && this.round?.kind === 'write' && msg.round === this.index && typeof msg.value === 'string') this.drafts[id] = msg.value.slice(0, 400);
      return;
    }
    super.onMessage(id, msg);
  }

  /** Küchentisch bei Kerzenlicht: einmal gebaut, bleibt über alle Phasen. */
  buildDom() {
    super.buildDom();
    this.refs.root.insertAdjacentHTML('afterbegin', tableHtml(this.season));
    this.refs.scene = this.refs.root.querySelector?.('.blei-scene') ?? null;
  }

  render() {
    if (this.phase === 'intro') this.introAt = this.ctx.now() / 1000;
    super.render();
    this.fitSheet();
    if (this.refs.scene && this.round) this.show3d();
  }

  /** Lange Deutungen: Zettel enger setzen, bis alles in den Spielbereich passt. */
  fitSheet() {
    const main = this.refs.main;
    const sheet = main.querySelector('.blei-reveal, .blei-vote');
    if (!sheet) return;
    // Einmal nach dem Aufbau messen. Breite Buchstaben und Gleichstände brauchen mehr Platz.
    for (const size of [34, 32, 30, 28, 26, 24]) {
      if (sheet.offsetHeight <= main.clientHeight - 80) break;
      sheet.style.setProperty('--reading', size + 'px');
      sheet.classList.add('compact');
    }
  }

  /** Rampe wie im Kit – dazu in der Schreibrunde die gefalteten Zettel (wie viele Deutungen schon da sind). */
  renderStatus() {
    super.renderStatus();
    const box = this.refs?.main.querySelector('.blei-notes');
    if (!box) return;
    const n = Object.values(this.answers).filter((a) => a.final).length;
    if (box.childElementCount !== n) box.innerHTML = Array.from({ length: n }, (_, i) => `<i style="--r:${(i % 2 ? 4 : -5) + i}deg"></i>`).join('');
    const label = this.refs.main.querySelector('.blei-ncount');
    if (label) label.textContent = n ? `${n} ${n === 1 ? 'Deutung ist' : 'Deutungen sind'} schon da` : 'Noch keine Deutung da';
  }

  /** Wer spielt gerade mit (verbunden, setzt nicht aus)? */
  activeIds() {
    return this.players.filter((p) => this.ctx.isConnected(p.id)).map((p) => p.id);
  }

  /** Schreibrunde: Wird diese Figur wohl zu zweit gewertet? (nur für Hinweise – fest wird es in reveal()) */
  duoNow() {
    return this.activeIds().length === 2;
  }

  openAnswers() {
    this.drafts = {};
    const r = this.round;
    if (r.kind === 'vote') {
      // Wer nichts anderes wählen könnte (nur die eigene Deutung + Orakel), ist automatisch fertig –
      // zu zweit auch, wer nichts zu finden hat (Mitspieler hat nicht gedeutet oder dasselbe geschrieben)
      // und wer bei einer geschrumpften Runde nicht zu den beiden gehört
      const fig = r.fig;
      for (const p of this.players) {
        const out = fig.duo && !fig.pair.includes(p.id);
        if (out || choicesFor(fig.ballot, p.id).length < 2 || (fig.duo && !duoHasTarget(fig.ballot, p.id))) this.answers[p.id] = { value: null, at: 0, ok: true, final: true, tries: 0, auto: true };
      }
    }
    super.openAnswers();
    if (r.kind === 'vote' && Object.keys(this.answers).length) this.checkAllIn();
  }

  buildRounds() {
    const owners = planFigures(this.players.map((p) => p.id), this.per);
    // Je Figur zwei Orakel-Deutungen bereithalten: Ob zu zweit (zwei) oder ab drei (eine) gewertet wird,
    // entscheidet sich erst beim Einsammeln der Deutungen (reveal) – Aktive können wegfallen
    const per = DUO_ORACLES;
    const need = owners.length * per;
    const pool = freshPool('blei', ORACLE_TEXTS, (t) => t, need);
    const oracles = shuffle(pool.length >= need ? pool : ORACLE_TEXTS);
    this.figs = owners.map((owner, i) => {
      const mine = Array.from({ length: per }, (_, k) => oracles[(i * per + k) % oracles.length]);
      // duo/pair: Wertung zu zweit und wer die beiden sind (in reveal festgelegt)
      return { owner, seed: Math.floor(Math.random() * 2 ** 31), oracles: mine, texts: {}, ballot: null, duo: false, pair: null };
    });
    return this.figs.flatMap((fig, n) => [{ kind: 'write', fig, n }, { kind: 'vote', fig, n }]);
  }

  roundLabel() {
    const r = this.rounds[Math.max(0, Math.min(this.index, this.rounds.length - 1))];
    return `Figur ${r.n + 1} / ${this.figs.length}`;
  }

  introTitle() {
    return this.round.kind === 'write' ? `Figur für ${this.byId[this.round.fig.owner].name}` : 'Abstimmung';
  }

  /** Die Figur selbst ist die Einleitung – kein Symbol, keine Punkte. */
  introIcon() {
    return '';
  }

  introPips() {
    return '';
  }

  /**
   * Nachzügler-Bremse: Schreiben 30 s (ein ganzer Satz in 20 s wäre zu knapp; der Entwurf zählt
   * ohnehin, wenn die Zeit abläuft), Abstimmen 20 s wie im Gerüst.
   */
  finishMs(r) {
    return r.kind === 'write' ? WRITE_FINISH_MS : super.finishMs(r);
  }

  answerMs(r) {
    return r.kind === 'write' ? 80000 : Math.max(25000, 12000 + r.fig.ballot.length * 5000);
  }

  owner(r) {
    return this.byId[r.fig.owner];
  }

  introHtml(r) {
    if (r.kind === 'vote') return `<div class="sub blei-isub">${r.fig.duo ? 'Das Orakel hat zwei Deutungen untergemischt – welche ist echt?' : 'Welche Deutung trifft es am besten?'}</div>`;
    return `<div class="foundry"><div class="bowl"><i class="ring"></i></div><div class="ladle"><i class="lead"></i></div><div class="drip"></div><div class="steam"><i></i><i></i><i></i></div><div class="blei-pour">${shapeSvg(r.fig.seed, { size: 420 })}</div></div><div class="sub blei-isub">Das Metall zischt ins kalte Wasser …</div>`;
  }

  promptHtml(r) {
    const o = this.owner(r);
    if (r.kind === 'write') {
      const year = `für ${esc(genitive(o.name))} ${this.season ? 'neues Jahr' : 'Zukunft'}`;
      return `<div class="blei-write">
        <div class="blei-fig big"><div class="blei-disc">${shapeSvg(r.fig.seed, { size: 560 })}</div></div>
        <div class="blei-side">
          <div class="blei-for">${avatarHtml(o, 84)}<span><b class="blei-own" style="--pc:${o.color}">${esc(genitive(o.name))}</b> Figur</span></div>
          <div class="q">Was siehst du darin?</div>
          <div class="blei-q2">… und was heißt das ${year}?</div>
          <div class="blei-paper"><div class="blei-notes"></div><div><b class="blei-ncount">Noch keine Deutung da</b><span>${this.duoNow() ? 'Am Handy deuten – so, dass man dich fürs Orakel hält. Das Orakel mischt zwei Deutungen darunter.' : 'Am Handy deuten – frech, lustig, liebevoll. Das Orakel mischt mit.'}</span></div></div>
        </div></div>`;
    }
    const opts = r.fig.ballot.map((b, i) => `<div class="blei-opt" style="--i:${i}"><span class="k">${b.key}</span><span class="t">${esc(b.text)}</span></div>`).join('');
    // Grob geschätzte Höhe der Zettel (≈ 40 Zeichen je Zeile bei 42 px): bei langen Deutungen enger setzen,
    // sonst rutschen Frage und Hinweis aus dem Spielbereich
    const estH = r.fig.ballot.reduce((h, b) => h + Math.ceil(b.text.length / 40) * 48 + 24, 0) + (r.fig.ballot.length - 1) * 16;
    const dense = estH > 680;
    return `<div class="blei-vote n${r.fig.ballot.length}${dense ? ' dense' : ''}">
      <div class="blei-fig mid"><div class="blei-disc">${shapeSvg(r.fig.seed, { size: dense ? 300 : 380 })}</div><div class="blei-for">${avatarHtml(o, 56)}<span>${esc(genitive(o.name))} Figur</span></div></div>
      <div class="blei-col"><div class="blei-ask">${r.fig.duo ? 'Welche Deutung ist echt?' : 'Welche Deutung trifft’s?'}</div><div class="blei-opts">${opts}</div>
      <div class="blei-hint">${r.fig.duo
        ? `${icon('star')} ${oracleNote(r.fig.ballot).slice(0, -1)} · echte gefunden: ${VOTE_POINTS} (${esc(o.name)}: ${OWNER_POINTS}) · reingefallen oder nicht abgestimmt: Punkte fürs Gegenüber`
        : `${icon('crown')} ${esc(genitive(o.name))} Stimme zählt ${OWNER_POINTS} Punkte · gleiche Wahl wie ${esc(o.name)}: +${MATCH_POINTS}`}</div></div></div>`;
  }

  inputView(r, id) {
    const o = this.owner(r);
    if (r.kind === 'write') {
      return { view: 'blei.write', seed: r.fig.seed, owner: o.name, mine: id === o.id, maxLength: MAX_LEN, duo: this.duoNow() };
    }
    const mate = r.fig.duo ? this.mateOf(r.fig, id) : null;
    return {
      view: 'kit.choice',
      prompt: mate ? `Welche Deutung ist von ${mate.name}? ${oracleNote(r.fig.ballot)}` : `Welche Deutung passt am besten zu ${id === o.id ? 'deiner' : genitive(o.name)} Figur?`,
      choices: choicesFor(r.fig.ballot, id).map((b) => ({ value: b.key, label: `${b.key}: ${b.text}` })),
    };
  }

  checkAnswer(r, id, value) {
    if (r.kind === 'write') return cleanText(value) ? { ok: true, final: true } : null;
    return typeof value === 'string' && choicesFor(r.fig.ballot, id).some((b) => b.key === value) ? { ok: true, final: true } : null;
  }

  /** Schreibrunde: keine Auflösung, direkt weiter zur Abstimmung. */
  reveal() {
    const r = this.round;
    if (r?.kind !== 'write' || this.phase === 'reveal') return super.reveal();
    this.clearTimers();
    if (this.tense) this.ctx.sound.tension?.(false);
    this.tense = false;
    for (const [id, a] of Object.entries(this.answers)) {
      const t = cleanText(a.value);
      if (t) r.fig.texts[id] = t;
    }
    // Zeit um / übersprungen: was schon getippt war, zählt trotzdem
    for (const [id, draft] of Object.entries(this.drafts)) {
      const t = cleanText(draft);
      if (t && !(id in r.fig.texts) && this.byId[id]) r.fig.texts[id] = t;
    }
    // Zu zweit oder ab drei? Je Figur nach den Aktiven jetzt: Sind (noch) zwei dabei, wird zu zweit gewertet –
    // auch, wenn die Partie zu dritt oder zu viert begann. Deutungen von Weggefallenen kommen dann nicht auf den Zettel.
    const fig = r.fig;
    const act = this.activeIds();
    fig.duo = act.length === 2 || (act.length < 2 && this.players.length === 2);
    fig.pair = fig.duo ? (act.length === 2 ? act : this.players.map((p) => p.id)) : null;
    const texts = fig.duo ? Object.fromEntries(Object.entries(fig.texts).filter(([id]) => fig.pair.includes(id))) : fig.texts;
    const oracles = fig.duo ? fig.oracles : fig.oracles.slice(0, 1);
    fig.ballot = buildBallot(texts, oracles);
    markUsed('blei', oracles);
    if (!Object.keys(texts).length) {
      this.ctx.toast('Niemand hat gedeutet – nächste Figur');
      this.index++; // Abstimmung überspringen
    }
    this.next();
  }

  score(r, answers) {
    const fig = r.fig;
    const votes = Object.fromEntries(Object.entries(answers).filter(([, a]) => !a.auto).map(([id, a]) => [id, a.value]));
    const duo = fig.duo;
    // Wer bei der Auflösung nicht dabei ist (getrennt, setzt aus), bekommt und verschenkt nichts (logic.js)
    const absent = duo ? fig.pair.filter((id) => !this.ctx.isConnected(id)) : [];
    const { gains, counts, voters, fooled, top, optionPts, match, ownerKey, found, foundPts, missed, gifted, giftPts } = scoreBallot(fig.ballot, votes, fig.owner, { duo, pair: fig.pair, absent });
    // „Meisterdeuter“: Stimmen bekommen zählt nur ab drei – zu zweit heißt es nur „gefunden worden“
    if (!duo) {
      for (const [key, list] of Object.entries(voters)) {
        const opt = fig.ballot.find((b) => b.key === key);
        for (const a of opt.authors) this.votesFor[a] = (this.votesFor[a] ?? 0) + list.length;
      }
    }
    for (const id of fooled) this.fooled[id] = (this.fooled[id] ?? 0) + 1;
    for (const id of match) this.matched[id] = (this.matched[id] ?? 0) + 1;
    for (const id of found) this.found[id] = (this.found[id] ?? 0) + 1;
    // Spannung: von wenig nach viel Stimmen aufdecken, wer die Deutung geschrieben hat, kommt mit
    const order = [...fig.ballot].sort((a, b) => counts[a.key] - counts[b.key]);
    const step = 0.7;
    const oracleMark = `<span class="blei-oracle">${icon('star')}</span>`;
    const rows = order.map((b, i) => {
      const pts = optionPts[b.key];
      // Punkte stehen direkt am Namensetikett dessen, der sie bekommt (bei gleicher Deutung: jeder dieselben)
      const gain = pts ? `<span class="gain" data-gain-for="${esc(b.authors[0])}" data-gain-pts="${pts}">${b.authors.length > 1 ? 'je ' : ''}+${pts}</span>` : '';
      const who = b.authors.length
        ? b.authors.map((id) => `<span class="blei-au" data-mood-for="${esc(id)}">${avatarHtml(this.byId[id], 50)}<span class="nm">${this.name(id)}</span></span>`).join('') + gain
        : `<span class="blei-au oracle">${oracleMark}<span class="nm">Orakel</span></span>`;
      // Volltreffer (gleiche Wahl wie der Besitzer): „+1“ direkt am Stimm-Pin, fliegt von dort zur Kopfleiste
      const pins = voters[b.key].map((v, j) => `<span class="vdot ${v === fig.owner ? 'king' : ''}${match.includes(v) ? ' m' : ''}" data-mood-for="${esc(v)}" style="--j:${j}" title="${this.name(v)}">${avatarHtml(this.byId[v], 44)}${v === fig.owner ? `<i>${icon('crown')}</i>` : ''}${match.includes(v) ? `<b class="blei-plus" data-gain-for="${esc(v)}" data-gain-pts="${MATCH_POINTS}">+${MATCH_POINTS}</b>` : ''}${found.includes(v) ? `<b class="blei-plus" data-gain-for="${esc(v)}" data-gain-pts="${foundPts[v]}">+${foundPts[v]}</b>` : ''}</span>`).join('');
      const d = 0.3 + i * step;
      return `<div class="blei-res ${top.includes(b.key) ? 'top' : ''} ${duo ? 'plain' : ''} ${duo && b.authors.length ? 'real' : ''}" style="--d:${d}s;--i:${i}">
        <span class="k">${b.key}</span><span class="t">${esc(b.text)}</span>
        <span class="who">${who}</span><span class="votes">${pins}</span>
        ${duo ? (b.authors.length ? `<span class="stamp slam blei-best">${counts[b.key] ? 'Erkannt' : 'Echt'}</span>` : '') : top.includes(b.key) ? `<span class="stamp slam blei-best">Beste Deutung</span>` : ''}</div>`;
    }).join('');
    const revealDelayMs = Math.round((0.3 + order.length * step + 0.3) * 1000);
    r.tricked = [...fooled, ...missed];
    const lines = {};
    const o = this.owner(r);
    for (const p of this.players) {
      if (duo) {
        lines[p.id] = this.duoLines(p.id, fig, votes, answers, { found, foundPts, fooled, gains, missed, gifted, giftPts, absent });
        continue;
      }
      const notes = [];
      const mine = fig.ballot.find((b) => b.authors.includes(p.id));
      if (mine) notes.push(counts[mine.key] ? `Deine Deutung bekam ${counts[mine.key]} ${counts[mine.key] === 1 ? 'Stimme' : 'Stimmen'}${voters[mine.key].includes(fig.owner) && fig.owner !== p.id ? ' – mit Königsstimme' : ''}.` : 'Für deine Deutung hat niemand gestimmt.');
      const picked = fig.ballot.find((b) => b.key === votes[p.id]);
      if (answers[p.id]?.auto) notes.push('Diesmal haben die anderen abgestimmt.');
      else if (!picked) notes.push('Du hast nicht abgestimmt.');
      else if (!picked.authors.length) notes.push(fooled.includes(p.id) ? 'Du hast fürs Orakel gestimmt – reingefallen!' : 'Deine Stimme ging ans Orakel.');
      else notes.push(['Du hast für die Deutung von ', ...namesOf(picked.authors.map((id) => this.byId[id])), ` gestimmt${p.id === fig.owner ? ` (Königsstimme: ${OWNER_POINTS} Punkte)` : ''}.`]);
      // Volltreffer: gleiche Wahl wie der Besitzer der Figur
      // (nicht, wenn der Besitzer die eigene Deutung gewählt hat – die konnte man selbst gar nicht wählen)
      const ownPick = !!mine && mine.key === ownerKey;
      if (picked && p.id !== fig.owner && ownerKey != null && !ownPick) {
        notes.push(match.includes(p.id)
          ? ['Volltreffer: ', nameOf(o), ` hat dasselbe gewählt – +${MATCH_POINTS}.`]
          : [nameOf(o), ' hat anders gewählt – kein Volltreffer.']);
      }
      lines[p.id] = resultLines([], ...notes);
    }
    const late = `style="--d:${(revealDelayMs / 1000).toFixed(2)}s"`;
    const isOracle = (k) => !fig.ballot.find((b) => b.key === k).authors.length;
    const winners = [...new Set(top.filter((k) => !isOracle(k)).flatMap((k) => fig.ballot.find((b) => b.key === k).authors))];
    // Andenken: die beste(n) Deutung(en) dieser Figur kommen zu den „Sprüchen des Abends“ (nie die des Orakels);
    // zu zweit jede Spieler-Deutung, über die das Gegenüber wirklich abgestimmt hat (siehe quoteKeys)
    rememberQuotes(bleiQuotes(fig.ballot, quoteKeys(fig.ballot, { top, voters }, duo), o.name, (id) => this.byId[id]?.name ?? ''));
    const headline = duo ? this.duoHeadline(found, fooled, missed, gifted)
      : !top.length ? 'Keine Stimmen – das Orakel schweigt.'
      : top.every(isOracle) ? 'Das Orakel gewinnt!'
      // Namen nie kürzen: Schriftgröße nach dem längsten Namen (--nl), umbrochen wird nur zwischen den Namen
      : `Beste Deutung: <b style="--nl:${Math.max(...winners.map((id) => String(this.byId[id]?.name ?? '').length))}">${winners.map((id) => `<span class="nm">${this.name(id)}</span>`).join(' & ')}</b>${top.some(isOracle) ? ' <span class="tie">– gleichauf mit dem Orakel</span>' : ''}`;
    const html = `<div class="blei-reveal n${fig.ballot.length}">
        <div class="blei-fig mid"><div class="blei-head" ${late}>${headline}</div><div class="blei-disc">${shapeSvg(fig.seed, { size: 304 })}</div><div class="blei-for">${avatarHtml(o, 56)}<span>${esc(genitive(o.name))} Figur</span></div>
        ${fooled.length ? `<div class="blei-fooled" ${late}>${icon('star')}<span>Aufs Orakel reingefallen: <b>${fooled.map((id) => this.name(id)).join(', ')}</b></span></div>` : ''}
        ${found.length ? `<div class="blei-fooled blei-matchline" ${late}>${icon('crown')}<span>Echte Deutung gefunden: <b>${found.map((id) => this.name(id) + ` (+${foundPts[id]})`).join(', ')}</b></span></div>` : ''}
        ${missed.map((id) => `<div class="blei-fooled blei-missline" ${late}>${icon('hidden')}<span><b>${this.name(id)}</b> hat nicht abgestimmt – zählt wie reingefallen</span></div>`).join('')}
        ${gifted.map((id) => `<div class="blei-fooled blei-matchline blei-giftline" ${late}>${icon('star')}<span><b>${this.name(this.mateOf(fig, id)?.id)}</b> hat nichts gedeutet – Punkte für <b data-gain-for="${esc(id)}" data-gain-pts="${giftPts[id]}">${this.name(id)} (+${giftPts[id]})</b></span></div>`).join('')}
        ${match.length ? `<div class="blei-fooled blei-matchline" ${late}>${icon('crown')}<span>Volltreffer – wie ${esc(o.name)} (+${MATCH_POINTS}): <b>${match.map((id) => this.name(id)).join(', ')}</b></span></div>` : ''}</div>
        <div class="blei-col">${duo ? `<div class="blei-ask blei-solved">${found.length ? 'Echte Deutung gefunden' : 'So war’s wirklich'}</div>` : ''}<div class="blei-results">${rows}</div></div>
      </div>`;
    return { gains, html, lines, revealDelayMs };
  }

  /** Danebengelegen hat nur, wer aufs Orakel hereinfällt (oder zu zweit nicht abstimmt); keine Stimme zu bekommen ist kein Fehler. */
  revealMood(id) {
    if ((Number(this.result?.gains?.[id]) || 0) > 0) return 'jubel';
    return this.round.tricked?.includes(id) ? 'autsch' : 'normal';
  }

  /** Zu zweit: das Gegenüber bei dieser Figur. */
  mateOf(fig, id) {
    const other = (fig.pair ?? this.players.map((p) => p.id)).find((x) => x !== id);
    return other ? this.byId[other] : null;
  }

  /** Zu zweit: Überschrift der Auflösung (wer hat die echte Deutung gefunden?). */
  duoHeadline(found, fooled, missed = [], gifted = []) {
    if (!found.length && !fooled.length) {
      if (missed.length) return 'Nicht abgestimmt – die Punkte gehen ans Gegenüber!';
      if (gifted.length) return `Nichts zu finden – Punkte für <b><span class="nm">${gifted.map((id) => this.name(id)).join(' & ')}</span></b>`;
      return 'Keine Stimmen – das Orakel schweigt.';
    }
    if (!fooled.length) return found.length > 1 ? 'Beide durchschaut!' : `<b><span class="nm">${this.name(found[0])}</span></b> hat’s durchschaut!`;
    if (!found.length) return 'Das Orakel hat geschummelt!';
    return `<b><span class="nm">${this.name(found[0])}</span></b> hat’s durchschaut!`;
  }

  /** Zu zweit: Handy-Zeilen – eigene Wahl und ob die eigene Deutung gefunden wurde. */
  duoLines(id, fig, votes, answers, { found, foundPts, fooled, gains, missed = [], gifted = [], giftPts = {}, absent = [] }) {
    if (!fig.pair.includes(id)) return resultLines([], 'Diese Figur haben die anderen beiden unter sich ausgemacht.');
    const mate = this.mateOf(fig, id);
    const notes = [];
    const picked = fig.ballot.find((b) => b.key === votes[id]);
    const camouflage = (gains[id] ?? 0) - (foundPts[id] ?? 0) - (giftPts[id] ?? 0); // Punkte für die eigene, gut getarnte Deutung
    if (gifted.includes(id)) notes.push(mate ? [nameOf(mate), ` hat nichts gedeutet – die Punkte gehen an dich (+${giftPts[id]}).`] : `Nichts zu finden – +${giftPts[id]} für dich.`);
    else if (absent.includes(id) && !picked) notes.push('Du warst bei der Abstimmung nicht dabei – diese Stimme zählt nicht.');
    else if (answers[id]?.auto) notes.push('Ihr habt dasselbe gedeutet – diesmal gab es nichts zu finden.');
    else if (missed.includes(id)) notes.push(mate ? ['Du hast nicht abgestimmt – das zählt wie reingefallen. Die Punkte gehen an ', nameOf(mate), '.'] : 'Du hast nicht abgestimmt.');
    else if (!picked) notes.push('Du hast nicht abgestimmt.');
    else if (found.includes(id)) notes.push(`Richtig erkannt – +${foundPts[id]} für dich.`);
    else if (fooled.includes(id) && mate) notes.push(['Das war das Orakel – reingefallen! Die Punkte gehen an ', nameOf(mate), '.']);
    const mine = fig.ballot.find((b) => b.authors.includes(id));
    if (mine && mate) {
      if (missed.includes(mate.id)) notes.push([nameOf(mate), ` hat nicht abgestimmt – die Punkte gehen an dich (+${camouflage}).`]);
      else if (votes[mate.id] != null && !answers[mate.id]?.auto) {
        notes.push(found.includes(mate.id)
          ? [nameOf(mate), ' hat deine Deutung erkannt.']
          : fooled.includes(mate.id) ? [nameOf(mate), ` ist aufs Orakel reingefallen – deine Deutung war gut getarnt (+${camouflage}).`] : '');
      }
    } else if (mate && gifted.includes(mate.id)) notes.push(['Du hast nichts gedeutet – ', nameOf(mate), ' bekommt die Punkte geschenkt.']);
    return resultLines([], ...notes.filter(Boolean));
  }

  highlights() {
    // votesFor zählt nur Figuren ab drei – zu zweit heißt „Stimmen bekommen“ nur „gefunden worden“
    const out = topOf(this.votesFor, { min: 2 }).map((id) => ({ id, icon: 'star', title: 'Meisterdeuter', text: `${this.byId[id].name} bekam ${this.votesFor[id]} Stimmen für Deutungen` }));
    for (const id of topOf(this.found, { min: 2 })) out.push({ id, icon: 'eye', title: 'Spürnase', text: `${this.byId[id].name} hat ${this.found[id]}× die echte Deutung gefunden` });
    for (const id of topOf(this.matched, { min: 2 })) out.push({ id, icon: 'crown', title: 'Gedankenleser', text: `${this.byId[id].name} hat ${this.matched[id]}× genauso gewählt wie der Besitzer der Figur` });
    for (const id of topOf(this.fooled, { min: 2 })) out.push({ id, icon: 'hidden', title: 'Orakelgläubig', text: `${this.byId[id].name} ist ${this.fooled[id]}× aufs Orakel hereingefallen` });
    return out;
  }
}

/** Zu zweit: wie viele Deutungen vom Orakel stammen („Zwei sind vom Orakel.“) – eine, falls ein Orakel-Text doppelt war. */
function oracleNote(ballot) {
  return ballot.filter((b) => !b.authors.length).length === 1 ? 'Eine ist vom Orakel.' : 'Zwei sind vom Orakel.';
}

/** Lage der Tellerscheibe in Bühnen-px (ohne laufende Einblendungen – offsetLeft kennt keine Transforms). */
function placeOf(disc, root) {
  let [x, y] = [disc.offsetWidth / 2, disc.offsetHeight / 2];
  for (let el = disc; el && el !== root; el = el.offsetParent) {
    x += el.offsetLeft;
    y += el.offsetTop;
  }
  return { x, y, size: disc.offsetWidth / 560 };
}

const INK = '#1B1630';

/** Kulisse: dunkler Küchentisch, Kerze links mit flachem Lichtkreis (Papierformen, kein Leuchten), Wasserschale. */
function tableHtml(season) {
  const planks = [0, 1, 2, 3].map((i) => `<path d="M0 ${640 + i * 92}H1920" stroke="${INK}" stroke-width="4" opacity=".5"/>`).join('');
  const joints = [[310, 640], [1180, 640], [720, 732], [1560, 732], [210, 824], [1020, 824], [1700, 824], [560, 916], [1380, 916]]
    .map(([x, y]) => `<path d="M${x} ${y}l-24 92" stroke="${INK}" stroke-width="4" opacity=".45"/>`).join('');
  return `<div class="blei-scene" aria-hidden="true">
    <svg viewBox="0 0 1920 992" preserveAspectRatio="none" focusable="false">
      <rect width="1920" height="992" fill="#120C10"/>
      <circle cx="1790" cy="330" r="760" fill="#24140F"/>
      <circle cx="1790" cy="330" r="500" fill="#331D14"/>
      <circle cx="1790" cy="330" r="270" fill="#45281A"/>
      <path d="M0 620H1920V992H0z" fill="#3B2416"/>
      <path d="M1920 620H700Q1200 700 1920 720z" fill="#4E301C"/>
      <path d="M0 620H1920" stroke="${INK}" stroke-width="6"/>
      ${planks}${joints}
    </svg>
    <div class="blei-candle"><i class="flame"></i><i class="wick"></i><i class="wax"></i><i class="drip"></i><i class="plate"></i></div>
    ${season ? '<div class="confetti-bits"></div>' : ''}
  </div>`;
}
