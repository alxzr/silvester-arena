import { badge } from '../shared/art.js';
// Handy-Controller: zeigt, was der TV vorgibt (Nachrichten {type:'view', view, …}).
import { PlayerConnection } from '../shared/net.js';
import { PHONE_VIEWS } from '../games/phone-registry.js';
import { COLORS, drawStroke } from '../games/draw/shared.js';
import { esc, h, store, modal, confirmModal, unlockAudio, attention, vibrate, countdown } from './ui.js';
import { Sketch } from './sketch.js';
import { avatarHtml } from '../tv/avatar.js';
import { AVATAR_BGS, DEFAULT_BG, STICKERS, resolveBg, stickerStrokes } from '../shared/avatar-art.js';
import { keepAwake } from './awake.js';
import { ReactionBar } from './reactions.js';

keepAwake();

const deviceId = store.get('deviceId') || (() => {
  const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  store.set('deviceId', id);
  return id;
})();

const root = document.getElementById('view');
const meEl = document.getElementById('me');
const barRight = document.getElementById('bar-right');
let me = null;
let ctl = null;
let current = null; // { name, inst }
// Silvester-Optik am TV an? (Silvester-Modus „Aus“ bzw. außerhalb der Saison: „Party-Arena“ 🎉)
let season = store.get('season') !== '0';
const brand = () => (season ? 'Silvester-Arena' : 'Party-Arena');
const brandIcon = () => (season ? '🎆' : '🎉');
function setSeason(on) {
  on = !!on;
  if (on === season) return;
  season = on;
  store.set('season', on ? '1' : '0');
  document.title = brand();
  if (!me) meHtml = null; // Kopfzeile ohne Platz zeigt die Marke
  setMe(me, ctl);
  // Beitrittsseite zeigt die Marke groß – neu aufbauen (getippter Name bleibt über store/Eingabe erhalten)
  const kicker = root.querySelector('.hero-kicker');
  if (kicker) kicker.textContent = brand();
  const mark = root.querySelector('.hero-mark span');
  if (mark) mark.textContent = brandIcon();
}
document.title = brand();
if (!season) meEl.querySelector('.name').textContent = brand();

// Verbindungsbanner: erst „wird wiederhergestellt“, nach 15 s konkrete Hilfe
const connEl = document.getElementById('conn');
let connTimer = null;
const net = new PlayerConnection(deviceId, onMessage, (online, code) => {
  if (code === 4000) {
    // Dasselbe Handy hat die Arena in einem anderen Tab geöffnet – dieser Tab ist abgemeldet
    clearTimeout(connTimer);
    connEl.hidden = false;
    connEl.innerHTML = `<b>Die Arena ist in einem anderen Tab geöffnet.</b>
      <button class="small secondary" id="reconnect" style="margin-top:8px;width:100%">Hier weiterspielen</button>`;
    connEl.querySelector('#reconnect').onclick = () => location.reload();
    return;
  }
  if (code === 4003) {
    // Server-Grenze erreicht (PROTOCOL.md) – net.js versucht es selbst in 10 s wieder
    connEl.hidden = false;
    connEl.innerHTML = '<b>Zu viele Geräte verbunden.</b><br>Schließ die Arena auf Handys, die nicht mitspielen – es geht gleich automatisch weiter.';
    return;
  }
  const down = !online;
  if (!down) {
    clearTimeout(connTimer);
    connEl.hidden = true;
    return;
  }
  if (!connEl.hidden) return;
  connEl.hidden = false;
  connEl.textContent = 'Verbindung wird wiederhergestellt …';
  connTimer = setTimeout(() => {
    connEl.innerHTML = `<b>Keine Verbindung zum Fernseher.</b><br>Läuft die Arena-App am TV noch? Ist dein Handy im selben WLAN?
      <button class="small secondary" id="reconnect" style="margin-top:8px;width:100%">🔄 Neu verbinden</button>`;
    connEl.querySelector('#reconnect').onclick = () => location.reload();
  }, 15_000);
}, { beforeFlush: join });

// Reaktionsleiste (😂 👏 …) unter der Ansicht – flüchtig gesendet, alte Reaktionen werden nicht nachgeschickt
const reactBar = new ReactionBar({ root, send: (data) => net.sendVolatile(data) });

/** Kurze Meldung oben auf dem Handy (z. B. „Noch 10 Minuten bis Mitternacht“). */
function phoneToast(text) {
  const t = h(`<div class="phone-toast">${esc(text)}</div>`);
  document.body.append(t);
  vibrate([60, 40, 60]);
  setTimeout(() => t.remove(), 4500);
}

const api = {
  send: (data) => net.send(data),
  /** Spielaktion, wird bei kurzer Trennung nachgeschickt */
  game: (data) => net.send({ type: 'game', ...data }),
  /** flüchtige Spielaktion (z. B. Ziel-Vorschau) */
  gameVolatile: (data) => net.sendVolatile({ type: 'game', ...data }),
  me: () => me,
  attention,
};

function join() {
  const name = store.get('name');
  if (name) return net.sendRaw({ type: 'join', name });
  // Beitrittsseite schon offen → stehen lassen (halb getippter Name, Fokus); sonst leer zeigen
  if (current?.name !== 'join') show({ view: 'join', claimable: [] });
  // Jede Nachricht eines Geräts ohne Platz beantwortet der TV mit der Beitrittsseite samt freien Plätzen
  net.sendRaw({ type: 'hello' });
}

function onMessage(msg) {
  if (msg.type === 'hb') return;
  if (msg.season !== undefined) setSeason(msg.season);
  if (msg.me !== undefined) setMe(msg.me, msg.ctl);
  if (msg.paused !== undefined) setPaused(msg.paused);
  if (msg.react !== undefined) reactBar.setEnabled(msg.react);
  if (msg.type === 'rejoin') return join();
  if (msg.type === 'view') return show(msg);
  if (msg.type === 'event' && msg.event === 'toast') return phoneToast(String(msg.text ?? ''));
  if (msg.type === 'event' && msg.event === 'reactCool') return reactBar.cool(Number(msg.ms));
  if (msg.type === 'event') current?.inst?.event?.(msg);
}

let portrait = '';
let meHtml = null; // zuletzt gezeichnete Kopfzeile – nur bei Änderung neu bauen (Knöpfe nicht unter dem Finger tauschen)
function setMe(m, c) {
  if (!m || m.color !== me?.color) portrait = '';
  me = m;
  ctl = c ?? null;
  reactBar.setSeated(!!m);
  // Den Namen merken, den der TV vergeben hat (z. B. „Anna 2“) – sonst landet ein Wiedereinstieg per Name am falschen Platz
  if (m?.name && store.get('name') !== m.name) store.set('name', m.name);
  if (m) document.documentElement.style.setProperty('--me', m.color);
  const html = !m
    ? `<span class="dot"></span><span class="name">${brand()}</span>`
    : `${portrait ? `<img class="portrait" src="${esc(portrait)}" alt="">` : '<span class="dot"></span>'}<span class="name">${esc(m.name)}</span>${m.leader ? '<span class="badge">★ Spielleitung</span>' : ''}`;
  if (html !== meHtml) {
    meHtml = html;
    meEl.innerHTML = html;
  }
  renderBar();
}

function setPaused(text) {
  let bar = document.getElementById('pausebar');
  // Während der Pause verwirft der TV Eingaben – also gar nicht erst annehmen
  const was = document.body.classList.contains('is-paused');
  document.body.classList.toggle('is-paused', !!text);
  // Fokussierte Eingabe schließen – Enter würde sonst trotz Pause abschicken (der TV verwirft es)
  if (text && document.activeElement?.matches?.('input, textarea')) document.activeElement.blur();
  if (was !== !!text) current?.inst?.paused?.(!!text);
  if (!text) return bar?.remove();
  const key = `${!!ctl?.paused}|${text}`;
  if (bar?.dataset.key === key) {
    // Gleicher Stand: Leiste stehen lassen. Blieb „Weiter“ ohne Wirkung (TV pausiert weiter), wieder freigeben.
    const go = bar.querySelector('button');
    if (go?.disabled && Date.now() - Number(go.dataset.at) > 1500) go.disabled = false;
    return;
  }
  if (!bar) {
    bar = h('<div id="pausebar"></div>');
    document.body.append(bar);
  }
  bar.dataset.key = key;
  bar.innerHTML = `<span>⏸️ ${esc(text)}</span>`;
  if (ctl?.paused) {
    const go = h('<button class="small">▶️ Weiter</button>');
    go.onclick = () => {
      go.disabled = true;
      go.dataset.at = String(Date.now());
      net.send({ type: 'pause', on: false });
    };
    bar.append(go);
  }
}

let lastView = null; // zuletzt empfangene Ansicht (nur für den Test-Haken)
let renders = 0; // wie oft eine Ansicht neu aufgebaut wurde (Test-Haken)
function show(data) {
  const name = data.view;
  lastView = data;
  // Spielthema (Farben/Motive passend zur TV-Kulisse) – Lobby & Co. ohne Thema
  if (data.theme && /^[a-z]+$/.test(data.theme)) document.body.dataset.theme = data.theme;
  else delete document.body.dataset.theme;
  // Gleiche Ansicht erneut → aktualisieren statt neu aufbauen (Eingaben bleiben erhalten).
  // update() darf false liefern, wenn doch neu aufgebaut werden soll.
  if (current?.name === name && current.inst?.update && current.inst.update(data) !== false) return;
  current?.inst?.destroy?.();
  root.innerHTML = '';
  const factory = CORE_VIEWS[name] || PHONE_VIEWS[name];
  let inst = {};
  try {
    inst = factory ? factory(root, data, api) || {} : {};
  } catch (err) {
    root.innerHTML = `<div class="center"><h2>Hoppla</h2><p class="muted">${esc(err.message)}</p></div>`;
  }
  current = { name, inst };
  renders++;
  reactBar.setView(name, inst);
  if (document.body.classList.contains('is-paused')) inst.paused?.(true);
  renderBar();
}

/** Spielleitung: Menü mit Pause, Überspringen, Beenden, Ton. */
function renderBar() {
  // Der Knopf liest ctl erst beim Antippen – also nur tauschen, wenn er kommen oder gehen muss
  const want = !!(me?.leader && ctl);
  if (want === !!barRight.querySelector('button')) return;
  barRight.innerHTML = '';
  if (!want) return;
  const btn = h('<button class="small secondary" aria-label="Menü">☰ Menü</button>');
  btn.onclick = openLeaderMenu;
  barRight.append(btn);
}

async function openLeaderMenu() {
  const inGame = current?.name?.includes('.') || current?.name === 'spectate' || current?.name === 'rules';
  const buttons = [];
  if (inGame) {
    buttons.push({ label: ctl.paused ? '▶️ Weiter' : '⏸️ Pause', value: ctl.paused ? 'resume' : 'pause' });
    // „Zug“ nur in Spielen mit Zügen (Minigolf, Malen & Raten); Rundenspiele überspringen die Runde
    if (ctl.canSkip) buttons.push({ label: current?.name === 'rules' ? '⏭️ Regeln überspringen' : /^(golf|draw)\./.test(current?.name ?? '') ? '⏭️ Zug überspringen' : '⏭️ Überspringen', value: 'skip' });
  }
  buttons.push({ label: ctl.muted ? '🔊 Ton am TV an' : '🔇 Ton am TV aus', value: 'mute' });
  if (current?.name === 'lobby' && lobbyData) buttons.push({ label: '⚙️ Einstellungen', value: 'settings' });
  if (inGame) buttons.push({ label: '⏹️ Spiel beenden', value: 'abort', kind: 'danger' });
  buttons.push({ label: 'Schließen', value: null, kind: 'secondary' });
  const choice = await menuModal('Spielleitung', buttons);
  if (!choice) return;
  if (choice === 'settings') return openSettings();
  if (choice === 'abort') {
    if (ctl?.mix) {
      // Party-Mix: nur dieses Spiel auslassen oder den ganzen Mix beenden (dann gleich die Siegerehrung)
      const then = await menuModal('Spiel beenden?', [
        { label: '⏭️ Nur dieses Spiel überspringen', value: 'next' },
        { label: '🏆 Party-Mix beenden → Siegerehrung', value: 'finale', kind: 'danger' },
        { label: 'Abbrechen', value: null, kind: 'secondary' },
      ]);
      if (then) net.send({ type: 'abortGame', then });
      return;
    }
    if (await confirmModal('Spiel beenden?', 'Für dieses Spiel gibt es dann keine Abendpunkte.', 'Beenden')) net.send({ type: 'abortGame' });
    return;
  }
  if (choice === 'pause' || choice === 'resume') return net.send({ type: 'pause', on: choice === 'pause' });
  if (choice === 'mute') return net.send({ type: 'mute', on: !ctl?.muted });
  net.send({ type: choice });
}

function menuModal(title, buttons) {
  return new Promise((resolve) => {
    const back = h(`<div class="modal-back"><div class="modal card"><h2>${esc(title)}</h2><div class="sheet"></div></div></div>`);
    const done = (v) => { back.remove(); resolve(v); };
    for (const b of buttons) {
      const el = h(`<button class="${b.kind ?? ''}">${esc(b.label)}</button>`);
      el.onclick = () => done(b.value);
      back.querySelector('.sheet').append(el);
    }
    back.addEventListener('click', (e) => { if (e.target === back) done(null); });
    document.body.append(back);
  });
}

// ---- Allgemeine Ansichten ----------------------------------------------------------
function claimButtons(list) {
  if (!list?.length) return null;
  const box = h(`<div class="claim-list"><p class="muted">Oder einen freien Platz übernehmen (z. B. nach Handywechsel):</p></div>`);
  for (const c of list) {
    const b = h(`<button class="secondary"><span style="color:${c.color}">●</span> Ich bin ${esc(c.name)}</button>`);
    b.onclick = () => {
      unlockAudio();
      store.set('name', c.name);
      net.send({ type: 'claim', seat: c.id });
    };
    box.append(b);
  }
  return box;
}

const CORE_VIEWS = {
  join(el, d) {
    let claim = null;
    const wrap = h(`
      <div class="center join-hero">
        <div class="hero-mark"><span>${brandIcon()}</span></div>
        <div class="hero-kicker">${brand()}</div>
        <h1>Willkommen!</h1>
        <p class="muted">Wie heißt du?</p>
        <input type="text" id="name" maxlength="12" placeholder="Dein Name" autocomplete="off" enterkeyhint="go">
        <button id="go" style="width:100%">Mitspielen</button>
      </div>`);
    el.append(wrap);
    claim = claimButtons(d.claimable);
    if (claim) wrap.append(claim);
    const input = el.querySelector('#name');
    input.value = store.get('name') || '';
    const go = () => {
      const name = input.value.trim();
      if (!name) return input.focus();
      unlockAudio();
      store.set('name', name);
      net.send({ type: 'join', name });
    };
    el.querySelector('#go').onclick = go;
    input.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    // Erneut (Reconnect, Antwort des TV) → nur die freien Plätze auffrischen, getippter Name bleibt
    return {
      update(nd) {
        claim?.remove();
        claim = claimButtons(nd.claimable);
        if (claim) wrap.append(claim);
        return true;
      },
    };
  },

  full(el, d) {
    const wrap = h(`<div class="center"><div class="big-emoji">🙈</div><h1>Alle Plätze belegt</h1>
      <p class="muted">Mehr als vier passen leider nicht rein.</p></div>`);
    el.append(wrap);
    const claim = claimButtons(d.claimable);
    if (claim) wrap.append(claim);
    const retry = h('<button>Nochmal versuchen</button>');
    retry.onclick = join;
    wrap.append(retry);
    const other = h('<button class="secondary small">Anderer Name</button>');
    other.onclick = () => { store.set('name', ''); show({ view: 'join', claimable: d.claimable }); };
    wrap.append(other);
  },

  nameTaken(el, d) {
    const s = d.seat;
    const wrap = h(`<div class="center"><div class="big-emoji">🤔</div><h1>${esc(s.name)} spielt schon mit</h1>
      <p class="muted">Bist du das – mit neuem Handy? Dann übernimm deinen Platz samt Punkten.</p></div>`);
    const take = h(`<button style="width:100%"><span style="color:${s.color}">●</span> Ja, Platz übernehmen</button>`);
    take.onclick = () => { unlockAudio(); net.send({ type: 'claim', seat: s.id, force: true }); };
    const fresh = h('<button class="secondary" style="width:100%">Nein, ich bin jemand anderes</button>');
    fresh.onclick = () => { unlockAudio(); net.send({ type: 'join', name: store.get('name') || s.name, asNew: true }); };
    wrap.append(take, fresh);
    el.append(wrap);
  },

  replaced(el) {
    // anderes Handy hat den Platz übernommen → nicht automatisch neu beitreten
    store.set('name', '');
    const wrap = h(`<div class="center"><div class="big-emoji">📱➡️📱</div><h1>Platz übernommen</h1>
      <p class="muted">Auf deinem Platz spielt jetzt ein anderes Handy.</p></div>`);
    const again = h('<button class="secondary">Neu mitspielen</button>');
    again.onclick = () => show({ view: 'join', claimable: [] });
    wrap.append(again);
    el.append(wrap);
  },

  lobby: lobbyView,

  spectate(el, d) {
    el.append(h(`<div class="center"><div class="wait-orb"><span>🍿</span></div><h1>${esc(d.game)} läuft</h1>
      <p class="muted">Beim nächsten Spiel bist du dabei!</p></div>`));
  },

  rules(el, d) {
    const leader = !!me?.leader;
    el.append(h(`<div class="center rules-phone">
      ${badge(d.gameId)}
      <h1>${esc(d.game)}</h1>
      <div class="opt-label">So geht’s</div>
      <ol>${(d.rules ?? []).map((r) => `<li>${esc(r)}</li>`).join('')}</ol>
      ${leader ? '<button id="go" style="width:100%">Los geht’s!</button>' : '<p class="muted">Gleich geht’s los …</p>'}
    </div>`));
    el.querySelector('#go')?.addEventListener('click', (e) => {
      if (e.currentTarget.disabled) return;
      const btn = e.currentTarget;
      btn.disabled = true; // Doppeltipp schickt nur ein „Los“
      net.send({ type: 'skip' });
      setTimeout(() => { btn.disabled = false; }, 1500); // vom TV verworfen (Pause)? Dann wieder antippbar
    });
    // Sync-Welle mit derselben Regelkarte → stehen lassen (Knopf nicht unter dem Finger tauschen)
    return { update: (nd) => nd.gameId === d.gameId && nd.game === d.game && !!me?.leader === leader };
  },

  results(el, d) {
    const medal = ['🥇', '🥈', '🥉', '🎗️'][d.place - 1] ?? '🎉';
    el.append(h(`<div class="center result-phone place-${d.place ?? 0}">
      <div class="medal-orb"><span class="big-emoji">${medal}</span></div>
      <h1>${d.place ? `Platz ${d.place}` : 'Spiel beendet'}</h1>
      <p class="muted">${esc(d.scoreLabel)}</p>
      <p class="pts-line"><b class="gold">+${d.award}</b> ${d.award === 1 ? 'Abendpunkt' : 'Abendpunkte'} · gesamt <b>${d.total}</b></p>
      ${(d.highlights ?? []).map((x) => `<p class="award-pill">🏅 ${esc(x)}</p>`).join('')}
      ${d.mix ? `<p class="muted">🎉 Party-Mix · Spiel ${d.mix.index}/${d.mix.total}<br>${d.mix.next ? `Als Nächstes: <b>${esc(d.mix.next)}</b>` : 'Gleich: 🏆 Siegerehrung'}<br><span id="mixcount"></span></p>` : ''}
      ${me?.leader ? `<button id="next" style="width:100%">${d.mix ? (d.mix.next ? 'Nächstes Spiel' : 'Zur Siegerehrung') : 'Weiter'}</button>` : '<p class="muted">Gleich geht’s weiter …</p>'}
      ${me?.leader && d.mix ? `<button id="hold" class="secondary small">${d.mix.hold ? '▶️ Automatisch weiter' : '⏸️ Kurz anhalten'}</button>` : ''}
      ${me?.leader && d.mix?.next ? '<button id="endmix" class="secondary small">🏆 Party-Mix beenden</button>' : ''}
    </div>`));
    once(el.querySelector('#next'), () => net.send({ type: 'continue', from: 'results' }));
    el.querySelector('#endmix')?.addEventListener('click', async () => {
      if (await confirmModal('Party-Mix beenden?', 'Die übrigen Spiele fallen weg – es geht direkt zur Siegerehrung.', 'Zur Siegerehrung')) net.send({ type: 'finale' });
    });
    el.querySelector('#hold')?.addEventListener('click', () => net.send({ type: 'pause', on: !d.mix.hold }));
    if (me?.leader && d.away?.length) {
      const box = h(`<div class="card" style="margin-top:16px;text-align:left"><div class="opt-label">Nicht mehr da?</div></div>`);
      for (const p of d.away) {
        const row = h(`<div class="row"><span style="flex:1">${esc(p.name)}</span><button class="small danger">Platz freigeben</button></div>`);
        row.querySelector('button').onclick = async () => {
          if (await confirmModal(`${p.name} entfernen?`, 'Die Abendpunkte dieses Platzes gehen verloren.', 'Entfernen')) net.send({ type: 'kick', seat: p.id });
        };
        box.append(row);
      }
      el.querySelector('.center').append(box);
    }
    const mc = el.querySelector('#mixcount');
    let stop = () => {};
    if (mc && d.mix) {
      if (d.mix.hold) mc.textContent = 'angehalten ⏸️';
      else if (d.mix.blocked === 'midnight') mc.textContent = 'nach Mitternacht geht’s weiter 🎆';
      else if (d.mix.blocked === 'away') mc.textContent = 'wartet, bis alle zurück sind 📱';
      else if (d.mix.waiting?.length) mc.textContent = `warte auf ${d.mix.waiting.join(', ')} …`;
      else if (d.mix.remaining) stop = countdown(d.mix.remaining, 0, (left) => { mc.textContent = left ? `weiter in ${Math.ceil(left / 1000)} s` : ''; });
    }
    if (d.place === 1 && celebrateOnce(`results-${d.game ?? ''}-${d.total}`)) vibrate([80, 60, 80]);
    return { destroy: () => stop() };
  },

  finale(el, d) {
    const medal = ['🥇', '🥈', '🥉', '🎗️'][d.place - 1] ?? '🎉';
    const text = d.place === 1 ? (d.winners > 1 ? 'Ihr teilt euch den Sieg!' : 'Du gewinnst den Abend!') : d.place ? `Platz ${d.place} von ${d.count}` : 'Siegerehrung';
    el.append(h(`<div class="center result-phone finale-phone place-${d.place ?? 0}">
      <div class="medal-orb big"><span class="big-emoji">${medal}</span></div>
      <h1>${esc(text)}</h1>
      <p class="pts-line"><b class="gold">${d.total}</b> ${d.total === 1 ? 'Abendpunkt' : 'Abendpunkte'}</p>
      ${(d.awards ?? []).map((x) => `<p class="award-pill">🏅 ${esc(x)}</p>`).join('')}
      <p class="muted">Schau auf den Fernseher! ${brandIcon()}</p>
      ${me?.leader ? '<button id="next" style="width:100%">Zurück zur Lobby</button>' : ''}
    </div>`));
    once(el.querySelector('#next'), () => net.send({ type: 'continue', from: 'finale' }));
    if (d.place === 1 && celebrateOnce(`finale-${d.total}`)) { vibrate([100, 60, 100, 60, 400]); attention(); }
  },

  midnight(el, d) {
    const render = (x) => {
      el.innerHTML = '';
      if (x.happy) {
        el.append(h(`<div class="center midnight-phone happy"><div class="big-emoji pulse">🥂</div><h1>Frohes neues Jahr!</h1>
          <p class="ny-year">${x.happy}</p><button id="rocket">🚀 Meine Rakete starten</button></div>`));
        const launch = el.querySelector('#rocket');
        launch.onclick = () => {
          net.send({ type:'rocket' });
          launch.disabled = true;
          vibrate(60);
          setTimeout(() => { launch.disabled = false; }, 1250);
        };
        if (celebrateOnce(`happy-${x.happy}`)) {
          vibrate([200, 100, 200, 100, 600]);
          attention();
        }
      } else {
        el.append(h(`<div class="center midnight-phone"><div class="big-emoji pulse">⏳</div><h1>Gleich ist Mitternacht!</h1>
          <div class="big-count gold" id="count"></div>
          <p class="muted">Schau auf den Fernseher und zähl laut mit!</p></div>`));
      }
    };
    render(d);
    return {
      update: render,
      event(msg) {
        if (msg.event !== 'countdown') return;
        const c = el.querySelector('#count');
        if (c) {
          c.textContent = msg.s;
          c.classList.remove('tick');
          void c.offsetWidth; // Animation neu starten
          c.classList.add('tick');
        }
        vibrate(msg.s <= 3 ? 120 : 40);
      },
    };
  },
};

/** Knopf nach dem ersten Tipp sperren (Doppeltipp, Nachschicken nach Funkloch); die nächste Ansicht baut ihn neu. */
function once(btn, fn) {
  btn?.addEventListener('click', () => {
    if (btn.disabled) return;
    btn.disabled = true;
    fn();
  });
}

/** Jubel (Vibration, Ton) nur einmal je Anlass – nicht bei jeder Neusynchronisation wieder. */
const celebrated = new Set();
function celebrateOnce(key) {
  if (celebrated.has(key)) return false;
  celebrated.add(key);
  return true;
}

// ---- Lobby ----------------------------------------------------------------------------
let sub = null; // 'words' | 'avatar' | null
let lobbyData = null; // letzte Lobby-Ansicht (für das Einstellungsblatt)
let settings = null; // offenes Einstellungsblatt { update(d), close() }

const MUSIC_LEVELS = [['off', 'Aus'], ['quiet', 'Leise'], ['normal', 'Normal']];
const SEASON_MODES = [['auto', 'Automatisch'], ['on', 'An'], ['off', 'Aus']];
const SEASON_NOTE = {
  auto: 'Vom 26. Dezember bis Neujahr im Silvester-Look mit Countdown und Mitternachts-Feuerwerk zum Jahreswechsel – sonst als Party-Arena.',
  on: 'Silvester-Look das ganze Jahr: Lichterkette, Partyhüte, Silvester-Fragen. Countdown und Feuerwerk gibt es nur zum echten Jahreswechsel.',
  off: 'Ganzjährige Party-Arena ohne Countdown, Mitternachts-Feuerwerk, Silvester-Deko und Silvester-Fragen.',
};

/** Segment-Auswahl (eine Option aktiv) mit aria-pressed; onPick(value) beim Antippen. */
function segment(label, choices, value, onPick) {
  const seg = h(`<div class="seg" role="group" aria-label="${esc(label)}"></div>`);
  for (const [v, text] of choices) {
    const b = h(`<button data-v="${esc(v)}">${esc(text)}</button>`);
    b.onclick = () => { setSegment(seg, v); onPick(v); };
    seg.append(b);
  }
  setSegment(seg, value);
  return seg;
}
function setSegment(seg, value) {
  for (const b of seg.children) {
    const on = b.dataset.v === value;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
}
/** Schalter An/Aus (aria-pressed) */
function setSwitch(btn, on) {
  btn.setAttribute('aria-pressed', String(on));
  btn.querySelector('.sw-state').textContent = on ? 'An' : 'Aus';
}

async function askWifi(d) {
  const ssid = await modal({ title: 'WLAN für Gäste', text: 'Name des WLANs – der Fernseher zeigt dazu einen QR-Code, mit dem Gäste direkt ins WLAN kommen. Leer lassen zum Ausblenden.', input: { value: d.wifiSsid, maxLength: 32, plain: true, placeholder: 'z. B. FritzBox 7590' }, buttons: [{ label: 'Abbrechen', value: null, kind: 'secondary' }, { label: 'Weiter', value: 'ok' }] });
  if (ssid === null) return;
  if (!ssid) return net.send({ type: 'setWifi', ssid: '' });
  const pass = await modal({ title: 'WLAN-Passwort', text: 'Steht dann im QR-Code auf dem Fernseher. Leer lassen bei offenem WLAN.', input: { maxLength: 63, plain: true }, buttons: [{ label: 'Abbrechen', value: null, kind: 'secondary' }, { label: 'Anzeigen', value: 'ok' }] });
  if (pass === null) return;
  net.send({ type: 'setWifi', ssid, pass });
}

const otherPlayers = (d) => d.players.filter((p) => p.connected && p.id !== d.myId);

async function handOff(d) {
  const others = otherPlayers(d);
  if (!others.length) return;
  const to = await menuModal('Spielleitung abgeben an …', [...others.map((p) => ({ label: p.name, value: p.id })), { label: 'Abbrechen', value: null, kind: 'secondary' }]);
  if (to) net.send({ type: 'setLeader', seat: to });
}

/**
 * Einstellungsblatt der Spielleitung (Ton, Anzeige, Modus, Abend). Der Zustand kommt live vom TV
 * (Lobby-Ansicht: audio, display, seasonMode) und wird im offenen Blatt nachgeführt, ohne es neu aufzubauen.
 */
function openSettings() {
  if (settings) return;
  if (!lobbyData || !me?.leader) return;
  const back = h(`<div class="modal-back sheet-back"><div class="modal card settings-sheet" role="dialog" aria-modal="true" aria-labelledby="set-title">
    <div class="set-head"><h2 id="set-title">⚙️ Einstellungen</h2><button class="secondary set-close" aria-label="Einstellungen schließen">✕</button></div>
    <div class="settings-body">
      <section class="set-sec"><h3 class="opt-label">🔊 Ton am Fernseher</h3>
        <button class="set-item set-muted" hidden><span class="set-txt"><b>🔇 Ton am TV ist aus</b><small>Antippen, um den Ton wieder einzuschalten</small></span></button>
        <div class="set-item"><div class="set-txt"><b>Musik</b></div><div data-slot="music"></div></div>
        <button class="set-item set-switch" data-k="fx"><span class="set-txt"><b>Soundeffekte</b><small>Klicks, Jubel und Signale im Spiel</small></span><span class="switch"><span class="sw-state"></span></span></button>
      </section>
      <section class="set-sec"><h3 class="opt-label">📺 Anzeige</h3>
        <button class="set-item set-switch" data-k="eco"><span class="set-txt"><b>Effekte reduzieren</b><small>Weniger Feuerwerk und Glitzer – für langsame Fernseher</small></span><span class="switch"><span class="sw-state"></span></span></button>
        <button class="set-item set-switch" data-k="oled"><span class="set-txt"><b>TV dimmen, wenn nichts passiert</b><small>Dunkelt nach einer Weile ohne Eingabe ab – schont OLED-Bildschirme</small></span><span class="switch"><span class="sw-state"></span></span></button>
        <button class="set-item set-switch" data-k="react"><span class="set-txt"><b>Reaktionen am TV</b><small>😂 👏 🔥 vom Handy steigen am Fernseher auf</small></span><span class="switch"><span class="sw-state"></span></span></button>
      </section>
      <section class="set-sec"><h3 class="opt-label">🎆 Modus</h3>
        <div class="set-item set-col"><div class="set-txt"><b>Silvester-Modus</b></div><div data-slot="season"></div><p class="set-note"></p></div>
      </section>
      <section class="set-sec"><h3 class="opt-label">🌙 Abend</h3>
        <button class="secondary set-act" data-a="wifi">📶 <span>WLAN für Gäste</span><small></small></button>
        <button class="secondary set-act" data-a="leader">👑 <span>Spielleitung abgeben</span><small></small></button>
        <button class="danger set-act" data-a="reset">🗑️ <span>Abendwertung zurücksetzen</span><small>Alle Punkte auf 0, Galerie leeren</small></button>
        <button class="danger set-act" data-a="fame">🏆 <span>Ruhmeshalle zurücksetzen</span><small>Siege, Orden und Rekorde aller Abende löschen</small></button>
      </section>
    </div>
  </div></div>`);
  const d0 = lobbyData;
  const music = segment('Musik', MUSIC_LEVELS, d0.audio?.music ?? 'quiet', (v) => net.send({ type: 'audio', kind: 'music', value: v }));
  back.querySelector('[data-slot="music"]').replaceWith(music);
  const season = segment('Silvester-Modus', SEASON_MODES, d0.seasonMode ?? 'auto', (v) => {
    back.querySelector('.set-note').textContent = SEASON_NOTE[v];
    net.send({ type: 'season', mode: v });
  });
  back.querySelector('[data-slot="season"]').replaceWith(season);
  const sw = (k) => back.querySelector(`.set-switch[data-k="${k}"]`);
  const mutedRow = back.querySelector('.set-muted');
  mutedRow.onclick = () => net.send({ type: 'mute', on: false });
  sw('fx').onclick = () => {
    const on = sw('fx').getAttribute('aria-pressed') !== 'true';
    setSwitch(sw('fx'), on);
    net.send({ type: 'audio', kind: 'fx', value: on ? 'normal' : 'off' });
  };
  for (const k of ['eco', 'oled', 'react']) {
    sw(k).onclick = () => {
      const on = sw(k).getAttribute('aria-pressed') !== 'true';
      setSwitch(sw(k), on);
      net.send({ type: 'display', option: k, on });
    };
  }
  const act = (a) => back.querySelector(`[data-a="${a}"]`);
  act('wifi').onclick = () => askWifi(lobbyData);
  act('leader').onclick = () => handOff(lobbyData);
  act('reset').onclick = async () => {
    if (await confirmModal('Abendwertung zurücksetzen?', 'Alle Abendpunkte gehen auf 0, und die Galerie wird geleert.', 'Zurücksetzen')) net.send({ type: 'resetTotals' });
  };
  act('fame').onclick = async () => {
    if (await confirmModal('Ruhmeshalle zurücksetzen?', 'Alle Siege, Orden und Rekorde aller bisherigen Abende sind dann weg – und zwar endgültig.', 'Alles löschen')) net.send({ type: 'fameReset' });
  };

  const update = (d) => {
    mutedRow.hidden = !d.muted;
    setSegment(music, d.audio?.music ?? 'quiet');
    setSwitch(sw('fx'), (d.audio?.fx ?? 'normal') !== 'off');
    setSwitch(sw('eco'), !!d.display?.eco);
    setSwitch(sw('oled'), !!d.display?.oled);
    setSwitch(sw('react'), d.display?.react !== false);
    const mode = SEASON_NOTE[d.seasonMode] ? d.seasonMode : 'auto';
    setSegment(season, mode);
    back.querySelector('.set-note').textContent = SEASON_NOTE[mode];
    act('wifi').querySelector('small').textContent = d.wifiSsid ? `Am Fernseher: „${d.wifiSsid}“ – ändern oder ausblenden` : 'QR-Code am Fernseher, damit Gäste ins WLAN kommen';
    const others = otherPlayers(d);
    act('leader').disabled = !others.length;
    act('leader').querySelector('small').textContent = others.length ? `An ${others.map((p) => p.name).join(', ')}` : 'Noch niemand sonst verbunden';
  };
  update(d0);

  const close = () => {
    back.remove();
    removeEventListener('keydown', onKey);
    settings = null;
  };
  const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.modal-back:not(.sheet-back)')) close(); };
  addEventListener('keydown', onKey);
  back.querySelector('.set-close').onclick = close;
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  document.body.append(back);
  back.querySelector('.set-close').focus({ preventScroll: true });
  settings = { update, close };
}

/** Bringt ein Element in der Lobby-Liste ganz ins Bild (bei sehr hohen Karten: Kopf oben). */
function reveal(el) {
  const sc = el.closest('.scroll');
  if (!sc) return;
  const r = el.getBoundingClientRect();
  const s = sc.getBoundingClientRect();
  const pad = 10;
  let top = null;
  if (r.height > s.height - 2 * pad || r.top < s.top + pad) top = sc.scrollTop + r.top - s.top - pad;
  else if (r.bottom > s.bottom - pad) top = sc.scrollTop + r.bottom - s.bottom + pad;
  if (top !== null) sc.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/** Party-Mix: mehrere Spiele am Stück, danach Siegerehrung. Spiele per Chip ab-/anwählen. */
function mixCard(d) {
  let count = Number(store.get('mixCount')) || 5;
  // Einträge werden beim Antippen direkt geändert: bestätigt der TV, gibt es nichts neu aufzubauen;
  // lehnt er ab, unterscheidet sich seine Antwort und die Lobby zeigt wieder den echten Stand
  const games = d.mix ?? [];
  const players = d.players.filter((p) => p.connected).length;
  const card = h(`<div class="card game-card mix-card">
    <div class="head"><span class="icon">🎉</span><div><h2>Party-Mix</h2>
    <div class="blurb">Kurze Runden am Stück – am Ende die große Siegerehrung.</div></div></div>
    <div><div class="opt-label">Anzahl Spiele</div><div class="seg mix-count" role="group" aria-label="Anzahl Spiele"></div></div>
    <div><div class="opt-label mix-label"></div><div class="mix-chips"></div><div class="mix-note"></div></div>
  </div>`);
  const seg = card.querySelector('.mix-count');
  for (const n of [3, 5, 7]) {
    const b = h(`<button data-v="${n}">${n}</button>`);
    b.onclick = () => {
      count = n;
      store.set('mixCount', String(n));
      setSegment(seg, String(n));
    };
    seg.append(b);
  }
  setSegment(seg, String(count));
  const start = h('<button class="mix-start">Party starten! 🎉</button>');
  const chips = card.querySelector('.mix-chips');
  const note = card.querySelector('.mix-note');
  const refresh = () => {
    const picked = games.filter((g) => g.on);
    const ready = picked.filter((g) => g.fits);
    card.querySelector('.mix-label').textContent = `Spiele im Mix · ${picked.length} von ${games.length}`;
    start.disabled = !ready.length;
    note.textContent = !ready.length
      ? `Keins der gewählten Spiele passt zu ${players} ${players === 1 ? 'Person' : 'Leuten'}.`
      : games.some((g) => !g.fits) ? `Ausgegraut: passt nicht zu ${players} ${players === 1 ? 'Person' : 'Leuten'}.` : '';
    for (const b of chips.children) {
      const g = games.find((x) => x.id === b.dataset.id);
      b.classList.toggle('on', g.on);
      b.setAttribute('aria-pressed', String(g.on));
    }
  };
  for (const g of games) {
    const b = h(`<button class="mix-chip ${g.fits ? '' : 'unfit'}" data-id="${esc(g.id)}" title="${esc(g.title)}" aria-label="${esc(g.title)}${g.fits ? '' : ' (passt gerade nicht)'}"><span class="ic" aria-hidden="true">${esc(g.icon)}</span>${esc(g.label)}</button>`);
    b.onclick = () => {
      if (g.on && games.filter((x) => x.on).length <= 2) {
        b.classList.remove('nope');
        void b.offsetWidth;
        b.classList.add('nope');
        vibrate(40);
        return phoneToast('Mindestens zwei Spiele bleiben im Mix');
      }
      g.on = !g.on;
      refresh();
      net.send({ type: 'mixPick', game: g.id, on: g.on });
    };
    chips.append(b);
  }
  refresh();
  start.onclick = async () => { if (await okToStart(d)) net.send({ type: 'startMix', count }); };
  card.append(start);
  if (d.hasPoints) {
    const fin = h('<button class="secondary">🏆 Siegerehrung jetzt zeigen</button>');
    fin.onclick = () => net.send({ type: 'finale' });
    card.append(fin);
  }
  return card;
}

/** Ist ein Platz erst kurz getrennt (Handy gesperrt?), vor dem Start nachfragen – sonst schaut er das ganze Spiel nur zu. */
async function okToStart(d) {
  const away = d.players.filter((p) => !p.connected && p.recent).map((p) => p.name);
  if (!away.length) return true;
  const who = away.length === 1 ? `${away[0]} ist` : `${away.slice(0, -1).join(', ')} und ${away[away.length - 1]} sind`;
  return confirmModal(`${who} gerade nicht verbunden – trotzdem starten?`, 'Wer nicht verbunden ist, schaut bei diesem Spiel nur zu.', 'Trotzdem starten');
}

/** Warteansicht für Mitspieler: wer leitet, was gerade ausgewählt wird. */
function waitCard(d) {
  const game = d.selection ? d.games.find((g) => g.id === d.selection) : null;
  const leader = d.players.find((p) => p.id === d.leaderId);
  const who = esc(d.leaderName || 'Die Spielleitung');
  return h(`<div class="card wait-card ${game ? 'picking' : ''}">
    ${game ? `<div class="wait-pick">${badge(game.id)}</div>` : '<div class="wait-orb"><span>🎮</span></div>'}
    <div class="wait-lead">${leader ? `<span class="pchip lead-chip" style="--pc:${leader.color}">${leader.thumb?.startsWith('data:image/') ? `<img class="ini" src="${esc(leader.thumb)}" alt="">` : `<span class="ini">${esc(leader.name?.[0]?.toUpperCase() ?? '?')}</span>`}${esc(leader.name)}<span class="lead" aria-hidden="true">★</span></span>` : ''}<span class="muted">leitet das Spiel</span></div>
    <h2>${game ? `${who} schaut sich <span class="gold">${esc(game.title)}</span> an` : `${who} wählt gleich ein Spiel aus`}</h2>
    <p class="muted wait-blurb">${game ? esc(game.blurb) : 'Schau auf den Fernseher – gleich geht’s los!'}</p>
    <div class="dots" aria-hidden="true"><i></i><i></i><i></i></div>
  </div>`);
}

function lobbyView(el, data) {
  const optState = JSON.parse(store.get('options') || '{}');
  let d = data;
  let selected = data.selection;
  let sketch = null;
  lobbyData = data;

  function render() {
    sketch?.destroy();
    sketch = null;
    el.innerHTML = '';
    const thumb = d.players.find(p => p.id === d.myId)?.thumb;
    portrait = thumb?.startsWith('data:image/') ? thumb : '';
    setMe(me, ctl);
    if (sub === 'words') return renderWords();
    if (sub === 'avatar') return renderAvatar();
    const players = d.players.map((p) => `<span class="pchip ${p.connected ? '' : 'off'} ${p.id === d.myId ? 'me' : ''}" style="--pc:${p.color}">${p.thumb?.startsWith('data:image/') ? `<img class="ini" src="${esc(p.thumb)}" alt="">` : `<span class="ini">${esc(p.name?.[0]?.toUpperCase() ?? '?')}</span>`}${esc(p.name)}${p.id === d.leaderId ? '<span class="lead" title="Spielleitung">★</span>' : ''}</span>`).join('');
    const wrap = h(`<div class="scroll lobby-phone"></div>`);
    wrap.append(h(`<div class="card lobby-card"><div class="lobby-top"><div class="opt-label">Dabei · ${d.players.filter((p) => p.connected).length} von 4</div>
      <div class="my-pts">Deine Abendpunkte <b class="gold">${d.total}</b></div></div><div class="players">${players}</div></div>`));

    if (!me?.hasAvatar) {
      const nudge = h(`<button class="secondary avatar-nudge"><span class="nudge-ic">🎨</span><span><b>Mal dir einen Avatar!</b><small>Erscheint auf dem Fernseher</small></span></button>`);
      nudge.onclick = () => { sub = 'avatar'; render(); };
      wrap.append(nudge);
    }

    if (me?.leader) {
      const tools = h('<div class="lead-tools"></div>');
      const setBtn = h('<button class="secondary" id="settings-open">⚙️ Einstellungen</button>');
      setBtn.onclick = openSettings;
      tools.append(setBtn);
      // Ruhmeshalle am TV öffnen/schließen (nicht gleichzeitig mit der Galerie)
      if (d.page == null) {
        const fameBtn = h(`<button class="secondary" id="fame-open">${d.fame ? '🏆 Ruhmeshalle schließen' : '🏆 Ruhmeshalle'}</button>`);
        fameBtn.onclick = () => net.send({ type: 'fame', open: !d.fame });
        tools.append(fameBtn);
      }
      if (d.pages && !d.fame) {
        const galleryButton = (label, page, aria) => {
          const btn = h(`<button class="secondary" ${aria ? `aria-label="${aria}"` : ''}>${label}</button>`);
          btn.onclick = () => net.send({ type: 'gallery', page });
          tools.append(btn);
        };
        if (d.page == null) galleryButton('🖼 Galerie des Abends', 0);
        else {
          tools.classList.add('gallery-open');
          if (d.page > 0) galleryButton('←', d.page - 1, 'Vorige Seite');
          galleryButton('Galerie schließen', null);
          if (d.page + 1 < d.pages) galleryButton('→', d.page + 1, 'Nächste Seite');
        }
      }
      wrap.append(tools);
      wrap.append(mixCard(d));
      wrap.append(h(`<h2 class="sec-title">Oder ein einzelnes Spiel</h2>`));
      const grid = h('<div class="catalog"></div>');
      wrap.append(grid);
      for (const g of d.games) {
        const opts = optState[g.id] || (optState[g.id] = {});
        const card = h(`<div class="card game-card ${g.playable ? '' : 'locked'}">
          <button class="head secondary" aria-expanded="${selected === g.id}">${badge(g.id)}<span>${esc(g.title)}</span></button>
          <div class="blurb">${esc(g.blurb)}</div>
        </div>`);
        for (const o of g.options) {
          if (!o.choices.some((c) => c.value === opts[o.key])) opts[o.key] = o.default;
          const seg = h(`<div><div class="opt-label">${esc(o.label)}</div><div class="seg" role="group" aria-label="${esc(o.label)}"></div></div>`);
          for (const c of o.choices) {
            const b = h(`<button class="${opts[o.key] === c.value ? 'on' : ''}" aria-pressed="${opts[o.key] === c.value}">${esc(c.label)}</button>`);
            b.onclick = () => {
              opts[o.key] = c.value;
              store.set('options', JSON.stringify(optState));
              seg.querySelectorAll('button').forEach((x) => { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); });
              b.classList.add('on');
              b.setAttribute('aria-pressed', 'true');
            };
            seg.lastElementChild.append(b);
          }
          card.append(seg);
        }
        const start = h(`<button ${g.playable ? '' : 'disabled'}>${g.playable ? 'Los geht’s!' : `Spielbar ${esc(g.reason)}`}</button>`);
        start.onclick = async () => { if (await okToStart(d)) net.send({ type: 'startGame', game: g.id, options: opts }); };
        card.append(start);
        card.classList.toggle('open', selected === g.id);
        card.querySelector('.head').onclick = () => {
          selected = selected === g.id ? null : g.id;
          net.send({ type: 'previewGame', game: selected });
          if (d.page != null) net.send({ type:'gallery',page:null });
          for (const item of grid.children) {
            const active = item === card && !!selected;
            item.classList.toggle('open', active);
            item.querySelector('.head').setAttribute('aria-expanded', String(active));
          }
          if (selected) requestAnimationFrame(() => reveal(card));
        };
        grid.append(card);
      }
      const away = d.players.filter((p) => !p.connected);
      if (away.length) {
        const card = h(`<div class="card"><div class="opt-label">Getrennte Plätze</div></div>`);
        for (const p of away) {
          const row = h(`<div class="row"><span style="flex:1">${esc(p.name)}</span><button class="small danger">Platz freigeben</button></div>`);
          row.querySelector('button').onclick = async () => {
            if (await confirmModal(`${p.name} entfernen?`, 'Die Abendpunkte dieses Platzes gehen verloren.', 'Entfernen')) net.send({ type: 'kick', seat: p.id });
          };
          card.append(row);
        }
        wrap.append(card);
      }
    } else {
      wrap.append(waitCard(d));
    }

    // Persönliches: eigene Begriffe, Avatar, Name
    const mine = h('<div class="me-tools"></div>');
    const wordsBtn = h(`<button class="secondary words-btn">✍️ Eigene Begriffe (${d.myWords.length})<small>für Malen &amp; Raten</small></button>`);
    wordsBtn.onclick = () => { sub = 'words'; render(); };
    mine.append(wordsBtn);
    if (me?.hasAvatar) {
      const av = h(`<button class="secondary">🎨 Avatar ändern</button>`);
      av.onclick = () => { sub = 'avatar'; render(); };
      mine.append(av);
    }
    const rename = h(`<button class="secondary">✏️ Namen ändern</button>`);
    rename.onclick = async () => {
      const n = await modal({ title: 'Neuer Name', input: { value: store.get('name') || '', maxLength: 12 }, buttons: [{ label: 'Abbrechen', value: null, kind: 'secondary' }, { label: 'Speichern', value: 'ok' }] });
      if (n) { store.set('name', n.slice(0, 12)); net.send({ type: 'rename', name: n }); }
    };
    mine.append(rename);
    wrap.append(mine);
    el.append(wrap);
  }

  function renderWords() {
    const wrap = h(`<div class="scroll">
      <div class="card">
        <h2>Eigene Begriffe</h2>
        <p class="muted" style="font-size:15px">Bleiben auf dem Fernseher gespeichert. Deine eigenen Begriffe bekommst du nur zum Malen, nie zum Raten. Mehrere mit Komma trennen.</p>
        <div class="row"><input type="text" id="w" maxlength="200" placeholder="z. B. Onkel Herberts Toupet" autocomplete="off" enterkeyhint="send"><button id="add">+</button></div>
      </div>
      <div class="card"><div class="opt-label">Deine Begriffe (${d.myWords.length})</div><div class="wordlist" id="list"></div></div>
      <p class="muted" style="text-align:center;font-size:14px">Insgesamt ${d.customCount} ${d.customCount === 1 ? 'eigener Begriff' : 'eigene Begriffe'} von allen</p>
      <button class="secondary" id="back">Fertig</button>
    </div>`);
    const list = wrap.querySelector('#list');
    if (!d.myWords.length) list.innerHTML = '<span class="muted">Noch keine.</span>';
    for (const w of d.myWords) {
      const item = h(`<span class="w">${esc(w)}<button aria-label="löschen">✕</button></span>`);
      item.querySelector('button').onclick = () => net.send({ type: 'removeWord', word: w });
      list.append(item);
    }
    const input = wrap.querySelector('#w');
    const add = () => {
      const v = input.value.trim();
      if (!v) return;
      net.send({ type: 'addWords', words: [v] });
      input.value = '';
      input.focus();
    };
    wrap.querySelector('#add').onclick = add;
    input.onkeydown = (e) => { if (e.key === 'Enter') add(); };
    wrap.querySelector('#back').onclick = () => { sub = null; render(); };
    el.append(wrap);
  }

  function renderAvatar() {
    sketch = avatarEditor(el, {
      done: () => { sub = null; render(); },
    });
  }

  render();
  return {
    update(nd) {
      const prev = d;
      d = nd;
      lobbyData = nd;
      if (settings) me?.leader ? settings.update(nd) : settings.close();
      // Nichts Sichtbares geändert (z. B. Bestätigung der eigenen Vorschau-Wahl) → nicht neu aufbauen,
      // sonst springt die Liste bzw. bricht das sanfte Scrollen zur geöffneten Kachel ab
      const plain = ({ selection: _s, page, ...rest }) => `${page ?? null}|${JSON.stringify(rest)}`;
      const same = plain(prev) === plain(nd);
      const sel = nd.selection ?? null;
      if (same && sel === (selected ?? null) && sub !== 'words') return;
      selected = sel; // Der TV kennt die Vorschau (z. B. nach Wechsel der Spielleitung)
      if (sub === 'avatar') return; // nicht beim Malen stören
      if (sub === 'words') {
        // Nur neu aufbauen, wenn sich an den Begriffen etwas geändert hat (sonst schließt iOS die Tastatur)
        if (JSON.stringify(prev.myWords) === JSON.stringify(nd.myWords) && prev.customCount === nd.customCount) return;
        const input = el.querySelector('#w');
        const value = input?.value ?? '';
        const focused = document.activeElement === input;
        render();
        const ni = el.querySelector('#w');
        if (ni) { ni.value = value; if (focused) ni.focus(); }
      } else {
        // Scrollposition halten, wenn z. B. Gäste dazukommen, während die Spielleitung die Liste durchsieht
        const top = el.querySelector('.scroll')?.scrollTop ?? 0;
        render();
        const sc = el.querySelector('.scroll');
        if (sc) sc.scrollTop = top;
      }
    },
    destroy() {
      // Ansicht wechselt mitten im Malen (Spielstart, Mitternacht) → Avatar nicht wegwerfen, sondern speichern
      if (sub === 'avatar' && me) sketch?.keep?.(); // ohne Platz (übernommen) nichts mehr schicken
      sketch?.destroy();
      settings?.close();
      lobbyData = null;
      sub = null; // nach dem Spiel wieder in der normalen Lobby landen
    },
  };
}

// ---- Avatar-Editor ----------------------------------------------------------------------
const AV_SIZES = [0.01, 0.022, 0.045, 0.075];
const AV_MAX_STROKES = 80; // so viele nimmt der TV an

/** Avatar malen: Pinsel, Radierer, Sticker, Hintergrund, Live-Vorschau im TV-Rahmen. Gibt die Zeichenfläche zurück. */
function avatarEditor(el, { done }) {
  let color = COLORS[0];
  let size = AV_SIZES[1];
  let erasing = false;
  let sticker = null;
  const saved = me?.hasAvatar ? parseJson(store.get('avatar')) : null;
  let bg = saved && 'bg' in saved ? saved.bg : DEFAULT_BG;
  const pc = me?.color ?? '#ffcc33';
  const wrap = h(`<div class="scroll av-editor">
    <h2 style="text-align:center">Mal dich selbst!</h2>
    <div class="avatar-board"><canvas></canvas><div class="av-hint" hidden></div></div>
    <div class="palette"></div>
    <div class="tools">
      ${AV_SIZES.map((s, i) => `<button class="secondary" data-size="${i}" aria-label="Pinselgröße ${i + 1}"><span class="size" style="width:${5 + i * 6}px;height:${5 + i * 6}px"></span></button>`).join('')}
      <button class="secondary" id="erase" aria-label="Radierer">🧽</button>
      <button class="secondary" id="undo" aria-label="Rückgängig">↶</button>
      <button class="secondary" id="clear" aria-label="Alles löschen">🗑</button>
    </div>
    <div class="av-section"><div class="opt-label">Sticker – antippen, dann auf dein Bild tippen</div><div class="av-stickers"></div></div>
    <div class="av-section"><div class="opt-label">Hintergrund</div><div class="av-bgs"></div></div>
    <div class="av-preview"><div class="av-preview-shots"></div><div class="muted">So erscheinst du auf dem Fernseher</div></div>
    <div class="row"><button class="secondary" id="cancel" style="flex:1">Abbrechen</button><button id="save" style="flex:2">Speichern</button></div>
  </div>`);
  el.append(wrap);
  const hint = wrap.querySelector('.av-hint');
  const preview = wrap.querySelector('.av-preview-shots');
  let previewTimer = 0;
  const data = () => {
    const strokes = sketch.strokes.map((x) => ({ c: x.e ? resolveBg(bg, pc) : x.c, w: x.w, p: x.p }));
    const av = bg === DEFAULT_BG ? { strokes } : { strokes, bg: resolveBg(bg, pc) };
    if (sketch.strokes.some((x) => x.h)) av.hat = true;
    return av;
  };
  const updatePreview = () => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      const p = { name: me?.name ?? '?', color: pc, avatar: sketch.strokes.length ? data() : null };
      preview.innerHTML = avatarHtml(p, 84, { festive: false }) + avatarHtml(p, 52, { festive: false }) + avatarHtml(p, 84, { festive: true });
      wrap.querySelector('#save').textContent = sketch.strokes.length || !me?.hasAvatar ? 'Speichern' : 'Figur statt Bild';
    }, 120);
  };
  let dirty = false; // seit dem Öffnen etwas geändert?
  let loaded = false;
  const sketch = new Sketch(wrap.querySelector('canvas'), {
    color: () => (erasing ? resolveBg(bg, pc) : color),
    size: () => (erasing ? Math.min(0.08, size * 1.6) : size),
    background: resolveBg(bg, pc),
    canStart: () => {
      if (sketch.strokes.length < AV_MAX_STROKES) return true;
      phoneToast('Dein Avatar ist voll – nimm etwas zurück (↶)');
      return false;
    },
    tap: (pt) => {
      if (!sticker) return null;
      const list = stickerStrokes(sticker, pt[0], pt[1], { color: pc });
      if (sketch.strokes.length + list.length > AV_MAX_STROKES) {
        phoneToast('Kein Platz mehr für diesen Sticker');
        return [];
      }
      if (sticker === 'hat' && list.length) list[0].h = 1; // eigener Partyhut → TV setzt keinen zweiten auf
      pickSticker(null);
      return list;
    },
    onStart: (s) => { if (erasing) s.e = 1; },
    onChange: () => { dirty = loaded; updatePreview(); },
  });
  if (saved?.strokes?.length) sketch.load(saved.strokes);
  loaded = true;

  // Farben (+ Radierer als eigener Knopf)
  const pal = wrap.querySelector('.palette');
  const eraseBtn = wrap.querySelector('#erase');
  const markColor = () => {
    pal.querySelectorAll('.c').forEach((x) => x.classList.toggle('on', !erasing && x.dataset.c === color));
    eraseBtn.classList.toggle('on', erasing);
  };
  for (const c of COLORS) {
    const b = h(`<button class="c" data-c="${c}" style="background:${c}" aria-label="Farbe"></button>`);
    b.onclick = () => { color = c; erasing = false; pickSticker(null); markColor(); };
    pal.append(b);
  }
  eraseBtn.onclick = () => { erasing = !erasing; pickSticker(null); markColor(); };
  markColor();

  // Pinselgrößen
  const sizeBtns = wrap.querySelectorAll('[data-size]');
  const markSize = () => sizeBtns.forEach((b) => b.classList.toggle('on', AV_SIZES[b.dataset.size] === size));
  sizeBtns.forEach((b) => { b.onclick = () => { size = AV_SIZES[b.dataset.size]; pickSticker(null); markSize(); }; });
  markSize();

  // Sticker: Vorschau-Symbole werden aus denselben Strichen gemalt, die später im Avatar landen
  const stBox = wrap.querySelector('.av-stickers');
  function pickSticker(id) {
    sticker = id;
    stBox.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.st === id));
    hint.hidden = !id;
    if (id) hint.textContent = `Tippe, wo ${STICKERS.find((x) => x.id === id).label} hin soll`;
  }
  for (const st of STICKERS) {
    const b = h(`<button class="secondary" data-st="${st.id}" aria-label="${esc(st.label)}"><canvas width="96" height="96"></canvas></button>`);
    const g = b.querySelector('canvas').getContext('2d');
    for (const s of stickerStrokes(st.id, 0.5, 0.5, { color: pc, scale: 2.2 })) drawStroke(g, s, 96, 96);
    b.onclick = () => pickSticker(sticker === st.id ? null : st.id);
    stBox.append(b);
  }

  // Hintergründe (null = helle Spielerfarbe)
  const bgBox = wrap.querySelector('.av-bgs');
  const markBg = () => bgBox.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', AVATAR_BGS[i] === bg));
  for (const c of AVATAR_BGS) {
    const b = h(`<button class="c" style="background:${resolveBg(c, pc)}" aria-label="${c === null ? 'Hintergrund in deiner Farbe' : 'Hintergrund'}"></button>`);
    b.onclick = () => {
      bg = c;
      for (const x of sketch.strokes) if (x.e) x.c = resolveBg(bg, pc); // Radierer-Striche wandern mit
      sketch.setBackground(resolveBg(bg, pc));
      dirty = true;
      markBg();
      updatePreview();
    };
    bgBox.append(b);
  }
  markBg();
  updatePreview();

  wrap.querySelector('#undo').onclick = () => sketch.undo();
  wrap.querySelector('#clear').onclick = () => sketch.clear();
  wrap.querySelector('#cancel').onclick = done;
  const save = () => {
    const av = data();
    net.send({ type: 'avatar', ...av });
    store.set('avatar', JSON.stringify({ strokes: sketch.strokes.map(({ c, w, p, e, h: hat }) => ({ c, w, p, ...(e ? { e } : {}), ...(hat ? { h: 1 } : {}) })), bg }));
  };
  wrap.querySelector('#save').onclick = () => {
    if (sketch.strokes.length) save();
    else if (me?.hasAvatar) {
      net.send({ type: 'avatar', strokes: [] }); // zurück zur gezeichneten Standard-Figur
    }
    done();
  };
  // Beim erzwungenen Verlassen (Ansichtswechsel) Ungespeichertes behalten – nur wenn wirklich gemalt wurde
  sketch.keep = () => { if (dirty && sketch.strokes.length) save(); };
  return sketch;
}

function parseJson(s) {
  try { return JSON.parse(s); } catch { return null; }
}

// Erstes Tippen entsperrt Ton (für „Du bist dran“-Signal auf dem iPhone)
// iOS legt den Ton beim Sperren schlafen → bei jedem Tippen und beim Zurückkehren wieder wecken
// pointerdown zählt auf Touch-Geräten nicht als Nutzeraktion (Safari weckt den Ton dort nicht) → auch beim Loslassen
for (const t of ['pointerdown', 'pointerup', 'touchend', 'click']) addEventListener(t, unlockAudio, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') unlockAudio(); });

// Test-Haken (nur mit ?debug=1): aktuelle Ansicht lesen und Spielaktionen schicken (Störungstests, e2e/chaos-kit.mjs)
if (new URLSearchParams(location.search).has('debug')) {
  window.__phone = {
    get view() { return current?.name ?? null; },
    get data() { return lastView; },
    get renders() { return renders; },
    get me() { return me; },
    get ctl() { return ctl; },
    get paused() { return document.body.classList.contains('is-paused'); },
    get online() { return net.open; },
    game: (data) => api.game(data),
    send: (data) => net.send(data),
  };
}
