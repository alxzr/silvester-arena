// Papierfetzen und Staub für Pointen (Stempel bei Flunkerfakten, Knall bei Stadt, Land, Knall).
// Wenige kleine Elemente, bewegt nur per transform/opacity (CSS: .kit-scraps in web/tv/tv.css) und nach einem
// Durchlauf unsichtbar. Bei body.eco und reduzierter Bewegung gar nicht zu sehen.

/** Ruhige Darstellung? (Effekte reduziert, Automatik ab Stufe 1 oder „Bewegung reduzieren“) */
export const calm = () => !!globalThis.document?.body?.classList.contains('eco') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Fetzen und Staubwolken, die aus der Mitte des Elternelements auseinanderfliegen.
 * @param {{bits:number, dust:number, rx:number, ry:number, fall?:number, size?:number, puff?:number, at?:number,
 *   dur?:number, colors:string[]}} o  rx, ry: Flugweite (px), fall: so tief sinken die Fetzen danach, size: Kantenlänge eines
 *   Fetzens, puff: Durchmesser einer Wolke, at: Start in s, dur: Dauer in s (Farbe des Staubs: --dust als „r, g, b“)
 */
export function scrapsHtml({ bits, dust, rx, ry, fall = 120, size = 26, puff = 200, at = 0, dur = 1.1, colors }) {
  // Goldener Schnitt statt Zufall: gleichmäßig gestreut und bei jedem Mal gleich gut
  const spread = (i, k) => (i * k) % 1;
  const px = (v) => `${v.toFixed(0)}px`;
  const scraps = Array.from({ length: bits }, (_, i) => {
    const a = ((i + 0.5 * spread(i, 0.618)) / bits) * Math.PI * 2;
    const far = 0.62 + 0.38 * spread(i + 1, 0.618);
    const w = size * (0.7 + 0.6 * spread(i, 0.382));
    return `<i style="--x:${px(Math.cos(a) * rx * far)};--y:${px(Math.sin(a) * ry * far)};--fall:${px(fall * (0.7 + 0.5 * spread(i, 0.7)))};--r:${i % 2 ? '-' : ''}${160 + Math.round(200 * spread(i, 0.45))}deg;width:${px(w)};height:${px(size * (i % 3 ? 0.62 : 0.95))};margin-left:${px(-w / 2)};background:${colors[i % colors.length]}"></i>`;
  });
  const puffs = Array.from({ length: dust }, (_, i) => {
    const a = ((i + 0.25) / dust) * Math.PI * 2;
    return `<b style="--x:${px(Math.cos(a) * rx * 0.6)};--y:${px(Math.sin(a) * ry * 0.6)};width:${px(puff)};height:${px(puff)};margin:${px(-puff / 2)}"></b>`;
  });
  return `<span class="kit-scraps" style="--at:${at.toFixed(2)}s;--dur:${dur}s" aria-hidden="true">${puffs.join('')}${scraps.join('')}</span>`;
}
