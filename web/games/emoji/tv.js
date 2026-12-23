// Emoji-Orakel – Emojis auf dem TV, alle raten am Handy. Wer zuerst richtig liegt, kriegt am meisten.
import { puzzleArt } from './art.js';
import { freshPool, topUp } from '../../core/used-store.js';
import { RoundGame, ROW_STEP } from '../kit/rounds.js';
import { resultLines } from '../kit/result-lines.js';
import { PUZZLES, CATEGORIES } from './puzzles.js';
import { matchGuess, FEEDBACK, hintStage, hintPattern, scoreRound, placePoints } from './logic.js';
import { shuffle } from '../../shared/util.js';
import { seasonInfo, seasonPool, silvesterQuota, levelOf } from '../kit/season.js';
import { esc } from '../../tv/dom.js';
import { lowestOf } from '../../core/highlights.js';
import { tentScene, ballSvg, footSvg } from './scene.js';
import { MIX_SHORT } from '../../core/mix.js';
import { SOLO_RECORD } from '../kit/howto.js';

const ROUNDS = [6, 10, 15];
const FINISH_MS = 20_000; // Restzeit nach der ersten richtigen Lösung
const FILTERS = {
  all: null,
  film: ['Film', 'Serie'],
  music: ['Song'],
  saying: ['Sprichwort'],
};

export default {
  id: 'emoji',
  title: 'Emoji-Orakel',
  blurb: 'Film, Song, Sprichwort, Märchen? Entschlüsselt die Emojis – wer zuerst rät, räumt ab.',
  howto: (n) => ({
    goal: n === 1 ? 'Errate, was hinter den Emojis steckt.' : 'Errate als Erster, was hinter den Emojis steckt.',
    play: ['Film, Song, Sprichwort …? Tipp die Lösung ins Handy – so oft du willst, kleine Tippfehler verzeiht das Orakel.', 'Pro Rätsel gibt’s bis zu 60 Sekunden – mit der Zeit deckt das Orakel Buchstaben auf.'],
    points: [n === 1 ? `Richtig gelöst: ${placePoints(1)} Punkte.` : `Richtig: ${placePoints(1)} Punkte für den Ersten, dann ${[2, 3, 4].map(placePoints).join(', ').replace(/, (\d+)$/, ' und $1')}.`],
    special: [n === 1 ? SOLO_RECORD : `Sobald jemand richtig liegt, bleiben den anderen höchstens noch rund ${FINISH_MS / 1000} Sekunden.`, 'Falsche Tipps kosten nichts.'],
  }),
  minPlayers: 1,
  maxPlayers: 4,
  kind: 'quiz', // Spielart auf Karte und Plakat (web/core/game-meta.js)
  duration: { rounds: 'rounds', round: 40 }, // grobe Dauer: je Rätsel: Intro 2,6 s + ca. 30 s Raten (20 s Rest nach der ersten Lösung) + Auflösung 8 s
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

/**
 * Rätselauswahl (auch für Tests): Silvester-Rätsel in der Saison öfter, sonst selten, bei Modus „Aus“ nie.
 * season: true / false oder Stufe 'season' | 'auto' | 'off' (kit/season.js).
 */
export function pickPuzzles(count, cat = 'all', season = false, rng = Math.random, puzzles = PUZZLES) {
  const cats = FILTERS[cat] ?? null;
  if (cats) return shuffle(puzzles.filter((p) => cats.includes(p.c)), rng).slice(0, count);
  const level = levelOf(season);
  const silvester = shuffle(puzzles.filter((p) => p.s), rng);
  const rest = shuffle(puzzles.filter((p) => !p.s), rng);
  const nSil = Math.min(silvester.length, silvesterQuota(level, Math.min(4, Math.ceil(count / 3)), 0.25, rng));
  return shuffle([...silvester.slice(0, nSil), ...rest.slice(0, count - nSil)], rng);
}

class EmojiTv extends RoundGame {
  constructor(ctx) {
    // Eigene Verkürzung (FINISH_MS nach der ersten Lösung) statt der Nachzügler-Bremse des Gerüsts
    super(ctx, { title: 'Emoji-Orakel', answerMs: 60_000, revealMs: 8000, className: 'emoji', used: 'emoji', usedKey: (p) => p.e, finishMs: 0 });
    this.count = ROUNDS.includes(ctx.options.rounds) || ctx.options.rounds === MIX_SHORT.emoji.rounds ? ctx.options.rounds : 10; // Party-Mix „Kurz“: weniger
    this.cat = ctx.options.cat in FILTERS ? ctx.options.cat : 'all';
    this.stage = 0;
  }

  buildRounds() {
    const cats = FILTERS[this.cat] ?? null;
    const info = seasonInfo(this.ctx);
    const all = seasonPool(PUZZLES, info); // Modus „Aus“: ohne Silvester; Weihnachten nur in Saison/Dezember
    const base = cats ? all.filter((p) => cats.includes(p.c)) : all;
    const fresh = freshPool('emoji', base, (p) => p.e, this.count);
    return topUp(pickPuzzles(this.count, this.cat, info.level, Math.random, fresh), this.count, fresh, base);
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

  sceneHtml() {
    return tentScene();
  }

  /** Kategorie als Messingschild (ohne Emoji – die sind hier Inhalt, nicht Deko). */
  category(p) {
    const c = CATEGORIES[p.c] ?? { label: p.c };
    return `<span class="emo-cat">${esc(c.label)}</span>`;
  }

  introHtml(p) {
    return `<div class="sub">${p.s ? 'Silvester-Rätsel' : 'Was steckt hinter den Emojis?'}</div>${this.category(p)}`;
  }

  hintHtml(p) {
    if (this.stage === 0) return '<div class="emo-hint wait">Das Orakel verrät gleich mehr …</div>';
    const words = hintPattern(p.a, this.stage)
      .map((w) => `<span class="w">${w.map((c) => (c.sep ? `<span class="sep">${esc(c.ch)}</span>` : `<span class="l ${c.shown ? 'on' : ''}">${c.shown ? esc(c.ch) : ''}</span>`)).join('')}</span>`)
      .join('');
    const long = p.a.length > 26 ? 'long' : '';
    return `<div class="emo-hint ${long}">${words}</div>`;
  }

  /** Emoji in der Kugel: Größe und Zeilen nach Anzahl (2–6), damit alles im Glas bleibt. */
  emojiHtml(p) {
    const art = puzzleArt(p.e);
    const n = art ? (art.match(/role="img"/g) ?? []).length : Array.from(p.e).length;
    return `<div class="emo-big n${Math.max(2, Math.min(6, n))}">${art || esc(p.e)}</div>`;
  }

  promptHtml(p) {
    return `<div class="emo-q" data-solution="${esc(p.a)}">
      ${this.hintHtml(p)}
      <div class="emo-ball">${ballSvg()}${this.emojiHtml(p)}</div>
      <div class="emo-stand">${footSvg()}${this.category(p)}</div>
    </div>`;
  }

  /** Fehlversuche als durchgestrichene Kugeln statt „2× daneben“. */
  statusMark(id) {
    const a = this.answers[id];
    if (!a || a.final || !this.ctx.isConnected(id)) return null;
    const balls = '<i></i>'.repeat(Math.min(3, a.tries));
    return `<span class="tries emo-tries">${balls}${a.tries > 3 ? '+' : ''} daneben</span>`;
  }

  /** Rampe in der Auflösung: Platz (die Zeit steht auf der Karte). */
  revealMark(id) {
    const o = this.lastOrder?.find((x) => x.id === id);
    if (o) return `<span class="won">${o.place}. Platz</span>`;
    const a = this.answers[id];
    return `<span class="none">${a ? 'nicht erraten' : 'kein Versuch'}</span>`;
  }

  inputView(p) {
    const c = CATEGORIES[p.c];
    return { view: 'kit.text', puzzle: p.e, prompt: `${c?.label ?? p.c}`, placeholder: 'Deine Lösung', multi: true, maxLength: 80 };
  }

  highlights() {
    const f = this.fastest ?? {};
    return lowestOf(f).map((id) => ({
      id,
      icon: 'bolt',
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
    this.lastOrder = order;
    if (this.fastest == null) this.fastest = {};
    for (const o of order) this.fastest[o.id] = Math.min(this.fastest[o.id] ?? Infinity, o.at);
    const sec = (ms) => `${(ms / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} s`;
    const rows = order.map((o) => this.resultRow(o.id, `nach ${sec(o.at)}${o.tries > 1 ? ` · ${o.tries}×` : ''}`, o.points));
    const missed = this.players.filter((pl) => !order.some((o) => o.id === pl.id));
    for (const pl of missed) {
      const a = answers[pl.id];
      rows.push(this.resultRow(pl.id, `<span class="muted">${a ? `${a.tries}× daneben` : 'kein Versuch'}</span>`, 0));
    }
    const lines = {};
    for (const pl of this.players) {
      const o = order.find((x) => x.id === pl.id);
      lines[pl.id] = resultLines([['Lösung', p.a], o && ['Dein Platz', `${o.place}. nach ${sec(o.at)}`]]);
    }
    const words = p.a.split(' ').length;
    const rowsAt = 0.5 + words * 0.12 + 0.3;
    const html = `
      <div class="emo-reveal-top"><div class="emo-ball small">${footSvg()}${ballSvg()}${this.emojiHtml(p)}</div>${this.category(p)}</div>
      <div class="answer words${p.a.length > 22 ? ' long' : ''}">${this.words(p.a, 0.35)}</div>
      ${order.length ? `<div class="rr-list emo-rows" style="--rr-base:${rowsAt.toFixed(2)}s">${rows.join('')}</div>` : '<div class="note emo-none">Keiner hat’s erraten – das Orakel bleibt geheimnisvoll.</div>'}`;
    const revealDelayMs = order.length ? Math.round((rowsAt + (rows.length - 1) * ROW_STEP + 0.6) * 1000) : 0;
    return { gains: { ...Object.fromEntries(this.players.map((pl) => [pl.id, 0])), ...gains }, html, lines, revealDelayMs };
  }
}
