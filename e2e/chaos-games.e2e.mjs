// Störungslauf über alle zwölf Spiele: Bots spielen bis zum Ergebnis, dazwischen feste Störungsfolgen
// (Pause, Überspringen, Reload, Funkloch, Spielleitung fällt aus, Spieler geht, alle weg, TV-Neustart,
// Mehrfach-Tipps, verspätete Antworten). Invarianten und Treiber: e2e/chaos-kit.mjs.
// Mehr Seeds lokal: node e2e/chaos-explore.mjs <spiel|all> <seeds> <handys> alle
import { describe, it, before, after } from 'node:test';
import { startServer, launch } from './harness.mjs';
import { chaosRun } from './chaos-kit.mjs';

// Je Spiel 1–2 schnelle, deterministische Läufe; zusammen decken sie jede Störung mehrfach ab.
const RUNS = [
  // längste Läufe zuerst, damit die fünf parallelen Plätze gleichmäßig ausgelastet sind
  ['golf', 1, 3, ['allAway', 'skip', 'leaderOut']],
  ['golf', 2, 1, ['pause', 'offline', 'reload', 'spam', 'late']],
  ['emoji', 2, 1, ['spam', 'offline', 'pause', 'late']],
  ['slk', 4, 2, ['leave', 'offline', 'spam', 'pause', 'late']],
  ['fib', 4, 1, ['reload', 'pause', 'leaderOut', 'late', 'spam']],
  ['estimate', 4, 2, ['leave', 'leaderOut', 'reload', 'tvReload']],
  ['confess', 3, 1, ['pause', 'leave', 'reload', 'late']],
  ['estimate', 1, 1, ['pause', 'allAway', 'late', 'spam']],
  ['whowould', 4, 1, ['leaderOut', 'spam', 'tvReload', 'late']],
  ['timing', 2, 1, ['pause', 'late', 'reload', 'spam', 'offline']],
  ['blei', 2, 1, ['pause', 'leaderOut', 'late', 'spam']],
  ['tiel', 2, 1, ['pause', 'spam', 'reload', 'offline', 'late']],
  ['kork', 1, 3, ['tvReload', 'pause', 'late']],
  ['draw', 2, 1, ['pause', 'reload', 'offline', 'late', 'spam']],
  ['kork', 4, 1, ['reload', 'pause', 'leaderOut', 'spam', 'leave']],
];

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

describe('Störungslauf je Spiel', { concurrency: 5 }, () => {
  for (const [game, phones, seed, sequence] of RUNS) {
    it(`${game} mit ${phones} Handy${phones > 1 ? 's' : ''} (Seed ${seed}): ${sequence.join(', ')}`, async () => {
      // eigener Relay-Server je Lauf (genau ein TV je Server), damit mehrere Läufe parallel gehen
      let server;
      for (let i = 0; !server; i++) {
        try { server = await startServer(); } catch (err) { if (i >= 2) throw err; } // unter Last startet er manchmal zäh
      }
      try {
        await chaosRun(browser, server.base, {
          game, phones, seed, sequence,
          gap: [1500, 3000], offlineMs: [3000, 7000], skipEvery: [1000, 2500], skipStuckMs: 2500, maxMs: 150_000,
        });
      } finally {
        server.stop();
      }
    });
  }
});
