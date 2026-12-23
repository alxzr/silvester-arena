# 🎆 Silvester-Arena

Partyspiele für **Android TV**, gesteuert per **Handy-Browser** im selben WLAN – zwölf Spiele plus Party-Mix für 1–4 Leute, keine App auf den Handys nötig.

<img src="docs/screenshots/tv-lobby.jpg" alt="TV-Lobby mit QR-Code und vier Spielern" width="100%">

<p>
<img src="docs/screenshots/tv-golf.jpg" alt="Neujahrs-Minigolf" width="32%">
<img src="docs/screenshots/tv-slk-reveal.jpg" alt="Stadt, Land, Knall: Antwortkarten mit Stempeln" width="32%">
<img src="docs/screenshots/tv-finale.jpg" alt="Siegerehrung mit Podest" width="32%">
</p>

## English summary

Silvester-Arena is a party game collection for **Android TV**.
The TV app is the server: it runs a small web server on the TV, and players join by scanning a **QR code** with their phones in the same Wi-Fi – no phone app, no account, no internet needed.
It has twelve games for 1–4 players (mini golf, a cockatiel platformer, cork shooting, drawing and guessing, estimation, emoji riddles, bluffing, confessions, voting, a timing game, lead pouring and a Scattergories-style word game) plus a party mix with an award ceremony and an optional New Year’s Eve countdown.
To install, download the APK from the [Releases](https://github.com/alxzr/silvester-arena/releases) page and sideload it on the TV (see [Installieren](#installieren)).
Please note: the user interface and all documentation are in German.
The code is MIT-licensed, see [Lizenz](#lizenz).

## Die Spiele

| Spiel | Worum geht’s | Spieler | Steuerung am Handy |
|---|---|---|---|
| ⛳ **Neujahrs-Minigolf** | 24 Bahnen in sechs Welten, mit Eis, Portalen, Wind und Förderbändern | 1–4, abwechselnd | Ziehen und loslassen |
| 🐦 **Haubenalarm** | Nymphensittiche jagen Hirse, danach das Pfeif-Finale | 1–4, gleichzeitig | ◀ ▶ und HÜPF |
| 🍾 **Korkenknall** | Sektkorken auf Ballons, Sterne und Gläser schießen, Böllern ausweichen | 1–4, gleichzeitig | Schleuder ziehen |
| 🎨 **Malen & Raten** | Einer malt, alle raten – über 600 Begriffe plus eigene | 2–4 | Malen bzw. tippen |
| 🎯 **Schätzeisen** | Wie hoch, wie weit, wie viele? Über 270 Schätzfragen | 1–4 | Zahl eintippen |
| 🔮 **Emoji-Orakel** | Über 400 Rätsel in Emojis, wer zuerst löst, kriegt am meisten | 1–4 | Lösung tippen |
| 🤥 **Flunkerfakten** | Über 300 Behauptungen: wahr oder gelogen – mit Einsatz | 1–4 | WAHR/GELOGEN + Einsatz |
| 🤚 **Hand aufs Herz** | Geheim beichten und tippen, wie viele Ja sagen | 3–4 | Ja/Nein + Tipp |
| 👉 **Wer von uns …?** | Geheim auf die Person zeigen, die am ehesten … | 3–4 | Antippen |
| ⏱️ **Zeitgefühl** | Unsichtbare Stoppuhr genau bei der Zielzeit stoppen | 1–4 | Start/Stopp |
| 🥄 **Bleigießen** | Die gegossene Figur deuten, anonym die beste Deutung wählen | 2–4 | Tippen, abstimmen |
| 🧨 **Stadt, Land, Knall** | Stadt-Land-Fluss mit schrägen Kategorien und Knall | 2–4, gleichzeitig | Drei Antworten, bewerten |
| 🎉 **Party-Mix** | 3/5/7 kurze Spiele am Stück, dann die große Siegerehrung | 1–4 | – |

Dazu: **Abendwertung** über alle Spiele, **Ruhmeshalle** mit Rekorden, **Andenken** (Bilder und Sprüche des Abends fürs Handy) und der **Mitternachts-Countdown** mit Feuerwerk. Außerhalb der Silvester-Tage heißt die App „Party-Arena“ und läuft ohne Silvester-Deko.
Regeln, Wertung und alle Abläufe im Detail: **[docs/spiele.md](docs/spiele.md)**.

## Installieren

Die App ist ein einzelnes APK für den Fernseher; die Handys brauchen nichts außer dem Browser.

1. **APK holen:** Auf der [Releases-Seite](https://github.com/alxzr/silvester-arena/releases) liegt zu jeder Version `silvester-arena-<version>.apk`. Oder selbst bauen, siehe [Entwicklung](docs/entwicklung.md#android-tv-app-bauen).
2. **Aufs TV bringen** – Android TV hat keinen richtigen Browser-Download, daher einer dieser Wege:
   - **„Downloader“-App** am TV: den Link zum APK von der Releases-Seite eingeben.
   - **USB-Stick:** APK auf den Stick kopieren, am TV mit einem Dateimanager (z. B. „File Commander“, „X-plore“) öffnen.
   - **Übers WLAN vom Rechner:** Im Ordner mit dem APK `python3 -m http.server 8000` starten und am TV im „Downloader“ `http://<Rechner-IP>:8000/` öffnen.
   - **„Send Files to TV“** (App auf Handy und TV) schickt das APK im WLAN rüber.
   - **adb:** In den TV-Einstellungen unter *Info* (je nach Gerät *Geräteeinstellungen › Info* oder *System › Info*) 7× auf *Build* klicken, dann unter *Entwickleroptionen* *USB-Debugging* bzw. *Netzwerk-Debugging* einschalten; `adb connect <TV-IP>:5555 && adb install -r silvester-arena-<version>.apk`.
3. **Unbekannte Quellen:** Seit Android 8 fragt der TV beim ersten Mal, ob die App, die das APK öffnet (Dateimanager, Downloader …), Apps installieren darf – einmal erlauben (meist *Einstellungen › Apps › Sicherheit & Einschränkungen › Unbekannte Quellen*; der Pfad heißt je nach Hersteller etwas anders).
4. Die Arena erscheint in der App-Reihe des TV-Startbildschirms (ggf. über *Apps* zu den Favoriten hinzufügen).

**Update:** Das neue APK einfach **über die bestehende Installation** installieren. Alle Releases sind mit demselben Schlüssel signiert, deshalb geht das ohne Deinstallieren – Ruhmeshalle, Abendpunkte, eigene Begriffe und Einstellungen bleiben erhalten. **Nicht vorher deinstallieren:** Das löscht alles Gespeicherte. Meldet der TV „App nicht installiert“ (Signatur passt nicht), ist das APK mit einem anderen Schlüssel gebaut – dann nicht deinstallieren, sondern ein richtig signiertes APK besorgen (`npm run release-check -- <apk>` prüft das).

## Voraussetzungen

- **Fernseher:** Android TV / Google TV ab **Android 8.0** (`minSdk 26`) mit „Android System WebView“ bzw. Chrome ab **Version 88**. Die TV-Seite prüft das beim Start und zeigt sonst einen Hinweis zum Aktualisieren statt einer leeren Seite. Faustregel: WebView im Play Store aktuell halten.
- **Handys:** ein Browser ab **iOS 15** (Safari) bzw. **Chrome 88** (auch Firefox, Samsung Internet). Ist er zu alt, sagt das die Seite beim Start. Keine App, keine Anmeldung, kein Internet nötig.
- **Netz:** TV und Handys im **selben WLAN** (bzw. TV per Kabel am selben Router), private Adressen (192.168.x.x, 10.x.x.x, 172.16–31.x.x). Die Arena nimmt Port 8080, ist der belegt 8081, 8090, 8888 oder 9080.

## So wird gespielt

1. App auf dem Fernseher starten.
2. Handys ins **gleiche WLAN** (kein Gäste-WLAN mit „Client-Isolation“!) und den QR-Code scannen.
3. Wer zuerst beitritt, hat die **Spielleitung** (★): Sie wählt Spiel und Optionen, startet einen **Party-Mix** oder lässt per **„Abstimmen lassen“** alle wählen. Übers **Menü** (oben rechts) pausiert sie, überspringt, schaltet den Ton am TV stumm oder gibt die Leitung ab; Gäste können sie mit „Spielleitung übernehmen?“ übernehmen. Einstellungen (Ton, Anzeige, Silvester-Modus) stehen im Blatt mit dem Zahnrad. → [Spielleitung](docs/spiele.md#spielleitung-und-menü), [Abstimmen](docs/spiele.md#abstimmen-lassen)
4. Handy-Akku leer oder Seite neu geladen? Einfach wieder öffnen – du landest auf deinem alten Platz. Neues Handy? Mit demselben Namen beitreten und „Platz übernehmen“. → [Verbindung und Plätze](docs/spiele.md#verbindung-und-plätze)
5. Fällt jemand weg, wird kurz gewartet und dann übersprungen. Mit **„Ich setze aus“** im eigenen Menü pausierst du, ohne die Runde aufzuhalten; **„Abend verlassen“** gibt deinen Platz frei, die Abendpunkte bleiben. Fehlt in einem Rundenspiel nur noch einer, bleiben ihm höchstens 20 s. → [Aussetzen, Gehen, Nachzügler](docs/spiele.md#aussetzen-gehen-nachzügler)
6. **„Abend beenden → Siegerehrung“** im Menü der Leitung führt jederzeit zur großen Ehrung; danach weiterspielen oder neu werten. → [Abend beenden](docs/spiele.md#abend-beenden)
7. **Fernbedienung:** OK = weiter bzw. Pause, Menü-Taste = Ton an/aus. Spinnt das Handy der Leitung, geht es mit der Fernbedienung weiter (Spiel wählen, Party-Mix, Weiter, Überspringen, Beenden). → [Fernbedienung](docs/spiele.md#fernbedienung)
8. Vor dem ersten Spiel jeder Sorte zeigt der TV eine **Regelkarte**; im Spiel zeigt das **„?“** oben am Handy jederzeit die Regeln. → [Regelkarte](docs/spiele.md#regelkarte-und-wiederholungsschutz)
9. Über den Abend wiederholt sich nichts: Fragen, Rätsel, Begriffe und Bahnen werden gemerkt.

In der Lobby sucht sich jeder eine **Figur** aus, baut sich als Mensch oder malt selbst, und trägt **eigene Begriffe** für Malen & Raten ein; unter **„Andenken“** holt sich jeder die Bilder und Sprüche des Abends aufs Handy. → [mehr](docs/spiele.md#avatar-eigene-begriffe-debug-anzeige)

## Wenn’s hakt

| Problem | Lösung |
|---|---|
| Handy öffnet die Seite nicht / „Verbinde …“ hört nicht auf | Handy wirklich im **selben WLAN** wie der TV? **Gäste-WLAN** und Mesh-/Repeater-Netze mit *Client-Isolation* („AP-Isolation“) lassen Geräte nicht miteinander reden – Handy ins Haupt-WLAN oder die Isolation im Router abschalten. |
| Klappt nur bei manchen Handys | **VPN** am Handy aus. **Mobile Daten** kurz aus: Manche Handys springen auf Mobilfunk, wenn das WLAN „kein Internet“ hat („WLAN-Assistent“, „Adaptives WLAN“). Fragt der Browser nach „Unsichere Verbindung“/„Nur HTTPS“: die Arena läuft im Heimnetz bewusst über `http://` – „Trotzdem fortfahren“ wählen bzw. den Nur-HTTPS-Modus für die Seite ausschalten. |
| TV zeigt „TV nicht im WLAN“ | TV mit dem WLAN (oder Kabel) verbinden; der QR-Code erneuert sich von selbst. Ein VPN am TV ausschalten. |
| Hinweis „Port 8080 ist belegt“ in der Lobby | Eine andere App (z. B. Kodi-Weboberfläche, Dateiserver) nutzt 8080. Die Arena läuft dann auf einem anderen Port; einfach neu per QR-Code verbinden (alte Lesezeichen auf `:8080` gehen an dem Abend nicht). Plätze, Punkte, Ruhmeshalle und Einstellungen kommen aus der Sicherung der App mit. |
| TV geht nach ein paar Stunden aus oder zeigt den Bildschirmschoner | Viele Fernseher schalten ohne Fernbedienungs-Eingabe ab („Automatisch ausschalten“, „Ausschalt-Timer“) – die Arena wird ja per Handy bedient. In den TV-Einstellungen abschalten bzw. auf „Nie“ stellen; Bildschirmschoner/Ambient-Modus ebenso. |
| Die Arena war lange im Hintergrund und ist „weg“ | Liegt sie 6 Stunden im Hintergrund, ohne dass ein Handy verbunden ist, beendet sie sich selbst. Einfach wieder öffnen – Plätze und Punkte sind gespeichert. |
| TV bleibt schwarz oder leer | „Android System WebView“ (bzw. Chrome) im Play Store aktualisieren und die App neu starten. |
| Irgendetwas anderes | **Debug-Anzeige**: auf der Fernbedienung 5× Pfeil hoch. Sie zeigt Bildrate, WebView-Version, verbundene Geräte und die letzten Fehler. |

## 📸 Screenshots

Zum Aufklappen – oben der Fernseher, darunter die Handys. Neu erzeugen mit `npm run shots`.

<details><summary><b>🏠 Lobby</b></summary><br>
<img src="docs/screenshots/tv-lobby.jpg" alt="TV-Lobby mit QR-Code und vier Spielern" width="100%">
<p><img src="docs/screenshots/phone-lobby.jpg" alt="Handy der Spielleitung in der Lobby" width="200"> <img src="docs/screenshots/phone-avatar.jpg" alt="Handy: Figur aussuchen" width="200"></p>
</details>
<details><summary><b>⛳ Neujahrs-Minigolf</b></summary><br>
<img src="docs/screenshots/tv-golf.jpg" alt="Minigolf-Bahn mit Zielvorschau" width="100%">
<p><img src="docs/screenshots/phone-golf.jpg" alt="Handy als Zielpad" width="200"></p>
</details>
<details><summary><b>🐦 Haubenalarm</b></summary><br>
<img src="docs/screenshots/tv-tiel.jpg" alt="Sittiche fangen Hirse in der Küche" width="100%">
<img src="docs/screenshots/tv-tiel-finale.jpg" alt="Pfeif-Finale" width="100%">
<p><img src="docs/screenshots/phone-tiel.jpg" alt="Handy-Steuerung mit Pfeilen und HÜPF" width="200"> <img src="docs/screenshots/phone-tiel-finale.jpg" alt="Pfeif-Tasten" width="200"></p>
</details>
<details><summary><b>🍾 Korkenknall</b></summary><br>
<img src="docs/screenshots/tv-kork.jpg" alt="Sektflaschen auf der Dachterrasse, Korken fliegen auf Ballons und Sterne" width="100%">
<p><img src="docs/screenshots/phone-kork.jpg" alt="Handy als Schleuder mit Zielvorschau" width="200"></p>
</details>
<details><summary><b>🎨 Malen & Raten</b></summary><br>
<img src="docs/screenshots/tv-draw.jpg" alt="Zeichnung live auf dem TV" width="100%">
<p><img src="docs/screenshots/phone-draw-canvas.jpg" alt="Zeichenfläche am Handy" width="200"> <img src="docs/screenshots/phone-draw-guess.jpg" alt="Raten am Handy" width="200"></p>
</details>
<details><summary><b>🎯 Schätzeisen</b></summary><br>
<img src="docs/screenshots/tv-estimate.jpg" alt="Auflösung mit Zahlenstrahl" width="100%">
<p><img src="docs/screenshots/phone-estimate-result.jpg" alt="Ergebnis am Handy" width="200"></p>
</details>
<details><summary><b>🔮 Emoji-Orakel</b></summary><br>
<img src="docs/screenshots/tv-emoji.jpg" alt="Emoji-Rätsel auf dem TV" width="100%">
<p><img src="docs/screenshots/phone-emoji.jpg" alt="Raten mit Rückmeldung" width="200"></p>
</details>
<details><summary><b>🤥 Flunkerfakten</b></summary><br>
<img src="docs/screenshots/tv-fib-prompt.jpg" alt="Behauptung mit Lügendetektor" width="100%">
<img src="docs/screenshots/tv-fib.jpg" alt="Auflösung mit Stempel und Einsätzen" width="100%">
<p><img src="docs/screenshots/phone-fib.jpg" alt="WAHR oder GELOGEN mit Einsatz" width="200"> <img src="docs/screenshots/phone-fib-result.jpg" alt="Persönliches Ergebnis" width="200"></p>
</details>
<details><summary><b>🤚 Hand aufs Herz</b></summary><br>
<img src="docs/screenshots/tv-confess.jpg" alt="Auflösung: nur die Anzahl, nie wer" width="100%">
<p><img src="docs/screenshots/phone-confess.jpg" alt="Geheime Antwort und Tipp" width="200"></p>
</details>
<details><summary><b>👉 Wer von uns …?</b></summary><br>
<img src="docs/screenshots/tv-whowould.jpg" alt="Auflösung: Stimm-Klötze stapeln sich zu Sockeln" width="100%">
<p><img src="docs/screenshots/phone-whowould.jpg" alt="Abstimmen am Handy" width="200"></p>
</details>
<details><summary><b>⏱️ Zeitgefühl</b></summary><br>
<img src="docs/screenshots/tv-timing-prompt.jpg" alt="Zielzeit auf dem TV" width="100%">
<img src="docs/screenshots/tv-timing.jpg" alt="Auflösung auf dem Zifferblatt" width="100%">
<p><img src="docs/screenshots/phone-timing.jpg" alt="Stoppuhr am Handy" width="200"></p>
</details>
<details><summary><b>🥄 Bleigießen</b></summary><br>
<img src="docs/screenshots/tv-blei-write.jpg" alt="Gegossene Figur – alle deuten" width="100%">
<img src="docs/screenshots/tv-blei-vote.jpg" alt="Anonyme Abstimmung" width="100%">
<img src="docs/screenshots/tv-blei-reveal.jpg" alt="Auflösung mit Autoren und Königsstimme" width="100%">
<p><img src="docs/screenshots/phone-blei.jpg" alt="Deutung schreiben am Handy" width="200"></p>
</details>
<details><summary><b>🧨 Stadt, Land, Knall</b></summary><br>
<img src="docs/screenshots/tv-slk-write.jpg" alt="Buchstabe und drei Kategorien mit Zündschnur" width="100%">
<img src="docs/screenshots/tv-slk-reveal.jpg" alt="Antwortkarten mit Stempeln und Punkten" width="100%">
<p><img src="docs/screenshots/phone-slk-write.jpg" alt="Drei Antworten tippen" width="200"> <img src="docs/screenshots/phone-slk-judge.jpg" alt="Abstimmen mit Daumen und Lach-Smiley" width="200"></p>
</details>
<details><summary><b>🏆 Ergebnis & Siegerehrung</b></summary><br>
<img src="docs/screenshots/tv-results.jpg" alt="Ergebnis eines Spiels mit Auszeichnung" width="100%">
<img src="docs/screenshots/tv-finale.jpg" alt="Siegerehrung mit Podest" width="100%">
<p><img src="docs/screenshots/phone-results.jpg" alt="Ergebnis am Handy" width="200"> <img src="docs/screenshots/phone-finale.jpg" alt="Siegerehrung am Handy" width="200"></p>
</details>
<details><summary><b>🎆 Mitternacht</b></summary><br>
<img src="docs/screenshots/tv-midnight-countdown.jpg" alt="Countdown auf dem TV" width="100%">
<img src="docs/screenshots/tv-midnight-fireworks.jpg" alt="Feuerwerk um 0:00" width="100%">
<p><img src="docs/screenshots/phone-midnight.jpg" alt="Frohes neues Jahr am Handy" width="200"></p>
</details>

## Für Entwickler

Kein Build-Schritt: Oberfläche und Spiellogik sind reines HTML/JS in `web/`, die Android-App (`android-tv/`, Kotlin) bringt einen Ktor-Server und eine Vollbild-WebView mit. Mit Node.js ≥ 20 geht alles auch ohne Fernseher:

```bash
npm install
npm run dev     # TV: http://localhost:8080/tv/   Handy: http://<LAN-IP>:8080/
npm test        # Unit-Tests inkl. Lint
npm run e2e     # Browser-Tests mit TV und mehreren Handys (Chromium)
```

Projektaufbau, Tests, Android-App bauen, Release-Check und wie ein neues Spiel dazukommt: **[docs/entwicklung.md](docs/entwicklung.md)**. Das Netzwerkprotokoll steht in [PROTOCOL.md](PROTOCOL.md), die Abnahme-Checkliste für echte Geräte in [docs/geraete-test.md](docs/geraete-test.md).

## Bekannte Grenzen

- Mindestens nötig: am TV **Android System WebView 88**, am Handy **iOS 15** bzw. **Chrome 88** (ES-Module, optional chaining, Flex-`gap`, `inset`, `aspect-ratio`; Werte laut MDN-Kompatibilitätsdaten). Beide Seiten prüfen das beim Start. Startet die Seite trotzdem nicht – gezählt ab dem Anfordern von `main.js`, am TV 25 s, am Handy 15 s –, erscheinen der letzte Fehler (oder „lädt noch“) und die Browser-Version; „Neu laden“ ist erst nach 3 s antippbar, und der Hinweis verschwindet von selbst, sobald die Seite doch noch startet.
- Handys und TV müssen sich im WLAN direkt erreichen können (Gäste-WLANs blockieren das oft).
- Über `http://` gibt es keine Wake-Lock-API. Die Handy-Seite spielt deshalb nach dem ersten Tippen ein winziges stummes Video in Schleife (Trick von NoSleep.js), das das Display wach halten soll – auf echten Handys noch zu prüfen. Geht ein Handy trotzdem aus, wartet Minigolf 15 s mit „Handy entsperren!“ auf dem TV.
- Vibration gibt es nur auf Android-Handys.
- Die App hält sich per Vordergrund-Dienst am Leben, wenn am TV kurz „Home“ gedrückt wird (nach 6 Stunden im Hintergrund ohne verbundenes Handy beendet er sich selbst). Wird sie beendet, bleiben Plätze und Abendpunkte erhalten, das laufende Spiel aber nicht.
- Mehr als 4 Plätze gibt es nicht. Ein fünfter Gast sieht „Alle Plätze belegt“ – außer in der Lobby ist ein Platz ohne Punkte seit mindestens 60 s getrennt (der weicht dann), oder er übernimmt einen getrennten Platz samt Punkten (Handywechsel). Die Spielleitung kann getrennte Plätze in Lobby und Ergebnis freigeben.

## Changelog

Was sich wann geändert hat, steht im [CHANGELOG](CHANGELOG.md).

## Lizenz

Der Code steht unter der [MIT-Lizenz](LICENSE). Mitgelieferte Teile behalten ihre eigenen Lizenzen:

- **Schriften** (Bricolage Grotesque, Nunito, Caveat Brush): SIL Open Font License 1.1 – Herkunft und Lizenztext in [`web/shared/fonts/LICENSES.md`](web/shared/fonts/LICENSES.md).
- **Twemoji** (Grafiken im Emoji-Orakel): ein lokaler Auszug aus [Twemoji](https://github.com/jdecked/twemoji) von Twitter und Mitwirkenden, unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), über `@twemoji/svg` 15.0.0 als JavaScript-Tabelle gebündelt.
- **Bibliotheken** (qrcode-generator, Ktor, Kotlin, AndroidX u. a.): siehe [`web/licenses.html`](web/licenses.html) – die Seite ist in der App auch am Handy verlinkt (unten im Einstellungen-Blatt).
