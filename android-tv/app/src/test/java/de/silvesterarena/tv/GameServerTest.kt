package de.silvesterarena.tv

import io.ktor.client.HttpClient
import io.ktor.client.engine.cio.CIO
import io.ktor.client.plugins.websocket.DefaultClientWebSocketSession
import io.ktor.client.plugins.websocket.WebSockets
import io.ktor.client.plugins.websocket.webSocketSession
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readText
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Prüft, dass der Kotlin-Server dasselbe Protokoll spricht wie server/dev-server.mjs (PROTOCOL.md). */
class GameServerTest {
    private val port = 18000 + (Math.random() * 1000).toInt()
    private lateinit var server: GameServer
    private lateinit var client: HttpClient
    private val base get() = "http://127.0.0.1:$port"

    @Before
    fun setUp() {
        val files = mapOf("phone/index.html" to "PHONE", "tv/index.html" to "TV")
        server = GameServer(port) { files[it]?.toByteArray() }
        server.start()
        client = HttpClient(CIO) { install(WebSockets) }
    }

    @After
    fun tearDown() {
        client.close()
        server.stop()
    }

    private suspend fun ws(query: String) = client.webSocketSession("ws://127.0.0.1:$port/ws?$query")

    private suspend fun DefaultClientWebSocketSession.next(): JSONObject = withTimeout(3000) {
        JSONObject((incoming.receive() as Frame.Text).readText())
    }

    private suspend fun DefaultClientWebSocketSession.sendJson(json: String) = send(Frame.Text(json))

    @Test
    fun fallsBackToNextFreePort() {
        java.net.ServerSocket(0).use { busy ->
            val free = java.net.ServerSocket(0).use { it.localPort }
            val s = GameServer(listOf(busy.localPort, free)) { null }
            try {
                s.start()
                assertEquals(free, s.port)
                assertTrue(s.isRunning)
            } finally {
                s.stop()
            }
        }
    }

    @Test
    fun servesFilesAndInfo() = runBlocking {
        assertEquals("PHONE", client.get("$base/").bodyAsText())
        assertEquals("TV", client.get("$base/tv/").bodyAsText())
        assertEquals(404, client.get("$base/missing.js").status.value)
        val info = JSONObject(client.get("$base/api/info").bodyAsText())
        assertTrue(info.getString("phoneUrl").endsWith(":$port/"))
    }

    @Test
    fun relaysBetweenHostAndPlayers() = runBlocking {
        val host = ws("role=host")
        val phone = ws("role=player&id=p1")
        val open = host.next()
        assertEquals("open", open.getString("type"))
        assertEquals("p1", open.getString("id"))

        phone.sendJson("""{"type":"join","name":"Anna"}""")
        val msg = host.next()
        assertEquals("msg", msg.getString("type"))
        assertEquals("p1", msg.getString("from"))
        assertEquals("Anna", msg.getJSONObject("data").getString("name"))

        phone.sendJson("kein json") // wird verworfen
        host.sendJson("""{"to":"p1","data":{"type":"view","view":"lobby"}}""")
        assertEquals("lobby", phone.next().getString("view"))
        host.sendJson("""{"to":"*","data":{"type":"rejoin"}}""")
        assertEquals("rejoin", phone.next().getString("type"))

        phone.close()
        val close = host.next()
        assertEquals("close", close.getString("type"))
        assertEquals("p1", close.getString("id"))
    }

    @Test
    fun sameDeviceIdReplacesOldConnection() = runBlocking {
        val host = ws("role=host")
        val first = ws("role=player&id=p1")
        assertEquals("open", host.next().getString("type"))
        val second = ws("role=player&id=p1")
        assertEquals("open", host.next().getString("type"))
        val reason = withTimeout(3000) { first.closeReason.await() }
        assertEquals(4000.toShort(), reason?.code)
        // Die ersetzte Verbindung darf kein "close" auslösen – das nächste Event kommt vom neuen Socket
        second.sendJson("""{"type":"ping"}""")
        assertEquals("msg", host.next().getString("type"))
    }

    @Test
    fun reconnectingHostLearnsAboutConnectedPlayers() = runBlocking {
        ws("role=player&id=a")
        ws("role=player&id=b")
        val host = ws("role=host")
        val ids = setOf(host.next().getString("id"), host.next().getString("id"))
        assertEquals(setOf("a", "b"), ids)
    }

    @Test
    fun envelopeCannotBeSpoofedByPlayerText() = runBlocking {
        val host = ws("role=host")
        val phone = ws("role=player&id=p1")
        host.next() // open
        // org.json ist nachsichtig und ignoriert Text nach dem Objekt – darf den Umschlag nicht verfälschen
        phone.sendJson("""{"a":1},"from":"fremd","type":"close","id":"x"}""")
        val msg = host.next()
        assertEquals("msg", msg.getString("type"))
        assertEquals("p1", msg.getString("from"))
        assertEquals(1, msg.getJSONObject("data").getInt("a"))
    }

    @Test
    fun hostOnlyFromLoopback() {
        assertEquals(true, GameServer.isLoopback("127.0.0.1"))
        assertEquals(true, GameServer.isLoopback("0:0:0:0:0:0:0:1"))
        assertEquals(true, GameServer.isLoopback("::ffff:127.0.0.1"))
        assertEquals(false, GameServer.isLoopback("192.168.1.23"))
        assertEquals(false, GameServer.isLoopback("::ffff:10.0.0.5"))
    }
}
