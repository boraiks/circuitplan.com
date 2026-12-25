// What every 3D model is made with: materials, printed labels, and a list of everything
// that has to be freed when the scene goes away.

import * as THREE from 'three';

export class ModelKit {
  private disposables: { dispose(): void }[] = [];
  // The materials of what was drawn before (renew).
  private old: { dispose(): void }[] = [];
  private renderer: THREE.WebGLRenderer;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
  }

  track<T extends { dispose(): void }>(thing: T): T {
    this.disposables.push(thing);
    return thing;
  }

  dispose(): void {
    this.renew();
    this.sweep();
  }

  // Frees the shapes and pictures, for a new model in place of this one. The materials stay until `sweep`, once the
  // new one has been drawn: the renderer throws its shaders away with the last material that needs them, and making
  // them again takes longer than all the rest.
  renew(): void {
    for (const d of this.disposables) {
      if (d instanceof THREE.Material) this.old.push(d);
      else d.dispose();
    }
    this.disposables = [];
  }

  sweep(): void {
    for (const m of this.old) m.dispose();
    this.old = [];
  }

  mat(color: number, opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    const m = this.track(new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...opts }));
    // Remember see-through parts (the LED lens) so dimming can restore them.
    m.userData.baseOpacity = m.opacity;
    m.userData.alwaysTransparent = m.transparent;
    return m;
  }

  // A texture drawn on a canvas, for the markings printed on parts. A big one, a whole board's
  // print, is kept in linear colour: the graphics card takes that several times faster than sRGB,
  // so the board shows without a stall. Its drawing then gets each colour through `ink`, which
  // turns a CSS colour into the linear one that shows as that colour.
  canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, ink: (css: string) => string) => void, { linear = false } = {}): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ink = linear ? (css: string) => `#${new THREE.Color(css).getHexString(THREE.LinearSRGBColorSpace)}` : (css: string) => css;
    draw(canvas.getContext('2d')!, ink);
    const tex = this.track(new THREE.CanvasTexture(canvas));
    tex.colorSpace = linear ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  // A flat label (transparent background) that sits on a part's surface.
  printedLabel(text: string, width: number, height: number, color: string, materials: THREE.MeshStandardMaterial[]): THREE.Mesh {
    const px = 128;
    const tex = this.canvasTexture(Math.round(width * px), Math.round(height * px), (ctx) => {
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let size = height * px * 0.62;
      ctx.font = `700 ${size}px system-ui, sans-serif`;
      while (ctx.measureText(text).width > width * px * 0.92 && size > 8) {
        size -= 2;
        ctx.font = `700 ${size}px system-ui, sans-serif`;
      }
      ctx.fillText(text, (width * px) / 2, (height * px) / 2);
    });
    const m = this.mat(0xffffff, { map: tex, transparent: true, roughness: 0.8 });
    materials.push(m);
    return new THREE.Mesh(this.track(new THREE.PlaneGeometry(width, height)), m);
  }
}
