# TV-Grafikleistung

Ziel: Die Action-Spiele (Haubenalarm, Korkenknall, Minigolf) und das Feuerwerk sollen auch auf einem
schwachen Android-TV-Chip flüssig laufen, ohne dass sich das Aussehen bei voller Grafik ändert.

## Messen

```bash
node scripts/perf-report.mjs                      # alle Szenen, 6× CPU-Drosselung, 1920×1080 @1 und @2
node scripts/perf-report.mjs --ab <commit>        # alter gegen neuen Stand, abwechselnd gemessen
node scripts/perf-report.mjs --level 2            # neuer Stand mit fester Grafikstufe
node scripts/perf-report.mjs --cpu                # CPU-Zeit des Haupt-Threads statt Uhrzeit
node scripts/perf-report.mjs --baseline           # Referenzbilder für e2e/perf-pixels neu schreiben
```

Die Szenen (`scripts/perf-scenes.js`) laufen mit festem Zufallsstartwert: Haubenalarm in allen vier
Arenen (4 Sittiche, davon 2 Computer, mit Staubsauger und Effekten), Korkenknall-Schlussspurt mit
4 Spielern, drei Minigolf-Bahnen mit Schnee bzw. beweglichen Teilen, Mitternachtsfeuerwerk und das
Lobby-Feuerwerk. Gemessen wird die reine Zeichenzeit je Bild bis zum fertigen Rastern
(`getImageData` erzwingt es), außerdem Canvas-Aufrufe je Bild und der Speicher der Offscreen-Canvas.

`e2e/perf-pixels.e2e.mjs` vergleicht jede Szene bei voller Grafik mit dem Referenzbild in
`e2e/baseline/`, das vor allen Änderungen entstanden ist.

## Automatische Grafikstufen (`web/tv/perf.js`)

| Stufe | Inhalt | Partikel |
|---|---|---|
| 0 | volle Grafik | 100 % |
| 1 | wie „Effekte reduzieren“: kein Hintergrundfeuerwerk, keine Daueranimationen | 60 % |
| 2 | zusätzlich Action-Canvas in ¾ Auflösung | 50 % |
| 3 | ½ Auflösung und 30-FPS-Takt (die Spiellogik rechnet weiter in festen Schritten) | 35 % |

- Die Schwellen gelten relativ zur Bildwiederholrate des Ausgangs (60, 50, 30 Hz …). Die Android-App
  meldet die Rate des Display-Modus (`window.__arenaRefresh`); im Browser misst die Seite sie außerhalb
  der Spiele (Median der rAF-Abstände über ~1 s, beim Start und nach Rückkehr aus dem Hintergrund).
  Unruhige oder durch Last verlängerte Messungen zählen nicht, dann bleibt es bei 60 Hz.
- Stufe runter: Liegt die Bildrate im gleitenden 3-s-Fenster unter 70 % der Bildwiederholrate
  (60 Hz: 42 FPS, 50 Hz: 35 FPS), geht es eine Stufe herunter. Pausen und Lücken über 250 ms zählen nicht.
- Stufe hoch: nur zwischen zwei Spielen und immer nur um eine Stufe. Dafür muss das letzte Spiel
  mindestens 20 s lang mit mindestens 93 % der Bildwiederholrate gelaufen sein (60 Hz: ~56 FPS).
  Auf Stufe 3 gilt stattdessen: Takt mindestens 93 % der Rate und Arbeit unter 8 ms je Bild.
- Hysterese: Bricht eine hochgestufte Stufe wieder ein, wird sie für dieses Gerät zur Untergrenze.
- Gespeichert wird in `localStorage` je Gerät (User-Agent, Bildschirm, Viewport, DPR). Mit einem neuen
  `build` aus `/api/info` verfällt der gespeicherte Wert.
- Schnittstelle für Spiele: `perf.level`, `perf.scale`, `perf.fps`, `perf.eco`, `perf.particles(n)`.
  Canvas-Größen setzt `sizeCanvas()`; sie liegen nie über 1920×900 und nie über der Anzeigegröße.
- „Effekte reduzieren“ des Spielleiters bleibt ein eigener, manueller Schalter. Er wirkt mindestens
  wie Stufe 1.
- Tests und Debugging:
  - `?perf=0..3` erzwingt eine Stufe.
  - Unter Testautomatisierung ist die Automatik aus. `?perf=auto` schaltet sie dort wieder ein.
  - `?debug=1` zeigt unten rechts ein FPS-Abzeichen mit Stufe und Canvasgröße.

## Ergebnisse

Messbedingungen:
- Rechner: Headless-Chromium mit Software-Rasterung (Skia), 6× CPU-Drosselung, 1920×1080 @1.
- Werte in ms je Bild.
- „vorher“ ist der Stand 879f65f. Alter und neuer Stand wurden abwechselnd in 4 Runden mit
  160 Bildern gemessen.
- Der Rechner war geteilt. Einzelne Läufe streuen deshalb um bis zu ±50 %. Belastbar sind die
  abwechselnd gemessenen Paare und die Aufrufzahlen.

| Szene | vorher Median / p95 | Stufe 0 Median / p95 | Aufrufe vorher → nachher | Stufe 2 p95 | Stufe 3 p95 |
|---|---|---|---|---|---|
| Haubenalarm Wohnzimmer | 6.1 / 12.1 | 6.3 / 10.9 | 600 → 230 (Verläufe 13 → 0) | 12.5 | 9.2 |
| Haubenalarm Küche | 6.1 / 11.9 | 6.5 / 12.9 | 631 → 234 | 11.0 | 8.8 |
| Haubenalarm Balkon | 6.5 / 14.8 | 7.8 / 14.5 | 689 → 297 | 13.2 | 9.5 |
| Haubenalarm Voliere | 6.2 / 10.9 | 6.5 / 12.0 | 617 → 246 | 15.5 | 7.8 |
| Korkenknall Schlussspurt | 17.4 / 30.1 | 15.5 / 30.1 | 1181 → 1181 | 26.2 | 13.9 |
| Minigolf Feuerwerks-Finale (Schnee) | 6.3 / 11.8 | 6.2 / 12.3 | 718 → 718 | 13.5 | 7.1 |
| Minigolf Glockenturm | 6.4 / 13.0 | 6.5 / 11.4 | 602 → 602 | 12.5 | 6.2 |
| Minigolf Straßenbahn | 6.4 / 11.4 | 6.5 / 12.8 | 545 → 545 | 13.1 | 6.6 |
| Mitternachtsfeuerwerk | 16.2 / 27.3 | 16.8 / 25.5 | 608 → 609 | 12.5 | 7.2 |
| Lobby-Feuerwerk | 6.2 / 11.5 | **0.4 / 6.2** | 300 → 300 | 7.0 | 5.3 |

Bei 1920×1080 @2 ergibt sich dasselbe Bild. Die Canvas werden dort nicht größer: Sie bleiben bei
höchstens 1920×900.

Was die Messung zeigt:
- **Lobby-Feuerwerk**:
  - Es blendet nur noch den Bereich aus, in dem zuletzt gezeichnet wurde, statt jedes Bild die ganze
    Fläche mit `destination-out` zu überziehen.
  - Der p95 sinkt damit auf etwa die Hälfte. Der Median liegt nahe 0, solange wenig los ist.
- **Haubenalarm**:
  - Sittich-Teile kommen jetzt als zwischengespeicherte Sprites. Funken, Federn und Texte werden
    gebündelt bzw. als Sprite gezeichnet, und je Bild entstehen keine Verläufe mehr.
  - Das senkt die Canvas-Aufrufe um rund 60 %.
  - Bei Software-Rasterung ist das zeitneutral. Dort kostet die Pixelfläche, nicht die Zahl der
    Aufrufe. Auf einer GPU-rasternden WebView sollte es sich lohnen, ist aber unbelegt (siehe unten).
- **Korkenknall, Minigolf**:
  - Ein Versuch, Kreis-Partikel in einen gemeinsamen Pfad zu bündeln, war messbar *langsamer*: Der
    Pfad rastert über seine ganze Umgebungsbox, gemessen etwa 2× langsamer.
  - Er ist deshalb zurückgenommen. Geblieben ist die an die Anzeige gekoppelte Auflösung der
    statischen Minigolf-Bahn.
- **Das Halbieren des p95 bei voller Grafik ist nur beim Lobby-Feuerwerk erreicht.** Bei den
  anderen Szenen leisten das erst die Stufen:
  - Stufe 3 halbiert den p95 bei Korkenknall (30 → 14 ms), Minigolf (12 → 6–7 ms) und
    Mitternacht (27 → 7 ms).
  - Bei Haubenalarm senkt Stufe 3 den p95 nur um 25–35 % (z. B. 12 → 9 ms). Dort kostet viel, was
    unabhängig von der Pixelfläche ist (Logik-Labels, Sprite-Skalierung).
  - Stufe 1 senkt das Mitternachtsfeuerwerk um etwa 25 %.
- Offscreen-Speicher Haubenalarm: 0,7 MB → 2,4–2,8 MB (Sprite-Cache, gedeckelt auf 8 MB).

## Minigolf in 3D (`web/games/golf/3d/`)

Am Fernseher zeichnet three.js die Bahnen; die Werte oben gelten für die 2D-Fassung, die als Rückfall bleibt.

- Grafikstufen (`3d/support.js`, Tabelle `QUALITY`):

  | Stufe | Zeigt | Shader-Aufwand* |
  |---|---|---|
  | `leicht` | 960 × 540, ohne Kantenglättung, feste Schatten, kein Laternenlicht | – |
  | `mittel` | 1280 × 720, Kantenglättung, laufende Schatten, eine echte Laterne; Relief und übrige Laternen aufgemalt | 1 |
  | `glanz` | dazu Glanzlicht und Spiegelung auf Ball, Eis, Wasser, Metall, Lack und Flaschen | rund 1,05 |
  | `fasthoch` | dazu echtes Relief auf Gelände und Wehen, zweite echte Laterne, 250 Flocken | rund 1,2 |
  | `hoch` | volle Materialrechnung (Rauheit, Umgebungslicht) auf allen Flächen | rund 2,5–3 |

  *Zeit je Bild mit Software-WebGL im Verhältnis zu `mittel`, vier Bahnen. Das ordnet nur den Rechenaufwand je Pixel
  ein; Bildraten am Fernseher lassen sich daraus nicht ableiten.
- **Standard** ist die Konstante `STANDARD` in `3d/support.js`: `fasthoch`. Gemessen mit der Mess-App „Golf-3D-Test 2“ auf
  einem Philips-TV (Mali-G57, 2 GB, WebView 159, 60 Hz), echte Szene mit Kulissen, Bild 1280 × 661:

  | Stufe | FPS See / Glockenturm / Fasslager / Hängebrücke | 95 % der Bilder unter |
  |---|---|---|
  | `mittel` | 60 / 60 / 60 / 60 | 17 ms |
  | `glanz` | 59 / 59 / 60 / 60 | 17 ms |
  | **`fasthoch`** | 60 / 60 / 60 / 60 | 17 ms |
  | `hoch` | 44 / 38 / 39 / 42 | 33 ms |

  JavaScript braucht dabei 6–9 ms je Bild. `hoch` kommt im Spiel deshalb nicht vor.
- **Absenkung:** Alles über `mittel` ist „Kür“ (`perf.extras`). Bleibt die Bildrate rund 8 s lang unter 90 %, fällt zuerst
  die Kür weg, erst danach greifen die Stufen oben (→ `leicht`). Zurück kommt sie nur zwischen zwei Spielen und höchstens
  einmal; danach bleibt sie bis zum nächsten App-Update aus. Ein Wechsel legt die WebGL-Fläche neu an und hält das Bild
  kurz an, deshalb wartet er, bis kein Ball rollt und niemand zielt.
- **Warum das wenig kostet:** Die Sonne steht auf allen Bahnen gleich, also lassen sich Relief und Laternenschein in Texturen
  und Eckfarben rechnen. Der Schattenfilter braucht 9 statt 16 Zugriffe (`3d/shadows.js`). Rasen und Gelände werden nach
  allem gezeichnet, was sie verdeckt. Glanz rechnen nur kleine Flächen.
- **Laden:** In der Mess-App brauchte die erste Bahn 1,6–2,1 s, jede weitere 0,5–1,0 s, und so lange stand das Bild. Im
  Spiel entsteht eine Bahn deshalb in kleinen Schritten, höchstens einer je Bild (`GolfView.prepare`): Gelände, Kulisse,
  Texturen einzeln, Shader einzeln. Die erste Bahn baut sich hinter der Regelkarte auf, jede weitere hinter der Zählkarte.
  Zwei Szenen liegen nur in diesen wenigen Sekunden im Speicher (gemeinsame Texturen und Netze einfach), beim Zeigen geht
  die alte sofort weg. Ist eine Bahn noch nicht fertig, bleibt
  die Bahnansage stehen, und die Bedenkzeit beginnt erst danach. Dauert es länger als 6 s, wird diese eine Bahn in 2D
  gespielt. Wie glatt das am Gerät läuft, ist noch nicht gemessen; mit Software-WebGL und vierfach gebremster CPU dauert
  ein Schritt meist unter 90 ms, höchstens 133 ms.
- Budget je Bahn (`renderer.info`, ohne/mit Schattenpass): der Prototyp lag bei 41–62 / 61–102 Zeichenaufrufen und
  52–79 / 75–140 Tsd. Dreiecken; die 24 Bahnen liegen bei 29–59 / 39–71 und 18–61 / 29–104 Tsd.
- **Rückfall auf 2D** (`games/golf/render.js`): kein WebGL 2, nur Software-WebGL, Fehler beim Zeichnen oder verlorener
  Grafikkontext – das Spiel läuft dabei weiter. `?golf=2d` erzwingt 2D, `?golf=3d` erlaubt auch Software-WebGL.
- **Speicher:** Beim Bahnwechsel gibt `3d/pool.js` alles frei, was die neue Bahn nicht braucht; am Spielende geht auch der
  Kontext zurück. `e2e/golf-3d.e2e.mjs` prüft das über 96 Bahnwechsel.

## Korkenknall in 3D (`web/games/kork/3d/`)

Gemessen mit der Mess-App „Korken 3D-Test 1“ auf einem Philips-TV (Mali-G57, 2 GB, WebView 159, 60 Hz), absichtlich
übertriebene Last (vier Dauerschützen, viele Böller), 12 s je Stufe:

| Fassung | Bild | FPS im Mittel | FPS, schlechteste 1 % | JavaScript je Bild |
|---|---|---|---|---|
| 2D wie bisher | 1920 × 992 | 47,0 | 18,0 | 4,1 ms |
| `leicht` | 960 × 496 | 55,8 | 16,2 | 5,2 ms |
| `mittel` | 1280 × 661 | 58,7 | 26,2 | 7,1 ms |
| **`fasthoch`** | 1280 × 661 | 56,9 | 19,1 | 7,4 ms |
| `hoch` (nicht im Spiel) | 1920 × 992 | 43,2 | 16,7 | 7,8 ms |

Der längste Ruckler lag überall bei 67 ms, auch in 2D. Der Aufbau dauerte rund 1,5 s.
Diese Zahlen gelten für die Mess-App; die Spielfassung unten ist am Fernseher noch nicht gemessen.

- **Stufen** (`3d/support.js`, Tabelle `QUALITY`): `leicht` ohne Schatten, `mittel` mit Schatten, hellem Saum und Lichtschein,
  `fasthoch` dazu mit Glanz, Spiegelung und Lichtblitzen. **Standard** ist der erste Eintrag in `LADDER`: `fasthoch`.
- **Absenkung:** `fasthoch` → `mittel` → `leicht` → 2D. Ein Schritt kommt erst, wenn die Bildrate rund 13 s am Stück unter 80 %
  liegt (60 Hz: 48 FPS); kurze Einbrüche und Werte um 55 FPS ändern nichts. Umgeschaltet wird nur, wenn niemand zielt und kein
  Korken fliegt. Die neuen Shader entstehen vorher nebenher, Fläche und Netze bleiben. Jedes Spiel führt in
  `web/tv/perf.js` seine eigene Leiter: Ruckelt Korkenknall, verliert Minigolf nichts.
- **Billiger als die Mess-App:** Das Papierrelief steckt im Druckbogen statt im Shader (dort kostete es zwei weitere Texturzugriffe
  auf jedem Pixel), der Lichtblitz ist ein eigener kleiner Rechenschritt statt einer ständig mitlaufenden Lampe, und die Stadt
  bekommt keine Schatten der Ziele mehr (die sahen aus wie Flecken neben den Ballons). Zeit je Bild mit Software-WebGL, gleicher
  Rechner, Median:

  | | `mittel` | `fasthoch` |
  |---|---|---|
  | Mess-App | 125 ms | 251 ms |
  | Spiel | 113 ms | 114 ms |

  Das ordnet nur den Rechenaufwand ein; eine Bildrate am Fernseher lässt sich daraus nicht ableiten.
- **Budget** (`renderer.info`, mit Schattenpass): rund 40 Zeichenaufrufe und 110 Tsd. Dreiecke mit vier Spielern im Schlussspurt.
- **Laden:** Fläche öffnen, bauen, Texturen und Shader hochladen und alles einmal in ein winziges Bild malen läuft in kleinen
  Schritten hinter Regelkarte und Countdown. Das Spiel wartet nie: Steht die Bühne 5 s nach „Knall!“ nicht, bleibt die Partie in 2D.
- **Rückfall auf 2D:** kein WebGL 2, nur Software-WebGL, Fehler, verlorener Grafikkontext, Sparmodus und jede Sparstufe.
  `?kork=2d` erzwingt 2D, `?kork=3d` erlaubt auch Software-WebGL und hebt die Frist auf.
- **Speicher:** Am Spielende geht alles samt Kontext zurück, bevor das Podest seine Fläche öffnet (`e2e/kork-3d.e2e.mjs`).

### Ruckler: einzelne lange Bilder

`node scripts/kork-spikes.mjs --ab 4130d74` misst eine ganze Partie Bild für Bild: Arbeit des Haupt-Threads samt Stil, Layout
und Malen, ohne Grafikkarte. Sechsfach gedrosselte CPU, 3 600 Bilder je Zeile:

| Fassung | Mitte | 99 % | 99,9 % | längstes | Bilder über 33 ms | Layouts |
|---|---|---|---|---|---|---|
| 2D vorher | 15,8 ms | 31,5 ms | 38,1 ms | 48,2 ms | 22 | 569 |
| 2D jetzt | 14,6 ms | 26,5 ms | 32,0 ms | 39,7 ms | 3 | 428 |
| 3D `fasthoch` | 2,2 ms | 11,9 ms | 17,4 ms | 19,9 ms | 0 | 398 |

Behoben sind:
- Einblendungen („+3“, „Doppeltreffer!“ …) wurden beim ersten Auftreten gemalt, mehrere im selben Bild; bei über 60 flog der
  ganze Vorrat weg. Jetzt entstehen sie im Countdown, und nur die älteste weicht.
- Die Kopfleiste erzwang bei jedem Treffer mehrere Layouts. `StageHead.setSeats` bündelt sie, `tv.js` meldet Punkte einmal je Bild.
- Der Rauschpuffer für den Knall (58 000 Werte) entstand beim ersten Böller. `sound.warm()` legt ihn vorher an.
- 3D: Schwärme und Einzelnetze haben getrennte Materialien. Mit einem gemeinsamen suchte three.js bei jedem Wechsel das Programm neu
  heraus (30 KB Speichermüll je Bild).

Welcher davon am Fernseher die 67 ms verursacht hat, lässt sich am Rechner nicht belegen.

## Bleigießen in 3D (`web/games/blei/3d/`)

- **Bild:** 1280 × 661 mit Kantenglättung hinter Text und Zetteln, eine Lampe mit Schattenkarte 1024, ein kühles Seitenlicht.
  Große Flächen sind Lambert oder unbeleuchtet, Glanzlicht (Phong) rechnen nur Schüssel und Teller. Die Metallfigur ist ein
  Matcap: ein Zugriff auf ein 128 × 128 großes, beim Start gerechnetes Bild.
- **Budget** (`renderer.info`, mit Schattenpass): höchstens 40 Zeichenaufrufe und 90 Tsd. Dreiecke, geprüft in
  `e2e/blei-3d.e2e.mjs`. Dampf sind elf kleine Punkte, das Wasser ist undurchsichtig – keine großen durchsichtigen Schichten.
- **Wann gezeichnet wird:** beim Guss und beim Deuten jedes Bild. Bei Abstimmung und Auflösung steht die Figur, dann nur noch
  12 Bilder pro Sekunde für die Flamme und ohne neue Schatten. Bei „Bewegung reduzieren“ ein Bild je Ansicht.
- **Form der Figur** (`3d/cast.js`): rund 10 ms am Rechner, 110–170 ms mit achtfach gedrosselter CPU. Sie entsteht in kleinen
  Schritten (rund 3 ms je Bild), die nächste Figur schon während der laufenden Runde.
- **Rückfall auf 2D:** kein WebGL 2, nur Software-WebGL, Fehler, verlorener Grafikkontext, Sparmodus und jede Sparstufe. Ist 3D
  0,9 s nach Beginn der Ansage nicht bereit, läuft dieser Guss in 2D, und 3D übernimmt erst bei der nächsten Ansicht.
  `?blei=2d` erzwingt 2D, `?blei=3d` erlaubt auch Software-WebGL.
- Am Fernseher noch nicht gemessen.

## Pointen in 2D (Flunkerfakten, Stadt, Land, Knall, Emoji-Orakel)

- **Nur `transform` und `opacity`:** Der Stempel, der Knall, Papierfetzen und Staub (`web/games/kit/scraps.js`) laufen je einmal
  und verschwinden dann. Stempel: 9 Fetzen und 3 Staubwolken, Knall: 16 und 5. Weiche Kanten sind Verläufe, keine Filter.
- **Glaskugel:** vier stehende SVG-Schichten hinter den Emojis. Zwei davon (Nebel) drehen sich dauerhaft gegeneinander und
  bleiben so ohne Maske im Glas. Gerastert wird nur einmal.
- **Sparen:** Ab Stufe 1, im Sparmodus und bei reduzierter Bewegung steht der Endzustand sofort da, ohne Fetzen, Staub und
  Nebelbewegung. Das Knall-Schild steht dann 1,2 s klein über dem Buchstaben.
- **Zeitgefühl, Schätzeisen, Hand aufs Herz, Wer von uns …?:** gleiche Regeln. Der Zeitplan steht je Spiel als `revealPlan()` in
  `logic.js`, das Zählwerk (`web/games/kit/reel.js`) schiebt fertige Ziffernbänder. Im Sparmodus und bei reduzierter Bewegung
  steht das Endbild sofort da. Am Fernseher noch nicht gemessen.

## Haubenalarm: Papp-Dioramen (`web/games/tiel/`)

- **Kein 3D im Spiel:** Die Kulisse wird beim Spielstart einmal auf die eigene Ebene `.tiel-bg` gemalt, danach bleibt sie
  unberührt. Die Tiefe rechnet `diorama.js` als Zentralperspektive; bei z = 0 gilt Bild = Logik, dort liegen alle
  Landekanten (`e2e/tiel-kulisse.e2e.mjs` prüft das auf den Pixel). Es gibt keine Bilddateien.
- **Malen beim Start:** 5–16 ms je Arena am Rechner (vorher 2–4 ms), einmalig.
- **Je Bild** (4 Vögel, Staubsauger, Effekte; ungedrosselt, 1920 × 1080, Mittel des besten von 5 abwechselnden Läufen):

  | Arena | Zeichenzeit vorher → nachher | Aufrufe vorher → nachher |
  |---|---|---|
  | Wohnzimmer | 1,41 → 1,42 ms | 250 → 209 |
  | Küche | 1,38 → 1,40 ms | 245 → 215 |
  | Balkon | 1,59 → 1,53 ms | 304 → 240 |
  | Voliere | 1,50 → 1,48 ms | 268 → 226 |

  Die Unterschiede liegen im Rauschen. Dass die Konturen nichts kosten, liegt an zusammengefassten Sprites: Füße stecken im
  Körper, Halstuch, Schnabel und Hut im Kopf; Wäsche, Düse und Sprechblasen werden nur noch gestempelt.
- Am Fernseher noch nicht gemessen.

## WebView (`android-tv/.../MainActivity.kt`)

- `LAYER_TYPE_HARDWARE` ist entfernt (`LAYER_TYPE_NONE`). Die zusätzliche Ebene bedeutet eine
  weitere Vollbild-Kopie je Bild, und die WebView rendert ohnehin hardwarebeschleunigt.
- Unverändert bleiben:
  - `offscreenPreRaster`: aus, sonst rastert die WebView auch Unsichtbares;
  - die Renderer-Priorität: Standard.
- Die Rasterauflösung ist die Fenstergröße der Activity. Android-TV-Oberflächen laufen meist in
  1080p, auch an 4K-Panels.
  - Die Spiel-Canvas sind auf höchstens 1920×900 begrenzt, auch bei einem 4K-Viewport
    (`e2e/tv-fit.e2e.mjs` prüft 3840×2160).
  - `?debug=1` zeigt die tatsächliche Rastergröße (`raster: … Gerätepixel`).

## Nur am echten Gerät prüfbar

- Echte Bildrate auf dem Philips: Bleibt das Spiel auf Stufe 0, oder auf welcher Stufe pendelt es
  sich ein? Das FPS-Abzeichen mit `?debug=1` zeigt es.
- Rastert die WebView bei 4K-Panel wirklich mit 1920×1080? Das zeigt die Debug-Info `raster`. Steht
  dort 3840×2160, kostet jedes Bild das Vierfache, und Stufe 2/3 werden umso wichtiger.
- Wirkung von `LAYER_TYPE_NONE` und den Sprites auf der GPU-Rasterung. Headless-Chromium rastert in
  Software und kann das nicht abbilden.
- Ob die Schwellen (unter 70 % der Bildwiederholrate herunter, ab 93 % hoch, 3-s-Fenster) zum Gerät passen
  und ob `Display.getRefreshRate()` dort die tatsächliche Ausgaberate meldet. Kein
  Hin- und Herspringen zwischen Spielen.
- Ob der 30-FPS-Takt auf Stufe 3 gleichmäßig wirkt. Das hängt vom vsync des Panels ab: bei 50 Hz
  sind es eher 25 FPS.

## Podest in 3D (`web/tv/podium/`)

Ergebnis und Siegerehrung zeigen eine Papp-Bühne. Namen, Punkte und Zettel bleiben gewöhnlicher Text darüber.

- **Aufwand:** höchstens rund 15 Netze und 4 000 Dreiecke (gemessen mit vier Spielern, samt Schatten), ein Lambert-Material, ein
  Bild 1024 × 1024, eine Schattenkarte 1024, Sonne und ein Lichtkegel, 1280 × 720 mit Kantenglättung.
- **Ablauf:** `timeline()` in `plan.js` legt für beide Fassungen fest, wer wann dran ist: Plätze von hinten nach vorn (je 0,55 s),
  0,7 s Trommelwirbel, Sieger, Krone und Konfetti, danach fließen die Punkte auf den Zettel und die Zeilen rutschen. Nach
  höchstens 5,8 s (`doneAt`) steht alles Wichtige; bis dahin führt „Weiter“ zum Endbild statt weiter (`skipResultsShow()`).
  Die flache Fassung bekommt die Zeiten als CSS-Variablen. Jede Animation zieht `--gone` ab: So steigt ein Neuaufbau der Seite
  oder der Rückfall auf 2D an der richtigen Stelle ein, ohne etwas zu wiederholen.
- **Zettel ohne Zeichnen je Bild:** Zahlen zählen als Streifen aus Zwischenständen (`.roll`, `steps()`), Zeilen tauschen per
  `translateY`, Punkte fliegen per `translate`. Gemessen wird einmal beim Aufbau.
- **Nur kurz:** Spätestens rund 7 s nach dem Start (`endAt`) wandert das letzte Bild in gewöhnliche Leinwände, die Grafikfläche
  wird sofort freigegeben. Es gibt also kein Dauer-Rendern und keine zwei 3D-Szenen zugleich.
- **Trotzdem lebendig:** `PodiumView.layers()` zerlegt das Endbild im Ergebnis in die Bühne und eine kleine Leinwand je Figur
  (Umriss aus den projizierten Dreiecken, kein `readPixels`; der Schatten bleibt auf der Bühne). `idle.js` lässt alle 4 bis
  7,5 s eine einzelne Figur per Web Animations hüpfen oder winken – nur der Compositor arbeitet, dazwischen gar nichts. In der
  Siegerehrung bleibt es bei einem Bild, dort legt sich gleich die Urkunde darüber.
- **Laden:** three.js kommt beim Spielstart, der Aufbau läuft in Häppchen. Ist die Bühne nach 1,13 s (`LATE`) nicht
  bereit, zeigt der Fernseher sofort das flache Podest, dessen Animation am selben Zeitpunkt einsetzt.
- **Sparen:** Ab Stufe 1, im Sparmodus und bei reduzierter Bewegung gibt es gleich das fertige Bild und keine Bühne vor der
  Urkunde; Stufe 3 bleibt flach. War die Bühne zweimal zu spät oder lief sie zäh (über 26 ms je Bild), gilt bis zum
  Neustart nur noch das fertige Bild, nach vier Fehlversuchen 2D.
- **Kosten** (6-fach gedrosselt, Software-WebGL, also nur zum Vergleich): Ein Bild der Bühne kostet so viel wie vor dem Ausbau
  (rund 57 ms, 15 Aufrufe, 2 664 Dreiecke). Solange beide Fassungen 3D zeichnen, kommen gleich viele Bilder (im Mittel 42–48 ms
  je Bild); ohne sichtbare 3D-Leinwand läuft die Show mit 60 FPS, Zettel, Zahlen und Schilder bremsen also nicht. Das Zerlegen am
  Ende kostet einmalig rund 155 statt 77 ms, und die Bühne läuft rund 1,3 s länger. Layouts in 8 s: 3D 34 → 23, 2D 82 → 20. Auf dem echten Fernseher noch nicht gemessen.
- `?podest=2d` schaltet sie ab, `?podest=3d` (auch `?golf=3d`) erzwingt sie mit Software-Grafik und ohne enge Frist.
