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
| `/api/info` | `{"phoneUrl": "http://<LAN-IP>:8080/", "build": "…"}` – Inhalt des QR-Codes; `build` ändert sich mit jeder installierten App-Version |
| alles andere | statische Datei aus `web/` (`Cache-Control: no-store`, `X-Content-Type-Options: nosniff`) |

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
leere `strokes` = zurück zur Standard-Figur), `addWords {words[]}`, `removeWord {word}`, `game {action, …}` (an das laufende Spiel;
nur von Plätzen, die in diesem Spiel mitspielen – Zuschauer werden verworfen).

Malen & Raten: Malnachrichten des Zeichners (`stroke`, `pts`, `fill`, `undo`, `clear`, `sync`) tragen eine laufende Nummer `n`;
der TV schickt in `draw.canvas` als `ack` die höchste erhaltene Nummer mit. Das Handy übernimmt den TV-Stand nur, wenn `ack` alles
Gesendete abdeckt, sonst fragt es mit `sync` neu an (bei einer Lücke in `n` schickt der TV den Stand von sich aus).

Während des Neujahrsfeuerwerks startet `rocket` eine Rakete in der eigenen Spielerfarbe (höchstens eine je Platz in 1,2 Sekunden).

Jederzeit (Lobby, Regelkarte, Spiel – auch in der Pause –, Ergebnis, Siegerehrung; nicht während Mitternacht) schickt
`react {r}` eine Reaktion an den TV, `r` ∈ `laugh` 😂, `clap` 👏, `shock` 😱, `fire` 🔥, `poo` 💩, `cheers` 🥂
(`web/core/reactions.js`). Sie läuft nicht durch das Spiel. Drossel je Platz: höchstens eine je 700 ms; wer
10 in 10 s schickt, ist 5 s gesperrt. Verworfene Reaktionen bzw. eine ausgelöste Sperre beantwortet der TV mit
`event {event:'reactCool', ms}` (Restdauer der Sperre – das Handy zeigt sie als Füllbalken).

**Handy → TV (nur Spielleitung), in der Lobby:**
`previewGame {game}` (Spiel-ID oder null; die Auswahl sehen alle Handys als `selection`), `display {option, on}` (eco, oled oder
react = Reaktionen am TV, boolescher Wert), `season {mode}` (auto, on oder off), `mixPick {game, on}` (Spiel für den Party-Mix ab-
bzw. wieder anwählen; mindestens zwei bleiben ausgewählt, sonst lehnt der TV ab), `gallery {page}` (ab 0, null zum Schließen),
`fame {open}` (Ruhmeshalle am TV öffnen/schließen; schließt die Galerie und umgekehrt), `fameReset` (Ruhmeshalle aller Abende löschen),
`startGame {game, options}`, `startMix {count}` (3, 5 oder 7 – jeder andere Wert startet 5; nur aus den per `mixPick` ausgewählten
Spielen, die zur Spielerzahl passen), `finale` (Siegerehrung; nur wenn es Abendpunkte gibt), `resetTotals` (Abendpunkte auf 0,
Galerie und Auszeichnungen leeren; die Regelkarten erscheinen wieder), `setWifi {ssid, pass}` (WLAN-QR für Gäste; leere `ssid` blendet aus).
Ruhmeshalle und Galerie schließen sich am TV auch von selbst (OK auf der Fernbedienung, kein Handy verbunden oder 2 Minuten ohne
Bedienung durch die Spielleitung).

**Handy → TV (nur Spielleitung), sonst:**
- `pause {on?}` – im Spiel; `on` = gewünschter Zustand (Wiederholung ändert nichts), ohne `on` umschalten. Auf dem Zwischenstand
  eines Party-Mix hält bzw. löst es das automatische Weiter.
- `skip` – Zug, Runde bzw. Regelkarte überspringen; der TV nimmt höchstens eins je 600 ms an (auch nicht direkt nach Spielbeginn).
- `continue {from}` – „Weiter“ auf dem Ergebnis (`from: 'results'`) bzw. „Zurück zur Lobby“ in der Siegerehrung (`from: 'finale'`).
  Passt `from` nicht zum aktuellen Bildschirm (Doppeltipp, nachgeschickt nach Funkloch), verwirft der TV es und schickt die aktuelle
  Ansicht. In der Siegerehrung gilt „Zurück“ (auch OK auf der Fernbedienung) erst 1,5 s nach dem Sieger-Moment. Ohne `from`
  (ältere Handy-Seite) wirkt es auf den aktuellen Bildschirm.
- `abortGame {then?}` – laufendes Spiel ohne Wertung beenden. Im Party-Mix: `then: 'next'` = nur dieses Spiel überspringen
  (weiter mit dem nächsten Mix-Spiel), `then: 'finale'` = Party-Mix beenden und zur Siegerehrung (ohne Abendpunkte zurück zur Lobby);
  ohne `then` endet der Mix in der Lobby.
- `finale` – auch auf dem Zwischenstand eines Party-Mix: Mix vorzeitig beenden, direkt zur Siegerehrung.
- `kick {seat}` – Lobby oder Ergebnis, nur getrennte Plätze.
- `mute {on?}` – Ton am TV aus (`on: true`) bzw. an; ohne `on` umschalten. Gilt nur bis zum Neustart des TV bzw. bis zum neuen Abend.
- `setLeader {seat}` – Spielleitung abgeben (nur die feste Leitung, oder die Vertretung, wenn die feste weg ist; nicht im Spiel).
- `audio {kind, value}` – Ton-Stufen, jederzeit (nicht nur in der Lobby): `kind` = `music` (`off`/`quiet`/`normal`) oder `fx` (`off`/`normal`).

**TV → Handy:**
- `hb` (Antwort auf den Herzschlag), `rejoin` (TV wurde neu geladen, oder ein bekanntes Gerät gilt als getrennt, meldet sich aber →
  Handy meldet sich erneut mit `join`; ein bekanntes, als getrennt markiertes Gerät bekommt auf jede Nachricht `rejoin` statt der Beitrittsseite).
- `view {view, me, ctl, paused, react, season, …}` – was das Handy anzeigen soll. `me` = `{name, color, leader, hasAvatar}` (null ohne Platz),
  `ctl` = Status fürs Spielleitungs-Menü (`muted`; im Spiel zusätzlich `paused`, `canSkip`, `mix` = läuft im Party-Mix),
  `paused` = Pausentext, `react` = ob Reaktionen gerade angenommen werden (Schalter der Spielleitung, Mitternacht),
  `season` = Silvester-Optik an (sonst zeigt das Handy „Party-Arena“ 🎉 statt „Silvester-Arena“ 🎆).
- `event {event, …}` – z. B. `countdown {s}` (letzte 10 Sekunden), `reactCool {ms}`, `toast {text}` (kurze Meldung oben am Handy,
  etwa „Noch 10 Minuten bis Mitternacht“); Rate-Feedback der Rundenspiele als `event {kind:'feedback', text, seq}`. Auch Events
  an einen Platz tragen `me`, `ctl`, `paused`, `react` und `season`.

Ansichten des TV-Kerns (Spiele haben eigene, `<spiel>.<ansicht>`):
- `join {claimable}` (Beitrittsseite mit freien Plätzen), `nameTaken {seat}` (Name ist schon verbunden → „Platz übernehmen?“;
  ein abgelaufenes Angebot wird bei `claim {force}` mit einem frischen `nameTaken` beantwortet), `full {claimable}`,
  `replaced` (ein anderes Handy hat den Platz übernommen – per Handywechsel oder weil sich jemand mit gleichem Namen auf den
  getrennten Platz gesetzt hat).
- `lobby` mit `pages`, `page`, `fame` (Ruhmeshalle offen), `display` (`{eco, oled, react}`), `seasonMode`, `audio` (`{music, fx}`),
  `muted` (Ton am TV aus), `selection`, `leaderName`, `leaderId`, `myId`, `players` (`[{id, name, color, connected, recent, thumb}]`,
  `recent` = erst seit Kurzem getrennt → Rückfrage beim Spielstart), `games` (`[{id, title, blurb, options, playable, reason}]` – das Spiel-Emblem zeichnet das Handy selbst aus `id`),
  `mix` (`[{id, label, title, on, fits}]` – Mix-Auswahl, `fits` = passt zur Spielerzahl), `hasPoints`, `wifiSsid`, `myWords`,
  `customCount`, `total`.
- `rules {gameId, game, rules}`, `spectate {game}`, `midnight {happy}` (Jahreszahl während der Feier, sonst null).
- `results {game, gameId, place, award, scoreLabel, total, mix, highlights, away, board}` – `mix` = `{index, total, next, remaining, hold, blocked, waiting}`, `highlights` = eigene Auszeichnungen `[{title, icon}]` (`icon` = Name eines Zeichens aus `web/shared/icons.js`)
  (`blocked`: `midnight` | `away` | null).
- `finale {place, total, count, winners, awards, board}` – `winners` = Zahl der Plätze auf Rang 1 (> 1: geteilter Sieg), `awards` wie `highlights` (`[{title, icon}]`).
  `board` (Ergebnis und Siegerehrung) = Abendwertung fürs Handy: `[{id, name, color, total, place, award?}]` (`award` = Punkte aus diesem Spiel).

Spiel-Ansichten (Auswahl, Felder, die mehrere Spiele teilen): Rundenspiele (`web/games/kit/rounds.js`) schicken in jeder Ansicht
`round`, `rounds`, `label`, `score`, `game` (Titel des Spiels für die Statusleiste) und `theme` (Spiel-ID für Farben/Embleme am Handy).
Das gilt auch für die spieleigenen Ansichten der Rundenspiele (z. B. `fib.result`).
`kit.wait {kind, title, text, who?}` – `kind` = `intro` | `sent` | `reveal` | `idle` (`idle`: diese Runde gibt es für
dieses Handy nichts zu tun, z. B. Stadt-Land-Knall-Abstimmung über die eigene Antwort); bei `sent` ist `who` die Warteliste
`[{id, name, color, done}]` der verbundenen Mitspieler („Wir warten noch auf …“).
`kit.result {gained, text}` – `text` = persönliches Ergebnis `{rows: [[Bezeichnung, Wert]], notes: [Notiz]}`; eine Notiz ist
Text oder eine Liste aus Text und `{name, color}` (ausdrücklich ein Spielername, das Handy färbt nur diese). Ein schlichter
Text ist erlaubt und wird unzerlegt als Absatz gezeigt (`web/games/kit/result-lines.js`). Minigolf: `golf.wait {text, state, who, color}` –
`who`/`color` = wer gerade am Zug ist.

Display, Silvester-Modus, Ton-Stufen und Mix-Auswahl speichert der TV (`localStorage`); die Zeichnungen bleiben auf dem TV.

Spielleitung: fester Platz (`leaderId`, wird mit dem Raum gespeichert). Ist ihr Handy weg, vertritt der erste
verbundene Platz; kommt sie zurück, hat sie das Menü sofort wieder.

Plätze: Getrennte Plätze bleiben stehen (samt Avatar und Spielleitung). Ist der Raum voll, darf ein Platz ohne Punkte, der seit
mindestens 60 s getrennt ist, in der Lobby für einen Neuen weichen. Ist niemand verbunden und hat sich 8 Stunden nichts getan,
beginnt der TV von selbst einen neuen Abend (wie beim Laden eines alten Stands).

Zuverlässigkeit: Das Handy verbindet sich neu, wenn 9 s kein Herzschlag zurückkommt; Spielaktionen werden bis zu
8 s gepuffert und nachgeschickt. Der TV markiert ein Handy nach 12 s ohne Herzschlag als getrennt.
