// The legs of every 3D model. A model asks here for the material of each of its legs, so that
// on the parts page the chosen leg itself turns green and its name finds the leg's tip. Every
// builder (buildPart, buildChip, buildDevice) takes this as a required argument: a new model
// can't be added without it.

import * as THREE from 'three';
import type { ModelKit } from './kit.ts';

export type LegMaterial = (leg: number) => THREE.MeshStandardMaterial;

// The plastic round one pin of a board's header, of this colour: on the parts page it turns green
// with its pin. Where a model is given none, the header is one plastic for all pins.
export type HousingMaterial = (leg: number, color: number) => THREE.MeshStandardMaterial;

const METAL = 0xb8bcc2;
const ACCENT = 0x0e7a62;
const metal = (kit: ModelKit) => kit.mat(METAL, { metalness: 0.5, roughness: 0.5 });

// On the breadboard all legs of a part are one metal, dimmed together with the part.
export function plainLegs(kit: ModelKit, materials: THREE.MeshStandardMaterial[]): LegMaterial {
  const material = metal(kit);
  materials.push(material);
  return () => material;
}

// On the parts page every leg has a material of its own.
export class LegPaint {
  private kit: ModelKit;
  private materials = new Map<number, THREE.MeshStandardMaterial>();
  private housings = new Map<number, THREE.MeshStandardMaterial>();

  constructor(kit: ModelKit) {
    this.kit = kit;
  }

  material: LegMaterial = (leg) => {
    let material = this.materials.get(leg);
    if (!material) {
      material = metal(this.kit);
      this.materials.set(leg, material);
    }
    return material;
  };

  housing: HousingMaterial = (leg, color) => {
    let material = this.housings.get(leg);
    if (!material) {
      material = this.kit.mat(color, { roughness: 0.8 });
      material.userData.rest = color;
      this.housings.set(leg, material);
    }
    return material;
  };

  paint(leg: number, on: boolean): void {
    const material = this.material(leg);
    material.color.setHex(on ? ACCENT : METAL);
    material.emissive.setHex(on ? ACCENT : 0x000000);
    material.emissiveIntensity = on ? 0.6 : 0;
    const housing = this.housings.get(leg);
    if (!housing) return;
    housing.color.setHex(on ? ACCENT : housing.userData.rest);
    housing.emissive.setHex(on ? ACCENT : 0x000000);
    housing.emissiveIntensity = on ? 0.35 : 0;
  }

  // The lowest point of a leg, measured on the model itself.
  tip(model: THREE.Object3D, leg: number): THREE.Vector3 {
    const material = this.material(leg);
    const points: THREE.Vector3[] = [];
    model.updateMatrixWorld(true);
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.material !== material) return;
      const at = o.geometry.getAttribute('position');
      for (let i = 0; i < at.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld));
    });
    if (points.length === 0) throw new Error(`Leg ${leg} of this model was not drawn with its own material.`);
    const low = Math.min(...points.map((p) => p.y));
    const end = points.filter((p) => p.y < low + 0.03);
    return end.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(end.length);
  }
}
