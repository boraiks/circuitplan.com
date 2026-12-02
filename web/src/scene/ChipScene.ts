// One chip on its own for the parts page, standing the way datasheets draw it: seen from
// above, notch at the far end, pin 1 at the top left. The pin names are page text laid over
// the picture, so they stay sharp and can be clicked. The camera can't go below the chip:
// from underneath every pin would look mirrored.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { dipPinPosition } from '../../../core/src/dip.ts';
import { buildChip } from './chip.ts';
import { ModelKit } from './kit.ts';

export type ChipView = 'top' | 'tilted';

// Where a pin's label goes: the point, and whether the text runs to the left of it.
export interface LabelSpot {
  number: number;
  x: number;
  y: number;
  left: boolean;
}

const METAL = 0xb8bcc2;
const ACCENT = 0x0e7a62;

export class ChipScene {
  private host: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private kit: ModelKit;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  private controls: OrbitControls;
  private resize: ResizeObserver;
  private chip: THREE.Group | undefined;
  private legs = new Map<number, { material: THREE.MeshStandardMaterial; label: THREE.Vector3; middle: THREE.Vector3 }>();
  private half = 4;
  private frame = 0;
  private view: ChipView = 'tilted';

  // Called after every drawing with where the labels now belong.
  onLabels: (spots: LabelSpot[]) => void = () => {};

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.kit = new ModelKit(this.renderer);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd9dcd6, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-20, 40, 30);
    this.scene.add(sun);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.enablePan = false;
    this.controls.maxPolarAngle = Math.PI * 0.42;
    this.controls.minZoom = 0.6;
    this.controls.maxZoom = 3;
    this.controls.addEventListener('change', () => this.requestRender());

    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(host);
  }

  setChip(marking: string, pinCount: number): void {
    if (this.chip) this.scene.remove(this.chip);
    this.kit.dispose();
    this.legs.clear();
    this.half = pinCount / 2;

    const legs = Array.from({ length: pinCount }, (_, i) => {
      const at = dipPinPosition(i + 1, pinCount);
      return { number: i + 1, col: at.column, z: at.row === 'top' ? 4 : 7 };
    });
    const model = buildChip(this.kit, { marking, startCol: 0, legs }, [], {
      material: (leg) => {
        const material = this.kit.mat(METAL, { metalness: 0.6, roughness: 0.35 });
        this.legs.set(leg.number, { material, label: new THREE.Vector3(leg.col, 0.3, leg.z + (leg.z < 5.5 ? -0.55 : 0.55)), middle: new THREE.Vector3(leg.col, 0.3, 5.5) });
        return material;
      },
    });
    // Centre the chip, then a quarter turn clockwise: the notch from the left to the far end.
    model.position.set(-(this.half - 1) / 2, 0, -5.5);
    this.chip = new THREE.Group();
    this.chip.add(model);
    this.chip.rotation.y = -Math.PI / 2;
    this.scene.add(this.chip);
    this.chip.updateMatrixWorld(true);
    for (const leg of this.legs.values()) {
      model.localToWorld(leg.label);
      model.localToWorld(leg.middle);
    }
    this.setView(this.view);
  }

  setView(view: ChipView): void {
    this.view = view;
    this.camera.zoom = 1;
    this.controls.target.set(0, 0.6, 0);
    // Not exactly overhead: there the camera would not know which way is up.
    if (view === 'top') this.camera.position.set(0, 40, 0.01);
    else this.camera.position.set(-14, 30, 22);
    this.controls.update();
    this.fit();
  }

  // Colours one leg, or none.
  highlight(pin: number | null): void {
    for (const [number, leg] of this.legs) {
      const on = number === pin;
      leg.material.color.setHex(on ? ACCENT : METAL);
      leg.material.emissive.setHex(on ? ACCENT : 0x000000);
      leg.material.emissiveIntensity = on ? 0.6 : 0;
    }
    this.requestRender();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.controls.dispose();
    this.kit.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // Room for the chip and for the names on both sides of it.
  private fit(): void {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    const halfH = Math.max(this.half / 2 + 1.2, 3.4, (w < 420 ? 5.3 : 4.6) * (h / w));
    const halfW = halfH * (w / h);
    Object.assign(this.camera, { left: -halfW, right: halfW, top: halfH, bottom: -halfH });
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  private requestRender(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render(this.scene, this.camera);
      this.placeLabels();
    });
  }

  private placeLabels(): void {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    const px = (v: THREE.Vector3) => {
      const p = v.clone().project(this.camera);
      return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h };
    };
    // A name runs away from the chip: which side that is, is judged at its own leg.
    this.onLabels([...this.legs].map(([number, leg]) => ({ number, ...px(leg.label), left: px(leg.label).x < px(leg.middle).x })));
  }
}
