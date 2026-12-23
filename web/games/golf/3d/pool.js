// Vorrat an Geometrien, Texturen und Materialien – damit der Speicher am TV (2 GB) nicht mit jeder Bahn wächst.
//
// Jede Bahn beginnt eine Generation: get() liefert Wiederverwendbares (Holz, Rasen, Tanne …) unter einem Schlüssel,
// add() meldet Einmaliges an. Steht die neue Bahn, gibt sweep() alles frei, was sie nicht mehr angefasst hat.
// Holt sich make() selbst etwas aus dem Vorrat (Material → Textur), bleibt das so lange liegen wie sein Nutzer.
// So bleibt Gemeinsames samt fertig übersetztem Shader liegen, der Rest geht sofort weg.
export class Pool {
  /** @param {object} quality Grafikstufe (support.js); nach ihr richten sich alle Materialien aus diesem Vorrat */
  constructor(quality = {}) {
    this.quality = quality;
    this.items = new Map();
    this.generation = 0;
    this.serial = 0;
    this.making = []; // Einträge, die gerade entstehen (verschachtelt)
  }

  begin() {
    this.generation++;
  }

  get(key, make) {
    let e = this.items.get(key);
    if (!e) {
      e = { value: null, generation: 0, uses: [] };
      this.making.push(e);
      try {
        e.value = make();
      } finally {
        this.making.pop();
      }
      this.items.set(key, e);
    }
    this.making[this.making.length - 1]?.uses.push(e);
    this.touch(e);
    return e.value;
  }

  touch(e) {
    e.generation = this.generation;
    for (const u of e.uses) this.touch(u);
  }

  add(value) {
    return this.get(`einmalig ${this.serial++}`, () => value);
  }

  sweep() {
    for (const [key, e] of this.items) {
      if (e.generation === this.generation) continue;
      e.value.dispose();
      this.items.delete(key);
    }
  }

  dispose() {
    this.begin();
    this.sweep();
  }
}
