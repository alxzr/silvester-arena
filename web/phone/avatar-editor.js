// Avatar-Editor am Handy: „Wer bist du heute?“ – Figur aussuchen, Mensch bauen oder malen (auf die Figur oder ein leeres
// Blatt). Wird erst beim Öffnen geladen (web/phone/main.js). Was die große Vorschau zeigt, kommt mit „Fertig“ auf den TV.
//
// Gespeichert (Browser, Schlüssel „avatar“) wird, was der TV bekommt, dazu das gerade nicht Gezeigte, damit nichts verloren geht:
//   Figur: { fig, strokes, draft?, alt? }   strokes liegen auf der Figur
//   Blatt: { strokes, bg, draft?, alt? }    wie bisher; bg null = helle Spielerfarbe, Strich-Merker e = Radierer, h = Hut-Sticker
//   draft = das andere Blatt ({ fig, strokes } bzw. { strokes, bg }), alt = zuletzt gebauter Mensch bzw. zuletzt gewählte Figur
import { esc, h, confirmModal } from './ui.js';
import { icon } from '../shared/icons.js';
import { backCloses } from './backnav.js';
import { Sketch, sheet } from './sketch.js';
import { avatarHtml, BAR_FACE } from '../tv/avatar.js';
import { AVATAR_BGS, DEFAULT_BG, STICKERS, figureOf, resolveBg, stickerStrokes } from '../shared/avatar-art.js';
import { BEARDS, FIGURES, FRAMES, GLASSES, HAIR, HAIR_COLORS, HATS, LOOKS, SKINS, paintFigure, sanitizeFigure } from '../shared/figures.js';
import { COLORS, drawStroke } from '../games/draw/shared.js';

const SIZES = [['Fein', 0.01], ['Mittel', 0.022], ['Dick', 0.045], ['Sehr dick', 0.075]];
const MAX_STROKES = 80; // so viele nimmt der TV an
const COLOR_NAMES = ['Schwarz', 'Rot', 'Orange', 'Gelb', 'Grün', 'Blau', 'Lila', 'Braun', 'Rosa', 'Weiß'];
const BG_NAMES = ['Papier', 'Deine Farbe', 'Rosa', 'Hellblau', 'Hellgrün', 'Hellgelb', 'Flieder', 'Nachtblau'];
const HAIR_COLOR_NAMES = ['Schwarz', 'Braun', 'Kastanie', 'Blond', 'Rot', 'Grau', 'Pink', 'Türkis'];

const KINDS = [['figur', 'Figur'], ['mensch', 'Mensch'], ['malen', 'Malen']];
const PARTS = [['look', 'Blick'], ['hat', 'Kopf'], ['glasses', 'Brille']];
const SUBS = {
  figur: [['id', 'Figur'], ['color', 'Farbe'], ...PARTS],
  mensch: [['hair', 'Haare'], ['skin', 'Haut'], ['beard', 'Bart'], ...PARTS],
  fig: [['pen', 'Stift'], ['stickers', 'Sticker']], // Malen auf die Figur
  blank: [['pen', 'Stift'], ['stickers', 'Sticker'], ['bg', 'Hintergrund']], // Malen aufs leere Blatt
};
const MENSCH = { skin: 1, hair: 'kurz', hc: 1, beard: 'ohne' };

const any = (list) => list[Math.floor(Math.random() * list.length)];

// ---- Kacheln: kleine Vorschauen, einmal gemalt und wiederverwendet ----
const TILE_W = 160;
const TILES_MAX = 90;
const tileCache = new Map(); // Schlüssel → Canvas; zuletzt benutzte hinten

function tileImage(fig, color) {
  const key = `${color}|${JSON.stringify(fig)}`;
  let c = tileCache.get(key);
  tileCache.delete(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = TILE_W;
    c.height = Math.round((TILE_W * FRAMES.ring.h) / FRAMES.ring.w);
    paintFigure(c.getContext('2d'), fig, color, TILE_W);
    if (tileCache.size >= TILES_MAX) tileCache.delete(tileCache.keys().next().value);
  }
  tileCache.set(key, c);
  return c;
}

/** Malfläche auf der Figur: oben alles, unterhalb der Ringmitte nur, was im Ring liegt (wie paintRing in figures.js). */
function ringClip(g, W, H) {
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(W, 0);
  g.lineTo(W, 0.54 * H);
  g.arc(0.5 * W, 0.54 * H, 0.4 * W, 0, Math.PI);
  g.lineTo(0, 0.54 * H);
  g.closePath();
  g.clip();
}

/**
 * Stand beim Öffnen: was gerade am TV zu sehen ist, dazu alles, was dieses Handy sich gemerkt hat.
 * @param {{me:object, shown:object|null, saved:object|null, off:boolean}} o shown = eigene, unbemalte Figur laut TV
 */
function openingState({ me, shown, saved, off }) {
  const onSheet = saved && !saved.fig;
  const figSide = saved?.fig ? saved : saved?.draft?.fig ? saved.draft : null;
  const blankSide = onSheet ? saved : saved?.draft?.fig ? null : saved?.draft;
  // Zeigt der TV eine andere, unbemalte Figur (z. B. Platz vom anderen Handy übernommen), gilt sie
  const other = me.hasAvatar && shown ? sanitizeFigure(shown) : null;
  const same = !other || JSON.stringify(other) === JSON.stringify(sanitizeFigure(figSide?.fig));
  const fig = other ?? (off ? null : sanitizeFigure(figSide?.fig)) ?? figureOf({ name: me.name, color: me.color, figure: sanitizeFigure(me.figure) });
  return {
    fig,
    alt: sanitizeFigure(saved?.alt),
    ink: { fig: sheet(same ? figSide?.strokes : []), blank: sheet(blankSide?.strokes) },
    bg: blankSide && 'bg' in blankSide ? blankSide.bg : DEFAULT_BG,
    base: onSheet && !other && !off && saved.strokes.length ? 'blank' : 'fig',
  };
}

/**
 * @param {HTMLElement} el
 * @param {{me:object, shown:object|null, saved:object|null, off:boolean, toast:(text:string)=>void,
 *          save:(avatar:object, stored:object)=>void, done:()=>void}} o
 *   save: Avatar für den TV und Stand für den Speicher; done: Editor schließen
 */
export function avatarEditor(el, { me, shown, saved, off, toast, save, done }) {
  const pc = me.color;
  const start = openingState({ me, shown, saved, off });
  const { ink } = start;
  let { bg, base } = start; // base: worauf im Reiter „Malen“ gemalt wird ('fig' | 'blank')
  let kind = start.fig.kind; // 'figur' | 'mensch' – was die Figur gerade ist
  let parts = { look: start.fig.look, hat: start.fig.hat, glasses: start.fig.glasses };
  const known = (k) => (start.fig.kind === k ? start.fig : start.alt?.kind === k ? start.alt : null);
  let figur = { id: known('figur')?.id ?? sanitizeFigure(me.figure)?.id ?? FIGURES[0].id, color: known('figur')?.color ?? 0 };
  let human = { ...MENSCH, ...known('mensch')?.human };
  const colorOf = { [figur.id]: figur.color }; // gewählte Farbe je Figur

  let tab = base === 'blank' ? 'malen' : kind;
  let sub = { figur: 'id', mensch: 'hair', malen: 'pen' }[tab];
  let color = COLORS[0];
  let size = 1;
  let erasing = false;
  let sticker = null;
  let last = null; // zuletzt geändert: null (nur geblättert) | 'fig' | 'blank'
  let painted = false; // etwas gemalt?

  const figure = (o = {}) => sanitizeFigure({ kind, ...(kind === 'mensch' ? { human } : figur), ...parts, ...o });
  /** An der Figur etwas geändert: Gemalt wird ab jetzt auf sie. */
  const picked = () => { base = last = 'fig'; };
  const onBlank = () => tab === 'malen' && base === 'blank';
  const drawing = () => onBlank() && ink.blank.strokes.length > 0;

  const wrap = h(`<div class="page av-page av-editor">
    <h2 class="av-title">Wer bist du heute?</h2>
    <button class="secondary av-dice" id="dice">${icon('dice')}<span>Würfeln</span></button>
    <div class="seg av-tabs av-base" role="group" aria-label="Worauf malst du?">
      <button data-v="fig" aria-label="Auf die Figur"><span class="l">Auf die Figur</span><span class="s">Figur</span></button><button data-v="blank" aria-label="Leeres Blatt"><span class="l">Leeres Blatt</span><span class="s">Blatt</span></button></div>
    <div class="av-preview" aria-hidden="true"><div class="av-preview-shots"></div><small>${icon('tv')}so am TV</small></div>
    <div class="avatar-board"><canvas class="av-body" role="img"></canvas><canvas class="av-ink"></canvas><div class="av-hint" role="status" hidden></div></div>
    <button class="secondary av-edit" id="undo" aria-label="Rückgängig">${icon('undo')}</button>
    <button class="secondary av-edit danger-ic" id="clear" aria-label="Alles Gemalte löschen">${icon('trash')}</button>
    <div class="seg av-tabs av-kind" role="group" aria-label="Art">${KINDS.map(([v, name]) => `<button data-v="${v}">${name}</button>`).join('')}</div>
    <div class="av-subs" role="group" aria-label="Bereich"></div>
    <div class="av-pane"></div>
    <div class="foot foot-split"><button class="secondary" id="cancel">Abbrechen</button><button class="pbtn" id="save">Fertig</button></div>
  </div>`);
  el.append(wrap);
  const $ = (sel) => wrap.querySelector(sel);
  const pane = $('.av-pane');
  const board = $('.avatar-board');
  const body = $('.av-body');
  const hint = $('.av-hint');
  const press = (box, value) => {
    for (const b of box.querySelectorAll('[data-v]')) b.setAttribute('aria-pressed', String(b.dataset.v === String(value)));
  };

  // ---- Große Vorschau ----
  let bodyKey = '';
  function paintBody() {
    const w = Math.round(body.clientWidth * Math.min(3, window.devicePixelRatio || 1));
    if (!w || onBlank()) return;
    const fig = figure();
    const key = `${w}|${JSON.stringify(fig)}`;
    if (key === bodyKey) return;
    bodyKey = key;
    body.width = w;
    body.height = Math.round((w * FRAMES.ring.h) / FRAMES.ring.w);
    paintFigure(body.getContext('2d'), fig, pc, w);
    const name = fig.kind === 'mensch' ? 'Mensch' : FIGURES.find((f) => f.id === fig.id).name;
    body.setAttribute('aria-label', `Deine Figur: ${name}`);
  }
  const bodySize = new ResizeObserver(paintBody);
  bodySize.observe(body);

  const plain = (strokes) => strokes.map((x) => ({ c: x.e ? resolveBg(bg, pc) : x.c, w: x.w, p: x.p }));
  /** Was der TV bekommt: ein leeres Blatt ohne Striche gibt es dort nicht, dann bleibt es bei der Figur. */
  function avatar() {
    if (!drawing()) {
      const strokes = plain(ink.fig.strokes);
      return strokes.length ? { fig: figure(), strokes } : { fig: figure() };
    }
    const av = { strokes: plain(ink.blank.strokes) };
    if (bg !== DEFAULT_BG) av.bg = resolveBg(bg, pc);
    if (ink.blank.strokes.some((x) => x.h)) av.hat = true;
    return av;
  }
  function stored() {
    const onFig = { fig: figure(), strokes: ink.fig.strokes };
    const onSheet = { strokes: ink.blank.strokes, bg };
    const out = drawing() ? { ...onSheet, draft: onFig } : { ...onFig, ...(ink.blank.strokes.length ? { draft: onSheet } : {}) };
    const other = sanitizeFigure(kind === 'mensch' ? { kind: 'figur', ...figur } : { kind: 'mensch', human });
    return { ...out, alt: other };
  }

  let previewTimer = 0;
  /** Kleine Vorschau in Spielerleistengröße: Zu feine Striche fallen schon beim Malen auf. */
  function preview() {
    clearTimeout(previewTimer);
    if (tab !== 'malen') return;
    previewTimer = setTimeout(() => {
      $('.av-preview-shots').innerHTML = avatarHtml({ name: me.name, color: pc, avatar: avatar() }, BAR_FACE, { festive: false });
    }, 120);
  }
  /** Knöpfe und Vorschau an den Stand anpassen. */
  function sync() {
    paintBody();
    preview();
    $('#save').textContent = onBlank() && !drawing() ? 'Figur nehmen' : 'Fertig';
    const none = !sketch.strokes.length;
    $('#undo').disabled = none && !sketch.sheet.past.length;
    $('#clear').disabled = none;
  }

  // ---- Malen ----
  const sketch = new Sketch($('.av-ink'), {
    sheet: ink[base],
    max: MAX_STROKES,
    pen: () => (erasing ? { c: resolveBg(bg, pc), w: Math.min(0.08, SIZES[size][1] * 1.6), e: 1 } : { c: color, w: SIZES[size][1] }),
    rubber: () => (erasing && base === 'fig' ? SIZES[size][1] * 0.8 + 0.01 : 0), // auf der Figur gehen ganze Striche weg
    tap: (pt) => {
      if (!sticker) return null;
      const list = stickerStrokes(sticker, pt[0], pt[1], { color: pc });
      if (sketch.full(list.length)) {
        toast('Kein Platz mehr für diesen Sticker');
        return [];
      }
      const group = 1 + Math.max(0, ...sketch.strokes.map((x) => x.s || 0));
      for (const x of list) x.s = group; // gehört zusammen (Radierer)
      if (sticker === 'hat') list[0].h = 1; // eigener Partyhut → TV setzt keinen zweiten auf
      pickSticker(null);
      return list;
    },
    onFull: () => toast('Dein Bild ist voll – nimm etwas zurück'),
    onChange: () => {
      last = base;
      painted = true;
      sync();
    },
  });
  function layBase() {
    const blank = onBlank();
    board.classList.toggle('blank', blank);
    sketch.use(ink[blank ? 'blank' : 'fig'], blank ? { bg: resolveBg(bg, pc) } : { clip: ringClip });
  }

  function note() {
    const st = STICKERS.find((x) => x.id === sticker);
    const text = tab !== 'malen' ? '' : st ? `Tippe, wo ${st.label} hin soll` : erasing && base === 'fig' && sub === 'pen' ? 'Wisch über einen Strich' : '';
    hint.hidden = !text;
    hint.textContent = text;
  }
  function pickSticker(id) {
    sticker = id;
    if (sub === 'stickers') press(pane, id);
    note();
  }

  // ---- Reiter ----
  function pickTab(next) {
    tab = next;
    if (tab !== 'malen') kind = tab;
    sub = { figur: 'id', mensch: 'hair', malen: 'pen' }[tab];
    sticker = null;
    wrap.dataset.tab = tab;
    press($('.av-kind'), tab);
    press($('.av-base'), base);
    layBase();
    buildSubs();
    buildPane();
    sync();
  }
  function buildSubs() {
    const box = $('.av-subs');
    const list = SUBS[tab === 'malen' ? base : tab];
    if (!list.some(([v]) => v === sub)) sub = list[0][0];
    box.innerHTML = list.map(([v, name]) => `<button data-v="${v}">${name}</button>`).join('');
    press(box, sub);
  }
  $('.av-subs').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || b.dataset.v === sub) return;
    sub = b.dataset.v;
    sticker = null;
    press($('.av-subs'), sub);
    buildPane();
  };
  $('.av-kind').onclick = (e) => {
    const b = e.target.closest('button');
    if (b && b.dataset.v !== tab) pickTab(b.dataset.v);
  };
  $('.av-base').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || b.dataset.v === base) return;
    base = last = b.dataset.v;
    press($('.av-base'), base);
    sticker = null;
    layBase();
    const was = sub;
    buildSubs();
    if (sub !== was) buildPane();
    note();
    sync();
  };

  // ---- Inhalt der Reiter ----
  let tiles = []; // { canvas, fig: () => Figur, key } der offenen Seite
  let raf = 0;
  /** Vorschauen nach und nach malen (höchstens ein paar ms je Bild), die sichtbaren zuerst. */
  function paintTiles() {
    cancelAnimationFrame(raf);
    const mid = pane.scrollTop + pane.clientHeight / 2;
    const far = (t) => Math.abs(t.btn.offsetTop + t.btn.offsetHeight / 2 - pane.offsetTop - mid);
    const todo = tiles.map((t) => ({ t, fig: t.fig() })).filter(({ t, fig }) => t.key !== JSON.stringify(fig))
      .map((x) => ({ ...x, far: far(x.t) })).sort((a, b) => a.far - b.far);
    const step = () => {
      const end = performance.now() + 6;
      while (todo.length && performance.now() < end) {
        const { t, fig } = todo.shift();
        t.key = JSON.stringify(fig);
        const g = t.canvas.getContext('2d');
        g.clearRect(0, 0, t.canvas.width, t.canvas.height);
        g.drawImage(tileImage(fig, pc), 0, 0);
      }
      if (todo.length) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  /** Kachel-Raster: options [[Wert, Beschriftung, Vorlesetext?]], fig(Wert) → Vorschau, pick(Wert). */
  function addTiles(options, current, fig, pick) {
    const grid = h('<div class="av-tiles"></div>');
    for (const [v, name, label] of options) {
      const btn = h(`<button class="av-tile" data-v="${esc(v)}"${label ? ` aria-label="${esc(label)}"` : ''}><span class="av-pic"><canvas width="${TILE_W}" height="${Math.round(TILE_W * 1.25)}" aria-hidden="true"></canvas></span>${name ? `<span class="av-name">${esc(name.replace(/^(.{5,})brille$/, '$1\u00adbrille'))}</span>` : ''}</button>`);
      btn.onclick = () => {
        pick(v);
        picked();
        press(grid, v);
        paintTiles();
        sync();
      };
      grid.append(btn);
      tiles.push({ btn, canvas: btn.querySelector('canvas'), fig: () => fig(v), key: '' });
    }
    press(grid, current);
    pane.append(grid);
    // gewählte Kachel ins Bild holen, wenn sie nicht wenigstens halb zu sehen ist
    const on = grid.querySelector('[aria-pressed="true"]');
    if (on && on.offsetTop + on.offsetHeight / 2 > pane.offsetTop + pane.clientHeight) pane.scrollTop = on.offsetTop - pane.offsetTop - (pane.clientHeight - on.offsetHeight) / 2;
  }
  /** Farbtupfer: options [[Wert, Name, Farbe]]. */
  function addSwatches(cls, label, options, current, pick) {
    const box = h(`<div class="${cls}" role="group" aria-label="${label}">${options.map(([v, name, c]) => `<button class="c" data-v="${esc(v)}" aria-label="${esc(name)}"><i style="background:${c}"></i></button>`).join('')}</div>`);
    box.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      press(box, b.dataset.v);
      pick(b.dataset.v);
    };
    press(box, current);
    pane.append(box);
    return box;
  }
  const entries = (map) => Object.entries(map);
  const setPart = (key) => (v) => { parts = { ...parts, [key]: v }; };
  const PANES = {
    id: () => addTiles(FIGURES.map((f) => [f.id, f.name]), figur.id,
      (id) => sanitizeFigure({ kind: 'figur', id, color: colorOf[id] ?? 0 }),
      (id) => { figur = { id, color: colorOf[id] ?? 0 }; }),
    color: () => addTiles(FIGURES.find((f) => f.id === figur.id).colors.map((_, i) => [i, '', `Farbe ${i + 1}`]), figur.color,
      (c) => figure({ color: c }),
      (c) => { figur = { ...figur, color: c }; colorOf[figur.id] = c; }),
    hair: () => {
      const swatches = addSwatches('av-row', 'Haarfarbe', HAIR_COLORS.map((c, i) => [i, `Haarfarbe ${HAIR_COLOR_NAMES[i]}`, c]), human.hc, (v) => {
        human = { ...human, hc: Number(v) };
        picked();
        paintTiles();
        sync();
      });
      const on = swatches.querySelector('[aria-pressed="true"]');
      swatches.scrollLeft = on.offsetLeft - swatches.offsetLeft - swatches.clientWidth / 2;
      addTiles(entries(HAIR), human.hair, (hair) => figure({ human: { ...human, hair } }), (hair) => { human = { ...human, hair }; });
    },
    skin: () => addTiles(SKINS.map((_, i) => [i, '', `Hautton ${i + 1}`]), human.skin, (skin) => figure({ human: { ...human, skin } }), (skin) => { human = { ...human, skin }; }),
    beard: () => addTiles(entries(BEARDS), human.beard, (beard) => figure({ human: { ...human, beard } }), (beard) => { human = { ...human, beard }; }),
    look: () => addTiles(entries(LOOKS), parts.look, (look) => figure({ look, glasses: 'ohne' }), setPart('look')),
    hat: () => addTiles(entries(HATS), parts.hat, (hat) => figure({ hat }), setPart('hat')),
    glasses: () => addTiles(entries(GLASSES), parts.glasses, (glasses) => figure({ glasses }), setPart('glasses')),
    pen: () => {
      const pal = addSwatches('palette', 'Farbe', COLORS.map((c, i) => [c, `Farbe ${COLOR_NAMES[i]}`, c]), erasing ? null : color, (v) => {
        color = v;
        setEraser(false);
      });
      const tools = h(`<div class="tools" role="group" aria-label="Stift">
        ${SIZES.map(([name], i) => `<button class="secondary" data-size="${i}" aria-label="Stift ${name.toLowerCase()}"><span class="size" style="width:${5 + i * 6}px;height:${5 + i * 6}px"></span></button>`).join('')}
        <button class="secondary" id="erase" aria-label="Radierer">${icon('eraser')}</button></div>`);
      const eraser = tools.querySelector('#erase');
      const markSize = () => tools.querySelectorAll('[data-size]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.size) === size)));
      const setEraser = (on) => {
        erasing = on;
        eraser.setAttribute('aria-pressed', String(on));
        press(pal, on ? null : color);
        note();
      };
      tools.querySelectorAll('[data-size]').forEach((b) => { b.onclick = () => { size = Number(b.dataset.size); markSize(); }; });
      eraser.onclick = () => setEraser(!erasing);
      pane.append(tools);
      markSize();
      setEraser(erasing);
    },
    // Vorschau-Symbole werden aus denselben Strichen gemalt, die später im Bild landen
    stickers: () => {
      const box = h('<div class="av-stickers"></div>');
      for (const st of STICKERS) {
        const b = h(`<button class="secondary" data-v="${st.id}" aria-label="${esc(st.label)}"><canvas width="96" height="96" aria-hidden="true"></canvas></button>`);
        const g = b.querySelector('canvas').getContext('2d');
        for (const s of stickerStrokes(st.id, 0.5, 0.5, { color: pc, scale: 2.2 })) drawStroke(g, s, 96, 96);
        b.onclick = () => pickSticker(sticker === st.id ? null : st.id);
        box.append(b);
      }
      pane.append(h('<p class="muted av-tip">Such dir einen aus und tipp dann oben auf die Stelle</p>'), box);
      press(box, null);
    },
    bg: () => addSwatches('palette', 'Hintergrund', AVATAR_BGS.map((c, i) => [i, `Hintergrund ${BG_NAMES[i]}`, resolveBg(c, pc)]), AVATAR_BGS.indexOf(bg), (v) => {
      bg = AVATAR_BGS[v];
      for (const x of ink.blank.strokes) if (x.e) x.c = resolveBg(bg, pc); // Radierer-Striche wandern mit
      last = 'blank';
      layBase();
      sync();
    }),
  };
  function buildPane() {
    cancelAnimationFrame(raf);
    tiles = [];
    pane.innerHTML = '';
    pane.scrollTop = 0;
    PANES[sub]();
    if (tiles.length) paintTiles();
    note();
  }

  // ---- Knöpfe ----
  $('#dice').onclick = () => {
    parts = {
      look: any(Object.keys(LOOKS)),
      hat: Math.random() < 0.6 ? any(Object.keys(HATS)) : 'ohne',
      glasses: Math.random() < 0.35 ? any(Object.keys(GLASSES)) : 'ohne',
    };
    if (kind === 'mensch') {
      human = {
        skin: any(SKINS.map((_, i) => i)), hair: any(Object.keys(HAIR)), hc: any(HAIR_COLORS.map((_, i) => i)),
        beard: Math.random() < 0.35 ? any(Object.keys(BEARDS)) : 'ohne',
      };
    } else {
      const f = any(FIGURES.filter((x) => x.id !== figur.id));
      figur = { id: f.id, color: any(f.colors.map((_, i) => i)) };
      colorOf[f.id] = figur.color;
    }
    picked();
    buildPane();
    sync();
  };
  $('#undo').onclick = () => sketch.undo();
  $('#clear').onclick = () => sketch.clear();
  const commit = () => save(avatar(), stored());
  $('#save').onclick = () => {
    sketch.finish();
    commit();
    done();
  };
  /** Ohne Speichern raus; Gemaltes geht nicht ohne Rückfrage verloren. */
  let asking = false;
  async function leave() {
    if (asking) return;
    if (painted) {
      asking = true;
      const yes = await confirmModal('Gemaltes verwerfen?', 'Deine Änderungen sind dann weg.', 'Verwerfen');
      asking = false;
      if (!yes || !wrap.isConnected) return;
    }
    done();
  }
  $('#cancel').onclick = leave;
  backCloses(wrap, () => {
    setTimeout(leave, 0); // erst nach dem Verlaufs-Schritt, sonst stünde die Rückfrage unter dem Editor
    return !painted;
  });

  pickTab(tab);

  return {
    /** Beim erzwungenen Verlassen (Spielstart, Mitternacht) Ungespeichertes behalten – nur wenn wirklich etwas geändert wurde. */
    keep() {
      sketch.finish();
      if (last === 'blank') {
        tab = 'malen'; // auch wenn gerade nur in den Figuren geblättert wird
        base = 'blank';
        if (!drawing()) return;
      }
      if (last) commit();
    },
    destroy() {
      sketch.destroy();
      bodySize.disconnect();
      cancelAnimationFrame(raf);
      clearTimeout(previewTimer);
    },
  };
}
