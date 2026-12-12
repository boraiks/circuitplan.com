// A USB socket with an opening that goes in: a metal shell round the hole, dark inside, the
// plastic tongue standing in it, and the closed body behind. Built with its open end at x = 0,
// the middle of that end at y = 0 and z = 0, and its body along +x.

import * as THREE from 'three';
import type { ModelKit } from './kit.ts';

export interface UsbShape {
  // Along x from the open end, across in z, and up in y.
  length: number;
  width: number;
  height: number;
  // Of the four long edges of the shell.
  radius: number;
  // The opening, round the middle of the end: points in z and y.
  hole: [number, number][];
  // How far in it goes.
  depth: number;
  // The plastic in it, from the far end of the opening to a little short of its mouth: its size
  // in z and y and how high its middle is.
  tongue: { width: number; height: number; y: number };
}

// `inside` is drawn from within (THREE.BackSide), so the opening stays open.
export function usbSocket(kit: ModelKit, s: UsbShape, shell: THREE.Material, inside: THREE.Material, tongue: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  // For the plug that goes into it (lead.ts).
  g.userData.usb = s;
  const [w, h, r] = [s.width / 2, s.height / 2, Math.min(s.radius, s.width / 2, s.height / 2)];
  const outline = () => {
    const shape = new THREE.Shape();
    shape.moveTo(-w + r, -h);
    shape.lineTo(w - r, -h);
    if (r) shape.absarc(w - r, -h + r, r, -Math.PI / 2, 0, false);
    shape.lineTo(w, h - r);
    if (r) shape.absarc(w - r, h - r, r, 0, Math.PI / 2, false);
    shape.lineTo(-w + r, h);
    if (r) shape.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI, false);
    shape.lineTo(-w, -h + r);
    if (r) shape.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5, false);
    return shape;
  };
  const polygon = <T extends THREE.Path>(path: T, scale: number) => {
    s.hole.forEach(([z, y], i) => (i ? path.lineTo(z * scale, y * scale) : path.moveTo(z * scale, y * scale)));
    path.closePath();
    return path;
  };
  // A shape in z and y, drawn out from x = `from` back to x = `to`. Shapes lie in x and y and
  // are drawn out along z: a quarter turn about y puts their x along z and their depth along -x.
  const along = (shape: THREE.Shape, from: number, to: number, material: THREE.Material) => {
    const mesh = new THREE.Mesh(kit.track(new THREE.ExtrudeGeometry(shape, { depth: to - from, bevelEnabled: false, curveSegments: 8 })), material);
    mesh.rotation.y = -Math.PI / 2;
    mesh.position.x = to;
    g.add(mesh);
    return mesh;
  };
  const front = outline();
  front.holes.push(polygon(new THREE.Path(), 1));
  along(front, 0, s.depth, shell);
  along(outline(), s.depth, s.length, shell);
  // The inside, seen from within: a little smaller than the hole so it is in front of the shell's
  // own walls, and short of the body so its floor is in front of the body's face.
  along(polygon(new THREE.Shape(), 0.985), 0, s.depth - 0.02, inside);
  const reach = s.depth - 0.3;
  const plate = new THREE.Mesh(kit.track(new THREE.BoxGeometry(reach, s.tongue.height, s.tongue.width)), tongue);
  plate.position.set(s.depth - 0.02 - reach / 2, s.tongue.y, 0);
  g.add(plate);
  return g;
}
