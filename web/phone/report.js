// Fehler am Handy an den TV melden („clientError“, siehe PROTOCOL.md) – erscheinen dort im Debug-Overlay
// mit Spielername und Browser. Gedrosselt: höchstens MAX je Seitenaufruf, frühestens alle GAP_MS,
// gleiche Meldung nur einmal. Das Melden selbst darf nie werfen.
//
//   const report = errorReporter((msg) => net.send(msg));
//   report.install();                 // window: error + unhandledrejection
//   report(err, 'Ansicht');           // abgefangene Fehler (z. B. „Hoppla“-Seite)

export const MAX_REPORTS = 5;
export const GAP_MS = 10_000;
const MAX_TEXT = 300;
// Harmlose Browser-Meldungen, die keinen Fehler der Arena bedeuten
const NOISE = /^ResizeObserver loop|^Script error\.?$/;

/** Kurzform des Browsers für die Fehlersuche, z. B. „iOS 15.2“, „Chrome 120“, „Firefox 128“. */
export function browserLabel(ua = globalThis.navigator?.userAgent ?? '') {
  let m = /OS (\d+)_(\d+)(?:_\d+)? like Mac OS X/.exec(ua);
  if (m) return `iOS ${m[1]}.${m[2]}`;
  m = /(?:Chrome|CriOS)\/(\d+)/.exec(ua);
  if (m) {
    const samsung = /SamsungBrowser\/(\d+)/.exec(ua);
    return `${samsung ? `Samsung Internet ${samsung[1]} / ` : ''}Chrome ${m[1]}`;
  }
  m = /(?:Firefox|FxiOS)\/(\d+)/.exec(ua);
  if (m) return `Firefox ${m[1]}`;
  m = /Version\/([\d.]+).*Safari/.exec(ua);
  if (m) return `Safari ${m[1]}`;
  return ua.slice(0, 60) || '?';
}

function describe(err) {
  if (err == null) return 'unbekannter Fehler';
  if (typeof err === 'string') return err;
  const msg = err.message ? `${err.name && err.name !== 'Error' ? `${err.name}: ` : ''}${err.message}` : String(err);
  // Erste Stapelzeile mit Datei:Zeile hilft beim Finden, ohne die Nachricht aufzublähen
  const at = String(err.stack ?? '').split('\n').find((l) => /\.js:\d+/.test(l));
  const where = at ? /([\w./-]+\.js:\d+(?::\d+)?)/.exec(at)?.[1]?.replace(/^.*\/(?=[^/]+\/[^/]+$)/, '') : '';
  return where ? `${msg} (${where})` : msg;
}

/**
 * @param {(msg: {type:'clientError', message:string, where:string, browser:string}) => void} send
 * @param {{now?: () => number, browser?: string}} [opts]
 */
export function errorReporter(send, { now = () => Date.now(), browser = browserLabel() } = {}) {
  const seen = new Set();
  let count = 0;
  let last = -Infinity;
  const report = (err, where = '') => {
    try {
      const message = describe(err).slice(0, MAX_TEXT);
      if (NOISE.test(message)) return false;
      const key = `${where}|${message}`;
      const t = now();
      if (count >= MAX_REPORTS || seen.has(key) || t - last < GAP_MS) return false;
      seen.add(key);
      count++;
      last = t;
      send({ type: 'clientError', message, where: String(where).slice(0, 40), browser });
      return true;
    } catch {
      return false;
    }
  };
  report.install = (target = globalThis) => {
    target.addEventListener?.('error', (e) => report(e.error ?? e.message, 'Fehler'));
    target.addEventListener?.('unhandledrejection', (e) => report(e.reason, 'Promise'));
  };
  return report;
}
