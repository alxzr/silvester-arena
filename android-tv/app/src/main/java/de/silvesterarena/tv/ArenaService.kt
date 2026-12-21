package de.silvesterarena.tv

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock

/**
 * Vordergrund-Dienst: hält den App-Prozess (und damit Spielserver + laufendes Spiel) am Leben,
 * wenn jemand am TV kurz auf „Home“ drückt – etwa für „Dinner for One“ oder Musik.
 * Ohne ihn darf Android den Prozess im Hintergrund beenden; die Handys hingen dann fest.
 */
class ArenaService : Service() {

    private var wifiLock: WifiManager.WifiLock? = null
    private val handler = Handler(Looper.getMainLooper())
    private val app get() = application as ArenaApp

    /** Regelmäßig prüfen, ob die Arena vergessen im Hintergrund läuft (siehe [IdlePolicy]). */
    private val idleCheck = object : Runnable {
        override fun run() {
            if (IdlePolicy.shouldStop(app.backgroundSince, SystemClock.elapsedRealtime(), app.server.playerCount)) {
                // Server, WLAN-Sperre und Dienst freigeben; beim nächsten Öffnen startet alles neu (MainActivity.onResume)
                app.stopServer()
                stopSelf()
            } else {
                handler.postDelayed(this, IdlePolicy.CHECK_MS)
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notification = buildNotification()
        runCatching {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        }.onFailure { stopSelf() }
        acquireWifiLock()
        app.ensureServer()
        handler.removeCallbacks(idleCheck)
        handler.postDelayed(idleCheck, IdlePolicy.CHECK_MS)
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacks(idleCheck)
        runCatching { wifiLock?.release() }
        wifiLock = null
        super.onDestroy()
    }

    @Suppress("DEPRECATION")
    private fun acquireWifiLock() {
        if (wifiLock != null) return
        val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
        val mode = if (Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_LOW_LATENCY else WifiManager.WIFI_MODE_FULL_HIGH_PERF
        wifiLock = runCatching { wm.createWifiLock(mode, "silvester-arena-service").apply { setReferenceCounted(false); acquire() } }.getOrNull()
    }

    private fun buildNotification(): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26 && nm?.getNotificationChannel(CHANNEL) == null) {
            nm?.createNotificationChannel(
                NotificationChannel(CHANNEL, "Spielserver", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "Hält die Verbindung zu den Handys, solange die Arena läuft"
                },
            )
        }
        val open = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle(getString(R.string.app_name) + " läuft")
            .setContentText("Die Handys bleiben verbunden – zurück zur App zum Weiterspielen.")
            .setContentIntent(open)
            .setOngoing(true)
            .build()
    }

    companion object {
        private const val CHANNEL = "arena"
        private const val NOTIFICATION_ID = 1

        fun start(context: Context) {
            runCatching { context.startForegroundService(Intent(context, ArenaService::class.java)) }
        }

        fun stop(context: Context) {
            runCatching { context.stopService(Intent(context, ArenaService::class.java)) }
        }
    }
}
