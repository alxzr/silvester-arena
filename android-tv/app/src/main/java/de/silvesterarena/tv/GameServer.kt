package de.silvesterarena.tv

import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.call
import io.ktor.server.application.install
import io.ktor.server.cio.CIO
import io.ktor.server.engine.ApplicationEngine
import io.ktor.server.engine.embeddedServer
import io.ktor.server.request.path
import io.ktor.server.response.header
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
import kotlinx.coroutines.channels.ClosedReceiveChannelException
import org.json.JSONObject
import java.net.Inet4Address
import java.net.NetworkInterface
import java.time.Duration
import java.util.concurrent.ConcurrentHashMap

/**
 * Eingebauter Server der TV-App – gleiches Verhalten wie server/dev-server.mjs (siehe PROTOCOL.md):
 *
 *  - liefert die Web-Oberfläche aus den App-Assets (assets/web/…) aus
 *  - GET /api/info  → {"phoneUrl": "http://<LAN-IP>:<port>/"} für den QR-Code
 *  - /ws?role=host            → die TV-Seite (WebView), genau eine Verbindung
 *  - /ws?role=player&id=<id>  → je ein Handy; Nachrichten werden nur zwischen Host und Handys weitergereicht
 *
 * @param readAsset liefert den Inhalt einer Datei unterhalb von web/ (oder null) – in der App aus den Assets,
 *                  im JVM-Test direkt aus dem Ordner web/.
 */
class GameServer(
    private val ports: List<Int> = DEFAULT_PORTS,
    private val readAsset: (String) -> ByteArray?,
) {
    constructor(port: Int, readAsset: (String) -> ByteArray?) : this(listOf(port), readAsset)

    /** Tatsächlich belegter Port (erster freier aus [ports]). */
    @Volatile
    var port: Int = ports.first()
        private set

    val isRunning: Boolean get() = engine != null

    private val players = ConcurrentHashMap<String, DefaultWebSocketServerSession>()

    @Volatile
    private var host: DefaultWebSocketServerSession? = null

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
                pingPeriod = Duration.ofSeconds(15)
                timeout = Duration.ofSeconds(30)
                maxFrameSize = 1L shl 20
            }
            routing {
                get("/api/info") {
                    call.response.header(HttpHeaders.CacheControl, "no-store")
                    val json = JSONObject().put("phoneUrl", "http://${lanAddress()}:$port/").toString()
                    call.respondText(json, ContentType.Application.Json)
                }
                webSocket("/ws") {
                    when (call.request.queryParameters["role"]) {
                        // Host ist nur die TV-Seite in der eigenen WebView – sonst könnte ein Gast im WLAN den TV verdrängen
                        "host" -> if (isLoopback(call.request.local.remoteAddress)) handleHost(this) else close(CloseReason(4001, "host only local"))
                        "player" -> handlePlayer(this, call.request.queryParameters["id"].orEmpty().take(64))
                        else -> close(CloseReason(4001, "bad request"))
                    }
                }
                get("{path...}") {
                    var path = call.request.path().trimStart('/')
                    if (path.isEmpty()) path = "phone/index.html"
                    if (path.endsWith("/")) path += "index.html"
                    if (path.split('/').any { it == ".." }) {
                        call.respondText("Forbidden", status = HttpStatusCode.Forbidden)
                        return@get
                    }
                    val bytes = readAsset(path)
                    if (bytes == null) {
                        call.respondText("Not found", status = HttpStatusCode.NotFound)
                    } else {
                        call.response.header(HttpHeaders.CacheControl, "no-store")
                        call.respondBytes(bytes, contentTypeFor(path))
                    }
                }
            }
        }

    @Synchronized
    fun stop() {
        engine?.stop(500, 1500)
        engine = null
    }

    // ---- WebSocket-Relay ------------------------------------------------------------

    private suspend fun handleHost(session: DefaultWebSocketServerSession) {
        host?.let { runCatching { it.close(CloseReason(4000, "replaced")) } }
        host = session
        for (id in players.keys) sendHost(JSONObject().put("type", "open").put("id", id).toString())
        try {
            for (frame in session.incoming) {
                if (frame !is Frame.Text) continue
                val msg = runCatching { JSONObject(frame.readText()) }.getOrNull() ?: continue
                val data = msg.opt("data")?.toString() ?: continue
                val to = msg.optString("to")
                if (to == "*") {
                    for (p in players.values) runCatching { p.send(Frame.Text(data)) }
                } else {
                    players[to]?.let { runCatching { it.send(Frame.Text(data)) } }
                }
            }
        } catch (_: ClosedReceiveChannelException) {
        } finally {
            if (host === session) host = null
        }
    }

    private suspend fun handlePlayer(session: DefaultWebSocketServerSession, id: String) {
        if (id.isEmpty()) {
            session.close(CloseReason(4001, "bad request"))
            return
        }
        players.put(id, session)?.let { runCatching { it.close(CloseReason(4000, "replaced")) } }
        sendHost(JSONObject().put("type", "open").put("id", id).toString())
        try {
            for (frame in session.incoming) {
                if (frame !is Frame.Text) continue
                // nur gültige JSON-Objekte weiterreichen – neu serialisiert, damit nichts den Umschlag (from/type) verfälschen kann
                val data = runCatching { JSONObject(frame.readText()) }.getOrNull() ?: continue
                sendHost(JSONObject().put("type", "msg").put("from", id).put("data", data).toString())
            }
        } catch (_: ClosedReceiveChannelException) {
        } finally {
            if (players.remove(id, session)) {
                sendHost(JSONObject().put("type", "close").put("id", id).toString())
            }
        }
    }

    private suspend fun sendHost(text: String) {
        host?.let { runCatching { it.send(Frame.Text(text)) } }
    }

    companion object {
        val DEFAULT_PORTS = listOf(8080, 8081, 8090, 8888, 9080)

        fun isLoopback(address: String): Boolean {
            val a = address.removePrefix("/").removePrefix("::ffff:")
            return a == "localhost" || a.startsWith("127.") || a == "::1" || a == "0:0:0:0:0:0:0:1"
        }
        /** IPv4-Adresse im lokalen Netz (WLAN oder Ethernet). */
        fun lanAddress(): String {
            val candidates = NetworkInterface.getNetworkInterfaces().toList()
                .filter { it.isUp && !it.isLoopback && !it.isVirtual }
                .flatMap { nif -> nif.inetAddresses.toList().filterIsInstance<Inet4Address>().map { nif.name to it } }
                .filter { !it.second.isLoopbackAddress && !it.second.isLinkLocalAddress }
            val preferred = candidates.firstOrNull { it.first.startsWith("wlan") || it.first.startsWith("eth") }
            return (preferred ?: candidates.firstOrNull())?.second?.hostAddress ?: "127.0.0.1"
        }

        fun contentTypeFor(path: String): ContentType = when (path.substringAfterLast('.', "").lowercase()) {
            "html" -> ContentType.Text.Html.withParameter("charset", "utf-8")
            "js", "mjs" -> ContentType("text", "javascript").withParameter("charset", "utf-8")
            "css" -> ContentType.Text.CSS.withParameter("charset", "utf-8")
            "json" -> ContentType.Application.Json
            "svg" -> ContentType.Image.SVG
            "png" -> ContentType.Image.PNG
            else -> ContentType.Application.OctetStream
        }
    }
}
