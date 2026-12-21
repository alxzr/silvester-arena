package de.silvesterarena.tv

import android.app.Application
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import androidx.core.content.pm.PackageInfoCompat
import java.io.IOException
import java.net.Inet4Address
import java.util.concurrent.Executors

/**
 * Der Spielserver lebt so lange wie der App-Prozess – nicht wie die Activity.
 * So überstehen die Handy-Verbindungen ein Neuerzeugen der Activity (z. B. Eingangswechsel am TV,
 * Konfigurationsänderungen oder einen Neustart der WebView).
 */
class ArenaApp : Application() {

    /** Hintergrund-Thread fürs Stoppen des Servers (dauert bis zu 1,5 s – nicht auf dem UI-Thread). */
    private val worker = Executors.newSingleThreadExecutor()

    /** Versionskennung: ändert sich bei jeder Installation, auch ohne neue versionCode. */
    val build: String by lazy {
        runCatching {
            val info = packageManager.getPackageInfo(packageName, 0)
            "${PackageInfoCompat.getLongVersionCode(info)}-${info.lastUpdateTime}"
        }.getOrDefault("0")
    }

    /** Sicherung des TV-Speichers, unabhängig vom Port (web/tv/backup.js). */
    val backup: BackupStore by lazy { BackupStore(java.io.File(filesDir, "tv-backup.json")) }
    /** App-Version (versionName aus build.gradle.kts), für /api/info. */
    val version: String by lazy {
        runCatching { packageManager.getPackageInfo(packageName, 0).versionName }.getOrNull() ?: "?"
    }

    val server: GameServer by lazy {
        val assets = applicationContext.assets
        GameServer(build = build, version = version, lanAddress = { systemLanAddress(this) }) { path ->
            try {
                assets.open("web/$path").use { it.readBytes() }
            } catch (e: IOException) {
                null
            }
        }
    }

    private val main = Handler(Looper.getMainLooper())

    /**
     * Startet den Server, falls er noch nicht läuft, ohne den UI-Thread zu blockieren (ein gerade laufendes
     * Stoppen dauert bis zu 1,5 s). [done] bekommt auf dem UI-Thread eine Fehlermeldung oder null.
     * Läuft über denselben Thread wie [stopServer] – so kann ein gerade laufendes Stoppen (App beendet und
     * sofort wieder geöffnet) den frisch gestarteten Server nicht hinterher wieder abschalten.
     */
    fun ensureServer(done: ((String?) -> Unit)? = null) {
        val run = Runnable {
            val error = try {
                server.start()
                null
            } catch (e: Exception) {
                e.message ?: e.javaClass.simpleName
            }
            if (done != null) main.post { done(error) }
        }
        runCatching { worker.execute(run) }.onFailure { e -> done?.let { main.post { it(e.message ?: e.javaClass.simpleName) } } }
    }

    /**
     * Seit wann die App im Hintergrund ist (elapsedRealtime), 0 = sichtbar. Setzt MainActivity in onStart/onStop;
     * der Vordergrund-Dienst beendet sich nach langer Zeit im Hintergrund ohne verbundenes Handy (siehe IdlePolicy).
     */
    @Volatile
    var backgroundSince: Long = 0L

    fun stopServer() {
        worker.execute { runCatching { server.stop() } }
    }

    companion object {
        /**
         * IPv4-Adresse, unter der die Handys den TV erreichen: zuerst die des aktiven WLAN-/Ethernet-Netzes
         * (das, über das Android wirklich ins Netz geht), sonst die beste aus der Schnittstellen-Liste.
         */
        fun systemLanAddress(context: Context): String {
            runCatching {
                val cm = context.getSystemService(ConnectivityManager::class.java)
                val net = cm?.activeNetwork
                val caps = net?.let { cm.getNetworkCapabilities(it) }
                val local = caps != null && !caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) &&
                    (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))
                if (local) {
                    val lp = cm.getLinkProperties(net)
                    val ip = lp?.linkAddresses?.map { it.address }
                        ?.filterIsInstance<Inet4Address>()
                        ?.firstOrNull { !it.isLoopbackAddress && !it.isLinkLocalAddress }
                    if (ip != null) return ip.hostAddress ?: GameServer.scanLanAddress()
                }
            }
            return GameServer.scanLanAddress()
        }
    }
}
