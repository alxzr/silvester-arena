// Andenken am Handy: Bilder (Malen & Raten) und Sprüche (Bleigießen, Stadt, Land, Knall) des Abends ansehen,
// speichern und teilen. Einstieg „Andenken“ in Lobby, Ergebnis und Aussetz-Karte – nur, wenn es etwas gibt.
//
// Die Seite läuft über http:// im Heimnetz: navigator.share und navigator.clipboard fehlen dort meist. Darum hat
// jeder Weg einen Rückfall: Bild → Download-Link (<a download>), auf iOS zusätzlich „lange drücken → Sichern“;
// Text → Zwischenablage per execCommand('copy'), notfalls ein markiertes Textfeld zum Selbstkopieren.
// Protokoll (PROTOCOL.md): `keepsakes` → Übersicht ohne Bilddaten, `keepsakePic {id, epoch}` → ein Bild (nacheinander).
import { esc, h } from './ui.js';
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

/** „3 Bilder · 5 Sprüche“ */
export function countLabel(c) {
  const parts = [];
  if (c?.pics) parts.push(`${c.pics} ${c.pics === 1 ? 'Bild' : 'Bilder'}`);
  if (c?.quotes) parts.push(`${c.quotes} ${c.quotes === 1 ? 'Spruch' : 'Sprüche'}`);
  return parts.join(' · ');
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
    const btn = h(`<button class="list-row ks-row"><span class="lr-ic">${icon('image')}</span><span class="lr-t"><b>Andenken</b><small>${esc(countLabel(c))} – aufs Handy holen</small></span>${icon('chevron')}</button>`);
    btn.onclick = open;
    return btn;
  }

  function open() {
    if (sheet) return;
    tab = counts && !counts.pics && counts.quotes ? 'quotes' : tab;
    const back = h(`<div class="modal-back sheet-back ks-back"><div class="modal card ks-sheet" role="dialog" aria-modal="true" aria-labelledby="ks-title">
      <i class="grip" aria-hidden="true"></i>
      <div class="set-head"><h2 id="ks-title">Andenken</h2><button class="icon-btn set-close ks-close" aria-label="Andenken schließen">${icon('close')}</button></div>
      <div class="seg ks-tabs" role="tablist" aria-label="Andenken">
        <button role="tab" data-tab="pics">Bilder</button><button role="tab" data-tab="quotes">Sprüche des Abends</button>
      </div>
      <div class="ks-body"><p class="muted ks-wait">Hole die Andenken vom Fernseher …</p></div>
    </div></div>`);
    back.querySelector('.ks-close').onclick = close;
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    for (const b of back.querySelectorAll('[data-tab]')) b.onclick = () => { tab = b.dataset.tab; render(); };
    document.body.append(back);
    sheet = back;
    syncTabs();
    listAsk = null;
    askList();
  }

  function close() {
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
  }

  function renderPics(body) {
    if (!list.pics.length) {
      body.append(h('<p class="muted ks-empty">Noch keine Bilder – die kommen aus Malen &amp; Raten.</p>'));
      return;
    }
    const ios = isIos();
    for (const p of list.pics) {
      const fig = h(`<figure class="paper ink ks-pic" data-id="${p.id}">
        <div class="ks-img"><span class="ks-load">Bild kommt …</span></div>
        <figcaption><b>${esc(p.word)}</b><span>gemalt von ${esc(p.name)}</span></figcaption>
        <div class="ks-acts"></div>
        ${ios ? '<p class="ks-hint">Klappt das Speichern nicht? Lange aufs Bild drücken → „Zu Fotos hinzufügen“ bzw. „Sichern“.</p>' : ''}
      </figure>`);
      body.append(fig);
      const url = cache.get(key(p.id));
      if (url) fillPic(fig, p, url);
      else if (missing.has(key(p.id))) fig.querySelector('.ks-load').textContent = 'Bild nicht mehr da';
      else if (failed.has(key(p.id))) showPicFailed(fig);
    }
    pump();
  }

  /** Bild kam nach MAX_TRIES nicht an: Hinweis mit Knopf – ein Tipp fragt es (und die übrigen) erneut an. */
  function showPicFailed(fig) {
    const box = fig.querySelector('.ks-img');
    box.innerHTML = '<span class="ks-load">Bild kam nicht an</span><button class="secondary small ks-retry">Nochmal laden</button>';
    box.querySelector('.ks-retry').onclick = () => {
      for (const k of [...failed]) { failed.delete(k); asked.delete(k); }
      box.innerHTML = '<span class="ks-load">Bild kommt …</span>';
      pump();
      // andere aufgegebene Bilder zeigen wieder „Bild kommt …“
      for (const f of sheet?.querySelectorAll('.ks-pic') ?? []) {
        if (f !== fig && f.querySelector('.ks-retry')) f.querySelector('.ks-img').innerHTML = '<span class="ks-load">Bild kommt …</span>';
      }
    };
  }

  /** Bild eintragen samt „Speichern/Teilen“: Teilen mit Datei, wenn das Handy es kann – sonst ein echter Download-Link. */
  function fillPic(fig, p, url) {
    const box = fig.querySelector('.ks-img');
    box.innerHTML = '';
    const img = new Image();
    img.alt = `${p.word}, gemalt von ${p.name}`;
    img.src = url;
    box.append(img);
    const acts = fig.querySelector('.ks-acts');
    acts.innerHTML = '';
    const name = fileName(p);
    let file = null;
    try { file = dataUrlToFile(url, name); } catch { /* kein File (sehr alt) → Download-Link */ }
    if (file && canShareFile(file)) {
      const btn = h(`<button class="pbtn small ks-share">${icon('send')}Speichern / Teilen</button>`);
      btn.onclick = async () => {
        try {
          await navigator.share({ files: [file], title: `${p.word} – gemalt von ${p.name}` });
        } catch (e) {
          if (e?.name !== 'AbortError') btn.replaceWith(downloadLink(url, name)); // Teilen ging doch nicht → Download
        }
      };
      acts.append(btn);
    } else acts.append(downloadLink(url, name));
  }

  function downloadLink(url, name) {
    const a = h(`<a class="pbtn small ks-save" download="${esc(name)}">${icon('arrow')}Bild speichern</a>`);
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
        if (fig) showPicFailed(fig);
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
    for (const q of list.quotes) {
      const card = h(`<blockquote class="paper ink ks-quote g-${esc(q.game)}"><p>„${esc(q.text)}“</p>
        <footer><b>${esc(q.by)}</b><span>${esc(quoteContext(q))}</span><small>${esc(GAME_TITLES[q.game] ?? '')}</small></footer>
        <button class="secondary small ks-copy">${navigator.share ? `${icon('send')}Teilen` : 'Kopieren'}</button></blockquote>`);
      const btn = card.querySelector('.ks-copy');
      btn.onclick = async () => {
        const text = quoteText(q);
        report(btn, await shareOrCopy(text), text, 'Kopiert!');
      };
      body.append(card);
    }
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
      let box = btn.nextElementSibling?.classList.contains('ks-manual') ? btn.nextElementSibling : null;
      if (!box) {
        box = h(`<div class="ks-manual"><p class="muted">Kopieren ging nicht von selbst – markiere den Text und kopiere ihn:</p><textarea readonly rows="4"></textarea></div>`);
        btn.after(box);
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
        else fig.querySelector('.ks-img').innerHTML = '<span class="ks-load">Bild nicht mehr da</span>';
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
