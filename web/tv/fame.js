// Ruhmeshalle: dauerhafte Bestenliste über alle Abende – reine Logik ohne DOM/Speicher.
// Der TV legt den Stand als JSON im localStorage ab (FAME_KEY); diese Datei liest, bereinigt,
// ergänzt und verkleinert ihn. Darstellung: fame-page.js.
//
// Stand (Version 1):
//   { v: 1, since, games, players: [Eintrag], records: [Rekord] }
//   Eintrag: { key, name, evenings, games, wins, mixWins, sent, cheered, firstAt, lastAt,
//              byGame: { <spiel>: { played, wins } }, awards: [{ title, icon, n }] }
//   Rekord:  { key: '<spiel>|<optionen>', game, value, better: 'high'|'low', name, label, at }
//   solo (optional – Stände bis 3.1 haben es nicht): [Solo-Rekord], getrennt von `records`
//   Solo-Rekord: { key: '<spiel>|<optionen>|solo', game, value, better, name, label, at }
//            name '' = aus der Zeit vor der Ruhmeshalle übernommen (Korkenknall-Bestwert ohne Namen)
//
// Namen gelten unabhängig von Groß-/Kleinschreibung und doppelten Leerzeichen als gleich.

export const FAME_VERSION = 1;
export const FAME_KEY = 'silvester-arena.fame';
/** Höchstens so viele Namen – wer am längsten nicht mehr gespielt hat, fliegt zuerst. */
export const MAX_NAMES = 60;
/** Obergrenze für den gespeicherten Text (localStorage ist klein und mit anderem geteilt). */
export const MAX_BYTES = 100_000;
/** Liegt das letzte Spiel eines Namens länger zurück, beginnt für ihn ein neuer Abend. */
export const EVENING_GAP_MS = 6 * 3600_000;
/** Ab diesen Siegzahlen gibt es einen Glückwunsch am TV. */
export const WIN_MILESTONES = [5, 10, 25, 50, 75, 100, 150, 200, 300, 500, 750, 1000];
const MAX_AWARDS = 30;
const MAX_RECORDS = 80;
/** Höchstens so viele Solo-Rekorde (je Spiel und Einstellung einer) – die ältesten fliegen zuerst. */
export const MAX_SOLO = 80;
const NUM_MAX = 1e7;

export function emptyFame(now = Date.now()) {
  return { v: FAME_VERSION, since: now, games: 0, players: [], records: [], solo: [] };
}

/** Vergleichsschlüssel eines Namens. */
export function normName(name) {
  return String(name ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

const count = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(NUM_MAX, Math.floor(Number(v)))) : 0);
const time = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
// eslint-disable-next-line no-control-regex -- Steuerzeichen werden bewusst entfernt
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]/g, '').slice(0, max);
const GAME_ID = /^[a-z][a-z0-9-]{0,23}$/;

/**
 * Gespeicherten Stand lesen. Verträgt kaputtes JSON, falsche Typen und unsinnige Werte (die werden
 * verworfen bzw. zurechtgerückt). Stammt der Stand von einer neueren App-Version, kommt er mit
 * `readOnly: true` zurück – dann wird nichts überschrieben (zurückgespielte App zerstört nichts).
 */
export function parseFame(raw, now = Date.now()) {
  let data = raw;
  if (typeof raw === 'string') {
    try { data = JSON.parse(raw); } catch { data = null; }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return emptyFame(now);
  const v = Number(data.v);
  if (Number.isFinite(v) && v > FAME_VERSION) return { ...emptyFame(now), readOnly: true };
  return migrate(data, now);
}

/** Ältere bzw. unvollständige Stände auf Version 1 bringen. */
function migrate(data, now) {
  const out = emptyFame(time(data.since) || now);
  out.games = count(data.games);
  // Vorläufer ohne Versionsnummer: players als Objekt { name: {…} } statt Liste
  let list = data.players;
  if (list && typeof list === 'object' && !Array.isArray(list)) list = Object.entries(list).map(([name, p]) => ({ name, ...(p && typeof p === 'object' ? p : {}) }));
  const seen = new Map();
  for (const p of Array.isArray(list) ? list : []) {
    const entry = cleanPlayer(p);
    if (!entry) continue;
    const twin = seen.get(entry.key);
    if (twin) mergeInto(twin, entry);
    else {
      seen.set(entry.key, entry);
      out.players.push(entry);
    }
  }
  for (const r of Array.isArray(data.records) ? data.records : []) {
    const rec = cleanRecord(r);
    if (rec && !out.records.some((x) => x.key === rec.key)) out.records.push(rec);
  }
  out.records = out.records.slice(-MAX_RECORDS);
  for (const r of Array.isArray(data.solo) ? data.solo : []) {
    const rec = cleanSolo(r);
    if (rec && !out.solo.some((x) => x.key === rec.key)) out.solo.push(rec);
  }
  out.solo = capSolo(out.solo);
  prune(out);
  return out;
}

function cleanPlayer(p) {
  if (!p || typeof p !== 'object') return null;
  const name = text(p.name, 24).trim();
  const key = normName(name);
  if (!key) return null;
  const byGame = {};
  if (p.byGame && typeof p.byGame === 'object' && !Array.isArray(p.byGame)) {
    for (const [id, g] of Object.entries(p.byGame)) {
      if (!GAME_ID.test(id) || !g || typeof g !== 'object') continue;
      const played = count(g.played);
      const wins = Math.min(count(g.wins), played);
      if (played) byGame[id] = { played, wins };
    }
  }
  const awards = [];
  for (const a of Array.isArray(p.awards) ? p.awards : []) {
    const title = text(a?.title, 40).trim();
    if (!title || awards.some((x) => x.title === title)) continue;
    const n = count(a.n);
    if (n) awards.push({ title, icon: text(a.icon, 8) || 'star', n });
  }
  const games = count(p.games);
  return {
    key,
    name,
    evenings: count(p.evenings),
    games,
    wins: Math.min(count(p.wins), games),
    mixWins: count(p.mixWins),
    sent: count(p.sent),
    cheered: count(p.cheered),
    firstAt: time(p.firstAt),
    lastAt: time(p.lastAt),
    byGame,
    awards: awards.slice(0, MAX_AWARDS),
  };
}

function mergeInto(a, b) {
  for (const k of ['evenings', 'games', 'wins', 'mixWins', 'sent', 'cheered']) a[k] = Math.min(NUM_MAX, a[k] + b[k]);
  const first = Math.min(a.firstAt || Infinity, b.firstAt || Infinity);
  a.firstAt = Number.isFinite(first) ? first : 0;
  if (b.lastAt > a.lastAt) {
    a.lastAt = b.lastAt;
    a.name = b.name;
  }
  for (const [id, g] of Object.entries(b.byGame)) {
    const t = a.byGame[id] ?? (a.byGame[id] = { played: 0, wins: 0 });
    t.played += g.played;
    t.wins += g.wins;
  }
  for (const aw of b.awards) addAward(a, aw.title, aw.icon, aw.n);
}

function cleanRecord(r) {
  if (!r || typeof r !== 'object') return null;
  const game = text(r.game, 24);
  const value = Number(r.value);
  const name = text(r.name, 24).trim();
  if (!GAME_ID.test(game) || !Number.isFinite(value) || !name || !['high', 'low'].includes(r.better)) return null;
  const key = text(r.key, 200) || game;
  if (!key.startsWith(`${game}|`) && key !== game) return null;
  return { key, game, value, better: r.better, name, label: text(r.label, 40), at: time(r.at) };
}

function cleanSolo(r) {
  if (!r || typeof r !== 'object') return null;
  const game = text(r.game, 24);
  const value = Number(r.value);
  if (!GAME_ID.test(game) || !Number.isFinite(value) || r.better !== soloBetter(game)) return null;
  const key = text(r.key, 200);
  if (!key.startsWith(`${game}|`) || !key.endsWith(SOLO_SUFFIX)) return null;
  return { key, game, value, better: r.better, name: text(r.name, 24).trim(), label: text(r.label, 40), at: time(r.at) };
}

/** Obergrenze: die jüngsten MAX_SOLO behalten (Reihenfolge bleibt). */
function capSolo(list, max = MAX_SOLO) {
  if (list.length <= max) return list;
  const keep = new Set([...list].sort((a, b) => b.at - a.at).slice(0, max));
  return list.filter((r) => keep.has(r));
}

/** Eintrag zu einem Namen (legt ihn bei Bedarf an). */
export function entryFor(data, name, now = Date.now()) {
  const key = normName(name);
  if (!key) return null;
  let e = data.players.find((p) => p.key === key);
  if (!e) {
    e = { key, name: text(name, 24).trim(), evenings: 0, games: 0, wins: 0, mixWins: 0, sent: 0, cheered: 0, firstAt: now, lastAt: 0, byGame: {}, awards: [] };
    data.players.push(e);
  } else e.name = text(name, 24).trim() || e.name; // aktuelle Schreibweise übernehmen
  return e;
}

function addAward(e, title, icon, n = 1) {
  const a = e.awards.find((x) => x.title === title);
  if (a) a.n = Math.min(NUM_MAX, a.n + n);
  else e.awards.push({ title, icon: icon || 'star', n });
  if (e.awards.length > MAX_AWARDS) {
    e.awards.sort((x, y) => y.n - x.n);
    e.awards.length = MAX_AWARDS;
  }
}

const sum = (list) => list.reduce((s, x) => s + x, 0);
export const awardCount = (e) => sum(e.awards.map((a) => a.n));

/**
 * Ein beendetes Spiel eintragen.
 * @param {object} data Stand (wird verändert)
 * @param {{game:string, optionsKey?:string, players:{id:string,name:string}[],
 *          ranking:{id:string, place:number, score?:number}[], highlights?:{id:string,title:string,icon?:string}[]}} res
 *   `score` ist optional (rückwärtskompatibel): eine vergleichbare Zahl je Spieler, z. B. Punkte oder Schläge.
 *   Ob mehr oder weniger besser ist, ergibt sich aus der Platzierung selbst.
 * @returns {string[]} Neuigkeiten für einen Toast („10. Sieg für Anna!“, „Neuer Rekord …“)
 */
export function recordGame(data, res, now = Date.now()) {
  if (data.readOnly || !GAME_ID.test(res?.game ?? '')) return [];
  const news = [];
  const byId = new Map((res.players ?? []).map((p) => [p.id, p]));
  const ranking = (res.ranking ?? []).filter((r) => byId.has(r?.id) && Number.isFinite(r.place));
  if (!ranking.length) return [];
  data.games = Math.min(NUM_MAX, data.games + 1);
  // Allein gespielt zählt als Spiel, aber nicht als Sieg
  const contest = ranking.length >= 2;
  for (const r of ranking) {
    const e = entryFor(data, byId.get(r.id).name, now);
    if (!e) continue;
    if (!e.games || now - e.lastAt > EVENING_GAP_MS) e.evenings++;
    e.lastAt = now;
    e.games++;
    const g = e.byGame[res.game] ?? (e.byGame[res.game] = { played: 0, wins: 0 });
    g.played++;
    if (contest && r.place === 1) {
      e.wins++;
      g.wins++;
      if (WIN_MILESTONES.includes(e.wins)) news.push(`${e.wins}. Sieg für ${e.name}!`);
    }
  }
  for (const h of res.highlights ?? []) {
    const p = byId.get(h?.id);
    const title = text(h?.title, 40).trim();
    if (!p || !title) continue;
    const e = entryFor(data, p.name, now);
    if (e) addAward(e, title, text(h.icon, 8));
  }
  const rec = recordFrom(res, ranking, byId);
  if (rec) {
    const old = data.records.find((x) => x.key === rec.key);
    const beats = !old || (rec.better === 'high' ? rec.value > old.value : rec.value < old.value);
    if (beats) {
      if (old) news.push(`Neuer Rekord: ${rec.name} schafft ${rec.label || rec.value}!`);
      data.records = [...data.records.filter((x) => x.key !== rec.key), { ...rec, at: now }].slice(-MAX_RECORDS);
    }
  }
  prune(data);
  return news;
}

/** Rekordwert eines Spiels – nur, wenn jeder ein `score` hat und die Platzierung die Richtung verrät. */
function recordFrom(res, ranking, byId) {
  if (ranking.length < 2 || !ranking.every((r) => Number.isFinite(r.score))) return null;
  const sorted = [...ranking].sort((a, b) => a.place - b.place);
  const best = sorted[0];
  const worst = sorted[sorted.length - 1];
  if (best.place === worst.place || best.score === worst.score) return null;
  const better = best.score > worst.score ? 'high' : 'low';
  const label = String(best.scoreLabel ?? '').slice(0, 40);
  return { key: `${res.game}|${res.optionsKey ?? ''}`, game: res.game, value: best.score, better, name: byId.get(best.id).name, label };
}

// ---- Solo-Rekorde ---------------------------------------------------------------------------
// Wer allein spielt, spielt gegen den Bestwert dieses Fernsehers: ein Rekord je Spiel und Einstellung
// (Schlüssel '<spiel>|<optionen>|solo', Optionen wie bei den Mehrspieler-Rekorden, siehe optionsKey). Er gehört
// dem Gerät, nicht einem Namen – das Ergebnisbild sagt dazu, wer ihn hält, wenn es jemand anderes war.

const SOLO_SUFFIX = '|solo';
/** Spiele, in denen weniger besser ist (Minigolf: Schläge). Alle anderen: mehr ist besser. */
const LOW_IS_BETTER = ['golf'];
export const soloBetter = (game) => (LOW_IS_BETTER.includes(game) ? 'low' : 'high');
export const soloKey = (game, optsKey = '') => `${game}|${optsKey}${SOLO_SUFFIX}`;

/**
 * Solo-Partie gegen den Rekord halten. Nur bei genau einer Person mit Zahl (`score`).
 * Bei „mehr ist besser“ zählt 0 nicht als Rekord (nichts geschafft ist kein Ziel).
 * @returns {null | {game, key, better, value, label, name, status: 'first'|'new'|'tie'|'kept'|'none', prev: object|null}}
 *   prev: der Rekord vor dieser Partie (bei 'new' der überbotene).
 */
export function recordSolo(data, res, now = Date.now()) {
  if (data.readOnly || !GAME_ID.test(res?.game ?? '')) return null;
  const byId = new Map((res.players ?? []).map((p) => [p.id, p]));
  const ranking = (res.ranking ?? []).filter((r) => byId.has(r?.id) && Number.isFinite(r.place));
  if (ranking.length !== 1 || !Number.isFinite(Number(ranking[0].score))) return null;
  if (!Array.isArray(data.solo)) data.solo = [];
  const r = ranking[0];
  const game = res.game;
  const better = soloBetter(game);
  const value = Number(r.score);
  const key = soloKey(game, res.optionsKey ?? '');
  const name = text(byId.get(r.id).name, 24).trim();
  const label = text(r.scoreLabel, 40);
  const old = data.solo.find((x) => x.key === key) ?? null;
  const prev = old ? { ...old } : null;
  const info = { game, key, better, value, label, name, prev };
  if (better === 'high' && value <= 0) return { ...info, status: prev ? 'kept' : 'none' };
  const beats = !old || (better === 'high' ? value > old.value : value < old.value);
  if (!beats) return { ...info, status: value === old.value ? 'tie' : 'kept' };
  data.solo = capSolo([...data.solo.filter((x) => x.key !== key), { key, game, value, better, name, label, at: now }]);
  return { ...info, status: old ? 'new' : 'first' };
}

/** Bestwert eines Spiels unter diesen Optionen (oder null) – z. B. für die Anzeige im laufenden Spiel. */
export function soloRecord(data, game, optsKey = '') {
  return (data?.solo ?? []).find((x) => x.key === soloKey(game, optsKey)) ?? null;
}

/**
 * Alte eigene Bestwerte (z. B. Korkenknall bis 3.1: Zahl ohne Namen) übernehmen. Nur, wenn es unter dem
 * Schlüssel noch keinen oder einen schlechteren Rekord gibt. @returns {boolean} etwas übernommen?
 */
export function importSolo(data, { game, optsKey = '', value, label = '' }) {
  if (data.readOnly || !GAME_ID.test(game ?? '')) return false;
  const v = Number(value);
  const better = soloBetter(game);
  if (!Number.isFinite(v) || (better === 'high' && v <= 0)) return false;
  if (!Array.isArray(data.solo)) data.solo = [];
  const key = soloKey(game, optsKey);
  const old = data.solo.find((x) => x.key === key);
  if (old && (better === 'high' ? old.value >= v : old.value <= v)) return false;
  data.solo = capSolo([...data.solo.filter((x) => x.key !== key), { key, game, value: v, better, name: '', label: text(label, 40), at: 0 }]);
  return true;
}

const shownValue = (r) => r.label || String(r.value);
/** „21. Dez. 2026“ – leer, wenn unbekannt. */
export function shortDate(at) {
  if (!at) return '';
  try { return new Date(at).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; }
}
/** Wer hielt den Rekord? „Anna, 3. Dez. 2026“ – nur für Rekorde mit Namen (übernommene alte Werte haben keinen). */
function holderText(r) {
  const when = shortDate(r.at);
  return when ? `${r.name}, ${when}` : r.name;
}

/**
 * Texte fürs Ergebnisbild (TV und Handy): { status, title, line, head, today, best, note } oder null.
 * title/line: alles in einem Satz (ältere Handys); head/today/best/note: Überschrift, „Heute“, Rekord
 * ({label, value, by} oder null) und ein Hinweis – so stehen Heute und Rekord nebeneinander.
 * Ein fremder Rekordhalter wird mit Name und Datum genannt, der eigene nicht. Ein übernommener Rekord ohne Namen
 * (Korkenknall-Bestwert aus 3.1.0) heißt „von früher“ – niemand wird als „früherer Rekord“ angesprochen.
 */
export function soloLines(info) {
  if (!info) return null;
  const today = shownValue(info);
  const prev = info.prev;
  const old = prev && !prev.name; // übernommen, ohne Namen
  const mine = prev && prev.name && normName(prev.name) === normName(info.name);
  const holder = prev && prev.name && !mine ? ` (${holderText(prev)})` : '';
  // Für die Ergebnisbilder (ui-plan 3A): Heute und Rekord nebeneinander, gleiche Einheit (beides fertige Labels),
  // ein fremder Halter mit Namen und Datum, ein übernommener Wert „von früher“.
  const best = (label) => prev && { label, value: shownValue(prev), by: old ? 'von früher' : mine ? '' : holderText(prev) };
  const cells = (head, label, note = '') => ({ head, today, best: label ? best(label) : null, note });
  switch (info.status) {
    case 'first':
      return { status: 'first', title: 'Erster Solo-Rekord!', line: `${today} – ab jetzt die Marke, die du knacken musst.`, ...cells('Erster Solo-Rekord!', '', 'Ab jetzt die Marke, die du knacken musst.') };
    case 'new':
      return { status: 'new', title: 'Neuer Solo-Rekord!', line: `Heute: ${today} – alter Rekord: ${shownValue(prev)}${old ? ' (von früher)' : holder}`, ...cells('Neuer Solo-Rekord!', 'Alter Rekord') };
    case 'tie':
      return { status: 'tie', title: 'Rekord eingestellt!', line: `Heute: ${today} – genau wie ${mine ? 'dein Rekord' : old ? 'der Rekord von früher' : `der Rekord${holder}`}`, ...cells('Rekord eingestellt!', mine ? 'Dein Rekord' : 'Rekord') };
    case 'kept':
      return {
        status: 'kept',
        title: `${mine ? 'Dein Rekord' : 'Rekord'}: ${shownValue(prev)}${old ? ' (von früher)' : ''}`,
        line: `Heute: ${today}${holder ? ` · Rekord hält ${holderText(prev)}` : ''}`,
        ...cells(mine ? 'Dein Rekord bleibt stehen' : 'Der Rekord bleibt stehen', mine ? 'Dein Rekord' : 'Rekord'),
      };
    case 'none':
      return { status: 'none', title: 'Noch kein Solo-Rekord', line: 'Hol beim nächsten Mal Punkte – dann steht hier dein erster.', ...cells('Noch kein Solo-Rekord', '', 'Hol beim nächsten Mal Punkte – dann steht hier dein erster.') };
    default:
      return null;
  }
}

/**
 * Solo-Rubrik der Ruhmeshalle: ein Rekord je Spiel – der mit den Standard-Optionen (`defaultKeys[game]` =
 * Mehrspieler-Schlüssel '<spiel>|<optionen>'), sonst der jüngste. In Spielreihenfolge.
 */
export function soloBoard(data, gameIds, defaultKeys = {}) {
  const out = [];
  for (const game of gameIds) {
    const recs = (data.solo ?? []).filter((r) => r.game === game);
    if (!recs.length) continue;
    const std = recs.find((r) => r.key === `${defaultKeys[game] ?? `${game}|`}${SOLO_SUFFIX}`);
    out.push(std ?? [...recs].sort((a, b) => b.at - a.at)[0]);
  }
  return out;
}

/** Siegerehrung nach einem Party-Mix: Abendsieger bekommen einen Mix-Sieg. */
export function recordMixWin(data, names, now = Date.now()) {
  if (data.readOnly) return [];
  const news = [];
  for (const name of names) {
    const e = entryFor(data, name, now);
    if (!e) continue;
    e.mixWins++;
    news.push(e.mixWins === 1 ? `Erster Party-Mix-Sieg für ${e.name}!` : `${e.mixWins}. Party-Mix-Sieg für ${e.name}!`);
  }
  prune(data);
  return news;
}

/** Reaktion zählen: gesendet von `from`, optional „erhalten“ (😂/👏) von `to`. */
export function recordReaction(data, from, to = null, now = Date.now()) {
  if (data.readOnly) return;
  const e = entryFor(data, from, now);
  if (e) e.sent = Math.min(NUM_MAX, e.sent + 1);
  if (to && normName(to) !== normName(from)) {
    const t = entryFor(data, to, now);
    if (t) t.cheered = Math.min(NUM_MAX, t.cheered + 1);
  }
}

/** Zu viele Namen → die am längsten nicht mehr aktiven verdrängen. */
export function prune(data, max = MAX_NAMES) {
  if (data.players.length <= max) return data;
  const recent = (p) => p.lastAt || p.firstAt || 0;
  const keep = [...data.players].sort((a, b) => recent(b) - recent(a)).slice(0, max);
  const set = new Set(keep);
  data.players = data.players.filter((p) => set.has(p));
  return data;
}

/** Als Text für den Speicher – passt es nicht unter maxBytes, fliegen die ältesten Namen. */
export function serializeFame(data, maxBytes = MAX_BYTES) {
  const copy = { ...data, players: [...data.players], records: [...data.records], solo: [...(data.solo ?? [])] };
  delete copy.readOnly;
  let json = JSON.stringify(copy);
  // Erst Rekorde (Solo- und Mehrspieler, je die ältesten), sobald es mehr davon gibt als Namen, dann Namen
  while (json.length > maxBytes) {
    if (copy.solo.length > copy.players.length && copy.solo.length >= copy.records.length) copy.solo = capSolo(copy.solo, copy.solo.length - 1);
    else if (copy.records.length > copy.players.length) copy.records.shift();
    else if (copy.players.length > 1) prune(copy, Math.max(1, Math.floor(copy.players.length * 0.8)));
    else if (copy.records.length) copy.records.shift();
    else if (copy.solo.length) copy.solo = capSolo(copy.solo, copy.solo.length - 1);
    else break;
    json = JSON.stringify(copy);
  }
  return json;
}

// ---- Auswertung für die Anzeige ----------------------------------------------------------------

/** Bestenliste: Siege, dann Mix-Siege, Spiele, Name. Nur wer schon gespielt hat. */
export function leaderboard(data, limit = 10) {
  return data.players
    .filter((p) => p.games > 0)
    .sort((a, b) => b.wins - a.wins || b.mixWins - a.mixWins || b.games - a.games || a.name.localeCompare(b.name, 'de'))
    .slice(0, limit);
}

/**
 * Rekord-Schlüssel der Optionen eines Spiels („rounds=3&spicy=false“). Roher Wert: der Party-Mix spielt z. B.
 * Stadt, Land, Knall mit 2 Runden – das ist kein 3-Runden-Rekord. Fehlt ein Wert, gilt der Standard.
 */
export function optionsKey(def, opts = {}) {
  return (def?.options ?? []).map((o) => `${o.key}=${['string', 'number', 'boolean'].includes(typeof opts?.[o.key]) ? opts[o.key] : o.default}`).join('&');
}

/**
 * Meister je Spiel: meiste Siege (Gleichstand: weniger Spiele, dann jüngster Sieg), dazu der Rekord.
 * Rekorde gibt es je Optionen; gezeigt wird der mit den Standard-Optionen (`defaultKeys[game]` = Rekord-Schlüssel),
 * nur ohne einen solchen der jüngste.
 */
export function masters(data, gameIds, defaultKeys = {}) {
  const out = [];
  for (const game of gameIds) {
    let best = null;
    for (const p of data.players) {
      const g = p.byGame[game];
      if (!g?.wins) continue;
      if (!best || g.wins > best.wins || (g.wins === best.wins && (g.played < best.played || (g.played === best.played && p.lastAt > best.p.lastAt)))) {
        best = { p, wins: g.wins, played: g.played };
      }
    }
    const recs = data.records.filter((r) => r.game === game);
    const record = recs.find((r) => r.key === defaultKeys[game]) ?? recs.sort((a, b) => b.at - a.at)[0] ?? null;
    if (best || record) out.push({ game, name: best?.p.name ?? null, key: best?.p.key ?? null, wins: best?.wins ?? 0, record });
  }
  return out;
}

/** Lustige Titel: key → [{icon, title}]. Bei Gleichstand bekommen alle Besten den Titel. */
export const TITLES = [
  { icon: 'trophy', title: 'Seriensieger', value: (p) => p.wins, min: 3 },
  { icon: 'heart', title: 'Dauergast', value: (p) => p.evenings, min: 2 },
  { icon: 'dice', title: 'Spielefresser', value: (p) => p.games, min: 8 },
  { icon: 'target', title: 'Allrounder', value: (p) => Object.values(p.byGame).filter((g) => g.wins).length, min: 3 },
  { icon: 'party', title: 'Mix-Meister', value: (p) => p.mixWins, min: 1 },
  { icon: 'medal1', title: 'Ordenssammler', value: awardCount, min: 4 },
  { icon: 'heart', title: 'Applausmagnet', value: (p) => p.cheered, min: 5 },
  { icon: 'bubble', title: 'Emoji-Schleuder', value: (p) => p.sent, min: 25 },
];

export function titles(data) {
  const out = new Map();
  for (const t of TITLES) {
    let best = 0;
    for (const p of data.players) best = Math.max(best, t.value(p));
    if (best < t.min) continue;
    for (const p of data.players) {
      if (t.value(p) !== best) continue;
      if (!out.has(p.key)) out.set(p.key, []);
      out.get(p.key).push({ icon: t.icon, title: t.title });
    }
  }
  return out;
}
