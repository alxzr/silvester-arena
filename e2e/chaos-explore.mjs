// Lokale Fehlersuche mit vielen Seeds (nicht Teil der Suite):
//   node e2e/chaos-explore.mjs <spiel|all> [seeds=5] [handys=1,2,4] [störungen=standard|alle]
import { startServer, launch } from './harness.mjs';
import { chaosRun, MIN_PLAYERS } from './chaos-kit.mjs';

const [which = 'all', seedsArg = '5', phonesArg = '1,2,4', kinds = 'standard', from = '1'] = process.argv.slice(2);
const games = which === 'all' ? Object.keys(MIN_PLAYERS) : which.split(',');
const ALL = ['pause', 'skip', 'reload', 'offline', 'leaderOut', 'leave', 'spam', 'late', 'allAway', 'tvReload'];
const server = await startServer();
const browser = await launch();
const fails = [];
let runs = 0;
try {
  for (const game of games) {
    for (const n of phonesArg.split(',').map(Number)) {
      if (n < MIN_PLAYERS[game]) continue;
      for (let seed = Number(from); seed < Number(from) + Number(seedsArg); seed++) {
        runs++;
        const t = Date.now();
        try {
          const res = await chaosRun(browser, server.base, { game, phones: n, seed, log: !!process.env.LOG, maxMs: Number(process.env.MAXMS) || 240_000, ...(kinds === 'alle' ? { disturb: ALL } : {}) });
          console.log(`ok   ${game} ${n} Handys Seed ${seed} (${(res.ms / 1000).toFixed(0)} s)`);
        } catch (err) {
          fails.push(err.message);
          console.log(`FAIL ${game} ${n} Handys Seed ${seed} (${((Date.now() - t) / 1000).toFixed(0)} s)\n${err.message}\n`);
        }
      }
    }
  }
} finally {
  await browser.close();
  server.stop();
}
console.log(`\n${runs - fails.length}/${runs} ok`);
process.exit(fails.length ? 1 : 0);
