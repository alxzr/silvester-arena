// Weiche Schattenkanten für wenig Geld: 9 statt der 16 Zugriffe auf die Schattenkarte von PCFSoftShadowMap, im Bild kaum
// zu unterscheiden. Der Schattenfilter läuft auf fast jedem Pixel und ist dort der größte einzelne Posten.
// Ersetzt den Zweig PCFShadowMap von three.js 0.160; muss geladen sein, bevor das erste Programm übersetzt wird.
import * as T from '../../../vendor/three.module.min.js';

const START = '#if defined( SHADOWMAP_TYPE_PCF )\n\t\t\tvec2 texelSize';
const END = '#elif defined( SHADOWMAP_TYPE_PCF_SOFT )\n\t\t\tvec2 texelSize';
const chunk = T.ShaderChunk.shadowmap_pars_fragment;
const from = chunk.indexOf(START);
const to = chunk.indexOf(END);
const tap = (x, y) => `texture2DCompare(shadowMap, mid + texel * vec2(${x}.0, ${y}.0), shadowCoord.z)`;
const row = (y) => `dot(wx, vec3(${[-1, 0, 1].map((x) => tap(x, y)).join(', ')}))`;

/** Passt die Stelle in three.js noch? (Sonst bliebe es beim härteren Filter von three.js.) */
export const PATCHED = from >= 0 && to > from;
if (PATCHED) {
  // 3 × 3 Texel, am Rand nach der Lage zwischen den Texeln gewichtet: keine Treppen
  T.ShaderChunk.shadowmap_pars_fragment = `${chunk.slice(0, from)}#if defined( SHADOWMAP_TYPE_PCF )
      vec2 texel = 1.0 / shadowMapSize;
      vec2 at = shadowCoord.xy * shadowMapSize;
      vec2 f = fract(at);
      vec2 mid = (floor(at) + 0.5) * texel;
      vec3 wx = vec3(1.0 - f.x, 1.0, f.x);
      vec3 wy = vec3(1.0 - f.y, 1.0, f.y);
      shadow = dot(wy, vec3(${[-1, 0, 1].map(row).join(', ')})) * 0.25;
    ${chunk.slice(to)}`;
}
