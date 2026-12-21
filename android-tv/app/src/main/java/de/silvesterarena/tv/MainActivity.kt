package de.silvesterarena.tv

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.DialogInterface
import android.graphics.Color
import android.graphics.Typeface
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.text.style.RelativeSizeSpan
import android.text.style.StyleSpan
import android.hardware.display.DisplayManager
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import java.io.ByteArrayInputStream

/**
 * Zeigt die TV-Oberfläche im Vollbild. Der Spielserver gehört zur [ArenaApp]
 * und läuft weiter, auch wenn die Activity neu erzeugt wird.
 */
class MainActivity : Activity() {

    private val app get() = application as ArenaApp
    private lateinit var root: FrameLayout
    private lateinit var status: TextView
    private var webView: WebView? = null
    private val handler = Handler(Looper.getMainLooper())
    private var wifiLock: WifiManager.WifiLock? = null
    private var quitDialog: AlertDialog? = null

    /** Ladeversuche der Seite seit dem letzten Erfolg (für Rückoff und Fehlermeldung). */
    private var retries = 0
    private var loadFailed = false
    private var serverError: String? = null

    /** Renderer-Abstürze kurz hintereinander → längere Pause vor dem nächsten Versuch. */
    private var crashes = 0
    private var lastCrash = 0L

    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        root = FrameLayout(this).apply { setBackgroundColor(BG) }
        status = TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 22f
            gravity = Gravity.CENTER
            setPadding(96, 48, 96, 48)
            setBackgroundColor(BG)
            text = "Silvester-Arena startet …"
        }
        setContentView(root)
        root.addView(status, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        hideSystemUi()

        ArenaService.start(this)
        clearCacheAfterUpdate()
        createWebView()
    }

    /** Nach einem App-Update den WebView-Cache leeren, damit garantiert keine alten Dateien hängen bleiben. */
    private fun clearCacheAfterUpdate() {
        val prefs = getSharedPreferences("arena", Context.MODE_PRIVATE)
        if (prefs.getString("build", null) != app.build) {
            runCatching { WebView(this).apply { clearCache(true) }.destroy() }
            prefs.edit().putString("build", app.build).apply()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView() {
        webView?.let {
            root.removeView(it)
            it.destroy()
        }
        val wv = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true // Raum, eigene Begriffe & Einstellungen im localStorage
            settings.mediaPlaybackRequiresUserGesture = false // Musik & Soundeffekte ohne Klick (WebAudio startet sofort)
            settings.textZoom = 100 // System-Schriftgröße des TV nicht übernehmen – die Seite skaliert selbst
            settings.setSupportZoom(false)
            settings.allowFileAccess = false // die Seite kommt nur vom eigenen Server
            settings.allowContentAccess = false
            // Leistung (schwacher TV-Chip, 4K-Panel):
            // - KEIN setLayerType(LAYER_TYPE_HARDWARE): Damit zeichnet die WebView jedes Bild erst in eine
            //   eigene Offscreen-Ebene, die dann noch einmal vollflächig ins Fenster kopiert wird – bei
            //   ständig animierter Seite pro Bild eine zusätzliche 1080p-Kopie. Ohne Layer-Typ zeichnet die
            //   (hardwarebeschleunigte) WebView direkt ins Fenster.
            // - offscreenPreRaster bleibt aus: die Seite scrollt nie, Vorrastern kostete nur Speicher.
            // - Renderer-Priorität bleibt beim Standard (IMPORTANT, auch unsichtbar nicht herabgesetzt).
            // - Gerastert wird in der Fenstergröße der App; Android-TV-Oberflächen laufen auch an 4K-Panels
            //   meist in 1080p (Philips: 960×540 CSS-px bei DPR 2) – das Panel skaliert hoch. Die Seite
            //   rendert ihre Canvas-Spiele nie feiner als 1920×900 (web/tv/perf.js); Rastergröße und
            //   Grafik-Stufe zeigt tv/?debug=1.
            setLayerType(View.LAYER_TYPE_NONE, null)
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            setBackgroundColor(BG)
            isFocusable = true
            webViewClient = ArenaClient()
            // Sicherung des TV-Speichers (web/tv/backup.js) – nur die eigene Seite, siehe isOwnPage()
            addJavascriptInterface(BackupBridge(app.backup) { isOwnPage() }, "ArenaBackup")
            // Konsolenmeldungen der Seite (Fehler beim Laden, window.onerror …) landen sonst nirgends:
            // per „adb logcat -s ArenaWeb“ am Abend auffindbar.
            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                    val text = "${m.message()} (${m.sourceId()?.substringAfterLast('/')}:${m.lineNumber()})"
                    when (m.messageLevel()) {
                        ConsoleMessage.MessageLevel.ERROR -> Log.e(WEB_LOG_TAG, text)
                        ConsoleMessage.MessageLevel.WARNING -> Log.w(WEB_LOG_TAG, text)
                        else -> Log.i(WEB_LOG_TAG, text)
                    }
                    return true
                }
            }
        }
        root.addView(wv, 0, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        webView = wv
        wv.requestFocus()
        // Server im Hintergrund starten (blockiert den UI-Thread nicht), dann laden – erst dann steht der Port fest
        app.ensureServer { error ->
            serverError = error
            if (isFinishing || isDestroyed) return@ensureServer
            handler.postDelayed({ if (webView === wv) loadTv(wv) }, 200)
        }
    }

    private inner class ArenaClient : WebViewClient() {
        override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
            loadFailed = false
            if (view === webView) pageUrl = url
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) retryLoad(view, error.description?.toString())
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (request.isForMainFrame) retryLoad(view, "HTTP ${response.statusCode}")
        }

        override fun onPageFinished(view: WebView, url: String) {
            // about:blank nach einem Serverfehler (showServerFailed) lässt die Meldung stehen
            if (loadFailed || view !== webView || !isOwnUrl(Uri.parse(url))) return
            retries = 0
            status.visibility = View.GONE
            pushRefreshRate()
            pushPortNote()
        }

        /** Nur die eigene Seite – Links nach außen (falls je einer drin ist) nicht in der TV-WebView öffnen. */
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri: Uri = request.url
            return !isOwnUrl(uri)
        }

        /**
         * Nichts von fremden Servern laden (auch keine eingebetteten Seiten): So kann nie fremder Code in der
         * WebView laufen und die Brücke `ArenaBackup` erreichen. Die Oberfläche braucht ohnehin nur den eigenen Server.
         */
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val scheme = request.url.scheme?.lowercase()
            if ((scheme == "http" || scheme == "https") && !isOwnUrl(request.url)) {
                return WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            }
            return null
        }

        /** WebView-Renderer abgestürzt oder vom System beendet → neue WebView, Raum wird aus localStorage geladen. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view === webView) {
                webView = null
                root.removeView(view)
                view.destroy()
                val now = SystemClock.elapsedRealtime()
                crashes = if (now - lastCrash < 60_000) crashes + 1 else 1
                lastCrash = now
                val delay = minOf(10_000L, 300L shl minOf(crashes - 1, 5))
                showStatus("Die Anzeige wird neu geladen …", "Die Handys bleiben verbunden – du musst nichts tun.")
                handler.postDelayed({ if (!isFinishing && !isDestroyed) createWebView() }, delay)
            } else {
                runCatching { view.destroy() }
            }
            return true // App läuft weiter
        }
    }

    /** Seite konnte nicht geladen werden → Server ggf. neu starten, mit wachsender Pause neu laden, Hinweis zeigen. */
    private fun retryLoad(view: WebView, reason: String?) {
        loadFailed = true
        retries++
        if (retries >= 3) {
            val err = serverError?.let { " · Server: $it" } ?: ""
            showStatus(
                "Die Anzeige lädt gerade nicht",
                "Neuer Versuch läuft automatisch – bitte kurz warten.\nHilft das nicht: Arena mit „Zurück“ schließen und neu öffnen.",
                "Technische Ursache: ${reason ?: "unbekannter Fehler"}$err",
            )
        } else {
            showStatus("Silvester-Arena startet …")
        }
        handler.postDelayed({
            if (view !== webView || isDestroyed) return@postDelayed
            app.ensureServer { error ->
                serverError = error
                if (view === webView && !isDestroyed) loadTv(view)
            }
        }, minOf(5000L, 600L * retries))
    }

    /**
     * Native Meldung, solange keine Seite steht (ui-plan 6B): große Überschrift, ein nächster Schritt, technische
     * Ursache klein darunter. Systemschrift – lesbar, auch wenn keine Webfonts geladen sind.
     */
    private fun showStatus(title: String, next: String? = null, detail: String? = null) {
        val text = SpannableStringBuilder()
        text.append(title, RelativeSizeSpan(1.7f), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        text.setSpan(StyleSpan(Typeface.BOLD), 0, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        if (!next.isNullOrBlank()) text.append("\n\n").append(next)
        if (!detail.isNullOrBlank()) {
            val start = text.length + 2
            text.append("\n\n").append(detail)
            text.setSpan(RelativeSizeSpan(0.72f), start, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            text.setSpan(ForegroundColorSpan(Color.rgb(176, 172, 204)), start, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        status.text = text
        status.visibility = View.VISIBLE
    }

    private fun tvUrl() = "http://127.0.0.1:${app.server.port}/tv/"

    /** Zuletzt geladene Hauptseite – Grundlage für [isOwnPage] (die Brücke läuft nicht auf dem UI-Thread). */
    @Volatile
    private var pageUrl: String? = null

    /** Lädt die eigene Seite – aber nur, wenn der eigene Server wirklich läuft (sonst antwortet dort evtl. eine fremde App). */
    private fun loadTv(view: WebView) {
        if (!app.server.isRunning) {
            showServerFailed(view)
            return
        }
        handler.removeCallbacks(serverRetry)
        retryGate.ok()
        val url = tvUrl()
        pageUrl = url
        view.loadUrl(url)
    }

    /** Neuversuch nur im Vordergrund (siehe [ServerRetryGate]). */
    private val retryGate = ServerRetryGate()

    /** Eigener Server läuft nicht: klare Meldung statt einer fremden Seite, alle paar Sekunden neuer Startversuch. */
    private fun showServerFailed(view: WebView) {
        pageUrl = null
        loadFailed = true
        view.stopLoading()
        view.loadUrl("about:blank")
        showStatus("Die Arena startet gerade nicht", PagePolicy.serverFailedText(null), serverError?.takeIf { it.isNotBlank() }?.let { "Technische Ursache: ${it.take(120)}" })
        handler.removeCallbacks(serverRetry)
        if (retryGate.failed()) handler.postDelayed(serverRetry, PagePolicy.SERVER_RETRY_MS)
    }

    private val serverRetry = Runnable {
        if (isFinishing || isDestroyed) return@Runnable
        app.ensureServer { error ->
            serverError = error
            val wv = webView
            if (wv != null && !isDestroyed) loadTv(wv)
        }
    }

    private fun isOwnUrl(uri: Uri): Boolean =
        PagePolicy.isOwnUrl(uri.scheme, uri.host, uri.port, app.server.port, app.server.isRunning)

    private fun isOwnPage(): Boolean = pageUrl?.let { runCatching { isOwnUrl(Uri.parse(it)) }.getOrNull() } == true

    /**
     * Port 8080 war belegt (andere App): Die Seite zeigt in der Lobby einen bleibenden Hinweis
     * (web/tv/backup.js). Die gespeicherten Daten kommen dank Sicherung trotzdem mit.
     */
    private fun pushPortNote() {
        val server = app.server
        if (!server.onFallbackPort) return
        webView?.evaluateJavascript("window.__arenaPortNote && window.__arenaPortNote(${server.preferredPort}, ${server.port})", null)
    }

    /** Bildwiederholrate des Display-Modus (50/60 Hz …) an die Seite – Grundlage der Grafik-Stufen (web/tv/perf.js). */
    private fun pushRefreshRate() {
        val hz = runCatching {
            @Suppress("DEPRECATION")
            val d = if (Build.VERSION.SDK_INT >= 30) display else windowManager.defaultDisplay
            d?.refreshRate
        }.getOrNull() ?: return
        if (!hz.isFinite() || hz < 20f) return
        webView?.evaluateJavascript("window.__arenaRefresh && window.__arenaRefresh($hz)", null)
    }

    /** Display-Modus wechselt im Vordergrund (z. B. 50 ↔ 60 Hz je nach Inhalt) → Rate neu melden. */
    private val displayListener = object : DisplayManager.DisplayListener {
        override fun onDisplayAdded(displayId: Int) {}
        override fun onDisplayRemoved(displayId: Int) {}
        override fun onDisplayChanged(displayId: Int) = pushRefreshRate()
    }

    /** Netzwerk gewechselt (anderes WLAN, neue IP, Kabel) → die TV-Seite holt sich Adresse und QR-Code neu. */
    private fun notifyNetworkChanged() {
        handler.removeCallbacks(networkPing)
        handler.postDelayed(networkPing, 1500) // Adresse ist oft erst kurz nach dem Ereignis vergeben
    }

    private val networkPing = Runnable {
        webView?.evaluateJavascript("dispatchEvent(new Event('arena-network'))", null)
    }

    override fun onStart() {
        super.onStart()
        app.backgroundSince = 0L
        // Server fehlte, als die App in den Hintergrund ging → Neuversuche wieder aufnehmen
        if (retryGate.start()) {
            handler.removeCallbacks(serverRetry)
            handler.post(serverRetry)
        }
        runCatching { getSystemService(DisplayManager::class.java)?.registerDisplayListener(displayListener, handler) }
        val cm = getSystemService(ConnectivityManager::class.java) ?: return
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = post()
            override fun onLost(network: Network) = post()
            override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) = post()
            private fun post() { handler.post { notifyNetworkChanged() } }
        }
        if (runCatching { cm.registerDefaultNetworkCallback(cb) }.isSuccess) networkCallback = cb
    }

    override fun onStop() {
        app.backgroundSince = SystemClock.elapsedRealtime()
        // Im Hintergrund keine Startversuche alle 10 s (auch nicht, nachdem sich der Dienst selbst beendet hat)
        retryGate.stop()
        handler.removeCallbacks(serverRetry)
        runCatching { getSystemService(DisplayManager::class.java)?.unregisterDisplayListener(displayListener) }
        networkCallback?.let { cb -> runCatching { getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(cb) } }
        networkCallback = null
        super.onStop()
    }

    override fun onResume() {
        super.onResume()
        hideSystemUi()
        acquireWifiLock()
        // nach Standby / Rückkehr aus dem Hintergrund: Server sicherstellen, Seite ggf. neu laden, Adresse auffrischen
        // (Dienst hat sich nach langer Pause evtl. selbst beendet → wieder starten; startet auch den Server)
        ArenaService.start(this)
        app.ensureServer { error ->
            serverError = error
            // nach Selbstabschaltung des Dienstes kann der Server auf einem anderen Port neu gestartet sein
            val moved = pageUrl != null && pageUrl != tvUrl()
            if ((loadFailed || moved) && !isDestroyed) webView?.let { loadTv(it) }
        }
        webView?.onResume()
        setPageBackground(false)
        pushRefreshRate() // Display-Modus kann sich im Hintergrund geändert haben
        notifyNetworkChanged()
    }

    override fun onPause() {
        // Musik anhalten und ein laufendes Spiel pausieren, solange die App nicht sichtbar ist (web/tv/main.js setBackground)
        setPageBackground(true)
        releaseWifiLock()
        super.onPause()
    }

    /** Sagt der TV-Seite, ob die App im Hintergrund ist → AudioContext suspend/resume (web/tv/audio.js). */
    private fun setPageBackground(background: Boolean) {
        webView?.evaluateJavascript("window.__arenaBackground && window.__arenaBackground($background)", null)
    }

    /** WLAN nicht in den Stromsparmodus fallen lassen – sonst stocken die Handy-Verbindungen. */
    @Suppress("DEPRECATION")
    private fun acquireWifiLock() {
        if (wifiLock != null) return
        val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
        val mode = if (Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_LOW_LATENCY else WifiManager.WIFI_MODE_FULL_HIGH_PERF
        wifiLock = runCatching { wm.createWifiLock(mode, "silvester-arena").apply { setReferenceCounted(false); acquire() } }.getOrNull()
    }

    private fun releaseWifiLock() {
        runCatching { wifiLock?.release() }
        wifiLock = null
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemUi()
    }

    private fun hideSystemUi() {
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
            window.insetsController?.let {
                it.hide(WindowInsets.Type.systemBars())
                it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION)
        }
    }

    /**
     * Zurück-Taste: nie sofort raus, sondern nachfragen. Der Fokus liegt auf „Weiterspielen“ –
     * ein versehentliches OK oder ein zweites „Zurück“ schließt nur die Nachfrage.
     */
    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK || keyCode == KeyEvent.KEYCODE_ESCAPE) {
            // Erst die Seite fragen: Offenes Fernbedienungs-Menü bzw. Rückfrage schließt sie selbst (web/tv/main.js __arenaBack)
            // Hängt die Seite (keine Antwort), kommt die Rückfrage nach kurzer Frist trotzdem (PagePolicy.BACK_TIMEOUT_MS)
            if (event.repeatCount == 0) {
                val wv = webView
                if (wv == null) askQuit()
                else {
                    val press = BackPress()
                    val fallback = Runnable { if (press.timeout() && !isDestroyed) askQuit() }
                    // Die Seite handelt nur bis zur Frist; danach (Seite hing, App fragt selbst) schließt sie nichts mehr
                    val deadline = System.currentTimeMillis() + PagePolicy.BACK_TIMEOUT_MS
                    handler.postDelayed(fallback, PagePolicy.BACK_FALLBACK_MS)
                    wv.evaluateJavascript(PagePolicy.backScript(deadline)) { r ->
                        handler.removeCallbacks(fallback)
                        if (press.answer(r) && !isDestroyed) askQuit()
                    }
                }
            }
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    @Deprecated("Fallback für Geräte, die Zurück nicht als Taste melden")
    override fun onBackPressed() {
        askQuit()
    }

    private fun askQuit() {
        if (quitDialog?.isShowing == true) return
        val dialog = AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            // Bewusst „schließen“, nicht „beenden“: Der Abend (Plätze, Punkte) bleibt – anders als „Abend beenden“ am Handy
            .setTitle("Arena schließen?")
            .setMessage("Der Abend bleibt gespeichert: Plätze und Punkte sind beim nächsten Öffnen wieder da.\nDie Handys werden getrennt, ein laufendes Spiel endet ohne Wertung.\n\nMit „Home“ bleibt die Arena im Hintergrund weiter offen.")
            .setNegativeButton("Weiterspielen", null)
            .setPositiveButton("Schließen") { _, _ -> quit() }
            .create()
        dialog.setOnShowListener {
            dialog.getButton(DialogInterface.BUTTON_NEGATIVE)?.requestFocus()
            // Laufendes Spiel anhalten, solange die Nachfrage offen ist (weiter mit OK bzw. Spielleitung)
            webView?.evaluateJavascript("window.__arenaPause && window.__arenaPause()", null)
        }
        dialog.setOnDismissListener { hideSystemUi(); webView?.requestFocus() }
        quitDialog = dialog
        dialog.show()
    }

    private fun quit() {
        // Erst sichern (die Brücke nimmt nur bei laufendem Server an), dann den Server stoppen – hängt die Seite,
        // beendet die Frist trotzdem
        val once = Once()
        val finishQuit = Runnable {
            if (!once.take()) return@Runnable
            app.stopServer() // bewusst beendet → Handys bekommen „Verbindung weg“
            ArenaService.stop(this)
            finish()
        }
        val wv = webView
        if (wv == null) return finishQuit.run()
        handler.postDelayed(finishQuit, PagePolicy.QUIT_FLUSH_TIMEOUT_MS)
        wv.evaluateJavascript(PagePolicy.QUIT_FLUSH_SCRIPT) {
            handler.removeCallbacks(finishQuit)
            finishQuit.run()
        }
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        quitDialog?.dismiss()
        quitDialog = null
        releaseWifiLock()
        webView?.let {
            root.removeView(it)
            it.destroy()
        }
        webView = null
        super.onDestroy()
    }

    companion object {
        private const val BG = 0xFF0A0F26.toInt()
        private const val WEB_LOG_TAG = "ArenaWeb"
    }
}
