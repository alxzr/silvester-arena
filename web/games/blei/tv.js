// Bleigießen – jede Person bekommt eine gegossene Figur, alle deuten sie, dann wird abgestimmt (TV-Seite).
//
// Je Figur zwei Kit-Runden: „write“ (Deutung schreiben) und „vote“ (anonym abstimmen).
import { seasonInfo } from '../kit/season.js';
import { RoundGame } from '../kit/rounds.js';
import { resultLines, namesOf, nameOf } from '../kit/result-lines.js';
import { shapeSvg } from './shape.js';
import { ORACLE_TEXTS } from './oracle.js';
import { genitive, buildBallot, choicesFor, scoreBallot, cleanText, planFigures, VOTE_POINTS, OWNER_POINTS, MATCH_POINTS, MAX_LEN } from './logic.js';
import { freshPool, markUsed } from '../../core/used-store.js';
import { shuffle } from '../../shared/util.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml } from '../../tv/avatar.js';
import { topOf } from '../../core/highlights.js';
import { icon } from '../../shared/icons.js';

const PER = [1, 2];

export default {
  id: 'blei',
  title: 'Bleigießen',
  blurb: 'Jeder bekommt eine gegossene Figur – alle deuten sie fürs neue Jahr, das Orakel schummelt mit. Welche Deutung gewinnt?',
  rules: [
    'Jede Figur gehört einem von euch – alle deuten am Handy, was sie für ihren Besitzer bedeutet.',
    'Das Orakel mischt eine eigene Deutung darunter. Dann anonym abstimmen – die eigene Deutung ist tabu.',
    `Jede Stimme: ${VOTE_POINTS} Punkte, die vom Besitzer der Figur ${OWNER_POINTS}. Wer dasselbe wählt wie der Besitzer: +${MATCH_POINTS}.`,
  ],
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
    this.drafts = {}; // id → zuletzt getippter, noch nicht abgeschickter Text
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
    this.refs.root.insertAdjacentHTML('afterbegin', tableHtml(seasonInfo(this.ctx).season));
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

  openAnswers() {
    this.drafts = {};
    const r = this.round;
    if (r.kind === 'vote') {
      // Wer nichts anderes wählen könnte (nur die eigene Deutung + Orakel), ist automatisch fertig
      for (const p of this.players) {
        if (choicesFor(r.fig.ballot, p.id).length < 2) this.answers[p.id] = { value: null, at: 0, ok: true, final: true, tries: 0, auto: true };
      }
    }
    super.openAnswers();
    if (r.kind === 'vote' && Object.keys(this.answers).length) this.checkAllIn();
  }

  buildRounds() {
    const owners = planFigures(this.players.map((p) => p.id), this.per);
    const pool = freshPool('blei', ORACLE_TEXTS, (t) => t, owners.length);
    const oracles = shuffle(pool.length >= owners.length ? pool : ORACLE_TEXTS);
    this.figs = owners.map((owner, i) => ({ owner, seed: Math.floor(Math.random() * 2 ** 31), oracle: oracles[i % oracles.length], texts: {}, ballot: null }));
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

  answerMs(r) {
    return r.kind === 'write' ? 80000 : Math.max(25000, 12000 + r.fig.ballot.length * 5000);
  }

  owner(r) {
    return this.byId[r.fig.owner];
  }

  introHtml(r) {
    if (r.kind === 'vote') return '<div class="sub blei-isub">Welche Deutung trifft es am besten?</div>';
    return `<div class="foundry"><div class="bowl"><i class="ring"></i></div><div class="ladle"><i class="lead"></i></div><div class="drip"></div><div class="steam"><i></i><i></i><i></i></div><div class="blei-pour">${shapeSvg(r.fig.seed, { size: 420 })}</div></div><div class="sub blei-isub">Das Metall zischt ins kalte Wasser …</div>`;
  }

  promptHtml(r) {
    const o = this.owner(r);
    if (r.kind === 'write') {
      const year = `für ${esc(genitive(o.name))} ${seasonInfo(this.ctx).season ? 'neues Jahr' : 'Zukunft'}`;
      return `<div class="blei-write">
        <div class="blei-fig big"><div class="blei-disc">${shapeSvg(r.fig.seed, { size: 560 })}</div></div>
        <div class="blei-side">
          <div class="blei-for">${avatarHtml(o, 84)}<span><b class="blei-own" style="--pc:${o.color}">${esc(genitive(o.name))}</b> Figur</span></div>
          <div class="q">Was siehst du darin?</div>
          <div class="blei-q2">… und was heißt das ${year}?</div>
          <div class="blei-paper"><div class="blei-notes"></div><div><b class="blei-ncount">Noch keine Deutung da</b><span>Am Handy deuten – frech, lustig, liebevoll. Das Orakel mischt mit.</span></div></div>
        </div></div>`;
    }
    const opts = r.fig.ballot.map((b, i) => `<div class="blei-opt" style="--i:${i}"><span class="k">${b.key}</span><span class="t">${esc(b.text)}</span></div>`).join('');
    // Grob geschätzte Höhe der Zettel (≈ 40 Zeichen je Zeile bei 42 px): bei langen Deutungen enger setzen,
    // sonst rutschen Frage und Hinweis aus dem Spielbereich
    const estH = r.fig.ballot.reduce((h, b) => h + Math.ceil(b.text.length / 40) * 48 + 24, 0) + (r.fig.ballot.length - 1) * 16;
    const dense = estH > 680;
    return `<div class="blei-vote n${r.fig.ballot.length}${dense ? ' dense' : ''}">
      <div class="blei-fig mid"><div class="blei-disc">${shapeSvg(r.fig.seed, { size: dense ? 300 : 380 })}</div><div class="blei-for">${avatarHtml(o, 56)}<span>${esc(genitive(o.name))} Figur</span></div></div>
      <div class="blei-col"><div class="blei-ask">Welche Deutung trifft’s?</div><div class="blei-opts">${opts}</div>
      <div class="blei-hint">${icon('crown')} ${esc(genitive(o.name))} Stimme zählt ${OWNER_POINTS} Punkte · gleiche Wahl wie ${esc(o.name)}: +${MATCH_POINTS}</div></div></div>`;
  }

  inputView(r, id) {
    const o = this.owner(r);
    if (r.kind === 'write') {
      return { view: 'blei.write', seed: r.fig.seed, owner: o.name, mine: id === o.id, maxLength: MAX_LEN };
    }
    return {
      view: 'kit.choice',
      prompt: `Welche Deutung passt am besten zu ${id === o.id ? 'deiner' : genitive(o.name)} Figur?`,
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
    r.fig.ballot = buildBallot(r.fig.texts, r.fig.oracle);
    markUsed('blei', [r.fig.oracle]);
    if (!Object.keys(r.fig.texts).length) {
      this.ctx.toast('Niemand hat gedeutet – nächste Figur');
      this.index++; // Abstimmung überspringen
    }
    this.next();
  }

  score(r, answers) {
    const fig = r.fig;
    const votes = Object.fromEntries(Object.entries(answers).filter(([, a]) => !a.auto).map(([id, a]) => [id, a.value]));
    const { gains, counts, voters, fooled, top, optionPts, match, ownerKey } = scoreBallot(fig.ballot, votes, fig.owner);
    for (const [key, list] of Object.entries(voters)) {
      const opt = fig.ballot.find((b) => b.key === key);
      for (const a of opt.authors) this.votesFor[a] = (this.votesFor[a] ?? 0) + list.length;
    }
    for (const id of fooled) this.fooled[id] = (this.fooled[id] ?? 0) + 1;
    for (const id of match) this.matched[id] = (this.matched[id] ?? 0) + 1;
    // Spannung: von wenig nach viel Stimmen aufdecken, wer die Deutung geschrieben hat, kommt mit
    const order = [...fig.ballot].sort((a, b) => counts[a.key] - counts[b.key]);
    const step = 0.7;
    const oracleMark = `<span class="blei-oracle">${icon('star')}</span>`;
    const rows = order.map((b, i) => {
      const who = b.authors.length
        ? b.authors.map((id) => `<span class="blei-au">${avatarHtml(this.byId[id], 50)}<span class="nm">${this.name(id)}</span></span>`).join('')
        : `<span class="blei-au oracle">${oracleMark}<span class="nm">Orakel</span></span>`;
      // Volltreffer (gleiche Wahl wie der Besitzer): „+1“ direkt am Stimm-Pin, fliegt von dort zur Kopfleiste
      const pins = voters[b.key].map((v, j) => `<span class="vdot ${v === fig.owner ? 'king' : ''}${match.includes(v) ? ' m' : ''}" style="--j:${j}" title="${this.name(v)}">${avatarHtml(this.byId[v], 44)}${v === fig.owner ? `<i>${icon('crown')}</i>` : ''}${match.includes(v) ? `<b class="blei-plus" data-gain-for="${esc(v)}" data-gain-pts="${MATCH_POINTS}">+${MATCH_POINTS}</b>` : ''}</span>`).join('');
      const pts = optionPts[b.key];
      const d = 0.3 + i * step;
      return `<div class="blei-res ${top.includes(b.key) ? 'top' : ''} n${b.authors.length > 1 ? 'm' : ''}" style="--d:${d}s;--i:${i}">
        <span class="k">${b.key}</span><span class="t">${esc(b.text)}</span>
        <span class="who">${who}</span><span class="votes">${pins}</span>
        ${pts ? `<span class="gain" data-gain-for="${esc(b.authors[0])}" data-gain-pts="${pts}">+${pts}</span>` : ''}
        ${top.includes(b.key) ? `<span class="stamp slam blei-best">Beste Deutung</span>` : ''}</div>`;
    }).join('');
    const revealDelayMs = Math.round((0.3 + order.length * step + 0.3) * 1000);
    const lines = {};
    const o = this.owner(r);
    for (const p of this.players) {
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
    const headline = !top.length ? 'Keine Stimmen – das Orakel schweigt.'
      : top.every(isOracle) ? 'Das Orakel gewinnt!'
      // Namen nie kürzen: Schriftgröße nach dem längsten Namen (--nl), umbrochen wird nur zwischen den Namen
      : `Beste Deutung: <b style="--nl:${Math.max(...winners.map((id) => String(this.byId[id]?.name ?? '').length))}">${winners.map((id) => `<span class="nm">${this.name(id)}</span>`).join(' & ')}</b>${top.some(isOracle) ? ' <span class="tie">– gleichauf mit dem Orakel</span>' : ''}`;
    // Viele lange Deutungen passen in voller Größe nicht untereinander: grob die Zeilen schätzen
    // (≈ 44 Zeichen pro Zeile bei 42 px, erste Zeile kürzer wegen des Autor-Etiketts) und dann enger setzen.
    const estH = fig.ballot.reduce((h, b) => h + Math.ceil((b.text.length + 9) / 44) * 48 + 48, 0) + (fig.ballot.length - 1) * 30;
    const dense = estH > 740;
    const html = `<div class="blei-reveal n${fig.ballot.length}${dense ? ' dense' : ''}">
        <div class="blei-fig mid"><div class="blei-head" ${late}>${headline}</div><div class="blei-disc">${shapeSvg(fig.seed, { size: dense ? 300 : 360 })}</div><div class="blei-for">${avatarHtml(o, 56)}<span>${esc(genitive(o.name))} Figur</span></div>
        ${fooled.length ? `<div class="blei-fooled" ${late}>${icon('star')}<span>Aufs Orakel reingefallen: <b>${fooled.map((id) => this.name(id)).join(', ')}</b></span></div>` : ''}
        ${match.length ? `<div class="blei-fooled blei-matchline" ${late}>${icon('crown')}<span>Volltreffer – wie ${esc(o.name)} (+${MATCH_POINTS}): <b>${match.map((id) => this.name(id)).join(', ')}</b></span></div>` : ''}</div>
        <div class="blei-col"><div class="blei-results">${rows}</div></div>
      </div>`;
    return { gains, html, lines, revealDelayMs };
  }

  highlights() {
    const out = topOf(this.votesFor, { min: 2 }).map((id) => ({ id, icon: 'star', title: 'Meisterdeuter', text: `${this.byId[id].name} bekam ${this.votesFor[id]} Stimmen für Deutungen` }));
    for (const id of topOf(this.matched, { min: 2 })) out.push({ id, icon: 'crown', title: 'Gedankenleser', text: `${this.byId[id].name} hat ${this.matched[id]}× genauso gewählt wie der Besitzer der Figur` });
    for (const id of topOf(this.fooled, { min: 2 })) out.push({ id, icon: 'hidden', title: 'Orakelgläubig', text: `${this.byId[id].name} ist ${this.fooled[id]}× aufs Orakel hereingefallen` });
    return out;
  }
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
