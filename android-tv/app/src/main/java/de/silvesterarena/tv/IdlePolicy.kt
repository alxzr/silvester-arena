package de.silvesterarena.tv

/**
 * Wann sich der Vordergrund-Dienst selbst beendet: Die App ist lange im Hintergrund (jemand hat „Home“ gedrückt
 * und die Arena vergessen) und kein Handy ist verbunden. Dann laufen Server, WLAN-Sperre und Benachrichtigung
 * sonst unbegrenzt weiter. Solange ein Handy verbunden ist, bleibt alles an – vielleicht spielt noch jemand.
 */
object IdlePolicy {
    /** So lange darf die Arena ohne Handy im Hintergrund liegen. */
    const val IDLE_MS = 6L * 60 * 60 * 1000

    /** Prüfabstand. */
    const val CHECK_MS = 10L * 60 * 1000

    /**
     * @param backgroundSince elapsedRealtime, seit dem die App im Hintergrund ist; 0 = sichtbar
     * @param now aktuelle elapsedRealtime
     * @param players verbundene Handys
     */
    fun shouldStop(backgroundSince: Long, now: Long, players: Int, idleMs: Long = IDLE_MS): Boolean =
        backgroundSince > 0L && now - backgroundSince >= idleMs && players == 0
}
