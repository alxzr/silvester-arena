// WebSocket-Verbindungen zum Relay-Server (Protokoll: PROTOCOL.md).

function wsUrl(query) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws?${query}`;
}

class Reconnecting {
  constructor(query, onData, onStatus = () => {}) {
    this.query = query;
    this.onData = onData;
    this.onStatus = onStatus;
    this.delay = 400;
    this.lastRx = Date.now();
    this.connect();
  }

  get open() {
    return this.ws?.readyState === 1;
  }

  connect() {
    clearTimeout(this.retryTimer);
    const ws = new WebSocket(wsUrl(this.query));
    this.ws = ws;
    // Hängt der Aufbau (z. B. Handy wacht auf, bevor das WLAN wieder da ist), nicht ewig warten
    clearTimeout(this.connectTimer);
    this.connectTimer = setTimeout(() => {
      if (this.ws === ws && ws.readyState === 0) this.reconnect();
    }, 5000);
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.delay = 400;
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
      if (e.code === 4000) return; // durch neuere Verbindung desselben Geräts ersetzt
      this.retryTimer = setTimeout(() => this.connect(), this.delay);
      this.delay = Math.min(this.delay * 1.6, 3000);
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
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (!this.open || Date.now() - this.lastRx > HEARTBEAT_MS * 1.5) this.reconnect();
      else this.heartbeat();
    });
    addEventListener('pageshow', (e) => { if (e.persisted) this.reconnect(); });
    addEventListener('online', () => { if (!this.open) this.reconnect(); });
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
