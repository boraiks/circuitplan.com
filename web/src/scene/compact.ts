// Fewer things to draw: the pieces of one model that share a material become one shape, so that a board of three
// hundred pieces costs the graphics card a handful of drawings and looks the same. Each piece can still be found under the
// pointer, with what is told of it, and can still be shown in another material for a while.

import * as THREE from 'three';
import type { ModelKit } from './kit.ts';

// A piece in its shape: which triangles, by their corners.
export interface Piece {
  mesh: THREE.Mesh;
  start: number;
  count: number;
}
interface Range extends Piece {
  around: THREE.Sphere;
  tip: unknown;
}

// Drawn in one go with others of its material: not one see-through, whose order counts, nor one in several materials.
const joins = (o: THREE.Object3D): o is THREE.Mesh<THREE.BufferGeometry, THREE.Material> =>
  o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && !Array.isArray(o.material) && !o.material.transparent && !o.name && o.children.length === 0;

// Joins the pieces of a model, in place. `of`: where each piece went, by the mesh it was.
export function compact(kit: ModelKit, model: THREE.Object3D): Map<THREE.Object3D, Piece> {
  const of = new Map<THREE.Object3D, Piece>();
  model.updateMatrixWorld(true);
  const back = model.matrixWorld.clone().invert();
  const sets = new Map<string, THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]>();
  const visit = (o: THREE.Object3D): void => {
    if (!o.visible) return;
    if (joins(o)) {
      const { uv, color } = o.geometry.attributes;
      const { map, vertexColors } = o.material as THREE.MeshStandardMaterial;
      // What a material does not use is left out, so that pieces with and without it go together.
      const key = `${o.material.uuid} ${map && uv ? 'uv' : ''} ${vertexColors && color ? 'color' : ''}`;
      sets.set(key, [...(sets.get(key) ?? []), o]);
    }
    o.children.forEach(visit);
  };
  visit(model);
  for (const [key, meshes] of sets) {
    if (meshes.length < 2) {
      const { index, attributes } = meshes[0].geometry;
      of.set(meshes[0], { mesh: meshes[0], start: 0, count: index?.count ?? attributes.position.count });
      continue;
    }
    const names = ['position', 'normal', ...(key.includes(' uv') ? ['uv'] : []), ...(key.endsWith('color') ? ['color'] : [])];
    const corners = meshes.map((m) => m.geometry.index?.count ?? m.geometry.attributes.position.count);
    const points = meshes.reduce((n, m) => n + m.geometry.attributes.position.count, 0);
    const index = new (points > 65535 ? Uint32Array : Uint16Array)(corners.reduce((a, b) => a + b, 0));
    const data = names.map((n) => new Float32Array(points * meshes[0].geometry.attributes[n].itemSize));
    const ranges: Range[] = [];
    let [first, start] = [0, 0];
    const [place, turn] = [new THREE.Matrix4(), new THREE.Matrix3()];
    meshes.forEach((mesh, i) => {
      const { attributes, index: was } = mesh.geometry;
      place.multiplyMatrices(back, mesh.matrixWorld);
      turn.getNormalMatrix(place);
      const n = attributes.position.count;
      const [e, m] = [place.elements, turn.elements];
      names.forEach((name, k) => {
        const [from, to] = [attributes[name].array, data[k]];
        const size = attributes[name].itemSize;
        let at = first * size;
        if (k > 1) {
          to.set(from, at);
          return;
        }
        for (let p = 0; p < 3 * n; p += 3, at += 3) {
          const x = from[p];
          const y = from[p + 1];
          const z = from[p + 2];
          if (k) {
            const nx = m[0] * x + m[3] * y + m[6] * z;
            const ny = m[1] * x + m[4] * y + m[7] * z;
            const nz = m[2] * x + m[5] * y + m[8] * z;
            const long = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
            to[at] = nx / long;
            to[at + 1] = ny / long;
            to[at + 2] = nz / long;
          } else {
            to[at] = e[0] * x + e[4] * y + e[8] * z + e[12];
            to[at + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
            to[at + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
          }
        }
      });
      const order = was?.array;
      for (let p = 0; p < corners[i]; p++) index[start + p] = first + (order ? order[p] : p);
      // One turned inside out has its triangles the other way round.
      if (place.determinant() < 0) for (let p = start; p < start + corners[i]; p += 3) [index[p], index[p + 1]] = [index[p + 1], index[p]];
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      let tip: unknown;
      for (let o: THREE.Object3D | null = mesh; o && o !== model; o = o.parent) tip ??= o.userData.tip;
      ranges.push({ mesh, start, count: corners[i], around: mesh.geometry.boundingSphere!.clone().applyMatrix4(place), tip });
      first += n;
      start += corners[i];
    });
    const geo = kit.track(new THREE.BufferGeometry());
    names.forEach((name, k) => geo.setAttribute(name, new THREE.BufferAttribute(data[k], meshes[0].geometry.attributes[name].itemSize)));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    const whole = new THREE.Mesh(geo, meshes[0].material);
    whole.raycast = (ray, hits) => findPiece(whole, ranges, ray, hits);
    for (const r of ranges) {
      of.set(r.mesh, { mesh: whole, start: r.start, count: r.count });
      r.mesh.removeFromParent();
    }
    model.add(whole);
  }
  return of;
}

// Only the pieces the pointer is near are looked at, as when each was a mesh of its own.
const [way, near] = [new THREE.Ray(), new THREE.Matrix4()];
function findPiece(whole: THREE.Mesh, ranges: Range[], ray: THREE.Raycaster, hits: THREE.Intersection[]): void {
  way.copy(ray.ray).applyMatrix4(near.copy(whole.matrixWorld).invert());
  const { drawRange } = whole.geometry;
  const [start, count] = [drawRange.start, drawRange.count];
  for (const r of ranges) {
    if (!way.intersectsSphere(r.around)) continue;
    whole.geometry.setDrawRange(r.start, r.count);
    const found = hits.length;
    THREE.Mesh.prototype.raycast.call(whole, ray, hits);
    for (const hit of hits.slice(found)) Object.assign(hit, { tip: r.tip });
  }
  whole.geometry.setDrawRange(start, count);
}

// Shows some pieces of one shape in another material; the rest of it stays as it was. Without any, all of it.
export function relight(whole: THREE.Mesh, rest: THREE.Material, lit: { start: number; count: number; material: THREE.Material }[]): void {
  whole.geometry.clearGroups();
  if (!lit.length) {
    whole.material = rest;
    return;
  }
  const all = whole.geometry.index?.count ?? whole.geometry.attributes.position.count;
  if (lit.length === 1 && lit[0].count >= all) {
    whole.material = lit[0].material;
    return;
  }
  const materials = [rest, ...new Set(lit.map((l) => l.material))];
  let at = 0;
  for (const { start, count, material } of [...lit].sort((a, b) => a.start - b.start)) {
    if (start > at) whole.geometry.addGroup(at, start - at, 0);
    whole.geometry.addGroup(start, count, materials.indexOf(material));
    at = start + count;
  }
  if (at < all) whole.geometry.addGroup(at, all - at, 0);
  whole.material = materials;
}
