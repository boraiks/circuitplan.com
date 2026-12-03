// A small chip on its adapter board, used on the breadboard and on the parts page. Sizes in hole
// pitches: the board is 11 x 10 mm on two pin headers, the chip 4.9 x 3.9 mm with its legs 1.27 mm
// apart and 6 mm across (TI drawing D0008A). Lies like a DIP: pin 1 at the bottom left, rows at
// z = 4 and z = 7.

import * as THREE from 'three';
import type { ChipLeg } from './chip.ts';
import type { ModelKit } from './kit.ts';
import type { LegMaterial } from './legs.ts';
import { strip, stripTurn } from './metal.ts';

export const ADAPTER_HEIGHT = { bottom: 0, top: 2.35 };

const MIDDLE = 5.5;
// The plastic of the headers, then the board on top of it.
const HEADER = 1;
const BOARD = 0.63;
const TOP = HEADER + BOARD;
const CHIP = { length: 1.93, width: 1.54, height: 0.55, pitch: 0.5, span: 2.36 };

export function buildAdapter(
  kit: ModelKit,
  chip: { marking: string; startCol: number; legs: ChipLeg[]; drop?: number },
  materials: THREE.MeshStandardMaterial[],
  legMaterial: LegMaterial,
  mark: (mesh: THREE.Mesh, leg: ChipLeg) => void = () => {},
): THREE.Group {
  const g = new THREE.Group();
  const half = chip.legs.length / 2;
  const cx = chip.startCol + (half - 1) / 2;
  const own = (color: number, opts: THREE.MeshStandardMaterialParameters = {}) => {
    const m = kit.mat(color, opts);
    materials.push(m);
    return m;
  };
  const green = own(0x1f7a4d, { roughness: 0.55 });
  const track = own(0x2f9a66, { roughness: 0.5 });
  const plastic = own(0x2b2d30, { roughness: 0.75 });
  const gold = own(0xc9a24a, { metalness: 0.3, roughness: 0.6 });
  const dotMat = own(0x8a8d91);
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(kit.track(new THREE.BoxGeometry(w, h, d)), m);
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };
  const flat = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(kit.track(geo), m);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };

  box(11 / 2.54, BOARD, 10 / 2.54, green, cx, HEADER + BOARD / 2, MIDDLE);
  for (const z of new Set(chip.legs.map((l) => l.z))) box(half, HEADER, 0.96, plastic, cx, HEADER / 2, z);

  const drop = chip.drop ?? 0.065;
  // Out of the chip, down to the board and a little along it.
  const wing = strip(kit, [[-0.5, 0.34], [-0.27, 0.34], [-0.17, 0.045], [0.02, 0.045]], 0.19, 0.07, 0.1);
  for (const l of chip.legs) {
    const bottom = l.z > MIDDLE;
    const side = bottom ? 1 : -1;
    const legX = cx + (l.col - cx) * CHIP.pitch;
    const legZ = MIDDLE + side * (CHIP.span / 2);
    const material = legMaterial(l.number);

    // Pin 1 has a square pad, the others a round one.
    if (l.number === 1) flat(new THREE.PlaneGeometry(0.62, 0.62), gold, l.col, TOP + 0.004, l.z);
    else flat(new THREE.CircleGeometry(0.31, 40), gold, l.col, TOP + 0.004, l.z);

    const pin = box(0.25, TOP + 0.14 + drop, 0.25, material, l.col, (TOP + 0.14 - drop) / 2, l.z);
    // From the pin to the chip's leg.
    const [dx, dz] = [legX - l.col, legZ - l.z];
    const line = flat(new THREE.PlaneGeometry(Math.hypot(dx, dz), 0.13), track, (legX + l.col) / 2, TOP + 0.002, (legZ + l.z) / 2);
    line.rotation.z = -Math.atan2(dz, dx);

    const leg = new THREE.Mesh(wing, material);
    leg.rotation.y = stripTurn(side);
    leg.position.set(legX, TOP, legZ);
    g.add(leg);
    for (const mesh of [pin, leg]) mark(mesh, l);
  }

  // Numbers at the two ends of each row, the way these boards print them.
  for (const l of chip.legs) {
    if (l.col !== chip.startCol) continue;
    const label = kit.printedLabel(String(l.number), 0.4, 0.5, '#f2f4f0', materials);
    label.rotation.x = -Math.PI / 2;
    label.position.set(l.col - 0.46, TOP + 0.005, l.z);
    g.add(label);
  }

  const y = TOP + 0.08;
  box(CHIP.length, CHIP.height, CHIP.width, plastic, cx, y + CHIP.height / 2, MIDDLE);
  flat(new THREE.CircleGeometry(0.11, 16), dotMat, cx - CHIP.length / 2 + 0.22, y + CHIP.height + 0.006, MIDDLE + CHIP.width / 2 - 0.22);
  const marking = kit.printedLabel(chip.marking, CHIP.length - 0.2, 0.5, '#c9ccd0', materials);
  marking.rotation.x = -Math.PI / 2;
  marking.position.set(cx, y + CHIP.height + 0.008, MIDDLE - 0.12);
  g.add(marking);
  return g;
}
