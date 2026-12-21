package de.silvesterarena.tv

/**
 * Entscheidungen der TV-Activity rund um die eigene Seite – ohne Android-Klassen, damit sie im JVM-Test prüfbar sind.
 */
object PagePolicy {
    /** So lange wartet die Zurück-Taste auf die Seite (offenes Menü schließen …), dann kommt die Rückfrage. */
    const val BACK_TIMEOUT_MS = 600L

    /**
     * Puffer nach der Frist: Die Seite handelt nur bis zur Frist (danach schließt sie nichts mehr), ihre Antwort
     * braucht aber noch einen Moment zurück. Erst danach fragt die App selbst – so wirkt ein Druck nie doppelt.
     */
    const val BACK_GRACE_MS = 150L

    /** Wann die App selbst „Arena schließen?“ zeigt, wenn die Seite nicht antwortet (ab dem Druck). */
    const val BACK_FALLBACK_MS = BACK_TIMEOUT_MS + BACK_GRACE_MS

    /** Aufruf an die Seite: `__arenaBack(Frist)` – kommt er nach der Frist an, schließt die Seite nichts mehr. */
    fun backScript(deadlineEpochMs: Long): String =
        "!!(window.__arenaBack && window.__arenaBack($deadlineEpochMs))"

    /** „Beenden“: erst sichern lassen (Brücke nimmt nur bei laufendem Server an), dann den Server stoppen. */
    const val QUIT_FLUSH_SCRIPT = "!!(window.__arenaFlush && window.__arenaFlush())"

    /** So lange wartet „Schließen“ höchstens auf das Sichern (Seite hängt → trotzdem beenden). */
    const val QUIT_FLUSH_TIMEOUT_MS = 1500L

    /** Abstand der automatischen Startversuche, wenn der eigene Server nicht läuft. */
    const val SERVER_RETRY_MS = 10_000L

    /**
     * Gehört die Adresse zur eigenen Arena-Seite? Nur, wenn der eigene Server wirklich läuft: Ist er nicht gestartet
     * (alle Ports belegt), könnte unter 127.0.0.1:<Port> eine fremde App antworten – die darf weder geladen werden
     * noch an die Brücke `ArenaBackup` kommen.
     */
    fun isOwnUrl(scheme: String?, host: String?, port: Int, serverPort: Int, serverRunning: Boolean): Boolean =
        serverRunning && scheme == "http" && host == "127.0.0.1" && port == serverPort

    /** Text am Fernseher, wenn der eingebaute Spielserver nicht startet (statt einer fremden Seite). */
    fun serverFailedText(error: String?, ports: List<Int> = GameServer.DEFAULT_PORTS): String =
        "Die Arena konnte nicht starten – ihr Spielserver bekommt keinen freien Anschluss " +
            "(Ports ${ports.joinToString(", ")} sind belegt oder gesperrt).\n\n" +
            "Das kannst du tun:\n" +
            "• Andere Apps am Fernseher schließen. Dann die Arena zumachen („Zurück“, dann „Schließen“) und neu öffnen.\n" +
            "• Hilft das nicht: Fernseher einmal ganz ausschalten (Stecker ziehen) und wieder einschalten.\n\n" +
            "Neuer Versuch läuft automatisch …" +
            (error?.takeIf { it.isNotBlank() }?.let { "\n(Fehler: ${it.take(120)})" } ?: "")
}

/**
 * Automatischer Neuversuch des Serverstarts: nur im Vordergrund (zwischen onStart und onStop) und nur, solange der
 * Server fehlt. Im Hintergrund ruht er; onStart nimmt ihn wieder auf.
 */
class ServerRetryGate {
    private var started = false
    private var down = false

    /** onStart. @return true = Neuversuch jetzt einplanen (Server fehlte schon) */
    @Synchronized
    fun start(): Boolean {
        started = true
        return down
    }

    /** onStop: Neuversuch ruht (die Activity entfernt den geplanten Versuch). */
    @Synchronized
    fun stop() {
        started = false
    }

    /** Server läuft nicht. @return true = Neuversuch einplanen (nur im Vordergrund) */
    @Synchronized
    fun failed(): Boolean {
        down = true
        return started
    }

    /** Server läuft (Seite geladen). */
    @Synchronized
    fun ok() {
        down = false
    }
}

/**
 * Einmal-Schalter (z. B. „Beenden“: Sichern fertig oder Frist abgelaufen – was zuerst kommt, beendet genau einmal).
 */
class Once {
    private var done = false

    @Synchronized
    fun take(): Boolean {
        if (done) return false
        done = true
        return true
    }
}

/**
 * Zurück-Taste: Entweder antwortet die Seite (`__arenaBack` hat ein Menü geschlossen → nichts weiter) oder die
 * Frist läuft ab (Seite hängt) → Rückfrage „Arena schließen?“. Was zuerst kommt, entscheidet – genau einmal.
 */
class BackPress {
    private var decided = false

    /** Antwort der Seite; true = jetzt nachfragen. */
    @Synchronized
    fun answer(result: String?): Boolean {
        if (decided) return false
        decided = true
        return result != "true"
    }

    /** Frist abgelaufen; true = jetzt nachfragen. */
    @Synchronized
    fun timeout(): Boolean {
        if (decided) return false
        decided = true
        return true
    }
}
