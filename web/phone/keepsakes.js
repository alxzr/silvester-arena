// Andenken am Handy: Bilder (Malen & Raten) und Sprüche (Bleigießen, Stadt, Land, Knall) des Abends ansehen,
// speichern und teilen. Einstieg „Andenken“ in Lobby, Ergebnis und Aussetz-Karte – nur, wenn es etwas gibt.
//
// Die Seite läuft über http:// im Heimnetz: navigator.share und navigator.clipboard fehlen dort meist. Darum hat
// jeder Weg einen Rückfall: Bild → Download-Link (<a download>), auf iOS zusätzlich „lange drücken → Sichern“;
// Text → Zwischenablage per execCommand('copy'), notfalls ein markiertes Textfeld zum Selbstkopieren.
// Protokoll (PROTOCOL.md): `keepsakes` → Übersicht ohne Bilddaten, `keepsakePic {id, epoch}` → ein Bild (nacheinander).
import { esc, h } from './ui.js';
import { backCloses } from './backnav.js';
import { icon } from '../shared/icons.js';
import { quoteText, quoteContext, GAME_TITLES } from '../core/keepsakes.js';

/** Hier gibt es den Einstieg (im Spiel fehlt er – die Andenken stören kein laufendes Spiel). */
const ENTRY_VIEWS = ['lobby', 'results', 'away', 'finale'];
const IN_FLIGHT = 2; // so viele Bilder gleichzeitig anfragen
/** Bleibt eine Antwort so lange aus, gilt die Anfrage als verloren (Socket gewechselt, Puffer voll, TV-Drossel). */
export const RETRY_MS = 6000;
/** So oft je Bild bzw. Übersicht fragen, bevor „kam nicht an – nochmal“ erscheint (deckt die 10-s-Drossel am TV ab). */
export const MAX_TRIES = 3;

export const isIos = (nav = typeof navigator === 'undefined' ? {} : navigator) =>
  /iP(hone|ad|od)/.test(nav.userAgent || '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);

/** Einmal erklärt, wie lange die Andenken bleiben (Bilder nur im Speicher des TV, Sprüche bis zur neuen Wertung). */
export const NOTE_SHORT = 'Nur für diesen Abend – Lieblingsstücke jetzt sichern';

/** „3 Bilder, 5 Sprüche“ */
export function countLabel(c) {
  const parts = [];
  if (c?.pics) parts.push(`${c.pics} ${c.pics === 1 ? 'Bild' : 'Bilder'}`);
  if (c?.quotes) parts.push(`${c.quotes} ${c.quotes === 1 ? 'Spruch' : 'Sprüche'}`);
  return parts.join(', ');
}

/** Dateiname fürs Bild: „andenken-schneemann-anna.jpg“ (nur einfache Zeichen). */
export function fileName(pic) {
  const slug = (s) => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
  return `${['andenken', slug(pic.word), slug(pic.name)].filter(Boolean).join('-')}.jpg`;
}

function dataUrlToFile(url, name) {
  const [head, b64] = url.split(',');
  const type = /data:([^;]+)/.exec(head)?.[1] || 'image/jpeg';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type });
}

/** Kann dieses Handy eine Bilddatei teilen? (über http:// fast nie) */
function canShareFile(file) {
  try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [file] })); } catch { return false; }
}

/** Text in die Zwischenablage: Clipboard-API (nur https/localhost), sonst execCommand('copy'). */
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* weiter mit dem Rückfall */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px'; // 16px: iOS zoomt nicht
  document.body.append(ta);
  let ok = false;
  try {
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length); // iOS
    ok = document.execCommand('copy');
  } catch { ok = false; }
  ta.remove();
  return ok;
}

/** Text teilen (falls möglich), sonst kopieren. Liefert 'shared' | 'copied' | 'manual' | 'cancel'. */
async function shareOrCopy(text) {
  if (navigator.share) {
    try {
      await navigator.share({ text });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancel';
    }
  }
  return (await copyText(text)) ? 'copied' : 'manual';
}

/**
 * Jede Anfrage hat ein Zeitlimit (RETRY_MS) und wird bis zu MAX_TRIES-mal gestellt – eine verlorene Antwort hält
 * das Nachladen nicht auf. Danach „kam nicht an“ mit Knopf zum erneuten Versuch; nach Rückkehr aus dem Hintergrund
 * bzw. Neuverbindung (`resume`) zählen die Versuche von vorn.
 * @param {(msg: object) => void} send  an den TV
 * @param {{ now?: () => number }} [o] Uhr (Tests)
 * @returns {{ row(counts): HTMLElement|null, onMessage(msg): boolean, onView(name, data): void, open(): void, close(): void, resume(): void }}
 */
export function keepsakes(send, { now = () => Date.now() } = {}) {
  let sheet = null; // offenes Blatt
  let detail = null; // offene Detailansicht: { kind: 'pic'|'quote', id, el, opener }
  let tab = 'pics';
  let list = null; // letzte Übersicht vom TV
  let counts = null;
  const cache = new Map(); // `${epoch}:${id}` → data-URL
  const asked = new Map(); // angefragte Bilder (Schlüssel wie cache) → { at, tries }
  const missing = new Set();
  const failed = new Set(); // nach MAX_TRIES ohne Antwort
  let listAsk = null; // offene Anfrage der Übersicht: { at, tries, failed }
  let timer = null;

  const key = (id) => `${list?.epoch}:${id}`;
  const done = (k) => cache.has(k) || missing.has(k);

  /** Nachsehen, sobald die älteste offene Anfrage ihr Zeitlimit erreicht. */
  function arm() {
    clearTimeout(timer);
    timer = null;
    if (!sheet) return;
    // nur noch laufende Anfragen: abgelaufene stellt pump() neu, sobald ein Platz frei ist (kein Dauertakt)
    const t = now();
    const ats = [...asked].filter(([k, a]) => !done(k) && !failed.has(k) && t - a.at < RETRY_MS).map(([, a]) => a.at);
    if (listAsk && !listAsk.failed) ats.push(listAsk.at);
    if (!ats.length) return;
    const wait = Math.max(50, Math.min(...ats) + RETRY_MS - t + 20);
    timer = setTimeout(() => { timer = null; overdue(); }, wait);
  }

  function askList() {
    listAsk = { at: now(), tries: (listAsk?.tries ?? 0) + 1, failed: false };
    send({ type: 'keepsakes' });
    arm();
  }

  /** Zeitlimit erreicht: Übersicht erneut anfragen bzw. aufgeben; Bilder über pump(). */
  function overdue() {
    if (!sheet) return;
    if (listAsk && !listAsk.failed && now() - listAsk.at >= RETRY_MS) {
      if (listAsk.tries < MAX_TRIES) askList();
      else {
        listAsk.failed = true;
        if (!list) showListFailed();
      }
    }
    pump();
    arm();
  }

  function showListFailed() {
    const body = sheet?.querySelector('.ks-body');
    if (!body) return;
    body.innerHTML = '';
    const box = h('<div class="ks-fail"><p class="muted">Der Fernseher antwortet gerade nicht.</p><button class="secondary small ks-retry">Nochmal versuchen</button></div>');
    box.querySelector('.ks-retry').onclick = () => {
      listAsk = null;
      body.innerHTML = '<p class="muted ks-wait">Hole die Andenken vom Fernseher …</p>';
      askList();
    };
    body.append(box);
  }

  /** Zurück aus dem Hintergrund oder neu verbunden: offene Anfragen gelten als verloren, Versuche zählen neu. */
  function resume() {
    if (!sheet) return;
    for (const k of [...asked.keys()]) if (!done(k)) asked.delete(k);
    failed.clear();
    listAsk = null;
    askList();
    if (list) render();
  }

  function row(c) {
    counts = c;
    if (!c || !(c.pics || c.quotes)) return null;
    const btn = h(`<button class="list-row ks-row"><span class="lr-ic">${icon('image')}</span><span class="lr-t"><b>Andenken · ${esc(countLabel(c))}</b><small>${esc(NOTE_SHORT)}</small></span>${icon('chevron')}</button>`);
    btn.onclick = open;
    return btn;
  }

  function open() {
    if (sheet) return;
    tab = counts && !counts.pics && counts.quotes ? 'quotes' : tab;
    const back = h(`<div class="modal-back sheet-back ks-back"><div class="modal card ks-sheet" role="dialog" aria-modal="true" aria-labelledby="ks-title">
      <i class="grip" aria-hidden="true"></i>
      <div class="set-head"><h2 id="ks-title">Andenken</h2><button class="icon-btn set-close ks-close" aria-label="Andenken schließen">${icon('close')}</button></div>
      <p class="ks-note"><b>Nur für diesen Abend</b> – Lieblingsstücke jetzt sichern. Mit „Neue Wertung“ oder einem neuen Abend sind sie weg.</p>
      <div class="seg ks-tabs" role="tablist" aria-label="Andenken">
        <button role="tab" data-tab="pics">Bilder</button><button role="tab" data-tab="quotes">Sprüche des Abends</button>
      </div>
      <div class="ks-body"><p class="muted ks-wait">Hole die Andenken vom Fernseher …</p></div>
    </div></div>`);
    back.querySelector('.ks-close').onclick = close;
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    back.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (detail) closeDetail();
      else close();
    });
    for (const b of back.querySelectorAll('[data-tab]')) b.onclick = () => { if (tab !== b.dataset.tab) closeDetail(); tab = b.dataset.tab; render(); };
    document.body.append(back);
    backCloses(back, close);
    sheet = back;
    syncTabs();
    listAsk = null;
    askList();
  }

  function close() {
    detail = null;
    sheet?.remove();
    sheet = null;
    asked.clear(); // offene Anfragen verfallen – beim nächsten Öffnen neu
    failed.clear();
    listAsk = null;
    clearTimeout(timer);
    timer = null;
  }

  function syncTabs() {
    if (!sheet) return;
    for (const b of sheet.querySelectorAll('[data-tab]')) {
      const on = b.dataset.tab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
      const n = list ? (b.dataset.tab === 'pics' ? list.pics.length : list.quotes.length) : null;
      b.textContent = `${b.dataset.tab === 'pics' ? 'Bilder' : 'Sprüche'}${n != null ? ` (${n})` : ''}`;
    }
  }

  function render() {
    if (!sheet || !list) return;
    syncTabs();
    const body = sheet.querySelector('.ks-body');
    const top = body.scrollTop;
    body.innerHTML = '';
    if (tab === 'pics') renderPics(body);
    else renderQuotes(body);
    body.scrollTop = top;
    // Detail eines inzwischen verschwundenen Andenkens (Abendwertung zurückgesetzt) schließen
    if (detail && !(detail.kind === 'pic' ? list.pics : list.quotes).some((x) => x.id === detail.id)) closeDetail();
  }

  function renderPics(body) {
    if (!list.pics.length) {
      body.append(h('<p class="muted ks-empty">Noch keine Bilder – die kommen aus Malen &amp; Raten.</p>'));
      return;
    }
    const grid = h('<div class="ks-grid"></div>');
    for (const p of list.pics) {
      const fig = h(`<figure class="paper ink ks-pic" data-id="${p.id}">
        <div class="ks-img"><span class="ks-load">Bild kommt …</span></div>
        <figcaption><b>${esc(p.word)}</b><span>von ${esc(p.name)}</span></figcaption>
      </figure>`);
      grid.append(fig);
      const url = cache.get(key(p.id));
      if (url) fillPic(fig, p, url);
      else if (missing.has(key(p.id))) showPicGone(fig);
      else if (failed.has(key(p.id))) showPicFailed(fig, p);
    }
    body.append(grid);
    pump();
  }

  const showPicGone = (fig) => { fig.querySelector('.ks-img').innerHTML = '<span class="ks-load">Bild nicht mehr da</span>'; };

  /** Bild kam nach MAX_TRIES nicht an: Hinweis mit Knopf nur an diesem Bild – ein Tipp fragt genau dieses erneut an. */
  function showPicFailed(fig, p) {
    const box = fig.querySelector('.ks-img');
    box.innerHTML = `<span class="ks-load ks-err">${icon('cross')}Kam nicht an</span><button class="secondary small ks-retry">Erneut versuchen</button>`;
    box.querySelector('.ks-retry').onclick = () => {
      const k = key(p.id);
      failed.delete(k);
      asked.delete(k);
      box.innerHTML = '<span class="ks-load">Bild kommt …</span>';
      pump();
    };
  }

  /** Geladenes Bild in die Kachel: die ganze Zeichnung (nie beschnitten), ein Tipp öffnet die Detailansicht. */
  function fillPic(fig, p, url) {
    const box = fig.querySelector('.ks-img');
    box.innerHTML = '';
    const btn = h(`<button class="ks-open" aria-label="${esc(`${p.word}, gemalt von ${p.name} – groß zeigen und sichern`)}"></button>`);
    const img = new Image();
    img.alt = '';
    img.src = url;
    btn.append(img);
    btn.onclick = () => openDetail({ kind: 'pic', id: p.id }, btn);
    box.append(btn);
  }

  /** Hauptaktion fürs Bild: Teilen mit Datei, wenn das Handy es kann – sonst ein echter Download-Link bzw. Hinweis (iOS). */
  function picActions(acts, p, url) {
    const name = fileName(p);
    let file = null;
    try { file = dataUrlToFile(url, name); } catch { /* kein File (sehr alt) → Download-Link */ }
    if (file && canShareFile(file)) {
      const btn = h(`<button class="pbtn ks-share">${icon('send')}Teilen</button>`);
      btn.onclick = async () => {
        try {
          await navigator.share({ files: [file], title: `${p.word} – gemalt von ${p.name}` });
        } catch (e) {
          if (e?.name !== 'AbortError') btn.replaceWith(downloadLink(url, name)); // Teilen ging doch nicht → Download
        }
      };
      acts.append(btn);
    } else if (isIos()) {
      acts.append(h(`<p class="ks-hint"><b>So sicherst du das Bild:</b> lange aufs Bild drücken, dann „Zu Fotos hinzufügen“.</p>`));
      acts.append(downloadLink(url, name, 'secondary', 'Als Datei sichern'));
    } else acts.append(downloadLink(url, name));
  }

  function downloadLink(url, name, cls = 'pbtn', label = 'Bild sichern') {
    const a = h(`<a class="${cls} ks-save" download="${esc(name)}">${icon('arrow')}${label}</a>`);
    a.href = url;
    return a;
  }

  /**
   * Bilder nacheinander anfragen (höchstens IN_FLIGHT offen) – je Nachricht nur ein Bild. Eine Anfrage ohne Antwort
   * nach RETRY_MS zählt nicht mehr als offen und wird erneut gestellt, nach MAX_TRIES aufgegeben („kam nicht an“).
   */
  function pump() {
    if (!sheet || !list || tab !== 'pics') return;
    const t = now();
    const fresh = (a) => t - a.at < RETRY_MS;
    let open = [...asked].filter(([k, a]) => !done(k) && !failed.has(k) && fresh(a)).length;
    for (const p of list.pics) {
      if (open >= IN_FLIGHT) break;
      const k = key(p.id);
      if (done(k) || failed.has(k)) continue;
      const a = asked.get(k);
      if (a && fresh(a)) continue;
      if (a && a.tries >= MAX_TRIES) {
        failed.add(k);
        const fig = sheet.querySelector(`.ks-pic[data-id="${p.id}"]`);
        if (fig) showPicFailed(fig, p);
        continue;
      }
      asked.set(k, { at: t, tries: (a?.tries ?? 0) + 1 });
      open++;
      send({ type: 'keepsakePic', id: p.id, epoch: list.epoch });
    }
    arm();
  }

  function renderQuotes(body) {
    if (!list.quotes.length) {
      body.append(h('<p class="muted ks-empty">Noch keine Sprüche – die besten Deutungen beim Bleigießen und Antworten mit Lacher bei Stadt, Land, Knall landen hier.</p>'));
      return;
    }
    const all = h(`<button class="secondary small ks-all">Alle kopieren</button>`);
    all.onclick = async () => {
      const text = `Sprüche des Abends\n\n${list.quotes.map(quoteText).join('\n\n')}`;
      report(all, (await copyText(text)) ? 'copied' : 'manual', text, 'Alle kopiert!');
    };
    body.append(all);
    const cards = [];
    for (const q of list.quotes) {
      const card = quoteCard(q);
      const acts = h('<div class="ks-qacts"></div>');
      acts.append(quoteAction(q, 'secondary small'));
      card.append(acts);
      body.append(card);
      cards.push([card, q]);
    }
    // Erst im Blatt messbar: gekürzte Sprüche bekommen ein sichtbares „Mehr“ (ganzer Spruch in der Detailansicht)
    for (const [card, q] of cards) {
      const p = card.querySelector('.ks-qtext');
      if (p.scrollHeight <= p.clientHeight + 1) continue;
      card.classList.add('clamped');
      const more = h(`<button class="ks-more" aria-label="Ganzen Spruch von ${esc(q.by)} zeigen">Mehr ${icon('chevron')}</button>`);
      more.onclick = () => openDetail({ kind: 'quote', id: q.id }, more);
      card.querySelector('.ks-qacts').prepend(more);
    }
  }

  function quoteCard(q) {
    return h(`<blockquote class="paper ink ks-quote g-${esc(q.game)}"><p class="ks-qtext">„${esc(q.text)}“</p>
      <footer><b>${esc(q.by)}</b><span>${esc(quoteContext(q))}</span><small>${esc(GAME_TITLES[q.game] ?? '')}</small></footer></blockquote>`);
  }

  /** Teilen, wo das Handy es kann – sonst „Text kopieren“ (mit Rückfall auf ein markiertes Textfeld). */
  function quoteAction(q, cls) {
    const btn = h(`<button class="${cls} ks-copy">${navigator.share ? `${icon('send')}Teilen` : 'Text kopieren'}</button>`);
    btn.onclick = async () => {
      const text = quoteText(q);
      report(btn, await shareOrCopy(text), text, 'Kopiert!');
    };
    return btn;
  }

  /**
   * Detailansicht über der Liste (die Liste behält darunter ihre Scrollposition): ganzes Bild bzw. ganzer Spruch,
   * „Zurück“ oben erreichbar, darunter die Hauptaktion dieses Handys.
   */
  function openDetail(what, opener) {
    if (!sheet || !list) return;
    closeDetail(false);
    const item = (what.kind === 'pic' ? list.pics : list.quotes).find((x) => x.id === what.id);
    if (!item) return;
    const url = what.kind === 'pic' ? cache.get(key(item.id)) : null;
    if (what.kind === 'pic' && !url) return;
    const label = what.kind === 'pic' ? `${item.word}, gemalt von ${item.name}` : `Spruch von ${item.by}`;
    const el = h(`<div class="ks-detail" role="dialog" aria-modal="true" aria-label="${esc(label)}">
      <div class="ks-dbar"><button class="secondary small ks-detail-close"><span class="flip">${icon('chevron')}</span>Zurück</button></div>
      <div class="ks-dbody"></div></div>`);
    const body = el.querySelector('.ks-dbody');
    if (what.kind === 'pic') {
      const fig = h(`<figure class="paper ink ks-dpic"><div class="ks-dimg"></div><figcaption><b>${esc(item.word)}</b><span>gemalt von ${esc(item.name)}</span></figcaption></figure>`);
      const img = new Image();
      img.alt = label;
      img.src = url;
      fig.querySelector('.ks-dimg').append(img);
      const acts = h('<div class="ks-acts"></div>');
      picActions(acts, item, url);
      body.append(fig, acts);
    } else {
      const card = quoteCard(item);
      card.classList.add('ks-dquote');
      const acts = h('<div class="ks-acts"></div>');
      acts.append(quoteAction(item, 'pbtn'));
      body.append(card, acts);
    }
    el.querySelector('.ks-detail-close').onclick = () => closeDetail();
    const list_ = sheet.querySelector('.ks-body');
    list_.setAttribute('aria-hidden', 'true');
    list_.inert = true;
    sheet.querySelector('.ks-sheet').append(el);
    backCloses(el, () => closeDetail());
    detail = { ...what, el, opener };
    el.querySelector('.ks-detail-close').focus({ preventScroll: true });
  }

  /** Detail schließen – die Liste darunter stand die ganze Zeit an derselben Stelle; Fokus zurück zum Auslöser. */
  function closeDetail(refocus = true) {
    if (!detail) return;
    const { el, opener, kind, id } = detail;
    detail = null;
    el.remove();
    const body = sheet?.querySelector('.ks-body');
    if (!body) return;
    body.removeAttribute('aria-hidden');
    body.inert = false;
    if (!refocus) return;
    // nach einem Neuaufbau der Liste den neuen Auslöser desselben Andenkens nehmen
    const again = opener?.isConnected ? opener
      : body.querySelector(kind === 'pic' ? `.ks-pic[data-id="${id}"] .ks-open` : '.ks-more');
    again?.focus({ preventScroll: true });
  }

  /** Rückmeldung am Knopf; ging nichts automatisch, ein markiertes Textfeld zum Selbstkopieren. */
  function report(btn, how, text, doneText) {
    if (how === 'copied') {
      // Ursprungstext einmal merken: ein zweiter Tipp während „Kopiert!“ stellt sonst „Kopiert!“ wieder her
      if (btn.dataset.label == null) btn.dataset.label = btn.innerHTML;
      btn.innerHTML = `${icon('check')}${doneText}`;
      btn.classList.add('ks-done');
      clearTimeout(Number(btn.dataset.timer));
      btn.dataset.timer = String(setTimeout(() => { btn.innerHTML = btn.dataset.label; btn.classList.remove('ks-done'); }, 1800));
    } else if (how === 'manual') {
      // je Knopf höchstens ein Textfeld – ein weiterer Tipp markiert es erneut
      const host = btn.parentElement?.classList.contains('ks-qacts') ? btn.parentElement : btn;
      let box = host.nextElementSibling?.classList.contains('ks-manual') ? host.nextElementSibling : null;
      if (!box) {
        box = h(`<div class="ks-manual"><p class="muted">Kopieren ging nicht von selbst – markiere den Text und kopiere ihn:</p><textarea readonly rows="4"></textarea></div>`);
        host.after(box);
      }
      const ta = box.querySelector('textarea');
      ta.value = text;
      ta.focus();
      ta.select();
    }
  }

  function onMessage(msg) {
    if (msg.type === 'keepsakes') {
      if (!Array.isArray(msg.pics) || !Array.isArray(msg.quotes)) return true;
      if (list && list.epoch !== msg.epoch) { cache.clear(); missing.clear(); asked.clear(); failed.clear(); }
      list = { epoch: msg.epoch, pics: msg.pics, quotes: msg.quotes };
      listAsk = null; // beantwortet
      // nicht mehr vorhandene Bilder vergessen (Abendwertung zurückgesetzt)
      const keep = new Set(list.pics.map((p) => key(p.id)));
      for (const k of [...cache.keys()]) if (!keep.has(k)) cache.delete(k);
      if (sheet && !list.pics.length && list.quotes.length && tab === 'pics') tab = 'quotes';
      render();
      return true;
    }
    if (msg.type === 'keepsakePic') {
      const k = `${msg.epoch}:${msg.id}`;
      if (typeof msg.image === 'string' && msg.image.startsWith('data:image/')) cache.set(k, msg.image);
      else missing.add(k);
      failed.delete(k); // kam doch noch an
      const p = list?.pics.find((x) => x.id === msg.id);
      const fig = sheet?.querySelector(`.ks-pic[data-id="${msg.id}"]`);
      if (fig && p && list.epoch === msg.epoch) {
        if (cache.has(k)) fillPic(fig, p, cache.get(k));
        else showPicGone(fig);
      }
      pump();
      return true;
    }
    return false;
  }

  /**
   * Neue Ansicht: im Spiel, um Mitternacht oder ohne Platz schließen – auch wer aussetzt, während ein Spiel startet
   * (der TV antwortet dann nicht mehr); sonst bei neuen Andenken nachladen.
   */
  function onView(name, data) {
    if (!sheet) return;
    if (!ENTRY_VIEWS.includes(name) || (name === 'away' && data?.where === 'game')) return close();
    const c = data?.keepsakes;
    if (c && list && (c.pics !== list.pics.length || c.quotes !== list.quotes.length) && !listAsk) askList();
  }

  return { row, onMessage, onView, open, close, resume };
}
