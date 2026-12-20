// Bleigießen – jede Person bekommt eine gegossene Figur, alle deuten sie, dann wird abgestimmt (TV-Seite).
//
// Je Figur zwei Kit-Runden: „write“ (Deutung schreiben) und „vote“ (anonym abstimmen).
import { seasonInfo } from '../kit/season.js';
import { RoundGame } from '../kit/rounds.js';
import { shapeSvg } from './shape.js';
import { ORACLE_TEXTS } from './oracle.js';
import { genitive, buildBallot, choicesFor, scoreBallot, cleanText, planFigures, VOTE_POINTS, OWNER_POINTS, MAX_LEN } from './logic.js';
import { freshPool, markUsed } from '../../core/used-store.js';
import { shuffle } from '../../shared/util.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml } from '../../tv/avatar.js';
import { topOf } from '../../core/highlights.js';

const PER = [1, 2];

export default {
  id: 'blei',
  title: 'Bleigießen',
  icon: '🥄',
  blurb: 'Jeder bekommt eine gegossene Figur – alle deuten sie fürs neue Jahr, das Orakel schummelt mit. Welche Deutung gewinnt?',
  rules: [
    'Jede Figur gehört einem von euch – alle deuten am Handy, was sie für ihren Besitzer bedeutet.',
    'Das Orakel mischt eine eigene Deutung darunter. Dann anonym abstimmen – die eigene Deutung ist tabu.',
    `Jede Stimme: ${VOTE_POINTS} Punkte. Die Stimme vom Besitzer der Figur zählt ${OWNER_POINTS}. 👑`,
  ],
  minPlayers: 2,
  maxPlayers: 4,
  options: [
    { key: 'per', label: 'Figuren pro Person', choices: PER.map((n) => ({ value: n, label: String(n) })), default: 1 },
  ],
  create: (ctx) => new BleiTv(ctx),
};

class BleiTv extends RoundGame {
  constructor(ctx) {
    super(ctx, { title: 'Bleigießen', icon: '🥄', answerMs: 80000, revealMs: 10000, className: 'blei' });
    this.per = PER.includes(ctx.options.per) ? ctx.options.per : 1;
    this.votesFor = {}; // id → erhaltene Stimmen insgesamt
    this.fooled = {}; // id → aufs Orakel hereingefallen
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
    if (r.kind === 'vote') return '<div class="sub">Welche Deutung trifft es am besten?</div>';
    return `<div class="foundry"><div class="basin"></div><div class="ladle"></div><div class="molten"></div><div class="steam"></div><div class="blei-pour">${shapeSvg(r.fig.seed, { size: 420 })}</div></div><div class="sub">Das Metall zischt ins kalte Wasser … 💦</div>`;
  }

  promptHtml(r) {
    const o = this.owner(r);
    if (r.kind === 'write') {
      return `<div class="blei-write">
        <div class="blei-fig">${shapeSvg(r.fig.seed, { size: 560 })}</div>
        <div class="blei-side">
          <div class="blei-for">${avatarHtml(o, 90)}<span>${esc(genitive(o.name))} Figur</span></div>
          <div class="q">Was siehst du – und was bedeutet es für ${esc(genitive(o.name))} ${seasonInfo(this.ctx).season ? 'neues Jahr' : 'Zukunft'}?</div>
          <div class="hint">Am Handy deuten – frech, lustig, liebevoll. Das Orakel mischt&nbsp;mit&nbsp;🔮</div>
        </div></div>`;
    }
    const opts = r.fig.ballot.map((b) => `<div class="blei-opt"><span class="k">${b.key}</span><span class="t">${esc(b.text)}</span></div>`).join('');
    return `<div class="blei-vote">
      <div class="blei-fig small">${shapeSvg(r.fig.seed, { size: 300 })}<div class="blei-for">${avatarHtml(o, 56)}<span>${esc(genitive(o.name))} Figur</span></div></div>
      <div class="blei-opts">${opts}</div></div>
      <div class="hint">Am Handy abstimmen – ${esc(genitive(o.name))} Stimme zählt ${OWNER_POINTS} Punkte 👑</div>`;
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
      this.ctx.toast('🔮 Niemand hat gedeutet – nächste Figur');
      this.index++; // Abstimmung überspringen
    }
    this.next();
  }

  score(r, answers) {
    const fig = r.fig;
    const votes = Object.fromEntries(Object.entries(answers).filter(([, a]) => !a.auto).map(([id, a]) => [id, a.value]));
    const { gains, counts, voters, fooled, top } = scoreBallot(fig.ballot, votes, fig.owner);
    for (const [key, list] of Object.entries(voters)) {
      const opt = fig.ballot.find((b) => b.key === key);
      for (const a of opt.authors) this.votesFor[a] = (this.votesFor[a] ?? 0) + list.length;
    }
    for (const id of fooled) this.fooled[id] = (this.fooled[id] ?? 0) + 1;
    // Spannung: von wenig nach viel Stimmen aufdecken, Autor:innen kommen mit
    const order = [...fig.ballot].sort((a, b) => counts[a.key] - counts[b.key]);
    const step = 0.7;
    const rows = order.map((b, i) => {
      const who = b.authors.length
        ? b.authors.map((id) => `${avatarHtml(this.byId[id], 46)}<span class="nm">${this.name(id)}</span>`).join('')
        : '<span class="oracle">🔮 <span class="nm">Orakel</span></span>';
      const dots = voters[b.key].map((v, j) => `<span class="vdot ${v === fig.owner ? 'king' : ''}" style="--j:${j}" title="${this.name(v)}">${avatarHtml(this.byId[v], 40)}${v === fig.owner ? '<i>👑</i>' : ''}</span>`).join('');
      const pts = b.authors.length ? (gains[b.authors[0]] ?? 0) : 0;
      const d = 0.3 + i * step;
      return `<div class="blei-res ${top.includes(b.key) ? 'top' : ''}" style="animation-delay:${d}s;--d:${d}s">
        <span class="k">${b.key}</span><span class="t">${esc(b.text)}</span>
        <span class="who">${who}</span><span class="votes">${dots}</span><span class="gain" ${pts ? `data-gain-for="${esc(b.authors[0])}"` : ''}>${pts ? `+${pts}` : ''}</span></div>`;
    }).join('');
    const revealDelayMs = Math.round((0.3 + order.length * step + 0.3) * 1000);
    const lines = {};
    for (const p of this.players) {
      const parts = [];
      const mine = fig.ballot.find((b) => b.authors.includes(p.id));
      if (mine) parts.push(counts[mine.key] ? `Deine Deutung bekam ${counts[mine.key]} ${counts[mine.key] === 1 ? 'Stimme' : 'Stimmen'}${voters[mine.key].includes(fig.owner) && fig.owner !== p.id ? ' – inklusive Königsstimme 👑' : ''}.` : 'Für deine Deutung hat niemand gestimmt.');
      const picked = fig.ballot.find((b) => b.key === votes[p.id]);
      if (answers[p.id]?.auto) parts.push('Diesmal haben die anderen abgestimmt.');
      else if (!picked) parts.push('Du hast nicht abgestimmt.');
      else if (!picked.authors.length) parts.push(fooled.includes(p.id) ? 'Du hast fürs Orakel gestimmt – reingefallen! 🔮' : 'Deine Stimme ging ans Orakel 🔮');
      else parts.push(`Du hast für die Deutung von ${picked.authors.map((id) => this.byId[id].name).join(' & ')} gestimmt${p.id === fig.owner ? ' (👑 ${OWNER_POINTS} Punkte)' : ''}.`);
      lines[p.id] = parts.join(' ');
    }
    const late = `style="animation-delay:${revealDelayMs / 1000}s"`;
    const isOracle = (k) => !fig.ballot.find((b) => b.key === k).authors.length;
    const winners = [...new Set(top.filter((k) => !isOracle(k)).flatMap((k) => fig.ballot.find((b) => b.key === k).authors))];
    const headline = !top.length ? 'Keine Stimmen – das Orakel schweigt.'
      : top.every(isOracle) ? 'Das Orakel gewinnt! 🔮'
      : `Beste Deutung: <b class="gold">${winners.map((id) => this.name(id)).join(' & ')}</b>${top.some(isOracle) ? ' – gleichauf mit dem Orakel 🔮' : ''}`;
    const o = this.owner(r);
    const html = `<div class="blei-head ww-late" ${late}>${headline}</div>
      <div class="blei-reveal">
        <div class="blei-fig small">${shapeSvg(fig.seed, { size: 220 })}<div class="blei-for">${avatarHtml(o, 44)}<span>${esc(o.name)}</span></div></div>
        <div class="blei-results">${rows}</div>
      </div>
      ${fooled.length ? `<div class="note ww-late" ${late}>Aufs Orakel hereingefallen: ${fooled.map((id) => this.name(id)).join(', ')} 🔮</div>` : ''}`;
    return { gains, html, lines, revealDelayMs };
  }

  highlights() {
    const out = topOf(this.votesFor, { min: 2 }).map((id) => ({ id, icon: '🥄', title: 'Meisterdeuter', text: `${this.byId[id].name} bekam ${this.votesFor[id]} Stimmen für Deutungen` }));
    for (const id of topOf(this.fooled, { min: 2 })) out.push({ id, icon: '🙈', title: 'Orakelgläubig', text: `${this.byId[id].name} ist ${this.fooled[id]}× aufs Orakel hereingefallen` });
    return out;
  }
}
