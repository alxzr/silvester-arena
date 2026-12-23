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

  dispose() {
    this.scene.dispose();
    this.renderer.dispose();
    closeSurface(this.surface);
  }
}
