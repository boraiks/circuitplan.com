// The DIP chip model, used on the breadboard and on the parts page. Notch to the left, its
// legs in two rows at z = 4 and z = 7 (rows e and f of the board), or for a wide chip at z = 2
// and z = 8 (rows c and g).

import * as THREE from 'three';
import type { ModelKit } from './kit.ts';
import type { LegMaterial } from './legs.ts';
import { strip, stripTurn } from './metal.ts';

export interface ChipLeg {
  number: number;
  col: number;
  z: number;
}

export function buildChip(
  kit: ModelKit,
  chip: { marking: string; startCol: number; legs: ChipLeg[] },
  materials: THREE.MeshStandardMaterial[],
  legMaterial: LegMaterial,
  // Lets the caller mark a leg's meshes for hovering.
  mark: (mesh: THREE.Mesh, leg: ChipLeg) => void = () => {},
): THREE.Group {
  const g = new THREE.Group();
  const x0 = chip.startCol;
  const x1 = x0 + chip.legs.length / 2 - 1;
  const zs = chip.legs.map((l) => l.z);
  const [top, bottom] = [Math.min(...zs), Math.max(...zs)];
  const mid = (top + bottom) / 2;
  const bodyMat = kit.mat(0x2b2d30, { roughness: 0.75 });
  const markMat = kit.mat(0x6b6e72);
  materials.push(bodyMat, markMat);

  const body = new THREE.Mesh(kit.track(new THREE.BoxGeometry(x1 - x0 + 0.9, 0.85, bottom - top - 0.7)), bodyMat);
  body.position.set((x0 + x1) / 2, 0.88, mid);
  g.add(body);

  // Notch at the pin-1 end, dot next to pin 1.
  const notch = new THREE.Mesh(kit.track(new THREE.CircleGeometry(0.32, 20, -Math.PI / 2, Math.PI)), markMat);
  notch.rotation.x = -Math.PI / 2;
  notch.position.set(x0 - 0.45, 1.307, mid);
  g.add(notch);
  const dot = new THREE.Mesh(kit.track(new THREE.CircleGeometry(0.15, 16)), markMat);
  dot.rotation.x = -Math.PI / 2;
  dot.position.set(x0, 1.307, bottom - 0.7);
  g.add(dot);

  // Part number printed on top, reading left to right with the notch on the left.
  const marking = kit.printedLabel(chip.marking, x1 - x0 + 0.1, 0.62, '#c9ccd0', materials);
  marking.rotation.x = -Math.PI / 2;
  marking.position.set((x0 + x1) / 2 + 0.15, 1.31, mid - 0.15);
  g.add(marking);

  // Out of the side of the body and down into the hole.
  const legGeo = strip(kit, [[-0.45, 0.8], [0, 0.8], [0, -0.065]], 0.26, 0.1, 0.24);
  for (const l of chip.legs) {
    const leg = new THREE.Mesh(legGeo, legMaterial(l.number));
    leg.rotation.y = stripTurn(l.z - mid);
    leg.position.set(l.col, 0, l.z);
    mark(leg, l);
    g.add(leg);
  }
  return g;
}
