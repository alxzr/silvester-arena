import { badge, lights, partyWindow } from '../shared/art.js';
// TV-Bildschirme außerhalb der Spiele: Lobby, Ergebnis und Siegerehrung.
import { MAX_PLAYERS } from '../core/room.js';
import { GAMES } from '../games/tv-registry.js';
import { esc } from './dom.js';
import { avatarHtml } from './avatar.js';
import { Confetti } from './fireworks.js';

const MEDALS = ['🥇', '🥈', '🥉', '🎗️'];

/** Spielerfarbe als CSS-Variablen: --c (Hex) und --cr („r, g, b“ für rgba() mit eigener Deckkraft). */
function cvars(hex) {
  const v = parseInt(String(hex ?? '#888888').slice(1), 16) || 0;
  return `--c:${hex};--cr:${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}`;
}

// ---- Effekte, die über einzelne Renderdurchläufe hinweg leben ---------------------------
let confetti = null;
let timers = [];
let lastCeremony = null; // welche Ehrung zuletzt inszeniert wurde (Neuaufbau spielt sie nicht erneut ab)
let lobbyShown = false; // Lobby schon sichtbar → Neuaufbau ohne Einblend-Animationen

function fxConfetti() {
  if (confetti) return confetti;
  const app = document.getElementById('app');
  if (!app) return null;
  const c = document.createElement('canvas');
  c.id = 'fx-confetti';
  c.width = 1920;
  c.height = 1080;
  app.append(c);
  confetti = new Confetti(c);
  return confetti;
}

function later(ms, fn) {
  timers.push(setTimeout(fn, ms));
}

function resetFx() {
  timers.forEach(clearTimeout);
  timers = [];
}

/** Beim Spielstart: Ehrungs-Effekte beenden, nächste Lobby wieder mit Einblendung. */
export function stopScreenFx() {
  resetFx();
  confetti?.stop();
  lobbyShown = false;
}

/** Zahlen hochzählen lassen (Abendpunkte). Ohne Animation bleibt der Endwert stehen. */
function countUps(root, animate) {
  if (!animate) return;
  for (const el of root.querySelectorAll('.count-up')) {
    const to = Number(el.dataset.to) || 0;
    const from = Number(el.dataset.from) || 0;
    const at = Number(el.dataset.at) || 0;
    const dur = Math.min(1400, 500 + Math.abs(to-from) * 60);
    el.textContent = String(from);
    later(at, () => {
      const t0 = performance.now();
      const step = (t) => {
        if (!el.isConnected) return;
        const k = Math.min(1, (t - t0) / dur);
        el.textContent = String(Math.round(from + (to - from) * (1 - (1 - k) ** 3)));
        if (k < 1) requestAnimationFrame(step);
        else el.closest('.pod')?.classList.add('counted');
      };
      requestAnimationFrame(step);
    });
  }
}

/** Konfetti-Kanonen links und rechts plus Regen, wenn der Sieg feststeht. */
function celebrate(colors) {
  const fx = fxConfetti();
  if (!fx) return;
  const pal = [...new Set([...colors, '#ffcc33', '#ffffff', '#ffcc33'])];
  fx.cannon(120, 1090, 80, 28, 30, pal);
  fx.cannon(1800, 1090, 80, -28, 30, pal);
  later(350, () => fx.rain(70, pal));
}

// ---- Lobby --------------------------------------------------------------------------
export function renderLobby(screen, { room, phoneUrl, popSeat, selection, season, newYear = false, wifi = null }) {
  resetFx();
  confetti?.stop();
  lastCeremony = null;
  const calm = lobbyShown;
  lobbyShown = true;
  const leader = room.leader;
  const slots = Array.from({ length: MAX_PLAYERS }, (_, i) => {
    const p = room.players[i];
    if (!p) return `<div class="slot"><span class="slot-plus">+</span><span>Freier Platz</span></div>`;
    const isLeader = leader?.id === p.id;
    return `<div class="slot filled ${p.connected ? '' : 'offline'} ${popSeat === p.id ? 'pop' : ''}" style="${cvars(p.color)}">
      <div class="slot-av">${avatarHtml(p, 104)}${isLeader && p.connected ? '<span class="crown">★</span>' : ''}</div>
      <div class="name">${esc(p.name)}</div>
      <div class="tag">${p.connected ? (isLeader ? '★ Spielleitung' : '&nbsp;') : '📱 getrennt'}</div>
    </div>`;
  }).join('');

  const standings = room.standings();
  const hasPoints = standings.some((s) => s.total > 0);
  const best = Math.max(1, ...standings.map((s) => s.total));
  const count = room.connected().length;

  const title = season && newYear ? 'Frohes <span class="gold">neues Jahr!</span>'
    : season ? 'Bereit fürs <span class="gold">neue Jahr?</span>'
    : 'Bereit für <span class="gold">die Party?</span>';

  screen.innerHTML = `
    <div class="lobby ${calm ? 'calm' : ''}">
      ${lights(season)}<div class="join-card panel">${partyWindow()}
        <div class="join-kicker">Mitspielen</div>
        ${offlineTv(phoneUrl)
          ? `<div class="qr no-net">📡<div>Der Fernseher ist nicht im WLAN.</div><div class="small">Fernseher in seinen Einstellungen mit dem WLAN verbinden – die Adresse erscheint dann hier.</div></div>`
          : wifi
            ? `<div class="qr-pair">
                <div><div class="step">① WLAN</div><div class="qr" id="qr-wifi"></div><div class="cap">${esc(wifi.ssid)}</div></div>
                <div><div class="step">② Mitspielen</div><div class="qr" id="qr"></div><div class="cap gold">${esc(shortUrl(phoneUrl) || '…')}</div></div>
              </div>`
            : `<div class="qr-frame"><div class="qr" id="qr"></div></div>
        <div class="url">${esc(shortUrl(phoneUrl) || '…')}</div>`}
        <div class="hint">${wifi ? 'Erst ① scannen (WLAN), dann ② – fertig.' : 'Handy ins gleiche WLAN, <span class="nowrap">QR-Code scannen – fertig.</span>'}<br>
        <span class="small">Klappt nicht? Gäste-WLAN und VPN am Handy ausschalten.</span></div>
      </div>
      <div class="lobby-right">
        <div class="lobby-title">
          <h1>${title}</h1>
        </div>
        <div class="slots">${slots}</div>
        <div class="status-line">${leader
          ? `<span class="live-dot"></span><b>${esc(leader.name)}</b> wählt auf dem Handy ein Spiel aus.`
          : '<span class="live-dot"></span>Warte auf Mitspieler …'}${room.players.some((p) => !p.connected)
          ? '<div class="sub-hint">Getrennt? Einfach mit gleichem Namen wieder beitreten.</div>' : ''}</div>
        <div class="game-pills">${GAMES.map((g, i) => {
          const off = count > 0 && (count < g.minPlayers || count > g.maxPlayers);
          return `<div class="gp ${selection === g.id ? 'chosen' : ''} ${off ? 'off' : ''}" style="animation-delay:${0.05 * i}s">${badge(g.id)}<span class="gt">${esc(g.title).replace(/ (…|&amp;)/g, '&nbsp;$1')}</span>${off ? `<span class="gn">ab ${g.minPlayers}</span>` : ''}</div>`;
        }).join('')}</div>
        <div class="standings panel">
          <h2>🏆 Abendwertung</h2>
          ${hasPoints
            ? `<ol>${standings.map((s) => `<li style="${cvars(s.color)};--w:${Math.round((s.total / best) * 100)}%"><span class="place">${s.place}.</span>${avatarHtml(s, 40)}<span class="nm">${esc(s.name)}</span><span class="bar"></span><span class="pts">${s.total}</span></li>`).join('')}</ol>`
            : '<p class="muted">Noch keine Punkte. Für jedes Spiel gibt es Abendpunkte nach Platzierung – je mehr Mitspieler, desto mehr.</p>'}
        </div>
      </div>
    </div>`;
  drawQr(phoneUrl);
  if (wifi && !offlineTv(phoneUrl)) drawQr(wifiQrText(wifi.ssid, wifi.pass), 'qr-wifi');
}

/** Inhalt eines WLAN-QR-Codes (von Android- und iPhone-Kameras verstanden). */
export function wifiQrText(ssid, pass) {
  const q = (s) => String(s).replace(/([\\;,:"])/g, '\\$1');
  return pass ? `WIFI:T:WPA;S:${q(ssid)};P:${q(pass)};;` : `WIFI:T:nopass;S:${q(ssid)};;`;
}

/** Adresse ohne „http://“ und Schrägstrich – lässt sich leichter abtippen. */
export function shortUrl(url) {
  return String(url ?? '').replace(/^https?:\/\//, '').replace(/\/$/, '');
}

/** Liefert der TV nur eine Loopback-Adresse, ist er nicht im Netzwerk. */
export function offlineTv(url) {
  return /^https?:\/\/(127\.|localhost|\[::1\])/.test(String(url ?? ''));
}

/** Kleiner QR-Code in der Ecke (Ergebnis, Siegerehrung) – für alle, die später dazukommen. */
function cornerJoin(phoneUrl) {
  if (!phoneUrl || offlineTv(phoneUrl)) return '';
  return `<div class="corner-join"><div class="qr" id="qr"></div><div><div class="t">Mitspielen</div><div class="u">${esc(shortUrl(phoneUrl))}</div></div></div>`;
}

/** Hinweis für die Fernbedienung. */
const remoteHint = (what) => `<div class="remote-hint">🎮 OK auf der Fernbedienung = ${what}</div>`;

function drawQr(url, id = 'qr') {
  const box = document.getElementById(id);
  if (!box || !url || offlineTv(url) || typeof qrcode !== 'function') return;
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  box.innerHTML = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true });
}

// ---- Podest (Ergebnis und Siegerehrung) ------------------------------------------------
/**
 * Podest: Plätze werden von hinten nach vorn enthüllt (zuletzt Platz 1).
 * entries: [{ id, place, name, color, avatar, score?, points, pointsLabel }]
 * @returns {{ html: string, winnerAt: number }} winnerAt = ms, wann Platz 1 steht
 */
function podium(entries, { start, gap, big }) {
  const blocks = { 1: 230, 2: 165, 3: 120, 4: 84 };
  const sorted = [...entries].sort((a, b) => a.place - b.place);
  const arranged = sorted.length >= 2 ? [sorted[1], sorted[0], ...sorted.slice(2)] : sorted;
  // Reihenfolge der Enthüllung: schlechteste Platzierung zuerst
  const ranks = [...new Set(sorted.map((e) => e.place))].sort((a, b) => b - a);
  const at = (place) => start + ranks.indexOf(place) * gap;
  const winnerAt = at(1);
  const html = `<div class="podium n${entries.length}">${arranged.map((e) => {
    const d = at(e.place);
    const win = e.place === 1;
    return `<div class="pod p${e.place} ${win ? 'winner' : ''}" style="${cvars(e.color)};--d:${d}ms">
      ${win ? '<div class="rays"></div>' : ''}
      <div class="pod-who">
        <div class="pod-av">${win ? '<span class="crown">🏆</span>' : ''}${avatarHtml(e, win ? big : Math.round(big * 0.72))}<span class="medal">${MEDALS[e.place - 1] ?? ''}</span></div>
        <div class="name ${String(e.name).length > 9 ? 'long' : ''}">${esc(e.name)}</div>
        ${e.score ? `<div class="score">${esc(e.score)}</div>` : ''}
      </div>
      <div class="pod-block" style="height:${blocks[e.place] ?? 84}px">
        <div class="pod-num">${e.place}</div>
        <div class="award">${e.prefix ?? ''}<span class="count-up" data-to="${e.points}" data-at="${d + 450}">${e.points}</span> ${Math.abs(e.points) === 1 ? 'Abendpunkt' : 'Abendpunkte'}</div>
      </div>
    </div>`;
  }).join('')}</div>`;
  return { html, winnerAt };
}

// Die Gesamtwertung rückt von der alten zur neuen Reihenfolge.
function mixStandings(room, results, at) {
  const rows = room.standings().map(p => ({
    ...p, before: p.total - (results.find(r => r.id === p.id)?.award || 0),
  }));
  const old = [...rows].sort((a,b) => b.before - a.before);
  return `<div class="mix-race" style="--at:${at}ms">${rows.map((p,i) =>
    `<div style="${cvars(p.color)};--shift:${(old.indexOf(p)-i)*100}%">
      ${avatarHtml(p,44)}<span>${esc(p.name)}</span>
      <b class="count-up" data-from="${p.before}" data-to="${p.total}" data-at="${at}">${p.total}</b>
    </div>`).join('')}</div>`;
}

export function renderResults(screen, { room, gameDef, results, mix = null, highlights = [], phoneUrl = '' }) {
  resetFx();
  lobbyShown = false;
  const fresh = lastCeremony !== results;
  lastCeremony = results;
  const entries = results.map((r) => {
    const p = room.get(r.id);
    return { id: r.id, place: r.place, name: p?.name ?? '?', color: p?.color ?? '#888', avatar: p?.avatar, score: r.scoreLabel ?? '', points: r.award, prefix: '+' };
  });
  const { html, winnerAt } = podium(entries, { start: 350, gap: 450, big: 112 });
  screen.innerHTML = `
    <div class="results ${mix ? 'mix-show' : ''} ceremony ${fresh ? '' : 'replay'}">
      <div class="res-head">
        <div class="kicker">Ergebnis</div>
        <h1 class="big">${esc(gameDef.icon)} ${esc(gameDef.title)}</h1>
      </div>
      ${html}
      ${mix ? mixStandings(room, results, winnerAt + 650) : ''}
      ${awardCards(room, highlights, winnerAt / 1000 + 0.6)}
      ${mix
        ? `<div class="mix-line"><span class="mix-badge">🎉 Party-Mix · Spiel ${mix.index} von ${mix.total}</span>
            ${mix.next ? `Als Nächstes: <b>${esc(mix.next)}</b>` : 'Gleich: <b>🏆 die große Siegerehrung</b>'}
            ${mix.hold ? '<span class="mix-count">· angehalten ⏸️</span>'
              : mix.blocked === 'midnight' ? '<span class="mix-count">· nach Mitternacht geht’s weiter 🎆</span>'
              : mix.blocked === 'away' ? '<span class="mix-count">· wartet, bis alle zurück sind</span>'
              : mix.waiting?.length ? `<span class="mix-count">· warte auf ${esc(mix.waiting.join(', '))} …</span>`
              : `<span class="mix-count" data-deadline="${mix.deadline}"></span>`}</div>`
        : `<div class="status-line">${room.leader ? `<b>${esc(room.leader.name)}</b> geht mit „Weiter“ zurück zur Lobby.` : ''}</div>`}
      ${remoteHint(mix ? (mix.next ? 'nächstes Spiel' : 'Siegerehrung') : 'zurück zur Lobby')}
      ${cornerJoin(phoneUrl)}
    </div>`;
  drawQr(phoneUrl);
  countUps(screen, fresh);
  if (fresh) {
    const winColors = entries.filter((e) => e.place === 1).map((e) => e.color);
    later(winnerAt + 250, () => fxConfetti()?.cannon(960, 1090, 70, 0, 50, [...winColors, '#ffcc33', '#ffffff']));
  }
  const count = screen.querySelector('.mix-count[data-deadline]');
  if (count) {
    const tick = () => {
      if (!count.isConnected) return;
      const left = Math.max(0, Math.ceil((Number(count.dataset.deadline) - Date.now()) / 1000));
      count.textContent = left ? `· weiter in ${left} s` : '';
      if (left) setTimeout(tick, 250);
    };
    tick();
  }
  return { winnerAt: fresh ? winnerAt : 0 };
}

/** Große Siegerehrung am Ende des Abends (bzw. des Party-Mix). */
export function renderFinale(screen, { room, awards = [], phoneUrl = '' }) {
  resetFx();
  lobbyShown = false;
  const st = room.standings();
  const key = `finale:${st.map((s) => `${s.id}=${s.total}`).join(',')}`;
  const fresh = lastCeremony !== key;
  lastCeremony = key;
  const winners = st.filter((x) => x.place === 1).map((x) => esc(x.name));
  const entries = st.map((s) => ({ ...s, points: s.total }));
  const { html, winnerAt } = podium(entries, { start: 700, gap: 1100, big: 140 });
  const shownAwards = awards.filter((a) => room.get(a.id)).slice(-3);
  screen.innerHTML = `
    <div class="results finale ceremony ${fresh ? '' : 'replay'}" data-winner-at="${fresh ? winnerAt : 0}">
      <div class="res-head">
        <div class="kicker">Der Abend ist entschieden</div>
        <div class="finale-title">🏆 Siegerehrung</div>
      </div>
      ${html}
      <div class="finale-winner" style="animation-delay:${winnerAt + 700}ms">${winners.length > 1 ? `${winners.join(' & ')} teilen sich den Sieg!` : `${winners[0] ?? ''} gewinnt den Abend!`}</div>
      ${awardCards(room, shownAwards, winnerAt / 1000 + 1.4)}
      <div class="status-line">${room.leader ? `<b>${esc(room.leader.name)}</b> geht mit „Weiter“ zurück zur Lobby.` : ''}</div>
      ${remoteHint('zurück zur Lobby')}
      ${cornerJoin(phoneUrl)}
    </div>`;
  drawQr(phoneUrl);
  countUps(screen, fresh);
  if (fresh) later(winnerAt + 300, () => celebrate(st.filter((s) => s.place === 1).map((s) => s.color)));
  return { winnerAt: fresh ? winnerAt : 0 };
}

/** Auszeichnungs-Kärtchen (z. B. „⚡ Schnellster Daumen“). */
function awardCards(room, list, delay = 0) {
  const items = (list ?? []).filter((a) => room.get(a.id));
  if (!items.length) return '';
  return `<div class="awards">${items.map((a, i) => {
    const p = room.get(a.id);
    return `<div class="award-card" style="animation-delay:${delay + i * 0.25}s; ${cvars(p.color)}">
      <span class="ic">${esc(a.icon)}</span>${avatarHtml(p, 52)}
      <div><div class="t">${esc(a.title)}</div><div class="x">${esc(a.text)}</div></div></div>`;
  }).join('')}</div>`;
}
