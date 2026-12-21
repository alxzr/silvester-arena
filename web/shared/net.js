// WebSocket-Verbindungen zum Relay-Server (Protokoll: PROTOCOL.md).

function wsUrl(query) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws?${query}`;
}

/** Close-Codes des Servers (PROTOCOL.md). */
export const CLOSE_REPLACED = 4000; // dasselbe Gerät hat sich neu verbunden
export const CLOSE_TOO_MANY = 4003; // zu viele Geräte verbunden

const MIN_DELAY = 400;
const MAX_DELAY = 3000;

/** Nächste Wartezeit vor dem Neuverbinden: wächst bis 3 s, bei „zu viele Geräte“ 10 s; mit etwas Zufall,
 *  damit nicht alle Handys nach einem TV-Neustart im selben Augenblick anklopfen. */
export function nextDelay(delay, code, rnd = Math.random) {
  const base = code === CLOSE_TOO_MANY ? 10_000 : delay;
  return Math.round(base * (0.85 + rnd() * 0.3));
}

class Reconnecting {
  constructor(query, onData, onStatus = () => {}) {
    this.query = query;
    this.onData = onData;
    this.onStatus = onStatus;
    this.delay = MIN_DELAY;
    this.lastRx = Date.now();
    this.connect();
  }

  get open() {
    return this.ws?.readyState === 1;
  }

  connect() {
    clearTimeout(this.retryTimer);
    let ws;
    try {
      ws = new WebSocket(wsUrl(this.query));
    } catch {
      this.retryTimer = setTimeout(() => this.connect(), MAX_DELAY);
      return;
    }
    this.ws = ws;
    // Hängt der Aufbau (z. B. Handy wacht auf, bevor das WLAN wieder da ist), nicht ewig warten
    clearTimeout(this.connectTimer);
    this.connectTimer = setTimeout(() => {
      if (this.ws === ws && ws.readyState === 0) this.reconnect();
    }, 5000);
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.delay = MIN_DELAY;
      this.lastRx = Date.now();
      this.onStatus(true);
      this.onOpen?.();
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      this.lastRx = Date.now();
      let data;
      try { data = JSON.parse(e.data); } catch { return; }
      this.onData(data);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return; // bewusst ersetzte Verbindung
      this.onStatus(false, e.code);
      if (e.code === CLOSE_REPLACED) return; // durch neuere Verbindung desselben Geräts ersetzt
      this.retryTimer = setTimeout(() => this.connect(), nextDelay(this.delay, e.code));
      this.delay = Math.min(this.delay * 1.6, MAX_DELAY);
    };
  }

  /** Verbindung sofort neu aufbauen (z. B. nach dem Aufwecken des Handys). */
  reconnect() {
    const old = this.ws;
    this.ws = null;
    try { old?.close(); } catch { /* egal */ }
    this.onStatus(false, 0);
    this.connect();
  }

  sendRaw(obj) {
    if (!this.open) return false;
    this.ws.send(JSON.stringify(obj));
    return true;
  }
}

/** TV-Seite: empfängt {type:'open'|'close'|'msg', id|from, data}. */
export class HostConnection extends Reconnecting {
  constructor(onEvent, onStatus) {
    super('role=host', onEvent, onStatus);
    // TV aus dem Standby zurück: nicht erst auf den nächsten Versuch warten
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !this.open && this.ws?.readyState !== 0) this.reconnect();
    });
  }

  send(to, data) {
    this.sendRaw({ to, data });
  }

  broadcast(data) {
    this.sendRaw({ to: '*', data });
  }
}

const HEARTBEAT_MS = 3000;
const DEAD_AFTER_MS = 9000; // so lange nichts vom TV gehört → Verbindung gilt als tot
const OUTBOX_TTL_MS = 8000;

/**
 * Handy-Seite. Hält die Verbindung aktiv am Leben:
 * - Herzschlag alle 3 s (enthält die Handy-Uhrzeit für den Mitternachts-Abgleich),
 *   der TV antwortet – bleibt das aus, wird neu verbunden („Zombie“-Verbindungen)
 * - Nachrichten, die während einer kurzen Trennung entstehen, werden nachgeschickt
 * - beim Zurückkehren in den Browser-Tab sofort prüfen und ggf. neu verbinden
 */
export class PlayerConnection extends Reconnecting {
  constructor(id, onMessage, onStatus, { beforeFlush } = {}) {
    super(`role=player&id=${encodeURIComponent(id)}`, onMessage, onStatus);
    this.outbox = [];
    this.beforeFlush = beforeFlush;
    this.hb = setInterval(() => this.heartbeat(), HEARTBEAT_MS);
    this.build = null; // Version der App am TV, mit der diese Seite geladen wurde
    this.version = null; // App-Version (versionName) laut /api/info
    // Zurück aus Hintergrund/Bildschirmsperre: Die Verbindung sieht oft noch „offen“ aus, ist aber tot
    // (iOS Safari friert Seiten ein, Android Chrome drosselt sie) → sofort prüfen statt bis zu 9 s zu warten.
    const wake = () => {
      if (document.visibilityState !== 'visible') return;
      if (!this.open || Date.now() - this.lastRx > HEARTBEAT_MS * 1.5) this.reconnect();
      else this.heartbeat();
    };
    document.addEventListener('visibilitychange', wake);
    document.addEventListener('resume', wake); // Chrome: eingefrorene Seite läuft weiter
    addEventListener('focus', wake);
    addEventListener('pageshow', (e) => { if (e.persisted) this.reconnect(); });
    addEventListener('online', () => { if (!this.open) this.reconnect(); });
  }

  /**
   * Nach einem App-Update am TV hat das Handy noch die alte Seite im Speicher (Tab im Hintergrund,
   * Safari-Zurück-Cache). Nach dem Wiederverbinden die Version vergleichen und bei Bedarf neu laden.
   */
  async checkBuild() {
    try {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const t = setTimeout(() => ctl?.abort(), 4000);
      const info = await fetch('/api/info', { cache: 'no-store', signal: ctl?.signal }).then((r) => r.json());
      clearTimeout(t);
      if (info?.version) this.version = info.version; // Anzeige im Einstellungen-Blatt
      if (!info?.build) return;
      if (this.build === null) this.build = info.build;
      else if (info.build !== this.build) location.reload();
    } catch { /* nicht wichtig */ }
  }

  heartbeat() {
    if (!this.open) return;
    if (Date.now() - this.lastRx > DEAD_AFTER_MS) {
      this.reconnect();
      return;
    }
    this.sendRaw({ type: 'hb', t: Date.now() });
  }

  onOpen() {
    this.checkBuild();
    this.beforeFlush?.();
    const now = Date.now();
    const pending = this.outbox.filter((m) => now - m.at < OUTBOX_TTL_MS);
    this.outbox = [];
    for (const m of pending) this.sendRaw(m.data);
  }

  /** Wichtige Nachricht: wird bei kurzer Trennung nachgeschickt. */
  send(data) {
    if (this.sendRaw(data)) return;
    this.outbox.push({ at: Date.now(), data });
    if (this.outbox.length > 30) this.outbox.shift();
  }

  /** Flüchtige Nachricht (z. B. Ziel-Vorschau): nur senden, wenn gerade verbunden. */
  sendVolatile(data) {
    this.sendRaw(data);
  }
}
