// Malen & Raten – Schwierigkeit der Begriffe (eigenes Modul: words.js enthält nur Daten).
// Stufen: 1 = leicht, 2 = mittel, 3 = schwer.
// Handverlesen, was jedes Kind sofort malen kann bzw. was selbst geübten Zeichnern Mühe macht;
// alles andere schätzt `difficulty()` nach Länge und Wortanzahl.
const EASY_WORDS = `
Hund Katze Pferd Giraffe Elefant Pinguin Schnecke Biene Spinne Schmetterling Goldfisch Hai Kuh Schwein
Ente Frosch Igel Maus Hase Schaf Schlange Apfel Banane Ananas Erdbeere Kirsche Zitrone Wassermelone
Karotte Pilz Pizza Burger Pommes Hotdog Brezel Torte Donut Eiscreme Ei Bonbon Lutscher Haus Burg
Leuchtturm Zelt Iglu Auto Fahrrad Bus Zug Flugzeug Rakete Schiff Traktor Stuhl Tisch Bett Lampe
Fernseher Kerze Schlüssel Handy Brille Krone Hut Schuh Socke Regenschirm Fußball Gitarre Sonne
Regenbogen Wolke Blitz Baum Blume Kaktus Palme Herz Stern Mond Schneemann Luftballon Tannenbaum
Glocke Uhr Hufeisen Kleeblatt Marienkäfer Feuerwerk Partyhut Geschenk Brief Buch Bleistift Schere
Hammer Gabel Löffel Tasse Teller Leiter Würfel Drache Gespenst Roboter Dinosaurier Krokodil
Tomate Gurke Birne Kürbis Muffin Sektglas Wunderkerze Schneeflocke Fliegenpilz Trommel Anker Insel
Vulkan Berg Eule Wal Krabbe Schildkröte Ring Zahnbürste Pflaster Koffer Rucksack
Fackel Karpfen Eiswürfel Bierfass Maßkrug Bierdeckel Bierkasten Lautsprecher
`;

const HARD_WORDS = `
Countdown Mitternacht Neujahrskonzert Vorsatz Kalender Anstoßen Kuss Umarmung Fotobox Karaoke
Polonaise Limbo Wahrsagerin Zeitkapsel Schornsteinfeger Bleigießen Raclette Fondue Bowle Smoking
Glücksrad Lostrommel Nachtbus Sektpyramide Feuerwerksbatterie Tischfeuerwerk Silvesterparty
Schlafen Niesen Gähnen Lachen Weinen Backen Singen Zaubern Jonglieren Angeln Tauchen Joggen Yoga
Tanzen Wandern Schwimmen Klettern Reiten Rudern Boxen Fechten Pfeifen Klatschen Winken Stolpern
Frieren Schwitzen Telefonieren Zwinkern Armdrücken Tauziehen Purzelbaum Handstand Seilspringen
Fingerabdruck Fußabdruck Schatten Blitzableiter Bibliothek Apotheke Museum Gefängnis Krankenhaus
Supermarkt Bahnhof Flughafen Tankstelle Parkhaus Bauernhof Zahnarzt Dirigent Kellner Bauarbeiter
Gärtner Briefträger Detektiv Bodybuilder Lehrer Polizist Matrose Freiheitsstatue Eiffelturm Oase
Dschungel Fahrstuhl Rolltreppe Waage Zahnrad Ausrufezeichen Thermometer Fernbedienung Steckdose
Satellit Mikroskop Kompass Magnet Seilbahn Wohnwagen Straßenbahn Zebrastreifen Verkehrsschild
Chamäleon Faultier Maulwurf Glühwürmchen Walross Specht Elch Lama Truthahn Knoblauch Avocado
Thermoskanne Korkenzieher Schneebesen Nudelholz Wäscheklammer Kleiderbügel Taschenrechner
Walzer Schunkeln Rülpsen Pupsen Anbaggern Rosenkrieg Schmollmund
`;

const splitWords = (block) => new Set(block.split(/\s+/).filter(Boolean));
const EASY = splitWords(EASY_WORDS);
const HARD = splitWords(HARD_WORDS);
/** Handverlesene Listen (für den Test: jeder Eintrag muss in einer Wortliste stehen). */
export const LISTED = { easy: [...EASY], hard: [...HARD] };

export const LEVELS = {
  1: { label: 'leicht', mult: 1 },
  2: { label: 'mittel', mult: 1.25 },
  3: { label: 'schwer', mult: 1.5 },
};

/** Schwierigkeit eines Begriffs (auch für eigene Begriffe des Abends). */
export function difficulty(word) {
  const w = String(word ?? '').trim();
  if (EASY.has(w)) return 1;
  if (HARD.has(w)) return 3;
  const letters = [...w].filter((c) => /[\p{L}\p{N}]/u.test(c)).length;
  const parts = w.split(/[\s-]+/).filter(Boolean).length;
  if (parts >= 3 || letters >= 13) return 3;
  if (parts === 2 || letters >= 10) return 2;
  return letters <= 4 ? 1 : 2;
}
