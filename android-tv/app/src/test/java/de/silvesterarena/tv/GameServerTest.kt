package de.silvesterarena.tv

import io.ktor.client.HttpClient
import io.ktor.client.engine.cio.CIO
import io.ktor.client.plugins.websocket.DefaultClientWebSocketSession
import io.ktor.client.plugins.websocket.WebSockets
import io.ktor.client.plugins.websocket.webSocketSession
import io.ktor.client.plugins.websocket.webSocket
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpHeaders
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readText
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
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
        val files = mapOf("phone/index.html" to "PHONE", "tv/index.html" to "TV", "shared/net.js" to "export {}", "a b.css" to "x{}")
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
                assertFalse(s.onFallbackPort)
                s.start()
                assertEquals(free, s.port)
                assertTrue(s.isRunning)
                assertTrue(s.onFallbackPort)
                assertEquals(busy.localPort, s.preferredPort)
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

    // ---- Härtung ------------------------------------------------------------------------

    @Test
    fun staticFilesAreNeverCachedAndTyped() = runBlocking {
        val r = client.get("$base/shared/net.js")
        assertEquals(200, r.status.value)
        assertTrue(r.headers[HttpHeaders.CacheControl]!!.contains("no-store"))
        assertEquals("nosniff", r.headers["X-Content-Type-Options"])
        assertTrue(r.headers[HttpHeaders.ContentType]!!.startsWith("text/javascript"))
        assertEquals("x{}", client.get("$base/a%20b.css").bodyAsText())
        assertTrue(client.get("$base/").headers[HttpHeaders.ContentType]!!.startsWith("text/html"))
    }

    @Test
    fun infoCarriesBuild() = runBlocking {
        val s = GameServer(listOf(port + 1), build = "42-7", lanAddress = { "192.168.1.9" }) { null }
        s.start()
        try {
            val info = JSONObject(client.get("http://127.0.0.1:${port + 1}/api/info").bodyAsText())
            assertEquals("42-7", info.getString("build"))
            assertEquals("http://192.168.1.9:${port + 1}/", info.getString("phoneUrl"))
        } finally {
            s.stop()
        }
    }

    @Test
    fun pathTraversalIsBlocked() = runBlocking {
        for (p in listOf("/..%2f..%2fetc/passwd", "/%2e%2e/x", "/phone/..%5c..%5cx", "/a/./b", "/a//b", "/%00x"))
            assertEquals(p, 403, client.get("$base$p").status.value)
        assertEquals("phone/index.html", GameServer.assetPath("/"))
        assertEquals("tv/index.html", GameServer.assetPath("/tv/"))
        assertEquals("a b.css", GameServer.assetPath("/a%20b.css"))
        assertNull(GameServer.assetPath("/../web/x"))
        assertNull(GameServer.assetPath("/x/%2E%2E/y"))
        assertNull(GameServer.assetPath("/%zz"))
    }

    @Test
    fun mimeTypes() {
        assertEquals("text/css", GameServer.contentTypeFor("a.css").withoutParameters().toString())
        assertEquals("image/svg+xml", GameServer.contentTypeFor("a.svg").toString())
        assertEquals("font/woff2", GameServer.contentTypeFor("a.woff2").toString())
        assertEquals("audio/mpeg", GameServer.contentTypeFor("a.MP3").toString())
        assertEquals("application/octet-stream", GameServer.contentTypeFor("a").toString())
    }

    @Test
    fun foreignHostNameIsRejected() = runBlocking {
        // DNS-Rebinding: fremde Webseite spricht den TV unter eigenem Namen an
        assertEquals(403, client.get("$base/") { header(HttpHeaders.Host, "evil.example:$port") }.status.value)
        assertEquals(200, client.get("$base/") { header(HttpHeaders.Host, "192.168.1.5:$port") }.status.value)
        assertEquals(200, client.get("$base/") { header(HttpHeaders.Host, "localhost:$port") }.status.value)
        assertTrue(GameServer.isSafeHostHeader("[fe80::1]:8080"))
        assertTrue(GameServer.isSafeHostHeader("tv.local"))
        assertTrue(GameServer.isSafeHostHeader(null))
        assertFalse(GameServer.isSafeHostHeader("192.168.1.5.evil.com"))
        assertFalse(GameServer.isSafeHostHeader("evil.com"))
        // Gerätenamen im Heimnetz (Router-DNS, mDNS) und IPv6 mit Zonen-ID
        for (h in listOf("android-tv:8080", "android-tv.fritz.box:8080", "TV.Local.", "wohnzimmer.lan", "tv.home.arpa", "[fd00::1]:8080", "[fe80::1%25wlan0]:8080"))
            assertTrue(h, GameServer.isSafeHostHeader(h))
        for (h in listOf("fritz.box.evil.com", "evil.com:8080", "a..local", "x_y.local", "tv.local.evil.com"))
            assertFalse(h, GameServer.isSafeHostHeader(h))
    }

    @Test
    fun websocketFromForeignPageIsRejected() = runBlocking {
        var opened = false
        val failed = runCatching {
            client.webSocket("ws://127.0.0.1:$port/ws?role=player&id=x", request = { header(HttpHeaders.Origin, "http://evil.example") }) {
                opened = true
            }
        }.isFailure
        assertTrue(failed && !opened)
        assertTrue(GameServer.isSameOrigin(null, "1.2.3.4:8080"))
        assertTrue(GameServer.isSameOrigin("http://192.168.1.5:8080", "192.168.1.5:8080"))
        assertFalse(GameServer.isSameOrigin("http://192.168.1.5:8081", "192.168.1.5:8080"))
        assertFalse(GameServer.isSameOrigin("null", "192.168.1.5:8080"))
    }

    @Test
    fun onlyLocalNetworkAddresses() {
        for (a in listOf("127.0.0.1", "192.168.178.20", "10.0.0.3", "172.20.1.1", "169.254.3.4", "100.72.1.2", "fe80::1", "fd12::3", "::ffff:192.168.1.2", "/192.168.0.7"))
            assertTrue(a, GameServer.isLocalNetwork(a))
        for (a in listOf("8.8.8.8", "172.32.0.1", "2a00:1450::1", "::ffff:8.8.8.8", "100.128.0.1"))
            assertFalse(a, GameServer.isLocalNetwork(a))
    }

    @Test
    fun choosesWifiOrEthernetAddress() {
        assertEquals("192.168.1.20", GameServer.pickLanAddress(listOf("p2p-wlan0-0" to "192.168.49.1", "wlan0" to "192.168.1.20")))
        assertEquals("192.168.1.21", GameServer.pickLanAddress(listOf("tun0" to "10.8.0.2", "eth0" to "192.168.1.21")))
        assertEquals("10.0.0.5", GameServer.pickLanAddress(listOf("rmnet0" to "100.70.1.1", "wlan0" to "10.0.0.5")))
        assertEquals("192.168.49.1", GameServer.pickLanAddress(listOf("p2p0" to "192.168.49.1")))
        assertNull(GameServer.pickLanAddress(emptyList()))
    }

    @Test
    fun invalidPlayerIdIsRefused() = runBlocking {
        val s = ws("role=player&id=a%0Ab")
        assertEquals(4001.toShort(), withTimeout(3000) { s.closeReason.await() }?.code)
        assertFalse(GameServer.isValidPlayerId(""))
        assertTrue(GameServer.isValidPlayerId("k3j2h1abc"))
    }

    @Test
    fun limitsNumberOfPhones() = runBlocking {
        val socks = (1..GameServer.MAX_PLAYER_CONNECTIONS).map { ws("role=player&id=p$it") }
        delay(200)
        val extra = ws("role=player&id=extra")
        assertEquals(4003.toShort(), withTimeout(3000) { extra.closeReason.await() }?.code)
        // ein bekanntes Gerät darf sich trotzdem neu verbinden (ersetzt seinen alten Platz)
        val again = ws("role=player&id=p1")
        assertNull(withTimeoutOrNull(500) { again.closeReason.await() })
        assertEquals(4000.toShort(), withTimeout(3000) { socks[0].closeReason.await() }?.code)
    }

    @Test
    fun floodingPhoneIsThrottled() = runBlocking {
        val host = ws("role=host")
        val phone = ws("role=player&id=f")
        host.next() // open
        repeat(2000) { phone.sendJson("""{"type":"game","n":$it}""") }
        var got = 0
        while (withTimeoutOrNull(700) { host.incoming.receive() } != null) got++
        assertTrue("$got Nachrichten durchgelassen", got in 150..600)
        delay(300)
        phone.sendJson("""{"type":"hb"}""") // nach kurzer Pause geht es normal weiter
        assertEquals("hb", host.next().getJSONObject("data").getString("type"))
    }

    @Test
    fun tokenBucketRefills() {
        var t = 0L
        val b = TokenBucket(3.0, 2.0) { t }
        assertTrue(b.take()); assertTrue(b.take()); assertTrue(b.take())
        assertFalse(b.take())
        t += 500_000_000 // 0,5 s → 1 Token
        assertTrue(b.take())
        assertFalse(b.take())
        t += 60_000_000_000
        assertTrue(b.take(3.0))
    }

    @Test
    fun newHostReplacesOldHost() = runBlocking {
        val first = ws("role=host")
        ws("role=host")
        assertEquals(4000.toShort(), withTimeout(3000) { first.closeReason.await() }?.code)
    }

    @Test
    fun restartsOnSamePortAfterStop() = runBlocking {
        server.stop()
        assertFalse(server.isRunning)
        server.start()
        assertEquals(port, server.port)
        assertEquals("PHONE", client.get("$base/").bodyAsText())
    }

    @Test
    fun stuckPhoneDoesNotBlockOthers() = runBlocking {
        val host = ws("role=host")
        ws("role=player&id=stuck") // liest nie
        val ok = ws("role=player&id=ok")
        host.next(); host.next()
        val big = "x".repeat(4000)
        repeat(3000) { host.sendJson("""{"to":"stuck","data":{"b":"$big"}}""") }
        host.sendJson("""{"to":"ok","data":{"type":"view","view":"lobby"}}""")
        assertEquals("lobby", ok.next().getString("view"))
    }
}
