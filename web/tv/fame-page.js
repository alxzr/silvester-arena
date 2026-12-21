// Ruhmeshalle am TV: Speichern im localStorage und die Seite „Ruhmeshalle“ (Logik: fame.js).
import {
  FAME_KEY, parseFame, serializeFame, emptyFame, recordGame, recordMixWin, recordReaction,
  leaderboard, masters, titles, normName, awardCount, optionsKey,
  recordSolo, soloLines, soloBoard, importSolo,
} from './fame.js';
import { avatarHtml } from './avatar.js';
import { badge } from '../shared/art.js';
import { icon } from '../shared/icons.js';
import { esc } from './dom.js';

const SAVE_DELAY_MS = 4000; // Reaktionen nur gebündelt speichern
/** Eigener Korkenknall-Bestwert bis 3.1 (je Spielzeit, nur eine Zahl) – wird beim Laden in die Solo-Rekorde übernommen. */
const KORK_LEGACY = /^silvester-arena\.kork\.best\.(\d{1,4})$/;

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
    this.lastSolo = null;
    this.adoptKorkBest();
  }

  /** Alte Korkenknall-Bestwerte übernehmen und erst nach erfolgreichem Speichern löschen (nichts geht verloren). */
  adoptKorkBest() {
    const found = [];
    try {
      for (let i = 0; i < (this.storage?.length ?? 0); i++) {
        const m = KORK_LEGACY.exec(this.storage.key(i) ?? '');
        if (m) found.push({ key: m[0], time: m[1], value: Math.floor(Number(this.storage.getItem(m[0]))) });
      }
    } catch { return; }
    if (!found.length || this.data.readOnly) return;
    for (const f of found) importSolo(this.data, { game: 'kork', optsKey: `time=${f.time}`, value: f.value, label: `${f.value} ${f.value === 1 ? 'Punkt' : 'Punkte'}` });
    if (!this.save()) return;
    try { for (const f of found) this.storage.removeItem(f.key); } catch { /* bleibt liegen, wird beim nächsten Start erneut (folgenlos) übernommen */ }
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (this.data.readOnly || !this.storage) return false;
    try {
      this.storage.setItem(FAME_KEY, serializeFame(this.data));
      return true;
    } catch { return false; /* voll/gesperrt – bleibt im Speicher */ }
  }

  saveSoon() {
    if (!this.saveTimer) this.saveTimer = setTimeout(() => this.save(), SAVE_DELAY_MS);
  }

  /**
   * Beendetes Spiel eintragen; liefert Neuigkeiten für einen Toast. Eine Solo-Partie wird zusätzlich gegen den
   * Solo-Rekord gehalten – die Texte fürs Ergebnisbild liegen danach in `soloResult` (sonst null).
   */
  recordGame(res) {
    this.lastSolo = null; // wirft recordSolo, bleibt kein Text einer früheren Partie stehen
    this.lastSolo = soloLines(recordSolo(this.data, res));
    const news = recordGame(this.data, res);
    this.save();
    return news;
  }

  /** Solo-Texte der zuletzt eingetragenen Partie ({status, title, line}) oder null. */
  get soloResult() {
    return this.lastSolo;
  }

  /**
   * Solo-Zettel fürs Handy eines Platzes: nur für den, der allein gespielt hat (einziger Eintrag in `results`).
   * Wer währenddessen beigetreten ist oder zuschaut, bekommt null – sonst stünde dort „Dein Rekord“ eines anderen.
   */
  soloFor(seat, results) {
    return this.lastSolo && results?.length === 1 && results[0].id === seat ? this.lastSolo : null;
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
    this.lastSolo = null;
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
    const defaultKeys = Object.fromEntries(games.map((g) => [g.id, `${g.id}|${optionsKey(g)}`]));
    const tiles = masters(d, games.map((g) => g.id), defaultKeys);
    // neueste zuerst: wird die Rubrik gekürzt, bleiben die frischesten Rekorde stehen
    const solos = soloBoard(d, games.map((g) => g.id), defaultKeys).sort((a, b) => b.at - a.at);
    const since = d.since ? new Date(d.since).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    const row = (p, i) => {
      const live = here.get(p.key);
      const pic = live ? avatarHtml(live, 76) : `<span class="fame-ini">${esc(p.name[0]?.toUpperCase() ?? '?')}</span>`;
      const tt = (tl.get(p.key) ?? []).slice(0, 2).map((t) => `<span class="fame-title">${esc(t.title)}</span>`).join('');
      const aw = awardCount(p);
      return `<li class="${live ? 'here' : ''}" style="${live ? `--pc:${live.color}` : ''}">
        <span class="fame-rank">${i + 1}</span>${pic}
        <div class="fame-who"><b${[...p.name].length > 9 ? ' class="long"' : ''}>${esc(p.name)}</b><div class="fame-titles">${tt || (live ? '<span class="fame-title soft">heute dabei</span>' : '')}</div></div>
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
      // Der Name kürzt nie – wird es eng, bekommt nur der Wert ein „…“
      const rec = m.record ? `<div class="fame-rec"><span class="fr-val"><span class="fr-word">Rekord </span>${esc(m.record.label || String(m.record.value))}</span><span class="fr-name">&nbsp;· ${esc(m.record.name)}</span></div>` : '';
      return `<div class="fame-tile ${here.has(m.key) ? 'here' : ''}" style="--g:var(--g-${esc(m.game)}, var(--accent))">${badge(m.game)}
        <div><div class="fame-game">${esc(g?.title ?? m.game)}</div>
        ${m.name ? `<div class="fame-master">${icon('crown')} <span class="fm-name">${esc(m.name)}</span> <small>${m.wins} ${m.wins === 1 ? 'Sieg' : 'Siege'}</small></div>` : ''}${rec}</div></div>`;
    };
    // Solo-Rekord als Tabellenzeile: Spiel (abweichende Einstellung darunter), Wert, Halter, Datum – der Name kürzt nie
    const soloRow = (r) => {
      const g = titleOf.get(r.game);
      const cond = r.key === `${defaultKeys[r.game]}|solo` ? '' : soloCondition(g, r.key);
      const when = r.at ? new Date(r.at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '';
      return `<tr style="--g:var(--g-${esc(r.game)}, var(--accent))">
        <td class="fs-game">${esc(g?.title ?? r.game)}${cond ? `<small class="fs-cond">${esc(cond)}</small>` : ''}</td>
        <td class="fs-val">${esc(r.label || String(r.value))}</td>
        <td class="fs-who${[...(r.name || '')].length > 16 ? ' long' : ''}">${r.name ? esc(r.name) : '<i>früherer Rekord</i>'}</td>
        <td class="fs-when">${esc(when)}</td></tr>`;
    };
    const soloCard = solos.length
      ? `<div class="fame-solo paper"><span class="tape top"></span><h2>${icon('target')} Allein-Rekorde</h2><table class="fame-solo-list"><tbody>${solos.map(soloRow).join('')}</tbody></table></div>`
      : '';
    const empty = !top.length;
    screen.innerHTML = `<section class="fame">
      <header class="fame-head">${icon('trophy', { cls: 'fh-ic' })}<h1>Ruhmeshalle</h1>
        <p>${empty ? 'Hier landen alle Siege, Orden und Rekorde – über alle Abende hinweg.' : `Seit ${esc(since)} · ${d.games} ${d.games === 1 ? 'Spiel' : 'Spiele'} · ${this.size} ${this.size === 1 ? 'Name' : 'Namen'}`}</p></header>
      ${empty ? `<div class="fame-empty">${icon('trophy', { cls: 'fe-ic' })}<h2>Noch ist die Halle leer</h2><p>Spielt eine Runde – der erste Sieg kommt sofort an die Wand.</p></div>` : `
      <div class="fame-cols">
        <div class="fame-left"><div class="fame-board paper lined"><span class="pin"></span><h2>Abendsiege</h2><ol class="fame-list">${top.map(row).join('')}</ol></div>${soloCard}</div>
        <div class="fame-masters"><h2>Rekorde je Spiel</h2>
          ${tiles.length ? `<div class="fame-tiles${tiles.length >= 7 ? ' many' : ''}">${tiles.map(tile).join('')}</div>` : '<p class="fame-none">Noch kein Spiel gewonnen.</p>'}</div>
      </div>`}
      <p class="fame-foot">Schließen: Spielleitung am Handy oder OK auf der Fernbedienung.</p>
    </section>`;
    fitSolo(screen.querySelector('.fame-solo'));
    fitBoard(screen.querySelector('.fame-board'));
  }
}

/** Abweichende Einstellungen eines Solo-Rekords als Kurztext („12 Bahnen · Knifflig“) – Standardwerte fallen weg. */
export function soloCondition(def, key) {
  const raw = String(key).split('|')[1] ?? '';
  const parts = [];
  for (const pair of raw ? raw.split('&') : []) {
    const [k, v] = pair.split('=');
    const o = def?.options?.find((x) => x.key === k);
    if (!o || String(o.default) === v) continue;
    const c = o.choices?.find((x) => String(x.value) === v);
    // „12 Bahnen“, „Knifflig“, „90 s“ – Zahl ohne Beschriftung bekommt den Optionsnamen dazu
    const label = c ? String(c.label).replace(/\s*\(.*\)$/, '') : v;
    parts.push(/^\d+$/.test(label) ? `${label} ${o.label}` : label);
  }
  return parts.join(' · ');
}

/**
 * Solo-Rubrik einpassen: höchstens 30 % der linken Spalte (die Abendsiege haben Vorrang); was nicht passt, zählt
 * die letzte Zeile („… und 2 weitere Solo-Rekorde“) – wie bei den Abendsiegen, nie still abgeschnitten.
 */
export function fitSolo(card) {
  const col = card?.parentElement;
  if (!col?.clientHeight) return; // ohne Layout (Tests ohne DOM-Maße) nichts tun
  const body = card.querySelector('.fame-solo-list tbody');
  const limit = col.clientHeight * 0.3;
  const over = () => card.getBoundingClientRect().height > limit + 1;
  if (!body || !over()) return;
  const more = document.createElement('tr');
  more.className = 'fame-more';
  more.innerHTML = '<td colspan="4"></td>';
  body.append(more);
  let hidden = 0;
  do {
    more.previousElementSibling.remove();
    hidden += 1;
    more.firstChild.textContent = hidden === 1 ? '… und 1 weiterer Solo-Rekord' : `… und ${hidden} weitere Solo-Rekorde`;
  } while (over() && body.children.length > 2);
}

/**
 * Abendsiege einpassen: Spaßtitel, die nicht ganz in ihre Zeile passen, fallen von hinten weg (nie ein halbes Wort);
 * passt die Liste nicht ganz aufs Blatt, sagt die letzte Zeile, wie viele Namen noch fehlen – statt still abzuschneiden.
 */
export function fitBoard(board) {
  if (!board?.clientHeight) return; // ohne Layout (Tests ohne DOM-Maße) nichts tun
  for (const box of board.querySelectorAll('.fame-titles')) {
    while (box.lastElementChild && box.scrollWidth > box.clientWidth + 1) box.lastElementChild.remove();
  }
  const list = board.querySelector('.fame-list');
  const over = () => board.scrollHeight > board.clientHeight + 1;
  if (!list || !over()) return;
  const more = document.createElement('li');
  more.className = 'fame-more';
  list.append(more);
  let hidden = 0;
  do {
    more.previousElementSibling.remove();
    hidden += 1;
    more.textContent = hidden === 1 ? '… und 1 weiterer Name' : `… und ${hidden} weitere Namen`;
  } while (over() && list.children.length > 2);
}
