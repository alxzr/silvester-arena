// Standard-Begriffe für Malen & Raten. Eigene Begriffe kommen zur Laufzeit dazu.

export const SILVESTER_WORDS = `
Feuerwerk Rakete Wunderkerze Sektglas Sektflasche Korken Countdown Mitternacht Konfetti
Luftschlange Partyhut Tröte Glücksschwein Kleeblatt Schornsteinfeger Hufeisen Marienkäfer
Bleigießen Raclette Fondue Berliner Pfannkuchen Bowle Neujahrskonzert Vorsatz Kalender
Uhr Glocke Böller Fontäne Feuerwerksbatterie Silvesterparty Tanzfläche Discokugel Luftballon
Schneemann Schneeflocke Schlitten Mütze Schal Handschuhe Kamin Lebkuchen Glühwein Tannenbaum
Sternschnuppe Mond Sterne Champagner Anstoßen Kuss Umarmung Fotobox Karaoke Diskothek
`;

export const EVERYDAY_WORDS = `
Hund Katze Pferd Giraffe Elefant Pinguin Eisbär Krokodil Schildkröte Schnecke Biene Spinne
Schmetterling Delfin Hai Oktopus Qualle Eule Papagei Flamingo Kuh Schwein Huhn Ente Frosch
Igel Eichhörnchen Fuchs Wolf Bär Löwe Zebra Kamel Känguru Koala Affe Maus Ratte Hase Schaf
Apfel Banane Ananas Erdbeere Kirsche Zitrone Wassermelone Karotte Brokkoli Pilz Kartoffel
Pizza Burger Pommes Hotdog Brezel Croissant Torte Muffin Donut Eiscreme Spaghetti Sushi
Popcorn Schokolade Käse Ei Toast Suppe Salat Kaffee Tee Milch Honig Bonbon Lutscher
Haus Burg Leuchtturm Brücke Kirche Zelt Iglu Hochhaus Windmühle Pyramide Eiffelturm Garage
Auto Fahrrad Motorrad Bus Zug Flugzeug Hubschrauber Rakete Schiff U-Boot Traktor Feuerwehr
Polizeiauto Krankenwagen Skateboard Roller Heißluftballon Seilbahn Kinderwagen Einkaufswagen
Stuhl Tisch Bett Sofa Lampe Fernseher Kühlschrank Waschmaschine Toaster Staubsauger Badewanne
Dusche Toilette Spiegel Schrank Regal Teppich Fenster Tür Treppe Schlüssel Wecker Kerze
Handy Laptop Kopfhörer Kamera Fernbedienung Drucker Tastatur Batterie Glühbirne Steckdose
Schere Hammer Säge Schraube Bohrmaschine Pinsel Bleistift Radiergummi Lineal Buch Brief
Brille Uhr Ring Krone Hut Schuh Stiefel Socke Hose Kleid Krawatte Regenschirm Rucksack Koffer
Fußball Tennis Basketball Golf Bowling Schach Würfel Puzzle Drachen Schaukel Rutsche Trampolin
Gitarre Klavier Trommel Geige Trompete Mikrofon Flöte Harfe
Sonne Regen Gewitter Blitz Regenbogen Wolke Schnee Tornado Vulkan Berg Insel Wüste Wasserfall
Baum Blume Kaktus Palme Rose Sonnenblume Blatt Gras Wald See Fluss Strand Muschel Welle
Pirat Ritter Prinzessin Zauberer Hexe Vampir Gespenst Roboter Astronaut Alien Dinosaurier
Drache Einhorn Meerjungfrau Superheld Clown Koch Arzt Feuerwehrmann Polizist Lehrer
Zahnbürste Seife Handtuch Föhn Kamm Pflaster Spritze Thermometer Zahnarzt Krankenhaus
Schatzkarte Schatztruhe Anker Kompass Fernglas Lupe Magnet Laterne Taschenlampe Lagerfeuer
Angeln Schwimmen Tauchen Skifahren Snowboard Schlittschuh Wandern Joggen Yoga Tanzen
Schlafen Niesen Gähnen Lachen Weinen Kochen Grillen Backen Malen Singen Zaubern Jonglieren
Ampel Verkehrsschild Zebrastreifen Tankstelle Parkhaus Bahnhof Flughafen Supermarkt Zoo
Bauernhof Spielplatz Kino Zirkus Achterbahn Riesenrad Karussell Schwimmbad Bibliothek
Briefkasten Mülleimer Gießkanne Schubkarre Vogelscheuche Gartenzwerg Hängematte Grill
Herz Stern Blitzableiter Fingerabdruck Fußabdruck Schatten Spiegelei Sandburg Seifenblase
`;

function parse(block) {
  return block.split(/\s+/).map((w) => w.trim()).filter(Boolean);
}

/** Standardpool ohne Duplikate. */
export const DEFAULT_WORDS = [...new Set([...parse(SILVESTER_WORDS), ...parse(EVERYDAY_WORDS)])];

/** „Für Erwachsene“: frech, aber malbar – ein Begriff pro Zeile (Mehrwortbegriffe erlaubt). */
export const ADULT_WORDS = `
Kater
Junggesellenabschied
Blind Date
Speed-Dating
Knutschfleck
Flaschendrehen
Strip-Poker
Nacktbaden
FKK-Strand
Sauna
Wasserbett
Dessous
Handschellen
Kondom
Hochzeitsnacht
Flitterwochen
Ehekrach
Schwiegermutter
Liebeskummer
Liebesbrief
Candle-Light-Dinner
Bierbauch
Glatze
Toupet
Botox
Schönheits-OP
Betriebsfeier
Kneipentour
Bierpong
Trinkspiel
Schnapsglas
Tequila
Türsteher
Ausnüchterungszelle
Lottogewinn
Dating-App
Hexenschuss
Schnarchen
Weinprobe
Whirlpool
Massage
Tattoo
Piercing
Sektfrühstück
Lippenstift
Stöckelschuh
Bademantel
Kuschelecke
Pole-Dance
Liebesschloss
Rotweinflasche
Knutschen
Seidenbettwäsche
Augenbinde
Federboa
Champagnerdusche
Rosenblätter
Hotelbett
Kuss-Mund
Body-Shot
`;

/** Silvester & Party (für die Silvesterzeit). */
export const PARTY_WORDS = [...new Set(parse(SILVESTER_WORDS))];

export const ADULT = [...new Set(ADULT_WORDS.split('\n').map((w) => w.trim()).filter(Boolean))];
