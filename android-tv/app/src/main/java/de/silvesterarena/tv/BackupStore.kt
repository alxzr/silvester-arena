package de.silvesterarena.tv

import android.webkit.JavascriptInterface
import java.io.File
import java.io.FileOutputStream

/**
 * Sicherung des TV-Speichers (Ruhmeshalle, Abend, eigene Begriffe, Einstellungen …) in einer Datei der App.
 *
 * Der localStorage der WebView hängt an der Adresse http://127.0.0.1:<port>. Muss die App auf einen anderen
 * Port ausweichen, sieht die Seite ihn nicht mehr – die Sicherung hier hängt nur an der App
 * (Logik und Regel fürs Wiederherstellen: web/tv/backup.js).
 *
 * Geschrieben wird atomar: erst in eine Nachbardatei, dann umbenennen – ein Stromausfall mitten im Schreiben
 * lässt die alte Sicherung stehen.
 */
class BackupStore(private val file: File, private val maxChars: Int = MAX_CHARS) {

    @Synchronized
    fun read(): String = runCatching { if (file.isFile) file.readText(Charsets.UTF_8) else "" }.getOrDefault("")

    /** Speichert [json]; false bei zu großem oder offensichtlich falschem Inhalt oder Schreibfehler. */
    @Synchronized
    fun write(json: String): Boolean {
        if (json.length > maxChars || !json.startsWith("{") || !json.endsWith("}")) return false
        val tmp = File(file.parentFile, file.name + ".tmp")
        return runCatching {
            file.parentFile?.mkdirs()
            FileOutputStream(tmp).use { out ->
                out.write(json.toByteArray(Charsets.UTF_8))
                out.flush()
                out.fd.sync()
            }
            if (!tmp.renameTo(file)) {
                // manche Dateisysteme ersetzen beim Umbenennen nicht – dann alte Datei erst weg
                file.delete()
                check(tmp.renameTo(file))
            }
            true
        }.getOrElse {
            tmp.delete()
            false
        }
    }

    companion object {
        /** Etwas mehr als web/tv/backup.js MAX_CHARS (1 000 000) – die Seite kürzt selbst. */
        const val MAX_CHARS = 1_048_576
    }
}

/**
 * JavaScript-Brücke `window.ArenaBackup` – nur load()/save(json), sonst nichts.
 * Erreichbar ist sie nur für die eigene TV-Seite: Die WebView lädt ausschließlich Inhalte von
 * http://127.0.0.1:<port> (MainActivity: shouldOverrideUrlLoading + shouldInterceptRequest), und
 * [allowed] prüft zusätzlich die zuletzt geladene Hauptseite.
 */
class BackupBridge(private val store: BackupStore, private val allowed: () -> Boolean) {
    @JavascriptInterface
    fun load(): String = if (allowed()) store.read() else ""

    @JavascriptInterface
    fun save(json: String?): Boolean = json != null && allowed() && store.write(json)
}
