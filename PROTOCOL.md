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
100.64/10 und IPv6 fc00::/7, fe80::/10 → 403. Die `Host`-Kopfzeile muss eine IP-Adresse, `localhost`, ein einteiliger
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
- Geräte-ID: 1–64 druckbare ASCII-Zeichen ohne Leerzeichen, sonst 4001.
- **Drossel je Handy:** Vorrat 200 Nachrichten, 100 je Sekunde nachgefüllt; jede angefangenen 16 KiB zählen
  als eine weitere Nachricht. Überschuss wird still verworfen, die Verbindung bleibt.
- **Sendepuffer je Verbindung:** Wer nicht mehr liest (Handy im Funkloch), wird bei vollem Puffer hart getrennt,
  statt die Weiterleitung an alle anderen aufzuhalten.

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

Handy → TV (alle): `hb {t}` (Herzschlag alle 3 s, `t` = Handy-Uhr), `hello` (Handy ohne Platz fragt die Beitrittsseite samt freier Plätze an), `join {name, asNew?}`, `claim {seat, force?}`
(Platz übernehmen), `rename {name}` (nur in der Lobby), `avatar {strokes, bg?, hat?}` (Striche `{c, w, p}`, optional Hintergrundfarbe, `hat: true` = trägt schon einen gemalten Partyhut; leere `strokes` = zurück zur Standard-Figur), `addWords {words[]}`, `removeWord {word}`,
`game {action, …}` (an das laufende Spiel).
Malen & Raten: Malnachrichten des Zeichners (`stroke`, `pts`, `fill`, `undo`, `clear`, `sync`) tragen eine laufende Nummer `n`; der TV schickt in `draw.canvas` als `ack` die höchste erhaltene Nummer mit. Das Handy übernimmt den TV-Stand nur, wenn `ack` alles Gesendete abdeckt, sonst fragt es mit `sync` neu an (bei einer Lücke in `n` schickt der TV den Stand von sich aus).

Während des Neujahrsfeuerwerks startet `rocket` eine Rakete in der eigenen Spielerfarbe (höchstens eine je Platz in 1,2 Sekunden).

Jederzeit (Lobby, Regelkarte, Spiel – auch in der Pause –, Ergebnis, Siegerehrung; nicht während Mitternacht) schickt
`react {r}` eine Reaktion an den TV, `r` ∈ `laugh` 😂, `clap` 👏, `shock` 😱, `fire` 🔥, `poo` 💩, `cheers` 🥂
(`web/core/reactions.js`). Sie läuft nicht durch das Spiel. Drossel je Platz: höchstens eine je 700 ms; wer
10 in 10 s schickt, ist 5 s gesperrt. Verworfene Reaktionen bzw. eine ausgelöste Sperre beantwortet der TV mit
`event {event:'reactCool', ms}` (Restdauer der Sperre – das Handy zeigt sie als Füllbalken). Nachrichten des TV an einen Platz (`view`,
`event`) tragen `react` (boolean): ob Reaktionen gerade angenommen werden (Schalter der Spielleitung, Mitternacht).

In der Lobby darf die Spielleitung `previewGame {game}` (Spiel-ID oder null; die Auswahl sehen alle Handys als `selection`), `display {option, on}` (eco, oled oder react = Reaktionen am TV, boolescher Wert), `season {mode}` (auto, on oder off), `mixPick {game, on}` (Spiel für den Party-Mix ab- bzw. wieder anwählen; mindestens zwei bleiben ausgewählt, sonst lehnt der TV ab), `gallery {page}` (ab 0, null zum Schließen), `fame {open}` (Ruhmeshalle am TV öffnen/schließen; schließt die Galerie und umgekehrt) und `fameReset` (Ruhmeshalle aller Abende löschen) senden. Die Lobby überträgt `selection`, `display` (`{eco, oled, react}`), `seasonMode`, `audio`, `page`, `pages`, `fame` (Ruhmeshalle offen) und `mix` (`[{id, icon, label, title, on, fits}]` – Mix-Auswahl, `fits` = passt zur Spielerzahl). Display, Silvester-Modus, Ton und Mix-Auswahl speichert der TV (`localStorage`); am Handy stellt die Spielleitung sie im Einstellungsblatt bzw. in der Party-Mix-Karte ein. Ton: `audio {kind, value}` mit `kind` = `music` (`off`/`quiet`/`normal`) oder `fx` (`off`/`normal`); die Stufen speichert der TV (`audio` in der Lobby-Ansicht). Die Zeichnungen bleiben auf dem TV.

Handy → TV (nur Spielleitung): `startGame {game, options}`, `startMix {count}` (3, 5 oder 7; nur aus den per `mixPick` ausgewählten Spielen, die zur Spielerzahl passen), `finale`, `abortGame`,
`pause {on?}` (`on` = gewünschter Zustand, Wiederholung ändert nichts; ohne `on` umschalten), `skip` (Zug bzw. Regelkarte überspringen), `continue`, `resetTotals`, `kick {seat}` (Lobby oder Ergebnis, nur getrennte Plätze),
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
