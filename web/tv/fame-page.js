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
    this.page = 0; // 0 = Gemeinsam, 1 = Allein-Rekorde (FAME_PAGES)
    this.flipTimer = null;
    this.view = null; // zuletzt gezeichnet: { screen, room, games }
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
   * Seite zeichnen. room: Anwesende werden mit Avatar hervorgehoben; games: [{id,title,icon,minPlayers}].
   * Zwei Seiten: „Gemeinsam“ (Abendsiege, Rekorde je Spiel) und „Allein-Rekorde“. Wer die Halle neu öffnet, landet
   * auf Seite 1; ein erneutes Zeichnen bei offener Halle (Abgleich) bleibt auf der Seite. Blättern: flip().
   */
  render(screen, { room, games }) {
    if (!screen.querySelector('.fame')) this.page = 0; // frisch geöffnet
    this.view = { screen, room, games };
    this.draw();
  }

  /** Ruhmeshalle offen am Bildschirm? */
  get showing() {
    return !!this.view?.screen?.querySelector?.('.fame');
  }

  /** Blättern (dir = +1 / -1, ringsum). Liefert true, wenn die Halle offen war. */
  flip(dir = 1) {
    if (!this.showing) return false;
    const n = FAME_PAGES.length;
    this.page = (((this.page ?? 0) + dir) % n + n) % n;
    clearTimeout(this.flipTimer);
    this.flipTimer = null;
    this.draw();
    return true;
  }

  /** Von selbst weiterblättern – aber nur, wenn auf der anderen Seite etwas steht (keine Fahrt zu leeren Seiten). */
  armFlip(otherHasContent) {
    if (this.flipTimer || !otherHasContent) return;
    this.flipTimer = setTimeout(() => {
      this.flipTimer = null;
      if (this.showing) this.flip(1);
    }, FLIP_MS);
    this.flipTimer.unref?.();
  }

  draw() {
    const { screen, room, games } = this.view;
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
    const empty = !top.length && !solos.length;
    const page = FAME_PAGES[this.page ?? 0] ?? FAME_PAGES[0];
    const row = (p, i) => {
      const live = here.get(p.key);
      const pic = live ? avatarHtml(live, 76) : `<span class="fame-ini">${esc(p.name[0]?.toUpperCase() ?? '?')}</span>`;
      const tt = (tl.get(p.key) ?? []).slice(0, 2).map((t) => `<span class="fame-title">${esc(t.title)}</span>`).join('');
      const aw = awardCount(p);
      // Nullwerte fallen weg (kein „0 Siege“) – Spiele und Abende hat jeder hier mindestens einmal
      return `<li class="${live ? 'here' : ''}" style="${live ? `--pc:${live.color}` : ''}">
        <span class="fame-rank">${i + 1}</span>${pic}
        <div class="fame-who"><b${[...p.name].length > 9 ? ' class="long"' : ''}>${esc(p.name)}</b><div class="fame-titles">${tt || (live ? '<span class="fame-title soft">heute dabei</span>' : '')}</div></div>
        <div class="fame-nums">
          ${p.wins ? `<span><b>${p.wins}</b>${p.wins === 1 ? 'Sieg' : 'Siege'}</span>` : ''}
          <span><b>${p.games}</b>${p.games === 1 ? 'Spiel' : 'Spiele'}</span>
          <span><b>${p.evenings}</b>${p.evenings === 1 ? 'Abend' : 'Abende'}</span>
          ${p.mixWins ? `<span><b>${p.mixWins}</b>Mix</span>` : ''}
          ${aw ? `<span><b>${aw}</b>Orden</span>` : ''}
        </div></li>`;
    };
    const tile = (m) => {
      const g = titleOf.get(m.game);
      // Rekord: große Zahl mit Einheit, der Name daneben – der Name kürzt nie, eng wird es nur für die Einheit
      const v = m.record ? splitLabel(m.record.label, m.record.value) : null;
      // Einheit voll und als Kurzform: die zweispaltigen (engen) Kacheln zeigen „Pkt.“/„Schl.“ statt „Punk…“ (tv.css)
      const short = v ? shortUnit(v.unit) : '';
      const unit = !v?.unit ? '' : short === v.unit ? ` <span class="fr-unit">${esc(v.unit)}</span>`
        : ` <span class="fr-unit"><span class="fu-full">${esc(v.unit)}</span><span class="fu-short">${esc(short)}</span></span>`;
      const rec = v ? `<div class="fame-rec"><span class="fr-val"><b class="fr-num">${esc(v.num)}</b>${unit}</span><span class="fr-name">${esc(m.record.name)}</span></div>` : '';
      return `<div class="fame-tile ${here.has(m.key) ? 'here' : ''}" style="--g:var(--g-${esc(m.game)}, var(--accent))">${badge(m.game)}
        <div><div class="fame-game">${esc(g?.title ?? m.game)}</div>
        ${m.name ? `<div class="fame-master">${icon('crown')} <span class="fm-name">${esc(m.name)}</span> <small>${m.wins} ${m.wins === 1 ? 'Sieg' : 'Siege'}</small></div>` : ''}${rec}</div></div>`;
    };
    // Solo-Rekord als Tabellenzeile: Spiel (abweichende Einstellung darunter), große Zahl mit Einheit, Halter, Datum
    const soloRow = (r) => {
      const g = titleOf.get(r.game);
      const cond = r.key === `${defaultKeys[r.game]}|solo` ? '' : soloCondition(g, r.key);
      const when = r.at ? new Date(r.at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '';
      const v = splitLabel(r.label, r.value);
      return `<tr style="--g:var(--g-${esc(r.game)}, var(--accent))">
        <td class="fs-game">${esc(g?.title ?? r.game)}${cond ? `<small class="fs-cond">${esc(cond)}</small>` : ''}</td>
        <td class="fs-val"><b>${esc(v.num)}</b>${v.unit ? ` <span>${esc(v.unit)}</span>` : ''}</td>
        <td class="fs-who${[...(r.name || '')].length > 16 ? ' long' : ''}">${r.name ? esc(r.name) : '<i>früherer Rekord</i>'}</td>
        <td class="fs-when">${esc(when)}</td></tr>`;
    };
    const soloGames = games.filter((g) => g.minPlayers === 1).map((g) => g.title);
    const sharedPage = () => `<div class="fame-cols">
        <div class="fame-left">${top.length
          ? `<div class="fame-board paper lined"><span class="pin"></span><h2>Abendsiege</h2><ol class="fame-list">${top.map(row).join('')}</ol></div>`
          : '<div class="fame-none-box"><h2>Abendsiege</h2><p class="fame-none">Noch kein gemeinsames Spiel. Wer zu zweit oder mehr gewinnt, steht hier.</p></div>'}</div>
        <div class="fame-masters"><h2>Rekorde je Spiel</h2>
          ${tiles.length ? `<div class="fame-tiles${tiles.length >= 7 ? ' many' : ''}">${tiles.map(tile).join('')}</div>` : '<p class="fame-none">Noch kein Spiel gewonnen. Der erste Sieg kommt sofort an die Wand.</p>'}</div>
      </div>`;
    const soloPage = () => (solos.length
      ? `<div class="fame-solo-page"><div class="fame-solo paper"><span class="tape top"></span><h2>${icon('target')} Allein-Rekorde</h2><table class="fame-solo-list"><tbody>${solos.map(soloRow).join('')}</tbody></table></div></div>`
      : `<div class="fame-solo-page"><div class="fame-none-box"><h2>${icon('target')} Allein-Rekorde</h2><p class="fame-none">Noch kein Bestwert allein. Wer ${soloGames.length ? `${esc(soloGames.slice(0, 3).join(', '))} oder ein anderes Spiel` : 'ein Spiel'} allein spielt, stellt hier seinen Rekord auf.</p></div></div>`);
    const nav = FAME_PAGES.map((p, i) => `<span class="fn-tab${p.id === page.id ? ' on' : ''}"${p.id === page.id ? ' aria-current="page"' : ''}>${esc(p.title)}</span>`).join('');
    screen.innerHTML = `<section class="fame fame-p-${page.id}">
      <header class="fame-head">${icon('trophy', { cls: 'fh-ic' })}<h1>Ruhmeshalle</h1>
        <p>${empty ? 'Hier landen alle Siege, Orden und Rekorde – über alle Abende hinweg.' : `Seit ${esc(since)} · ${d.games} ${d.games === 1 ? 'Spiel' : 'Spiele'} · ${this.size} ${this.size === 1 ? 'Name' : 'Namen'}`}
        <span class="fame-keep">Bleibt über alle Abende – Bilder und Sprüche sind nur Andenken für heute.</span></p></header>
      ${empty ? `<div class="fame-empty">${icon('trophy', { cls: 'fe-ic' })}<h2>Noch ist die Halle leer</h2><p>Spielt eine Runde – der erste Sieg kommt sofort an die Wand.</p></div>`
        : page.id === 'solo' ? soloPage() : sharedPage()}
      <footer class="fame-foot">${empty ? '<span class="fn-hint">Schließen: Spielleitung am Handy oder OK auf der Fernbedienung.</span>'
        : `<nav class="fame-nav" aria-label="Seiten der Ruhmeshalle">${nav}</nav><span class="fn-page">Seite ${(this.page ?? 0) + 1} / ${FAME_PAGES.length}</span>
        <span class="fn-hint">◀ ▶ blättern · OK oder Spielleitung am Handy schließt</span>`}</footer>
    </section>`;
    fitSolo(screen.querySelector('.fame-solo'));
    fitTiles(screen.querySelector('.fame-tiles'));
    fitBoard(screen.querySelector('.fame-board'));
    if (!empty) this.armFlip(page.id === 'solo' ? top.length > 0 || tiles.length > 0 : solos.length > 0);
  }
}

/** Seiten der Ruhmeshalle in dieser Reihenfolge. */
export const FAME_PAGES = [{ id: 'shared', title: 'Gemeinsam' }, { id: 'solo', title: 'Allein-Rekorde' }];
/** Nach so langer Ruhe blättert die Halle von selbst weiter (wer keine Fernbedienung hat, sieht trotzdem beide Seiten). */
export const FLIP_MS = 15_000;


/** Verständliche Kurzformen der Einheiten für enge Kacheln; Unbekanntes bleibt ausgeschrieben. */
const SHORT_UNITS = { Punkt: 'Pkt.', Punkte: 'Pkt.', Schlag: 'Schl.', Schläge: 'Schl.', Sekunde: 'Sek.', Sekunden: 'Sek.' };
export const shortUnit = (unit) => SHORT_UNITS[String(unit ?? '').trim()] ?? String(unit ?? '').trim();

/**
 * Rekordtext in große Zahl und Einheit teilen: „23 Schläge“ → {num: '23', unit: 'Schläge'}, „1.234 Punkte“ bleibt
 * „1.234“. Ohne Zahl am Anfang steht der ganze Text als Zahl da (nichts geht verloren).
 */
export function splitLabel(label, value) {
  const text = String(label ?? '').trim() || String(value ?? '');
  const m = /^([-−+]?\d[\d.,'\u202f\u00a0]*)\s*(.*)$/.exec(text);
  return m ? { num: m[1].trim(), unit: m[2].trim() } : { num: text, unit: '' };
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
 * Solo-Rubrik einpassen: höchstens so hoch wie ihre Seite; was nicht passt, zählt die letzte Zeile („… und 2 weitere
 * Solo-Rekorde“) – wie bei den Abendsiegen, nie still abgeschnitten.
 */
export function fitSolo(card) {
  const col = card?.parentElement;
  if (!col?.clientHeight) return; // ohne Layout (Tests ohne DOM-Maße) nichts tun
  const body = card.querySelector('.fame-solo-list tbody');
  const limit = col.clientHeight;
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

/** Rekord-Kacheln: passen sie einspaltig nicht über die Fußzeile, rücken sie knapper zweispaltig zusammen. */
export function fitTiles(box) {
  const col = box?.parentElement;
  if (!col?.clientHeight || box.classList.contains('many')) return; // ohne Layout (Tests ohne DOM-Maße) nichts tun
  if (col.scrollHeight > col.clientHeight + 1) box.classList.add('many');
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
