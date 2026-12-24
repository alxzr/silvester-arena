// Musik: richtiges Stück je TV-Zustand, Lautstärke-Einstellungen am Handy, keine Konsolenfehler.
// Zum „Abhören“ ohne Ohren: alle Stücke und Effekte per OfflineAudioContext rendern (scripts/audio-report.mjs)
// und die Zielgrößen der Abmischung prüfen – im Speicher. WAV-Dateien nur mit ARENA_WAV=1 (Ordner wird ausgegeben).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, skipRules, leaderMenu, setting, singleGames, ceremonyDone } from './harness.mjs';
import { tmpDir } from './tmp.mjs';
import { measureAudio, formatReport } from '../scripts/audio-report.mjs';
import { FX_MIX } from '../web/tv/sound.js';
import { COMPILED } from '../web/tv/music.js';

const COMPILED_LOOPS = Object.values(COMPILED).filter((p) => p.loop).map((p) => p.id);

let server;
let browser;
before(async () => {
  server = await startServer();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  server?.stop();
});

const music = (tv) => tv.evaluate(() => window.__arena.music);
async function waitMusic(tv, want, playing = want, timeout = 8000) {
  try {
    await tv.waitForFunction(([w, p]) => {
      const m = window.__arena.music;
      return m.want === w && m.playing === p;
    }, [want, playing], { timeout });
  } catch {
    assert.fail(`erwartet ${want}/${playing}, ist ${JSON.stringify(await music(tv))}`);
  }
}

test('Je TV-Zustand das passende Stück, Pause duckt, Einstellungen am Handy', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  // Vor der ersten Geste: Stück gemerkt, aber noch kein AudioContext (keine Autoplay-Warnung im Browser)
  assert.deepEqual(await tv.evaluate(() => [window.__arena.music.want, window.__arena.music.ctx]), ['lobby', 'none']);
  await tv.mouse.click(5, 5); // erster Klick entsperrt den Ton
  await waitMusic(tv, 'lobby');
  await tv.waitForFunction(() => window.__arena.music.ctx === 'running' && window.__arena.music.voices > 0);
  assert.deepEqual((await music(tv)).levels, { music: 'quiet', fx: 'normal' });

  // Spielregeln → Jingle, danach Minigolf mit dezentem Groove
  await singleGames(anna);
  const card = anna.locator('.catalog .game-card', { hasText: 'Minigolf' });
  await card.locator('.head').click();
  await card.locator('button', { hasText: '3 (kurz)' }).click();
  await anna.click('#party-start');
  await waitMusic(tv, 'intro');
  await skipRules(anna);
  await waitMusic(tv, 'groove');

  // Pause: Musik läuft leise weiter
  await leaderMenu(anna, 'Pause');
  await tv.waitForFunction(() => window.__arena.music.paused === true);
  await leaderMenu(anna, 'Weiter');
  await tv.waitForFunction(() => window.__arena.music.paused === false);

  // Spiel meldet Spannung (wie Rundenspiele in den letzten 10 s) und eine eigene Stimmung
  await tv.evaluate(async () => (await import('/tv/sound.js')).sound.tension(true));
  await waitMusic(tv, 'tension');
  await tv.evaluate(async () => {
    const { sound } = await import('/tv/sound.js');
    sound.tension(false);
    sound.mood('action');
  });
  await waitMusic(tv, 'action');

  // Ergebnis: Tusch, dann nahtlos Lobbymusik
  await tv.evaluate(() => window.__arena.finishGame());
  await waitMusic(tv, 'tusch');
  await waitMusic(tv, 'tusch', 'lobby');
  await ceremonyDone(tv);
  await anna.click('#next');
  await waitMusic(tv, 'lobby');

  // Schätzeisen = Rätselspiel → ruhiger Denk-Loop
  await singleGames(anna);
  const est = anna.locator('.game-card', { hasText: 'Schätzeisen' });
  await est.locator('.head').click();
  await anna.click('#party-start');
  await skipRules(anna);
  await waitMusic(tv, 'think');
  await tv.evaluate(() => window.__arena.finishGame());
  await waitMusic(tv, 'tusch');
  await ceremonyDone(tv);
  await anna.click('#next');

  // Siegerehrung: erst Trommelwirbel, zum Sieg die Fanfare
  await anna.click('text=Siegerehrung jetzt zeigen');
  await waitMusic(tv, 'podium');
  await waitMusic(tv, 'fanfare', 'fanfare', 12000);

  // Lautstärke am Handy: Musik leise → normal → aus, Effekte aus; im TV gespeichert
  await tv.waitForFunction(() => window.__arena.finaleReady, null, { timeout: 15_000 }); // OK wirkt erst 1,5 s nach dem Sieger-Moment
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('.lobby');
  await setting(anna, 'Musik', 'Normal');
  await tv.waitForFunction(() => JSON.parse(localStorage.getItem('arena.audio')).music === 'normal');
  await setting(anna, 'Musik', 'Aus');
  await tv.waitForFunction(() => window.__arena.music.levels.music === 'off' && window.__arena.music.playing === null);
  await tv.waitForFunction(() => window.__arena.music.voices === 0, null, { timeout: 8000 });
  await anna.locator('.settings-sheet .set-switch', { hasText: 'Soundeffekte' }).click();
  await anna.waitForSelector('.set-switch[data-k="fx"][aria-pressed="false"]');
  assert.deepEqual(await tv.evaluate(() => JSON.parse(localStorage.getItem('arena.audio'))), { music: 'off', fx: 'off' });
  await setting(anna, 'Musik', 'Leise');
  await waitMusic(tv, 'lobby');

  // Hintergrund (Android onPause / verborgener Tab) hält den AudioContext an
  await tv.evaluate(() => window.__arenaBackground(true));
  await tv.waitForFunction(() => window.__arena.music.ctx === 'suspended');
  await tv.evaluate(() => window.__arenaBackground(false));
  await tv.waitForFunction(() => window.__arena.music.ctx === 'running');

  assert.deepEqual(errors, []);
  await tv.context().close();
  await anna.context().close();
});

test('Mitternacht: Countdown-Musik, dann Glocken und Neujahrsthema, danach Lobby', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&silvester=4&final=3&celebrate=6', errors);
  await openPhone(browser, server.base, 'Anna', errors);
  await tv.mouse.click(5, 5);
  await waitMusic(tv, 'countdown', 'countdown', 8000);
  await waitMusic(tv, 'newyear', 'newyear', 8000);
  await waitMusic(tv, 'lobby', 'lobby', 12000);
  assert.deepEqual(errors, []);
  await tv.context().close();
});

test('Offline gerendert: Abmischung von Musik und Effekten innerhalb der Zielgrößen', async () => {
  // Misst wie scripts/audio-report.mjs (dort auch die Messmethoden). Grenzen bewusst mit etwas Luft.
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  // WAV (~100 MB) nur auf Wunsch: ARENA_WAV=1 → bleibt liegen, nach 6 h räumt der nächste Lauf ihn weg
  const dir = process.env.ARENA_WAV ? tmpDir('audio', { keep: true }) : false;
  const res = await measureAudio(tv, { wav: dir });
  console.log(formatReport(res).replace(/^/gm, '# '));
  if (dir) console.log(`# WAV-Dateien: ${dir}`);
  const problems = [];
  const check = (ok, msg) => { if (!ok) problems.push(msg); };

  // Musik: TV-taugliches Spektrum, kein Clipping, sauber geschlossene Schleifen, keine Lücken
  const louds = res.music.map((m) => m.lufs).sort((a, b) => a - b);
  const median = louds[Math.floor(louds.length / 2)];
  for (const m of res.music) {
    const mid = m.bands['250-1k'] + m.bands['1k-4k'];
    check(mid >= 0.44, `${m.id}: nur ${(mid * 100).toFixed(0)} % zwischen 250 Hz und 4 kHz`);
    check(m.bands['<120'] <= 0.25, `${m.id}: ${(m.bands['<120'] * 100).toFixed(0)} % unter 120 Hz`);
    check(m.bands['1k-4k'] >= 0.05, `${m.id}: kaum Präsenz (1–4 kHz ${(m.bands['1k-4k'] * 100).toFixed(1)} %)`);
    check(m.bands['>4k'] <= 0.3, `${m.id}: zu schrill`);
    check(Math.abs(m.lufs - median) <= 1.5, `${m.id}: Lautheit ${m.lufs.toFixed(1)} LUFS, Median ${median.toFixed(1)}`);
    check(m.lufs > -26 && m.lufs < -16, `${m.id}: Lautheit ${m.lufs.toFixed(1)} LUFS`);
    check(m.peakDb < -1 && m.clips === 0, `${m.id}: Spitze ${m.peakDb.toFixed(1)} dBFS`);
    check(Math.abs(m.dc) < 1e-3, `${m.id}: Gleichanteil ${m.dc}`);
    check(m.longestSilence <= m.barSeconds, `${m.id}: ${m.longestSilence.toFixed(2)} s Stille`);
    check(m.loopClick < 3, `${m.id}: Sprung am Schleifenpunkt ×${m.loopClick.toFixed(1)}`);
    check(m.hangingVoices === 0 && m.dangling === 0, `${m.id}: ${m.hangingVoices} hängende Stimmen, ${m.dangling} verbundene Knoten`);
  }
  check(res.quietGap >= 9.5 && res.quietGap <= 12.5, `Musik leise/normal: ${res.quietGap.toFixed(1)} dB`);

  // Effekte: nach Wichtigkeit gestaffelt (lauteste 100 ms), keiner clippt, keiner unhörbar, alles aufgeräumt
  const loudest = {};
  for (const m of res.fx) {
    check(m.peakDb < -0.5 && m.clips === 0, `${m.id}: Spitze ${m.peakDb.toFixed(1)} dBFS`);
    check(m.loud100 > -25, `${m.id}: zu leise (${m.loud100.toFixed(1)})`);
    check(m.dangling === 0, `${m.id}: ${m.dangling} Knoten bleiben verbunden`);
    check(Math.abs(m.dc) < 1e-3, `${m.id}: Gleichanteil ${m.dc}`);
    loudest[m.name] = Math.max(loudest[m.name] ?? -Infinity, m.loud100);
  }
  const RANGE = { A: [-15.5, -10.5], B: [-19, -14.5], C: [-24, -19] };
  const byTier = { A: [], B: [], C: [] };
  for (const [name, l] of Object.entries(loudest)) {
    const tier = FX_MIX[name]?.tier;
    check(tier, `${name}: keine Stufe in FX_MIX`);
    if (!tier) continue;
    byTier[tier].push(l);
    check(l >= RANGE[tier][0] && l <= RANGE[tier][1], `${name} (${tier}): ${l.toFixed(1)} statt ${RANGE[tier].join('…')}`);
  }
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  check(mean(byTier.A) > mean(byTier.B) + 2.5 && mean(byTier.B) > mean(byTier.C) + 2.5, 'Stufen nicht klar getrennt');
  // Effekte liegen über der Musik: Treffer schon ohne Ducking über typischen Musikspitzen („normal“),
  // selbst Ticks über der Standardstufe „leise“ (Ducking senkt die Musik zusätzlich um 1–7 dB)
  const peaks = res.music.filter((m) => COMPILED_LOOPS.includes(m.id)).map((m) => m.loud100).sort((a, b) => a - b);
  const musicPeak = peaks[Math.floor(peaks.length / 2)];
  check(mean(byTier.A) > musicPeak + 1.5, `Treffer (${mean(byTier.A).toFixed(1)}) nicht klar über der Musik (${musicPeak.toFixed(1)})`);
  check(mean(byTier.C) > musicPeak - res.quietGap, `Ticks (${mean(byTier.C).toFixed(1)}) unter leiser Musik`);

  // Ducking: Korkenknall-Salve hält die Musik ruhig unten (kein Pumpen) und gibt sie danach zügig frei
  const { burst, single } = res.duck;
  check(burst.rippleDb <= 1, `Ducking pumpt (${burst.rippleDb.toFixed(1)} dB)`);
  check(burst.depthDb <= -1.5 && burst.depthDb >= -8, `Ducking-Tiefe ${burst.depthDb.toFixed(1)} dB`);
  check(burst.recoverS <= 1 && single.recoverS <= 1, `Erholung ${burst.recoverS} s / ${single.recoverS} s`);

  assert.deepEqual(problems, []);
  assert.deepEqual(errors, []);
  await tv.context().close();
});
