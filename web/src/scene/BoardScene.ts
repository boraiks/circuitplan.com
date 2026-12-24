// The 3D breadboard. Built from a placement, one group per placed item, so a step can
// show what is already in (dimmed), what goes in now (full colour, target rings) and
// hide what comes later. Renders only when something changes: idle means no GPU work.
//
// Units: one hole pitch (2.54 mm) = 1. x runs along the columns, z down the rows
// (row a at z = 0, row j at z = 11), y up from the board surface.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ALL_ROWS, BOTTOM_ROWS, DEFAULT_RAIL_ORDER, FULL_830, RAILS, TOP_ROWS, flatLine, isRailHoleColumn, pointKey, printedHole, printedRow, railColumn, railHalf, railLines, railY, rowY } from '../../../core/src/board.ts';
import type { BoardProfile, Hole, Lettering, Point, RailOrder } from '../../../core/src/board.ts';
import { BESIDE, malePins, OUTLINE } from '../../../core/src/beside.ts';
import type { LedBehaviour } from '../../../core/src/expect.ts';
import { archHeight, lineCrosses, partFootprint, WIRE } from '../../../core/src/bodies.ts';
import { bodyOf, isDevice } from '../../../core/src/packages.ts';
import type { BesidePackage } from '../../../core/src/packages.ts';
import type { Footprint } from '../../../core/src/bodies.ts';
import type { Placement, PlacedBoard, PlacedIc, PlacedJumper, PlacedPart } from '../../../core/src/place.ts';
import type { PartKind } from '../../../core/src/circuit.ts';
import { wireOrder } from '../../../core/src/steps.ts';
import type { BuildStep } from '../../../core/src/steps.ts';
import { formatHenries, parseValue } from '../../../core/src/values.ts';
import { ADAPTER_HEIGHT, buildAdapter } from './adapter.ts';
import { drawMark } from '../mark.ts';
import { buildChip } from './chip.ts';
import { buildDevice, DEVICE_HEIGHT } from './device.ts';
import { ModelKit } from './kit.ts';
import { supplyLead, usbPlug } from './lead.ts';
import { plainLegs } from './legs.ts';
import { arch, archPoints, closest, springPath, springPoints, wire } from './metal.ts';
import { buildPart, capacitanceText, LED_HEX } from './part.ts';
import { buildEsp32, ESP32_HEADER } from './esp32.ts';
import { buildUno, UNO_SOCKET_TOP, UNO_TOP } from './uno.ts';
import { FINISH_MS } from './finish.ts';
import { nearSpan } from './follow.ts';
import type { Span } from './follow.ts';
import { Glide, slideTime } from './motion.ts';

export type ViewMode = 'top' | 'tilted' | 'free';

const ACCENT = 0x0e7a62;
// A hole's name beside its ring, in screen pixels.
const TAG_HEIGHT = 22;
// The red and the blue of the rails, for plus and minus.
const PLUS = 0xd93b3b;
const MINUS = 0x2f6fd6;
// The board's plastic, the off-white of a real one, a little yellow: its top as lit here shows as
// #faf8f3, apart from a white page. Its sides and the floor of its channel a little darker.
// Where the board's left end is, in columns.
const BOARD_LEFT = -0.6;
const BOARD_FACE = 0xf5f2ec;
const BOARD_SIDE = 0xe3e0d8;
const BOARD_CHANNEL = 0xece9e3;
// The grey of the numbers and letters printed on the board.
const BOARD_PRINT = '#7b7f85';
// The + and - printed past the ends of the red and blue lines: how wide, how thick their strokes,
// and how far their middle is from the line's end, in pitches.
const SIGN = { size: 0.44, stroke: 0.08, out: 0.5 };
// A black wire.
const BLACK = 0x222428;
// Which leg is plus and which is minus on polarized parts.
const POLARITY: Partial<Record<PlacedPart['kind'], Record<string, '+' | '-'>>> = {
  led: { A: '+', K: '-' },
  diode: { A: '+', K: '-' },
  zener: { A: '+', K: '-' },
  'capacitor-polarized': { '+': '+', '-': '-' },
  photodiode: { A: '+', K: '-' },
  phototransistor: { C: '+', E: '-' },
  microphone: { '+': '+', '-': '-' },
};

// The board's long edges, in z.
const BOARD_TOP = 5.5 - 10.25;
const BOARD_BOTTOM = 5.5 + 10.25;

const DROP_HEIGHT = 6;
const MOVE_MS = 360;
// How far out a USB plug starts, in line with its socket, and how long it takes to go in.
const PLUG_AWAY = 5;
const PLUG_MS = 1000;
// A whole board clearing at once takes longer, so it is not over before it is seen.
const CLEAR_MS = 900;
// How long the last look around the finished board takes.
const LOOK_MS = 6500;

// None of them white: the board is.
const SIGNAL_WIRES = [0x1d9e75, 0xe8743b, 0x7f77dd, 0xe3b41f, 0x3fa7d6];


// Where each body starts and ends above the board, in pitches, as drawn below. A wire can
// slip under a standing part held up on its legs; otherwise it arches over the top.
const BODY_HEIGHT: Record<PartKind, { bottom: number; top: number }> = {
  resistor: { bottom: 0.45, top: 1.45 },
  diode: { bottom: 0.5, top: 1.35 },
  zener: { bottom: 0.5, top: 1.35 },
  diac: { bottom: 0.5, top: 1.35 },
  inductor: { bottom: 0.4, top: 1.5 },
  capacitor: { bottom: 1.75, top: 3.35 },
  photoresistor: { bottom: 1.5, top: 2.3 },
  thermistor: { bottom: 1.75, top: 3.15 },
  'capacitor-polarized': { bottom: 1.5, top: 5.6 },
  led: { bottom: 1.5, top: 4.15 },
  photodiode: { bottom: 1.5, top: 4.15 },
  phototransistor: { bottom: 1.5, top: 4.15 },
  microphone: { bottom: 1.5, top: 3.3 },
  lamp: { bottom: 1.5, top: 4.15 },
  // Never on the board: its leads go to the rails.
  battery: { bottom: 0, top: 0 },
  ic: { bottom: 0.45, top: 1.32 },
};
const WIRE_RADIUS = WIRE.radius;
// How far a jumper wire's metal end shows above its hole before the insulation starts.
const WIRE_TIP = WIRE.tip;
// The black plastic of a jumper wire's end, female or male.
const END_PLASTIC = 0x141517;
// A wire's end, female or male, drawn smaller than a real one (a Dupont housing is 2.5 mm square
// and 14 mm long) so that what it goes onto or into stays in sight: its plastic narrower than the
// pitch and short, standing a little above the board or the hole with a metal pin seen under it,
// the board's own going up into a female end and the wire's own going down from a male end into
// the hole. A female end still covers the pin, which reaches 6 mm above the board. Its top, where
// the wire leaves.
const WIRE_END = { lift: 0.55, high: 5 / 2.54, wide: 0.56, pin: 0.09 };
const END_TOP = WIRE_END.lift + WIRE_END.high;
// Wires that would touch are lifted over each other, this far apart at least, but no higher
// than this. The placer counts on the same, so that it never lays two wires where they can't be
// lifted clear of each other.
const WIRE_GAP = WIRE.gap;
const WIRE_MAX = WIRE.most;
// A flat wire lies on the board; where it crosses another one, it goes over it in a little hump
// this long on each side.
const FLAT_Y = WIRE_RADIUS + 0.01;
const HUMP = 0.45;

type Obstacle = { fp: Footprint; bottom: number; top: number };

// Where a jumper wire runs: its two ends, how high it arches, and the bodies under its path.
interface WireShape {
  a: THREE.Vector3;
  b: THREE.Vector3;
  len: number;
  out: number;
  h: number;
  // The lowest it can go: as high as it stands on its own, over the bodies in its way. Another
  // wire can bring it down to this, never lower.
  least: number;
  under: Obstacle[];
  points: THREE.Vector3[];
  // An end on a pin of an ESP32 board beside the breadboard: where the pin comes up out of the
  // board. The wire's female end stands a little above it, on the pin, and the wire leaves from
  // its top, a or b.
  pinA?: THREE.Vector3;
  pinB?: THREE.Vector3;
  // An end of a wire to a board beside the breadboard that is a male end, in a hole or a rail of
  // the breadboard or in a socket of an Uno: the top of the hole or socket, its pin going down into
  // it and its black plastic above, the wire leaving from its top, a or b.
  maleA?: THREE.Vector3;
  maleB?: THREE.Vector3;
  // A wire to a board beside the breadboard, which bends in one smooth curve instead of arching
  // over the breadboard; for it, `h` is how much wider the curve is (springPoints).
  springy: boolean;
  // A flat wire, lying on the board along `line` (its ends and bends) and never raised.
  flat?: boolean;
  line?: THREE.Vector3[];
}
// A board beside the breadboard lies on the table, under the breadboard's top: its underside
// 1.5 mm up, on the solder under it, where the breadboard's bottom is at -2.4.
const BESIDE_Y = -1.8;
const TABLE = BESIDE_Y - 0.6;
// How high a wire's end in a socket of such a board is.
const SOCKET_Y = BESIDE_Y + UNO_SOCKET_TOP;
// An ESP32 board stands on the table on its pins. A wire's female end is drawn pushed down onto a
// pin from above, over the leg it goes onto, and the wire leaves from the top of it.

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

const inductanceText = (value: string | undefined): string => {
  const henries = parseValue(value ?? '');
  return henries === undefined ? (value ?? '') : formatHenries(henries);
};

function partTip(part: PlacedPart): Tip {
  const cap = capacitanceText(part.value).replace(/(\d)([µnp]F)/, '$1 $2');
  switch (part.kind) {
    case 'resistor':
      return { title: part.ref, sub: `${resistanceText(part.value)} resistor`, swatch: '#e7d3a8' };
    case 'led': {
      const colour = part.value ? part.value[0].toUpperCase() + part.value.slice(1) : '';
      return { title: part.ref, sub: `${colour} LED`.trim(), swatch: `#${(LED_HEX[part.value ?? 'red'] ?? LED_HEX.red).toString(16).padStart(6, '0')}` };
    }
    case 'capacitor-polarized':
      return { title: part.ref, sub: `${cap} electrolytic`, swatch: '#23417a' };
    case 'capacitor':
      return { title: part.ref, sub: `${cap} ceramic`, swatch: '#e8a33c' };
    case 'inductor':
      return { title: part.ref, sub: `${inductanceText(part.value)} inductor`.trim(), swatch: '#4fa89c' };
    case 'photoresistor':
      return { title: part.ref, sub: part.value ? `${resistanceText(part.value)} photoresistor` : 'Photoresistor', swatch: '#c2452f' };
    case 'thermistor':
      return { title: part.ref, sub: part.value ? `${resistanceText(part.value)} thermistor` : 'Thermistor', swatch: '#8b9094' };
    case 'diode':
      return { title: part.ref, sub: 'Diode', swatch: '#2b2d30' };
    case 'zener':
      return { title: part.ref, sub: `${part.value ?? ''} zener diode`.trim(), swatch: '#c9622c' };
    case 'diac':
      return { title: part.ref, sub: `${part.value ?? ''} diac`.trim(), swatch: '#3d6fb8' };
    case 'photodiode':
      return { title: part.ref, sub: 'Photodiode', swatch: '#dfe8ec' };
    case 'phototransistor':
      return { title: part.ref, sub: 'Phototransistor', swatch: '#dfe8ec' };
    case 'microphone':
      return { title: part.ref, sub: 'Electret microphone', swatch: '#a3a9af' };
    case 'lamp':
      return { title: part.ref, sub: part.value ? `${part.value} lamp` : 'Lamp', swatch: '#f4efd8' };
    default:
      return { title: part.ref, sub: part.kind };
  }
}

// The supply's leads and the USB cables, which go in together when the power goes on.
const POWER = 'power';
const keyOf = (s: BuildStep | undefined) => (s?.item ? `${s.item.type}:${s.item.id}` : s?.power ? POWER : undefined);
// A pin beside the breadboard, by where it is.
const pinKey = (x: number, z: number) => `${x.toFixed(2)},${z.toFixed(2)}`;
// A wire to a board beside the breadboard, female-to-male to an ESP32, male-to-male to an Uno.
const toBoard = (j: PlacedJumper) => j.from.kind === 'socket' || j.to.kind === 'socket';

interface Item {
  group: THREE.Group;
  materials: THREE.MeshStandardMaterial[];
  moves: Move[];
  // How long it takes, if not MOVE_MS.
  ms?: number;
}

// How a thing goes in: from `away` of where it rests, and back out the same way.
interface Move {
  thing: THREE.Object3D;
  rest: THREE.Vector3;
  away: THREE.Vector3;
}

// Straight down onto its holes.
const dropping = (thing: THREE.Object3D): Move => ({ thing, rest: thing.position.clone(), away: new THREE.Vector3(0, DROP_HEIGHT, 0) });

// 1 is all the way out, 0 at rest.
const moveTo = (items: readonly Item[], out: number): void => {
  for (const { thing, rest, away } of items.flatMap((i) => i.moves)) thing.position.copy(rest).addScaledVector(away, out);
};

// Some parts, like an LED's lens, always are.
function seeThrough(m: THREE.Material, on: boolean): void {
  const transparent = on || m.userData.alwaysTransparent === true;
  if (m.transparent !== transparent) m.needsUpdate = true;
  m.transparent = transparent;
}

const supplyColour = (volts: number): number => (volts > 0 ? PLUS : volts === 0 ? BLACK : MINUS);

// What is in already, while the next item goes in: faint enough that the new one stands out, clear
// enough to see where each part sits.
const DIMMED = 0.36;

// A round spot that fades out, for the light around an LED.
function softDisc(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, 'rgba(255,255,255,0.9)');
  fade.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

const UP = new THREE.Vector3(0, 1, 0);
// Which way the tilted camera looks at the middle of the board.
const TILTED = new THREE.Vector3(-18, 38, 55);
// How far the camera sits from what it looks at. Seen without perspective the picture is the
// same from any distance, so it stays well back: turned to look along the breadboard, with a
// board beside it moving the middle of the picture over, the breadboard's nearest end would
// otherwise be behind the camera and cut away.
const CAMERA_AWAY = 300;
// The least room between a hole that is used and the edge of the picture.
const EDGE = 1.2;
// The outer lines of the rails, with some air.
const BOARD_Z = { min: -4.1, max: 15.1 };
// The corner of the picture that the Share button is in, with room for half a name beside and under
// it, in pixels.
const CORNER = { width: 140, height: 72 };
// Free columns the start screen's demo shows past each end of the circuit.
const DEMO_SPARE = 3;

export class BoardScene {
  private host: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, CAMERA_AWAY * 3);
  private controls: OrbitControls;
  private items = new Map<string, Item>();
  private rings = new THREE.Group();
  private kit: ModelKit;
  private resize: ResizeObserver;
  private bounds = { minX: 0, maxX: 10, minZ: -4.5, maxZ: 15.5 };
  // Every body on the board, seen from above, with its height: wires arch over them.
  private obstacles: Obstacle[] = [];
  // Beside the breadboard, an ESP32 board's pins and the female ends standing on them: wires
  // leave from high up there, so they are checked along the arch itself. A female end is known by
  // where its pin is.
  private tall: { minX: number; maxX: number; minZ: number; maxZ: number; top: number; pin?: string }[] = [];
  private view: ViewMode = 'tilted';
  private frame = 0;
  private raycaster = new THREE.Raycaster();
  private hoverFrame = 0;
  // The part going in this step is lowered onto the board instead of appearing in place.
  private anim: { direction: 'down' | 'up'; items: Item[]; start: number; length: number } | undefined;
  private partsByRef = new Map<string, PlacedPart>();
  // Where each item's feet are.
  private feet = new Map<string, Point[]>();
  // Those feet again, and how high what stands on them reaches.
  private used: THREE.Vector3[] = [];
  // The names of this step's holes, each beside its ring and always the same size on screen.
  // `from` is the middle of what goes in: a tag stands on the far side of its hole from it.
  // The name of a supply lead has no `from`: it is on the lead itself.
  private tags: { sprite: THREE.Sprite; at: THREE.Vector3; from?: THREE.Vector3; width: number }[] = [];
  private tagMaterials = new Map<string, THREE.SpriteMaterial>();
  private marks:
    | {
        ringGeo: THREE.BufferGeometry;
        ringMat: THREE.Material;
        litMetal: THREE.Material;
        litPlastic: THREE.Material;
      }
    | undefined;
  // The plastic and metal of each pin or socket of a board beside the breadboard, by `U1.GPIO2`:
  // while a step wires one, it turns green, as on the parts page, instead of getting a ring.
  private boardPins = new Map<string, THREE.Mesh[]>();
  private litPins: { mesh: THREE.Mesh; rest: THREE.Material | THREE.Material[] }[] = [];
  private lastIndex = -1;
  private rails: RailOrder = DEFAULT_RAIL_ORDER;
  // Which letters the student's board prints by its rows: nothing until they have said.
  private lettering: Lettering | undefined;
  private down: { x: number; y: number } | undefined;

  // Called with what is under the pointer (null when nothing).
  onHover: (hit: { tip: Tip; x: number; y: number } | null) => void = () => {};
  // Called on a tap on the board, which takes the place of what the list picked.
  onPicked: () => void = () => {};
  private ledTimers: number[] = [];
  private glows: { sprite: THREE.Sprite; key: string }[] = [];
  // What this step shows, and the item the student tapped to look at on its own.
  private showing: { current?: string; all: boolean; leaving: Set<string> } = { all: false, leaving: new Set() };
  private alone: string | undefined;
  // On the finished board: the step whose part is picked from the list of what to check.
  private pointed: BuildStep | undefined;
  private steps: BuildStep[] = [];
  private haloMap?: THREE.Texture;
  // The last look around: where the camera stands from what it looks at when that is over, and how
  // far round it is by then.
  private around: { home: THREE.Vector3; angle: (now: number) => number; over: (now: number) => boolean } | undefined;
  // Whether a finger stopped that on its way, which leaves the board turned.
  private askew = false;
  private dimDone = true;
  private whole = false;
  // A demo of either kind: nothing to drag, tap or read beside the holes.
  private demo = false;
  private columns = 0;
  private board: BoardProfile = FULL_830;
  // Where a board beside the breadboard begins, if there is one; its scene items; the corners
  // of its box; and whether it is out yet. The picture makes room for it only once it is.
  private besideLeft: number | undefined;
  private besideKeys = new Set<string>();
  private besideUsed: THREE.Vector3[] = [];
  private besideShown = false;
  // The boards beside the breadboard by their reference, for where their pins are.
  private besideType = new Map<string, BesidePackage>();
  // The breadboard columns the circuit uses.
  private cols: number[] = [];
  // Where the names of the leads and USB cables go; what the picture has to hold of them; and
  // whether they are on.
  private powerTags: { name: string; colour: number; at: THREE.Vector3 }[] = [];
  private powerUsed: THREE.Vector3[] = [];
  private powerShown = false;
  // The picture on its way to what a step uses: the edges of what is seen, and the middle of it.
  private lens: Glide | undefined;
  private look: Glide | undefined;
  // On a phone: the columns of a long circuit that are shown, and how much of the bottom of the
  // picture the step's card covers, in pixels.
  private near: Span | undefined;
  // The steps go by on their own.
  private passing = false;
  private under = 0;
  // The letters of the rows, at the left edge of the picture.
  private rowNames: HTMLElement | undefined;
  // Microcontroller boards, beside the breadboard or on it: never see-through while building, since
  // the wires go to their pins.
  private boards = new Set<string>();

  // For the start screen's demo: placed parts keep full colour, and the board is seen close:
  // all of its depth, rails included, and a few free columns either side of the circuit.
  // `close` frames only what the circuit uses, as the build guide does, for a small panel.
  setDemoMode(on: boolean, close = false): void {
    this.demo = on;
    this.dimDone = !on;
    this.whole = on && !close;
    // The demo can't be dragged or zoomed, but hovering a part still shows what it is,
    // and a finger landing on it scrolls the page as usual.
    this.controls.enabled = !on;
    this.renderer.domElement.style.touchAction = on ? 'pan-y' : 'none';
    this.setView(this.view);
  }

  // Lights the LEDs the way the finished circuit does; without any, all go dark.
  private runLeds(leds: Record<string, LedBehaviour>): void {
    this.ledTimers.forEach(clearTimeout);
    this.ledTimers = [];
    for (const glow of this.glows) glow.sprite.removeFromParent();
    this.glows = [];
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    for (const [key, item] of this.items) {
      const lens = item.materials.find((m) => m.userData.ledLens);
      if (!lens) continue;
      const halo = this.halo(key, item.group, lens);
      const set = (on: boolean) => {
        lens.emissive.setHex(on ? lens.userData.ledGlow : lens.userData.ledRest);
        lens.emissiveIntensity = on ? 1.8 : 1;
        if (halo) halo.visible = on;
        this.requestRender();
      };
      const does = key.startsWith('part:') ? leds[key.slice(5)] : undefined;
      if (!does || does.kind === 'on' || still) {
        set(!!does);
        continue;
      }
      // Never more than three flashes a second, however fast the real one is.
      const stretch = Math.max(1, 1 / 3 / (does.lit + does.dark));
      const turn = (on: boolean) => {
        set(on);
        this.ledTimers.push(window.setTimeout(() => turn(!on), (on ? does.lit : does.dark) * stretch * 1000));
      };
      turn(does.first);
    }
  }

  // A soft light around a lit LED.
  private halo(key: string, group: THREE.Group, lens: THREE.MeshStandardMaterial): THREE.Sprite | undefined {
    const box = new THREE.Box3();
    group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material === lens) box.expandByObject(o);
    });
    if (box.isEmpty()) return undefined;
    this.haloMap ??= softDisc();
    const material = new THREE.SpriteMaterial({ map: this.haloMap, color: lens.userData.ledGlow, transparent: true, opacity: 0.6, depthWrite: false });
    const sprite = new THREE.Sprite(material);
    sprite.position.copy(box.getCenter(new THREE.Vector3())).add(new THREE.Vector3(0, 0.4, 0));
    sprite.scale.setScalar(7);
    sprite.visible = false;
    this.scene.add(sprite);
    this.glows.push({ sprite, key });
    return sprite;
  }

  // Once around a little and back, to look the finished board over. Any touch ends it.
  private lookAround(): void {
    if (this.demo || this.view === 'top' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const began = performance.now();
    const part = (now: number) => Math.min(1, (now - began) / LOOK_MS);
    this.around = {
      home: this.camera.position.clone().sub(this.controls.target),
      angle: (now) => 0.5 * Math.sin(2 * Math.PI * part(now)) * Math.sin(Math.PI * part(now)),
      over: (now) => part(now) >= 1,
    };
  }

  // Back from wherever that got to, when the build goes back a step.
  private lookBack(): void {
    if (!this.around) return;
    const now = performance.now();
    const back = new Glide([this.around.angle(now)], [0], now, slideTime(0));
    this.around = { home: this.around.home, angle: (t) => back.at(t)[0], over: (t) => back.over(t) };
  }

  // The board as a picture on white, for a report, with the site's mark and address small in a
  // strip under it, where they cover nothing. Asked for while something still moves, it is taken
  // from where that ends, with nothing cut off.
  picture(): string {
    this.advance(Infinity);
    this.draw();
    const from = this.renderer.domElement;
    const mark = Math.round(Math.min(64, Math.max(20, Math.min(from.width, from.height) * 0.04)));
    const strip = Math.round(mark * 1.8);
    const page = document.createElement('canvas');
    page.width = from.width;
    page.height = from.height + strip;
    const g = page.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, page.width, page.height);
    g.drawImage(from, 0, 0);
    const left = Math.round(mark * 0.6);
    const middle = from.height + strip / 2;
    g.globalAlpha = 0.8;
    drawMark(g, left, middle - mark / 2, mark);
    const font = getComputedStyle(document.documentElement).getPropertyValue('--sans').trim() || 'sans-serif';
    g.font = `600 ${Math.round(mark * 0.55)}px ${font}`;
    g.fillStyle = '#5b6169';
    g.textBaseline = 'middle';
    g.fillText('circuitplan.com', left + mark * 1.25, middle);
    return page.toDataURL('image/png');
  }

  // The board as it is now, on nothing: for a card's picture.
  still(): string {
    this.draw();
    return this.renderer.domElement.toDataURL('image/png');
  }

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    // A phone can take the 3D away while the page is in the background, and give it back.
    this.renderer.domElement.addEventListener('webglcontextrestored', () => this.requestRender());
    this.kit = new ModelKit(this.renderer);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd9dcd6, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-20, 40, 30);
    this.scene.add(sun);
    this.scene.add(this.rings);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.screenSpacePanning = true;
    // A finger that moves the board takes over from a slide; a tap lets that go on.
    this.controls.addEventListener('change', () => {
      this.look = undefined;
      this.requestRender();
    });
    this.controls.addEventListener('start', () => {
      this.askew ||= !!this.around;
      this.around = undefined;
    });

    this.resize = new ResizeObserver(() => {
      if (this.cols.length && this.onPhone()) return this.reframe(false);
      this.lens = undefined;
      this.fit();
    });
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

  private startAnimation(direction: 'down' | 'up', items: Item[]): void {
    moveTo(items, direction === 'down' ? 1 : 0);
    // What leaves fades on its way up.
    if (direction === 'up') for (const m of items.flatMap((i) => i.materials)) seeThrough(m, true);
    this.anim = { direction, items, start: performance.now(), length: items.length > 1 ? CLEAR_MS : (items[0].ms ?? MOVE_MS) };
    this.requestRender();
  }

  // Jumps a running move to its end state.
  private finishAnimation(): void {
    const a = this.anim;
    if (!a) return;
    moveTo(a.items, 0);
    if (a.direction === 'up') for (const { group } of a.items) group.visible = false;
    this.anim = undefined;
  }

  // Puts everything where it is at this moment; says whether something still moves.
  private advance(now: number): boolean {
    const a = this.anim;
    if (a) {
      const t = Math.min(1, (now - a.start) / a.length);
      // Down: fast then settling. Up: a soft start, gone to nothing by the top.
      moveTo(a.items, a.direction === 'down' ? Math.pow(1 - t, 3) : t * t);
      if (a.direction === 'up') for (const m of a.items.flatMap((i) => i.materials)) m.opacity = (m.userData.baseOpacity ?? 1) * (1 - t * t * (3 - 2 * t));
      if (t >= 1) this.finishAnimation();
    }
    if (this.lens) {
      const [left, right, top, bottom] = this.lens.at(now);
      Object.assign(this.camera, { left, right, top, bottom });
      this.camera.updateProjectionMatrix();
      if (this.lens.over(now)) this.lens = undefined;
    }
    if (this.look || this.around) {
      const from = this.around?.home.clone().applyAxisAngle(UP, this.around.angle(now)) ?? this.camera.position.clone().sub(this.controls.target);
      if (this.look) this.controls.target.fromArray(this.look.at(now));
      this.camera.position.copy(this.controls.target).add(from);
      if (this.around) this.camera.lookAt(this.controls.target);
      if (this.look?.over(now)) this.look = undefined;
      if (this.around?.over(now)) this.around = undefined;
    }
    return !!(this.anim || this.lens || this.look || this.around);
  }

  private handleDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY };
  };

  // A tap (not a drag) on an item: show what it is and which holes it is in, with everything
  // else see-through. Another tap on it, or one beside the parts, brings the rest back.
  private handleUp = (e: PointerEvent) => {
    const d = this.down;
    this.down = undefined;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return;
    const hit = this.pick(e.clientX, e.clientY);
    if (!this.demo) {
      this.pointed = undefined;
      this.onPicked();
      this.alone = hit && hit.key !== this.alone ? hit.key : undefined;
      this.paint();
      this.mark(this.alone ? this.steps.find((s) => keyOf(s) === this.alone) : this.steps[this.lastIndex]);
      this.requestRender();
    }
    if (!hit) return this.onHover(null);
    const rect = this.host.getBoundingClientRect();
    this.onHover({ tip: hit.tip, x: e.clientX - rect.left, y: e.clientY - rect.top });
  };

  // Full colour for what matters now, see-through for the rest.
  private paint(): void {
    const { current, all, leaving } = this.showing;
    const dimmed = (key: string) => (this.alone ? key !== this.alone && !(this.pointed && this.boards.has(key)) : !all && key !== current && !leaving.has(key) && this.dimDone && !this.passing && !this.boards.has(key));
    // The wire picked or wired in this step has its female ends green, with the pins under them.
    const picked = this.alone ?? (all ? undefined : current);
    for (const [key, item] of this.items) {
      const dim = dimmed(key);
      for (const m of item.materials) {
        if (m.userData.endPlastic) {
          const on = key === picked;
          m.color.setHex(on ? ACCENT : END_PLASTIC);
          m.emissive.setHex(on ? ACCENT : 0x000000);
          m.emissiveIntensity = on ? 0.35 : 0;
        }
        seeThrough(m, dim);
        m.opacity = dim ? DIMMED : (m.userData.baseOpacity ?? 1);
        m.depthWrite = !dim;
      }
    }
    for (const g of this.glows) g.sprite.material.opacity = dimmed(g.key) ? 0.15 : 0.6;
  }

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

  // Lettering: which letters the student's board prints by its rows. Until it is known the board
  // prints no row letters, and holes are not named.
  setPlacement(placement: Placement, rails: RailOrder = DEFAULT_RAIL_ORDER, lettering?: Lettering): void {
    this.rails = rails;
    this.lettering = lettering;
    // The letters beside the rows are made again, with these letters.
    this.rowNames?.remove();
    this.rowNames = undefined;
    this.clear();
    this.lastIndex = -1;
    this.partsByRef = new Map(placement.parts.map((p) => [p.ref, p]));
    this.feet = new Map<string, Point[]>([
      ...placement.ics.map((i): [string, Point[]] => [`ic:${i.ref}`, i.pins.map((p) => p.hole)]),
      ...placement.beside.map((b): [string, Point[]] => [`ic:${b.ref}`, b.pins.map((p) => p.socket)]),
      ...placement.parts.map((p): [string, Point[]] => [`part:${p.ref}`, p.legs.map((l) => l.hole)]),
      ...placement.jumpers.map((j): [string, Point[]] => [`jumper:${j.id}`, [j.from, j.to]]),
    ]);
    this.marks = {
      ringGeo: this.track(new THREE.RingGeometry(0.32, 0.5, 32)),
      ringMat: this.track(new THREE.MeshBasicMaterial({ color: ACCENT, side: THREE.DoubleSide })),
      litMetal: this.mat(ACCENT, { metalness: 0.5, roughness: 0.5, emissive: ACCENT, emissiveIntensity: 0.6 }),
      litPlastic: this.mat(ACCENT, { roughness: 0.8, emissive: ACCENT, emissiveIntensity: 0.35 }),
    };
    this.buildBoard(placement);
    const netColour = this.netColours(placement);
    const end = (p: Point) =>
      p.kind === 'hole' ? this.holeText(p) : p.kind === 'socket' ? `${p.ref} ${p.mark}` : `${p.rail.startsWith('top') ? 'top' : 'bottom'} ${p.rail.endsWith('+') ? 'red' : 'blue'} rail`;
    const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
    for (const ic of placement.ics) {
      this.addItem(`ic:${ic.ref}`, { title: ic.ref, sub: ic.part, swatch: '#2b2d30' }, (m) => this.buildIc(ic, m));
    }
    this.boards = new Set([...placement.beside, ...placement.ics.filter((i) => i.package.type === 'NANO' || i.package.type === 'PICO')].map((b) => `ic:${b.ref}`));
    this.besideType = new Map(placement.beside.map((b) => [b.ref, b.package.type]));
    for (const b of placement.beside) {
      this.addItem(`ic:${b.ref}`, { title: b.ref, sub: b.part, swatch: '#17808e' }, (m) => this.buildBeside(b, m));
    }
    for (const part of placement.parts) this.addItem(`part:${part.ref}`, partTip(part), (m) => this.buildPart(part, m));
    this.obstacles = [
      ...placement.ics.map((ic) => {
        const { type } = ic.package;
        return { fp: bodyOf(ic.package, ic.startCol), ...(isDevice(type) ? DEVICE_HEIGHT[type] : type === 'SOIC' ? ADAPTER_HEIGHT : BODY_HEIGHT.ic) };
      }),
      ...placement.parts.flatMap((p) => {
        const fp = partFootprint(p.kind, p.legs[0].hole, p.legs[1].hole);
        return fp ? [{ fp, ...BODY_HEIGHT[p.kind] }] : [];
      }),
    ];
    this.tall = [
      ...placement.beside.filter((b) => malePins(b.package.type)).map((b) => {
        const { left, top } = BESIDE[b.package.type];
        const { length, width, antenna } = OUTLINE[b.package.type];
        return { minX: left, maxX: left + length + antenna, minZ: top, maxZ: top + width, top: TABLE + ESP32_HEADER.pinTip };
      }),
      // The ends of the wires to a board beside the breadboard: female on its pins, male in the
      // breadboard and in an Uno's sockets.
      ...placement.jumpers.filter(toBoard).flatMap((j) => [j.from, j.to]).map((p) => {
        const [x, y, z] = this.xzVec(p);
        const female = this.onPin(p);
        const half = WIRE_END.wide / 2;
        return { minX: x - half, maxX: x + half, minZ: z - half, maxZ: z + half, top: female ? y : y + END_TOP, pin: pinKey(x, z) };
      }),
    ];
    const shapes = this.wireShapes(placement.jumpers);
    for (const j of placement.jumpers) {
      const colour = netColour(j.net);
      const ends = [end(j.from), end(j.to)];
      // One that joins the two halves of a rail has both its ends in that rail.
      const sub = ends.includes(undefined) ? '' : j.purpose === 'rail-join' ? `${ends[0]}, across the middle` : ends.join(' to ');
      this.addItem(`jumper:${j.id}`, { title: 'Wire', sub, swatch: hex(colour) }, (m) =>
        this.buildJumper(shapes.get(j.id)!, colour, m),
      );
    }

    const cols = [
      ...placement.ics.flatMap((i) => i.pins.map((p) => p.hole.col)),
      ...placement.parts.flatMap((p) => p.legs.map((l) => l.hole.col)),
      // A wire's end in a socket beside the breadboard is held by that board's box.
      ...placement.jumpers.flatMap((j) => [j.from, j.to].filter((p) => p.kind !== 'socket').map((p) => p.col)),
    ];
    this.cols = cols;
    // A board beside the breadboard is seen whole, its USB socket too.
    const side = placement.beside[0]?.package.type;
    this.besideLeft = side ? BESIDE[side].left - OUTLINE[side].usb : undefined;
    this.besideKeys = new Set(placement.beside.map((b) => `ic:${b.ref}`));
    this.besideShown = this.besideKeys.size > 0;
    this.powerShown = false;
    this.frameBounds();
    const top = new THREE.Box3();
    this.used = [...this.feet].flatMap(([key, feet]) => {
      const group = this.items.get(key)?.group;
      const y = group ? top.setFromObject(group).max.y : 0;
      return feet.flatMap((p) => {
        if (p.kind === 'socket') return [];
        const [x, z] = this.xz(p);
        return [new THREE.Vector3(x, 0, z), new THREE.Vector3(x, y, z)];
      });
    });
    this.besideUsed = [];
    for (const b of placement.beside) {
      const type = b.package.type;
      const { length, width, usb, antenna } = OUTLINE[type];
      const { left, top } = BESIDE[type];
      const [low, high] = malePins(type) ? [TABLE, TABLE + ESP32_HEADER.seat + END_TOP] : [BESIDE_Y, BESIDE_Y + UNO_TOP];
      for (const x of [left - usb, left + length + antenna]) {
        for (const z of [top, top + width]) this.besideUsed.push(new THREE.Vector3(x, low, z), new THREE.Vector3(x, high, z));
      }
    }
    this.setView(this.view);
  }

  // What the picture has to hold: the columns the circuit uses, and a board beside the
  // breadboard once it is out.
  private frameBounds(): void {
    const left = this.besideShown ? this.besideLeft : undefined;
    const all = { min: Math.min(...this.cols, ...(left === undefined ? [] : [left])) - 1.5, max: Math.max(...this.cols) + 1.5 };
    // A USB plug is past the end of the board it goes into.
    const holes = this.stepHoles().map((p) => p.x);
    const reach = { min: Math.min(all.min, ...holes.map((x) => x - EDGE)), max: all.max };
    this.near = this.onPhone() && !this.passing ? nearSpan(reach, holes, this.columnsToRead(), this.near) : undefined;
    const { min, max } = this.near ?? all;
    this.bounds = { minX: min, maxX: max, minZ: -4.5, maxZ: 15.5 };
  }

  // What lies over the picture: the view buttons at its top, and the card at its bottom. Only a
  // phone has something there.
  private covered(): number {
    return Number(getComputedStyle(this.host).getPropertyValue('--covered') || 0);
  }

  private coveredBelow(): number {
    return this.onPhone() ? Number(getComputedStyle(this.host).getPropertyValue('--under') || 0) + this.under : 0;
  }

  private onPhone(): boolean {
    return !this.demo && this.covered() > 0;
  }

  // As many columns as fit beside each other when the depth of the board fills the picture.
  private columnsToRead(): number {
    const [w, h] = [this.host.clientWidth || 1, this.host.clientHeight || 1];
    return (this.seenDepth() / (1 - (this.covered() + this.coveredBelow() - this.under) / h)) * (w / h);
  }

  // In the tilted view the board's depth is foreshortened by the camera angle.
  private seenDepth(): number {
    const depth = this.bounds.maxZ - this.bounds.minZ;
    return this.view === 'top' ? depth : depth * 0.55 + 5;
  }

  // The holes and sockets this step uses. Getting the parts ready, the last look and the finished
  // board use none: they are about all of it.
  private stepHoles(): THREE.Vector3[] {
    const step = this.pointed ?? this.steps[this.lastIndex];
    if (!step || step.finish) return [];
    if (step.power) return this.powerUsed;
    return step.targets.map((p) => new THREE.Vector3(...this.xzVec(p)));
  }

  // The middle of the picture. A phone that is zoomed in looks at what the step uses instead.
  private lookFrom(): THREE.Vector3 {
    const middle = new THREE.Vector3((this.bounds.minX + this.bounds.maxX) / 2, 0, (this.bounds.minZ + this.bounds.maxZ) / 2);
    const holes = this.stepHoles();
    if (this.camera.zoom < 1.05 || !holes.length || !this.onPhone()) return middle;
    const { left, right, top, bottom } = this.camera;
    const [across, up] = [0, 1].map((i) => new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, i));
    return new THREE.Box3().setFromPoints(holes).getCenter(new THREE.Vector3()).addScaledVector(across, -(left + right) / 2).addScaledVector(up, -(top + bottom) / 2);
  }

  // How much of the bottom of the picture the card covers: the last steps have more to say.
  setUnder(pixels: number): void {
    if (pixels === this.under) return;
    this.under = pixels;
    if (this.cols.length && this.onPhone()) this.reframe(this.lastIndex > 0 && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  }

  // While the steps go by on their own, what is in keeps its colour, and a phone shows the whole
  // circuit: going to each step's holes would throw the picture about.
  setPassing(on: boolean): void {
    if (on === this.passing) return;
    this.passing = on;
    this.paint();
    if (this.cols.length && this.onPhone()) this.reframe(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    this.requestRender();
  }

  // When a board beside the breadboard comes out, the picture slides over to make room for it,
  // the breadboard moving aside as the board comes down; when it goes, back. On a phone it slides to
  // the holes of the step as well. The camera keeps its angle and zoom.
  private reframe(animate: boolean): void {
    const now = performance.now();
    const middle = () => new THREE.Vector3((this.bounds.minX + this.bounds.maxX) / 2, 0, (this.bounds.minZ + this.bounds.maxZ) / 2);
    const frame = () => [this.camera.left, this.camera.right, this.camera.top, this.camera.bottom];
    const [from, before, target] = [frame(), middle(), this.controls.target.clone()];
    this.frameBounds();
    this.fit();
    // On a phone the picture goes back to where the step is, wherever a finger has moved it.
    const at = this.onPhone() ? this.lookFrom() : (this.look ? new THREE.Vector3().fromArray(this.look.to) : target.clone()).add(middle()).sub(before);
    const length = animate ? slideTime(at.distanceTo(target) / (this.camera.right - this.camera.left)) : 0;
    this.lens = (this.lens ?? new Glide(from, from)).turn(frame(), now, length);
    this.look = (this.look ?? new Glide(target.toArray(), target.toArray())).turn(at.toArray(), now, length);
    this.advance(now);
    this.requestRender();
  }

  // Shows the build up to and including step `index`.
  showStep(steps: BuildStep[], index: number): void {
    const done = new Set(steps.slice(0, index).flatMap((s) => keyOf(s) ?? []));
    const current = keyOf(steps[index]);
    const showAll = !current && steps[index]?.group === 'Check';
    const was = this.lastIndex;

    // Finish any move still running before the board changes again.
    this.finishAnimation();
    if (!this.items.has(POWER)) this.addPower(steps.find((s) => s.power)?.power);
    const forward = index > this.lastIndex;
    const backward = this.lastIndex >= 0 && index < this.lastIndex;
    // Going back, what was put in after this step lifts off the board instead of vanishing.
    const leaving = new Set(backward ? steps.slice(index + 1, this.lastIndex + 1).flatMap((s) => keyOf(s) ?? []) : []);
    this.lastIndex = index;

    this.showing = { current, all: showAll, leaving };
    this.alone = this.pointed = undefined;
    this.onHover(null);
    const on = (key: string) => (showAll && key !== POWER) || key === current || done.has(key) || leaving.has(key);
    for (const [key, item] of this.items) item.group.visible = on(key);
    this.paint();

    // Forward, the new item comes down onto its holes; back, the undone items go up and fade
    // away. With reduced motion asked for, things just appear and go.
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const incoming = current && forward ? this.items.get(current) : undefined;
    const outgoing = [...leaving].flatMap((k) => this.items.get(k) ?? []);
    if (reduceMotion) {
      for (const { group } of outgoing) group.visible = false;
    } else if (incoming) {
      this.startAnimation('down', [incoming]);
    } else if (outgoing.length > 0) {
      this.startAnimation('up', outgoing);
    }

    this.steps = steps;
    this.mark(steps[index]);

    const besideShown = [...this.besideKeys].some((k) => showAll || k === current || done.has(k));
    const powerShown = current === POWER || done.has(POWER);
    if (besideShown !== this.besideShown || powerShown !== this.powerShown || this.onPhone()) {
      this.besideShown = besideShown;
      this.powerShown = powerShown;
      this.reframe(was >= 0 && !reduceMotion);
    }

    const finish = steps[index]?.finish;
    this.runLeds({});
    // On the way in, the LEDs wait for the tick.
    if (finish && was >= 0 && was !== index && !reduceMotion) this.ledTimers.push(window.setTimeout(() => this.runLeds(finish.leds), FINISH_MS));
    else if (finish) this.runLeds(finish.leds);
    if (was !== index) {
      if (finish) this.lookAround();
      else if (this.around) this.lookBack();
      else if (this.askew && this.view === 'tilted') this.setView(this.view);
    }
    this.requestRender();
  }

  // On the finished board: what one step put in, with its holes named as on that step and everything
  // else see-through. Without a step, all of it again.
  point(index: number | undefined): void {
    const step = index === undefined ? undefined : this.steps[index];
    if (step === this.pointed) return;
    this.pointed = step;
    this.alone = keyOf(step);
    this.onHover(null);
    if (this.around) this.lookBack();
    this.paint();
    this.mark(step ?? this.steps[this.lastIndex]);
    if (this.onPhone()) this.reframe(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    this.requestRender();
  }

  // Where a point is in 3D: on the breadboard's surface, on top of a socket beside it, or for a pin
  // of an ESP32 board beside it, on top of the female end pushed onto that pin.
  private xzVec(p: Point): [number, number, number] {
    const [x, z] = this.xz(p);
    if (p.kind !== 'socket') return [x, 0, z];
    return [x, this.onPin(p) ? TABLE + ESP32_HEADER.seat + END_TOP : SOCKET_Y, z];
  }

  // Whether a point is a pin that a female end goes onto.
  private onPin(p: Point): boolean {
    const type = p.kind === 'socket' ? this.besideType.get(p.ref) : undefined;
    return !!type && malePins(type);
  }

  // Where a wire's end starts its arch, WIRE_TIP below where the arch starts: the point itself,
  // and for a pin, where the pin comes out of its header, for the female end standing on it.
  private wireEnd(p: Point): [THREE.Vector3, THREE.Vector3 | undefined] {
    const [x, y, z] = this.xzVec(p);
    return [new THREE.Vector3(x, y, z), this.onPin(p) ? new THREE.Vector3(x, TABLE + ESP32_HEADER.seat, z) : undefined];
  }

  setView(view: ViewMode): void {
    this.around = this.lens = this.look = undefined;
    this.askew = false;
    this.view = view;
    if (this.cols.length) this.frameBounds();
    this.fit();
    const cx = (this.bounds.minX + this.bounds.maxX) / 2;
    const cz = (this.bounds.minZ + this.bounds.maxZ) / 2;
    this.controls.target.set(cx, 0, cz);
    // Straight down for the top view (nudged so row a stays at the top of the screen);
    // for the tilted and free views, about 33 degrees up and a little from the left,
    // enough to read the parts' height without losing the rows.
    if (view === 'top') this.camera.position.set(cx, CAMERA_AWAY, cz + CAMERA_AWAY / 1600);
    else this.camera.position.copy(TILTED).setLength(CAMERA_AWAY).add(new THREE.Vector3(cx, 0, cz));
    this.camera.lookAt(cx, 0, cz);
    this.controls.enableRotate = view === 'free';
    // One finger moves the board, where it doesn't turn it.
    this.controls.touches.ONE = view === 'free' ? THREE.TOUCH.ROTATE : THREE.TOUCH.PAN;
    this.camera.zoom = 1;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.requestRender();
  }

  dispose(): void {
    this.ledTimers.forEach(clearTimeout);
    this.haloMap?.dispose();
    cancelAnimationFrame(this.hoverFrame);
    this.finishAnimation();
    cancelAnimationFrame(this.frame);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointermove', this.handleMove);
    canvas.removeEventListener('pointerleave', this.handleLeave);
    canvas.removeEventListener('pointerdown', this.handleDown);
    canvas.removeEventListener('pointerup', this.handleUp);
    this.resize.disconnect();
    this.controls.dispose();
    this.clear();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.rowNames?.remove();
  }

  // ---- layout and rendering ----

  // Sizes the canvas and the camera frustum to the panel; returns the half-width in board units.
  private fit(): number {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    const width = this.bounds.maxX - this.bounds.minX;
    let halfH = (Math.max(this.seenDepth(), width * (h / w)) / 2) * 1.06;
    let [midX, midY] = [0, 0];
    // On a wide screen the picture starts at the left end of the board, wherever the circuit is on it.
    let pinLeft: number | undefined;
    // What the tilted camera sees of some points on the board.
    const turn = new THREE.Matrix4().lookAt(TILTED, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)).invert();
    const [cx, cz] = [(this.bounds.minX + this.bounds.maxX) / 2, (this.bounds.minZ + this.bounds.maxZ) / 2];
    const seen = new THREE.Box3();
    if (this.whole && this.columns) {
      // The board's corners, with air around them, cut to a few columns past the circuit.
      const ends = [(this.besideShown ? this.besideLeft : undefined) ?? Math.max(-0.5, this.bounds.minX - DEMO_SPARE), Math.min(this.columns + 1.5, this.bounds.maxX + DEMO_SPARE)];
      for (const x of ends) for (const z of [-4.75, 15.75]) for (const y of [-2.4, 2]) seen.expandByPoint(new THREE.Vector3(x - cx, y, z - cz).applyMatrix4(turn));
      halfH = Math.max((seen.max.y - seen.min.y) / 2, ((seen.max.x - seen.min.x) / 2) * (h / w)) * 1.1;
      midX = (seen.min.x + seen.max.x) / 2;
      midY = (seen.min.y + seen.max.y) / 2;
    } else if (this.used.length) {
      // On a small screen: nothing that is used is past an edge, or under the buttons at the top.
      const shown = this.view === 'top' ? new THREE.Matrix4().makeRotationX(Math.PI / 2) : turn;
      const used = [...this.used, ...(this.besideShown ? this.besideUsed : []), ...(this.powerShown ? this.powerUsed : [])];
      for (const p of this.near ? used.filter((u) => u.x >= this.near!.min && u.x <= this.near!.max) : used) seen.expandByPoint(new THREE.Vector3(p.x - cx, p.y, p.z - cz).applyMatrix4(shown));
      if (this.demo) {
        // A demo seen close: only what the circuit uses, in the middle, with some air.
        const air = EDGE * 1.6;
        halfH = Math.max((seen.max.y - seen.min.y) / 2 + air, ((seen.max.x - seen.min.x) / 2 + air) * (h / w));
        midX = (seen.min.x + seen.max.x) / 2;
        midY = (seen.min.y + seen.max.y) / 2;
      } else {
        const [over, under] = [this.covered() / h, this.coveredBelow() / h];
        const free = 1 - over - under;
        const flat = this.view === 'top' && this.onPhone();
        // From above, a phone has room for the whole depth of the board and nothing more.
        if (flat && !this.under) halfH = Math.max((width * (h / w)) / 2, (BOARD_Z.max - BOARD_Z.min) / 2 / free);
        // Part of a long circuit is always seen at the same size, so that the board only slides.
        if (!this.near && !this.onPhone()) pinLeft = Math.min(seen.min.x, ...[-4.75, 15.75].map((z) => new THREE.Vector3(BOARD_LEFT - cx, 0, z - cz).applyMatrix4(shown).x));
        if (!this.near) halfH = Math.max(halfH, ((seen.max.x - (pinLeft ?? seen.min.x)) / 2 + EDGE) * (h / w));
        if (free < 1) halfH = Math.max(halfH, ((seen.max.y - seen.min.y) / 2 + EDGE) / free);
        const halfW = halfH * (w / h);
        if (!this.near) midX = Math.min(Math.max(0, seen.max.x + EDGE - halfW), seen.min.x - EDGE + halfW);
        // Nor is there an empty strip beside the end of the board, when the board is wider than that.
        const ends = [Math.min((this.besideShown ? this.besideLeft : undefined) ?? -0.6, seen.min.x + cx - EDGE), this.columns + 1.6];
        if (flat && ends[1] - ends[0] > 2 * halfW) midX = Math.min(Math.max(midX, ends[0] - cx + halfW), ends[1] - cx - halfW);
        if (free < 1) {
          midY = Math.max(flat && !this.under ? halfH * (over - under) : 0, seen.max.y + EDGE - halfH * (1 - 2 * over));
          if (under) midY = Math.min(midY, seen.min.y - EDGE + halfH * (1 - 2 * under));
        }
        // The leads go out over the edge of the board, which is otherwise at the edge of the picture.
        else if (this.powerShown) {
          halfH = Math.max(halfH, (seen.max.y - seen.min.y) / 2 + EDGE);
          midY = Math.max(0, seen.max.y + EDGE - halfH);
          // Nor is a name under the Share button, in the corner: the picture moves down, and out when
          // that would cut off the near side of the board.
          const names = this.powerTags.map((t) => new THREE.Vector3(t.at.x - cx, t.at.y, t.at.z - cz).applyMatrix4(shown));
          for (let pass = 0; pass < 20; pass++) {
            const px = (2 * halfH) / h;
            const corner = names.filter((p) => p.x > midX + halfH * (w / h) - CORNER.width * px);
            midY = Math.max(midY, ...corner.map((p) => p.y - halfH + CORNER.height * px));
            if (midY <= Math.max(0, seen.min.y - EDGE + halfH)) break;
            halfH *= 1.02;
          }
        }
      }
    }
    const halfW = halfH * (w / h);
    if (pinLeft !== undefined) midX = pinLeft - EDGE + halfW;
    Object.assign(this.camera, { left: midX - halfW, right: midX + halfW, top: midY + halfH, bottom: midY - halfH });
    this.camera.updateProjectionMatrix();
    this.requestRender();
    return halfW;
  }

  // Rings and names the holes a step uses.
  private mark(step: BuildStep | undefined): void {
    this.rings.clear();
    const marks = this.marks!;
    const targets = step?.targets ?? [];
    for (const { mesh, rest } of this.litPins) mesh.material = rest;
    this.litPins = [];
    for (const p of targets) {
      const meshes = p.kind === 'socket' ? (this.boardPins.get(`${p.ref}.${p.pin}`) ?? []) : [];
      for (const mesh of meshes) {
        this.litPins.push({ mesh, rest: mesh.material });
        mesh.material = (mesh.material as THREE.MeshStandardMaterial).metalness > 0.2 ? marks.litMetal : marks.litPlastic;
      }
      if (meshes.length) continue;
      const [x, y, z] = this.xzVec(p);
      const ring = new THREE.Mesh(marks.ringGeo, marks.ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, y + 0.015, z);
      this.rings.add(ring);
    }
    // Polarized parts: the hole's name with a red + or a blue -, the same colours as the rails,
    // so which way round is clear without reading anything.
    const key = keyOf(step);
    const part = key?.startsWith('part:') ? this.partsByRef.get(key.slice(5)) : undefined;
    const polarity = new Map((part?.legs ?? []).map((l) => [pointKey(l.hole), POLARITY[part!.kind]?.[l.pin]]));
    this.tagHoles(targets.filter((p) => p.kind !== 'rail'), key, polarity);
    // What puts the power on is named in its own step, and when it is picked.
    if (key === POWER) {
      for (const t of this.powerTags) this.addTag(t.name, t.colour, t.at);
    }
  }

  // Names the holes a step uses, and a socket on a board beside the breadboard by what is printed
  // by it. A part with many legs gets a name at each corner only.
  private tagHoles(holes: Exclude<Point, { kind: 'rail' }>[], current: string | undefined, polarity: Map<string, '+' | '-' | undefined>): void {
    this.tags = [];
    if (!holes.length) return;
    const cols = holes.map((h) => h.col);
    const ends = [Math.min(...cols), Math.max(...cols)];
    const named = holes.length > 4 ? holes.filter((h) => ends.includes(h.col)) : holes;
    const body = current ? this.feet.get(current) : undefined;
    const from = new THREE.Vector3();
    for (const p of body ?? holes) from.add(new THREE.Vector3(...this.xzVec(p)).divideScalar((body ?? holes).length));
    for (const h of named) {
      const label = h.kind === 'socket' ? `${h.ref} ${h.mark}` : this.holeText(h);
      if (!label) continue;
      const sign = polarity.get(pointKey(h));
      const name = label + (sign === '+' ? ' +' : sign === '-' ? ' −' : '');
      this.addTag(name, sign === '+' ? PLUS : sign === '-' ? MINUS : ACCENT, new THREE.Vector3(...this.xzVec(h)), from);
    }
  }

  private addTag(name: string, colour: number, at: THREE.Vector3, from?: THREE.Vector3): void {
    const width = 12 + 9 * name.length;
    let material = this.tagMaterials.get(name);
    if (!material) {
      const map = this.canvasTexture(width * 3, TAG_HEIGHT * 3, (ctx) => {
        ctx.scale(3, 3);
        ctx.fillStyle = `#${colour.toString(16).padStart(6, '0')}`;
        ctx.beginPath();
        ctx.roundRect(0, 0, width, TAG_HEIGHT, 6);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 14px "JetBrains Mono", ui-monospace, "Cascadia Mono", Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(name, width / 2, TAG_HEIGHT / 2 + 0.5);
      });
      map.generateMipmaps = false;
      map.minFilter = THREE.LinearFilter;
      material = this.track(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      this.tagMaterials.set(name, material);
    }
    const sprite = new THREE.Sprite(material);
    sprite.renderOrder = 10;
    this.rings.add(sprite);
    sprite.position.copy(at);
    this.tags.push({ sprite, at, from, width });
  }

  // Keeps each tag next to its hole, the same size on screen at any zoom and from any side.
  private placeTags(): void {
    if (!this.tags.length) return;
    const [w, h] = [this.host.clientWidth || 1, this.host.clientHeight || 1];
    const unit = (this.camera.right - this.camera.left) / this.camera.zoom / w;
    this.camera.updateMatrixWorld();
    const onScreen = (v: THREE.Vector3) => {
      const p = v.clone().project(this.camera);
      return new THREE.Vector2((p.x * w) / 2, (p.y * h) / 2);
    };
    // The names of the leads, moved apart where the picture is so small that they would touch.
    const aside = new Map<THREE.Sprite, number>();
    const named = this.tags.filter((t) => !t.from).sort((a, b) => onScreen(a.at).x - onScreen(b.at).x);
    named.slice(1).forEach((t, i) => {
      const [one, other] = [onScreen(named[i].at), onScreen(t.at)];
      const short = (named[i].width + t.width) / 2 + 4 - (other.x - one.x);
      if (short <= 0 || Math.abs(other.y - one.y) > TAG_HEIGHT + 4) return;
      aside.set(named[i].sprite, (aside.get(named[i].sprite) ?? 0) - short / 2);
      aside.set(t.sprite, short / 2);
    });
    for (const { sprite, at, from, width } of this.tags) {
      const here = onScreen(at);
      // Not on a demo board, nor for a hole that is out of view.
      sprite.visible = !this.demo && Math.abs(here.x) < w / 2 && Math.abs(here.y) < h / 2;
      const off = new THREE.Vector2(aside.get(sprite) ?? 0, 0);
      if (from) {
        const way = here.clone().sub(onScreen(from));
        if (way.length() < 1) way.set(0, -1);
        way.normalize();
        off.copy(way).multiplyScalar(0.5 / unit + 3 + (Math.abs(way.x) * width + Math.abs(way.y) * TAG_HEIGHT) / 2);
      }
      const keepIn = (v: number, at0: number, room: number) => Math.max(-room, Math.min(room, at0 + v)) - at0;
      off.set(keepIn(off.x, here.x, w / 2 - width / 2 - 4), keepIn(off.y, here.y, h / 2 - TAG_HEIGHT / 2 - 4));
      sprite.scale.set(width * unit, TAG_HEIGHT * unit, 1);
      sprite.center.set(0.5 - off.x / width, 0.5 - off.y / TAG_HEIGHT);
    }
  }

  // The letters of the rows are printed at the two ends of the board. Seen from above, close, with
  // only its middle in the picture, they stand at the left edge instead, each beside its row.
  private placeRowNames(): void {
    const { clientWidth: w, clientHeight: h } = this.host;
    const on = (x: number, z: number) => {
      const p = new THREE.Vector3(x, 0, z).project(this.camera);
      return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h };
    };
    const apart = on(0, 1).y - on(0, 0).y;
    const lettering = this.lettering;
    const wanted = !!lettering && this.view === 'top' && !this.demo && this.columns > 0 && apart > 14 && on(0.1, 0).x < 4 && on(this.columns + 0.9, 0).x > w - 4;
    if (!wanted && !this.rowNames) return;
    if (!this.rowNames && lettering) {
      this.rowNames = document.createElement('div');
      this.rowNames.className = 'row-names';
      this.rowNames.setAttribute('aria-hidden', 'true');
      for (const r of ALL_ROWS) this.rowNames.append(Object.assign(document.createElement('span'), { textContent: printedRow(r, lettering) }));
      this.host.append(this.rowNames);
    }
    if (!this.rowNames) return;
    this.rowNames.hidden = !wanted;
    if (wanted) ALL_ROWS.forEach((r, i) => ((this.rowNames!.children[i] as HTMLElement).style.top = `${on(0, rowY(r)).y}px`));
  }

  private draw(): void {
    this.placeTags();
    this.placeRowNames();
    this.renderer.render(this.scene, this.camera);
  }

  // Runs only while something is moving, then stops: an idle page does no GPU work.
  private run = (): void => {
    this.frame = 0;
    const moving = this.advance(performance.now());
    this.draw();
    if (moving) this.requestRender();
  };

  private requestRender(): void {
    this.frame ||= requestAnimationFrame(this.run);
  }

  // A hole by the name the student's board prints for it, once they have said how it is lettered.
  private holeText(h: Hole): string | undefined {
    return this.lettering ? printedHole(h, this.lettering) : undefined;
  }

  private xz(p: Point): [number, number] {
    if (p.kind === 'hole') return [p.col, rowY(p.row)];
    if (p.kind === 'socket') return [p.col, p.y];
    // A rail end is in the nearest real rail hole.
    return [railColumn(this.board, p.col), railY(p.rail, this.rails)];
  }

  private track<T extends { dispose(): void }>(thing: T): T {
    return this.kit.track(thing);
  }

  private clear(): void {
    for (const item of this.items.values()) this.scene.remove(item.group);
    this.items.clear();
    this.rings.clear();
    this.tags = [];
    this.tagMaterials.clear();
    this.boardPins.clear();
    this.litPins = [];
    for (const obj of [...this.scene.children]) {
      if (obj.userData.board) this.scene.remove(obj);
    }
    this.kit.dispose();
  }

  private netColours(placement: Placement): (net: string) => number {
    const signals = new Map<string, number>();
    return (net) => {
      const supply = placement.supplies.find((s) => s.net === net);
      if (supply) return supplyColour(supply.volts);
      if (!signals.has(net)) signals.set(net, SIGNAL_WIRES[signals.size % SIGNAL_WIRES.length]);
      return signals.get(net)!;
    };
  }

  private canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
    return this.kit.canvasTexture(w, h, draw);
  }

  private mat(color: number, opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    return this.kit.mat(color, opts);
  }

  private addItem(key: string, tip: Tip, build: (materials: THREE.MeshStandardMaterial[]) => THREE.Group): void {
    const materials: THREE.MeshStandardMaterial[] = [];
    const group = build(materials);
    group.userData.key = key;
    group.userData.tip = tip;
    this.items.set(key, { group, materials, moves: [dropping(group)] });
    this.scene.add(group);
  }

  // The leads of the supply and the USB cables, on the finished board. Each lead goes straight out
  // over the edge its rails are at, two side by side.
  // The leads come down into their holes; a plug slides into its socket, in line with it.
  private addPower(power: BuildStep['power']): void {
    this.powerTags = [];
    this.powerUsed = [];
    if (!power) return;
    const moves: Move[] = [];
    this.addItem(POWER, { title: 'Power', sub: '' }, (m) => {
      const g = new THREE.Group();
      const add = (model: { group: THREE.Group; mark: THREE.Vector3; far: THREE.Vector3 }, name: string, colour: number, sub: string) => {
        model.group.userData.tip = { title: name, sub, swatch: `#${colour.toString(16).padStart(6, '0')}` } satisfies Tip;
        g.add(model.group);
        this.powerTags.push({ name, colour, at: model.mark });
        this.powerUsed.push(model.far);
      };
      for (const { label, clip, volts, at } of power.leads) {
        const half = railHalf(at.rail);
        const hole = new THREE.Vector3(...this.xzVec(at));
        this.powerUsed.push(hole);
        const colour = supplyColour(volts);
        const lead = supplyLead(this.kit, hole, half === 'top' ? 'far' : 'near', colour, m, { radius: WIRE_RADIUS, tip: WIRE_TIP, clip });
        moves.push(dropping(lead.group));
        add(lead, label, colour, `Into the ${half} ${at.rail.endsWith('+') ? 'red' : 'blue'} rail`);
      }
      for (const ref of power.usb) {
        this.items.get(`ic:${ref}`)?.group.traverse((o) => {
          if (!o.userData.usb) return;
          o.updateWorldMatrix(true, false);
          const plug = usbPlug(this.kit, o.userData.usb, m);
          for (const thing of [plug.group, plug.mark, plug.far]) thing.applyMatrix4(o.matrixWorld);
          const away = new THREE.Vector3(-1, 0, 0).transformDirection(o.matrixWorld).multiplyScalar(PLUG_AWAY);
          moves.push({ thing: plug.group, rest: plug.group.position.clone(), away });
          add(plug, 'USB', ACCENT, `To ${ref}`);
        });
      }
      return g;
    });
    Object.assign(this.items.get(POWER)!, { moves, ...(power.usb.length ? { ms: PLUG_MS } : {}) });
  }

  private buildBoard(placement: Placement): void {
    const board = placement.board;
    const cols = board.columns;
    this.columns = cols;
    this.board = board;
    const add = (mesh: THREE.Object3D) => {
      mesh.userData.board = true;
      this.scene.add(mesh);
    };
    const xmin = -0.5;
    const xmax = cols + 1.5;
    const zmin = BOARD_TOP;
    const zmax = BOARD_BOTTOM;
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
    const side = this.mat(BOARD_SIDE, { roughness: 0.95 });
    const none = this.track(new THREE.MeshBasicMaterial({ visible: false }));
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
    add(new THREE.Mesh(rimGeo, this.mat(BOARD_SIDE, { roughness: 0.95, side: THREE.DoubleSide })));

    const railZs = new Set(RAILS.map((r) => railY(r, this.rails)));
    const positions: [number, number][] = [];
    for (let c = 1; c <= cols; c++) {
      for (const r of ALL_ROWS) positions.push([c, rowY(r)]);
      if (isRailHoleColumn(board, c)) for (const z of railZs) positions.push([c, z]);
    }
    const rowZs = new Set([...ALL_ROWS.map(rowY), ...railZs]);
    const isHoleAt = (x: number, z: number) => {
      const c = Math.round(x);
      const r = Math.round(z);
      if (c < 1 || c > cols || Math.abs(x - c) >= HOLE / 2) return false;
      if (!rowZs.has(r) || Math.abs(z - r) >= HOLE / 2) return false;
      return railZs.has(r) ? isRailHoleColumn(board, c) : true;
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
    // The trench, a little darker than the top, so that it reads as lower.
    const trench: number[] = [];
    const up = (x0: number, x1: number, z0: number, z1: number, y: number) => {
      (y < 0 ? trench : pos).push(x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0);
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
    trench.push(xmin, 0, CH.z0, xmin, d, CH.z0, xmax, d, CH.z0, xmin, 0, CH.z0, xmax, d, CH.z0, xmax, 0, CH.z0);
    trench.push(xmin, 0, CH.z1, xmax, 0, CH.z1, xmax, d, CH.z1, xmin, 0, CH.z1, xmax, d, CH.z1, xmin, d, CH.z1);
    for (const [points, color] of [[pos, BOARD_FACE], [trench, BOARD_CHANNEL]] as const) {
      const geo = this.track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      geo.computeVertexNormals();
      add(new THREE.Mesh(geo, this.mat(color, { roughness: 0.9, side: THREE.DoubleSide })));
    }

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

    // On a long board the lines stop in the middle, as the rails under them do on many of them.
    // Each piece of line is one box, the same for all four lines, unshaded like the print below,
    // so that a line and the + or - at its ends are the same colour.
    const spans = railLines(board);
    const pieces = spans.map(([from, to]) => ({ x: (from + to) / 2, geo: this.track(new THREE.BoxGeometry(to - from, 0.02, 0.18)) }));
    // Each line is printed beside its rail, on the side away from the other rail: red by a plus
    // rail, blue by a minus one.
    const lines = RAILS.map((rail) => {
      const z = railY(rail, this.rails);
      return { z: z + (z === -3 || z === 13 ? -0.7 : 0.7), colour: rail.endsWith('+') ? PLUS : MINUS };
    });
    for (const { z, colour } of lines) {
      const material = this.track(new THREE.MeshBasicMaterial({ color: colour }));
      for (const { x, geo } of pieces) {
        const mesh = new THREE.Mesh(geo, material);
        mesh.position.set(x, 0.006, z);
        add(mesh);
      }
    }

    // Printed labels, as on a real board: column numbers every five, and row letters at both ends,
    // the ones the student's board prints, once they have said which.
    const PX = 48;
    const wUnits = xmax - xmin;
    const hUnits = zmax - zmin;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(wUnits * PX);
    canvas.height = Math.round(hUnits * PX);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = BOARD_PRINT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.round(PX * 0.5)}px system-ui, sans-serif`;
    const text = (t: string, x: number, z: number) => ctx.fillText(t, (x - xmin) * PX, (z - zmin) * PX);
    for (let c = 1; c <= cols; c++) {
      if (c === 1 || c % 5 === 0) for (const z of [-0.75, 11.75]) text(String(c), c, z);
    }
    const lettering = this.lettering;
    if (lettering) for (const r of [...TOP_ROWS, ...BOTTOM_ROWS]) for (const x of [0.1, cols + 0.9]) text(printedRow(r, lettering), x, rowY(r));
    // A + past both ends of each red line and a - past both ends of each blue one, in the line's
    // colour; on a long board at the board's ends only, not at the break in the middle.
    const bar = (x: number, z: number, w: number, h: number) => ctx.fillRect((x - w / 2 - xmin) * PX, (z - h / 2 - zmin) * PX, w * PX, h * PX);
    for (const { z, colour } of lines) {
      ctx.fillStyle = `#${colour.toString(16).padStart(6, '0')}`;
      for (const x of [spans[0][0] - SIGN.out, spans.at(-1)![1] + SIGN.out]) {
        bar(x, z, SIGN.size, SIGN.stroke);
        if (colour === PLUS) bar(x, z, SIGN.stroke, SIGN.size);
      }
    }
    const tex = this.track(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const labels = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(wUnits, hUnits)),
      this.track(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })),
    );
    labels.rotation.x = -Math.PI / 2;
    labels.position.set(xmin + wUnits / 2, 0.008, zmin + hUnits / 2);
    add(labels);
  }

  private buildIc(ic: PlacedIc, materials: THREE.MeshStandardMaterial[]): THREE.Group {
    const pins = new Map(ic.pins.map((p) => [p.number, p]));
    const pack = ic.package.type;
    if (isDevice(pack)) {
      const feet = ic.pins.map((p) => ({ number: p.number, name: p.name, col: p.hole.col, z: rowY(p.hole.row) }));
      return buildDevice(this.kit, { pack, marking: ic.part, value: ic.value, legs: feet }, materials, plainLegs(this.kit, materials), (mesh, leg) => {
        mesh.userData.tip = { title: pack === 'NANO' || pack === 'PICO' ? `Pin ${leg.number} · ${leg.name}` : `Leg ${leg.name}`, sub: `${ic.ref}, ${ic.part}`, swatch: '#b8bcc2' } satisfies Tip;
      });
    }
    const legs = ic.pins.map((p) => ({ number: p.number, col: p.hole.col, z: rowY(p.hole.row) }));
    const build = pack === 'SOIC' ? buildAdapter : buildChip;
    return build(this.kit, { marking: ic.part, startCol: ic.startCol, legs }, materials, plainLegs(this.kit, materials), (mesh, leg) => {
      const tip: Tip = { title: `Pin ${leg.number} · ${pins.get(leg.number)!.name}`, sub: `${ic.ref}, ${ic.part}`, swatch: '#b8bcc2' };
      mesh.userData.tip = tip;
    });
  }

  // A board on the table beside the breadboard. The outer group stays at the origin, for the drop
  // animation; the board inside it is moved to its place.
  private buildBeside(b: PlacedBoard, materials: THREE.MeshStandardMaterial[]): THREE.Group {
    const g = new THREE.Group();
    const type = b.package.type;
    const tip = (mesh: THREE.Object3D, pin: { number: number; name: string }) => {
      const socket = b.pins.find((p) => p.number === pin.number)!.socket;
      mesh.userData.tip = { title: `Pin ${socket.kind === 'socket' ? socket.mark : ''}`, sub: `${b.ref}, ${b.part}`, swatch: '#b8bcc2' } satisfies Tip;
      // The inside of a socket's hole stays dark when the socket turns green.
      if (!(mesh instanceof THREE.Mesh) || (mesh.material as THREE.Material).side === THREE.BackSide) return;
      const key = `${b.ref}.${pin.name}`;
      this.boardPins.set(key, [...(this.boardPins.get(key) ?? []), mesh]);
    };
    if (type === 'UNO') {
      const board = buildUno(this.kit, b.pins, materials, plainLegs(this.kit, materials), tip);
      board.position.set(BESIDE[type].left, BESIDE_Y, BESIDE[type].top);
      g.add(board);
      return g;
    }
    // The right way up, standing on its pins.
    const board = buildEsp32(this.kit, type, b.pins, materials, plainLegs(this.kit, materials), tip);
    board.position.set(BESIDE[type].left, TABLE, BESIDE[type].top);
    g.add(board);
    return g;
  }

  private buildPart(part: PlacedPart, materials: THREE.MeshStandardMaterial[]): THREE.Group {
    const legs = part.legs.map((l) => {
      const [x, z] = this.xz(l.hole);
      return { pin: l.pin, x, z };
    });
    return buildPart(this.kit, { kind: part.kind, value: part.value, legs }, materials, plainLegs(this.kit, materials));
  }

  // Where a wire runs on its own. Flexible jumper wires stand up out of the hole and arch over,
  // higher for longer runs. Where the wire passes a body it either slips under it (a standing part
  // up on its legs) or arches over its top, judged away from the very ends, where it rises
  // straight out of its hole.
  private wireShape(j: PlacedJumper): WireShape {
    if (j.path) return this.flatShape(j);
    const springy = toBoard(j);
    // A wire to a board beside the breadboard has a black plastic end at both ends, female on a
    // pin, male otherwise, and leaves from its top.
    const end = (p: Point): [THREE.Vector3, THREE.Vector3 | undefined, THREE.Vector3 | undefined] => {
      const [at, pin] = this.wireEnd(p);
      return springy && !pin ? [at.clone().setY(at.y + END_TOP), undefined, at] : [at, pin, undefined];
    };
    const [a, pinA, maleA] = end(j.from);
    const [b, pinB, maleB] = end(j.to);
    const [ax, az] = [a.x, a.z];
    const [bx, bz] = [b.x, b.z];
    const len = Math.hypot(bx - ax, bz - az);
    const out = Math.min(0.35, len / 5);
    const under: Obstacle[] = [];
    const samples = Math.ceil(len * 4);
    for (let i = 0; i <= samples; i++) {
      const s = out + ((len - 2 * out) * i) / samples;
      const x = ax + ((bx - ax) * s) / len;
      const z = az + ((bz - az) * s) / len;
      for (const o of this.obstacles) if (!under.includes(o) && lineCrosses(o.fp, x, z, x, z, WIRE_RADIUS)) under.push(o);
    }
    const shape = { a, b, len, out, under, h: springy ? 0 : archHeight(len), least: 0, points: [], pinA, pinB, maleA, maleB, springy };
    this.clearBodies(shape);
    this.clearTall(shape);
    shape.least = shape.h;
    return shape;
  }

  // A flat wire lies on the board along its line, its ends bent down into their holes.
  private flatShape(j: PlacedJumper): WireShape {
    const [ax, az] = this.xz(j.from);
    const [bx, bz] = this.xz(j.to);
    const line = flatLine(j.from, j.path!, j.to, this.rails).map((c) => new THREE.Vector3(c.col, FLAT_Y, c.y));
    line[0].set(ax, FLAT_Y, az);
    line[line.length - 1].set(bx, FLAT_Y, bz);
    const len = line.slice(1).reduce((sum, p, i) => sum + p.distanceTo(line[i]), 0);
    return { a: new THREE.Vector3(ax, 0, az), b: new THREE.Vector3(bx, 0, bz), len, out: 0, h: 0, least: 0, under: [], points: line, springy: false, flat: true, line };
  }

  // Humps a flat wire over the flat wires laid before it, where it crosses them.
  private humped(line: THREE.Vector3[], below: THREE.Vector3[][]): THREE.Vector3[] {
    const points = [line[0]];
    for (let i = 1; i < line.length; i++) {
      const [p, q] = [line[i - 1], line[i]];
      const len = p.distanceTo(q);
      const at: number[] = [];
      for (const other of below) {
        for (let k = 1; k < other.length; k++) {
          const [c, d] = [other[k - 1], other[k]];
          // One along x and one along z: where they meet, if inside both.
          const alongX = Math.abs(p.z - q.z) < 1e-6;
          if (alongX === Math.abs(c.z - d.z) < 1e-6) continue;
          const [x, z] = alongX ? [c.x, p.z] : [p.x, c.z];
          const inside = (v: number, a: number, b: number) => v > Math.min(a, b) + 1e-6 && v < Math.max(a, b) - 1e-6;
          if (alongX ? inside(x, p.x, q.x) && inside(z, c.z, d.z) : inside(z, p.z, q.z) && inside(x, c.x, d.x)) at.push(Math.hypot(x - p.x, z - p.z));
        }
      }
      for (const t of at.sort((m, n) => m - n)) {
        const point = (s: number, y: number) => p.clone().lerp(q, s / len).setY(y);
        points.push(point(Math.max(0, t - HUMP), FLAT_Y), point(t, FLAT_Y + 2 * WIRE_RADIUS + 0.04), point(Math.min(len, t + HUMP), FLAT_Y));
      }
      points.push(q);
    }
    return points;
  }

  // Raises a wire over the pins of an ESP32 board beside the breadboard and the black plastic ends
  // of the wires to such a board, other than its own. These stand tall, so it is checked point by
  // point.
  private clearTall(w: WireShape): void {
    for (let pass = 0; pass < 24 && this.hitsTall(w) && this.raise(w); pass++);
  }

  private hitsTall(w: WireShape): boolean {
    if (!this.tall.length) return false;
    const own = [w.pinA ?? w.maleA, w.pinB ?? w.maleB].map((p) => p && pinKey(p.x, p.z));
    const room = WIRE_RADIUS + 0.05;
    return w.points.some((p) =>
      this.tall.some((t) => !own.includes(t.pin) && p.y < t.top + room && p.x > t.minX - room && p.x < t.maxX + room && p.z > t.minZ - room && p.z < t.maxZ + room),
    );
  }

  private route(w: WireShape): void {
    w.points = w.springy ? springPoints(w.a, w.b, WIRE_TIP, w.h) : archPoints(w.a, w.b, WIRE_TIP, w.h);
  }

  // Raises a wire a step, or widens its curve. False when it can go no higher.
  private raise(w: WireShape): boolean {
    if (w.flat || w.h >= WIRE_MAX) return false;
    w.h = Math.min(WIRE_MAX, w.h + 0.25);
    this.route(w);
    return true;
  }

  // Lowers a wire a step, never under the least it needs on its own. A height in between can run
  // into a body that it slipped under or arched over, so it goes on down until it is clear. False
  // when it is as low as it can go.
  private lower(w: WireShape): boolean {
    if (w.flat || w.h <= w.least) return false;
    do {
      w.h = Math.max(w.least, w.h - 0.25);
      this.route(w);
    } while (w.h > w.least && (this.hitsBody(w) || this.hitsTall(w)));
    return true;
  }

  // Raises a wire over the bodies in its way, checked point by point away from its ends, where it
  // rises straight out of its hole. Raising it can bring a body it used to slip under into the
  // way, so it is checked again each time. A springy wire widens its curve, within WIRE_MAX; an
  // arch goes as high as it must.
  private clearBodies(w: WireShape): void {
    this.route(w);
    for (let pass = 0; pass < 40 && this.hitsBody(w); pass++) {
      if (w.springy) {
        if (!this.raise(w)) return;
      } else {
        w.h += 0.25;
        this.route(w);
      }
    }
  }

  private hitsBody(w: WireShape): boolean {
    const away = (p: THREE.Vector3) => Math.hypot(p.x - w.a.x, p.z - w.a.z) > w.out && Math.hypot(p.x - w.b.x, p.z - w.b.z) > w.out;
    return w.points.some(
      (p) => away(p) && w.under.some((o) => p.y + WIRE_RADIUS + 0.05 > o.bottom && p.y - WIRE_RADIUS < o.top + 0.3 && lineCrosses(o.fp, p.x, p.z, p.x, p.z, WIRE_RADIUS)),
    );
  }

  // All the wires, none through another: where two would touch, the one that is higher there is
  // lifted over the other (the longer one, when they are level), a little at a time. Once two
  // have touched, the same one goes on over the other until they are clear. Two that meet close to
  // their ends are about as high there, and which is higher changes as they go up: taking turns,
  // they went up side by side to as high as a wire goes and stayed there, one through the other.
  // A wire never comes down under the least it needs on its own.
  private wireShapes(jumpers: PlacedJumper[]): Map<string, WireShape> {
    const shapes = new Map(jumpers.map((j) => [j.id, this.wireShape(j)]));
    const list = [...shapes.values()];
    // Each flat wire goes over the ones laid before it, in the order of the steps.
    const flats = wireOrder(jumpers).flatMap((j) => shapes.get(j.id) ?? []).filter((w) => w.flat);
    flats.forEach((w, i) => (w.points = this.humped(w.line!, flats.slice(0, i).map((o) => o.line!))));
    const room = 2 * WIRE_RADIUS + WIRE_GAP;
    const boxes = new Map<WireShape, THREE.Box3>();
    const box = (w: WireShape) => boxes.get(w) ?? boxes.set(w, new THREE.Box3().setFromPoints(w.points).expandByScalar(room / 2)).get(w)!;
    const over = new Map<string, WireShape>();
    let changed = new Set(list);
    for (let pass = 0; pass < 40 && changed.size; pass++) {
      const moved = new Set<WireShape>();
      for (let i = 0; i < list.length; i++) {
        for (let k = i + 1; k < list.length; k++) {
          const [one, other] = [list[i], list[k]];
          // Only pairs with a wire that changed; one that moved this pass is looked at again next.
          if ((!changed.has(one) && !changed.has(other)) || moved.has(one) || moved.has(other)) continue;
          if (!box(one).intersectsBox(box(other))) continue;
          const near = closest(one.points, other.points);
          if (near.gap >= room) continue;
          const level = Math.abs(near.at.y - near.atOther.y) < 0.05;
          const pair = `${i} ${k}`;
          let up = over.get(pair) ?? (level ? (one.len >= other.len ? one : other) : near.at.y > near.atOther.y ? one : other);
          let down = up === one ? other : one;
          // As high as it goes, the one on top waits for the other to come down; when that can go
          // no lower either, the other goes over it instead, and the first comes down in turn.
          let moving = this.raise(up) ? up : this.lower(down) ? down : undefined;
          if (!moving) {
            [up, down] = [down, up];
            moving = this.raise(up) ? up : undefined;
          }
          if (!moving) continue;
          over.set(pair, up);
          this.clearBodies(moving);
          boxes.delete(moving);
          moved.add(moving);
        }
      }
      changed = moved;
    }
    return shapes;
  }

  private buildJumper(w: WireShape, color: number, materials: THREE.MeshStandardMaterial[]): THREE.Group {
    const g = new THREE.Group();
    const wireMat = this.mat(color, { roughness: 0.5 });
    materials.push(wireMat);
    if (w.flat) {
      // Down into the hole at both ends, insulated all the way to the board.
      const into = (p: THREE.Vector3) => p.clone().setY(-0.05);
      g.add(wire(this.kit, [into(w.points[0]), ...w.points, into(w.points[w.points.length - 1])], wireMat, { radius: WIRE_RADIUS, bend: 0.3 }));
      return g;
    }
    const tipMat = this.mat(0xc9ccd1, { metalness: 0.5, roughness: 0.5 });
    materials.push(tipMat);
    g.add(arch(this.kit, w.springy ? springPath(w.points) : w.points, WIRE_RADIUS, wireMat));
    // The black plastic ends of a wire to a board beside the breadboard: a female end above the
    // board, on the pin that goes up into it, and a male end above the hole of the breadboard or
    // the socket of an Uno that its own metal pin goes down into. The wire goes in at the top.
    const plastic = this.mat(END_PLASTIC, { roughness: 0.7 });
    plastic.userData.endPlastic = true;
    materials.push(plastic);
    const { lift, high, wide } = WIRE_END;
    for (const p of [w.pinA, w.pinB, w.maleA, w.maleB]) {
      if (!p) continue;
      const shell = new THREE.Mesh(this.track(new RoundedBoxGeometry(wide, high, wide, 2, 0.06)), plastic);
      shell.position.set(p.x, p.y + lift + high / 2, p.z);
      g.add(shell);
    }
    for (const p of [w.maleA, w.maleB]) {
      if (p) g.add(wire(this.kit, [p.clone().setY(p.y - 0.3), p.clone().setY(p.y + lift + 0.05)], tipMat, { radius: WIRE_END.pin }));
    }
    // Stripped metal ends going into the holes, on the breadboard's own wires; into a black
    // plastic end, the wire itself.
    for (const [p, plain] of [[w.a, !w.pinA && !w.maleA], [w.b, !w.pinB && !w.maleB]] as const) {
      const [from, to] = [p.clone().setY(p.y - 0.05), p.clone().setY(p.y + WIRE_TIP)];
      g.add(plain ? wire(this.kit, [from, to], tipMat, { radius: 0.075 }) : wire(this.kit, [from, to], wireMat, { radius: WIRE_RADIUS }));
    }
    return g;
  }
}
