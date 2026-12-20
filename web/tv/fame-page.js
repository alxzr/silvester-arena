// Ruhmeshalle am TV: Speichern im localStorage und die Seite „Ruhmeshalle“ (Logik: fame.js).
import {
  FAME_KEY, parseFame, serializeFame, emptyFame, recordGame, recordMixWin, recordReaction,
  leaderboard, masters, titles, normName, awardCount, optionsKey,
} from './fame.js';
import { avatarHtml } from './avatar.js';
import { badge } from '../shared/art.js';
import { icon } from '../shared/icons.js';
import { esc } from './dom.js';

const SAVE_DELAY_MS = 4000; // Reaktionen nur gebündelt speichern

export class FameHall {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.saveTimer = null;
    this.load();
  }

  load() {
    let raw = null;
    try { raw = this.storage?.getItem(FAME_KEY) ?? null; } catch { /* gesperrt */ }
    this.data = parseFame(raw);
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (this.data.readOnly) return;
    try { this.storage?.setItem(FAME_KEY, serializeFame(this.data)); } catch { /* voll/gesperrt – bleibt im Speicher */ }
  }

  saveSoon() {
    if (!this.saveTimer) this.saveTimer = setTimeout(() => this.save(), SAVE_DELAY_MS);
  }

  /** Beendetes Spiel eintragen; liefert Neuigkeiten für einen Toast. */
  recordGame(res) {
    const news = recordGame(this.data, res);
    this.save();
    return news;
  }

  recordMixWin(names) {
    const news = recordMixWin(this.data, names);
    this.save();
    return news;
  }

  recordReaction(from, to) {
    recordReaction(this.data, from, to);
    this.saveSoon();
  }

  reset() {
    this.data = emptyFame();
    try { this.storage?.removeItem(FAME_KEY); } catch { /* egal */ }
    this.save();
  }

  get size() {
    return this.data.players.filter((p) => p.games > 0).length;
  }

  /**
   * Seite zeichnen. room: Anwesende werden mit Avatar hervorgehoben; games: [{id,title,icon}].
   */
  render(screen, { room, games }) {
    const d = this.data;
    const here = new Map(room.players.map((p) => [normName(p.name), p]));
    const top = leaderboard(d, 8);
    const tl = titles(d);
    const titleOf = new Map(games.map((g) => [g.id, g]));
    const tiles = masters(d, games.map((g) => g.id), Object.fromEntries(games.map((g) => [g.id, `${g.id}|${optionsKey(g)}`])));
    const since = d.since ? new Date(d.since).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    const row = (p, i) => {
      const live = here.get(p.key);
      const pic = live ? avatarHtml(live, 76) : `<span class="fame-ini">${esc(p.name[0]?.toUpperCase() ?? '?')}</span>`;
      const tt = (tl.get(p.key) ?? []).slice(0, 2).map((t) => `<span class="fame-title">${esc(t.title)}</span>`).join('');
      const aw = awardCount(p);
      return `<li class="${live ? 'here' : ''}" style="${live ? `--pc:${live.color}` : ''}">
        <span class="fame-rank">${i + 1}</span>${pic}
        <div class="fame-who"><b>${esc(p.name)}</b><div class="fame-titles">${tt || (live ? '<span class="fame-title soft">heute dabei</span>' : '')}</div></div>
        <div class="fame-nums">
          <span><b>${p.wins}</b>${p.wins === 1 ? 'Sieg' : 'Siege'}</span>
          <span><b>${p.games}</b>${p.games === 1 ? 'Spiel' : 'Spiele'}</span>
          <span><b>${p.evenings}</b>${p.evenings === 1 ? 'Abend' : 'Abende'}</span>
          ${p.mixWins ? `<span><b>${p.mixWins}</b>Mix</span>` : ''}
          ${aw ? `<span><b>${aw}</b>Orden</span>` : ''}
        </div></li>`;
    };
    const tile = (m) => {
      const g = titleOf.get(m.game);
      const rec = m.record ? `<div class="fame-rec">Rekord ${esc(m.record.label || String(m.record.value))} · ${esc(m.record.name)}</div>` : '';
      return `<div class="fame-tile ${here.has(m.key) ? 'here' : ''}" style="--g:var(--g-${esc(m.game)}, var(--accent))">${badge(m.game)}
        <div><div class="fame-game">${esc(g?.title ?? m.game)}</div>
        ${m.name ? `<div class="fame-master">${icon('crown')} ${esc(m.name)} <small>${m.wins} ${m.wins === 1 ? 'Sieg' : 'Siege'}</small></div>` : ''}${rec}</div></div>`;
    };
    const empty = !top.length;
    screen.innerHTML = `<section class="fame">
      <header class="fame-head">${icon('trophy', { cls: 'fh-ic' })}<h1>Ruhmeshalle</h1>
        <p>${empty ? 'Hier landen alle Siege, Orden und Rekorde – über alle Abende hinweg.' : `Seit ${esc(since)} · ${d.games} ${d.games === 1 ? 'Spiel' : 'Spiele'} · ${this.size} ${this.size === 1 ? 'Name' : 'Namen'}`}</p></header>
      ${empty ? `<div class="fame-empty">${icon('trophy', { cls: 'fe-ic' })}<h2>Noch ist die Halle leer</h2><p>Spielt eine Runde – der erste Sieg kommt sofort an die Wand.</p></div>` : `
      <div class="fame-cols">
        <div class="fame-board paper lined"><span class="pin"></span><h2>Abendsiege</h2><ol class="fame-list">${top.map(row).join('')}</ol></div>
        <div class="fame-masters"><h2>Rekorde je Spiel</h2>
          ${tiles.length ? `<div class="fame-tiles">${tiles.map(tile).join('')}</div>` : '<p class="fame-none">Noch kein Spiel gewonnen.</p>'}</div>
      </div>`}
      <p class="fame-foot">Schließen: Spielleitung am Handy oder OK auf der Fernbedienung.</p>
    </section>`;
  }
}
