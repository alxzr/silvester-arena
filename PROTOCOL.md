# Netzwerkprotokoll

Der Server ist ein reines **Relay**: Er kennt keine Spielregeln. Die gesamte Spiellogik läuft
auf der TV-Seite (`web/tv/`), die Handys zeigen nur an, was der TV ihnen schickt.
Zwei Implementierungen müssen sich gleich verhalten:

- `android-tv/…/GameServer.kt` – in der Android-TV-App
- `server/dev-server.mjs` – zum Entwickeln im Desktop-Browser

## HTTP

| Pfad | Antwort |
|---|---|
| `/` | `phone/index.html` (Handy-Controller) |
| `/tv/` | TV-Oberfläche |
| `/api/info` | `{"phoneUrl": "http://<LAN-IP>:8080/", "build": "…", "version": "3.0.0"}` – Inhalt des QR-Codes; `build` ändert sich mit jeder installierten App-Version, `version` ist der `versionName` der App (Dev-Server: `package.json`) und dient nur der Anzeige (TV-Debug-Overlay, Einstellungen am Handy) |
| alles andere | statische Datei aus `web/` (`X-Content-Type-Options: nosniff`, Caching siehe unten) |

**Caching:** HTML-Seiten und `/api/*` tragen `Cache-Control: no-store` und nie ein `ETag`. Alle anderen Dateien
(JS, CSS, Schriften, Bilder) tragen `Cache-Control: no-cache` plus `ETag`; schickt der Browser das ETag per
`If-None-Match` zurück (auch als Liste oder `W/…`), antwortet der Server `304 Not Modified` ohne Inhalt. Das ETag
ist die Build-Kennung (`"<build>"`, im Dev-Server zusätzlich Änderungszeit und Größe der Datei): Nach einem App-Update
passt es nicht mehr, der Browser bekommt die neue Datei. Zusammen mit dem Build-Abgleich (unten: Handy lädt bei neuer
`build` neu, HTML ist `no-store`) behält so kein Handy alten Code.

**Kompression:** Text (`html`, `js`, `mjs`, `css`, `json`, `webmanifest`, `txt`, `svg`) ab 1 KiB geht mit
`Content-Encoding: gzip` raus, wenn `Accept-Encoding` gzip zulässt (`gzip;q=0` heißt nein); dazu `Vary: Accept-Encoding`
und ein eigenes ETag (`"<build>-gz"`). Jede Datei wird einmal komprimiert und im Speicher gehalten (höchstens 16 MiB).

Pfade mit `..`, `.`, leeren Segmenten, `\` oder Steuerzeichen (auch URL-kodiert) → 403. Nur `GET`.

**Nur lokales Netz:** Anfragen von Adressen außerhalb von Loopback, 10/8, 172.16/12, 192.168/16, 169.254/16,
100.64/10 und IPv6 fc00::/7, fe80::/10 → 403. (Die Android-App lässt zusätzlich die veraltete IPv6-Site-Local-Spanne fec0::/10
zu und Absender, deren Adresse kein IP-Literal ist – Ktor liefert dort normalerweise immer ein Literal.) Die `Host`-Kopfzeile muss eine IP-Adresse, `localhost`, ein einteiliger
Gerätename (`android-tv`) oder ein Name unter einer nur lokal gültigen Endung sein (`.local`, `.lan`, `.home`, `.home.arpa`,
`.internal`, `.localdomain`, `.fritz.box`) – gegen DNS-Rebinding, und WebSockets mit `Origin` müssen von derselben Adresse kommen
(eine fremde Webseite auf einem Handy kann sich so nicht als Spieler verbinden) → sonst 403.

## WebSocket `/ws`

**TV (Host):** `/ws?role=host` – genau einer, **nur vom Gerät selbst** (Loopback; sonst Close-Code 4001).
Eine neue Host-Verbindung ersetzt die alte (Close-Code 4000).

**Handy:** `/ws?role=player&id=<Geräte-ID>` – die ID liegt im `localStorage` des Handys,
damit ein neu geladenes Handy wieder seinen Platz bekommt. Gleiche ID ersetzt die alte Verbindung (Close-Code 4000;
das Handy zeigt dann „In einem anderen Tab geöffnet“). Fehlende `role`/`id` → Close-Code 4001.

Grenzen (beide Server gleich): nur **JSON-Objekte** werden weitergereicht (alles andere wird verworfen),
max. 1 MiB je Nachricht. Beide Server pingen alle 15 s und trennen nach 30 s ohne Pong (halboffene Verbindungen);
die Handys haben zusätzlich einen eigenen Herzschlag (`hb`) und verbinden neu, wenn 9 s nichts vom TV kommt
oder der Aufbau 5 s hängt.

- höchstens **16 Handy-Verbindungen** gleichzeitig, davon höchstens 8 je Absenderadresse (Loopback ausgenommen; Handys hinter einem NAT/Hotspot teilen sich eine Adresse) →
  sonst Close-Code **4003**; ein schon verbundenes Gerät (gleiche ID) darf sich immer neu verbinden. Die Grenze von
  4 Spielplätzen setzt der TV (`full`-Ansicht).
- Geräte-ID: druckbare ASCII-Zeichen ohne Leerzeichen, sonst 4001. Längere IDs kürzen beide Server zuerst auf 64 Zeichen
  (statt sie abzulehnen); leer → 4001.
- **Drossel je Handy:** Vorrat 200 Nachrichten, 100 je Sekunde nachgefüllt; jede angefangenen 16 KiB zählen
  als eine weitere Nachricht. Überschuss wird still verworfen, die Verbindung bleibt.
- **Sendepuffer je Verbindung:** Wer nicht mehr liest (Handy im Funkloch), wird bei vollem Puffer hart getrennt,
  statt die Weiterleitung an alle anderen aufzuhalten. Die Grenze ist je Server anders bemessen: Entwicklungsserver
  4 MiB ungesendete Daten, Android-App 512 Nachrichten je Handy bzw. 4096 für den TV.

Handy-Seite (`web/shared/net.js`): Neuverbinden nach 0,4 s, wachsend bis 3 s (±15 % Zufall), bei 4003 nach 10 s.
Sofort neu prüfen bei `visibilitychange`, `resume`, `focus`, `pageshow` (Zurück-Cache) und `online`. Nach jedem
Verbinden vergleicht das Handy `build` aus `/api/info` mit dem beim Laden – bei einer neuen App-Version lädt es
die Seite neu. Die TV-App meldet WLAN-/IP-Wechsel der Seite mit dem Ereignis `arena-network` (QR-Code wird neu geholt).

### Server → TV

```jsonc
{ "type": "open",  "id": "<Geräte-ID>" }          // Handy verbunden (auch beim Verbinden des TV für alle bereits verbundenen)
{ "type": "close", "id": "<Geräte-ID>" }          // Handy getrennt
{ "type": "msg",   "from": "<Geräte-ID>", "data": { … } } // Nachricht eines Handys
```

### TV → Server

```jsonc
{ "to": "<Geräte-ID>" | "*", "data": { … } }      // "data" wird unverändert ans Handy (bzw. an alle) geschickt
```

### Anwendungsnachrichten (nur zwischen TV und Handy)

**Handy → TV (alle):**
`hb {t}` (Herzschlag alle 3 s, `t` = Handy-Uhr), `hello` (Handy ohne Platz fragt die Beitrittsseite samt freier Plätze an),
`join {name, asNew?}`, `claim {seat, force?}` (Platz übernehmen), `rename {name}` (nur in der Lobby),
`avatar {strokes, bg?, hat?}` (Striche `{c, w, p}`, optional Hintergrundfarbe, `hat: true` = trägt schon einen gemalten Partyhut;
leere `strokes` = zurück zur Standardfigur) oder `avatar {fig, strokes?}` (Figur, auf Wunsch bemalt; `fig` = `{kind: 'figur', id, color, look, hat, glasses}`
oder `{kind: 'mensch', human: {skin, hair, hc, beard}, look, hat, glasses}`, Werte siehe `web/shared/figures.js`), `addWords {words[]}`, `removeWord {word}`, `game {action, …}` (an das laufende Spiel;
nur von Plätzen, die in diesem Spiel mitspielen – Zuschauer werden verworfen).
`askLeader` – Gast bittet um die Spielleitung (Lobby, Ergebnis, Siegerehrung; nicht im Spiel, nicht um Mitternacht). Eine Regel
für alle Reihenfolgen: Setzt die feste Leitung aus (Handy verbunden oder gesperrt, vor oder nach der Bitte), wird der Bittende
sofort und ohne Rückfrage nur Vertretung (`ctl.standIn`; wer bisher vertreten hat, bekommt ein `toast`): Tippt die Leitung
„Bin wieder da“, hat sie das Menü wieder, außer die Vertretung hat vorher „Leitung behalten“ (`setLeader` mit eigenem Platz)
gewählt. Ist die feste Leitung getrennt, ohne auszusetzen, geht sie sofort und fest über. Sonst bekommt die Leitung 15 s lang die
Rückfrage (`ask`, siehe unten) – ohne Antwort geht die Leitung danach fest über, ebenso sofort, wenn ihr Handy in der Zeit wegfällt
oder sie den Abend verlässt (`leave`); setzt sie in der Zeit aus, wird der Bittende Vertretung (wie oben). Nur eine Bitte
gleichzeitig; beim Spielstart verfällt sie, ebenso, wenn der Bittende aussetzt, getrennt wird oder geht. Der Bittende bekommt
Bescheid per `event {event:'toast'}`. Was ein Tipp gerade bewirkt, steht in Lobby- und Ergebnis-Ansicht: `askKind` = `ask`
(Leitung wird gefragt) | `standIn` (Vertretung, niemand wird gefragt) | `now` (geht sofort über), `fixedName` = feste Leitung.
`rules` – Regeln des laufenden Spiels anfragen („?“ in der Kopfzeile, auch für Zuschauer); Antwort
`event {event:'rules', gameId, game, rules}`. `rules` ist (wie in der Ansicht `rules`) eine Liste von Texten für die Spielerzahl
der Partie; jede Zeile beginnt mit ihrem Abschnitt – `Ziel: `, `So geht’s: `, `Punkte: `, `Sonderfälle: ` (web/games/kit/howto.js).
Das Handy gliedert danach; Zeilen ohne bekannten Abschnitt zeigt es als nummerierte Liste.
`away {on, seat?}` – „Ich setze aus“ (`on: true`) bzw. „Bin wieder da“ (`on: false`), jederzeit (auch im Spiel). Mit fremdem
`seat` nur von der Spielleitung, nur in Lobby und Ergebnis, nur `on: true` und nur für verbundene Plätze („setzt aus“ statt
rauswerfen; zurück kommt jede Person selbst). Unzulässiges oder Wiederholtes beantwortet der TV mit der aktuellen Ansicht.
`leave` – „Abend verlassen“ (Rückfrage am Handy). Ein Platz mit Abendpunkten oder im laufenden Spiel bleibt getrennt stehen
(Punkte bleiben am Namen; wer mit gleichem Namen beitritt, bekommt ihn zurück – wie beim Handywechsel), sonst wird er sofort frei.
Das Gerät bekommt die Beitrittsseite (`join`) und meldet sich nicht von selbst wieder an. Geht die Spielleitung, während ein Gast
um die Leitung bittet, bekommt dieser die Leitung (samt `event {event:'toast'}`). Geht die aussetzende Leitung (mit oder ohne
Punkte), bleibt die Leitung fest bei der laufenden Vertretung. Sonst der erste aktive Platz. Auf einen
gegangenen Platz wartet der Party-Mix-Zwischenstand nicht (`mix.waiting`).

Malen & Raten: Malnachrichten des Zeichners (`stroke`, `pts`, `fill`, `undo`, `clear`, `sync`) tragen eine laufende Nummer `n`;
der TV schickt in `draw.canvas` als `ack` die höchste erhaltene Nummer mit. Das Handy übernimmt den TV-Stand nur, wenn `ack` alles
Gesendete abdeckt, sonst fragt es mit `sync` neu an (bei einer Lücke in `n` schickt der TV den Stand von sich aus).

Fehler am Handy (`error`, `unhandledrejection`, abgefangene Fehler beim Aufbau einer Ansicht) meldet es als
`clientError {message, where, browser}` (`web/phone/report.js`): höchstens 5 je Seitenaufruf, frühestens alle 10 s, gleiche
Meldung nur einmal, `message` ≤ 300 Zeichen. Der TV nimmt sie auch von Geräten ohne Platz an, höchstens eine je Sekunde und
Gerät, und schreibt sie mit Spielername in eine eigene Liste im Fehlerprotokoll des Debug-Overlays (`web/tv/debug.js`; verdrängt
keine TV-Fehler); eine Antwort gibt es nicht.

**Andenken** (alle mit Platz – auch wer aussetzt oder nur zuschaut; Lobby, Ergebnis, Aussetz-Karte, Siegerehrung; im Spiel und um
Mitternacht antwortet der TV nicht): `keepsakes` fragt die Übersicht an, Antwort direkt an dieses Gerät (ohne `me`/`ctl`):
`{type:'keepsakes', epoch, pics:[{id, word, name}], quotes:[{id, game, text, by, about?, cat?, letter?, lols?}]}` – neueste zuerst,
**ohne Bilddaten**. `game` = `blei` (beste Deutung einer Figur: `by` = Autor(en), `about` = wem die Figur gehört) oder `slk`
(Antwort mit Lacher: `cat` = Kategorie, `letter`, `lols` = Zahl der Lacher). `keepsakePic {id, epoch}` holt **ein** Bild:
`{type:'keepsakePic', id, epoch, image}` (`image` = data-URL eines JPEG, 720 px breit, höchstens 400 000 Zeichen – weit unter
der Relay-Grenze von 1 MiB) bzw. `{…, missing: true}`, wenn es das Bild (oder die Sammlung `epoch`, z. B. nach Neuladen des
TV) nicht mehr gibt. Das Handy fragt die Bilder nacheinander an, höchstens zwei gleichzeitig. Bleibt eine Antwort (Bild oder
Übersicht) 6 s aus, fragt es erneut, höchstens dreimal, dann „Nochmal laden“; nach Neuverbindung oder Rückkehr aus dem Hintergrund
stellt ein offenes Blatt alle offenen Anfragen neu (doppelte Antworten schaden nicht). Drossel am TV je Gerät:
höchstens 40 Bild- und 12 Übersichts-Anfragen in 10 s, der Rest wird still verworfen. Höchstens 24 Bilder und 40 Sprüche
(älteste fallen raus); Bilder nur im Arbeitsspeicher des TV, Sprüche zusätzlich im `localStorage` (`silvester-arena.keepsakes`,
damit auch in der Sicherung der App). `resetTotals`, `continue {reset: true}` und `newEvening` leeren beides.

**Abstimmung über das nächste Spiel** (`web/core/vote.js`, `web/tv/vote.js`, `web/phone/vote.js`): `vote {action, …}`.
- `action: 'start', options?, tone?` – nur die Spielleitung, nur in Lobby oder Ergebnis, nicht im Party-Mix, nicht um Mitternacht und nur,
  wenn mindestens zwei Spiele zur Zahl aktiver Plätze passen (`canVote` in Lobby- und Ergebnis-Ansicht). `options` = am Handy der
  Leitung gemerkte Einstellungen je Spiel (`{spielId: {…}}`; die Schärfe `spice` nur, wenn die Leitung sie selbst angetippt hat –
  die Lobby speichert sonst auch Standardwerte mit); `tone` = Mix-Schalter am Handy der Leitung (`'mild'` | `'spicy'`, fehlt er,
  gilt der zuletzt am TV gestartete Mix-Ton). Vorrang je Einstellung: heute am TV gewählt (`games[].chosen`) → `options` →
  bei „Hand aufs Herz“ und „Wer von uns“ die Schärfe aus `tone` → Standard des Spiels. Der TV zieht bis zu drei passende Spiele
  (bevorzugt heute noch nicht gespielte, sonst die am wenigsten gespielten, unter Gleichen Zufall) – ohne die im Party-Mix
  abgewählten (Mix-Auswahl am TV, `lobby.mix[].on`), außer es blieben dann weniger als zwei passende: dann gelten wieder alle
  passenden. Danach wechselt er – auch vom Ergebnis aus – in die Lobby mit der Abstimmung darüber.
- `action: 'pick', game, id?` – jeder aktive Platz (auch die Leitung), solange gewählt wird; erneut tippen ändert die Wahl. Spiele, die
  gerade nicht passen, lehnt der TV ab (Antwort: aktuelle Ansicht). `id` = Kennung aus der Ansicht `vote`: Gehört sie zu einer
  früheren Abstimmung (nachgeschickter Tipp), verwirft der TV die Nachricht; ohne `id` gilt die laufende.
- `action: 'cancel', id?` – nur die (ggf. vertretende) Spielleitung: Abbruch, zurück zur Lobby (`id` wie bei `pick`). Zurück auf der
  Fernbedienung bricht ebenso ab.
Die Wahl dauert 15 s und endet sofort, sobald alle aktiven Plätze gewählt haben. Wer aussetzt, geht oder die Verbindung verliert,
dessen Stimme fällt weg (kommt er zurück, wählt er neu). Mehrheit gewinnt; Gleichstand → Los unter den Gleichauf liegenden; ohne Stimme
→ Los unter den passenden. Stimmen für ein Spiel, das inzwischen nicht mehr zur Spielerzahl passt, verfallen (gab es nur solche,
heißt das Ergebnis `redraw` statt `empty`). Der TV zeigt den
Sieger 2,6 s und startet ihn dann wie `startGame` der Leitung (Einstellungen merken, Regelkarte beim ersten Mal). Passt der Sieger
bis dahin nicht mehr, entscheidet ein neues Los unter den noch passenden; passt keins mehr oder ist niemand aktiv, bricht der TV mit
Hinweis ab. Mitternacht (Countdown, Probe) bricht die Abstimmung ab, ebenso ein Spielstart auf anderem Weg. Ein TV-Neustart
verwirft sie (die Handys landen in der Lobby).

Während des Neujahrsfeuerwerks startet `rocket` eine Rakete in der eigenen Spielerfarbe (höchstens eine je Platz in 1,2 Sekunden).

Jederzeit (Lobby, Regelkarte, Spiel – auch in der Pause –, Ergebnis, Siegerehrung; nicht während Mitternacht) schickt
`react {r}` eine Reaktion an den TV, `r` ∈ `laugh` 😂, `clap` 👏, `shock` 😱, `fire` 🔥, `poo` 💩, `cheers` 🥂
(`web/core/reactions.js`). Sie läuft nicht durch das Spiel. Drossel je Platz: höchstens eine je 700 ms; wer
10 in 10 s schickt, ist 5 s gesperrt. Verworfene Reaktionen bzw. eine ausgelöste Sperre beantwortet der TV mit
`event {event:'reactCool', ms}` (Restdauer der Sperre – das Handy zeigt sie als Füllbalken).

**Handy → TV (nur Spielleitung), in der Lobby:**
`previewGame {game, options?}` (Spiel-ID oder null; die Auswahl sehen alle Handys als `selection`; `options` = am Handy gewählte
Optionen – das TV-Plakat zeigt sie, und der TV merkt sie sich je Spiel für den Abend, siehe `games[].chosen`), `display {option, on}` (eco, oled oder
react = Reaktionen am TV, boolescher Wert), `season {mode}` (auto, on oder off), `rehearse {stop?}` (Mitternacht proben: nur in der Lobby, in jedem Silvester-Modus
20 s Countdown und 15 s Feuerwerk, am TV als „Probe“ beschriftet; `stop: true` beendet die Probe – ebenso Zurück auf der Fernbedienung),
`mixPick {game, on}` (Spiel für den Party-Mix ab-
bzw. wieder anwählen; mindestens zwei bleiben ausgewählt, sonst lehnt der TV ab), `gallery {page}` (Galerie des Abends am TV, ab 0, null zum
Schließen; erst die Bilderseiten zu je 6, danach die Seiten „Sprüche des Abends“ zu je 6 – `pages` in der Lobby zählt beide),
`fame {open}` (Ruhmeshalle am TV öffnen/schließen; schließt die Galerie und umgekehrt), `fameReset` (Ruhmeshalle aller Abende löschen),
`dropWord {word}` (einen eigenen Begriff löschen, egal von wem), `clearWords` (alle eigenen Begriffe löschen) – beide wie
`setWifi` nur in der Lobby (sonst antwortet der TV mit der aktuellen Ansicht; die Liste der eigenen Begriffe hat ohnehin nur die Lobby),
`startGame {game, options}` (die Optionen merkt sich der TV ebenfalls), `startMix {count, tone?, length?}` (3, 5 oder 7 – jeder andere Wert startet 5; nur aus den per `mixPick` ausgewählten
Spielen, die zur Spielerzahl passen; `tone` = `mild` (Harmlos) oder `spicy` (Frech, Standard) setzt die Schärfe von „Hand aufs Herz“
und „Wer von uns“, `length` = `short` (weniger Runden je Spiel) oder `normal` (Standard); der TV merkt sich Anzahl, Ton und Länge für den
Start per Fernbedienung. Nach dem Start zeigt der TV einige Sekunden den Spielplan – das erste Spiel wartet so lange (`paused`
„Gleich geht’s los“ mit `pauseReason: 'plan'` – für das Handy keine Pause, sondern der Auftakt), OK auf der Fernbedienung legt sofort los), `finale` (Siegerehrung; nur wenn es Abendpunkte gibt), `resetTotals` (Abendpunkte auf 0,
Andenken (Bilder und Sprüche) und Auszeichnungen leeren, Spielzähler und Marke „heute gespielt“ (`games[].played`) auf 0; die Regelkarten erscheinen wieder,
die heute gewählten Optionen bleiben), `newEvening` (neuer Abend: alle Plätze frei,
Punkte, Andenken, Auszeichnungen weg; die auslösende Spielleitung sitzt sofort wieder und leitet, alle anderen Handys bekommen `rejoin`), `setWifi {ssid, pass}` (WLAN-QR für Gäste; leere `ssid` blendet aus).
Ruhmeshalle und Galerie schließen sich am TV auch von selbst (OK auf der Fernbedienung, kein Handy verbunden oder 2 Minuten ohne
Bedienung durch die Spielleitung).

**Handy → TV (nur Spielleitung), sonst:**
- `pause {on?}` – im Spiel; `on` = gewünschter Zustand (Wiederholung ändert nichts), ohne `on` umschalten. Auf dem Zwischenstand
  eines Party-Mix hält bzw. löst es das automatische Weiter.
- `skip {what?}` – Mix-Spielplan, Regelkarte, Zug bzw. Runde überspringen (je Druck nur ein Schritt: erst der Spielplan, dann die
  Regelkarte); der TV nimmt höchstens eins je 600 ms an (auch nicht direkt nach Spielbeginn). `what: 'plan'` („Spielplan
  überspringen“) wirkt nur, solange der Spielplan steht. Ein `skip` bzw. OK der Fernbedienung, der bis 600 ms nach dem Schließen
  des Spielplans ankommt (von selbst, per OK oder per Handy), wird verworfen – er galt noch dem Plan.
- `continue {from, reset?}` – „Weiter“ auf dem Ergebnis (`from: 'results'`; läuft die Ehrung noch, führt es erst zu ihrem Endbild,
  und bis 0,7 s danach zählt ein weiteres nicht) bzw. „Weiterspielen“ in der Siegerehrung (`from: 'finale'`;
  mit `reset: true` = „Neue Wertung starten“: Abendwertung wie bei `resetTotals` zurücksetzen, dann Lobby).
  Passt `from` nicht zum aktuellen Bildschirm (Doppeltipp, nachgeschickt nach Funkloch), verwirft der TV es und schickt die aktuelle
  Ansicht. In der Siegerehrung gilt „Zurück“ (auch OK auf der Fernbedienung) erst 1,5 s nach dem Sieger-Moment. Ohne `from`
  (ältere Handy-Seite) wirkt es auf den aktuellen Bildschirm.
- `abortGame {then?}` – laufendes Spiel ohne Wertung beenden. Im Party-Mix: `then: 'next'` = nur dieses Spiel überspringen
  (weiter mit dem nächsten Mix-Spiel), `then: 'finale'` = Party-Mix beenden und zur Siegerehrung (ohne Abendpunkte zurück zur Lobby);
  ohne `then` endet der Mix in der Lobby.
- `finale` – auch auf dem Ergebnis („Abend beenden → Siegerehrung“, nur mit Abendpunkten) bzw. dem Zwischenstand eines Party-Mix:
  Mix vorzeitig beenden, direkt zur Siegerehrung.
- `kick {seat}` – Lobby oder Ergebnis, nur getrennte Plätze.
- `mute {on?}` – Ton am TV aus (`on: true`) bzw. an; ohne `on` umschalten. Gilt nur bis zum Neustart des TV bzw. bis zum neuen Abend.
- `setLeader {seat}` – Spielleitung abgeben (nur die feste Leitung, oder die Vertretung, wenn die feste weg ist; auch mitten im
  Spiel, nicht um Mitternacht). Die Vertretung darf sich selbst festsetzen (`seat` = eigener Platz, „Leitung behalten“) – dann springt
  die Leitung nicht zurück, wenn das alte Handy wiederkommt.
- `answerAsk {give}` – Antwort auf die Rückfrage `ask`: `give: true` = abgeben, `false` = behalten.
- `showRules` – im Spiel (nicht auf der Regelkarte am Anfang): Spiel anhalten (Pausengrund `rules`) und die Regelkarte am TV
  einblenden. `pause {on: false}` oder OK auf der Fernbedienung blendet sie aus und setzt fort; Pausentext am Handy „Regeln am Fernseher“.
- `audio {kind, value}` – Ton-Stufen, jederzeit (nicht nur in der Lobby, auch aus dem Spiel-Menü): `kind` = `music` (`off`/`quiet`/`normal`) oder `fx` (`off`/`normal`).
  Den aktuellen Stand bekommt die Leitung in `ctl.audio` (`{music, fx}`).

**TV → Handy:**
- `hb` (Antwort auf den Herzschlag), `rejoin` (TV wurde neu geladen, oder ein bekanntes Gerät gilt als getrennt, meldet sich aber →
  Handy meldet sich erneut mit `join`; ein bekanntes, als getrennt markiertes Gerät bekommt auf jede Nachricht `rejoin` statt der Beitrittsseite).
- `view {view, me, people, ctl, ask, paused, pauseReason, react, season, …}` – was das Handy anzeigen soll. `me` = `{name, color, leader, hasAvatar, figure, away}` (null ohne Platz;
  `figure` = Standardfigur dieses Platzes, `away` = dieser Platz setzt aus),
  `people` = alle am Tisch `[{id, name, color, fig}]` (`fig` zeichnet das Handy selbst; null = gemalt, das Bild kommt als `thumb` mit der Lobby; `ring: true` daneben = bemalte Figur samt Ring, 200 × 250, der Kopf ragt heraus),
  `ctl` = Status fürs Spielleitungs-Menü (`id` = eigener Platz, `muted`, `others` = aktive andere Plätze `[{id, name, color}]` zum
  Abgeben, `standIn` = leitet nur vertretungsweise, `audio` = `{music, fx}`, `points` = es gibt Abendpunkte („Abend beenden“); im Spiel zusätzlich `paused` (Pause der Leitung oder Regeln am TV), `canSkip`,
  `mix` = läuft im Party-Mix, `rules` = „Regeln am TV zeigen“ möglich),
  `ask` = offene Bitte um die Leitung `{name, color, left}` (nur an die gefragte Leitung, sonst null; `left` = Restzeit in ms),
  `paused` = Pausentext des TV (nur Anzeige, null = läuft; an aussetzende Plätze immer null – sie sehen ihre Karte mit
  „Bin wieder da“ ohne Pausenschleier), `pauseReason` = warum das Spiel steht – danach wählt das Handy
  Überschrift, Zeichen und ob es „Weiter“ zeigt (nie am Text erkennen): `players` (wartet auf Mitspieler; Überschrift ist der
  TV-Text mit den Namen), `background` (TV zeigt etwas anderes), `plan` (Spielplan des Party-Mix – keine Pause, sondern
  „Gleich geht’s los“: ohne Pausenzeichen und ohne „Weiter“), `rules` (Regeln am Fernseher), `leader` (Spielleitung hat pausiert),
  `newYear` („Frohes Neues!“-Halt nach Mitternacht) oder null. Gelten mehrere, zählt der erste in dieser Reihenfolge. „Weiter“
  bekommt nur die Spielleitung bei `rules`, `leader` und `newYear` (`ctl.paused`); im Spielplan heißt ihr `skip`
  „Spielplan überspringen“ und schließt ihn sofort. `react` = ob Reaktionen gerade angenommen werden (Schalter der Spielleitung, Mitternacht),
  `season` = Silvester-Optik an (sonst zeigt das Handy „Party-Arena“ 🎉 statt „Silvester-Arena“ 🎆).
- `event {event, …}` – z. B. `countdown {s}` (letzte 10 Sekunden), `reactCool {ms}`, `toast {text}` (kurze Meldung oben am Handy,
  etwa „Noch 10 Minuten bis Mitternacht“), `leaderAsk` (nur Träger für `ask`); Rate-Feedback der Rundenspiele als `event {kind:'feedback', text, seq}`. Auch Events
  an einen Platz tragen `me`, `ctl`, `paused`, `react` und `season`.

Ansichten des TV-Kerns (Spiele haben eigene, `<spiel>.<ansicht>`):
- `join {claimable}` (Beitrittsseite mit freien Plätzen), `nameTaken {seat}` (Name ist schon verbunden → „Platz übernehmen?“;
  ein abgelaufenes Angebot wird bei `claim {force}` mit einem frischen `nameTaken` beantwortet), `full {claimable}`,
  `replaced` (ein anderes Handy hat den Platz übernommen – per Handywechsel oder weil sich jemand mit gleichem Namen auf den
  getrennten Platz gesetzt hat).
- `lobby` mit `pages` (Seiten der TV-Galerie: Bilder und Sprüche), `page`, `keepsakes` (`{pics, quotes}` = so viele Andenken gibt es; > 0 → Einstieg
  „Andenken“ am Handy; auch in `results`, `away` und `finale`), `fame` (Ruhmeshalle offen), `display` (`{eco, oled, react}`), `seasonMode`, `tvNow` (Uhrzeit des TV in ms
inkl. Abgleich mit den Handys – das Einstellungsblatt zeigt, auf welche Zeit der TV bis 0:00 zählt), `audio` (`{music, fx}`),
  `muted` (Ton am TV aus), `selection`, `leaderName`, `leaderId`, `myId`, `players` (`[{id, name, color, connected, away, recent, thumb}]`,
  `recent` = erst seit Kurzem getrennt → Rückfrage beim Spielstart, `away` = setzt aus), `games` (`[{id, title, blurb, options, playable, reason, minPlayers, maxPlayers, kind, duration, chosen, played}]` – das Spiel-Emblem
zeichnet das Handy selbst aus `id`; `playable`/`reason` und Mix-`fits` zählen nur aktive Plätze; `kind` = Spielart (`quiz`, `action`, `skill`, `creative`, `social`), `duration` = Angabe, aus der
das Handy mit den gewählten Optionen „ca. 8 Min“ rechnet (`web/core/game-meta.js`), `chosen` = heute gewählte Optionen oder null
(gelten vor den im Handy gespeicherten), `played` = so oft heute gespielt),
  `mix` (`[{id, label, title, on, fits}]` – Mix-Auswahl, `fits` = passt zur Spielerzahl), `hasPoints`, `wifiSsid`, `myWords`,
  `customCount`, `minCustom` (so viele eigene Begriffe braucht „Nur eigene“), `allWords` (nur an die Spielleitung: `[{word, author}]`), `total`,
  `canVote` (Knopf „Abstimmen lassen“ möglich – zeigt nur die Spielleitung; ebenso in `results`).
- `vote {id, phase, left, total, mine, choices, voters, result}` – Abstimmung (statt `lobby`; aussetzende Plätze bekommen weiter
  `away`, um Mitternacht `midnight`). `id` = Kennung der Abstimmung, `phase` = `open` (wählen) | `reveal` (Sieger steht, gleich
  geht’s los), `left`/`total` = Restzeit/Dauer in ms, `mine` = eigene Wahl oder null (übersteht Neuladen),
  `choices` = `[{id, title, facts, fits, count}]` (`facts` = „Quiz · ca. 8 Min“, bei Spielen mit Schärfe samt ihr: „Gesellig · Harmlos · ca. 9 Min“, `fits` = passt gerade zur Spielerzahl, `count` = Stimmen,
  nur bei `reveal`), `voters` = aktive Plätze `[{id, name, color, done}]` (wer schon gewählt hat, nicht was),
  `result` = `{winner, tie, empty, redraw}` bei `reveal` (`tie` = Gleichstand, `empty` = niemand hat gewählt, `redraw` = Sieger bzw.
  alles Gewählte passte nicht mehr, neu gelost – jeweils „Das Los entscheidet“), sonst null. Ob ein Tipp gilt, sieht das Handy an der nächsten Ansicht (`mine`).
- `rules {gameId, game, rules}`, `spectate {game, mix, next}` (`next` = Titel des nächsten Party-Mix-Spiels oder null), `midnight {happy, rehearsal}` (Jahreszahl während der Feier, sonst null; `rehearsal` = nur eine Probe).
- `results {game, gameId, place, award, scoreLabel, total, mix, highlights, away, sitOut, board, keepsakes, canVote, solo, askKind, fixedName}` –
  `keepsakes` und `canVote` wie in `lobby`; `solo` = Solo-Rekord `{status, title, line, head, today, best, note}` (`best` = `{label, value, by}` oder null – Heute und Rekord nebeneinander; ältere Handys nutzen `title`/`line`; `status` = `first` | `new` | `tie` | `kept` |
  `none`, Texte fertig vom TV, `web/tv/fame.js` → `soloLines`) – nur an den Platz, der allein gespielt hat, sonst null; `mix` = `{index, total, next, remaining, hold, blocked, waiting}`, `highlights` = eigene Auszeichnungen `[{title, icon}]` (`icon` = Name eines Zeichens aus `web/shared/icons.js`)
  (`blocked`: `midnight` | `away` (niemand aktiv: alle setzen aus oder alle Handys sind weg) | null; solange niemand aktiv ist,
  bleibt der restliche Plan stehen – auch „Überspringen“ auf dem Pausenschild verwirft ihn dann nicht); `away` = getrennte Plätze (`kick`), `sitOut` = verbundene andere Plätze
  `[{id, name, color, away}]` (Spielleitung: „setzt aus“).
  **Solange die Ehrung am Fernseher läuft** (bis der Sieger auf dem Podest steht), kommt stattdessen
  `results {wait: true, alone, game, gameId, mix, canVote, keepsakes, askKind, fixedName}` – ohne `place`, `award`, `total`, `board`,
  `highlights` und `solo`; das Handy zeigt „Schau auf den Fernseher!“. Danach, beim Abkürzen und ohne Show folgt sofort die volle
  Ansicht. In der Siegerehrung ebenso `finale {wait: true, canSkip, keepsakes}` (`canSkip` = „Weiter“ führt gleich zur Urkunde).
- `away {where, game, leaderName, keepsakes}` – der eigene Platz setzt aus: ruhige Karte mit „Bin wieder da“ (statt Lobby, Spiel, Ergebnis
  und Siegerehrung; nur Mitternacht geht vor). `where` = `lobby` | `game` | `results` | `finale`, `game` = Titel des laufenden Spiels.
  Solange der Platz aussetzt, schickt das laufende Spiel ihm nichts; ein offenes Andenken-Blatt schließt bei `where: 'game'`.
- `finale {place, total, count, winners, awards, board, keepsakes}` – `winners` = Zahl der Plätze auf Rang 1 (> 1: geteilter Sieg), `awards` wie `highlights` (`[{title, icon}]`).
  `board` (Ergebnis und Siegerehrung) = Abendwertung fürs Handy: `[{id, name, color, total, place, award?}]` (`award` = Punkte aus diesem Spiel).

Spiel-Ansichten (Auswahl, Felder, die mehrere Spiele teilen): Rundenspiele (`web/games/kit/rounds.js`) schicken in jeder Ansicht
`round`, `rounds`, `label`, `score`, `game` (Titel des Spiels für die Statusleiste) und `theme` (Spiel-ID für Farben/Embleme am Handy).
Das gilt auch für die spieleigenen Ansichten der Rundenspiele (z. B. `fib.result`).
`kit.wait {kind, title, text, who?}` – `kind` = `intro` | `sent` | `reveal` | `idle` (`idle`: diese Runde gibt es für
dieses Handy nichts zu tun, z. B. Stadt-Land-Knall-Abstimmung über die eigene Antwort); bei `sent` ist `who` die Warteliste
`[{id, name, color, done}]` der verbundenen Mitspieler („Wir warten noch auf …“).
`kit.result {gained, text}` – `text` = persönliches Ergebnis `{rows: [[Bezeichnung, Wert]], notes: [Notiz]}`; eine Notiz ist
Text oder eine Liste aus Text und `{name, color}` (ausdrücklich ein Spielername, das Handy färbt nur diese). Ein schlichter
Text ist erlaubt und wird unzerlegt als Absatz gezeigt (`web/games/kit/result-lines.js`). Minigolf: `golf.wait {text, state, who, color, preaim, prep}` –
`who`/`color` = wer gerade am Zug ist; `preaim` = darf schon vorzielen (bleibt am Handy, geht nicht an den TV);
`golf.aim {turn, remaining, turnMs, prep}` – `turnMs` 40 000 ab zwei Spielern, allein 60 000; `prep` = Partie:Bahn:Schläge
(Partie = zufällige Kennung je Minigolf-Partie); ein vorbereiteter Schlag gilt nur bei gleichem `prep` und wird beim Zug sofort als
`aim` geschickt. Passt `prep` nicht mehr oder folgt keine Minigolf-Ansicht mehr, verwirft das Handy ihn.
Beide tragen `pushed` = Name dessen, der den eigenen Ball seit dem letzten eigenen Schlag weggestoßen hat (sonst `null`); `golf.wait` im
Zustand `done` dazu `gift` = Name dessen, der ihn dabei eingelocht hat. Im Moment des Stoßes kommt `event {event:'golf.push', by}` (Vibration).
Stadt, Land, Knall: `slk.judge {…, vetoLeft, withdrawn}` – zu zweit noch übrige „gilt nicht“ dieser Runde (0/1), sonst `null`.
Sinkt die Grenze mitten in der Abstimmung (jemand setzt aus), nimmt der TV die überzähligen „gilt nicht“ zurück – die zuletzt
gesetzten (Reihenfolge aus den `draft`-Nachrichten) –, öffnet einen schon abgegebenen Stimmzettel wieder und schickt `slk.judge`
mit dem gekürzten `draft`; `withdrawn` = so viele hat er in dieser Kategorie zurückgenommen. Gewertet wird genau dieser Stand.
Zeitgefühl: `timing.play {target, visible, mode, factor}` – `mode` = `up` | `down` | `fake` (Störuhr am TV) | `final`
(Schlussrunde, `factor` 2). Wer bei laufender Uhr aussetzt oder die Verbindung verliert (auch nur kurz, sobald der TV das Handy als
getrennt führt), ist für diese Runde raus (zählt als nicht gestoppt); das Handy bekommt dann `kit.wait {kind: 'idle'}`, bis die
Runde endet. Ausnahme Pause: Danach dürfen alle diese Runde neu starten, auch wer vorher raus war (`dropped` wird geleert).

Display, Silvester-Modus, Ton-Stufen und Mix-Auswahl speichert der TV (`localStorage`); die Zeichnungen bleiben im Arbeitsspeicher
des TV (die Handys holen sie nur auf Anfrage als Andenken, siehe oben).

Spielleitung: fester Platz (`leaderId`, wird mit dem Raum gespeichert). Ist ihr Handy weg oder setzt sie aus, vertritt der erste
aktive Platz (bzw. wer per `askLeader` um die Leitung gebeten hat, solange sie aussetzt – `standInId`, ebenfalls mit dem Raum
gespeichert, übersteht also einen TV-Neustart); kommt sie zurück, hat sie das Menü sofort wieder – außer die Vertretung hat
„Leitung behalten“ gewählt. Verlässt die aussetzende Leitung den Abend, leitet die Vertretung fest weiter. Setzen alle
aus, bleibt die Leitung, wo sie ist.
Gäste können um die Leitung bitten (`askLeader`), die Leitung kann sie jederzeit abgeben (`setLeader`).

Plätze: „Aktiv“ = verbunden und setzt nicht aus (`Room.isActive`). Nur aktive Plätze spielen mit: Spielstart und Spielerzahl,
im laufenden Spiel gilt ein aussetzender Platz für das Spiel als getrennt (`ctx.isConnected`). `ctx.isAway` zeigt
„setzt aus“ an und sagt Spielen, dass niemand gleich zurückkommt: Minigolf und Malen & Raten warten dann nicht ab, sondern
überspringen den Zug sofort (Minigolf mit +1 Schlag wie beim Zeitablauf). Aussetzen wird mit dem Raum gespeichert. Getrennte Plätze bleiben stehen (samt Avatar und Spielleitung). Ist der Raum voll, darf ein Platz ohne Punkte, der seit
mindestens 60 s getrennt ist, in der Lobby für einen Neuen weichen. Ist niemand verbunden und hat sich 8 Stunden nichts getan,
beginnt der TV von selbst einen neuen Abend (wie beim Laden eines alten Stands).

Zuverlässigkeit: Das Handy verbindet sich neu, wenn 9 s kein Herzschlag zurückkommt; Spielaktionen werden bis zu
8 s gepuffert und nachgeschickt. Der TV markiert ein Handy nach 12 s ohne Herzschlag als getrennt.

## App ⇄ TV-Seite (nur in der Android-App)

Neben dem WebSocket spricht die App direkt mit der TV-Seite in ihrer WebView (im Browser/Dev-Server fehlt das einfach):

| Richtung | Schnittstelle | Zweck |
|---|---|---|
| Seite → App | `window.ArenaBackup.load()` → Text, `window.ArenaBackup.save(json)` → `true/false` | Sicherung des TV-Speichers (`web/tv/backup.js`, `BackupStore.kt`): `{"v":1,"rev":<n>,"keys":{…}}`, höchstens 1 MiB, atomar geschrieben. Passt ein Eintrag nicht hinein, fehlt er und steht in `dropped` (beim Einspielen bleibt der lokale Wert stehen). Geschrieben wird nur bei echter Änderung (der Zeitstempel `savedAt` des Raums allein zählt höchstens alle 10 Minuten), im laufenden Spiel höchstens alle 30 s, bei Spielende, Ergebnis, Lobby-Änderungen und beim Verstecken der Seite sofort. Ob sich etwas geändert hat, merkt die Seite an einem Schreibzähler auf `localStorage` – ohne neues Schreiben liest sie den Speicher nicht. Nur für die eigene Seite, und nur solange der eigene Server läuft (sonst könnte unter derselben Adresse eine fremde App antworten); die WebView lädt nichts von fremden Servern. |
| App → Seite | `window.__arenaPortNote(bevorzugt, tatsächlich)` | Port war belegt → bleibender Hinweis in der Lobby. |
| App → Seite | `window.__arenaRefresh(hz)`, `__arenaBackground(bool)`, `__arenaPause()`, Ereignis `arena-network` | Bildwiederholrate, Hintergrund, Nachfrage „Beenden?“, Netzwechsel. |
| App → Seite | `window.__arenaBack(frist)` → `true/false` | Zurück-Taste: erst die Seite fragen (Probe, Rückfrage, Fernbedienungs-Menü, Spielwahl, Mix-Spielplan, Regelkarte schließen); `false` → Nachfrage „Arena beenden?“. Kommt derselbe Druck auch als Taste in der Seite an, wirkt er nur einmal. `frist` = Uhrzeit (ms) 600 ms nach dem Druck (`PagePolicy.BACK_TIMEOUT_MS`): Läuft der Aufruf erst danach (Seite hing), schließt die Seite nichts mehr und antwortet `false`. Kommt bis 150 ms nach der Frist keine Antwort (`BACK_FALLBACK_MS`), fragt die App selbst; was zuerst eintrifft – Antwort oder Frist –, entscheidet genau einmal (`BackPress`). |
| App → Seite | `window.__arenaFlush()` → `true` | „Beenden“: Seite sichert sofort über `ArenaBackup`; erst danach (oder nach 1,5 s, falls die Seite hängt) stoppt die App den Server – vorher, weil die Brücke nur bei laufendem Server annimmt. |
