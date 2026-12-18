// TV-Bildschirme außerhalb der Spiele: Lobby und Siegerehrung.
import { MAX_PLAYERS } from '../core/room.js';
import { GAMES } from '../games/tv-registry.js';
import { esc } from './dom.js';
import { avatarHtml } from './avatar.js';

export function renderLobby(screen, { room, phoneUrl, popSeat, season, newYear = false, wifi = null }) {
  const leader = room.leader;
  const slots = Array.from({ length: MAX_PLAYERS }, (_, i) => {
    const p = room.players[i];
    if (!p) return `<div class="slot">Freier Platz</div>`;
    const isLeader = leader?.id === p.id;
    return `<div class="slot filled ${p.connected ? '' : 'offline'} ${popSeat === p.id ? 'pop' : ''}">
      ${avatarHtml(p, 96)}
      <div class="name">${esc(p.name)}</div>
      <div class="tag">${p.connected ? (isLeader ? '★ Spielleitung' : '&nbsp;') : '📱 getrennt'}</div>
    </div>`;
  }).join('');

  const standings = room.standings();
  const hasPoints = standings.some((s) => s.total > 0);

  screen.innerHTML = `
    <div class="lobby">
      <div class="join-card panel">
        <h2>Mitspielen</h2>
        ${offlineTv(phoneUrl)
          ? `<div class="qr no-net">📡<div>Der Fernseher ist nicht im WLAN.</div><div class="small">In den TV-Einstellungen mit dem WLAN verbinden – die Adresse erscheint dann hier.</div></div>`
          : wifi
            ? `<div class="qr-pair">
                <div><div class="step">① WLAN</div><div class="qr" id="qr-wifi"></div><div class="cap">${esc(wifi.ssid)}</div></div>
                <div><div class="step">② Mitspielen</div><div class="qr" id="qr"></div><div class="cap gold">${esc(shortUrl(phoneUrl) || '…')}</div></div>
              </div>`
            : `<div class="qr" id="qr"></div>
        <div class="url">${esc(shortUrl(phoneUrl) || '…')}</div>`}
        <div class="hint">${wifi ? 'Erst ① scannen (WLAN), dann ② – fertig.' : 'Handy ins gleiche WLAN, QR-Code scannen – fertig.'}<br>
        <span class="small">Klappt nicht? Gäste-WLAN und VPN am Handy ausschalten.</span></div>
      </div>
      <div class="lobby-right">
        <div class="lobby-title">
          <h1>${season && newYear ? 'Frohes<br><span class="gold">neues Jahr!</span>' : season ? 'Bereit fürs<br><span class="gold">neue Jahr?</span>' : 'Bereit für<br><span class="gold">die Party?</span>'}</h1>
          <div class="game-pills">${GAMES.map((g) => `<span class="gp">${g.icon} ${esc(g.title)}</span>`).join('')}</div>
        </div>
        <div class="slots">${slots}</div>
        <div class="status-line">${leader
          ? `<b>${esc(leader.name)}</b> wählt auf dem Handy ein Spiel aus.`
          : 'Warte auf Mitspieler …'}${room.players.some((p) => !p.connected)
          ? '<div class="sub-hint">Getrennt? Einfach mit gleichem Namen wieder beitreten.</div>' : ''}</div>
        <div class="standings panel">
          <h2>🏆 Abendwertung</h2>
          ${hasPoints
            ? `<ol>${standings.map((s) => `<li><span class="place">${s.place}.</span>${avatarHtml(s, 40)}${esc(s.name)}<span class="pts">${s.total}</span></li>`).join('')}</ol>`
            : '<p class="muted" style="font-size:26px">Noch keine Punkte. Für jedes Spiel gibt es Abendpunkte nach Platzierung – je mehr Mitspieler, desto mehr.</p>'}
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

export function renderResults(screen, { room, gameDef, results, mix = null, highlights = [], phoneUrl = '' }) {
  const medals = ['🥇', '🥈', '🥉', '🎗️'];
  const heights = { 1: 420, 2: 340, 3: 280, 4: 230 };
  const order = [...results].sort((a, b) => a.place - b.place);
  const arranged = order.length >= 2 ? [order[1], order[0], ...order.slice(2)] : order;
  screen.innerHTML = `
    <div class="results">
      <h1 class="big">${esc(gameDef.icon)} ${esc(gameDef.title)}</h1>
      <div class="podium">
        ${arranged.map((r, i) => {
          const p = room.get(r.id);
          return `<div class="step" style="height:${heights[r.place] ?? 230}px; border-top: 6px solid ${p?.color}; animation-delay:${i * 0.15}s">
            <div class="medal">${medals[r.place - 1] ?? ''}</div>
            ${p ? avatarHtml(p, 72) : ''}
            <div class="name">${esc(p?.name ?? '?')}</div>
            <div class="score">${esc(r.scoreLabel ?? '')}</div>
            <div class="award">+${r.award} Abendpunkte</div>
          </div>`;
        }).join('')}
      </div>
      ${awardCards(room, highlights, 1.2)}
      ${mix
        ? `<div class="mix-line"><span class="mix-badge">🎉 Party-Mix · Spiel ${mix.index} von ${mix.total}</span>
            ${mix.next ? `Als Nächstes: <b>${esc(mix.next)}</b>` : 'Gleich: <b>🏆 die große Siegerehrung</b>'}
            ${mix.hold ? '<span class="mix-count">· angehalten ⏸️</span>'
              : mix.blocked === 'midnight' ? '<span class="mix-count">· nach Mitternacht geht’s weiter 🎆</span>'
              : mix.blocked === 'away' ? '<span class="mix-count">· wartet, bis ihr zurück seid</span>'
              : mix.waiting?.length ? `<span class="mix-count">· warte auf ${esc(mix.waiting.join(', '))} …</span>`
              : `<span class="mix-count" data-deadline="${mix.deadline}"></span>`}</div>`
        : `<div class="status-line">${room.leader ? `<b>${esc(room.leader.name)}</b> geht mit „Weiter“ zurück zur Lobby.` : ''}</div>`}
      ${remoteHint(mix ? (mix.next ? 'nächstes Spiel' : 'Siegerehrung') : 'zurück zur Lobby')}
      ${cornerJoin(phoneUrl)}
    </div>`;
  drawQr(phoneUrl);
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
}

/** Große Siegerehrung am Ende des Abends (bzw. des Party-Mix). */
export function renderFinale(screen, { room, awards = [], phoneUrl = '' }) {
  const st = room.standings();
  const medals = ['🥇', '🥈', '🥉', '🎗️'];
  const heights = { 1: 400, 2: 320, 3: 260, 4: 210 };
  const arranged = st.length >= 2 ? [st[1], st[0], ...st.slice(2)] : st;
  const winners = st.filter((x) => x.place === 1).map((x) => esc(x.name));
  const delay = (r) => (r.place === 1 ? 2.4 : r.place === 2 ? 1.4 : 0.5);
  screen.innerHTML = `
    <div class="results finale">
      <div class="finale-title">🏆 Siegerehrung</div>
      <div class="podium">
        ${arranged.map((r) => `<div class="step" style="height:${heights[r.place] ?? 230}px; border-top: 6px solid ${r.color}; animation-delay:${delay(r)}s">
            <div class="medal">${medals[r.place - 1] ?? ''}</div>
            ${avatarHtml(r, r.place === 1 ? 120 : 84)}
            <div class="name">${esc(r.name)}</div>
            <div class="award">${r.total} Abendpunkte</div>
          </div>`).join('')}
      </div>
      ${awardCards(room, awards.filter((a) => room.get(a.id)).slice(-3), 4)}
      <div class="finale-winner" style="animation-delay:3.2s">${winners.length > 1 ? `${winners.join(' & ')} teilen sich den Sieg!` : `${winners[0] ?? ''} gewinnt den Abend!`}</div>
      <div class="status-line">${room.leader ? `<b>${esc(room.leader.name)}</b> geht mit „Weiter“ zurück zur Lobby.` : ''}</div>
      ${remoteHint('zurück zur Lobby')}
      ${cornerJoin(phoneUrl)}
    </div>`;
  drawQr(phoneUrl);
}

/** Auszeichnungs-Kärtchen (z. B. „⚡ Schnellster Daumen“). */
function awardCards(room, list, delay = 0) {
  const items = (list ?? []).filter((a) => room.get(a.id));
  if (!items.length) return '';
  return `<div class="awards">${items.map((a, i) => {
    const p = room.get(a.id);
    return `<div class="award-card" style="animation-delay:${delay + i * 0.25}s; border-color:${p.color}">
      <span class="ic">${esc(a.icon)}</span>${avatarHtml(p, 52)}
      <div><div class="t">${esc(a.title)}</div><div class="x">${esc(a.text)}</div></div></div>`;
  }).join('')}</div>`;
}
