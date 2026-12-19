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
| `/api/info` | `{"phoneUrl": "http://<LAN-IP>:8080/"}` – Inhalt des QR-Codes |
| alles andere | statische Datei aus `web/` |

## WebSocket `/ws`

**TV (Host):** `/ws?role=host` – genau einer, **nur vom Gerät selbst** (Loopback; sonst Close-Code 4001).
Eine neue Host-Verbindung ersetzt die alte (Close-Code 4000).

**Handy:** `/ws?role=player&id=<Geräte-ID>` – die ID liegt im `localStorage` des Handys,
damit ein neu geladenes Handy wieder seinen Platz bekommt. Gleiche ID ersetzt die alte Verbindung (Close-Code 4000;
das Handy zeigt dann „In einem anderen Tab geöffnet“). Fehlende `role`/`id` → Close-Code 4001.

Grenzen (beide Server gleich): nur **JSON-Objekte** werden weitergereicht (alles andere wird verworfen),
max. 1 MiB je Nachricht. Die App pingt alle 15 s (Timeout 30 s); die Handys haben zusätzlich einen eigenen
Herzschlag (`hb`) und verbinden neu, wenn 9 s nichts vom TV kommt oder der Aufbau 5 s hängt.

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

Handy → TV (alle): `hb {t}` (Herzschlag alle 3 s, `t` = Handy-Uhr), `join {name, asNew?}`, `claim {seat, force?}`
(Platz übernehmen), `rename {name}` (nur in der Lobby), `avatar {strokes, bg?, hat?}` (Striche `{c, w, p}`, optional Hintergrundfarbe, `hat: true` = trägt schon einen gemalten Partyhut; leere `strokes` = zurück zur Standard-Figur), `addWords {words[]}`, `removeWord {word}`,
`game {action, …}` (an das laufende Spiel).

Während des Neujahrsfeuerwerks startet `rocket` eine Rakete in der eigenen Spielerfarbe (höchstens eine je Platz in 1,2 Sekunden).

In der Lobby darf die Spielleitung `previewGame {game}` (Spiel-ID oder null), `display {option, on}` (eco oder oled, boolescher Wert) und `gallery {page}` (ab 0, null zum Schließen) senden. Die Lobby überträgt `selection`, `display`, `page` und `pages`. Die Zeichnungen bleiben auf dem TV.

Handy → TV (nur Spielleitung): `startGame {game, options}`, `startMix {count}`, `finale`, `abortGame`,
`pause` (umschalten), `skip` (Zug bzw. Regelkarte überspringen), `continue`, `resetTotals`, `kick {seat}` (Lobby oder Ergebnis, nur getrennte Plätze),
`mute`, `setLeader {seat}` (Spielleitung abgeben – nur die feste Leitung, oder die Vertretung, wenn die feste weg ist; nicht im Spiel), `setWifi {ssid, pass}` (WLAN-QR für Gäste; leere `ssid` blendet aus).

TV → Handy: `hb`, `view {view, me, ctl, paused, …}` (was das Handy anzeigen soll; `ctl` = Status fürs
Spielleitungs-Menü, `paused` = Pausentext), `event {event, …}` (z. B. Countdown; Rate-Feedback der Rundenspiele als `event {kind:'feedback', text, seq}`,
`toast {text}` = kurze Meldung oben am Handy, etwa „Noch 10 Minuten bis Mitternacht“),
`rejoin` (TV wurde neu geladen → Handys melden sich erneut mit `join`).

Besondere Ansichten: `nameTaken {seat}` (Name ist schon verbunden → „Platz übernehmen?“), `replaced`
(ein anderes Handy hat den Platz übernommen), `full {claimable}`.

Spielleitung: fester Platz (`leaderId`, wird mit dem Raum gespeichert). Ist ihr Handy weg, vertritt der erste
verbundene Platz; kommt sie zurück, hat sie das Menü sofort wieder.

Zuverlässigkeit: Das Handy verbindet sich neu, wenn 9 s kein Herzschlag zurückkommt; Spielaktionen werden bis zu
8 s gepuffert und nachgeschickt. Der TV markiert ein Handy nach 12 s ohne Herzschlag als getrennt.
