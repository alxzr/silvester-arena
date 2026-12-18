package de.silvesterarena.tv

import android.app.Application
import java.io.IOException

/**
 * Der Spielserver lebt so lange wie der App-Prozess – nicht wie die Activity.
 * So überstehen die Handy-Verbindungen ein Neuerzeugen der Activity (z. B. Eingangswechsel am TV,
 * Konfigurationsänderungen oder einen Neustart der WebView).
 */
class ArenaApp : Application() {

    val server: GameServer by lazy {
        val assets = applicationContext.assets
        GameServer { path ->
            try {
                assets.open("web/$path").use { it.readBytes() }
            } catch (e: IOException) {
                null
            }
        }
    }

    /** Startet den Server, falls er noch nicht läuft. Gibt eine Fehlermeldung zurück oder null. */
    fun ensureServer(): String? = try {
        server.start()
        null
    } catch (e: Exception) {
        e.message ?: e.javaClass.simpleName
    }

    fun stopServer() {
        runCatching { server.stop() }
    }
}
