# Entwicklung

Alles für alle, die am Code schrauben wollen. Zurück zum [README](../README.md).

- [Projektaufbau](#projektaufbau)
- [Entwickeln ohne Fernseher](#entwickeln-ohne-fernseher)
- [Tipps zum Entwickeln](#tipps-zum-entwickeln)
- [Android-TV-App bauen](#android-tv-app-bauen)
- [Gespeichertes und Sicherung](#gespeichertes-und-sicherung)
- [Ein neues Spiel hinzufügen](#ein-neues-spiel-hinzufügen)

## Projektaufbau

```
web/                 Gesamte Oberfläche + Spiellogik (HTML/JS, kein Build-Schritt)
  tv/                TV-Seite: Lobby, Abendwertung, Mitternacht, Sound, Feuerwerk
  phone/             Handy-Controller
  core/room.js       Sitzplätze, Farben, Spielleitung, Abendwertung, Platz-Übernahme
  core/shell.js      GameShell: pausierbare Spieluhr, Timer, Fehlerkapselung, Pause bei fehlenden Spielern
  core/mix.js        Party-Mix (Spielfolge)
  core/vote.js       Abstimmung übers nächste Spiel (Auswahl, Auszählung); TV: tv/vote.js, Handy: phone/vote.js
  core/highlights.js Auszeichnungen („Innere Uhr“, „Meisterdeuter“ …) für Ergebnis und Siegerehrung
  core/reactions.js  Reaktionen (😂 👏 …) und ihre Drossel; TV: tv/reactions.js, Handy: phone/reactions.js
  tv/fame.js         Ruhmeshalle und Solo-Rekorde (Logik, getestet); Speicher und TV-Seite: tv/fame-page.js
  tv/backup.js       Sicherung des TV-Speichers in der App (übersteht Portwechsel)
  core/keepsakes.js  Andenken: Bilder und Sprüche des Abends sammeln und begrenzen; TV: tv/keepsakes.js, Handy: phone/keepsakes.js
  core/used-store.js Wiederholungsschutz (Fragen, Rätsel, Begriffe, Bahnen) über Partien und Abende
  shared/            net.js (WebSocket mit Wiederverbinden, Herzschlag), util.js (Zufall, Vergleich, Mischen),
                     theme.css (Tokens und Bausteine), art.js (Embleme), icons.js (Systemzeichen), fonts/
  tv/stage.js        gemeinsame Kopfleiste aller Spiele (StageHead)
  tv/podium/         Podest in 3D (Ergebnis, Siegerehrung; three.js erst bei Bedarf): host.js Ablauf, Schilder, Rückfall auf 2D ·
                     support.js „geht 3D?“ und Stufen · plan.js Zeitplan und Bewegungen beider Fassungen (reine Rechnung) · view.js Fläche ·
                     scene.js Bühne, Kartons, Figuren, Konfetti · mesh.js Pappe zuschneiden · paint.js Bedrucken ·
                     idle.js kleine Regungen nach der Ehrung
  tv/evening-race.js Zettel „Gesamt heute“: alter Stand, Zeilentausch, Zwischenstände beim Hochzählen (reine Rechnung)
  games/kit/rounds.js   Gerüst für Rundenspiele (Frage → Antworten → Auflösung); Handy-Gegenstück phone/kit.js
  games/<spiel>/     logic.js (reine Regeln, getestet) · tv.js (Anzeige) · phone.js (Handy-Ansichten)
  games/tv-registry.js, phone-registry.js   ← neue Spiele hier eintragen
  games/tiel/        Haubenalarm: diorama.js Baukasten (Perspektive, Pappkanten, Schatten, Landeflächen) ·
                     rooms.js die vier festen Kulissen, einmal beim Start gemalt · scenes.js bewegliche Kulissenteile ·
                     render.js Vögel, Futter, Effekte
  games/golf/physics.js  Minigolf-Physik ohne DOM, feste Schritte (STEP): step() bewegt einen Ball, collideBalls() stößt zwei
  games/golf/logic.js    Züge, Schläge, Wertung; wer im Spiel ist (inPlay), Aufräumen am Zugende (settle) – ein Schlag ohne
                     Berührung muss bitgleich bleiben wie mit einem einzelnen Ball (Differenztest in test/golf-stoss.test.mjs)
  games/golf/render.js  Minigolf in 2D (Rückfall, wenn 3D nicht geht) und gemeinsame Rechnungen (Pfeillänge, Tafel)
  games/golf/3d/     Minigolf in 3D (three.js, nur am TV und erst fürs Spiel geladen): view.js Fläche, Stufen, Schilder ·
                     scene.js Szene und Kamera · field.js Rasen, Zonen, Banden · obstacles.js Hindernisse ·
                     actors.js Bälle, Pfeil, Spur · worlds.js Himmel, Licht, Boden je Welt (Winter/ganzjährig) ·
                     sets.js Kulisse je Bahn · stage.js Bühnenbau dafür (Platzprüfung, Wege, Seen, Lichtschein, Rauch) ·
                     props.js, props-nature/-town/-indoor.js Requisiten ·
                     pool.js Speicherfreigabe · support.js „geht 3D?“ und Grafikstufen
  games/kork/render.js  Korkenknall in 2D (Rückfall) und die Einblendungen beider Fassungen
  games/kork/3d/     Korkenknall in 3D (wie beim Minigolf erst fürs Spiel geladen): view.js Fläche, Aufbau, Stufenwechsel, Schilder ·
                     scene.js Kamera, Licht, Bewegtes · set.js Kulisse · bodies.js Ziele und Flaschen · mesh.js Netze und Schwärme ·
                     print.js Druckbogen · texts.js Einblendungen · support.js „geht 3D?“ und Grafikstufen
  games/blei/3d/     Bleigießen in 3D (wie beim Minigolf erst fürs Spiel geladen): cast.js Kreise der Figur → Klumpen ·
                     scene.js Tisch, Schüssel, Kelle, Teller · looks.js Metall und Texturen · view.js Kamera und Ablauf ·
                     support.js „geht 3D?“; die 2D-Figur (shape.js) bleibt für Handys und als Rückfall
  vendor/            Fremdes, unverändert: three.module.min.js, qrcode.js, puzzle-art.js (Auszug)
  dev/courses.html   Vorschau aller Minigolf-Bahnen (fürs Level-Design)
  dev/styleguide.html Styleguide (Tokens, Bausteine, Embleme, Kopfleiste, Handy-Bausteine)
server/dev-server.mjs  Entwicklungs-Server (gleiches Protokoll wie die App)
android-tv/          Kotlin-App: eingebauter Ktor-Server + Vollbild-WebView
test/                node:test – Spiellogik, Physik, Bahnen-Lösbarkeit, Countdown, Inhalte
scripts/readme-shots.mjs  inszenierte README-Screenshots (npm run shots) → docs/screenshots/
scripts/release-check.mjs Prüfung vor einem Release (npm run release-check [-- <apk>])
docs/geraete-test.md      Checkliste für die Abnahme auf echtem TV und echten Handys
docs/tv-performance.md    TV-Grafikleistung: Messweg und Grafikstufen
web/licenses.html    Lizenzen (Schriften, Twemoji, qrcode, three.js, Ktor/Kotlin/AndroidX)
e2e/                 Browser-Tests (Playwright + Chromium): TV und mehrere Handys, inkl. Chaos-Szenarien
PROTOCOL.md          Netzwerkprotokoll TV ⇄ Server ⇄ Handy
```

## Entwickeln ohne Fernseher

Voraussetzung: Node.js ≥ 20.

```bash
npm install
npm run dev     # TV: http://localhost:8080/tv/   Handy: http://<LAN-IP>:8080/
npm test        # Unit-Tests (node:test) inkl. Lint
npm run lint    # ESLint, nur Korrektheitsregeln (läuft auch in npm test und release-check)
npm run e2e     # Browser-Tests; Chromium-Pfad per CHROMIUM=… (Standard /usr/bin/chromium), Screenshots in e2e/shots/
E2E_GL=1 CHROMIUM=… node --test e2e/golf.e2e.mjs   # Minigolf in 3D prüfen (Chromium mit WebGL, z. B. das von Playwright)
E2E_GL=1 CHROMIUM=… node --test e2e/kork-3d.e2e.mjs   # Korkenknall in 3D, ebenso e2e/kork.e2e.mjs
CHROMIUM=… node scripts/kork-spikes.mjs --ab <commit>   # Ruckler in Korkenknall: alter gegen neuen Stand
E2E_GL=1 CHROMIUM=… node --test e2e/blei*.e2e.mjs  # dasselbe fürs Bleigießen
npm run shots   # README-Screenshots neu erzeugen → docs/screenshots/
node e2e/chaos-explore.mjs all 5 1,2,4 alle   # Störungsläufe mit vielen Seeds (Fehlersuche, nicht in der Suite)
npm run soak    # Dauerlauf: 24 Spiele mit 4 Bot-Handys, misst Speicher/Knoten/Timer je Spiel (~15 min, nicht in der Suite)
```

- **Lint:** `npm run lint` prüft mit ESLint (`eslint.config.mjs`) alle Module auf undefinierte Namen, vergessene oder ungenutzte Importe, doppelte Schlüssel und toten Code – auch die, die kein Unit-Test lädt. Stilregeln gibt es bewusst keine; Einrückung, Zeilenende und Zeichensatz hält `.editorconfig` fest.
- **Temp-Daten:** Tests und Skripte legen Temporäres nur unter `<System-Temp>/silvester-arena/` ab (z. B. `/tmp/silvester-arena/`, Helfer `e2e/tmp.mjs`), auch die Chromium-Profile der Browser-Tests. Jeder Lauf löscht seine Ordner selbst – auch bei Fehlern und Abbruch (Strg+C, SIGTERM). Was bewusst liegen bleibt (`audio-report.mjs --wav`, `SHOTS_OUT=tmp npm run shots`, `ARENA_WAV=1` beim Musik-Test), nennt die Ausgabe; solche Reste und die abgestürzter Läufe räumen `npm run e2e`, `soak`, `shots` und die Report-Skripte beim Start weg, sobald sie älter als 6 Stunden sind.
- **Kompatibilität:** Den Start-Check, der zu alte Browser mit einem Hinweis statt einer leeren Seite abfängt, machen `web/tv/index.html` und `web/phone/index.html`. `test/compat-guard.test.mjs` hält zu neue APIs und Selektoren aus `web/` heraus (Untergrenzen: WebView 88, iOS 15, Chrome 88).

## Tipps zum Entwickeln

- Mehrere „Handys“ simulieren: Handy-URL in verschiedenen Browserprofilen / Inkognito-Fenstern öffnen.
- Mitternacht testen: `http://localhost:8080/tv/?silvester=75` → Jahreswechsel in 75 Sekunden (zusätzlich `&final=5&celebrate=3` verkürzen Countdown-Overlay und Feuerwerk auf Sekunden). Das gilt ab dem Laden der Seite; zur Laufzeit probt *Einstellungen → Mitternacht proben* (`MidnightClock.rehearse()`), ohne die echte Uhr anzufassen.
- Bahnen ansehen: `http://localhost:8080/dev/courses.html`
- Silvester-Look erzwingen: `http://localhost:8080/tv/?season=on` (bzw. `?season=off` für Ganzjahr).
- Styleguide: `http://localhost:8080/dev/styleguide.html` zeigt Farben, Schriftstufen, Bausteine, Embleme, Systemzeichen und – live aus dem Spielcode – Kopfleiste, Spielerrampe und Handy-Bausteine (`web/dev/blocks.html`), umschaltbar zwischen Ganzjahr, Silvester (`?season=on`) und Sparmodus.
- Debug-Anzeige im Browser: `http://localhost:8080/tv/?debug=1`.

## Android-TV-App bauen

Die App kopiert beim Build automatisch `web/` in ihre Assets und startet beim Öffnen einen Server auf Port 8080 (ist der belegt: 8081, 8090, 8888 oder 9080 – der QR-Code zeigt immer die richtige Adresse).

**Mit Android Studio:** Ordner `android-tv/` öffnen → *Build › Build APK(s)*.

**Kommandozeile** (JDK 17+ und Android SDK mit Platform 35):

```bash
cd android-tv
./gradlew assembleRelease     # → app/build/outputs/apk/release/app-release.apk
```

Das Release-APK wird mit dem Schlüssel aus `android-tv/keystore.properties` signiert (Datei und Keystore liegen nicht im Repo). Fehlen sie, **bricht der Release-Build ab** – ein mit einem anderen Schlüssel signiertes APK ließe sich nicht über eine vorhandene Installation spielen. Debug-Builds (`assembleDebug`) gehen immer.

**Vor einem Release:** `npm run release-check` prüft, dass `package.json` und `versionName` übereinstimmen, der `versionCode` gegenüber dem letzten Tag gestiegen ist, der Tag `v<version>` frei ist und der Release-Schlüssel da ist. Mit dem fertigen APK (`npm run release-check -- silvester-arena-<version>.apk`) prüft es zusätzlich Dateiname, Version im APK und den Signatur-Fingerabdruck (per `apksigner` aus `ANDROID_HOME` bzw. `sdk.dir` in `android-tv/local.properties`). Vor der Abnahme auf echten Geräten: [`geraete-test.md`](geraete-test.md).

**Aufs TV bringen:** siehe [Installieren](../README.md#installieren).

**Lizenzen** der mitgelieferten Schriften, Grafiken und Bibliotheken: `http://<TV-IP>:<port>/licenses.html` (Datei [`web/licenses.html`](../web/licenses.html)), am Handy verlinkt unten im Einstellungen-Blatt neben der Version.

## Gespeichertes und Sicherung

Die TV-Seite hält Ruhmeshalle, Abend (samt „Sprüchen des Abends“; die Bilder der Galerie nicht), eigene Begriffe, „schon gespielt“-Listen, WLAN-Code und Einstellungen im `localStorage` der WebView – der hängt an der Adresse samt Port. Damit ein Ausweichen auf einen anderen Port (oder gelöschte WebView-Daten) nichts kostet, spiegelt `web/tv/backup.js` diese Schlüssel gedrosselt über eine kleine Brücke (`ArenaBackup`: nur `load()`/`save(json)`, `BackupStore.kt`) in eine Datei der App und stellt sie beim Start wieder her, wenn der Speicher leer oder die Sicherung neuer ist.

Die WebView lädt nur Inhalte vom eigenen Server – und nur, solange der wirklich läuft: Startet er nicht (alle Ports belegt), zeigt der Fernseher „Die Arena konnte nicht starten …“ samt Abhilfe statt einer fremden Seite auf dem Port. Fremde Seiten erreichen die Brücke so nicht. Im Browser/Dev-Server gibt es keine Brücke – dort bleibt alles wie gehabt.

## Ein neues Spiel hinzufügen

**Rundenspiel** (Frage → alle antworten → Auflösung): von `RoundGame` in `web/games/kit/rounds.js` erben und die Handy-Ansichten aus `web/phone/kit.js` nutzen (Töne im Takt der Auflösung: `cues`; Überspringen zeigt erst das Endbild: `staged` – beides im Kopf der Datei erklärt) – Vorbild ist `web/games/estimate/` (ca. 100 Zeilen). Optional in `web/core/mix.js` kurze Party-Mix-Einstellungen (`MIX_OPTIONS`, für „Kurz“ `MIX_SHORT`) und einen Kurznamen für die Mix-Chips (`MIX_LABELS`) eintragen. Für die Spielkarte `kind` (Spielart) und `duration` (Angabe für „ca. 8 Min“, siehe `web/core/game-meta.js`) in die Spieldefinition schreiben.

**Eigenes Spiel:**

1. `web/games/<id>/logic.js` – Regeln als reine Klasse (ohne DOM), Tests in `test/`.
2. `web/games/<id>/tv.js` – exportiert `{ id, title, blurb, minPlayers, maxPlayers, options, create(ctx) }`; Emblem in `web/shared/art.js` (`badge(id)`), Akzentfarbe `--g-<id>` in `web/shared/theme.css`. Action-Spiele bauen die Kopfleiste mit `stageHeadHtml()`/`StageHead` aus `web/tv/stage.js`, Stile in `web/games/<id>/tv.css`; die Instanz bekommt Handy-Nachrichten über `onMessage(id, msg)` und schickt Handy-Ansichten mit `ctx.send(id, { type: 'view', view: '<id>.<ansicht>', … })`. Am Ende `ctx.finish([{ id, place, scoreLabel }])`. Details: Kommentar in `web/games/tv-registry.js`.
3. `web/games/<id>/phone.js` – `views` je Ansicht: `(el, data, api) → { update?, event?, destroy? }`.
4. In `tv-registry.js` und `phone-registry.js` eintragen.
