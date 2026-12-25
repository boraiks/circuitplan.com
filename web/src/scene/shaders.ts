import type * as THREE from 'three';

// The renderer's compileAsync, but one that gives up once the part is no longer shown: the
// renderer's own throws when a material it waits for is disposed first (another part opened, or
// the page left, before its shaders are made).
export function shadersMade(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, shown: () => boolean): Promise<boolean> {
  const waiting = renderer.compile(scene, camera);
  return new Promise((resolve) => {
    const check = () => {
      if (!shown()) return resolve(false);
      for (const material of waiting) {
        const program = (renderer.properties.get(material) as { currentProgram?: { isReady(): boolean } }).currentProgram;
        if (!program || program.isReady()) waiting.delete(material);
      }
      if (waiting.size === 0) resolve(true);
      else setTimeout(check, 4);
    };
    check();
  });
}

// OrbitControls listens to the keys of the page its canvas is on, and looks that page up again to stop. By then React has
// taken the canvas off it, so it kept listening, and with it every closed board stayed in memory.
export function keepPage(canvas: HTMLCanvasElement): void {
  const page = canvas.ownerDocument;
  canvas.getRootNode = () => page;
}
