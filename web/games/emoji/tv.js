// Emoji-Orakel – Emojis auf dem TV, alle raten am Handy. Wer zuerst richtig liegt, kriegt am meisten.
import { puzzleArt } from './art.js';
import { freshPool, topUp } from '../../core/used-store.js';
import { RoundGame, ROW_STEP } from '../kit/rounds.js';
import { PUZZLES, CATEGORIES } from './puzzles.js';
import { matchGuess, FEEDBACK, hintStage, hintPattern, scoreRound } from './logic.js';
import { shuffle } from '../../shared/util.js';
import { isSilvesterSeason } from '../../tv/midnight.js';
import { esc } from '../../tv/dom.js';
import { lowestOf } from '../../core/highlights.js';

const ROUNDS = [6, 10, 15];
const FINISH_MS = 20_000; // Restzeit nach der ersten richtigen Lösung
const FILTERS = {
  all: null,
  film: ['Film', 'Filmfigur', 'Serie'],
  music: ['Song'],
  saying: ['Sprichwort'],
};

export default {
  id: 'emoji',
  title: 'Emoji-Orakel',
  icon: '🔮',
  blurb: 'Film, Song oder Sprichwort? Entschlüsselt die Emojis – wer zuerst rät, kriegt am meisten.',
  rules: ["Was steckt hinter den Emojis? Film, Song, Sprichwort … – Lösung ins Handy tippen.", "Beliebig viele Versuche, kleine Tippfehler verzeiht das Orakel.", "Wer zuerst richtig liegt, bekommt am meisten."],
  minPlayers: 1,
  maxPlayers: 4,
  options: [
    { key: 'rounds', label: 'Rätsel', choices: ROUNDS.map((n) => ({ value: n, label: String(n) })), default: 10 },
    {
      key: 'cat',
      label: 'Thema',
      choices: [
        { value: 'all', label: 'Alles' },
        { value: 'film', label: 'Filme & Serien' },
        { value: 'music', label: 'Musik' },
        { value: 'saying', label: 'Sprichwörter' },
      ],
      default: 'all',
    },
  ],
  create: (ctx) => new EmojiTv(ctx),
};

/** Rätselauswahl (auch für Tests): Silvester-Rätsel in der Saison öfter, sonst selten. */
export function pickPuzzles(count, cat = 'all', season = false, rng = Math.random, puzzles = PUZZLES) {
  const cats = FILTERS[cat] ?? null;
  if (cats) return shuffle(puzzles.filter((p) => cats.includes(p.c)), rng).slice(0, count);
  const silvester = shuffle(puzzles.filter((p) => p.s), rng);
  const rest = shuffle(puzzles.filter((p) => !p.s), rng);
  const nSil = Math.min(silvester.length, season ? Math.min(4, Math.ceil(count / 3)) : rng() < 0.25 ? 1 : 0);
  return shuffle([...silvester.slice(0, nSil), ...rest.slice(0, count - nSil)], rng);
}

class EmojiTv extends RoundGame {
  constructor(ctx) {
    super(ctx, { title: 'Emoji-Orakel', icon: '🔮', answerMs: 60_000, revealMs: 8000, className: 'emoji', used: 'emoji', usedKey: (p) => p.e });
    this.count = ROUNDS.includes(ctx.options.rounds) ? ctx.options.rounds : 10;
    this.cat = ctx.options.cat in FILTERS ? ctx.options.cat : 'all';
    this.stage = 0;
  }

  buildRounds() {
    const cats = FILTERS[this.cat] ?? null;
    const base = cats ? PUZZLES.filter((p) => cats.includes(p.c)) : PUZZLES;
    const fresh = freshPool('emoji', base, (p) => p.e, this.count);
    return topUp(pickPuzzles(this.count, this.cat, isSilvesterSeason(new Date()), Math.random, fresh), this.count, fresh, base);
  }

  openAnswers() {
    this.stage = 0;
    super.openAnswers();
  }

  tick() {
    super.tick();
    if (this.phase !== 'answer' && this.phase !== 'closing') return;
    const total = this.answerMs(this.round);
    const stage = hintStage((this.ctx.now() - this.startedAt) / total);
    if (stage !== this.stage) {
      this.stage = stage;
      const box = this.refs.main.querySelector('.emo-hint');
      if (box) box.outerHTML = this.hintHtml(this.round);
    }
  }

  category(p) {
    const c = CATEGORIES[p.c] ?? { icon: '❓', label: p.c };
    return `<span class="emo-cat">${c.icon} ${esc(c.label)}</span>`;
  }

  introHtml(p) {
    return `<div class="sub">${p.s ? '🎆 Silvester-Rätsel' : 'Was steckt hinter den Emojis?'}</div>${this.category(p)}`;
  }

  hintHtml(p) {
    if (this.stage === 0) return '<div class="emo-hint wait">Tipp kommt gleich …</div>';
    const words = hintPattern(p.a, this.stage)
      .map((w) => `<span class="w">${w.map((c) => (c.sep ? `<span class="sep">${esc(c.ch)}</span>` : `<span class="l ${c.shown ? 'on' : ''}">${c.shown ? esc(c.ch) : ''}</span>`)).join('')}</span>`)
      .join('');
    const long = p.a.length > 26 ? 'long' : '';
    return `<div class="emo-hint ${long}">${words}</div>`;
  }

  promptHtml(p) {
    return `<div class="emo-q" data-solution="${esc(p.a)}">
      ${this.category(p)}
      <div class="emo-big">${puzzleArt(p.e) || esc(p.e)}</div>
      ${this.hintHtml(p)}
    </div>`;
  }

  inputView(p) {
    const c = CATEGORIES[p.c];
    return { view: 'kit.text', puzzle: p.e, prompt: `${c?.label ?? p.c}`, placeholder: 'Deine Lösung', multi: true, maxLength: 80 };
  }

  highlights() {
    const f = this.fastest ?? {};
    return lowestOf(f).map((id) => ({
      id,
      icon: '⚡',
      title: 'Schnellster Daumen',
      text: `${this.byId[id].name} löste ein Rätsel in ${(f[id] / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} s`,
    }));
  }

  checkAnswer(p, id, value) {
    const m = matchGuess(p, value);
    if (m === 'right') {
      // Erste richtige Lösung → die anderen haben nur noch kurz Zeit (niemand wartet ewig)
      const capped = this.ctx.now() + FINISH_MS;
      if (this.deadline > capped + 1000 && !Object.values(this.answers).some((a) => a.final)) {
        this.deadline = capped;
        this.later(0, () => this.syncEveryone());
      }
      return { ok: true, final: true };
    }
    return { ok: false, final: false, feedback: FEEDBACK[m] };
  }

  score(p, answers) {
    const { gains, order } = scoreRound(answers);
    this.fastest ??= {};
    for (const o of order) this.fastest[o.id] = Math.min(this.fastest[o.id] ?? Infinity, o.at);
    const sec = (ms) => `${(ms / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} s`;
    const tries = (n) => (n > 1 ? ` · ${n} Versuche` : '');
    const rows = order.map((o) => this.resultRow(o.id, `<b>${o.place}.</b> nach ${sec(o.at)}${tries(o.tries)}`, o.points));
    const missed = this.players.filter((pl) => !order.some((o) => o.id === pl.id));
    for (const pl of missed) {
      const a = answers[pl.id];
      rows.push(this.resultRow(pl.id, `<span class="muted">${a ? `nicht gelöst (${a.tries} Versuche)` : 'kein Versuch'}</span>`, 0));
    }
    const lines = {};
    for (const pl of this.players) {
      const o = order.find((x) => x.id === pl.id);
      lines[pl.id] = o ? `${o.place}. Platz nach ${sec(o.at)} · Lösung: ${p.a}` : `Lösung: ${p.a}`;
    }
    const words = p.a.split(' ').length;
    const rowsAt = 0.5 + words * 0.12 + 0.3;
    const html = `
      <div class="emo-reveal-top">${this.category(p)}<span class="emo-small">${puzzleArt(p.e) || esc(p.e)}</span></div>
      <div class="answer words">${this.words(p.a, 0.35)}</div>
      <div class="rr-list" style="--rr-base:${rowsAt.toFixed(2)}s">${rows.join('')}</div>
      ${order.length ? '' : '<div class="note">Keiner hat’s erraten – das Orakel bleibt geheimnisvoll. 🔮</div>'}`;
    const revealDelayMs = order.length ? Math.round((rowsAt + (rows.length - 1) * ROW_STEP + 0.6) * 1000) : 0;
    return { gains: { ...Object.fromEntries(this.players.map((pl) => [pl.id, 0])), ...gains }, html, lines, revealDelayMs };
  }
}
