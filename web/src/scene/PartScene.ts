// One part on its own, for the parts page. Chips stand the way datasheets draw them: seen
// from above, notch at the far end, pin 1 at the top left. The leg names are page text laid
// over the picture, so they stay sharp and can be clicked. The camera can't go below the
// part: from underneath every pin would look mirrored.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { rowY } from '../../../core/src/board.ts';
import type { PartKind } from '../../../core/src/circuit.ts';
import { dipPinPosition } from '../../../core/src/dip.ts';
import { boxOf, outlineOf, pinOn } from '../../../core/src/beside.ts';
import { pinHole, pinNumbers } from '../../../core/src/packages.ts';
import type { BesidePack, DevicePackage, Package } from '../../../core/src/packages.ts';
import { ADAPTER_HEIGHT, buildAdapter } from './adapter.ts';
import { buildChip } from './chip.ts';
import { buildDevice, DEVICE_HEIGHT } from './device.ts';
import { ModelKit } from './kit.ts';
import { LegPaint } from './legs.ts';
import { buildModule, moduleLift, modulePins, moduleTop, pinPose } from './module.ts';
import { TONE } from './module-colours.ts';
import { buildPart } from './part.ts';
import { holderCells } from './robotics.ts';
import { buildEsp32, ESP32_LIFT, ESP32_TOP } from './esp32.ts';
import { keepPage, shadersMade } from './shaders.ts';
import { buildUno, UNO_SOCKET_TOP, UNO_TOP } from './uno.ts';

export type PartView = 'top' | 'tilted';

export type Model =
  | { type: 'chip'; marking: string; pack: Package }
  | { type: 'device'; marking: string; pack: Package & { type: DevicePackage }; names: string[] }
  // `cells`: a battery holder with its batteries in it.
  | { type: 'board'; pack: BesidePack; names: string[]; cells?: true }
  | { type: 'basic'; kind: PartKind; value: string; span: number; legs: string[] };

// Where a leg's label goes: the point it belongs to, and the side of that point it is on.
export interface LabelSpot {
  number: number;
  x: number;
  y: number;
  side: 'left' | 'right' | 'up' | 'down';
}

// How tall the standing parts are, in hole pitches.
const HEIGHT: Partial<Record<PartKind, number>> = { resistor: 1.4, diode: 1.4, zener: 1.4, diac: 1.4, capacitor: 3.4, 'capacitor-polarized': 5.6, led: 4.2, inductor: 1.5, photoresistor: 2.3, thermistor: 3.1, photodiode: 4.2, phototransistor: 4.2, microphone: 3.3, lamp: 4.2 };

// Half the depth of each basic part.
const BASIC_DEPTH: Partial<Record<PartKind, number>> = { resistor: 0.5, diode: 0.45, zener: 0.45, diac: 0.45, capacitor: 0.35, 'capacitor-polarized': 1, led: 1.15, inductor: 0.6, photoresistor: 0.85, thermistor: 0.6, photodiode: 1.15, phototransistor: 1.15, microphone: 1.95, lamp: 1.15 };

interface Leg {
  label: THREE.Vector3;
  // The middle of the part next to this leg: which side of it the label is on.
  middle: THREE.Vector3;
  // Parts that aren't chips: the name hangs under the tip of the leg, wherever the part is
  // turned. Legs in a row at the back have theirs above the part's back edge. Seen from above
  // the tip is under the body, so the name moves out to the body's edge, this far.
  hang?: { at: THREE.Vector3; side: 'up' | 'down'; depth: number };
  // A board: its names stand in a row outside its long edge, above the far one and below the near
  // one, from a point low on that edge or high on it.
  edge?: { low: THREE.Vector3; high: THREE.Vector3 };
}

interface Built {
  group: THREE.Group;
  legs: Map<number, Leg>;
  paint: LegPaint;
  height: number;
  // Half the part's size on screen, names not counted.
  reach: number;
  // What the camera looks at, if it isn't half the height.
  centre?: number;
  // Half the width its names need: less when they are above and below it.
  wide?: number;
  // It has a front that stays in front, so the names of its two rows keep their places.
  front?: boolean;
  // Half its height in a small picture, where it has no names around it, if not from `reach`.
  snug?: number;
}

function build(kit: ModelKit, model: Model): Built {
  const legs = new Map<number, Leg>();
  const paint = new LegPaint(kit);
  const group = new THREE.Group();

  if (model.type === 'chip') {
    const { pins } = model.pack;
    const onAdapter = model.pack.type === 'SOIC';
    const half = pins / 2;
    // The rows of the board its legs go in: e and f, or c and g for a wide chip.
    const [top, bottom] = model.pack.wide ? [2, 8] : [4, 7];
    const mid = (top + bottom) / 2;
    const feet = Array.from({ length: pins }, (_, i) => {
      const at = dipPinPosition(i + 1, pins);
      return { number: i + 1, col: at.column, z: at.row === 'top' ? top : bottom };
    });
    const what = { marking: model.marking, startCol: 0, legs: feet };
    const chip = onAdapter ? buildAdapter(kit, { ...what, drop: 0.9 }, [], paint.material) : buildChip(kit, what, [], paint.material);
    // Where a pin's name points: the leg of a DIP, the pin's pad on an adapter board.
    const [y, out] = onAdapter ? [ADAPTER_HEIGHT.top - 0.6, 0.45] : [0.3, 0.55];
    for (const f of feet) {
      legs.set(f.number, {
        label: new THREE.Vector3(f.col, y, f.z + (f.z < mid ? -out : out)),
        middle: new THREE.Vector3(f.col, y, mid),
      });
    }
    // Centre the chip, then a quarter turn clockwise: the notch from the left to the far end.
    chip.position.set(-(half - 1) / 2, 0, -mid);
    group.add(chip);
    group.rotation.y = -Math.PI / 2;
    group.updateMatrixWorld(true);
    for (const leg of legs.values()) {
      chip.localToWorld(leg.label);
      chip.localToWorld(leg.middle);
    }
    return { group, legs, paint, height: onAdapter ? ADAPTER_HEIGHT.top : 1.3, centre: onAdapter ? 0.7 : undefined, reach: Math.max(half / 2 + 1.2, 3.4) };
  }

  if (model.type === 'device') return buildDeviceView(kit, model, group, legs, paint);
  if (model.type === 'board') return buildBoardView(kit, model, group, legs, paint);

  const xs = [-model.span / 2, model.span / 2];
  // The first leg of a part with a direction is its plus leg, the longer one when new.
  group.add(buildPart(kit, { kind: model.kind, value: model.value, legs: model.legs.map((pin, i) => ({ pin, x: xs[i], z: 0, drop: i === 0 ? 1.1 : 0.5 })) }, [], paint.material));
  model.legs.forEach((_, i) => {
    const tip = paint.tip(group, i + 1);
    legs.set(i + 1, { label: tip, middle: tip, hang: { at: tip, side: 'down', depth: BASIC_DEPTH[model.kind] ?? 0.6 } });
  });
  const height = HEIGHT[model.kind] ?? 2;
  return { group, legs, paint, height, centre: (height - 1.6) / 2, wide: model.span / 2 + 2.2, reach: Math.max(model.span / 2 + 1, height / 2 + 1.9) };
}

// How far the legs reach below the part here, and half of each body's depth.
const FOOT = 1.4;
const HALF_DEPTH: Record<DevicePackage, number> = { 'TO-92': 0.6, 'TO-220': 1, 'TO-225': 0.6, 'TO-18': 1.2, TRIMMER: 0.95, SLIDE: 0.8, BUTTON: 1.5, DISPLAY: 3.75, ROUND: 2.36, RELAY: 1.95, SPEAKER: 2.95, DIPSW4: 1.93, DIPSW8: 1.93, NANO: 3.55, PICO: 4.13 };

function buildDeviceView(kit: ModelKit, model: Extract<Model, { type: 'device' }>, group: THREE.Group, legs: Map<number, Leg>, paint: LegPaint): Built {
  const numbers = pinNumbers(model.pack);
  const feet = model.names.map((name, i) => {
    const h = pinHole(model.pack, numbers[i], 0);
    return { number: numbers[i], name, col: h.col, z: rowY(h.row) };
  });
  const mid = (ns: number[]) => (Math.min(...ns) + Math.max(...ns)) / 2;
  const [cx, cz] = [mid(feet.map((f) => f.col)), mid(feet.map((f) => f.z))];
  const centred = feet.map((f) => ({ ...f, col: f.col - cx, z: f.z - cz }));
  const pack = model.pack.type;
  group.add(buildDevice(kit, { pack, marking: model.marking, legs: centred, drop: FOOT }, [], paint.material, undefined, paint.housing));
  const oneRow = new Set(centred.map((f) => f.z)).size === 1;
  if (pack === 'NANO' || pack === 'PICO') {
    // A board's names stand in rows outside its long edges, like the Uno's.
    const depth = HALF_DEPTH[pack];
    const { bottom, top } = DEVICE_HEIGHT[pack];
    const thick = pack === 'NANO' ? 0.63 : 1 / 2.54;
    for (const f of centred) {
      const z = f.z < 0 ? -depth : depth;
      const edge = { low: new THREE.Vector3(f.col, -FOOT, z), high: new THREE.Vector3(f.col, bottom + thick, z) };
      legs.set(f.number, { label: edge.low, middle: edge.low, edge });
    }
    // In a small picture the whole board shows, its USB socket too, seen from the side.
    const [wide, reach, snug] = pack === 'NANO' ? [9.6, 5.2, 6.8] : [11.4, 5.8, 8.2];
    return { group, legs, paint, height: top, centre: (top - FOOT - 0.6) / 2, front: true, wide, reach, snug };
  }
  for (const f of centred) {
    const back = !oneRow && f.z < 0;
    const depth = HALF_DEPTH[pack];
    // The top of a button's body is lower than its plunger, and its legs stick out behind it.
    const edge = pack === 'BUTTON' ? { y: 1.5, z: -1.18 } : { y: DEVICE_HEIGHT[pack].top, z: -depth };
    const at = back ? new THREE.Vector3(f.col, edge.y, edge.z) : paint.tip(group, f.number);
    legs.set(f.number, { label: at, middle: at, hang: { at, side: back ? 'up' : 'down', depth: Math.max(0, depth - f.z) } });
  }
  const height = DEVICE_HEIGHT[pack].top;
  // The legs and their names need room underneath.
  const centre = (height - FOOT - 0.6) / 2;
  // The longer bodies need more room around them.
  const wide = pack === 'DISPLAY' ? 4.6 : pack === 'RELAY' ? 5.8 : pack === 'SPEAKER' ? 4.6 : 3.4;
  const reach = pack === 'DISPLAY' ? 7.3 : pack === 'RELAY' ? 6.4 : pack === 'SPEAKER' ? 5.8 : Math.max((height + FOOT) / 2 + 1.7, 3.8);
  return { group, legs, paint, height, centre, front: !oneRow, wide, reach };
}

// A board too big for the breadboard, seen the right way up as it lies beside it: USB socket on
// the left, a header or a row of pins at the back and another in front. An ESP32 board's pins
// point down and are drawn going on up through it: its underside is at the height of the Uno's,
// and its legs go below.
function buildBoardView(kit: ModelKit, model: Extract<Model, { type: 'board' }>, group: THREE.Group, legs: Map<number, Leg>, paint: LegPaint): Built {
  const type = model.pack.type;
  const { length, width } = outlineOf(model.pack);
  const pins = model.names.map((name, i) => ({ number: i + 1, name }));
  if (type === 'MODULE') {
    // A module, its pins towards you, with as much of it in front of the middle as behind.
    const { minZ, maxZ } = boxOf(model.pack, { side: 'above', left: 0, top: 0 });
    const module = buildModule(kit, model.pack, pins.map((p) => ({ ...p, mark: p.name })), [], paint.material, undefined, paint.housing);
    module.position.set(-length / 2, 0, -(minZ + maxZ) / 2);
    group.add(module);
    const holder = model.cells && model.pack.board!.holds?.find((t) => t.shape === 'holder');
    if (holder) {
      const of = (tone: 'dark' | 'brass') => kit.mat(new THREE.Color(TONE[tone]).getHex(), tone === 'brass' ? { metalness: 0.35, roughness: 0.45 } : {});
      const cells = holderCells(kit, holder.across / 2.54, holder.high / 2.54, holder.deep! / 2.54, holder.count!, { body: of('dark'), plus: of('brass') }, holder.block);
      cells.position.set(length / 2, moduleLift(model.pack), width / 2);
      module.add(cells);
    }
    const { aside, y } = modulePins(model.pack);
    const near = (maxZ - minZ) / 2;
    for (const p of pins) {
      const u = pinOn(model.pack, p.number).u - length / 2;
      const { out, end } = pinPose(model.pack, p.number);
      if (end && out !== 'near') {
        // At its side, or in a row above it.
        const v = pinOn(model.pack, p.number).v - (minZ + maxZ) / 2;
        const label = new THREE.Vector3(u, pinPose(model.pack, p.number).y, v);
        legs.set(p.number, out === 'far' ? { label, middle: label, edge: { low: label.clone().setZ(-near), high: label.clone().setZ(-near) } } : { label, middle: new THREE.Vector3(0, label.y, v) });
        continue;
      }
      const at = { low: new THREE.Vector3(u, aside ? y : 0, near), high: new THREE.Vector3(u, y, near) };
      legs.set(p.number, { label: at.low, middle: at.low, edge: at });
    }
    const height = moduleTop(model.pack);
    const low = aside ? 0 : moduleLift(model.pack);
    // Half of what it takes on screen, from above or tilted, and the names under it, which stay as big
    // when a long one is shown smaller.
    const half = Math.max(near, near * 0.77 + (height + low) * 0.32);
    return { group, legs, paint, height, centre: (height - low) / 2, front: true, wide: length / 2 + near * 0.2 + 0.8, reach: Math.max(half + 2.6, half * 1.3), snug: Math.max(half + 0.5, (length / 2 + 1) * 0.7) };
  }
  const esp = type !== 'UNO';
  const board = esp ? buildEsp32(kit, type, pins, [], paint.material, undefined, paint.housing) : buildUno(kit, pins, [], paint.material, undefined, paint.housing);
  board.position.set(-length / 2, esp ? -ESP32_LIFT : 0, -width / 2);
  group.add(board);
  const high = esp ? ESP32_TOP - ESP32_LIFT : UNO_SOCKET_TOP;
  for (const p of pins) {
    const { u, v } = pinOn(model.pack, p.number);
    const edge = v < width / 2 ? -width / 2 : width / 2;
    const at = { low: new THREE.Vector3(u - length / 2, 0, edge), high: new THREE.Vector3(u - length / 2, high, edge) };
    legs.set(p.number, { label: at.low, middle: at.low, edge: at });
  }
  const height = esp ? ESP32_TOP - ESP32_LIFT : UNO_TOP;
  return { group, legs, paint, height, centre: (height - (esp ? ESP32_LIFT : 0)) / 2, front: true, wide: length / 2 + 6, reach: width / 2 + 7, snug: width / 2 + 3 };
}

// How far the camera zooms out at most.
const MIN_ZOOM = 0.6;

// How far a part with a front turns to either side.
const FRONT_TURN = Math.PI * 0.23;

const VIEWPOINT = {
  chip: new THREE.Vector3(-14, 30, 22),
  device: new THREE.Vector3(-9, 22, 26),
  board: new THREE.Vector3(-5, 32, 26),
  basic: new THREE.Vector3(-9, 15, 26),
};

function light(scene: THREE.Scene): void {
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd9dcd6, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-20, 40, 30);
  scene.add(sun);
}

export class PartScene {
  private host: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private kit: ModelKit;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  private controls: OrbitControls;
  private resize: ResizeObserver;
  private built: Built | undefined;
  private type: Model['type'] = 'chip';
  private frame = 0;
  private view: PartView = 'tilted';
  // Whether the shaders of what is shown are ready to draw with.
  private ready = false;

  // Called after every drawing with where the labels now belong.
  onLabels: (spots: LabelSpot[]) => void = () => {};

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    // A phone can take the 3D away while the page is in the background, and give it back.
    this.renderer.domElement.addEventListener('webglcontextrestored', () => this.requestRender());
    this.kit = new ModelKit(this.renderer);
    light(this.scene);

    keepPage(this.renderer.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.enablePan = false;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minZoom = MIN_ZOOM;
    this.controls.maxZoom = 3;
    this.controls.addEventListener('change', () => this.requestRender());

    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(host);
  }

  setModel(model: Model): void {
    if (this.built) this.scene.remove(this.built.group);
    this.kit.renew();
    const built = (this.built = build(this.kit, model));
    this.type = model.type;
    this.scene.add(built.group);
    this.setView(this.view);
    // The shaders are made while the page goes on, rather than in one stall on the first frame.
    this.ready = false;
    void shadersMade(this.renderer, this.scene, this.camera, () => this.built === built).then((made) => {
      if (!made) return;
      this.ready = true;
      this.kit.sweep();
      this.requestRender();
    });
  }

  setView(view: PartView): void {
    this.view = view;
    this.camera.zoom = 1;
    this.controls.minZoom = MIN_ZOOM;
    const middle = this.built?.centre ?? (this.built?.height ?? 1.2) / 2;
    this.controls.target.set(0, middle, 0);
    const turn = this.built?.front ? FRONT_TURN : Infinity;
    this.controls.minAzimuthAngle = -turn;
    this.controls.maxAzimuthAngle = turn;
    // Not exactly overhead: there the camera would not know which way is up.
    if (view === 'top') this.camera.position.set(0, 40, 0.01);
    else this.camera.position.copy(VIEWPOINT[this.type]).setY(VIEWPOINT[this.type].y + middle);
    this.controls.update();
    this.fit();
  }

  // Zooming out stops where the names would start to cover each other: `crowding` is how much
  // more room they need than they have at this zoom, past 1 when they already touch. The view it
  // starts with can always be had again.
  fitLabels(crowding: number): void {
    this.controls.minZoom = Math.max(MIN_ZOOM, Math.min(1, this.camera.zoom * crowding));
    if (this.camera.zoom >= this.controls.minZoom - 1e-3) return;
    this.camera.zoom = this.controls.minZoom;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  // Marks one leg, or none.
  highlight(number: number | null): void {
    for (const n of this.built?.legs.keys() ?? []) this.built!.paint.paint(n, n === number);
    this.requestRender();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    // Shaders still being made find nothing left to draw.
    this.built = undefined;
    this.resize.disconnect();
    this.controls.dispose();
    this.kit.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  // Room for the part and for the names on both sides of it.
  private fit(): void {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    const halfH = Math.max(this.built?.reach ?? 3.4, (this.built?.wide ?? (w < 420 ? 5.3 : 4.6)) * (h / w));
    const halfW = halfH * (w / h);
    Object.assign(this.camera, { left: -halfW, right: halfW, top: halfH, bottom: -halfH });
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  private requestRender(): void {
    if (this.frame || !this.ready) return;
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
    // Towards the viewer along the ground, and how far from above the part is seen.
    const towards = this.camera.position.clone().sub(this.controls.target);
    const up = Math.atan2(towards.y, Math.hypot(towards.x, towards.z));
    towards.setY(0).normalize();
    const above = THREE.MathUtils.smoothstep(up, 0.95, 1.5);
    this.onLabels(
      [...(this.built?.legs ?? [])].map(([number, leg]): LabelSpot => {
        if (leg.edge) {
          // The whole row takes one side, so that its names keep their places as the board turns.
          const side = leg.edge.low.z < 0 ? 'up' : 'down';
          const [a, b] = [px(leg.edge.low), px(leg.edge.high)];
          // Above the edge, from its higher point on the screen; below it, from its lower one.
          return { number, ...((side === 'up') === a.y < b.y ? a : b), side };
        }
        // A name runs away from the part: which side that is, is judged at its own leg.
        if (!leg.hang) return { number, ...px(leg.label), side: px(leg.label).x < px(leg.middle).x ? 'left' : 'right' };
        const { at, side, depth } = leg.hang;
        return { number, ...px(side === 'down' ? at.clone().addScaledVector(towards, depth * above) : at), side };
      }),
    );
  }
}

// Draws small still pictures of parts. One renderer draws them all and is thrown away after:
// a live 3D view per part would be far too heavy.
export interface Painter {
  paint(model: Model): string;
  // A board seen straight from above, its middle in the middle of the picture, so many hole pitches wide:
  // where each of its pins is follows from that (connect/face.ts).
  above(model: Model, wide: number): string;
  dispose(): void;
}

export function createPainter(width: number, height: number): Painter {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setSize(width, height, false);
  const kit = new ModelKit(renderer);
  return {
    paint(model) {
      const scene = new THREE.Scene();
      light(scene);
      const { group, height: tall, reach, snug } = build(kit, model);
      scene.add(group);
      // Standing parts hang a little lower than their middle, because of their legs.
      const centre = tall > 2 ? tall / 2 - 0.5 : tall / 2;
      const halfH = snug ?? Math.max(reach * (tall > 2 ? 1.06 : 0.86), 2);
      const halfW = halfH * (width / height);
      const camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.1, 200);
      camera.position.copy(VIEWPOINT[model.type]).setY(VIEWPOINT[model.type].y + centre);
      camera.lookAt(0, centre, 0);
      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL('image/png');
      // The next one is drawn with the same shaders.
      kit.renew();
      return url;
    },
    above(model, wide) {
      const scene = new THREE.Scene();
      light(scene);
      scene.add(build(kit, model).group);
      const [halfW, halfH] = [wide / 2, (wide * height) / width / 2];
      const camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.1, 200);
      // Not exactly overhead: there the camera would not know which way is up.
      camera.position.set(0, 60, 0.01);
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL('image/png');
      kit.dispose();
      return url;
    },
    dispose() {
      kit.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
