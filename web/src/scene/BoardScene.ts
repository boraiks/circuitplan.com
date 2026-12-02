// The 3D breadboard. Built from a placement, one group per placed item, so a step can
// show what is already in (dimmed), what goes in now (full colour, target rings) and
// hide what comes later. Renders only when something changes: idle means no GPU work.
//
// Units: one hole pitch (2.54 mm) = 1. x runs along the columns, z down the rows
// (row a at z = 0, row j at z = 11), y up from the board surface.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ALL_ROWS, BOTTOM_ROWS, TOP_ROWS, holeName, rowY } from '../../../core/src/board.ts';
import type { Point, RailName } from '../../../core/src/board.ts';
import { resistorBands } from '../../../core/src/bands.ts';
import { chipFootprint, lineCrosses, partFootprint } from '../../../core/src/bodies.ts';
import type { Footprint } from '../../../core/src/bodies.ts';
import type { BandColor } from '../../../core/src/bands.ts';
import type { Placement, PlacedIc, PlacedJumper, PlacedPart } from '../../../core/src/place.ts';
import type { PartKind } from '../../../core/src/circuit.ts';
import type { BuildStep } from '../../../core/src/steps.ts';
import { parseValue } from '../../../core/src/values.ts';

export type ViewMode = 'top' | 'tilted' | 'free';

const RAIL_Z: Record<RailName, number> = { 'top+': -3, 'top-': -2, 'bottom+': 13, 'bottom-': 14 };
const ACCENT = 0x0e7a62;
// Which leg is plus and which is minus on polarized parts.
const POLARITY: Partial<Record<PlacedPart['kind'], Record<string, '+' | '-'>>> = {
  led: { A: '+', K: '-' },
  diode: { A: '+', K: '-' },
  'capacitor-polarized': { '+': '+', '-': '-' },
};

const DROP_HEIGHT = 6;
const MOVE_MS = 360;

const BAND_HEX: Record<BandColor, number> = {
  black: 0x1b1b1b, brown: 0x7a4a1e, red: 0xd22f27, orange: 0xf28c28, yellow: 0xf5d327,
  green: 0x3c9a3c, blue: 0x2f63c9, violet: 0x8a4fc9, grey: 0x8c8c8c, white: 0xf2f2f2,
  gold: 0xc9a43a, silver: 0xc0c0c0,
};
const SIGNAL_WIRES = [0x1d9e75, 0xe8743b, 0x7f77dd, 0xf2f2ee, 0x3fa7d6];

// Real rails leave a gap after every fifth hole.
const isRailHoleColumn = (col: number) => (col - 1) % 6 !== 5;

// How a capacitance is printed on a part: "10µF" on an electrolytic,
// the three-digit picofarad code ("103" = 10 x 10^3 pF) on a ceramic disc.
function capacitanceText(value: string | undefined): string {
  const f = parseValue(value ?? '');
  if (f === undefined) return value ?? '';
  const trim = (n: number) => String(Number(n.toPrecision(3)));
  if (f >= 1e-6) return `${trim(f * 1e6)}µF`;
  if (f >= 1e-9) return `${trim(f * 1e9)}nF`;
  return `${trim(f * 1e12)}pF`;
}

function ceramicCode(value: string | undefined): string {
  const f = parseValue(value ?? '');
  if (f === undefined) return value ?? '';
  const pf = f * 1e12;
  if (pf < 100) return String(Math.round(pf));
  const exp = Math.floor(Math.log10(pf)) - 1;
  return `${Math.round(pf / 10 ** exp)}${exp}`;
}

// Where each body starts and ends above the board, in pitches, as drawn below. A wire can
// slip under a standing part held up on its legs; otherwise it arches over the top.
const BODY_HEIGHT: Record<PartKind, { bottom: number; top: number }> = {
  resistor: { bottom: 0.45, top: 1.45 },
  diode: { bottom: 0.5, top: 1.35 },
  capacitor: { bottom: 1.75, top: 3.35 },
  'capacitor-polarized': { bottom: 1.5, top: 5.6 },
  led: { bottom: 1.5, top: 4.15 },
  ic: { bottom: 0.45, top: 1.32 },
};
const WIRE_RADIUS = 0.17;

// Lathe profiles (x = radius, y = position along the part) for axial bodies, in pitches.
// A 1/4 W resistor: rounded end caps a little fatter than the middle.
function resistorProfile(len: number): THREE.Vector2[] {
  const h = len / 2;
  const cap: [number, number][] = [[0, 0], [0.22, 0.01], [0.36, 0.05], [0.44, 0.14], [0.47, 0.28], [0.46, 0.45], [0.41, 0.6], [0.385, 0.72]];
  return [...cap.map(([r, d]) => new THREE.Vector2(r, -h + d)), ...[...cap].reverse().map(([r, d]) => new THREE.Vector2(r, h - d))];
}

// A small signal diode: a plain rounded cylinder.
function diodeProfile(len: number): THREE.Vector2[] {
  const h = len / 2;
  const cap: [number, number][] = [[0, 0], [0.2, 0.02], [0.3, 0.08], [0.33, 0.2]];
  return [...cap.map(([r, d]) => new THREE.Vector2(r, -h + d)), ...[...cap].reverse().map(([r, d]) => new THREE.Vector2(r, h - d))];
}

// A colour band: the body's own surface between y0 and y1, lifted a hair so it shows.
function bandProfile(profile: THREE.Vector2[], y0: number, y1: number): THREE.Vector2[] {
  const radiusAt = (y: number) => {
    for (let i = 1; i < profile.length; i++) {
      const p = profile[i - 1];
      const q = profile[i];
      if (y >= p.y && y <= q.y) return q.y === p.y ? Math.max(p.x, q.x) : p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y);
    }
    return 0;
  };
  return Array.from({ length: 7 }, (_, i) => {
    const y = y0 + ((y1 - y0) * i) / 6;
    return new THREE.Vector2(radiusAt(y) + 0.012, y);
  });
}

// What the hover card shows: a name, one short line, and a dot in the part's colour.
export interface Tip {
  title: string;
  sub: string;
  swatch?: string;
}

function resistanceText(value: string | undefined): string {
  const ohms = parseValue(value ?? '');
  if (ohms === undefined) return value ?? '';
  const trim = (n: number) => String(Number(n.toPrecision(3)));
  if (ohms >= 1e6) return `${trim(ohms / 1e6)} MΩ`;
  if (ohms >= 1e3) return `${trim(ohms / 1e3)} kΩ`;
  return `${trim(ohms)} Ω`;
}

function partTip(part: PlacedPart): Tip {
  const cap = capacitanceText(part.value).replace(/(\d)([µnp]F)/, '$1 $2');
  switch (part.kind) {
    case 'resistor':
      return { title: part.ref, sub: `${resistanceText(part.value)} resistor`, swatch: '#e7d3a8' };
    case 'led': {
      const colour = part.value ? part.value[0].toUpperCase() + part.value.slice(1) : '';
      return { title: part.ref, sub: `${colour} LED`.trim(), swatch: '#e0302a' };
    }
    case 'capacitor-polarized':
      return { title: part.ref, sub: `${cap} electrolytic`, swatch: '#23417a' };
    case 'capacitor':
      return { title: part.ref, sub: `${cap} ceramic`, swatch: '#e8a33c' };
    case 'diode':
      return { title: part.ref, sub: 'Diode', swatch: '#2b2d30' };
    default:
      return { title: part.ref, sub: part.kind };
  }
}

interface Item {
  group: THREE.Group;
  materials: THREE.MeshStandardMaterial[];
}

export class BoardScene {
  private host: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  private controls: OrbitControls;
  private items = new Map<string, Item>();
  private rings = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  private resize: ResizeObserver;
  private bounds = { minX: 0, maxX: 10, minZ: -4.5, maxZ: 15.5 };
  // Every body on the board, seen from above, with its height: wires arch over them.
  private obstacles: { fp: Footprint; bottom: number; top: number }[] = [];
  private view: ViewMode = 'tilted';
  private frame = 0;
  private raycaster = new THREE.Raycaster();
  private hoverFrame = 0;
  // The part going in this step is lowered onto the board instead of appearing in place.
  private anim: { direction: 'down' | 'up'; groups: THREE.Group[]; start: number } | undefined;
  private partsByRef = new Map<string, PlacedPart>();
  // The magnifier: a second small view, zoomed in on where this step's part goes,
  // like the detail bubbles in a flat-pack manual.
  private inset: THREE.WebGLRenderer;
  private insetCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  private insetFocus: { x: number; z: number; half: number } | null = null;
  private marks:
    | {
        ringGeo: THREE.BufferGeometry;
        ringMat: THREE.Material;
        badgeGeo: THREE.BufferGeometry;
        plus: THREE.Material;
        minus: THREE.Material;
      }
    | undefined;
  private animFrame = 0;
  private lastIndex = -1;
  private down: { x: number; y: number } | undefined;

  // Called with what is under the pointer (null when nothing), and with the item tapped.
  onHover: (hit: { tip: Tip; x: number; y: number } | null) => void = () => {};
  onPick: (key: string) => void = () => {};
  private blinkTimers: number[] = [];
  private showInset = true;
  private dimDone = true;
  private framing = 1;

  // For the start screen's demo: placed parts keep full colour, and the camera sits closer.
  setDemoMode(on: boolean): void {
    this.dimDone = !on;
    this.framing = on ? 0.62 : 1;
    // The demo can't be dragged or zoomed, but hovering a part still shows what it is,
    // and a finger landing on it scrolls the page as usual.
    this.controls.enabled = !on;
    this.renderer.domElement.style.touchAction = on ? 'pan-y' : 'none';
    this.setView(this.view);
  }

  // The magnifier can be switched off (the start screen's demo doesn't need it).
  setInsetEnabled(on: boolean): void {
    this.showInset = on;
    if (!on) this.inset.domElement.style.display = 'none';
  }

  // Blinks every LED a few times, the way the finished 555 circuit does.
  blinkLeds(times = 3): void {
    this.blinkTimers.forEach(clearTimeout);
    this.blinkTimers = [];
    const lenses = [...this.items.values()].flatMap((i) => i.materials.filter((m) => m.userData.ledLens));
    const set = (on: boolean) => {
      for (const m of lenses) {
        m.emissive.setHex(on ? 0xff2a12 : 0x3a0806);
        m.emissiveIntensity = on ? 1.8 : 1;
      }
      this.requestRender();
    };
    for (let k = 0; k < times * 2; k++) this.blinkTimers.push(window.setTimeout(() => set(k % 2 === 0), 250 + k * 330));
    this.blinkTimers.push(window.setTimeout(() => set(false), 250 + times * 2 * 330));
  }

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.inset = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.inset.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.inset.outputColorSpace = THREE.SRGBColorSpace;
    this.inset.domElement.className = 'inset';
    this.inset.domElement.style.display = 'none';
    host.appendChild(this.inset.domElement);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd9dcd6, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-20, 40, 30);
    this.scene.add(sun);
    this.scene.add(this.rings);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener('change', () => this.requestRender());

    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(host);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointermove', this.handleMove);
    canvas.addEventListener('pointerleave', this.handleLeave);
    canvas.addEventListener('pointerdown', this.handleDown);
    canvas.addEventListener('pointerup', this.handleUp);
  }

  private handleMove = (e: PointerEvent) => {
    if (e.buttons) return this.onHover(null); // dragging the view
    const { clientX, clientY } = e;
    cancelAnimationFrame(this.hoverFrame);
    this.hoverFrame = requestAnimationFrame(() => {
      const hit = this.pick(clientX, clientY);
      const rect = this.host.getBoundingClientRect();
      this.renderer.domElement.style.cursor = hit ? 'pointer' : '';
      this.onHover(hit ? { tip: hit.tip, x: clientX - rect.left, y: clientY - rect.top } : null);
    });
  };

  private handleLeave = () => this.onHover(null);

  private startAnimation(direction: 'down' | 'up', groups: THREE.Group[]): void {
    for (const g of groups) g.position.y = direction === 'down' ? DROP_HEIGHT : 0;
    this.anim = { direction, groups, start: performance.now() };
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.animFrame = requestAnimationFrame(this.tick);
  }

  // Jumps a running move to its end state.
  private finishAnimation(): void {
    const a = this.anim;
    if (!a) return;
    cancelAnimationFrame(this.animFrame);
    for (const g of a.groups) {
      g.position.y = 0;
      if (a.direction === 'up') g.visible = false;
    }
    this.anim = undefined;
  }

  // Runs only while something is moving, then stops: an idle page does no GPU work.
  private tick = () => {
    const a = this.anim;
    if (!a) return;
    const t = Math.min(1, (performance.now() - a.start) / MOVE_MS);
    // Down: fast then settling. Up: the mirror image, so coming and going feel the same.
    const y = a.direction === 'down' ? DROP_HEIGHT * Math.pow(1 - t, 3) : DROP_HEIGHT * Math.pow(t, 3);
    for (const g of a.groups) g.position.y = y;
    if (t >= 1) this.finishAnimation();
    this.renderer.render(this.scene, this.camera);
    this.renderInset();
    if (this.anim) this.animFrame = requestAnimationFrame(this.tick);
  };

  private handleDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY };
  };

  // A tap (not a drag) on an item: show what it is and jump to its step.
  private handleUp = (e: PointerEvent) => {
    const d = this.down;
    this.down = undefined;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return;
    const hit = this.pick(e.clientX, e.clientY);
    if (!hit) return;
    const rect = this.host.getBoundingClientRect();
    this.onHover({ tip: hit.tip, x: e.clientX - rect.left, y: e.clientY - rect.top });
    this.onPick(hit.key);
  };

  private pick(clientX: number, clientY: number): { key: string; tip: Tip } | undefined {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const groups = [...this.items.values()].map((i) => i.group).filter((g) => g.visible);
    for (const hit of this.raycaster.intersectObjects(groups, true)) {
      let tip: Tip | undefined;
      let obj: THREE.Object3D | null = hit.object;
      while (obj) {
        tip ??= obj.userData.tip;
        if (obj.userData.key) return { key: obj.userData.key, tip: tip ?? { title: obj.userData.key, sub: '' } };
        obj = obj.parent;
      }
    }
    return undefined;
  }

  setPlacement(placement: Placement): void {
    this.clear();
    this.lastIndex = -1;
    this.partsByRef = new Map(placement.parts.map((p) => [p.ref, p]));
    const badge = (sign: '+' | '-', colour: string) =>
      this.trackMat(
        new THREE.MeshBasicMaterial({
          transparent: true,
          map: this.canvasTexture(96, 96, (ctx) => {
            ctx.fillStyle = colour;
            ctx.beginPath();
            ctx.arc(48, 48, 44, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(22, 42, 52, 12);
            if (sign === '+') ctx.fillRect(42, 22, 12, 52);
          }),
        }),
      );
    this.marks = {
      ringGeo: this.track(new THREE.RingGeometry(0.32, 0.5, 32)),
      ringMat: this.trackMat(new THREE.MeshBasicMaterial({ color: ACCENT, side: THREE.DoubleSide })),
      badgeGeo: this.track(new THREE.PlaneGeometry(0.62, 0.62)),
      plus: badge('+', '#d93b3b'),
      minus: badge('-', '#2f6fd6'),
    };
    this.buildBoard(placement);
    const netColour = this.netColours(placement);
    const end = (p: Point) => (p.kind === 'hole' ? holeName(p) : `${p.rail.startsWith('top') ? 'top' : 'bottom'} ${p.rail.endsWith('+') ? 'red' : 'blue'} rail`);
    const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
    for (const ic of placement.ics) {
      this.addItem(`ic:${ic.ref}`, { title: ic.ref, sub: ic.part, swatch: '#2b2d30' }, (m) => this.buildIc(ic, m));
    }
    for (const part of placement.parts) this.addItem(`part:${part.ref}`, partTip(part), (m) => this.buildPart(part, m));
    this.obstacles = [
      ...placement.ics.map((ic) => ({ fp: chipFootprint(ic.startCol, ic.pins.length), ...BODY_HEIGHT.ic })),
      ...placement.parts.flatMap((p) => {
        const fp = partFootprint(p.kind, p.legs[0].hole, p.legs[1].hole);
        return fp ? [{ fp, ...BODY_HEIGHT[p.kind] }] : [];
      }),
    ];
    for (const j of placement.jumpers) {
      const colour = netColour(j.net);
      this.addItem(`jumper:${j.id}`, { title: 'Wire', sub: `${end(j.from)} to ${end(j.to)}`, swatch: hex(colour) }, (m) =>
        this.buildJumper(j, colour, m),
      );
    }

    const cols = [
      ...placement.ics.flatMap((i) => i.pins.map((p) => p.hole.col)),
      ...placement.parts.flatMap((p) => p.legs.map((l) => l.hole.col)),
      ...placement.jumpers.flatMap((j) => [j.from.col, j.to.col]),
    ];
    this.bounds = { minX: Math.min(...cols) - 1.5, maxX: Math.max(...cols) + 1.5, minZ: -4.5, maxZ: 15.5 };
    this.setView(this.view);
  }

  // Shows the build up to and including step `index`.
  showStep(steps: BuildStep[], index: number): void {
    const keyOf = (s: BuildStep | undefined) => (s?.item ? `${s.item.type}:${s.item.id}` : undefined);
    const done = new Set(steps.slice(0, index).flatMap((s) => keyOf(s) ?? []));
    const current = keyOf(steps[index]);
    const showAll = !current && index >= steps.length - 2;

    // Finish any move still running before the board changes again.
    this.finishAnimation();
    const forward = index > this.lastIndex;
    const backward = this.lastIndex >= 0 && index < this.lastIndex;
    // Going back, what was put in after this step lifts off the board instead of vanishing.
    const leaving = new Set(backward ? steps.slice(index + 1, this.lastIndex + 1).flatMap((s) => keyOf(s) ?? []) : []);
    this.lastIndex = index;

    for (const [key, item] of this.items) {
      const isCurrent = key === current;
      const isLeaving = leaving.has(key);
      item.group.visible = showAll || isCurrent || done.has(key) || isLeaving;
      for (const m of item.materials) {
        const dim = !showAll && !isCurrent && !isLeaving && this.dimDone;
        if (m.transparent !== dim) m.needsUpdate = true;
        m.transparent = dim || m.userData.alwaysTransparent === true;
        m.opacity = dim ? 0.28 : (m.userData.baseOpacity ?? 1);
        m.depthWrite = !dim;
      }
    }

    // Forward, the new item comes down onto its holes; back, the undone items go up and
    // away at the same speed. With reduced motion asked for, things just appear and go.
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const incoming = current && forward ? this.items.get(current) : undefined;
    const outgoing = [...leaving].flatMap((k) => this.items.get(k)?.group ?? []);
    if (reduceMotion) {
      for (const g of outgoing) g.visible = false;
    } else if (incoming) {
      this.startAnimation('down', [incoming.group]);
    } else if (outgoing.length > 0) {
      this.startAnimation('up', outgoing);
    }

    // Zoom the magnifier on the holes this step uses (rail ends don't need it).
    const holes = (steps[index]?.targets ?? []).filter((p) => p.kind === 'hole');
    if (holes.length) {
      const pts = holes.map((p) => this.xz(p));
      const xs = pts.map((p) => p[0]);
      const zs = pts.map((p) => p[1]);
      const spread = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
      this.insetFocus = { x: (Math.max(...xs) + Math.min(...xs)) / 2, z: (Math.max(...zs) + Math.min(...zs)) / 2, half: Math.max(2.4, spread / 2 + 1.4) };
    } else {
      this.insetFocus = null;
    }
    this.inset.domElement.style.display = this.insetFocus && this.showInset ? 'block' : 'none';

    this.rings.clear();
    const marks = this.marks!;
    for (const p of steps[index]?.targets ?? []) {
      const [x, z] = this.xz(p);
      const ring = new THREE.Mesh(marks.ringGeo, marks.ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.015, z);
      this.rings.add(ring);
    }

    // Polarized parts: a red + and a blue - beside their holes, the same colours as the
    // rails, so which way round is clear without reading anything.
    const part = current?.startsWith('part:') ? this.partsByRef.get(current.slice(5)) : undefined;
    const signs = part ? POLARITY[part.kind] : undefined;
    if (part && signs) {
      const [a, b] = part.legs.map((l) => new THREE.Vector3(...this.xzVec(l.hole)));
      const across = new THREE.Vector3(-(b.z - a.z), 0, b.x - a.x).normalize();
      for (const leg of part.legs) {
        const sign = signs[leg.pin];
        if (!sign) continue;
        const [x, z] = this.xz(leg.hole);
        const badge = new THREE.Mesh(marks.badgeGeo, sign === '+' ? marks.plus : marks.minus);
        badge.rotation.x = -Math.PI / 2;
        // Beside the hole, on the side away from the camera's usual view of the part body.
        badge.position.set(x, 0.02, z).add(across.clone().multiplyScalar(-0.85));
        this.rings.add(badge);
      }
    }
    this.requestRender();
  }

  private xzVec(p: Point): [number, number, number] {
    const [x, z] = this.xz(p);
    return [x, 0, z];
  }

  setView(view: ViewMode): void {
    this.view = view;
    this.fit();
    const cx = (this.bounds.minX + this.bounds.maxX) / 2;
    const cz = (this.bounds.minZ + this.bounds.maxZ) / 2;
    this.controls.target.set(cx, 0, cz);
    // Straight down for the top view (nudged so row a stays at the top of the screen);
    // for the tilted and free views, about 33 degrees up and a little from the left,
    // enough to read the parts' height without losing the rows.
    if (view === 'top') this.camera.position.set(cx, 80, cz + 0.05);
    else this.camera.position.set(cx - 18, 38, cz + 55);
    this.camera.lookAt(cx, 0, cz);
    this.controls.enableRotate = view === 'free';
    this.camera.zoom = 1;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.requestRender();
  }

  dispose(): void {
    this.blinkTimers.forEach(clearTimeout);
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.hoverFrame);
    this.finishAnimation();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointermove', this.handleMove);
    canvas.removeEventListener('pointerleave', this.handleLeave);
    canvas.removeEventListener('pointerdown', this.handleDown);
    canvas.removeEventListener('pointerup', this.handleUp);
    this.resize.disconnect();
    this.controls.dispose();
    this.inset.dispose();
    this.inset.domElement.remove();
    this.clear();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ---- layout and rendering ----

  // Sizes the canvas and the camera frustum to the panel; returns the half-width in board units.
  private fit(): number {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    const width = this.bounds.maxX - this.bounds.minX;
    const depth = this.bounds.maxZ - this.bounds.minZ;
    // In the tilted view the board's depth is foreshortened by the camera angle.
    const seenDepth = this.view === 'top' ? depth : depth * 0.55 + 5;
    const halfH = (Math.max(seenDepth, width * (h / w)) / 2) * 1.06 * this.framing;
    const halfW = halfH * (w / h);
    Object.assign(this.camera, { left: -halfW, right: halfW, top: halfH, bottom: -halfH });
    this.camera.updateProjectionMatrix();
    this.requestRender();
    return halfW;
  }

  private renderInset(): void {
    const f = this.insetFocus;
    if (!f || !this.showInset) return;
    const size = this.inset.domElement.clientWidth || 160;
    this.inset.setSize(size, size, false);
    const c = this.insetCamera;
    Object.assign(c, { left: -f.half, right: f.half, top: f.half, bottom: -f.half });
    c.position.set(f.x - 2.5, 12, f.z + 7);
    c.lookAt(f.x, 0, f.z);
    c.updateProjectionMatrix();
    this.inset.render(this.scene, c);
  }

  private requestRender(): void {
    if (this.frame || this.anim) return; // a running drop renders every frame anyway
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render(this.scene, this.camera);
      this.renderInset();
    });
  }

  private xz(p: Point): [number, number] {
    if (p.kind === 'hole') return [p.col, rowY(p.row)];
    // Snap a rail end to the nearest real rail hole.
    let col = p.col;
    for (let d = 0; !isRailHoleColumn(col); d++) col = isRailHoleColumn(p.col + d) ? p.col + d : p.col - d;
    return [col, RAIL_Z[p.rail]];
  }

  private track<T extends { dispose(): void }>(thing: T): T {
    this.disposables.push(thing);
    return thing;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    return this.track(m);
  }

  private clear(): void {
    for (const item of this.items.values()) this.scene.remove(item.group);
    this.items.clear();
    this.rings.clear();
    for (const obj of [...this.scene.children]) {
      if (obj.userData.board) this.scene.remove(obj);
    }
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }

  private netColours(placement: Placement): (net: string) => number {
    const signals = new Map<string, number>();
    return (net) => {
      const supply = placement.supplies.find((s) => s.net === net);
      if (supply) return supply.volts > 0 ? 0xd93b3b : supply.volts === 0 ? 0x222428 : 0x2f6fd6;
      if (!signals.has(net)) signals.set(net, SIGNAL_WIRES[signals.size % SIGNAL_WIRES.length]);
      return signals.get(net)!;
    };
  }

  // A texture drawn on a canvas, for the markings printed on parts.
  private canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    draw(canvas.getContext('2d')!);
    const tex = this.track(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  // A flat label (transparent background) that sits on a part's surface.
  private printedLabel(text: string, width: number, height: number, color: string, materials: THREE.MeshStandardMaterial[]): THREE.Mesh {
    const px = 128;
    const tex = this.canvasTexture(Math.round(width * px), Math.round(height * px), (ctx) => {
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let size = height * px * 0.62;
      ctx.font = `700 ${size}px system-ui, sans-serif`;
      while (ctx.measureText(text).width > width * px * 0.92 && size > 8) {
        size -= 2;
        ctx.font = `700 ${size}px system-ui, sans-serif`;
      }
      ctx.fillText(text, (width * px) / 2, (height * px) / 2);
    });
    const m = this.mat(0xffffff, { map: tex, transparent: true, roughness: 0.8 });
    materials.push(m);
    return new THREE.Mesh(this.track(new THREE.PlaneGeometry(width, height)), m);
  }

  private mat(color: number, opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    const m = this.trackMat(new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...opts }));
    // Remember see-through parts (the LED lens) so dimming can restore them.
    m.userData.baseOpacity = m.opacity;
    m.userData.alwaysTransparent = m.transparent;
    return m;
  }

  private addItem(key: string, tip: Tip, build: (materials: THREE.MeshStandardMaterial[]) => THREE.Group): void {
    const materials: THREE.MeshStandardMaterial[] = [];
    const group = build(materials);
    group.userData.key = key;
    group.userData.tip = tip;
    this.items.set(key, { group, materials });
    this.scene.add(group);
  }

  private buildBoard(placement: Placement): void {
    const cols = placement.board.columns;
    const add = (mesh: THREE.Object3D) => {
      mesh.userData.board = true;
      this.scene.add(mesh);
    };
    const xmin = -0.5;
    const xmax = cols + 1.5;
    const zmin = 5.5 - 10.25;
    const zmax = 5.5 + 10.25;
    // Real geometry: square openings that narrow into a funnel, with the spring clip at
    // the bottom, and the center channel cut in as a groove.
    const HOLE = 0.5; // opening at the surface
    const FLOOR = 0.24; // the funnel's bottom
    const DEPTH = 0.4;
    // The trench down the middle: a clear step down, as on a real board.
    const CH = { z0: 4.45, z1: 6.55, depth: 0.6 };

    // The body up to the channel floor: sides and bottom only. Above that, the side walls
    // are built separately so the channel runs out through both ends of the board.
    const THICK = 2.4;
    const side = this.mat(0xe4e5e0, { roughness: 0.95 });
    const none = this.trackMat(new THREE.MeshBasicMaterial({ visible: false }));
    const lower = THICK - CH.depth;
    const body = new THREE.Mesh(this.track(new THREE.BoxGeometry(cols + 2, lower, 20.5)), [side, side, none, side, side, side]);
    body.position.set((cols + 1) / 2, -CH.depth - lower / 2, 5.5);
    add(body);
    const rim: number[] = [];
    const wallX = (x: number, z0: number, z1: number) =>
      rim.push(x, 0, z0, x, -CH.depth, z0, x, -CH.depth, z1, x, 0, z0, x, -CH.depth, z1, x, 0, z1);
    const wallZ = (z: number) =>
      rim.push(xmin, 0, z, xmax, 0, z, xmax, -CH.depth, z, xmin, 0, z, xmax, -CH.depth, z, xmin, -CH.depth, z);
    for (const x of [xmin, xmax]) {
      wallX(x, zmin, CH.z0);
      wallX(x, CH.z1, zmax);
    }
    wallZ(zmin);
    wallZ(zmax);
    const rimGeo = this.track(new THREE.BufferGeometry());
    rimGeo.setAttribute('position', new THREE.Float32BufferAttribute(rim, 3));
    rimGeo.computeVertexNormals();
    add(new THREE.Mesh(rimGeo, this.mat(0xe4e5e0, { roughness: 0.95, side: THREE.DoubleSide })));

    const positions: [number, number][] = [];
    for (let c = 1; c <= cols; c++) {
      for (const r of ALL_ROWS) positions.push([c, rowY(r)]);
      if (isRailHoleColumn(c)) for (const z of Object.values(RAIL_Z)) positions.push([c, z]);
    }
    const railZs = new Set(Object.values(RAIL_Z));
    const rowZs = new Set([...ALL_ROWS.map(rowY), ...railZs]);
    const isHoleAt = (x: number, z: number) => {
      const c = Math.round(x);
      const r = Math.round(z);
      if (c < 1 || c > cols || Math.abs(x - c) >= HOLE / 2) return false;
      if (!rowZs.has(r) || Math.abs(z - r) >= HOLE / 2) return false;
      return railZs.has(r) ? isRailHoleColumn(c) : true;
    };

    // The surface as a grid of cells cut along every hole edge: solid cells become faces,
    // hole cells stay open. Fast to build and exact, unlike triangulating 900 holes.
    const xs = new Set<number>([xmin, xmax]);
    for (let c = 1; c <= cols; c++) xs.add(c - HOLE / 2).add(c + HOLE / 2);
    const zs = new Set<number>([zmin, zmax, CH.z0, CH.z1]);
    for (const r of rowZs) zs.add(r - HOLE / 2).add(r + HOLE / 2);
    const xa = [...xs].sort((p, q) => p - q);
    const za = [...zs].sort((p, q) => p - q);
    const pos: number[] = [];
    const tri = (...v: number[]) => pos.push(...v);
    const up = (x0: number, x1: number, z0: number, z1: number, y: number) => {
      tri(x0, y, z0, x0, y, z1, x1, y, z1);
      tri(x0, y, z0, x1, y, z1, x1, y, z0);
    };
    for (let i = 1; i < xa.length; i++) {
      for (let k = 1; k < za.length; k++) {
        const cx = (xa[i - 1] + xa[i]) / 2;
        const cz = (za[k - 1] + za[k]) / 2;
        if (isHoleAt(cx, cz)) continue;
        up(xa[i - 1], xa[i], za[k - 1], za[k], cz > CH.z0 && cz < CH.z1 ? -CH.depth : 0);
      }
    }
    // Channel walls along both sides; the ends stay open, as on a real board.
    const d = -CH.depth;
    tri(xmin, 0, CH.z0, xmin, d, CH.z0, xmax, d, CH.z0);
    tri(xmin, 0, CH.z0, xmax, d, CH.z0, xmax, 0, CH.z0);
    tri(xmin, 0, CH.z1, xmax, 0, CH.z1, xmax, d, CH.z1);
    tri(xmin, 0, CH.z1, xmax, d, CH.z1, xmin, d, CH.z1);
    const surfaceGeo = this.track(new THREE.BufferGeometry());
    surfaceGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    surfaceGeo.computeVertexNormals();
    add(new THREE.Mesh(surfaceGeo, this.mat(0xfbfbf8, { roughness: 0.9, side: THREE.DoubleSide })));

    // One socket model, drawn at every hole in a single call: four sloped walls and a
    // dark floor, with the metal clip down at the bottom.
    const o = HOLE / 2;
    const f = FLOOR / 2;
    const s: number[] = [];
    const col: number[] = [];
    // Walls fade from the rim (lighter, catching light) to the bottom (dark), so the eye
    // reads the slope; linear colour values, the renderer converts them to sRGB.
    const rimRgb = [0.3, 0.31, 0.33];
    const deepRgb = [0.02, 0.022, 0.026];
    const floorRgb = [0.006, 0.007, 0.009];
    const shade = (p: number[]) => (p[1] === 0 ? rimRgb : deepRgb);
    const quad = (pts: number[][], flat?: number[]) => {
      const [p, q, r, t] = pts;
      for (const v of [p, q, r, p, r, t]) {
        s.push(...v);
        col.push(...(flat ?? shade(v)));
      }
    };
    quad([[-o, 0, -o], [o, 0, -o], [f, -DEPTH, -f], [-f, -DEPTH, -f]]);
    quad([[o, 0, -o], [o, 0, o], [f, -DEPTH, f], [f, -DEPTH, -f]]);
    quad([[o, 0, o], [-o, 0, o], [-f, -DEPTH, f], [f, -DEPTH, f]]);
    quad([[-o, 0, o], [-o, 0, -o], [-f, -DEPTH, -f], [-f, -DEPTH, f]]);
    quad([[-f, -DEPTH, -f], [-f, -DEPTH, f], [f, -DEPTH, f], [f, -DEPTH, -f]], floorRgb);
    const socketGeo = this.track(new THREE.BufferGeometry());
    socketGeo.setAttribute('position', new THREE.Float32BufferAttribute(s, 3));
    socketGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    socketGeo.computeVertexNormals();
    const sockets = new THREE.InstancedMesh(
      socketGeo,
      this.mat(0xffffff, { vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }),
      positions.length,
    );
    const clips = new THREE.InstancedMesh(
      this.track(new THREE.BoxGeometry(0.2, 0.08, 0.13)),
      this.mat(0xc4cad0, { metalness: 0.5, roughness: 0.3 }),
      positions.length,
    );
    const m = new THREE.Matrix4();
    positions.forEach(([x, z], n) => {
      sockets.setMatrixAt(n, m.makeTranslation(x, 0, z));
      clips.setMatrixAt(n, m.makeTranslation(x, -DEPTH + 0.05, z));
    });
    add(sockets);
    add(clips);

    const stripe = (z: number, color: number) => {
      const mesh = new THREE.Mesh(this.track(new THREE.BoxGeometry(cols + 1, 0.02, 0.18)), this.mat(color));
      mesh.position.set((cols + 1) / 2, 0.006, z);
      add(mesh);
    };
    stripe(-3.7, 0xd93b3b);
    stripe(-1.3, 0x2f6fd6);
    stripe(12.3, 0xd93b3b);
    stripe(14.7, 0x2f6fd6);

    // Printed labels, as on a real board: row letters at both ends, column numbers every five.
    const PX = 48;
    const wUnits = xmax - xmin;
    const hUnits = zmax - zmin;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(wUnits * PX);
    canvas.height = Math.round(hUnits * PX);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#8b9096';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.round(PX * 0.5)}px system-ui, sans-serif`;
    const text = (t: string, x: number, z: number) => ctx.fillText(t, (x - xmin) * PX, (z - zmin) * PX);
    for (let c = 1; c <= cols; c++) {
      if (c === 1 || c % 5 === 0) for (const z of [-0.75, 11.75]) text(String(c), c, z);
    }
    for (const r of [...TOP_ROWS, ...BOTTOM_ROWS]) for (const x of [0.1, cols + 0.9]) text(r, x, rowY(r));
    const tex = this.track(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const labels = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(wUnits, hUnits)),
      this.trackMat(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })),
    );
    labels.rotation.x = -Math.PI / 2;
    labels.position.set(xmin + wUnits / 2, 0.008, zmin + hUnits / 2);
    add(labels);
  }

  private buildIc(ic: PlacedIc, materials: THREE.MeshStandardMaterial[]): THREE.Group {
    const g = new THREE.Group();
    const half = ic.pins.length / 2;
    const x0 = ic.startCol;
    const x1 = ic.startCol + half - 1;
    const bodyMat = this.mat(0x2b2d30, { roughness: 0.75 });
    const pinMat = this.mat(0xb8bcc2, { metalness: 0.6, roughness: 0.35 });
    const markMat = this.mat(0x6b6e72);
    materials.push(bodyMat, pinMat, markMat);

    const body = new THREE.Mesh(this.track(new THREE.BoxGeometry(x1 - x0 + 0.9, 0.85, 2.3)), bodyMat);
    body.position.set((x0 + x1) / 2, 0.88, 5.5);
    g.add(body);

    // Notch at the pin-1 end, dot next to pin 1.
    const notch = new THREE.Mesh(this.track(new THREE.CircleGeometry(0.32, 20, -Math.PI / 2, Math.PI)), markMat);
    notch.rotation.x = -Math.PI / 2;
    notch.position.set(x0 - 0.45, 1.307, 5.5);
    g.add(notch);
    const dot = new THREE.Mesh(this.track(new THREE.CircleGeometry(0.15, 16)), markMat);
    dot.rotation.x = -Math.PI / 2;
    dot.position.set(x0, 1.307, 6.3);
    g.add(dot);

    // Part number printed on top, reading left to right with the notch on the left.
    const marking = this.printedLabel(ic.part, x1 - x0 + 0.1, 0.62, '#c9ccd0', materials);
    marking.rotation.x = -Math.PI / 2;
    marking.position.set((x0 + x1) / 2 + 0.15, 1.31, 5.35);
    g.add(marking);

    const leg = this.track(new THREE.BoxGeometry(0.26, 0.85, 0.1));
    const shoulder = this.track(new THREE.BoxGeometry(0.26, 0.1, 0.42));
    for (const pin of ic.pins) {
      const z = rowY(pin.hole.row);
      const side = z < 5.5 ? 1 : -1;
      const tip: Tip = { title: `Pin ${pin.number} · ${pin.name}`, sub: `${ic.ref}, ${ic.part}`, swatch: '#b8bcc2' };
      const l = new THREE.Mesh(leg, pinMat);
      l.position.set(pin.hole.col, 0.36, z);
      l.userData.tip = tip;
      g.add(l);
      const s = new THREE.Mesh(shoulder, pinMat);
      s.position.set(pin.hole.col, 0.76, z + side * 0.18);
      s.userData.tip = tip;
      g.add(s);
    }
    return g;
  }

  private lead(a: THREE.Vector3, b: THREE.Vector3, material: THREE.Material): THREE.Mesh {
    const len = a.distanceTo(b);
    const mesh = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.065, 0.065, len, 8)), material);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    return mesh;
  }

  // A lead bent at a right angle with a rounded corner, as a resistor leg is bent by hand:
  // from inside the hole straight up to height y, then across to `end`.
  private bentLead(hole: THREE.Vector3, end: THREE.Vector3, y: number, material: THREE.Material): THREE.Mesh {
    const flat = end.clone().setY(y);
    const corner = hole.clone().setY(y);
    const run = corner.distanceTo(flat);
    const r = Math.min(0.32, run * 0.5, y * 0.5);
    const dir = flat.clone().sub(corner).normalize();
    const path = new THREE.CurvePath<THREE.Vector3>();
    const bottom = hole.clone().setY(-0.25);
    const bendStart = hole.clone().setY(y - r);
    const bendEnd = corner.clone().add(dir.clone().multiplyScalar(r));
    path.add(new THREE.LineCurve3(bottom, bendStart));
    path.add(new THREE.QuadraticBezierCurve3(bendStart, corner, bendEnd));
    path.add(new THREE.LineCurve3(bendEnd, flat));
    return new THREE.Mesh(this.track(new THREE.TubeGeometry(path, 48, 0.065, 10, false)), material);
  }

  private buildPart(part: PlacedPart, materials: THREE.MeshStandardMaterial[]): THREE.Group {
    const g = new THREE.Group();
    const leadMat = this.mat(0xb8bcc2, { metalness: 0.6, roughness: 0.35 });
    materials.push(leadMat);
    const holes = part.legs.map((l) => l.hole);
    const [ax, az] = this.xz(holes[0]);
    const [bx, bz] = this.xz(holes[1]);
    const a = new THREE.Vector3(ax, 0, az);
    const b = new THREE.Vector3(bx, 0, bz);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const axis = b.clone().sub(a).normalize();

    if (part.kind === 'resistor' || part.kind === 'diode') {
      // Raised a little off the board, as a bent resistor really sits, so its legs show.
      const y = 0.95;
      const len = Math.min(part.kind === 'diode' ? 1.6 : 2.4, a.distanceTo(b) - 0.5);
      // Each lead is one bent wire: up out of the hole, a rounded corner, into the end cap.
      g.add(this.bentLead(a, mid.clone().sub(axis.clone().multiplyScalar(len / 2 - 0.12)), y, leadMat));
      g.add(this.bentLead(b, mid.clone().add(axis.clone().multiplyScalar(len / 2 - 0.12)), y, leadMat));
      const bodyMat = this.mat(part.kind === 'diode' ? 0x2b2d30 : 0xe7d3a8, { roughness: 0.65 });
      materials.push(bodyMat);
      // The familiar dog-bone shape: fat rounded end caps, a slimmer middle.
      const profile = part.kind === 'diode' ? diodeProfile(len) : resistorProfile(len);
      const orient = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
      const body = new THREE.Mesh(this.track(new THREE.LatheGeometry(profile, 32)), bodyMat);
      body.position.copy(mid).setY(y);
      body.quaternion.copy(orient);
      g.add(body);

      const bands: { color: number; at: number }[] = [];
      if (part.kind === 'resistor') {
        const colours = resistorBands(parseValue(part.value ?? '') ?? NaN) ?? [];
        const offsets = [-0.3, -0.15, 0, 0.3];
        colours.forEach((c, i) => bands.push({ color: BAND_HEX[c], at: offsets[i] * len }));
      } else {
        const k = part.legs.find((l) => l.pin === 'K')!.hole;
        bands.push({ color: 0xd9dde3, at: (k === holes[1] ? 1 : -1) * 0.3 * len });
      }
      for (const band of bands) {
        const m = this.mat(band.color, { roughness: 0.6 });
        materials.push(m);
        // Each band follows the body's surface, so it sits flush on the caps too.
        const mesh = new THREE.Mesh(this.track(new THREE.LatheGeometry(bandProfile(profile, band.at - 0.075, band.at + 0.075), 32)), m);
        mesh.position.copy(mid).setY(y);
        mesh.quaternion.copy(orient);
        g.add(mesh);
      }
      return g;
    }

    // Standing parts, with enough leg showing to see which hole each leg goes into.
    // Every lead runs on into the body, so nothing floats.
    const legTop = part.kind === 'capacitor' ? 1.8 : 1.5;

    if (part.kind === 'led') {
      // Clear enough to see inside, as on a real LED: the cathode lead ends in the big
      // flag-shaped plate, the anode in a thin post, joined by a hair-thin bond wire;
      // the rim is cut flat on the cathode side.
      const ledMat = this.mat(0xe0302a, { roughness: 0.2, transparent: true, opacity: 0.8, emissive: 0x3a0806 });
      ledMat.userData.ledLens = true;
      const metal = this.mat(0xa3a9af, { metalness: 0.6, roughness: 0.35 });
      materials.push(ledMat, metal);
      const kHole = part.legs.find((l) => l.pin === 'K')!.hole;
      const aHole = part.legs.find((l) => l.pin === 'A')!.hole;
      const k = new THREE.Vector3(...this.xzVec(kHole));
      const an = new THREE.Vector3(...this.xzVec(aHole));
      const toK = k.clone().sub(mid).normalize();
      const turn = Math.atan2(toK.x, toK.z);

      g.add(this.lead(k.clone().setY(-0.25), k.clone().setY(legTop + 0.5), metal));
      g.add(this.lead(an.clone().setY(-0.25), an.clone().setY(legTop + 1.05), metal));
      const anvil = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.46, 0.6, 0.07)), metal);
      anvil.position.copy(k).sub(toK.clone().multiplyScalar(0.14)).setY(legTop + 0.78);
      anvil.rotation.y = turn - Math.PI / 2;
      const bondWire = new THREE.CatmullRomCurve3([
        an.clone().setY(legTop + 1.05),
        an.clone().lerp(k, 0.4).setY(legTop + 1.35),
        k.clone().sub(toK.clone().multiplyScalar(0.3)).setY(legTop + 1.08),
      ]);
      const bond = new THREE.Mesh(this.track(new THREE.TubeGeometry(bondWire, 16, 0.018, 5, false)), metal);

      const rimShape = new THREE.Shape();
      const flat = Math.acos(0.82 / 1.05);
      rimShape.absarc(0, 0, 1.05, flat, Math.PI * 2 - flat, false);
      rimShape.closePath();
      const rimGeo = this.track(new THREE.ExtrudeGeometry(rimShape, { depth: 0.18, bevelEnabled: false, curveSegments: 32 }));
      // Shape x points at the flat; lay it down so the flat faces the cathode leg.
      rimGeo.rotateX(Math.PI / 2);
      rimGeo.rotateY(turn - Math.PI / 2);
      const rim = new THREE.Mesh(rimGeo, ledMat);
      rim.position.copy(mid).setY(legTop + 0.18);
      const body = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.95, 0.95, 1.5, 32, 1, true)), ledMat);
      body.position.copy(mid).setY(legTop + 0.93);
      const dome = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.95, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2)), ledMat);
      dome.position.copy(mid).setY(legTop + 1.68);
      g.add(anvil, bond, rim, body, dome);
    } else if (part.kind === 'capacitor-polarized') {
      // The sleeve as printed on a real electrolytic: a light stripe of minus signs over the
      // minus leg, the capacitance on the other side; a scored vent on top.
      g.add(this.lead(a.clone().setY(-0.25), a.clone().setY(legTop + 0.3), leadMat));
      g.add(this.lead(b.clone().setY(-0.25), b.clone().setY(legTop + 0.3), leadMat));
      const value = capacitanceText(part.value);
      const sleeve = this.canvasTexture(512, 384, (ctx) => {
        ctx.fillStyle = '#23417a';
        ctx.fillRect(0, 0, 512, 384);
        ctx.fillStyle = '#d9dde3';
        ctx.fillRect(256 - 48, 0, 96, 384);
        ctx.fillStyle = '#23417a';
        for (let y = 36; y < 384 - 20; y += 62) ctx.fillRect(256 - 20, y, 40, 11);
        ctx.fillStyle = '#e8ecf2';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '700 58px system-ui, sans-serif';
        for (const x of [0, 512]) {
          ctx.save();
          ctx.translate(x, 192);
          ctx.rotate(-Math.PI / 2);
          ctx.fillText(value, 0, 0);
          ctx.restore();
        }
      });
      const vent = this.canvasTexture(128, 128, (ctx) => {
        ctx.fillStyle = '#b4bac1';
        ctx.fillRect(0, 0, 128, 128);
        ctx.strokeStyle = '#7d848c';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(64, 64);
        ctx.lineTo(64, 14);
        ctx.moveTo(64, 64);
        ctx.lineTo(21, 89);
        ctx.moveTo(64, 64);
        ctx.lineTo(107, 89);
        ctx.stroke();
      });
      const canMat = this.mat(0xffffff, { map: sleeve, roughness: 0.45 });
      const topMat = this.mat(0xffffff, { map: vent, metalness: 0.4, roughness: 0.4 });
      const baseMat = this.mat(0x3a3d40, { roughness: 0.9 });
      materials.push(canMat, topMat, baseMat);
      const h = 4;
      const can = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.95, 0.95, h, 40, 1, true)), canMat);
      can.position.copy(mid).setY(legTop + h / 2);
      // The stripe is drawn at the back of the texture (local -z); turn it toward the minus leg.
      const [mx, mz] = this.xz(part.legs.find((l) => l.pin === '-')!.hole);
      can.rotation.y = Math.atan2(-(mx - mid.x), -(mz - mid.z));
      // The sleeve wraps over the top edge; the aluminium shows through the middle.
      const lip = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.88, 0.07, 10, 40)), canMat);
      lip.rotation.x = Math.PI / 2;
      lip.position.copy(mid).setY(legTop + h - 0.02);
      const top = new THREE.Mesh(this.track(new THREE.CircleGeometry(0.9, 40)), topMat);
      top.rotation.x = -Math.PI / 2;
      top.position.copy(mid).setY(legTop + h - 0.03);
      const base = new THREE.Mesh(this.track(new THREE.CircleGeometry(0.95, 40)), baseMat);
      base.rotation.x = Math.PI / 2;
      base.position.copy(mid).setY(legTop);
      g.add(can, lip, top, base);
    } else {
      // Ceramic disc: leads kink in to meet the disc, and the dipped coating runs a little
      // way down each lead where it leaves the body.
      const discMat = this.mat(0xe8a33c, { roughness: 0.55 });
      materials.push(discMat);
      const r = 0.8;
      const centreY = legTop + 0.75;
      const disc = new THREE.Mesh(this.track(new THREE.CylinderGeometry(r, r, 0.32, 32)), discMat);
      disc.position.copy(mid).setY(centreY);
      const normal = new THREE.Vector3(-axis.z, 0, axis.x);
      disc.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
      g.add(disc);
      const inset = 0.42;
      const enterY = centreY - Math.sqrt(r * r - inset * inset);
      for (const [hole, side] of [[a, -1], [b, 1]] as [THREE.Vector3, number][]) {
        const top = mid.clone().add(axis.clone().multiplyScalar(side * inset));
        const path = new THREE.CatmullRomCurve3(
          [hole.clone().setY(-0.25), hole.clone().setY(legTop - 0.45), top.clone().setY(enterY - 0.15), top.clone().setY(centreY)],
          false,
          'centripetal',
        );
        g.add(new THREE.Mesh(this.track(new THREE.TubeGeometry(path, 24, 0.065, 8, false)), leadMat));
        const drip = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.17, 0.075, 0.34, 14)), discMat);
        drip.position.copy(top).setY(enterY - 0.08);
        g.add(drip);
      }
      // The picofarad code printed on both faces ("103" for 10 nF).
      const code = ceramicCode(part.value);
      for (const side of [1, -1]) {
        const label = this.printedLabel(code, 1.1, 0.6, '#5a3a0c', materials);
        const n = normal.clone().multiplyScalar(side);
        label.position.copy(disc.position).add(n.clone().multiplyScalar(0.165));
        label.lookAt(label.position.clone().add(n));
        g.add(label);
      }
    }
    return g;
  }

  private buildJumper(j: PlacedJumper, color: number, materials: THREE.MeshStandardMaterial[]): THREE.Group {
    const g = new THREE.Group();
    const wireMat = this.mat(color, { roughness: 0.5 });
    materials.push(wireMat);
    const tipMat = this.mat(0xc9ccd1, { metalness: 0.7, roughness: 0.3 });
    materials.push(tipMat);
    const [ax, az] = this.xz(j.from);
    const [bx, bz] = this.xz(j.to);
    const a = new THREE.Vector3(ax, 0, az);
    const b = new THREE.Vector3(bx, 0, bz);
    const len = a.distanceTo(b);
    const dir = b.clone().sub(a).setY(0).normalize();
    // Flexible jumper wires stand up out of the hole and arch over, higher for longer runs.
    // Where the wire passes a body it either slips under it (a standing part up on its legs)
    // or arches over its top, judged away from the very ends, where it rises straight out of
    // its hole. Raising it can bring a body it used to slip under into the way, so repeat.
    const tip = 0.4;
    const out = Math.min(0.35, len / 5);
    const under: typeof this.obstacles = [];
    const samples = Math.ceil(len * 4);
    for (let i = 0; i <= samples; i++) {
      const s = out + ((len - 2 * out) * i) / samples;
      const x = ax + ((bx - ax) * s) / len;
      const z = az + ((bz - az) * s) / len;
      for (const o of this.obstacles) if (!under.includes(o) && lineCrosses(o.fp, x, z, x, z, WIRE_RADIUS)) under.push(o);
    }
    let h = Math.min(3.4, Math.max(1.2, 0.9 + 0.16 * len));
    for (let pass = 0; pass < 4; pass++) {
      const inTheWay = under.filter((o) => h + WIRE_RADIUS + 0.05 > o.bottom && 0.85 * h - WIRE_RADIUS < o.top + 0.3);
      if (!inTheWay.length) break;
      h = (Math.max(...inTheWay.map((o) => o.top)) + 0.3 + WIRE_RADIUS) / 0.85;
    }
    const curve = new THREE.CatmullRomCurve3(
      [
        a.clone().setY(tip),
        a.clone().setY(tip + h * 0.35),
        a.clone().add(dir.clone().multiplyScalar(out)).setY(h * 0.85),
        a.clone().add(dir.clone().multiplyScalar(len / 2)).setY(h),
        b.clone().sub(dir.clone().multiplyScalar(out)).setY(h * 0.85),
        b.clone().setY(tip + h * 0.35),
        b.clone().setY(tip),
      ],
      false,
      'centripetal',
    );
    g.add(new THREE.Mesh(this.track(new THREE.TubeGeometry(curve, 72, 0.17, 10, false)), wireMat));
    // Insulation ends closed off, so the wire never looks hollow from any angle.
    for (const p of [a, b]) {
      const cap = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.17, 0.17, 0.08, 10)), wireMat);
      cap.position.copy(p).setY(tip + 0.03);
      g.add(cap);
    }
    // Stripped metal ends going into the holes.
    for (const p of [a, b]) {
      const end = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.075, 0.075, tip + 0.05, 8)), tipMat);
      end.position.copy(p).setY((tip + 0.05) / 2 - 0.05);
      g.add(end);
    }
    return g;
  }
}
