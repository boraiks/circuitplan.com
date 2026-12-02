// The DIP chip model, used on the breadboard and on the parts page. Notch to the left, its
// legs in two rows at z = 4 and z = 7 (rows e and f of the board).

import * as THREE from 'three';
import type { ModelKit } from './kit.ts';

export interface ChipLeg {
  number: number;
  col: number;
  z: number;
}

export function buildChip(
  kit: ModelKit,
  chip: { marking: string; startCol: number; legs: ChipLeg[] },
  materials: THREE.MeshStandardMaterial[],
  // Lets the caller give a leg its own material, or mark its meshes for hovering.
  leg: { material?: (leg: ChipLeg) => THREE.Material; mark?: (mesh: THREE.Mesh, leg: ChipLeg) => void } = {},
): THREE.Group {
  const g = new THREE.Group();
  const x0 = chip.startCol;
  const x1 = x0 + chip.legs.length / 2 - 1;
  const bodyMat = kit.mat(0x2b2d30, { roughness: 0.75 });
  const pinMat = kit.mat(0xb8bcc2, { metalness: 0.6, roughness: 0.35 });
  const markMat = kit.mat(0x6b6e72);
  materials.push(bodyMat, pinMat, markMat);

  const body = new THREE.Mesh(kit.track(new THREE.BoxGeometry(x1 - x0 + 0.9, 0.85, 2.3)), bodyMat);
  body.position.set((x0 + x1) / 2, 0.88, 5.5);
  g.add(body);

  // Notch at the pin-1 end, dot next to pin 1.
  const notch = new THREE.Mesh(kit.track(new THREE.CircleGeometry(0.32, 20, -Math.PI / 2, Math.PI)), markMat);
  notch.rotation.x = -Math.PI / 2;
  notch.position.set(x0 - 0.45, 1.307, 5.5);
  g.add(notch);
  const dot = new THREE.Mesh(kit.track(new THREE.CircleGeometry(0.15, 16)), markMat);
  dot.rotation.x = -Math.PI / 2;
  dot.position.set(x0, 1.307, 6.3);
  g.add(dot);

  // Part number printed on top, reading left to right with the notch on the left.
  const marking = kit.printedLabel(chip.marking, x1 - x0 + 0.1, 0.62, '#c9ccd0', materials);
  marking.rotation.x = -Math.PI / 2;
  marking.position.set((x0 + x1) / 2 + 0.15, 1.31, 5.35);
  g.add(marking);

  const legGeo = kit.track(new THREE.BoxGeometry(0.26, 0.85, 0.1));
  const shoulderGeo = kit.track(new THREE.BoxGeometry(0.26, 0.1, 0.42));
  for (const l of chip.legs) {
    const side = l.z < 5.5 ? 1 : -1;
    const material = leg.material?.(l) ?? pinMat;
    const down = new THREE.Mesh(legGeo, material);
    down.position.set(l.col, 0.36, l.z);
    const shoulder = new THREE.Mesh(shoulderGeo, material);
    shoulder.position.set(l.col, 0.76, l.z + side * 0.18);
    for (const mesh of [down, shoulder]) {
      leg.mark?.(mesh, l);
      g.add(mesh);
    }
  }
  return g;
}
