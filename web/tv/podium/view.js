// 3D-Fläche des Podests: baut die Szene in Häppchen auf, zeichnet sie und gibt am Ende alles wieder frei.
// Wird erst bei Bedarf geladen (host.js), zusammen mit three.js.
import * as T from '../../vendor/three.module.min.js';
import '../../games/golf/3d/shadows.js'; // weiche Schattenkanten für wenig Geld; gilt für alle Szenen
import { PodiumScene } from './scene.js';
import { closeSurface, renderWidth } from './support.js';

export class PodiumView {
  /** @param {{surface:{canvas:HTMLCanvasElement, context:WebGL2RenderingContext}, quality:object}} o  dazu alles für PodiumScene */
  constructor({ surface, ...o }) {
    this.surface = surface;
    this.quality = o.quality;
    const r = (this.renderer = new T.WebGLRenderer({ ...surface, antialias: o.quality.aa }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFShadowMap;
    r.toneMapping = T.NoToneMapping; // Spielerfarben und Gesichter sollen aussehen wie überall in der App
    const w = renderWidth(o.quality);
    r.setSize(w, Math.round((w * 9) / 16), false);
    this.scene = new PodiumScene(o);
    this.frames = 0;
  }

  /**
   * Aufbauen, ohne den Ton oder die Uhr aufzuhalten: nach jedem Häppchen kommt das nächste Bild der Seite dran, Shader
   * übersetzt der Treiber nebenher. @param {()=>Promise<boolean>} pause  wartet ein Bild ab; false = wird nicht mehr gebraucht
   */
  async prepare(pause) {
    const { scene, renderer } = this;
    for (const step of scene.steps()) {
      step();
      if (!await pause()) return false;
    }
    scene.update(1e9); // alles sichtbar, damit jeder Shader und das Bild vorab im Grafikspeicher landen
    renderer.initTexture(scene.map);
    if (!await pause()) return false;
    renderer.compile(scene.root, scene.camera);
    // nicht compileAsync: das fragt weiter nach, wenn die Fläche inzwischen schon freigegeben ist
    do if (!await pause()) return false; while (!renderer.info.programs.every((p) => p.isReady()));
    renderer.render(scene.root, scene.camera);
    return pause();
  }

  draw(t) {
    this.scene.update(t);
    this.renderer.render(this.scene.root, this.scene.camera);
    this.frames++;
  }

  /** Fuß jedes Kartons auf dem Bildschirm, siehe PodiumScene.foot(). */
  feet() {
    return this.scene.order.map((_, i) => this.scene.foot(i));
  }

  /** Fertiges Bild in eine gewöhnliche Leinwand übernehmen (gleich nach draw() aufrufen). */
  copyTo(canvas) {
    const { canvas: gl } = this.surface;
    canvas.width = gl.width;
    canvas.height = gl.height;
    canvas.getContext('2d').drawImage(gl, 0, 0);
  }

  /**
   * Endbild in Schichten: die Bühne ohne Figuren (ihr Schatten bleibt) und jede Figur einzeln ausgeschnitten. So kann sich
   * später noch jemand rühren, ohne dass die Grafikfläche offen bleibt. Ausgeschnitten wird entlang der Umrisse im fertigen
   * Bild – ohne Auslesen aus dem Grafikspeicher. @returns {{base:HTMLCanvasElement, figures:HTMLCanvasElement[]}}
   */
  layers(t) {
    const { scene, renderer, surface: { canvas: gl } } = this;
    const k = gl.width / 1920;
    this.draw(t);
    const figures = scene.outlines().map(({ tris, foot }) => {
      const xs = tris.flatMap((p) => [p[0], p[2], p[4]]);
      const ys = tris.flatMap((p) => [p[1], p[3], p[5]]);
      // gerade Zahlen: Bei 1280 Bildpunkten Breite liegt die Schicht so auf ganzen Bühnen-px, und beim Umschalten ruckt nichts
      const even = (n) => 2 * Math.floor(n / 2);
      const [x, y] = [even(Math.min(...xs) * k - 1), even(Math.min(...ys) * k - 1)];
      const c = document.createElement('canvas');
      c.width = even(Math.max(...xs) * k + 3) - x;
      c.height = even(Math.max(...ys) * k + 3) - y;
      const g = c.getContext('2d');
      g.setTransform(k, 0, 0, k, -x, -y);
      g.beginPath();
      for (const [ax, ay, bx, by, cx, cy] of tris) { // alle gleich herum, sonst heben sich Vorder- und Rückseite auf
        const turn = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) < 0;
        g.moveTo(ax, ay);
        g.lineTo(turn ? cx : bx, turn ? cy : by);
        g.lineTo(turn ? bx : cx, turn ? by : cy);
        g.closePath();
      }
      g.fill();
      g.lineWidth = 0.7; // haarfeine Fugen zwischen den Dreiecken schließen
      g.stroke();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.drawImage(gl, -x, -y);
      const px = (n) => `${(n / k).toFixed(2)}px`;
      c.style.cssText = `left:${px(x)};top:${px(y)};width:${px(c.width)};height:${px(c.height)};transform-origin:${(foot[0] - x / k).toFixed(1)}px ${(foot[1] - y / k).toFixed(1)}px`;
      return c;
    });
    scene.hideFigures(true);
    renderer.render(scene.root, scene.camera);
    const base = document.createElement('canvas');
    this.copyTo(base);
    scene.hideFigures(false);
    return { base, figures };
  }

  dispose() {
    this.scene.dispose();
    this.renderer.dispose();
    closeSurface(this.surface);
  }
}
