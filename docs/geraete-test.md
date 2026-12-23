# Abnahme auf echten Geräten

Was sich am Code oder im Headless-Browser nicht entscheiden lässt, wird hier einmal auf echter Hardware geprüft –
vor einem größeren Release und spätestens vor Silvester. Dauer: rund eine Stunde.

**Aufbau:** möglichst ein **schwacher Android-TV** (günstige Box oder Fernseher mit Android TV 9–12) und, wenn vorhanden,
ein aktueller; ein **iPhone** (Safari), ein **Android-Handy** (Chrome), ideal noch ein älteres Gerät. Release-APK
(`npm run release-check -- <apk>` vorher grün). Ergebnis je Punkt notieren: ✅ / ❌ mit Gerät, Android-/iOS- und
WebView-/Browser-Version (Debug-Anzeige: 5× Pfeil hoch).

| Gerät | Modell | System | WebView/Browser |
|---|---|---|---|
| TV 1 (schwach) | | | |
| TV 2 | | | |
| iPhone | | | |
| Android-Handy | | | |

## 1. Installieren und Starten

- [ ] Release-APK lässt sich **über die vorige Version** installieren (nicht deinstallieren). Ruhmeshalle, Abendpunkte,
      eigene Begriffe und Einstellungen sind danach noch da.
- [ ] Erststart auf einem TV ohne vorige Version: Lobby mit QR-Code erscheint; wie lange dauert es vom App-Symbol bis zum
      QR-Code? (Zeit notieren; die TV-Seite lädt rund 90 Module.) Liegt sie über ~15 s, erscheint nach 25 s der Hinweis
      „Die Arena lädt noch …“ – dann die Frist `BOOT_MS` in `web/tv/index.html` prüfen.
- [ ] Langsamer Start (Hinweis „lädt noch“ sichtbar, z. B. Kaltstart direkt nach dem Einschalten): Ein OK auf der
      Fernbedienung lädt **nicht** neu, auch nach 3 s nicht – „Neu laden“ bekommt den Fokus erst mit einer Pfeiltaste.
      Startet die Seite doch, verschwindet der Hinweis von selbst. (Bei einem echten Ladefehler liegt der Fokus nach 3 s
      von selbst auf „Neu laden“ – am Gerät kaum herbeizuführen.)
- [ ] Zurück-Taste, während die Seite stark beschäftigt ist (z. B. gleich nach dem Start, oder mit offenem
      Fernbedienungs-Menü auf einem schwachen TV): Die Rückfrage „Arena beenden?“ kommt spätestens nach etwa einer
      Dreiviertelsekunde. Kommt sie, bleibt das Menü dahinter offen (es schließt **nicht** zusätzlich); kommt sie nicht,
      ist nur das Menü zu. Nie beides.
- [ ] Die WebView lädt die Seite von `http://127.0.0.1:<port>` – Klartext ist per Network-Security-Config nur dorthin erlaubt.
      Nichts bleibt schwarz, kein „net::ERR_CLEARTEXT_NOT_PERMITTED“ (Debug-Anzeige bzw. `adb logcat`).
- [ ] App aus dem Hintergrund wieder öffnen (Home, dann Arena): Handys bleiben verbunden, Musik setzt wieder ein.

## 2. Handys

- [ ] **Bleibt das Display wach?** (Video-Trick in `web/phone/awake.js`, „noch zu prüfen“ laut README.) Handy mit
      kurzer Bildschirm-Sperrzeit (30 s) in Lobby und in einem Rundenspiel liegen lassen – **iOS und Android getrennt**.
- [ ] **Tastatur:** Bei Schätzeisen, Emoji-Orakel, Bleigießen, Stadt-Land-Knall, eigenen Begriffen und Namenseingabe
      verdeckt die Bildschirmtastatur weder das Eingabefeld noch den Abgabe-Knopf (es gibt keinen `visualViewport`-Code).
      iPhone mit kleinem Display (SE/mini) besonders prüfen.
- [ ] Zweites Öffnen der Seite (Neu verbinden, Tab neu laden) geht spürbar schneller als das erste: Dateien kommen mit
      304 bzw. gzip (Entwickler-Tools am Rechner: Netzwerk-Tab, Spalte „Größe“).
- [ ] **Nach einem App-Update** (neues APK über das alte) laden alle offenen Handys von selbst neu und zeigen den neuen
      Stand – kein Handy behält alten Code (Build-Abgleich + ETag).
- [ ] Ein älteres Handy oder alter Browser: bekommt es eine verständliche Meldung statt ewig „Verbinde …“?
- [ ] Einstellungen → „Lizenzen“ (öffnet einen neuen Tab) → „Zurück zur Arena“: Der Lizenz-Tab schließt sich (bzw. zeigt
      den Hinweis „Läuft die Arena noch in einem anderen Tab? …“), der Arena-Tab bleibt verbunden – kein „Die Arena ist in
      einem anderen Tab offen“. Auf iPhone (Safari) und Android (Chrome) prüfen.
- [ ] Emoji-Orakel mit wackligem WLAN (z. B. kurz Flugmodus, während das erste Rätsel lädt): Kommen beim nächsten Rätsel
      die Twemoji-Grafiken doch noch, oder bleibt es bis zum Neuladen bei System-Emoji? Auf einem alten Android-Handy
      (Chrome < 100) und einem iPhone mit iOS 15 prüfen.

## 3. Fernseher über einen langen Abend

- [ ] **Abschaltung ohne Fernbedienung:** Viele TVs schalten nach einigen Stunden ohne Tastendruck ab (Energiesparen).
      `FLAG_KEEP_SCREEN_ON` hilft dagegen vermutlich nicht. 4 Stunden laufen lassen, nur mit Handys bedienen. Wenn der TV
      abschaltet: Einstellung notieren, die es verhindert (für „Wenn’s hakt“ im README).
- [ ] **Bildschirmschoner/Ambient-Modus** springt trotz `KEEP_SCREEN_ON` an? (Lobby 30 min ohne Eingabe stehen lassen.)
- [ ] **Standby und Aufwachen:** TV per Fernbedienung aus- und wieder einschalten: Server läuft wieder, WLAN da, QR-Code
      richtig, Handys verbinden sich neu, Plätze und Punkte sind noch da.
- [ ] **Ton ohne Tastendruck:** Musik und Effekte starten nach dem App-Start ohne Klick (`mediaPlaybackRequiresUserGesture=false`).
- [ ] **Grafikstufen:** Greifen sie? Startstufe 0; heruntergestuft wird erst im laufenden Action-Spiel (Haubenalarm,
      Korkenknall, Minigolf, `docs/tv-performance.md`). Debug-Anzeige: Stufe und Bildrate je Spiel notieren; ruckeln
      Lobby, Feuerwerk oder Rundenspiele (dort wird nicht gemessen)? Alle bisherigen Messwerte stammen aus gedrosseltem
      Headless-Chromium.
- [ ] **Minigolf in 3D:** Zeigt der TV die Bahnen in 3D (sonst: Hinweis „weiter in 2D“ in der Konsole)? Bildrate auf Rodelbahn,
      Hängebrücke und Fasslager notieren, dazu die Wartezeit beim ersten Start und beim Bahnwechsel. Laufen Regel-, Zähl- und
      Ansagekarte sowie die Musik dabei ohne Hänger, und startet die Bedenkzeit erst mit sichtbarer Bahn? Sind Ball, Loch
      und Pfeil aus 3 m klar zu sehen? Rollgeräusch: auf Rasen, Eis, Schnee und Holz verschieden, deutlich leiser als die
      Musik, und weg, sobald der Ball liegt? Nach 18 Bahnen und zurück in der Lobby: läuft alles flüssig weiter?
- [ ] **Korkenknall in 3D:** Steht die Bühne schon im Countdown in 3D? Bildrate zu viert im Schluss-Sprint und beim Böller
  (`?debug=1`): Bleibt sie bei 60, und bleibt es bei „fast hoch“? Hängt das Bild beim ersten Treffer, beim ersten Böller oder
  beim Übergang zum Podest? Kulisse mit und ohne Silvester ansehen: Heben sich alle Ziele klar ab, auch Böller vor den Häusern?
- [ ] **Bleigießen in 3D:** Läuft der Guss flüssig, auch bei der ersten Figur? Erscheint sie dort schon in 3D? Bildrate beim
      Deuten notieren (Figur schwenkt). Ist die Schrift aus 3 m gut lesbar, sehen Figur am TV und am Handy gleich aus?
- [ ] **50 Hz:** TV-Ausgang auf 50 Hz stellen (falls einstellbar) – laufen Animationen und Grafikstufen weiter vernünftig?
- [ ] **Ethernet statt WLAN:** TV per Kabel, Handys im WLAN desselben Routers – QR-Code zeigt die Kabel-Adresse, alles verbindet.
- [ ] **Lange Laufzeit:** 15 Spiele / 3 Stunden mit Musik: wird der TV langsamer, stürzt die WebView ab
      (Debug-Anzeige: Fehlerprotokoll)?
- [ ] **WebView-Update während des Abends** (Play Store aktualisiert „Android System WebView“): Vermutung – Android beendet
      die App. Danach: Plätze und Punkte da, das laufende Spiel nicht. Bestätigen.

## 4. Port belegt und Sicherung

Nur mit einer zweiten App prüfbar, die Port 8080 belegt (z. B. Kodi mit aktivierter Weboberfläche auf 8080, oder eine
Dateiserver-App).

- [ ] Arena starten, einen Abend mit 2 Handys anfangen (Punkte, eigener Begriff, WLAN-Code), Arena beenden.
- [ ] Andere App auf 8080 starten, Arena neu öffnen: Lobby zeigt den bleibenden Zettel „Port 8080 ist belegt … Euer Stand
      ist gesichert“; QR-Code zeigt den neuen Port; Plätze, Punkte, eigener Begriff, WLAN-Code und Einstellungen sind da.
- [ ] Auf dem neuen Port weiterspielen (Punkte ändern), Arena beenden, die andere App beenden, Arena wieder öffnen (8080):
      Es gilt der **neuere** Stand vom Ausweich-Port, nicht der alte von 8080.
- [ ] Mitten im Spiel auf dem Ausweich-Port jemanden aussetzen lassen bzw. die Leitung abgeben, **sofort** per Zurück →
      „Beenden“ schließen (innerhalb von 30 s), andere App beenden, Arena auf 8080 öffnen: „setzt aus“ und Leitung sind so wie
      vor dem Beenden (die App sichert vor dem Stoppen des Servers).
- [ ] Die Sicherung liegt in `files/tv-backup.json` der App (`adb shell run-as` geht nur mit Debug-Build).
- [ ] Alle fünf Ports (8080, 8081, 8090, 8888, 9080) belegt (geht praktisch nur mit eigener Test-App): Der Fernseher
      zeigt „Die Arena konnte nicht starten – …“ mit Abhilfe, **keine** fremde Seite; nach Freigabe eines Ports startet die
      Arena binnen etwa 10 s von selbst.
- [ ] Dabei Home drücken: Im Hintergrund keine Startversuche (`adb logcat`, alle 10 s darf nichts mehr kommen). Arena wieder
      öffnen: Die Versuche laufen weiter, nach Freigabe eines Ports startet sie.

## 5. Hintergrund-Dienst

- [ ] Home drücken, Arena im Hintergrund lassen, Handy bleibt verbunden: Benachrichtigung „Silvester-Arena läuft“ bleibt,
      Handys bleiben verbunden.
- [ ] Leitung setzt aus, Handy der Leitung wird gesperrt, ein Gast tippt „Spielleitung übernehmen?“ (Zeile sagt
      „… setzt aus – du vertrittst sofort“): Gast vertritt. TV per Zurück → „Beenden“ schließen und neu öffnen: Nach dem
      Wiederverbinden vertritt derselbe Gast (nicht der erste Platz); Leitung entsperrt, tippt „Bin wieder da“ → Menü zurück.
- [ ] Selbstabschaltung (6 Stunden im Hintergrund ohne Handy): Zum Prüfen `IdlePolicy.IDLE_MS` in einem Debug-Build
      vorübergehend auf wenige Minuten setzen. Nach Ablauf verschwindet die Benachrichtigung; beim Öffnen startet die
      Arena normal (ggf. auf neuem Port, siehe 4.).

## 6. Mitternacht

- [ ] `tv/?silvester=75` geht in der App nicht (keine Adresszeile) – stattdessen TV-Uhr auf 23:58 stellen (falls möglich)
      oder am Rechner mit Dev-Server prüfen. Countdown, Feuerwerk, Raketen von den Handys, Vibration (Android).
