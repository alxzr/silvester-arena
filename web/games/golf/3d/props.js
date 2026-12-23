// Alle Requisiten der Kulissen. Ein Eintrag beschreibt ein Stück; aufgestellt wird es von stage.js nach den Plänen in sets.js.
//   rad, h     Platzbedarf und Höhe
//   parts      (variante, winter) → Teile für merge(); vorn ist +z (zur Kamera)
//   variants   Zahl der Varianten · many: kommt so oft vor, dass es als Instanz gezeichnet wird statt gebacken
//   facing     hat eine Vorderseite (wird beim Streuen kaum gedreht) · shadow: false = wirft keinen Schatten
//   material   Vorgabe: bemalt · len: Länge eines Teilstücks für Stage.row()
//   lights     (variante, winter) → [[x, Höhe, z, Farbe, Stärke, Schein]] · smoke: [[x, Höhe, z]] Schornsteine
import { DARK, SNOW, NATURE } from './props-nature.js';
import { INDOOR } from './props-indoor.js';
import { TOWN } from './props-town.js';
import * as T from '../../../vendor/three.module.min.js';
import { merge, tube } from './geometry.js';

const lamp = (v, winter) => [
  [tube(5, 3.4, 62, 0, 0, 0, 8), DARK], [tube(12, 9, 8, 0, 0, 0, 8), DARK],
  [tube(9, 13, 24, 0, 62, 0, 6), [7, 4.4, 1.8]], [tube(15, 15, 3, 0, 84, 0, 6), DARK],
  [new T.ConeGeometry(19, 13, 6).translate(0, 92, 0), winter ? SNOW : '#3a3d55'],
];
const post = (v, winter) => [[tube(3, 2.6, 128, 0, 0, 0, 6), DARK], [tube(9, 6, 7, 0, 0, 0, 8), DARK], [new T.SphereGeometry(4, 7, 5).translate(0, 129, 0), winter ? SNOW : '#96773c']];

export const PROPS = {
  ...NATURE,
  ...TOWN,
  ...INDOOR,
  lamp: { rad: 24, h: 98, parts: lamp, shadow: false, facing: true, lights: () => [[0, 78, 0, '#ff9d45', 1, 190]] },
  post: { rad: 12, h: 132, parts: post, shadow: false },
};

/** Netz einer Requisite (geteilt über den Vorrat). */
export const propMesh = (pool, kind, variant, winter) => pool.get(`requisite ${kind} ${variant} ${winter}`, () => merge(PROPS[kind].parts(variant, winter)));
