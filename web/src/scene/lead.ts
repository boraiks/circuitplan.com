// What brings the power to a finished board: the leads of the supply, each from its hole in a rail
// over the nearer edge of the breadboard, and the USB cable of a controller board. They go on to
// things that are not in the picture, so they are short and fade out.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { wire } from './metal.ts';
import type { ModelKit } from './kit.ts';
import type { UsbShape } from './usb.ts';

// How much of a lead fades, from its far end.
const FADE = 0.28;

// A round cable through those points, gone at the last one.
function fading(kit: ModelKit, points: THREE.Vector3[], radius: number, color: number, materials: THREE.MeshStandardMaterial[]): THREE.Mesh {
  const [along, sides] = [72, 14];
  const geo = kit.track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, false, 'centripetal'), along, radius, sides, false));
  const colours = new Float32Array(geo.attributes.position.count * 4).fill(1);
  for (let i = 0; i <= along; i++) {
    const left = THREE.MathUtils.smoothstep((1 - i / along) / FADE, 0, 1);
    for (let k = 0; k <= sides; k++) colours[(i * (sides + 1) + k) * 4 + 3] = left;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 4));
  const material = kit.mat(color, { roughness: 0.5, transparent: true, vertexColors: true });
  materials.push(material);
  return new THREE.Mesh(geo, material);
}

// How a lead goes: how far out from its hole and how high, the same for every one of a kind, so that
// two of them are the same shape side by side. Over the far edge of the breadboard it rises
// straight; over the near one it hangs down in front, so that its name is not on its own hole. The
// last but one is where its name goes.
type Way = readonly (readonly [number, number])[];
const THIN: Record<'far' | 'near', Way> = {
  far: [[0.12, 0.9], [1.1, 1.4], [2.2, 1.95], [3.4, 2.55], [4.9, 3.3]],
  near: [[0.06, 0.9], [0.9, 1.25], [2.6, 1.1], [3.55, -0.55], [3.85, -2.8]],
};
// The same from the back of a clip, which points from the wire it holds towards the first of these.
const CLIPPED: Record<'far' | 'near', Way> = {
  far: [[3.9, 3.15], [4.75, 3.48], [5.55, 3.79], [7.05, 4.38]],
  near: [[4.08, 2.23], [4.88, 2.05], [5.53, 0.85], [5.78, -1], [5.88, -3.1]],
};
// The short wire that stands in the hole for a clip: how high its plastic goes, where the clip bites
// the bare end above that, and how high that end goes.
const STUB = { plastic: 1.08, grip: 1.65, top: 1.97 };

// A flat piece with that outline, `thick` across it, a little rounded at its edges. `narrow` is how
// thick it is at a place along it, of the whole.
function cut(kit: ModelKit, outline: (readonly [number, number])[], thick: number, material: THREE.Material, narrow: (x: number) => number): THREE.Mesh {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const edge = 0.025;
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thick - 2 * edge, bevelEnabled: true, bevelThickness: edge, bevelSize: edge, bevelOffset: -edge, bevelSegments: 2 });
  geo.translate(0, 0, -(thick - 2 * edge) / 2);
  const at = geo.attributes.position;
  for (let i = 0; i < at.count; i++) at.setZ(i, at.getZ(i) * narrow(at.getX(i)));
  geo.computeVertexNormals();
  return new THREE.Mesh(kit.track(geo), material);
}

// A crocodile clip that holds an upright wire at the origin from both sides: its jaws open in the
// plane of x and y, with their tips at x < 0 and the cable at x = `length`.
const TIP = -0.36;
const PIVOT = 1.7;
// How much larger it is than that: about as long as a slide switch.
const CLIP_SIZE = 1.2;
function clip(kit: ModelKit, length: number, plastic: THREE.Material, metal: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  // Between the jaws there is a narrow wedge, as wide as the wire where they hold it, with low
  // teeth along it: enough to tell what it is.
  const inner = (x: number) => 0.05 * ((PIVOT - x) / PIVOT);
  const teeth: [number, number][] = [];
  for (let x = TIP + 0.08; x < 0.9; x += 0.2) teeth.push([x, inner(x)], [x + 0.1, inner(x) + 0.025]);
  // Evenly thinner towards the tip: that keeps the sides of the jaws flat.
  const thin = (x: number) => 0.6 + (0.4 * (x - TIP)) / (1.2 - TIP);
  for (const side of [1, -1]) {
    const jaw: [number, number][] = [...teeth, [PIVOT, 0.02], [PIVOT, 0.33], [1, 0.32], [0.3, 0.25], [TIP + 0.1, 0.18], [TIP, 0.11]];
    group.add(cut(kit, jaw.map(([x, y]) => [x, y * side] as const), 0.42, metal, thin));
  }
  // A soft sleeve over the rest: open at the jaws, and narrow where the cable goes in.
  const bend = [[0.4, 0.88], [0.44, 0.95], [0.49, 1.3], [0.51, 1.65], [0.47, 2.2], [0.37, 2.75], [0.29, 3.1], [0.27, length]].map(([r, x]) => new THREE.Vector2(r, x));
  const outline = [[0, 1.05], [0.34, 1.05], [0.37, 0.88]].map(([r, x]) => new THREE.Vector2(r, x));
  outline.push(...new THREE.SplineCurve(bend).getPoints(48), new THREE.Vector2(0.23, length + 0.04), new THREE.Vector2(0.1, length + 0.05));
  const sleeve = new THREE.Mesh(kit.track(new THREE.LatheGeometry(outline, 36)), plastic);
  sleeve.rotation.z = -Math.PI / 2;
  sleeve.scale.z = 0.88;
  group.add(sleeve);
  return group;
}

// A supply lead into the hole at `at`, up, and straight out over the far edge of the breadboard or
// the near one: a thin wire, or a short wire in the hole with a clip on it. `mark` is where its
// name goes, before it fades, and `far` is how much of it the picture should hold, for the end not
// to be cut off.
export function supplyLead(
  kit: ModelKit,
  at: THREE.Vector3,
  side: 'far' | 'near',
  color: number,
  materials: THREE.MeshStandardMaterial[],
  size: { radius: number; tip: number; clip: boolean },
): { group: THREE.Group; mark: THREE.Vector3; far: THREE.Vector3 } {
  const group = new THREE.Group();
  const metal = kit.mat(0xc9ccd1, { metalness: 0.5, roughness: 0.5 });
  materials.push(metal);
  const point = (out: number, y: number) => new THREE.Vector3(at.x, y, at.z + (side === 'far' ? -out : out));
  const way = (size.clip ? CLIPPED : THIN)[side].map(([out, y]) => point(out, y));
  if (size.clip) {
    const plastic = kit.mat(color, { roughness: 0.55 });
    materials.push(plastic);
    group.add(wire(kit, [point(0, STUB.top), point(0, -0.05)], metal, { radius: 0.075 }));
    const cover = new THREE.Mesh(kit.track(new THREE.CylinderGeometry(size.radius, size.radius, STUB.plastic - size.tip, 16)), plastic);
    cover.position.copy(point(0, (size.tip + STUB.plastic) / 2));
    const grip = point(0, STUB.grip);
    const held = clip(kit, grip.distanceTo(way[0]) / CLIP_SIZE, plastic, metal);
    held.scale.setScalar(CLIP_SIZE);
    held.position.copy(grip);
    // Along the clip, sideways across the board, and up: it holds the wire from left and right.
    const along = way[0].clone().sub(grip).normalize();
    const across = new THREE.Vector3(side === 'far' ? -1 : 1, 0, 0);
    held.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, across, new THREE.Vector3().crossVectors(along, across)));
    group.add(cover, held, fading(kit, [grip.clone().lerp(way[0], 0.85), way[0], way[0].clone().addScaledVector(along, 0.3), ...way.slice(1)], size.radius * 1.15, color, materials));
  } else {
    group.add(wire(kit, [point(0, -0.05), point(0, size.tip + 0.02)], metal, { radius: 0.075 }));
    group.add(fading(kit, [point(0, size.tip), ...way], size.radius, color, materials));
  }
  const mark = way.at(-2)!;
  return { group, mark, far: mark.clone().lerp(way.at(-1)!, 0.5) };
}

// The plug in a USB socket and the start of its cable, built as the socket is: its open end at
// x = 0, the plug and cable on the side of -x. `far` is how much of the cable the picture should hold.
export function usbPlug(kit: ModelKit, s: UsbShape, materials: THREE.MeshStandardMaterial[]): { group: THREE.Group; mark: THREE.Vector3; far: THREE.Vector3 } {
  const group = new THREE.Group();
  const plastic = kit.mat(0x26292d, { roughness: 0.65 });
  const metal = kit.mat(0xc9ccd1, { metalness: 0.6, roughness: 0.4 });
  materials.push(plastic, metal);
  const add = (length: number, height: number, width: number, x: number, radius: number, material: THREE.Material) => {
    const mesh = new THREE.Mesh(kit.track(new RoundedBoxGeometry(length, height, width, 3, radius)), material);
    mesh.position.x = x;
    group.add(mesh);
  };
  const [across, up] = (['0', '1'] as const).map((i) => Math.max(...s.hole.map((p) => Math.abs(p[i]))) * 2 * 0.94);
  add(0.9, up, across, 0.1, Math.min(up, across) * 0.12, metal);
  const [height, width] = [Math.max(up + 0.5, 1.5), across + 0.7];
  add(2.4, height, width, -1.45, 0.3, plastic);
  add(0.9, height * 0.6, height * 0.6, -2.9, 0.2, plastic);
  const mark = new THREE.Vector3(-5.4, -0.08, 0);
  group.add(fading(kit, [new THREE.Vector3(-3.2, 0, 0), new THREE.Vector3(-4.2, 0, 0), mark, new THREE.Vector3(-8.6, -0.6, 0)], 0.36, 0x26292d, materials));
  return { group, mark, far: new THREE.Vector3(-7.4, -0.35, 0) };
}
