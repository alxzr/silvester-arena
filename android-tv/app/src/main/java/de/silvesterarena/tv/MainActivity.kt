package de.silvesterarena.tv

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast

/**
 * Zeigt die TV-Oberfläche im Vollbild. Der Spielserver gehört zur [ArenaApp]
 * und läuft weiter, auch wenn die Activity neu erzeugt wird.
 */
class MainActivity : Activity() {

    private val app get() = application as ArenaApp
    private lateinit var root: FrameLayout
    private var webView: WebView? = null
    private var lastBack = 0L
    private val handler = Handler(Looper.getMainLooper())
    private var wifiLock: WifiManager.WifiLock? = null
    private var retries = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        root = FrameLayout(this).apply { setBackgroundColor(0xFF0A0F26.toInt()) }
        setContentView(root)
        hideSystemUi()

        app.ensureServer()?.let { err ->
            Toast.makeText(this, "Server konnte nicht starten: $err", Toast.LENGTH_LONG).show()
        }
        ArenaService.start(this)
        createWebView()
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
            settings.mediaPlaybackRequiresUserGesture = false // Soundeffekte ohne Klick
            settings.textZoom = 100 // System-Schriftgröße des TV nicht übernehmen – die Seite skaliert selbst
            settings.setSupportZoom(false)
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            setBackgroundColor(0xFF0A0F26.toInt())
            isFocusable = true
            webViewClient = object : WebViewClient() {
                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                    // Server noch nicht bereit → kurz warten, Server ggf. erneut starten, neu laden
                    if (!request.isForMainFrame) return
                    retries++
                    handler.postDelayed({
                        app.ensureServer()
                        view.loadUrl(tvUrl())
                    }, minOf(5000L, 600L * retries))
                }

                override fun onPageFinished(view: WebView, url: String) {
                    retries = 0
                }

                /** WebView-Renderer abgestürzt oder vom System beendet → neue WebView, Raum wird aus localStorage geladen. */
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    if (view === webView) {
                        webView = null
                        root.removeView(view)
                        view.destroy()
                        handler.postDelayed({ if (!isFinishing) createWebView() }, 300)
                    }
                    return true
                }
            }
        }
        root.addView(wv, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        webView = wv
        wv.requestFocus()
        handler.postDelayed({ wv.loadUrl(tvUrl()) }, 200)
    }

    private fun tvUrl() = "http://127.0.0.1:${app.server.port}/tv/"

    override fun onResume() {
        super.onResume()
        hideSystemUi()
        acquireWifiLock()
        webView?.onResume()
    }

    override fun onPause() {
        releaseWifiLock()
        super.onPause()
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

    @Suppress("DEPRECATION")
    private fun hideSystemUi() {
        window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_FULLSCREEN
            or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            or View.SYSTEM_UI_FLAG_LAYOUT_STABLE)
    }

    /** Zurück-Taste zweimal drücken zum Beenden – verhindert versehentliches Schließen mitten im Spiel. */
    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            val now = System.currentTimeMillis()
            if (now - lastBack < 2000) {
                app.stopServer() // bewusst beendet → Handys bekommen „Verbindung weg“
                ArenaService.stop(this)
                finish()
            } else {
                lastBack = now
                Toast.makeText(this, "Nochmal „Zurück“ drücken zum Beenden", Toast.LENGTH_SHORT).show()
            }
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        releaseWifiLock()
        webView?.destroy()
        webView = null
        super.onDestroy()
    }
}
