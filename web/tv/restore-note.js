// „Abend wiederherstellen“ (ui-plan 6B): Nach einem Neustart des TV mit gespeichertem Abend steht auf dem leeren
// Spielplakat, was zurück ist (Datum, Personen, Stand) – Weitermachen ist der Normalfall, Neuanfang steht mit seiner
// Folge darunter. Nichts wird versprochen, was nicht gespeichert ist (gemalte Bilder liegen nur im Speicher).
import { esc } from './dom.js';

/** Was der gespeicherte Raum mitbringt – null, wenn es nichts wiederherzustellen gab. */
export function restoreInfo(data, room) {
  if (!data?.players?.length || !room?.players?.length) return null;
  const points = room.players.reduce((n, p) => n + (Number(p.total) || 0), 0);
  if (!points) return null; // nur Plätze, noch nichts gespielt: Die Lobby zeigt die Plätze ohnehin
  return { savedAt: Number(data.savedAt) || null, people: room.players.length, points };
}

const two = (n) => String(n).padStart(2, '0');
/** „21.12., 20:13“ */
export function savedLabel(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.getDate()}.${d.getMonth() + 1}., ${d.getHours()}:${two(d.getMinutes())} Uhr`;
}

/** Inhalt des Plakats (statt „Nächste Runde“), solange noch kein Spiel lief. */
export function restoreHtml(info, leaderName) {
  const when = info.savedAt ? `Stand vom ${savedLabel(info.savedAt)}` : 'Gespeicherter Stand';
  const stand = `${info.points} ${info.points === 1 ? 'Abendpunkt' : 'Abendpunkte'}`;
  return `<div class="poster-body restore"><span class="stamp">Abend fortgesetzt</span>
      <h2>Weiter geht’s!</h2>
      <p class="rs-facts"><b>${esc(when)}</b> · ${info.people} ${info.people === 1 ? 'Person' : 'Personen'} · ${esc(stand)}</p>
      <p>Plätze, Punkte und Sprüche sind zurück – gemalte Bilder nicht. ${leaderName ? `${esc(leaderName)} wählt` : 'Die Spielleitung wählt'} am Handy das nächste Spiel.</p>
      <p class="rs-new">Lieber neu anfangen? Spielleitung: Einstellungen → „Neuer Abend“ – dann sind alle Plätze frei und die Punkte weg.</p></div>`;
}
