package de.silvesterarena.tv

import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.decodeURLPart
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.ApplicationCallPipeline
import io.ktor.server.application.call
import io.ktor.server.application.install
import io.ktor.server.cio.CIO
import io.ktor.server.engine.ApplicationEngine
import io.ktor.server.engine.embeddedServer
import io.ktor.server.request.header
import io.ktor.server.request.path
import io.ktor.server.response.header
import io.ktor.server.response.respond
import io.ktor.server.response.respondBytes
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.websocket.DefaultWebSocketServerSession
import io.ktor.server.websocket.WebSockets
import io.ktor.server.websocket.pingPeriod
import io.ktor.server.websocket.timeout
import io.ktor.server.websocket.webSocket
import io.ktor.websocket.CloseReason
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readText
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.ClosedReceiveChannelException
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.time.Duration
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import java.util.zip.GZIPOutputStream

/**
 * Eingebauter Server der TV-App – gleiches Verhalten wie server/dev-server.mjs (siehe PROTOCOL.md):
 *
 *  - liefert die Web-Oberfläche aus den App-Assets (assets/web/…) aus
 *  - GET /api/info  → {"phoneUrl": "http://<LAN-IP>:<port>/", "build": "…", "version": "3.0.0"} für QR-Code und Anzeige
 *  - /ws?role=host            → die TV-Seite (WebView), genau eine Verbindung
 *  - /ws?role=player&id=<id>  → je ein Handy; Nachrichten werden nur zwischen Host und Handys weitergereicht
 *
 * Schutz gegen fremde/kaputte Geräte im WLAN: nur private Absenderadressen, nur IP-Adressen als Host
 * (gegen DNS-Rebinding), WebSockets nur von der eigenen Seite (Origin), begrenzte Zahl Verbindungen,
 * Nachrichten-Drossel je Handy und ein Sendepuffer je Verbindung, damit ein hängendes Handy den Rest nicht aufhält.
 *
 * @param build    Kennung der installierten Version – ändert sie sich, laden die Handys die Seite neu.
 * @param version  App-Version (versionName) – nur zur Anzeige im Debug-Overlay und am Handy.
 * @param lanAddress liefert die IPv4-Adresse im lokalen Netz (für den QR-Code).
 * @param readAsset liefert den Inhalt einer Datei unterhalb von web/ (oder null) – in der App aus den Assets,
 *                  im JVM-Test direkt aus einer Tabelle.
 */
class GameServer(
    private val ports: List<Int> = DEFAULT_PORTS,
    private val build: String = "dev",
    private val version: String = "dev",
    private val lanAddress: () -> String = { scanLanAddress() },
    private val readAsset: (String) -> ByteArray?,
) {
    constructor(port: Int, readAsset: (String) -> ByteArray?) : this(listOf(port), readAsset = readAsset)

    /** Tatsächlich belegter Port (erster freier aus [ports]). */
    @Volatile
    var port: Int = ports.first()
        private set

    val isRunning: Boolean get() = engine != null

    /** Wunschport war belegt → anderer Port und damit andere Herkunft der TV-Seite (eigener localStorage). */
    val onFallbackPort: Boolean get() = isRunning && port != ports.first()

    /** Der eigentlich gewünschte Port (erster aus der Liste). */
    val preferredPort: Int get() = ports.first()

    private val players = ConcurrentHashMap<String, Peer>()

    /** Zahl der verbundenen Handys (für die Selbstabschaltung des Dienstes nach langer Pause). */
    val playerCount: Int get() = players.size

    @Volatile
    private var host: Peer? = null

    @Volatile // isRunning liest auch der Brücken-Thread (ArenaBackup)
    private var engine: ApplicationEngine? = null

    /** Startet auf dem ersten freien Port – falls z. B. eine andere TV-App schon 8080 belegt. */
    @Synchronized
    fun start() {
        if (engine != null) return
        var last: Exception? = null
        for (p in ports) {
            try {
                engine = createEngine(p).start(wait = false)
                port = p
                return
            } catch (e: Exception) {
                last = e
            }
        }
        throw last ?: IllegalStateException("kein Port")
    }

    private fun createEngine(port: Int): ApplicationEngine =
        embeddedServer(CIO, port = port, host = "0.0.0.0") {
            install(WebSockets) {
                pingPeriod = Duration.ofSeconds(PING_SECONDS)
                timeout = Duration.ofSeconds(PING_TIMEOUT_SECONDS) // halboffene Verbindungen (Handy weg ohne Abmelden)
                maxFrameSize = MAX_MESSAGE_BYTES.toLong()
            }
            // Wächter vor allen Routen: nur lokales Netz, nur IP-Hostnamen, WebSocket nur von der eigenen Seite
            intercept(ApplicationCallPipeline.Plugins) {
                val req = call.request
                val hostHeader = req.header(HttpHeaders.Host)
                val ok = isLocalNetwork(req.local.remoteAddress) &&
                    isSafeHostHeader(hostHeader) &&
                    (req.path() != "/ws" || isSameOrigin(req.header(HttpHeaders.Origin), hostHeader))
                if (!ok) {
                    call.respondText("Forbidden", status = HttpStatusCode.Forbidden)
                    finish()
                }
            }
            routing {
                get("/api/info") {
                    call.response.header(HttpHeaders.CacheControl, "no-store")
                    val json = JSONObject()
                        .put("phoneUrl", "http://${lanAddress()}:$port/")
                        .put("build", build)
                        .put("version", version)
                        .toString()
                    call.respondText(json, ContentType.Application.Json)
                }
                webSocket("/ws") {
                    val remote = call.request.local.remoteAddress
                    when (call.request.queryParameters["role"]) {
                        // Host ist nur die TV-Seite in der eigenen WebView – sonst könnte ein Gast im WLAN den TV verdrängen
                        "host" -> if (isLoopback(remote)) handleHost(this) else close(CloseReason(4001, "host only local"))
                        "player" -> handlePlayer(this, call.request.queryParameters["id"].orEmpty(), remote)
                        else -> close(CloseReason(4001, "bad request"))
                    }
                }
                get("{path...}") {
                    val path = assetPath(call.request.path())
                    if (path == null) {
                        call.respondText("Forbidden", status = HttpStatusCode.Forbidden)
                        return@get
                    }
                    serveAsset(call, path)
                }
            }
        }

    // ---- Dateien: Caching und Kompression (wie server/dev-server.mjs, siehe PROTOCOL.md) ----------------
    //
    // HTML (und /api/*) nie zwischenspeichern – so holt jedes Handy nach einem Update sofort die neue Seite.
    // JS, CSS, Schriften, Bilder darf der Browser behalten, muss aber jedes Mal nachfragen (no-cache + ETag → 304).
    // Das ETag ist die Build-Kennung: Die Assets ändern sich nur mit einer neuen Installation, und dann ändert
    // sich auch die Kennung – ein Handy mit altem Code bekommt die neuen Dateien.

    /** Fertig komprimierte Dateien (Assets ändern sich während der Laufzeit nicht). */
    private val gzCache = ConcurrentHashMap<String, ByteArray>()
    private val gzBytes = AtomicLong()

    /** Größe vorhandener Dateien – Assets ändern sich zur Laufzeit nicht, so braucht ein 304 die Datei nicht zu lesen. */
    private val sizes = ConcurrentHashMap<String, Int>()

    private suspend fun serveAsset(call: ApplicationCall, path: String) {
        // Wie der Dev-Server: erst prüfen, ob es die Datei gibt (404 vor 304), dann ETag und Kompression
        var bytes: ByteArray? = null
        val size = sizes[path] ?: readAsset(path)?.also { bytes = it; sizes[path] = it.size }?.size
        if (size == null) {
            call.respondText("Not found", status = HttpStatusCode.NotFound)
            return
        }
        val cacheable = isCacheable(path)
        // Kompression (und damit Vary und das eigene -gz-ETag) erst ab GZIP_MIN_BYTES – kleine Dateien gehen immer
        // gleich raus, für alle Clients mit demselben ETag
        val compress = isCompressible(path) && size >= GZIP_MIN_BYTES
        val gzip = compress && acceptsGzip(call.request.header(HttpHeaders.AcceptEncoding))
        val etag = etagFor(build, gzip)
        if (cacheable && etagMatches(call.request.header(HttpHeaders.IfNoneMatch), etag)) {
            // Gleicher Build → Datei unverändert; sie muss nicht noch einmal gelesen werden
            call.response.header(HttpHeaders.ETag, etag)
            call.response.header(HttpHeaders.CacheControl, "no-cache")
            if (compress) call.response.header(HttpHeaders.Vary, HttpHeaders.AcceptEncoding)
            call.respond(HttpStatusCode.NotModified)
            return
        }
        val data = bytes ?: readAsset(path)
        if (data == null) {
            call.respondText("Not found", status = HttpStatusCode.NotFound)
            return
        }
        call.response.header(HttpHeaders.CacheControl, if (cacheable) "no-cache" else "no-store, max-age=0")
        call.response.header("X-Content-Type-Options", "nosniff")
        if (cacheable) call.response.header(HttpHeaders.ETag, etag)
        if (compress) call.response.header(HttpHeaders.Vary, HttpHeaders.AcceptEncoding)
        if (gzip) {
            call.response.header(HttpHeaders.ContentEncoding, "gzip")
            call.respondBytes(gzipped(path, data), contentTypeFor(path))
        } else {
            call.respondBytes(data, contentTypeFor(path))
        }
    }

    private fun gzipped(path: String, bytes: ByteArray): ByteArray {
        gzCache[path]?.let { return it }
        val out = ByteArrayOutputStream(bytes.size / 3 + 64)
        GZIPOutputStream(out).use { it.write(bytes) }
        val gz = out.toByteArray()
        if (gzBytes.addAndGet(gz.size.toLong()) <= GZIP_CACHE_BYTES) {
            if (gzCache.putIfAbsent(path, gz) != null) gzBytes.addAndGet(-gz.size.toLong())
        } else {
            gzBytes.addAndGet(-gz.size.toLong()) // voll → nur diesmal komprimieren
        }
        return gz
    }

    @Synchronized
    fun stop() {
        engine?.stop(300, 1500)
        engine = null
        players.clear()
        host = null
    }

    // ---- WebSocket-Relay ------------------------------------------------------------

    /**
     * Verbindung mit eigenem Sendepuffer: Wer nicht mehr liest (Handy im Funkloch), füllt nur seinen
     * eigenen Puffer und wird bei Überlauf getrennt, statt das Weiterleiten an alle anderen zu blockieren.
     */
    private class Peer(val session: DefaultWebSocketServerSession, val address: String, capacity: Int) {
        private val queue = Channel<String>(capacity)

        init {
            session.launch {
                try {
                    for (text in queue) session.send(Frame.Text(text))
                } catch (_: Exception) {
                }
            }
        }

        fun offer(text: String) {
            if (!queue.trySend(text).isSuccess && !queue.isClosedForSend) {
                queue.close()
                session.cancel() // hängt fest → hart trennen, das Handy verbindet sich neu
            }
        }

        fun close(code: Short, reason: String) {
            queue.close()
            session.launch { runCatching { session.close(CloseReason(code, reason)) } }
        }
    }

    private suspend fun handleHost(session: DefaultWebSocketServerSession) {
        val me = Peer(session, "local", HOST_QUEUE)
        host?.close(4000, "replaced")
        host = me
        for (id in players.keys) sendHost(JSONObject().put("type", "open").put("id", id).toString())
        try {
            for (frame in session.incoming) {
                if (frame !is Frame.Text) continue
                val msg = runCatching { JSONObject(frame.readText()) }.getOrNull() ?: continue
                val data = msg.opt("data")?.takeIf { it != JSONObject.NULL }?.toString() ?: continue
                val to = msg.optString("to")
                if (to == "*") {
                    for (p in players.values) p.offer(data)
                } else {
                    players[to]?.offer(data)
                }
            }
        } catch (_: ClosedReceiveChannelException) {
        } finally {
            if (host === me) host = null
        }
    }

    private suspend fun handlePlayer(session: DefaultWebSocketServerSession, rawId: String, address: String) {
        val id = rawId.take(64)
        if (!isValidPlayerId(id)) {
            session.close(CloseReason(4001, "bad request"))
            return
        }
        val me = Peer(session, address, PLAYER_QUEUE)
        // Grenzen: insgesamt und je Absenderadresse (ein fremdes Gerät darf nicht beliebig viele „Handys“ öffnen)
        var tooMany = false
        val old: Peer? = synchronized(players) {
            val others = players.filterKeys { it != id }.values
            tooMany = others.size >= MAX_PLAYER_CONNECTIONS ||
                (!isLoopback(address) && others.count { it.address == address } >= MAX_CONNECTIONS_PER_ADDRESS)
            if (tooMany) null else players.put(id, me)
        }
        if (tooMany) {
            session.close(CloseReason(4003, "too many devices"))
            return
        }
        old?.close(4000, "replaced")
        sendHost(JSONObject().put("type", "open").put("id", id).toString())
        val bucket = TokenBucket(RATE_BURST, RATE_PER_SECOND)
        try {
            for (frame in session.incoming) {
                if (frame !is Frame.Text) continue
                val text = frame.readText()
                // Flut-Schutz: ein Handy darf den TV nicht mit Nachrichten zuschütten – Überschuss wird verworfen
                if (!bucket.take(1.0 + text.length / RATE_BYTES_PER_TOKEN)) continue
                // nur gültige JSON-Objekte weiterreichen – neu serialisiert, damit nichts den Umschlag (from/type) verfälschen kann
                val data = runCatching { JSONObject(text) }.getOrNull() ?: continue
                sendHost(JSONObject().put("type", "msg").put("from", id).put("data", data).toString())
            }
        } catch (_: ClosedReceiveChannelException) {
        } finally {
            if (players.remove(id, me)) {
                sendHost(JSONObject().put("type", "close").put("id", id).toString())
            }
        }
    }

    private fun sendHost(text: String) {
        host?.offer(text)
    }

    companion object {
        val DEFAULT_PORTS = listOf(8080, 8081, 8090, 8888, 9080)

        const val MAX_MESSAGE_BYTES = 1 shl 20
        const val PING_SECONDS = 15L
        const val PING_TIMEOUT_SECONDS = 30L

        /** Gleichzeitige Handy-Verbindungen insgesamt (4 Plätze + Zuschauer/Wartende) und je Absenderadresse. */
        const val MAX_PLAYER_CONNECTIONS = 16
        /** Handys hinter einem NAT/Hotspot teilen sich eine Adresse – 4 Spieler plus Zuschauer und alte Tabs. */
        const val MAX_CONNECTIONS_PER_ADDRESS = 8

        /** Drossel je Handy: 200 Nachrichten Vorrat, 100 je Sekunde; große Nachrichten zählen mehrfach (je 16 KiB). */
        const val RATE_BURST = 200.0
        const val RATE_PER_SECOND = 100.0
        const val RATE_BYTES_PER_TOKEN = 16384.0

        private const val PLAYER_QUEUE = 512
        private const val HOST_QUEUE = 4096

        fun isLoopback(address: String): Boolean {
            val a = address.removePrefix("/").removePrefix("::ffff:")
            return a == "localhost" || a.startsWith("127.") || a == "::1" || a == "0:0:0:0:0:0:0:1"
        }

        private val IPV4 = Regex("""\d{1,3}(\.\d{1,3}){3}""")

        private fun bareIp(text: String) = text.removePrefix("/").removePrefix("[").removeSuffix("]").substringBefore('%')

        private fun looksLikeIp(text: String): Boolean {
            val a = bareIp(text)
            return IPV4.matches(a) || (a.contains(':') && a.all { it.isLetterOrDigit() || it == ':' || it == '.' })
        }

        /** Nur echte IP-Literale – nie einen Namen auflösen. */
        private fun parseIp(text: String): InetAddress? {
            if (!looksLikeIp(text)) return null
            return runCatching { InetAddress.getByName(bareIp(text)) }.getOrNull()
        }

        /**
         * Nur Geräte im lokalen Netz: Loopback, private IPv4 (10/8, 172.16/12, 192.168/16), Link-Local,
         * CGNAT 100.64/10 (manche Router/Mesh-Systeme) und IPv6 ULA/Link-Local.
         */
        fun isLocalNetwork(address: String): Boolean {
            if (isLoopback(address)) return true
            // Ktor liefert die Adresse als IP-Literal; ein Name (nur nach Rückwärtsauflösung möglich) lässt sich nicht beurteilen
            val ip = parseIp(address) ?: return !looksLikeIp(address)
            if (ip.isLoopbackAddress || ip.isSiteLocalAddress || ip.isLinkLocalAddress) return true
            val b = ip.address
            return when (ip) {
                is Inet4Address -> (b[0].toInt() and 0xFF) == 100 && (b[1].toInt() and 0xC0) == 64
                is Inet6Address -> (b[0].toInt() and 0xFE) == 0xFC
                else -> false
            }
        }

        /** Namen, die nur im eigenen Netz aufgelöst werden (Router-DNS, mDNS) – eine fremde Webseite kann sie nicht besitzen. */
        val LOCAL_NAME_SUFFIXES = listOf(".local", ".lan", ".home", ".home.arpa", ".internal", ".localdomain", ".fritz.box")
        private val HOST_NAME = Regex("""[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*""")

        /**
         * Host-Kopfzeile darf nur eine IP-Adresse, „localhost“, ein einteiliger Gerätename (z. B. „android-tv“) oder
         * ein Name unter einer nur lokal gültigen Endung sein (z. B. „tv.local“, „android.fritz.box“). Das verhindert
         * DNS-Rebinding: Eine fremde Webseite auf einem Handy kann den TV so nicht unter ihrem Namen ansprechen.
         */
        fun isSafeHostHeader(host: String?): Boolean {
            if (host.isNullOrEmpty()) return true // kein Browser
            val h = host.trim().lowercase()
            val bare = when {
                h.startsWith("[") -> h.substringAfter('[').substringBefore(']')
                h.count { it == ':' } == 1 -> h.substringBefore(':')
                else -> h
            }.removeSuffix(".")
            if (bare == "localhost" || parseIp(bare) != null) return true
            if (!HOST_NAME.matches(bare)) return false
            return !bare.contains('.') || LOCAL_NAME_SUFFIXES.any { bare.endsWith(it) }
        }

        /** WebSockets nur von der eigenen Seite – Browser schicken immer Origin, andere Programme meist nicht. */
        fun isSameOrigin(origin: String?, host: String?): Boolean {
            if (origin == null) return true
            val o = origin.substringAfter("://", "")
            return o.isNotEmpty() && host != null && o.equals(host, ignoreCase = true)
        }

        /** Geräte-ID: druckbar, ohne Steuerzeichen, höchstens 64 Zeichen. */
        fun isValidPlayerId(id: String): Boolean =
            id.isNotEmpty() && id.length <= 64 && id.all { it.code in 0x21..0x7E }

        /**
         * Pfad aus der URL → Datei unter web/ (oder null bei Ausbruchsversuch).
         * „/“ ist der Handy-Controller, Ordner bekommen index.html.
         */
        fun assetPath(rawPath: String): String? {
            var path = runCatching { rawPath.decodeURLPart() }.getOrNull() ?: return null
            if (path.any { it == '\\' || it.code < 0x20 }) return null
            path = path.trimStart('/')
            if (path.isEmpty()) path = "phone/index.html"
            if (path.endsWith("/")) path += "index.html"
            if (path.split('/').any { it == ".." || it == "." || it.isEmpty() }) return null
            return path
        }

        /** IPv4-Adresse im lokalen Netz per Schnittstellen-Liste (Ersatz, wenn Android nichts liefert). */
        fun scanLanAddress(): String {
            val candidates = runCatching {
                NetworkInterface.getNetworkInterfaces().toList()
                    .filter { it.isUp && !it.isLoopback && !it.isVirtual }
                    .flatMap { nif -> nif.inetAddresses.toList().filterIsInstance<Inet4Address>().map { nif.name to it } }
                    .filter { !it.second.isLoopbackAddress && !it.second.isLinkLocalAddress }
                    .map { it.first to it.second.hostAddress.orEmpty() }
            }.getOrDefault(emptyList())
            return pickLanAddress(candidates) ?: "127.0.0.1"
        }

        /**
         * Beste Adresse für den QR-Code: WLAN/Ethernet vor allem anderen, private Adressen vor öffentlichen;
         * WLAN-Direct (p2p), VPN (tun/ppp), Mobilfunk (rmnet) und Docker-Brücken nur als letzter Ausweg.
         */
        fun pickLanAddress(candidates: List<Pair<String, String>>): String? {
            fun rank(c: Pair<String, String>): Int {
                val (name, ip) = c
                val n = name.lowercase()
                val private = isLocalNetwork(ip) && !isLoopback(ip)
                val bad = listOf("p2p", "tun", "ppp", "rmnet", "docker", "veth", "br-", "dummy", "ccmni").any { n.startsWith(it) }
                val good = n.startsWith("wlan") || n.startsWith("eth") || n.startsWith("en") || n.startsWith("wl")
                return (if (bad) 4 else 0) + (if (!private) 2 else 0) + (if (!good) 1 else 0)
            }
            return candidates.filter { it.second.isNotEmpty() && !isLoopback(it.second) }.minByOrNull(::rank)?.second
        }

        /** Textdateien, die gzip lohnt (Bilder/Schriften sind schon komprimiert). */
        val COMPRESSIBLE = setOf("html", "js", "mjs", "css", "json", "webmanifest", "txt", "svg")
        /** Kleinere Dateien bleiben unkomprimiert. */
        const val GZIP_MIN_BYTES = 1024
        /** Obergrenze für fertig komprimierte Dateien im Speicher. */
        const val GZIP_CACHE_BYTES = 16L shl 20

        private fun ext(path: String) = path.substringAfterLast('/').substringAfterLast('.', "").lowercase()

        fun isCompressible(path: String) = ext(path) in COMPRESSIBLE

        /** HTML nie zwischenspeichern (Einstieg, verweist auf alles andere). */
        fun isCacheable(path: String) = ext(path) != "html"

        /** ETag aus der Build-Kennung; die gzip-Variante bekommt ein eigenes. */
        fun etagFor(build: String, gzip: Boolean): String {
            val clean = build.map { if (it.code in 0x21..0x7E && it != '"') it else '_' }.joinToString("")
            return "\"$clean${if (gzip) "-gz" else ""}\""
        }

        /** If-None-Match passt? (Liste, schwache ETags „W/…“ und „*“) */
        fun etagMatches(ifNoneMatch: String?, etag: String): Boolean =
            !ifNoneMatch.isNullOrBlank() && ifNoneMatch.split(',').any {
                val v = it.trim().removePrefix("W/")
                v == "*" || v == etag
            }

        /** Nimmt der Client gzip an? („gzip;q=0“ heißt nein, ein unlesbares q wie beim Dev-Server auch) */
        fun acceptsGzip(acceptEncoding: String?): Boolean =
            !acceptEncoding.isNullOrBlank() && acceptEncoding.split(',').any { part ->
                val bits = part.trim().lowercase().split(';').map { it.trim() }
                val q = bits.drop(1).firstOrNull { it.startsWith("q=") }?.removePrefix("q=")
                (bits[0] == "gzip" || bits[0] == "*") && (q == null || (q.toDoubleOrNull() ?: 0.0) > 0)
            }

        fun contentTypeFor(path: String): ContentType = when (path.substringAfterLast('.', "").lowercase()) {
            "html" -> ContentType.Text.Html.withParameter("charset", "utf-8")
            "js", "mjs" -> ContentType("text", "javascript").withParameter("charset", "utf-8")
            "css" -> ContentType.Text.CSS.withParameter("charset", "utf-8")
            "json" -> ContentType.Application.Json.withParameter("charset", "utf-8")
            "webmanifest" -> ContentType("application", "manifest+json").withParameter("charset", "utf-8")
            "txt" -> ContentType.Text.Plain.withParameter("charset", "utf-8")
            "svg" -> ContentType.Image.SVG
            "png" -> ContentType.Image.PNG
            "jpg", "jpeg" -> ContentType.Image.JPEG
            "gif" -> ContentType.Image.GIF
            "webp" -> ContentType("image", "webp")
            "ico" -> ContentType("image", "x-icon")
            "mp3" -> ContentType("audio", "mpeg")
            "ogg" -> ContentType("audio", "ogg")
            "wav" -> ContentType("audio", "wav")
            "mp4" -> ContentType("video", "mp4")
            "webm" -> ContentType("video", "webm")
            "woff2" -> ContentType("font", "woff2")
            "woff" -> ContentType("font", "woff")
            "wasm" -> ContentType("application", "wasm")
            else -> ContentType.Application.OctetStream
        }
    }
}

/** Einfacher Token-Eimer für die Nachrichten-Drossel (thread-sicher). */
class TokenBucket(
    private val capacity: Double,
    private val perSecond: Double,
    private val clock: () -> Long = System::nanoTime,
) {
    private var tokens = capacity
    private var last = clock()

    @Synchronized
    fun take(cost: Double = 1.0): Boolean {
        val now = clock()
        tokens = minOf(capacity, tokens + (now - last) / 1e9 * perSecond)
        last = now
        if (tokens < cost) return false
        tokens -= cost
        return true
    }
}
