// Materialien. Jede Oberfläche beschreibt sich einmal vollständig (Farbe, Relief, Glanz); coat() macht daraus,
// was die Grafikstufe (support.js) hergibt. Wer etwas baut, fragt also nie selbst nach der Stufe.
// Geteilt über den Vorrat, damit jede Shader-Variante nur einmal übersetzt wird.
import * as T from '../../../vendor/three.module.min.js';
import { blobTexture, reliefTexture, skyTexture, woodTexture } from './textures.js';

// ---------- Eingriffe in die Shader von three.js ----------
// Relief: Die Karten liegen flach auf dem Feld (u = x, v = y). Eine Neigung in x und y genügt, um die Normale zu kippen –
// ein Texturzugriff statt der drei einer bumpMap, und es passt sich Hügeln und Rampen an.
const RELIEF = `
#ifdef USE_NORMALMAP_OBJECTSPACE
  vec2 slope = (texture2D(normalMap, vNormalMapUv).xy * 2.0 - 1.0) * normalScale;
  normal = normalize(normal + (viewMatrix * vec4(slope.x, 0.0, slope.y, 0.0)).xyz);
#endif`;
// Glanz je Ecke: Ein Netz mischt Metall, Glas und Holz in einem Zeichenaufruf. Bis 0,6 lackiert, darüber zunehmend Metall.
const SHEEN = `
#ifdef GLOSS_PER_VERTEX
  float metal = smoothstep(0.6, 0.9, vGloss);
#endif`;
// Spiegelung in der eigenen Farbe (Gold spiegelt golden, Gummi kaum), mit etwas Weiß obendrauf
const MIRROR = T.ShaderChunk.envmap_fragment.replace(
  'envColor.xyz * specularStrength * reflectivity',
  'envColor.xyz * (diffuseColor.rgb * 1.5 + 0.08) * specularStrength * reflectivity',
);

/** Eine einzige Funktion für alle Materialien: three.js erkennt daran gleiche Programme. */
function patch(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\n#ifdef GLOSS_PER_VERTEX\nattribute float gloss;\nvarying float vGloss;\n#endif')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef GLOSS_PER_VERTEX\nvGloss = gloss;\n#endif');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n#ifdef GLOSS_PER_VERTEX\nvarying float vGloss;\n#endif')
    .replace('#include <normal_fragment_maps>', RELIEF)
    .replace('#include <specularmap_fragment>', `${SHEEN}
      float specularStrength = 1.0;
      #ifdef GLOSS_PER_VERTEX
        specularStrength = vGloss * (1.0 + 0.7 * metal);
        diffuseColor.rgb *= 1.0 - 0.45 * metal;
      #endif`)
    .replace('#include <envmap_fragment>', MIRROR)
    .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>${SHEEN}
      #ifdef GLOSS_PER_VERTEX
        roughnessFactor = mix(0.85, 0.26, min(1.0, vGloss * 1.2));
        metalnessFactor = 0.8 * metal;
      #endif`);
}

// ---------- Oberfläche → Material ----------
/**
 * @typedef {object} Surface  alles aus MeshLambertMaterial, dazu:
 * @property {T.Texture|((relief:string|null)=>T.Texture|null)} [map]  Funktion: bekommt das Relief, das sie selbst in die
 *   Farbe malen soll (die Sonne steht immer gleich), oder null, wenn der Shader es zeichnet
 * @property {string} [plain]  Farbe, falls map null liefert
 * @property {{name:string, tile:number, depth:number, step:number, scroll?:boolean}} [relief]  step: ab dieser
 *   Reliefstufe zeichnet es der Shader · tile: Feldeinheiten je Kachel · scroll: eigene Karte, die sich verschieben lässt (material.normalMap.offset)
 * @property {number|'vertex'} [gloss]  Glanz 0…1 für die ganze Fläche oder je Ecke (Attribut gloss, siehe merge())
 * @property {number} [mirror]  Stärke der Spiegelung, wenn die Fläche glänzt
 */

/** Material zu einer Oberfläche, wie es die Grafikstufe des Vorrats erlaubt. @param {Surface} o */
export function coat(pool, { map, plain, relief, gloss = 0, mirror = 1, ...rest }) {
  const look = pool.quality;
  const real = !!relief && relief.step <= look.relief;
  const options = { ...rest };
  const image = typeof map === 'function' ? map(relief && !real ? relief.name : null) : map;
  if (image) options.map = image;
  else if (plain) options.color = plain;
  if (real) {
    options.normalMap = reliefTexture(pool, relief);
    options.normalMapType = T.ObjectSpaceNormalMap;
    options.normalScale = new T.Vector2(relief.depth, relief.depth);
  }
  const shiny = gloss && look.gloss;
  const m = look.physical ? physical(options, gloss) : shiny ? polished(pool, options, gloss, mirror) : new T.MeshLambertMaterial(options);
  if (gloss === 'vertex' && (shiny || look.physical)) m.defines = { ...m.defines, GLOSS_PER_VERTEX: '' };
  if (real || shiny || look.physical) m.onBeforeCompile = patch;
  return m;
}

/** Glänzend, aber billig: Glanzlicht je Lichtquelle und ein Zugriff auf eine kleine Himmelskarte. */
const polished = (pool, options, gloss, mirror) => new T.MeshPhongMaterial({
  ...options, specular: '#8a8f9c', shininess: 70, envMap: skyTexture(pool), combine: T.AddOperation, reflectivity: (gloss === 'vertex' ? 1 : gloss) * mirror,
});

/** Volle Rechnung mit Rauheit und Umgebungslicht (die Umgebung hängt an der Szene, siehe worlds.js). */
const physical = (options, gloss) => new T.MeshStandardMaterial({
  ...options, roughness: gloss === 'vertex' ? 0.85 : 0.9 - 0.75 * gloss, envMapIntensity: gloss ? 1.6 : 0.5,
});

/** Oberfläche unter einem Schlüssel aus dem Vorrat. @param {()=>Surface} describe */
export const matte = (pool, key, describe) => pool.get(`matt ${key}`, () => coat(pool, describe()));

/** Bemalt: Farbe steckt in den Ecken. Das Arbeitspferd für Requisiten. */
export const painted = (pool) => matte(pool, 'bemalt', () => ({ vertexColors: true, side: T.DoubleSide }));
/** Wie painted, dazu Glanz je Teil: Hindernisse mit Metall, Lack und Glas. */
export const lacquered = (pool) => matte(pool, 'lackiert', () => ({ vertexColors: true, side: T.DoubleSide, gloss: 'vertex' }));
/** Wie painted, aber mit Holzmaserung (Fässer, Kisten). */
export const paintedWood = (pool) => matte(pool, 'bemaltes Holz', () => ({ vertexColors: true, map: woodTexture(pool), side: T.DoubleSide }));
/** Kantig bemalt (Tannen, Felsen). */
export const paintedFacets = (pool) => matte(pool, 'kantig', () => ({ vertexColors: true, flatShading: true, side: T.DoubleSide }));

/** Unbeleuchtet und durchsichtig, liegt flach auf dem Boden (Schatten, Pfeile, Spur). */
export const decal = (pool, key, options = {}) => pool.get(`auflage ${key}`, () => new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, ...options }));

/** Lichtschein: addiert sich auf den Hintergrund. */
export const glow = (pool, key, options = {}) => pool.get(`schein ${key}`, () => new T.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, map: blobTexture(pool), ...options }));
