// The pieces of a model joined into one shape for each material (compact.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { compact, relight } from '../src/scene/compact.ts';
import type { ModelKit } from '../src/scene/kit.ts';

const kit = { track: <T>(x: T) => x } as unknown as ModelKit;

test('pieces of one material become one shape, each still found and lit on its own', () => {
  const [black, green, glass] = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial({ transparent: true })];
  const box = new THREE.BoxGeometry(1, 1, 1);
  const model = new THREE.Group();
  const pins = [0, 1, 2].map((i) => {
    const pin = new THREE.Mesh(box, black);
    pin.position.set(3 * i, 0, 0);
    pin.userData.tip = { title: `Pin ${i + 1}` };
    model.add(pin);
    return pin;
  });
  const lens = new THREE.Mesh(box, glass);
  lens.position.set(0, 5, 0);
  model.add(lens);
  const of = compact(kit, model);
  assert.equal(model.children.length, 2, 'the see-through one stays apart');
  const whole = of.get(pins[0])!.mesh;
  assert.ok(pins.every((p) => of.get(p)!.mesh === whole));
  assert.deepEqual(new THREE.Box3().setFromObject(whole), new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(6.5, 0.5, 0.5)));

  model.updateMatrixWorld(true);
  const at = (x: number) => new THREE.Raycaster(new THREE.Vector3(x, 10, 0), new THREE.Vector3(0, -1, 0)).intersectObject(whole).map((h) => (h as unknown as { tip: { title: string } }).tip.title);
  assert.deepEqual([[...new Set(at(3))], at(1.5)], [['Pin 2'], []]);
  assert.equal(whole.geometry.drawRange.count, Infinity);

  const { start, count } = of.get(pins[1])!;
  relight(whole, black, [{ start, count, material: green }]);
  assert.deepEqual(whole.material, [black, green]);
  assert.deepEqual(whole.geometry.groups.map((g) => [g.start, g.count, g.materialIndex]), [[0, 36, 0], [36, 36, 1], [72, 36, 0]]);
  relight(whole, black, []);
  assert.equal(whole.material, black);
});
