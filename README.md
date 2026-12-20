# 🎆 Silvester-Arena

Party-Spielesammlung für **Android TV**, gesteuert per **Handy-Browser** im selben WLAN – keine App auf den Handys nötig.
1–4 Spieler, zwölf Spiele plus Party-Mix.

| Spiel | Spieler | Steuerung |
|---|---|---|
| ⛳ **Neujahrs-Minigolf** – 24 Bahnen in sechs Welten (vom Schneegarten über den Sektkeller bis zur Feuerwerksfabrik) mit Eis, Schnee, Kamin-Portalen, Glockenpendel, Förderbändern, Wind und Gummi-Fässern; Schwierigkeit wählbar | 1–4, abwechselnd | Auf dem Handy in Schlagrichtung ziehen und loslassen |
| 🐦 **Haubenalarm** – Nymphensittiche hüpfen über Stangen und fangen Körner, Kolbenhirse und Goldhirse; Böller betäuben, wer auf einem Kopf landet, klaut ein Korn. Vier Arenen (Wohnzimmer, Küche, Balkon, Voliere), Power-ups, Staubsauger-Alarm und Computer-Sittiche für Solo-Runden. Danach das **Pfeif-Finale**: Melodien nachtippen, die immer länger werden | 1–4, gleichzeitig | ◀ ▶ laufen, HÜPF springen/flattern; im Finale vier Pfeif-Tasten |
| 🍾 **Korkenknall** – Sektkorken auf Ballons, Sterne, Gläserpyramiden und Glücksschweine schießen; Böller kosten Punkte und lösen eine Ladehemmung aus, schnelle Treffer geben Kombo-Bonus, in den letzten 10 s kommt der Schluss-Sprint | 1–4, gleichzeitig | Am Handy wie eine Schleuder zurückziehen und loslassen |
| 🎨 **Malen & Raten** – einer malt auf dem Handy, die Zeichnung erscheint live auf dem TV | 2–4 | Malen mit dem Finger bzw. Begriff eintippen |
| 🎯 **Schätzeisen** – wie hoch, wie weit, wie viele? Wer am nächsten dran ist, räumt ab (über 240 Fragen) | 1–4 | Zahl eintippen |
| 🔮 **Emoji-Orakel** – Filme, Songs, Sprichwörter & Silvester in Emojis (über 300 Rätsel), wer zuerst löst, kriegt am meisten | 1–4 | Lösung eintippen, beliebig viele Versuche |
| 🤥 **Flunkerfakten** – verblüffende Behauptungen (über 170 Stück): wahr oder gelogen? Vorsichtig (+1) oder sicher (+3/−1) tippen, wer am schnellsten richtig liegt, kriegt +1; der Stempel löst auf und erklärt | 1–4 | WAHR/GELOGEN + Einsatz |
| 🤚 **Hand aufs Herz** – geheim beichten und tippen, wie viele Ja sagen; der TV verrät nur die Summe | 3–4 | Ja/Nein + Tipp |
| 👉 **Wer von uns …?** – alle zeigen geheim auf die Person, die am ehesten …; wer mit der Mehrheit stimmt, punktet | 3–4 | Antippen |
| ⏱️ **Zeitgefühl** – Stoppuhr starten, sie verschwindet, genau bei der Zielzeit stoppen (auch als Countdown „bei 0“) | 1–4 | Start/Stopp-Knopf |
| 🥄 **Bleigießen** – jeder bekommt eine frisch gegossene Figur (jedes Mal anders), alle deuten sie fürs neue Jahr, das Orakel schummelt eine eigene Deutung dazu; dann anonym abstimmen – die Stimme des Figur-Besitzers zählt 3 | 2–4 | Deutung eintippen, antippen |
| 🧨 **Stadt, Land, Knall** – Stadt-Land-Fluss als Party-Variante: die Trommel würfelt einen Buchstaben, dazu eine klassische und zwei schräge Kategorien („Ausrede fürs Fitnessstudio“); wer zuerst alles hat, zündet den Knall – dann bleiben 10 Sekunden. Danach wird abgestimmt („gilt“ / „gilt nicht“), in Party-Kategorien gibt es zusätzlich einen Lacher für die witzigste Antwort | 2–4, gleichzeitig | Drei Antworten tippen, dann bewerten |
| 🎉 **Party-Mix** – 3/5/7 kurze Spiele am Stück (einzelne Spiele per Chip ab- und anwählbar), danach die große **Siegerehrung** mit Podest und Feuerwerk | 1–4 | – |

Dazu: Lobby mit QR-Code, **Abendwertung** über alle Spiele (zu viert Platz 1–4 → 10/6/3/1 Punkte, zu dritt 8/4/1, zu zweit 6/2, allein 3),
**eigene Begriffe** für Malen & Raten und der **Mitternachts-Countdown**: Um 23:59:00 unterbricht das Spiel,
der TV zählt runter, um 0:00 gibt es Feuerwerk (Android-Handys vibrieren). Um 23:50 und 23:57 kommt eine
Vorwarnung, ab 23:55 startet der Party-Mix kein neues Spiel mehr. Nach dem Feuerwerk bleibt das Spiel angehalten
(„Frohes Neues!“), bis die Spielleitung – oder OK auf der Fernbedienung – es fortsetzt.

## 📸 Screenshots

Zum Aufklappen – oben der Fernseher, darunter die Handys. Neu erzeugen mit `npm run shots`.

<details>
<summary><b>🏠 Lobby – QR-Code scannen, Avatar malen, Spiel wählen</b></summary>
<br>

<img src="docs/screenshots/tv-lobby.jpg" alt="TV-Lobby mit QR-Code und vier Spielern" width="100%">

<p><img src="docs/screenshots/phone-lobby.jpg" alt="Handy der Spielleitung in der Lobby" width="200"></p>

</details>
<details>
<summary><b>⛳ Neujahrs-Minigolf</b></summary>
<br>

In Schlagrichtung ziehen und loslassen – der TV zeigt Richtung und Stärke live.

<img src="docs/screenshots/tv-golf.jpg" alt="Minigolf-Bahn mit Zielvorschau" width="100%">

<p><img src="docs/screenshots/phone-golf.jpg" alt="Handy als Zielpad" width="200"></p>

</details>
<details>
<summary><b>🐦 Haubenalarm</b></summary>
<br>

Nymphensittiche im Futterrausch – danach das Pfeif-Finale: Melodie hören und am Handy nachtippen.

<img src="docs/screenshots/tv-tiel.jpg" alt="Sittiche fangen Hirse im Wohnzimmer" width="100%">

<img src="docs/screenshots/tv-tiel-finale.jpg" alt="Pfeif-Finale" width="100%">

<p><img src="docs/screenshots/phone-tiel.jpg" alt="Handy-Steuerung mit Pfeilen und HÜPF" width="200"> <img src="docs/screenshots/phone-tiel-finale.jpg" alt="Pfeif-Tasten" width="200"></p>

</details>
<details>
<summary><b>🍾 Korkenknall</b></summary>
<br>

Alle schießen gleichzeitig: Flasche am Handy zurückziehen, loslassen – Ballons, Sterne und Gläserpyramiden treffen, Böllern ausweichen.

<img src="docs/screenshots/tv-kork.jpg" alt="Sektflaschen auf der Dachterrasse, Korken fliegen auf Ballons und Sterne" width="100%">

<p><img src="docs/screenshots/phone-kork.jpg" alt="Handy als Schleuder mit Zielvorschau" width="200"></p>

</details>
<details>
<summary><b>🎨 Malen & Raten</b></summary>
<br>

<img src="docs/screenshots/tv-draw.jpg" alt="Zeichnung live auf dem TV" width="100%">

<p><img src="docs/screenshots/phone-draw-canvas.jpg" alt="Zeichenfläche am Handy" width="200"> <img src="docs/screenshots/phone-draw-guess.jpg" alt="Raten am Handy" width="200"></p>

</details>
<details>
<summary><b>🎯 Schätzeisen</b></summary>
<br>

<img src="docs/screenshots/tv-estimate.jpg" alt="Auflösung mit Zahlenstrahl" width="100%">

<p><img src="docs/screenshots/phone-estimate-result.jpg" alt="Ergebnis am Handy" width="200"></p>

</details>
<details>
<summary><b>🔮 Emoji-Orakel</b></summary>
<br>

<img src="docs/screenshots/tv-emoji.jpg" alt="Emoji-Rätsel auf dem TV" width="100%">

<p><img src="docs/screenshots/phone-emoji.jpg" alt="Raten mit Rückmeldung" width="200"></p>

</details>
<details>
<summary><b>🤥 Flunkerfakten</b></summary>
<br>

Lügendetektor im Detektivbüro – bei der Auflösung knallt der Stempel auf die Akte.

<img src="docs/screenshots/tv-fib-prompt.jpg" alt="Behauptung mit Lügendetektor" width="100%">
<img src="docs/screenshots/tv-fib.jpg" alt="Auflösung mit Stempel und Einsätzen" width="100%">

<p><img src="docs/screenshots/phone-fib.jpg" alt="WAHR oder GELOGEN mit Einsatz" width="200"> <img src="docs/screenshots/phone-fib-result.jpg" alt="Persönliches Ergebnis" width="200"></p>

</details>
<details>
<summary><b>🤚 Hand aufs Herz</b></summary>
<br>

<img src="docs/screenshots/tv-confess.jpg" alt="Auflösung: nur die Anzahl, nie wer" width="100%">

<p><img src="docs/screenshots/phone-confess.jpg" alt="Geheime Antwort und Tipp" width="200"></p>

</details>
<details>
<summary><b>👉 Wer von uns …?</b></summary>
<br>

<img src="docs/screenshots/tv-whowould.jpg" alt="Auflösung: Stimm-Klötze stapeln sich zu Sockeln" width="100%">

<p><img src="docs/screenshots/phone-whowould.jpg" alt="Abstimmen am Handy" width="200"></p>

</details>
<details>
<summary><b>⏱️ Zeitgefühl</b></summary>
<br>

<img src="docs/screenshots/tv-timing-prompt.jpg" alt="Zielzeit auf dem TV" width="100%">
<img src="docs/screenshots/tv-timing.jpg" alt="Auflösung auf dem Zifferblatt" width="100%">

<p><img src="docs/screenshots/phone-timing.jpg" alt="Stoppuhr am Handy" width="200"></p>

</details>
<details>
<summary><b>🥄 Bleigießen</b></summary>
<br>

<img src="docs/screenshots/tv-blei-write.jpg" alt="Gegossene Figur – alle deuten" width="100%">
<img src="docs/screenshots/tv-blei-vote.jpg" alt="Anonyme Abstimmung" width="100%">
<img src="docs/screenshots/tv-blei-reveal.jpg" alt="Auflösung mit Autoren und Königsstimme" width="100%">

<p><img src="docs/screenshots/phone-blei.jpg" alt="Deutung schreiben am Handy" width="200"></p>

</details>
<details>
<summary><b>🧨 Stadt, Land, Knall</b></summary>
<br>

Schultafel trifft Silvesterknaller – Buchstaben-Trommel, Zündschnur und Stempel GILT / GILT NICHT.

<img src="docs/screenshots/tv-slk-write.jpg" alt="Buchstabe und drei Kategorien mit Zündschnur" width="100%">
<img src="docs/screenshots/tv-slk-reveal.jpg" alt="Antwortkarten mit Stempeln und Punkten" width="100%">

<p><img src="docs/screenshots/phone-slk-write.jpg" alt="Drei Antworten tippen" width="200"> <img src="docs/screenshots/phone-slk-judge.jpg" alt="Abstimmen mit Daumen und Lach-Smiley" width="200"></p>

</details>
<details>
<summary><b>🏆 Ergebnis & Siegerehrung</b></summary>
<br>

<img src="docs/screenshots/tv-results.jpg" alt="Ergebnis eines Spiels mit Auszeichnung" width="100%">
<img src="docs/screenshots/tv-finale.jpg" alt="Siegerehrung mit Podest" width="100%">

<p><img src="docs/screenshots/phone-results.jpg" alt="Ergebnis am Handy" width="200"> <img src="docs/screenshots/phone-finale.jpg" alt="Siegerehrung am Handy" width="200"></p>

</details>
<details>
<summary><b>🎆 Mitternacht</b></summary>
<br>

<img src="docs/screenshots/tv-midnight-countdown.jpg" alt="Countdown auf dem TV" width="100%">
<img src="docs/screenshots/tv-midnight-fireworks.jpg" alt="Feuerwerk um 0:00" width="100%">

<p><img src="docs/screenshots/phone-midnight.jpg" alt="Frohes neues Jahr am Handy" width="200"></p>

</details>

## Spielauswahl und Anzeige

Die Spielleitung öffnet am Handy eine der zwölf illustrierten Kacheln. Der Fernseher hebt das Spiel hervor. Erst „Los geht’s!“ startet die Runde. Über **Einstellungen** (Knopf mit Zahnrad in der Lobby oder im Menü oben rechts) öffnet sie ein Blatt mit Ton, Anzeige, Silvester-Modus und Abend-Aktionen; der Fernseher merkt sich alles.

- **Effekte reduzieren** schaltet unter anderem das Hintergrundfeuerwerk, den Schneefall beim Minigolf und einige Daueranimationen ab.
- **🎆 Silvester-Modus** steht auf *Automatisch* (26.12. bis 1.1.), lässt sich aber fest auf *An* oder *Aus* stellen. *An*: „Silvester-Arena“ mit Lichterkette, Tage-bis-Neujahr-Anzeige, Partyhüten, Silvester-Fragen und Mitternachts-Countdown. *Aus*: neutrale „Party-Arena“ ohne Silvester-Deko und Countdown – Spiele laufen auch um Mitternacht ungestört weiter.
- **TV bei Inaktivität dimmen** dunkelt Lobby, Spielergebnis und Siegerehrung nach zwei Minuten ohne Eingabe ab. Eine Taste der Fernbedienung oder eine Aktion am Handy weckt die Anzeige. Spiel und Mitternacht bleiben hell.

### Aussehen: „Bastelparty“

Alles sieht aus wie auf einem Tisch gebastelt: dunkler Tisch mit feinem Punktraster, darauf **Papierkarten mit
Tintenrand**, Klebeband, Stempel und Sticker. Schatten sind **hart** (versetzte Tintenfläche), es gibt keine
Verläufe, kein Leuchten, keine Glas- oder Weichzeichner-Effekte; bewegt wird nur per `transform`/`opacity`.
Jedes Spiel hat ein gezeichnetes **Emblem** und eine Akzentfarbe, Spieler erkennt man an Farbe und Avatar
(Namen auf Papier stehen in Tinte mit Farbstrich darunter).

- **Fernseher:** Jedes der zwölf Spiele hat dieselbe **Kopfleiste** (88 px): links Emblem, Titel, Runde und Uhrzeit,
  in der Mitte die Zeit-Kapsel und – bei Minigolf & Co. – die Ansage („Ben ist dran · Schlag 2“), rechts die vier
  Spielerplätze mit Punkten und Krone für die Führung. Darunter liegt die Bühne (1920 × 992). Rundenspiele haben
  unten die **Spielerrampe** mit „überlegt / abgegeben“ und den Punkte-Münzen der Auflösung.
- **Handy:** Papierkarten auf dem dunklen Tisch, große Tippflächen (mindestens 44 px), Reaktionsleiste unten.
- **Ganzjahr und Silvester:** Außerhalb der Silvester-Tage heißt die App „Party-Arena“ und zeigt keinerlei Winter-
  oder Feuerwerksdeko. Im **Silvester-Modus** kommen Lichterkette, Goldfolie statt Klebeband-Gelb, Partyhüte,
  Schnee beim Minigolf und der Mitternachts-Countdown dazu (*Einstellungen → Silvester-Modus*, siehe oben).
- **Effekte reduzieren** (Sparmodus) schaltet Daueranimationen, Partikel und Hintergrundfeuerwerk ab.
- **Schriften:** Bricolage Grotesque (Überschriften, Zahlen), Nunito (Text) und Caveat Brush (Handschrift) – alle
  unter der SIL Open Font License 1.1, offline mitgeliefert. Herkunft und Lizenztext: `web/shared/fonts/LICENSES.md`.
- **Styleguide:** `http://localhost:8080/dev/styleguide.html` (Dev-Server) zeigt Farben, Schriftstufen, Bausteine,
  Embleme, Systemzeichen und – live aus dem Spielcode – Kopfleiste, Spielerrampe und Handy-Bausteine
  (`web/dev/blocks.html`), umschaltbar zwischen Ganzjahr, Silvester und Sparmodus.

### Musik und Ton

Der Fernseher erzeugt Musik und Effekte selbst (WebAudio, keine Audiodateien, läuft offline). Je nach Lage spielt ein eigenes Stück: Lobby, Regelkarte, Rätseln, Action, Minigolf-Groove, Endspurt, Ergebnis-Tusch, Siegerehrung und Mitternacht; in der Pause wird die Musik leiser. Die Spielleitung stellt im Blatt **Einstellungen** **Musik** (*Aus*, *Leise*, *Normal*) und **Soundeffekte** (an/aus) ein; der Fernseher merkt sich beides. Im Spiel schaltet „Menü → Ton“ oder die Menü-Taste der Fernbedienung alles stumm – bis zum nächsten Neustart; solange zeigt der Fernseher ein durchgestrichenes Lautsprecher-Zeichen neben der Uhr.

In der Lobby öffnet die Spielleitung die **Galerie des Abends** mit den letzten 24 aufgelösten Zeichnungen. Sie bleiben im Arbeitsspeicher des Fernsehers, bis die Abendwertung zurückgesetzt oder die TV-Seite neu geladen wird. Beim Bleigießen lässt sich die Figur auf dem Handy durch seitliches Wischen drehen. Während des Neujahrsfeuerwerks kann jeder mit dem eigenen Handy eine Rakete in seiner Farbe starten.

**Reaktionen:** Über die schmale Leiste unten am Handy schickt jeder jederzeit 😂 👏 😱 🔥 💩 🥂 – am Fernseher steigt das Emoji als Blase in der eigenen Farbe auf (höchstens eine je 0,7 s, bei Dauerfeuer kurz Pause; abschaltbar unter *Anzeige → Reaktionen am TV*). Wer gerade zeichnet, zielt, steuert oder antwortet, sieht die Leiste nicht. Die **Ruhmeshalle** (Knopf mit Pokal in der Lobby der Spielleitung) zeigt über alle Abende Siege, Spiele, Abende, Party-Mix-Siege, Orden je Name und Rekorde je Spiel; zurücksetzen lässt sie sich im Einstellungsblatt.

Das Emoji-Orakel verwendet einen lokalen Auszug aus [Twemoji](https://github.com/jdecked/twemoji) von Twitter und Mitwirkenden, bereitgestellt unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) über `@twemoji/svg` 15.0.0. Die SVGs sind als JavaScript-Tabelle gebündelt.

## So wird gespielt

1. App auf dem Fernseher starten.
2. Handys ins **gleiche WLAN** (kein Gäste-WLAN mit „Client-Isolation“!) und den QR-Code scannen.
3. Wer zuerst beitritt, hat die **Spielleitung** (★) und wählt auf dem Handy Spiel und Optionen – oder startet
   einen **Party-Mix**. Über das **Menü** (oben rechts) kann sie pausieren, einen Zug überspringen, den Ton am TV stummschalten
   oder das Spiel beenden. In der Lobby kann sie die Spielleitung an jemand anderen **abgeben** und einen
   **WLAN-Code für Gäste** einblenden (der TV zeigt dann ① WLAN-QR und ② Mitspielen-QR).
   Im Blatt **Einstellungen** stellt sie **Musik** (aus/leise/normal) und **Soundeffekte** (an/aus) des TV ein – alles
   synthetisch erzeugt (WebAudio), je nach Lage passend: Lobby, Regeln, Rätseln, Action, Endspurt, Siegerehrung, Mitternacht.
4. Handy-Akku leer oder Seite neu geladen? Einfach wieder öffnen – du landest auf deinem alten Platz.
   Neues Handy? Mit demselben Namen beitreten und „Platz übernehmen“ – Punkte und Avatar bleiben.
5. Fällt jemand im Spiel weg, wird kurz gewartet und dann übersprungen (Minigolf: 15 s mit „Handy entsperren!“
   auf dem TV); sind zu wenige für das Spiel übrig, pausiert es. Auch ein Neustart des Fernsehers/der App verliert den Raum
   nicht. In der Lobby bleibt ein getrennter Platz stehen, bis ein fünfter Gast ihn braucht. Ist der gespeicherte Raum älter als 8 Stunden
   (Testlauf vom Vortag), beginnt automatisch ein neuer Abend.
6. **Fernbedienung:** OK = weiter (Ergebnis, Siegerehrung) bzw. Pause im Spiel, Play/Pause = Pause,
   Menü-Taste = Ton an/aus. Ein kleiner QR-Code auf Ergebnis und Siegerehrung lässt Nachzügler jederzeit einsteigen.
7. Beim ersten Mal pro Spiel und Abend zeigt der TV eine **Regelkarte** („So geht’s“, 12 s, auch auf den Handys);
   die Spielleitung oder OK auf der Fernbedienung überspringt sie.
8. Über den Abend wiederholt sich nichts: Fragen, Rätsel, Aussagen, Sätze, Malbegriffe und Minigolf-Bahnen werden
   gemerkt; erst wenn alles durch ist, kommt das am längsten Zurückliegende wieder.

Extras: In der Lobby kann sich jeder einen **Avatar malen** – mit Pinseln, Radierer, Rückgängig, 9 Stickern (Partyhut,
Brille, Krone, Schnurrbart …) und Hintergrundfarbe. Wer nicht malt, bekommt eine gezeichnete Standard-Figur, im Silvester-Modus
mit Partyhut. Wer dran ist, dessen Avatar hüpft. Debug-Anzeige am TV mit 5× Pfeil-hoch auf der Fernbedienung.

Eigene Begriffe: In der Lobby „Eigene Begriffe“. Sie werden auf dem Fernseher gespeichert und bleiben erhalten.
Wer einen Begriff eingetragen hat, bekommt ihn nur zum **Malen**, nie zum Raten.

## Projektaufbau

```
web/                 Gesamte Oberfläche + Spiellogik (HTML/JS, kein Build-Schritt)
  tv/                TV-Seite: Lobby, Abendwertung, Mitternacht, Sound, Feuerwerk
  phone/             Handy-Controller
  core/room.js       Sitzplätze, Farben, Spielleitung, Abendwertung, Platz-Übernahme
  core/shell.js      GameShell: pausierbare Spieluhr, Timer, Fehlerkapselung, Pause bei fehlenden Spielern
  core/mix.js        Party-Mix (Spielfolge)
  core/highlights.js Auszeichnungen („Innere Uhr“, „Meisterdeuter“ …) für Ergebnis und Siegerehrung
  core/reactions.js  Reaktionen (😂 👏 …) und ihre Drossel; TV: tv/reactions.js, Handy: phone/reactions.js
  tv/fame.js         Ruhmeshalle (Logik, getestet); Speicher und TV-Seite: tv/fame-page.js
  core/used-store.js Wiederholungsschutz (Fragen, Rätsel, Begriffe, Bahnen) über Partien und Abende
  shared/            net.js (WebSocket mit Wiederverbinden, Herzschlag), util.js (Zufall, Vergleich, Mischen),
                     theme.css (Tokens und Bausteine), art.js (Embleme), icons.js (Systemzeichen), fonts/
  tv/stage.js        gemeinsame Kopfleiste aller Spiele (StageHead)
  games/kit/rounds.js   Gerüst für Rundenspiele (Frage → Antworten → Auflösung); Handy-Gegenstück phone/kit.js
  games/<spiel>/     logic.js (reine Regeln, getestet) · tv.js (Anzeige) · phone.js (Handy-Ansichten)
  games/tv-registry.js, phone-registry.js   ← neue Spiele hier eintragen
  dev/courses.html   Vorschau aller Minigolf-Bahnen (fürs Level-Design)
  dev/styleguide.html Styleguide (Tokens, Bausteine, Embleme, Kopfleiste, Handy-Bausteine)
server/dev-server.mjs  Entwicklungs-Server (gleiches Protokoll wie die App)
android-tv/          Kotlin-App: eingebauter Ktor-Server + Vollbild-WebView
test/                node:test – Spiellogik, Physik, Bahnen-Lösbarkeit, Countdown, Inhalte
scripts/readme-shots.mjs  inszenierte README-Screenshots (npm run shots) → docs/screenshots/
e2e/                 Browser-Tests (Playwright + Chromium): TV und mehrere Handys, inkl. Chaos-Szenarien
PROTOCOL.md          Netzwerkprotokoll TV ⇄ Server ⇄ Handy
```

## Entwickeln (ohne Fernseher)

Voraussetzung: Node.js ≥ 20.

```bash
npm install
npm run dev     # TV: http://localhost:8080/tv/   Handy: http://<LAN-IP>:8080/
npm test
npm run e2e     # Browser-Tests; Chromium-Pfad per CHROMIUM=… (Standard /usr/bin/chromium), Screenshots in e2e/shots/
node e2e/chaos-explore.mjs all 5 1,2,4 alle   # Störungsläufe mit vielen Seeds (Fehlersuche, nicht in der Suite)
```

- Mehrere „Handys“ simulieren: Handy-URL in verschiedenen Browserprofilen / Inkognito-Fenstern öffnen.
- Mitternacht testen: `http://localhost:8080/tv/?silvester=75` → Jahreswechsel in 75 Sekunden
  (zusätzlich `&final=5&celebrate=3` verkürzen Countdown-Overlay und Feuerwerk auf Sekunden).
- Bahnen ansehen: `http://localhost:8080/dev/courses.html`
- Silvester-Look erzwingen: `http://localhost:8080/tv/?season=on` (bzw. `?season=off` für Ganzjahr).
- Styleguide: `http://localhost:8080/dev/styleguide.html` (`?season=on` für die Silvester-Schicht).

## Android-TV-App bauen

Die App kopiert beim Build automatisch `web/` in ihre Assets und startet beim Öffnen einen Server auf Port 8080
(ist der belegt: 8081, 8090, 8888 oder 9080 – der QR-Code zeigt immer die richtige Adresse).

**Mit Android Studio:** Ordner `android-tv/` öffnen → *Build › Build APK(s)*.

**Kommandozeile** (JDK 17+ und Android SDK mit Platform 35):

```bash
cd android-tv
./gradlew assembleRelease     # → app/build/outputs/apk/release/app-release.apk
```

Das Release-APK wird mit dem Schlüssel aus `android-tv/keystore.properties` signiert (Datei und Keystore liegen nicht im Repo). Fehlt die Datei, signiert Gradle mit dem Debug-Schlüssel des Rechners – so ein APK lässt sich nicht über eine vorhandene Installation spielen.

**Aufs TV bringen**, eine der Möglichkeiten:

- `adb`: Am TV *Entwickleroptionen › USB-/Netzwerk-Debugging* aktivieren, dann
  `adb connect <TV-IP>:5555 && adb install -r app-release.apk`
- APK auf einen USB-Stick kopieren und mit einem Dateimanager am TV installieren
  (Installation aus unbekannten Quellen für den Dateimanager erlauben).

## Ein neues Spiel hinzufügen

**Rundenspiel** (Frage → alle antworten → Auflösung): von `RoundGame` in `web/games/kit/rounds.js` erben und
die Handy-Ansichten aus `web/phone/kit.js` nutzen – Vorbild ist `web/games/estimate/` (ca. 100 Zeilen).
Optional in `web/core/mix.js` kurze Party-Mix-Einstellungen (`MIX_OPTIONS`) und einen Kurznamen für die Mix-Chips (`MIX_LABELS`) eintragen.

**Eigenes Spiel:**

1. `web/games/<id>/logic.js` – Regeln als reine Klasse (ohne DOM), Tests in `test/`.
2. `web/games/<id>/tv.js` – exportiert `{ id, title, blurb, minPlayers, maxPlayers, options, create(ctx) }`;
   Emblem in `web/shared/art.js` (`badge(id)`), Akzentfarbe `--g-<id>` in `web/shared/theme.css`. Action-Spiele
   bauen die Kopfleiste mit `stageHeadHtml()`/`StageHead` aus `web/tv/stage.js`, Stile in `web/games/<id>/tv.css`;
   die Instanz bekommt Handy-Nachrichten über `onMessage(id, msg)` und schickt Handy-Ansichten mit
   `ctx.send(id, { type: 'view', view: '<id>.<ansicht>', … })`. Am Ende `ctx.finish([{ id, place, scoreLabel }])`.
   Details: Kommentar in `web/games/tv-registry.js`.
3. `web/games/<id>/phone.js` – `views` je Ansicht: `(el, data, api) → { update?, event?, destroy? }`.
4. In `tv-registry.js` und `phone-registry.js` eintragen.

## Bekannte Grenzen

- Handys und TV müssen sich im WLAN direkt erreichen können (Gäste-WLANs blockieren das oft).
- Über `http://` gibt es keine Wake-Lock-API. Die Handy-Seite spielt deshalb nach dem ersten Tippen ein winziges stummes Video in Schleife (Trick von NoSleep.js), das das Display wach halten soll – auf echten Handys noch zu prüfen. Geht ein Handy trotzdem aus, wartet Minigolf 15 s mit „Handy entsperren!“ auf dem TV.
- Vibration gibt es nur auf Android-Handys.
- Die App hält sich per Vordergrund-Dienst am Leben, wenn am TV kurz „Home“ gedrückt wird. Wird sie trotzdem
  beendet, bleiben Plätze und Abendpunkte erhalten, das laufende Spiel aber nicht.
- Mehr als 4 Plätze gibt es nicht; ein fünfter Gast bekommt einen getrennten Platz ohne Punkte oder kann einen getrennten Platz übernehmen.
