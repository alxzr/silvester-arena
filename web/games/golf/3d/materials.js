// Materialien: bewusst nur Lambert und Basic (gemessen: mehr schafft der TV nicht mit 60 Bildern pro Sekunde).
// Geteilt über den Vorrat, damit jede Shader-Variante nur einmal übersetzt wird.
import * as T from '../../../vendor/three.module.min.js';
import { blobTexture, woodTexture } from './textures.js';

/** Mattes Material unter einem Schlüssel. */
export const matte = (pool, key, options) => pool.get(`matt ${key}`, () => new T.MeshLambertMaterial(options()));

/** Bemalt: Farbe steckt in den Ecken. Das Arbeitspferd für Requisiten und Hindernisse. */
export const painted = (pool) => matte(pool, 'bemalt', () => ({ vertexColors: true, side: T.DoubleSide }));
/** Wie painted, aber mit Holzmaserung (Fässer, Kisten). */
export const paintedWood = (pool) => matte(pool, 'bemaltes Holz', () => ({ vertexColors: true, map: woodTexture(pool), side: T.DoubleSide }));
/** Kantig bemalt (Tannen, Felsen). */
export const paintedFacets = (pool) => matte(pool, 'kantig', () => ({ vertexColors: true, flatShading: true, side: T.DoubleSide }));

/** Unbeleuchtet und durchsichtig, liegt flach auf dem Boden (Schatten, Pfeile, Spur). */
export const decal = (pool, key, options = {}) => pool.get(`auflage ${key}`, () => new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, ...options }));

/** Lichtschein: addiert sich auf den Hintergrund. */
export const glow = (pool, key, options = {}) => pool.get(`schein ${key}`, () => new T.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, map: blobTexture(pool), ...options }));
