package de.silvesterarena.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PagePolicyTest {
    @Test
    fun ownUrlOnlyWhileOwnServerRuns() {
        assertTrue(PagePolicy.isOwnUrl("http", "127.0.0.1", 8080, 8080, serverRunning = true))
        // Server nicht gestartet: auf 8080 antwortet vielleicht eine fremde App
        assertFalse(PagePolicy.isOwnUrl("http", "127.0.0.1", 8080, 8080, serverRunning = false))
        assertFalse(PagePolicy.isOwnUrl("https", "127.0.0.1", 8080, 8080, serverRunning = true))
        assertFalse(PagePolicy.isOwnUrl("http", "localhost", 8080, 8080, serverRunning = true))
        assertFalse(PagePolicy.isOwnUrl("http", "127.0.0.1", 8081, 8080, serverRunning = true))
    }

    @Test
    fun allPortsBusyMeansNoOwnPage() {
        val busy = java.net.ServerSocket(0)
        busy.use {
            val s = GameServer(listOf(it.localPort)) { null }
            val failed = runCatching { s.start() }.isFailure
            assertTrue(failed)
            assertFalse(s.isRunning)
            // port zeigt weiter auf den belegten Wunschport – trotzdem keine „eigene“ Seite
            assertEquals(it.localPort, s.port)
            assertFalse(PagePolicy.isOwnUrl("http", "127.0.0.1", s.port, s.port, s.isRunning))
        }
    }

    @Test
    fun serverFailedTextSaysWhatToDo() {
        val t = PagePolicy.serverFailedText("Address already in use", listOf(8080, 8081))
        assertTrue(t.startsWith("Die Arena konnte nicht starten – "))
        assertTrue(t.contains("8080, 8081"))
        assertTrue(t.contains("„Zurück“, dann „Schließen“"))
        assertFalse(t.contains("beenden"))
        assertTrue(t.contains("Address already in use"))
        assertFalse(PagePolicy.serverFailedText(null).contains("Fehler:"))
    }

    @Test
    fun backAsksWhenPageDoesNotAnswerInTime() {
        val hung = BackPress()
        assertTrue(hung.timeout()) // Seite hängt → Rückfrage
        assertFalse(hung.answer("false")) // späte Antwort fragt nicht ein zweites Mal
    }

    @Test
    fun backFollowsPageAnswer() {
        val closedMenu = BackPress()
        assertFalse(closedMenu.answer("true")) // Seite hat ihr Menü geschlossen
        assertFalse(closedMenu.timeout())
        val nothingOpen = BackPress()
        assertTrue(nothingOpen.answer("false"))
        assertFalse(nothingOpen.timeout())
        assertTrue(BackPress().answer(null))
    }

    @Test
    fun lateBackAnswerCannotActAfterAppAsked() {
        // Die Seite bekommt die Frist mit und schließt danach nichts mehr; die App fragt erst nach Frist + Puffer
        assertEquals("!!(window.__arenaBack && window.__arenaBack(1234))", PagePolicy.backScript(1234))
        assertTrue(PagePolicy.BACK_FALLBACK_MS > PagePolicy.BACK_TIMEOUT_MS)
        assertEquals(600L, PagePolicy.BACK_TIMEOUT_MS)
    }

    @Test
    fun serverRetryOnlyInForeground() {
        val gate = ServerRetryGate()
        // Start schlägt in onCreate fehl (noch nicht sichtbar) → onStart plant den Neuversuch
        assertFalse(gate.failed())
        assertTrue(gate.start())
        assertTrue(gate.failed()) // im Vordergrund: alle 10 s neu
        gate.stop() // Home: kein Neuversuch im Hintergrund
        assertFalse(gate.failed())
        assertTrue(gate.start()) // zurück: wieder aufnehmen
        gate.ok()
        gate.stop()
        assertFalse(gate.start()) // Server läuft: nichts einzuplanen
    }

    @Test
    fun quitFlushesFirstAndFinishesOnce() {
        assertEquals("!!(window.__arenaFlush && window.__arenaFlush())", PagePolicy.QUIT_FLUSH_SCRIPT)
        val once = Once()
        assertTrue(once.take()) // Sichern fertig → jetzt Server stoppen
        assertFalse(once.take()) // Frist kommt hinterher → nicht noch einmal
    }
}
