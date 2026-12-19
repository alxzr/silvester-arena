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
  if (name) net.sendRaw({ type: 'join', name });
  else show({ view: 'join', claimable: [] });
}

function onMessage(msg) {
  if (msg.type === 'hb') return;
  if (msg.me !== undefined) setMe(msg.me, msg.ctl);
  if (msg.paused !== undefined) setPaused(msg.paused);
  if (msg.type === 'rejoin') return join();
  if (msg.type === 'view') return show(msg);
  if (msg.type === 'event' && msg.event === 'toast') return phoneToast(String(msg.text ?? ''));
  if (msg.type === 'event') current?.inst?.event?.(msg);
}

let portrait = '';
function setMe(m, c) {
  if (!m || m.color !== me?.color) portrait = '';
  me = m;
  ctl = c ?? null;
  // Den Namen merken, den der TV vergeben hat (z. B. „Anna 2“) – sonst landet ein Wiedereinstieg per Name am falschen Platz
  if (m?.name && store.get('name') !== m.name) store.set('name', m.name);
  if (!m) {
    meEl.innerHTML = '<span class="dot"></span><span class="name">Silvester-Arena</span>';
    barRight.innerHTML = '';
    return;
  }
  document.documentElement.style.setProperty('--me', m.color);
  meEl.innerHTML = `${portrait ? `<img class="portrait" src="${esc(portrait)}" alt="">` : '<span class="dot"></span>'}<span class="name">${esc(m.name)}</span>${m.leader ? '<span class="badge">★ Spielleitung</span>' : ''}`;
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
  if (!bar) {
    bar = h('<div id="pausebar"></div>');
    document.body.append(bar);
  }
  bar.innerHTML = `<span>⏸️ ${esc(text)}</span>`;
  if (ctl?.paused) {
    const go = h('<button class="small">▶️ Weiter</button>');
    go.onclick = () => net.send({ type: 'pause' });
    bar.append(go);
  }
}

function show(data) {
  const name = data.view;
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
  if (document.body.classList.contains('is-paused')) inst.paused?.(true);
  renderBar();
}

/** Spielleitung: Menü mit Pause, Überspringen, Beenden, Ton. */
function renderBar() {
  barRight.innerHTML = '';
  if (!me?.leader || !ctl) return;
  const btn = h('<button class="small secondary" aria-label="Menü">☰ Menü</button>');
  btn.onclick = openLeaderMenu;
  barRight.append(btn);
}

async function openLeaderMenu() {
  const inGame = current?.name?.includes('.') || current?.name === 'spectate' || current?.name === 'rules';
  const buttons = [];
  if (inGame) {
    buttons.push({ label: ctl.paused ? '▶️ Weiter' : '⏸️ Pause', value: 'pause' });
    if (ctl.canSkip) buttons.push({ label: current?.name === 'rules' ? '⏭️ Regeln überspringen' : '⏭️ Zug überspringen', value: 'skip' });
  }
  buttons.push({ label: ctl.muted ? '🔊 Ton am TV an' : '🔇 Ton am TV aus', value: 'mute' });
  if (inGame) buttons.push({ label: '⏹️ Spiel beenden', value: 'abort', kind: 'danger' });
  buttons.push({ label: 'Schließen', value: null, kind: 'secondary' });
  const choice = await menuModal('Spielleitung', buttons);
  if (!choice) return;
  if (choice === 'abort') {
    if (await confirmModal('Spiel beenden?', 'Für dieses Spiel gibt es dann keine Abendpunkte.', 'Beenden')) net.send({ type: 'abortGame' });
    return;
  }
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
    const wrap = h(`
      <div class="center join-hero">
        <div class="hero-mark"><span>🎆</span></div>
        <div class="hero-kicker">Silvester-Arena</div>
        <h1>Willkommen!</h1>
        <p class="muted">Wie heißt du?</p>
        <input type="text" id="name" maxlength="12" placeholder="Dein Name" autocomplete="off" enterkeyhint="go">
        <button id="go" style="width:100%">Mitspielen</button>
      </div>`);
    el.append(wrap);
    const claim = claimButtons(d.claimable);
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
  },

  full(el, d) {
    const wrap = h(`<div class="center"><div class="big-emoji">🙈</div><h1>Alle Plätze belegt</h1>
      <p class="muted">Es können maximal 4 Leute mitspielen.</p></div>`);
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
      <p class="muted">Dein Platz wird jetzt von einem anderen Handy gespielt.</p></div>`);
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
    el.append(h(`<div class="center rules-phone">
      ${badge(d.gameId)}
      <h1>${esc(d.game)}</h1>
      <div class="opt-label">So geht’s</div>
      <ol>${(d.rules ?? []).map((r) => `<li>${esc(r)}</li>`).join('')}</ol>
      ${me?.leader ? '<button id="go" style="width:100%">Los geht’s!</button>' : '<p class="muted">Gleich geht’s los …</p>'}
    </div>`));
    el.querySelector('#go')?.addEventListener('click', () => net.send({ type: 'skip' }));
  },

  results(el, d) {
    const medal = ['🥇', '🥈', '🥉', '🎗️'][d.place - 1] ?? '🎉';
    el.append(h(`<div class="center result-phone place-${d.place ?? 0}">
      <div class="medal-orb"><span class="big-emoji">${medal}</span></div>
      <h1>${d.place ? `Platz ${d.place}` : 'Spiel beendet'}</h1>
      <p class="muted">${esc(d.scoreLabel)}</p>
      <p class="pts-line"><b class="gold">+${d.award}</b> Abendpunkte · gesamt <b>${d.total}</b></p>
      ${(d.highlights ?? []).map((x) => `<p class="award-pill">🏅 ${esc(x)}</p>`).join('')}
      ${d.mix ? `<p class="muted">🎉 Party-Mix · Spiel ${d.mix.index}/${d.mix.total}<br>${d.mix.next ? `Als Nächstes: <b>${esc(d.mix.next)}</b>` : 'Gleich: 🏆 Siegerehrung'}<br><span id="mixcount"></span></p>` : ''}
      ${me?.leader ? `<button id="next" style="width:100%">${d.mix ? (d.mix.next ? 'Nächstes Spiel' : 'Zur Siegerehrung') : 'Weiter'}</button>` : '<p class="muted">Gleich geht’s weiter …</p>'}
      ${me?.leader && d.mix ? `<button id="hold" class="secondary small">${d.mix.hold ? '▶️ Automatisch weiter' : '⏸️ Kurz anhalten'}</button>` : ''}
    </div>`));
    el.querySelector('#next')?.addEventListener('click', () => net.send({ type: 'continue' }));
    el.querySelector('#hold')?.addEventListener('click', () => net.send({ type: 'pause' }));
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
      else if (d.mix.waiting?.length) mc.textContent = `warte auf ${d.mix.waiting.join(', ')} …`;
      else if (d.mix.remaining) stop = countdown(d.mix.remaining, 0, (left) => { mc.textContent = left ? `weiter in ${Math.ceil(left / 1000)} s` : ''; });
    }
    if (d.place === 1 && celebrateOnce(`results-${d.game ?? ''}-${d.total}`)) vibrate([80, 60, 80]);
    return { destroy: () => stop() };
  },

  finale(el, d) {
    const medal = ['🥇', '🥈', '🥉', '🎗️'][d.place - 1] ?? '🎉';
    const text = d.place === 1 ? 'Du gewinnst den Abend!' : d.place ? `Platz ${d.place} von ${d.count}` : 'Siegerehrung';
    el.append(h(`<div class="center result-phone finale-phone place-${d.place ?? 0}">
      <div class="medal-orb big"><span class="big-emoji">${medal}</span></div>
      <h1>${esc(text)}</h1>
      <p class="pts-line"><b class="gold">${d.total}</b> Abendpunkte</p>
      ${(d.awards ?? []).map((x) => `<p class="award-pill">🏅 ${esc(x)}</p>`).join('')}
      <p class="muted">Schau auf den Fernseher! 🎆</p>
      ${me?.leader ? '<button id="next" style="width:100%">Zurück zur Lobby</button>' : ''}
    </div>`));
    el.querySelector('#next')?.addEventListener('click', () => net.send({ type: 'continue' }));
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
          <p class="muted">Schau auf den Fernseher und zählt gemeinsam runter.</p></div>`));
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

/** Jubel (Vibration, Ton) nur einmal je Anlass – nicht bei jeder Neusynchronisation wieder. */
const celebrated = new Set();
function celebrateOnce(key) {
  if (celebrated.has(key)) return false;
  celebrated.add(key);
  return true;
}

// ---- Lobby ----------------------------------------------------------------------------
let sub = null; // 'words' | 'avatar' | null

/** Party-Mix: mehrere Spiele am Stück, danach Siegerehrung. */
function mixCard(d) {
  let count = Number(store.get('mixCount')) || 5;
  const card = h(`<div class="card game-card mix-card">
    <div class="head"><span class="icon">🎉</span><div><h2>Party-Mix</h2>
    <div class="blurb">Kurze Runden quer durch die Sammlung – ganz ohne Menü-Gefummel. Am Ende: große Siegerehrung.</div></div></div>
    <div><div class="opt-label">Anzahl Spiele</div><div class="seg"></div></div>
    <div class="muted" style="font-size:14px">Dabei: ${esc(d.mixGames || '–')}</div>
  </div>`);
  const seg = card.querySelector('.seg');
  for (const n of [3, 5, 7]) {
    const b = h(`<button class="${n === count ? 'on' : ''}">${n}</button>`);
    b.onclick = () => {
      count = n;
      store.set('mixCount', String(n));
      seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    };
    seg.append(b);
  }
  const start = h(`<button ${d.mixGames ? '' : 'disabled'}>Party starten! 🎉</button>`);
  start.onclick = () => net.send({ type: 'startMix', count });
  card.append(start);
  if (d.hasPoints) {
    const fin = h('<button class="secondary">🏆 Siegerehrung jetzt zeigen</button>');
    fin.onclick = () => net.send({ type: 'finale' });
    card.append(fin);
  }
  return card;
}

function lobbyView(el, data) {
  const optState = JSON.parse(store.get('options') || '{}');
  let d = data;
  let selected = data.selection;
  let sketch = null;

  function render() {
    sketch?.destroy();
    sketch = null;
    el.innerHTML = '';
    const thumb = d.players.find(p => p.id === d.myId)?.thumb;
    portrait = thumb?.startsWith('data:image/') ? thumb : '';
    setMe(me, ctl);
    if (sub === 'words') return renderWords();
    if (sub === 'avatar') return renderAvatar();
    const players = d.players.map((p) => `<span class="pchip ${p.connected ? '' : 'off'} ${p.id === d.myId ? 'me' : ''}" style="--pc:${p.color}">${p.thumb?.startsWith('data:image/') ? `<img class="ini" src="${esc(p.thumb)}" alt="">` : `<span class="ini">${esc(p.name?.[0]?.toUpperCase() ?? '?')}</span>`}${esc(p.name)}</span>`).join('');
    const wrap = h(`<div class="scroll"></div>`);
    wrap.append(h(`<div class="card lobby-card"><div class="lobby-top"><div class="opt-label">Dabei · ${d.players.filter((p) => p.connected).length} von 4</div>
      <div class="my-pts">Deine Abendpunkte <b class="gold">${d.total}</b></div></div><div class="players">${players}</div></div>`));

    if (!me?.hasAvatar) {
      const nudge = h(`<button class="secondary avatar-nudge"><span class="nudge-ic">🎨</span><span><b>Mal dir einen Avatar!</b><small>Erscheint auf dem Fernseher</small></span></button>`);
      nudge.onclick = () => { sub = 'avatar'; render(); };
      wrap.append(nudge);
    }

    if (me?.leader) {
      if (d.pages) {
        const controls = h('<div class="row"></div>');
        const galleryButton = (label,page) => {
          const btn = h(`<button class="small secondary">${label}</button>`);
          btn.onclick = () => net.send({type:'gallery',page});
          controls.append(btn);
        };
        if (d.page == null) galleryButton('🖼 Galerie des Abends',0);
        else {
          if (d.page > 0) galleryButton('←',d.page-1);
          galleryButton('Galerie schließen',null);
          if (d.page+1 < d.pages) galleryButton('→',d.page+1);
        }
        wrap.append(controls);
      }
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
          const seg = h(`<div><div class="opt-label">${esc(o.label)}</div><div class="seg"></div></div>`);
          for (const c of o.choices) {
            const b = h(`<button class="${opts[o.key] === c.value ? 'on' : ''}">${esc(c.label)}</button>`);
            b.onclick = () => {
              opts[o.key] = c.value;
              store.set('options', JSON.stringify(optState));
              seg.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
              b.classList.add('on');
            };
            seg.lastElementChild.append(b);
          }
          card.append(seg);
        }
        const start = h(`<button ${g.playable ? '' : 'disabled'}>${g.playable ? 'Los geht’s!' : `Spielbar ${esc(g.reason)}`}</button>`);
        start.onclick = () => net.send({ type: 'startGame', game: g.id, options: opts });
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
          card.scrollIntoView({ block: 'nearest' });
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
      wrap.append(h(`<div class="card wait-card"><div class="wait-orb"><span>🎮</span></div>
        <h2>${esc(d.leaderName)} wählt gleich ein Spiel aus</h2><div class="dots"><i></i><i></i><i></i></div><p class="muted">Schau auf den Fernseher!</p></div>`));
    }

    const wordsBtn = h(`<button class="secondary">✍️ Eigene Begriffe für Malen &amp; Raten (${d.myWords.length})</button>`);
    wordsBtn.onclick = () => { sub = 'words'; render(); };
    wrap.append(wordsBtn);
    if (me?.hasAvatar) {
      const av = h(`<button class="secondary">🎨 Avatar neu malen</button>`);
      av.onclick = () => { sub = 'avatar'; render(); };
      wrap.append(av);
    }

    const row = h(`<div class="row" style="justify-content:center;flex-wrap:wrap"></div>`);
    const rename = h(`<button class="small secondary">Namen ändern</button>`);
    rename.onclick = async () => {
      const n = await modal({ title: 'Neuer Name', input: { value: store.get('name') || '', maxLength: 12 }, buttons: [{ label: 'Abbrechen', value: null, kind: 'secondary' }, { label: 'Speichern', value: 'ok' }] });
      if (n) { store.set('name', n.slice(0, 12)); net.send({ type: 'rename', name: n }); }
    };
    row.append(rename);
    if (me?.leader) {
      const wifi = h(`<button class="small secondary">📶 ${d.wifiSsid ? 'WLAN-Code ändern' : 'WLAN-Code für Gäste'}</button>`);
      wifi.onclick = async () => {
        const ssid = await modal({ title: 'WLAN für Gäste', text: 'Name des WLANs – der Fernseher zeigt dazu einen QR-Code, mit dem Gäste direkt ins WLAN kommen. Leer lassen zum Ausblenden.', input: { value: d.wifiSsid, maxLength: 32, placeholder: 'z. B. FritzBox 7590' }, buttons: [{ label: 'Abbrechen', value: null, kind: 'secondary' }, { label: 'Weiter', value: 'ok' }] });
        if (ssid === null) return;
        if (!ssid) return net.send({ type: 'setWifi', ssid: '' });
        const pass = await modal({ title: 'WLAN-Passwort', text: 'Steht dann im QR-Code auf dem Fernseher. Leer lassen bei offenem WLAN.', input: { maxLength: 63 }, buttons: [{ label: 'Abbrechen', value: null, kind: 'secondary' }, { label: 'Anzeigen', value: 'ok' }] });
        if (pass === null) return;
        net.send({ type: 'setWifi', ssid, pass });
      };
      row.append(wifi);
    }
    const others = d.players.filter((p) => p.connected && p.id !== d.myId);
    if (me?.leader && others.length) {
      const hand = h(`<button class="small secondary">👑 Spielleitung abgeben</button>`);
      hand.onclick = async () => {
        const to = await menuModal('Spielleitung abgeben an …', [...others.map((p) => ({ label: p.name, value: p.id })), { label: 'Abbrechen', value: null, kind: 'secondary' }]);
        if (to) net.send({ type: 'setLeader', seat: to });
      };
      row.append(hand);
    }
    if (me?.leader) {
      for (const [option, label] of [['eco','Effekte reduzieren'], ['oled','TV bei Inaktivität dimmen']]) {
        const on = !!d.display?.[option];
        const control = h(`<button class="small secondary" aria-pressed="${on}">${label} · ${on ? 'An' : 'Aus'}</button>`);
        control.onclick = () => net.send({ type: 'display', option, on: !on });
        row.append(control);
      }
      const reset = h(`<button class="small secondary">Abendwertung zurücksetzen</button>`);
      reset.onclick = async () => { if (await confirmModal('Abendwertung zurücksetzen?', 'Alle Abendpunkte werden auf 0 gesetzt und die Galerie wird geleert.', 'Zurücksetzen')) net.send({ type: 'resetTotals' }); };
      row.append(reset);
    }
    wrap.append(row);
    el.append(wrap);
  }

  function renderWords() {
    const wrap = h(`<div class="scroll">
      <div class="card">
        <h2>Eigene Begriffe</h2>
        <p class="muted" style="font-size:15px">Werden im Fernseher gespeichert. Deine eigenen Begriffe bekommst du nur zum Malen, nie zum Raten. Mehrere mit Komma trennen.</p>
        <div class="row"><input type="text" id="w" maxlength="200" placeholder="z. B. Onkel Herberts Toupet" autocomplete="off" enterkeyhint="send"><button id="add">+</button></div>
      </div>
      <div class="card"><div class="opt-label">Deine Begriffe (${d.myWords.length})</div><div class="wordlist" id="list"></div></div>
      <p class="muted" style="text-align:center;font-size:14px">Insgesamt ${d.customCount} eigene Begriffe von allen</p>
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
      sketch?.destroy();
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
    onChange: updatePreview,
  });
  if (saved?.strokes?.length) sketch.load(saved.strokes);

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
  wrap.querySelector('#save').onclick = () => {
    const av = data();
    if (av.strokes.length) {
      net.send({ type: 'avatar', ...av });
      store.set('avatar', JSON.stringify({ strokes: sketch.strokes.map(({ c, w, p, e, h: hat }) => ({ c, w, p, ...(e ? { e } : {}), ...(hat ? { h: 1 } : {}) })), bg }));
    } else if (me?.hasAvatar) {
      net.send({ type: 'avatar', strokes: [] }); // zurück zur gezeichneten Standard-Figur
    }
    done();
  };
  return sketch;
}

function parseJson(s) {
  try { return JSON.parse(s); } catch { return null; }
}

// Erstes Tippen entsperrt Ton (für „Du bist dran“-Signal auf dem iPhone)
// iOS legt den Ton beim Sperren schlafen → bei jedem Tippen und beim Zurückkehren wieder wecken
addEventListener('pointerdown', unlockAudio);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') unlockAudio(); });
