// Gemeinsame Spielbühne am TV (ui-C 5.1–5.3): eine Kopfleiste (88 px) für alle Spiele.
//
//   y   0 ┌─ Kopfleiste 88 px: [Emblem] Titel ●●○○ 20:31 │ ( 42 ) │ 🙂7 🙂5 🙂4 🙂2 ─┐
//   y  88 ├─ Bühne 1920 × 992, vom Spiel gemalt                                        ┤
//   y 952 ├─ Spielerrampe 128 px (nur Rundenspiele, web/games/kit/rounds.js)            ┤
//
// Die Markenleiste der Hülle ist ausgeblendet, solange eine Kopfleiste steht (body.has-stage – setzt StageHead,
// main.js nimmt es außerhalb des Spiels wieder weg); Uhr, Ton-aus-Zeichen und Saison-Countdown stehen
// klein in der Kopfleiste (.stage-mute/.stage-clock/.stage-left – main.js hält sie aktuell, syncStageClock).
//
// Benutzung (Rundenspiele bekommen das über das Kit automatisch, Action-Spiele bauen sie selbst):
//   stage.innerHTML = stageHeadHtml({ gameId: 'golf', title: 'Minigolf', players }) + '…Spielfläche…';
//   const head = new StageHead(stage.querySelector('.stage-head'), players);
//   head.setRound('Bahn 2 / 6');            // „X / Y“ wird zu Runden-Punkten, sonst Text
//   head.setSub('Bahn 2/6 · Par 3');        // kurzer Untertitel neben dem Titel (Ort, Bahn, Zug)
//   head.setTime(leftMs, totalMs);          // Zeit-Kapsel in der Mitte; head.setTime(null) blendet sie aus
//   head.setTime(0, total, { keep: true }); // … bleibt mit 0 stehen; { calm: true } = ruhig (grau, kein Warnen)
//   head.setCall({ html: '<em>Ben</em> ist dran', sub: 'Schlag 2', color, avatar }); // Ansage neben der Kapsel
//   head.setScores(scores, before?);        // Rundenspiele: feste Plätze, Krone für die Führung, „+3“ hochzählen
//   head.setSeats([{ id, score, lead, off, active, done, dots, gain }]); // Action-Spiele: alles je Platz vorgegeben
//   head.setExtra(html);                    // kleines Feld vor den Plätzen (z. B. Rekord im Solo-Spiel)
//   head.setNote('Ben ist dran');           // kurzer Text neben der Kapsel
//   head.cheer(id)                          // Gesicht jubelt kurz (bei Punktgewinn von selbst); cheer(id, 'autsch') leidet kurz
//   head.chip(id)                           // Element des Platzes (Ziel für fliegende Punkte)
// Stile: tv.css, Abschnitt „Gemeinsame Kopfleiste“. Es gibt nur diese eine Kopfleiste (Rundenspiele, Golf,
// Korkenknall, Haubenalarm, Malen & Raten).
//
// Wird der Titelbereich eng (lange Runden-Punkte, Untertitel, breite Spielstände), weichen zuerst der
// Saison-Countdown, dann die Uhr (fitHead – nie die Runden-Punkte oder der Titel). Das Ton-aus-Zeichen bleibt.
//
// Phasentabelle der Bühne (ui-plan 2B) – wer steht wo, damit dieselbe Information nicht dreimal erscheint:
//
//   Phase                     │ oben (Kopfleiste)                    │ Mitte                      │ unten
//   ──────────────────────────┼──────────────────────────────────────┼────────────────────────────┼──────────────────────────────
//   Eingabe        'input'    │ Titel, Runde, Zeit, kompakte Stände  │ Frage oder Objekt          │ Rampe: antwortet/abgegeben/fehlt
//   Auflösung      'reveal'   │ Titel, kumulierter Spielstand        │ Antwort, Begründung,       │ Rampe – oder frei, wenn die
//                             │                                      │ Gewinn je Person (Karten)  │ Karten alles zeigen ('cards')
//   Bewegungsspiel 'action'   │ Titel, Zeit, aktiver Spieler, Stand  │ unverdecktes Spielfeld     │ nur spielrelevante Anzeigen
//   Pause          'pause'    │ (Pausenschild main.js: Grund, Person, Anweisung, Verbindungsstatus)
//
// Standard ist überall die bisherige Aufteilung. Ein Spiel schaltet eine Variante selbst ein – derzeit nur
// Flunkerfakten (Auflösung 'cards'): stageLayout(root, 'reveal-cards', { keepFoot }). Bei Rundenspielen reicht
// cfg.revealLayout = 'cards' (web/games/kit/rounds.js erledigt Umschalten und Zurückstellen je Phase).
import { badge } from '../shared/art.js';
import { icon } from '../shared/icons.js';
import { esc } from './dom.js';
import { avatarHtml, BAR_FACE, setAvatarMood, warmAvatars } from './avatar.js';

/** Phasen der Bühne (Spalten der Tabelle oben) – zum Nachschlagen in Spielen und Tests. */
export const STAGE_PHASES = Object.freeze({
  input: Object.freeze({ top: 'Titel, Runde, Zeit, kompakte Spielstände', mid: 'Frage oder Objekt', foot: 'Wer antwortet, abgegeben hat oder fehlt' }),
  reveal: Object.freeze({ top: 'Titel und kumulierter Spielstand', mid: 'Antwort, Begründung und Gewinn je Person', foot: 'Rampe – bei vollständigen Karten frei' }),
  action: Object.freeze({ top: 'Titel, Zeit, aktiver Spieler, nötiger Stand', mid: 'Unverdecktes Spielfeld', foot: 'Nur spielrelevante Anzeigen' }),
  pause: Object.freeze({ top: 'Pausengrund und verantwortliche Person', mid: 'Anweisung zur Fortsetzung', foot: 'Verbindungsstatus, falls nötig' }),
});

/** Aufteilungen der Bühne: 'default' (Standard) und 'reveal-cards' (Auflösung mit Personenkarten, Rampe frei). */
export const STAGE_LAYOUTS = Object.freeze(['default', 'reveal-cards']);

/**
 * Bühnenaufteilung setzen (data-layout an der Spielfläche, Stile: tv.css „Bühnenaufteilung“).
 * 'reveal-cards' gibt die Rampe unten frei – die Spielfläche reicht dann bis zum Bildrand, keine leere Leiste.
 * keepFoot: Die Rampe trägt etwas, das sonst nirgends steht (Verbindungsstatus, Auszeichnung, nötige Zahl) –
 * dann bleibt es bei der Standardaufteilung. Neuer Bildschirm (nächstes Spiel, Lobby) = neues Element = Standard.
 * @param {HTMLElement} root  @param {string} layout  @returns {string} tatsächlich gesetzte Aufteilung
 */
export function stageLayout(root, layout, { keepFoot = false } = {}) {
  const want = layout === 'reveal-cards' && !keepFoot ? 'reveal-cards' : 'default';
  if (root?.dataset && root.dataset.layout !== want) root.dataset.layout = want;
  return want;
}

/**
 * Titelbereich der Kopfleiste einpassen: Wird es eng (Runden-Punkte oder Untertitel abgeschnitten), weicht zuerst der
 * Saison-Countdown (sh-tight-1), dann die Uhr (sh-tight-2). Misst nur bei echtem Layout (Tests ohne DOM: nichts).
 */
export function fitHead(head) {
  const left = head?.querySelector?.('.sh-left');
  if (!left || !left.clientWidth) return;
  const cut = (el) => !!el && el.scrollWidth > el.clientWidth + 1;
  const tight = () => cut(head.querySelector('.sh-round')) || cut(head.querySelector('.sh-sub')) || left.scrollWidth > left.clientWidth + 1;
  head.classList.remove('sh-tight-1', 'sh-tight-2');
  if (!tight()) return;
  head.classList.add('sh-tight-1');
  if (tight()) head.classList.add('sh-tight-2');
}

/** Gesicht eines Platzes: Avatar, für Bots (Haubenalarm) ein gezeichneter Roboter. */
function faceHtml(p) {
  return p.bot ? `<span class="sh-botface">${icon('bot')}</span>` : avatarHtml(p, BAR_FACE, { festive: false });
}

/**
 * Markup der Kopfleiste. Klassen .game-head/.rounds-board bleiben für Tests erhalten.
 * players: {id, name, color, bot?, cls?}[] in fester Reihenfolge (cls: Klasse am Platz); sub: Untertitel (Text); cls: zusätzliche Klasse.
 */
export function stageHeadHtml({ gameId, title, players = [], sub = '', cls = '' }) {
  // Uhr, Ton-aus und Countdown wie in der Markenleiste (main.js hält danach alle .sh-clock aktuell)
  const doc = globalThis.document;
  const clock = doc?.getElementById('clock-time')?.textContent ?? '';
  const muted = doc?.getElementById('mute-mark')?.hidden === false;
  const left = doc?.getElementById('clock-left')?.dataset?.short ?? '';
  return `<header class="game-head stage-head${cls ? ` ${esc(cls)}` : ''}" style="--g:var(--g-${esc(gameId)}, var(--accent))">
    <div class="sh-left">${badge(gameId)}<span class="sh-title">${esc(title)}</span><span class="sh-sub" data-sh="sub">${esc(sub)}</span>
      <span class="sh-round" data-sh="round"></span><span class="sh-clock"><span class="stage-mute" role="img" aria-label="Ton aus"${muted ? '' : ' hidden'}>${icon('mute')}</span><span class="stage-clock">${esc(clock)}</span></span><span class="stage-left" title="bis Mitternacht"${left ? '' : ' hidden'}>${icon('rocket')}<b>${esc(left)}</b></span></div>
    <div class="sh-mid"><div class="sh-call" data-sh="call" hidden></div><div class="time-capsule sh-time" data-sh="time" hidden><b class="rounds-secs" hidden></b><i></i></div><span class="sh-note" data-sh="note"></span></div>
    <div class="sh-players rounds-board" data-sh="scores"><span class="sh-extra" data-sh="extra" hidden></span>${players.map((p) => `<span class="chip sh-p${p.cls ? ` ${esc(p.cls)}` : ''}" data-id="${esc(p.id)}" style="--c:${esc(p.color)}"><span class="sh-av">${faceHtml(p)}<span class="sh-crown">${icon('crown')}</span></span><span class="cn">${esc(p.name)}</span><span class="sh-num"><b class="cs">0</b><span class="sh-dots"></span></span><span class="chip-gain"></span></span>`).join('')}</div>
  </header>`;
}

const CHEER_MS = 2200;

export class StageHead {
  /**
   * @param {HTMLElement} root .stage-head  @param {{id:string}[]} players feste Reihenfolge (Beitritt)
   * @param {{moods?:boolean}} [o] moods false: Gesichter bleiben immer gleich
   */
  constructor(root, players, { moods = true } = {}) {
    this.root = root;
    this.players = players;
    this.moods = moods;
    this.faces = {}; // id → { base: Stimmung ohne Jubel, timer }
    if (moods) warmAvatars(players, [{ mood: 'jubel', festive: false }]);
    this.ref = {};
    for (const k of ['round', 'sub', 'call', 'time', 'note', 'scores', 'extra']) this.ref[k] = root.querySelector(`[data-sh="${k}"]`);
    this.lastSec = null;
    this.lastTime = '';
    // Eigene Kopfzeile ersetzt die Markenleiste: Bühne volle 1080 px (tv.css: body.has-stage)
    root.ownerDocument?.body?.classList.add('has-stage');
  }

  chip(id) {
    return this.ref.scores.querySelector(`.chip[data-id="${CSS.escape(id)}"]`);
  }

  /** Grundstimmung eines Gesichts („dran“ für den aktiven Platz); ein laufender Jubel darf noch ausklingen. */
  setMood(id, mood) {
    if (!this.moods) return;
    const face = this.faces[id] ?? (this.faces[id] = { base: 'normal', timer: 0 });
    if (face.base === mood) return;
    face.base = mood;
    if (!face.timer) this.showMood(id, mood);
  }

  /** Punkte geholt: kurz jubeln (oder eine andere Stimmung zeigen), dann zurück zur Grundstimmung. */
  cheer(id, mood = 'jubel') {
    if (!this.moods) return;
    const face = this.faces[id] ?? (this.faces[id] = { base: 'normal', timer: 0 });
    clearTimeout(face.timer);
    if (!face.timer || face.brief !== mood) this.showMood(id, mood);
    face.brief = mood;
    face.timer = setTimeout(() => {
      face.timer = 0;
      this.showMood(id, face.base);
    }, CHEER_MS);
    face.timer.unref?.(); // Tests ohne Browser
  }

  showMood(id, mood) {
    setAvatarMood(this.chip(id), this.players.find((p) => p.id === id), mood);
  }

  /** „Runde 3 / 5“ → Punkte ●●◉○○ (Text bleibt als Beschriftung erhalten); ohne „X / Y“ als Text. */
  setRound(label) {
    const box = this.ref.round;
    if (box.dataset.v === label) return;
    box.dataset.v = label;
    box.setAttribute('aria-label', label);
    const m = /(\d+)\s*\/\s*(\d+)/.exec(label ?? '');
    const n = m ? Number(m[2]) : 0;
    if (m && n >= 2 && n <= 18) {
      const at = Number(m[1]) - 1;
      box.innerHTML = `<span class="pips">${Array.from({ length: n }, (_, i) => `<i class="${i < at ? 'done' : i === at ? 'now' : ''}"></i>`).join('')}</span>`;
    } else box.textContent = label ?? '';
    fitHead(this.root);
  }

  setSub(text = '') {
    if (this.ref.sub.textContent === text) return;
    this.ref.sub.textContent = text;
    fitHead(this.root);
  }

  /**
   * Zeit-Kapsel: left/total in ms; left == null (oder ≤ 0 ohne keep) blendet sie aus.
   * Ab warnAt s orange, ab 5 s rot und pochend (warnAt: 0 = nie warnen) – außer calm (ruhig: grau, z. B. beim Aussuchen).
   * text ersetzt die Zahl (z. B. „–“).
   */
  setTime(left, total, { keep = false, calm = false, warnAt = 10, text = null } = {}) {
    const cap = this.ref.time;
    const num = cap.firstElementChild;
    const show = left != null && (left > 0 || keep);
    const was = !cap.hidden;
    cap.hidden = !show;
    num.hidden = !show;
    if (was !== show) fitHead(this.root); // Kapsel kommt/geht: Mitte ändert ihre Breite
    if (!show) {
      this.lastSec = null;
      this.lastTime = '';
      return;
    }
    const s = Math.max(0, Math.ceil(left / 1000));
    const key = `${text ?? s}|${calm}|${warnAt}|${keep}|${(left / Math.max(1, total)).toFixed(2)}`;
    if (key === this.lastTime) return;
    this.lastTime = key;
    this.lastSec = s;
    const label = text ?? String(s);
    if (num.textContent !== label) num.textContent = label;
    cap.style.setProperty('--p', Math.max(0, Math.min(1, (left - (keep ? 0 : 1000)) / Math.max(1, total))).toFixed(3));
    cap.classList.toggle('calm', calm);
    cap.classList.toggle('warn', !calm && s <= warnAt && s > 5);
    cap.classList.toggle('hot', !calm && s <= Math.min(5, warnAt) && s > 0);
  }

  /** Ansage neben der Kapsel: {html, sub?, color?, avatar?} oder null. html ist fertiges, escaptes Markup. */
  setCall(call) {
    const el = this.ref.call;
    const html = call ? `${call.avatar ?? ''}<div><b>${call.html}</b>${call.sub ? `<span>${esc(call.sub)}</span>` : ''}</div>` : '';
    el.hidden = !call;
    this.root.classList.toggle('sh-calling', !!call); // tv.css: Countdown macht der Ansage Platz
    if (call?.color) el.style.setProperty('--c', call.color);
    else el.style.removeProperty('--c');
    if (el.dataset.v !== html) {
      el.dataset.v = html;
      el.innerHTML = html;
      fitHead(this.root);
    }
  }

  /** Kurzer Text neben der Kapsel (reiner Text, wird nicht als HTML gelesen). */
  setNote(text = '') {
    if (this.ref.note.textContent !== text) this.ref.note.textContent = text;
  }

  /** Kleines Feld vor den Plätzen (Rekord im Solo-Spiel); leer blendet es aus. */
  setExtra(html = '') {
    const el = this.ref.extra;
    el.hidden = !html;
    if (el.dataset.v !== html) {
      el.dataset.v = html;
      el.innerHTML = html;
    }
  }

  /**
   * Punktestand. Feste Plätze, kein Umsortieren. before (optional) = Stand vorher → Zahl zählt hoch,
   * „+3“ erscheint in der Leiste neben der Zahl. Führung (allein vorn, > 0) bekommt die Krone.
   */
  setScores(scores, before = null) {
    const vals = this.players.map((p) => scores[p.id] ?? 0);
    const top = Math.max(...vals);
    const lead = vals.filter((v) => v === top).length === 1 && top > 0;
    for (const p of this.players) {
      const el = this.chip(p.id);
      if (!el) continue;
      const num = el.querySelector('.cs');
      const now = scores[p.id] ?? 0;
      const gain = before ? now - (before[p.id] ?? 0) : 0;
      if (gain > 0) {
        countUp(num, before[p.id] ?? 0, now, 700);
        showGain(el, gain);
        this.cheer(p.id);
      } else num.textContent = String(now).replace('-', '−'); // typografisches Minus
      el.classList.toggle('lead', lead && now === top);
    }
    fitHead(this.root);
  }

  /**
   * Action-Spiele: Plätze direkt setzen, ohne die Leiste neu aufzubauen. score darf Text sein („+2“, „Par“),
   * gain (±) erscheint kurz als Plakette, dots = Punkte unter der Zahl (Golf: Schläge auf dieser Bahn).
   * @param {{id:string, score:number|string, lead?:boolean, off?:boolean, active?:boolean, done?:boolean,
   *   dots?:number, gain?:number|null}[]} seats
   */
  setSeats(seats) {
    const fresh = []; // Plätze mit neuer Zahl: Animationen und Einpassen am Ende gebündelt, sonst rechnet der Browser je Platz neu
    for (const s of seats) {
      const el = this.chip(s.id);
      if (!el) continue;
      el.classList.toggle('lead', !!s.lead);
      el.classList.toggle('off', !!s.off);
      el.classList.toggle('active', !!s.active);
      this.setMood(s.id, s.active ? 'dran' : 'normal');
      el.classList.toggle('done', !!s.done);
      const b = el.querySelector('.cs');
      const txt = String(s.score).replace('-', '−');
      if (b.textContent !== txt) {
        const first = b.dataset.set !== '1';
        b.textContent = txt;
        if (!first || s.gain) fresh.push([el, !first, s.gain]);
        // Klasse gleich nach der Animation weg: Dann startet die nächste ohne erzwungenes Layout
        b.onanimationend = () => el.classList.remove('got-num');
        if (s.gain > 0) this.cheer(s.id);
      }
      b.dataset.set = '1';
      const dots = el.querySelector('.sh-dots');
      const n = Math.max(0, s.dots ?? 0);
      const dh = n ? `${'<i></i>'.repeat(Math.min(6, n))}${n > 6 ? '<i class="more" aria-label="und mehr"></i>' : ''}` : '';
      if (dots.dataset.v !== dh) {
        dots.dataset.v = dh;
        dots.innerHTML = dh;
      }
    }
    if (!fresh.length) return;
    const again = [];
    for (const [el, num, gain] of fresh) {
      if (num) again.push([el, 'got-num']);
      if (gain) again.push([el, 'got']);
    }
    restartAll(again);
    let any = false;
    for (const [el, , gain] of fresh) {
      if (!gain) continue;
      any = true;
      writeGain(el, gain);
    }
    if (any) syncGot(fresh[0][0]);
  }
}

/** „+3“ (bzw. „−2“) kurz am Platz zeigen. */
function showGain(el, gain) {
  restart(el, 'got');
  writeGain(el, gain);
  syncGot(el);
}

function writeGain(el, gain) {
  const g = el.querySelector('.chip-gain');
  g.textContent = gain > 0 ? `+${gain}` : `−${-gain}`;
  g.classList.toggle('minus', gain < 0);
  // Danach rückt der Platz wieder zusammen (die Plakette steht neben der Zahl, nicht darüber)
  g.onanimationend = (e) => {
    if (e.animationName !== 'chip-gain') return;
    el.classList.remove('got');
    syncGot(el);
  };
}

/** Kopfleiste merkt sich, ob gerade ein Platz eine Plakette zeigt (tv.css: .sh-got, statt :has für ältere WebViews). */
function syncGot(el) {
  const head = el.closest('.stage-head');
  head?.classList.toggle('sh-got', !!head.querySelector('.chip.got'));
  fitHead(head);
}

/** Zahl in el von → bis hochzählen (requestAnimationFrame, nur Text). */
export function countUp(el, from, to, ms = 900, fmt = (v) => String(Math.round(v)).replace('-', '−')) {
  if (!el) return;
  const raf = globalThis.requestAnimationFrame;
  if (!raf || from === to) {
    el.textContent = fmt(to);
    return;
  }
  const t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    const e = 1 - (1 - k) ** 3;
    el.textContent = fmt(k >= 1 ? to : from + (to - from) * e);
    if (k < 1 && el.isConnected) raf(step);
  };
  raf(step);
}

/** CSS-Animation per Klasse neu starten. */
export function restart(el, cls) {
  restartAll([[el, cls]]);
}

/** Mehrere auf einmal: höchstens ein erzwungenes Layout – und gar keins, wenn keine der Klassen noch steht. */
function restartAll(list) {
  let running = false;
  for (const [el, cls] of list) {
    if (el.classList.contains(cls)) running = true;
    el.classList.remove(cls);
  }
  if (running) void list[0][0].offsetWidth;
  for (const [el, cls] of list) el.classList.add(cls);
}

/**
 * Kopfleiste: Plätze, die aussetzen, blass mit eigenem kleinen Zeichen (Pausenstriche am Avatar). Die Spiele kennen
 * „aussetzen“ nicht (für sie ist der Platz getrennt) – main.js ruft das bei jeder Änderung und beim Spielbeginn.
 * @param {ParentNode} root  Bühne  @param {(id:string)=>boolean} isAway
 */
export function markSitout(root, isAway) {
  for (const el of root?.querySelectorAll?.('.stage-head .sh-p[data-id]') ?? []) {
    const on = !!isAway(el.dataset.id);
    el.classList.toggle('sitout', on);
    if (on) el.classList.add('off'); // „wieder da“ nimmt das Spiel selbst zurück (isConnected)
    const mark = el.querySelector('.sh-sitout');
    if (on && !mark) el.querySelector('.sh-av')?.insertAdjacentHTML('beforeend', `<span class="sh-sitout" title="setzt aus">${icon('pause2')}</span>`);
    else if (!on) mark?.remove();
  }
}
