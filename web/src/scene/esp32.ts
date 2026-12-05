// The 3D ESP32 boards, for the table beside the breadboard and for the parts page: Espressif's
// ESP32-DevKitC V4 and DOIT's ESP32 DevKit V1. Sizes from core/src/beside.ts and the sources it
// names. Built in the board's own frame: x = u along the board from its USB end, z = v across it
// from its far edge, y up from the table.
//
// Its pins point down, a male header along each long side: a plastic strip under the board and the
// pins below it, on which it stands. Each pin is drawn going on up through the board as well, so
// that a wire's female end can be drawn on it from above, over the leg it goes onto, with the
// board's top and the names beside its pins in sight (no solder drawn). Each pin's name is printed
// beside it as on the board, reading along the board with the USB socket on the left. Its
// underside is drawn too: the DevKitC's with the pins' names, the DevKit V1's white.

import * as THREE from 'three';
import { markOf, namedOnBack, OUTLINE, socketAt } from '../../../core/src/beside.ts';
import type { ModelKit } from './kit.ts';
import type { HousingMaterial, LegMaterial } from './legs.ts';
import { usbSocket } from './usb.ts';

export type Esp32Type = 'DEVKITC' | 'DEVKIT-V1';

// A male header: pins 6 mm long under a plastic strip 2.5 mm high. They are drawn going on as far
// above the board.
const LEGS = 6 / 2.54;
const STRIP = 2.5 / 2.54;
export const ESP32_THICK = 0.63;
// The underside of the board, and its top, above the table.
export const ESP32_LIFT = LEGS + STRIP;
export const ESP32_PCB_TOP = ESP32_LIFT + ESP32_THICK;
// The module, 3.1 mm high: its board 0.8 mm, the metal can over the chip on that.
const MODULE = { length: 25.5 / 2.54, width: 18 / 2.54, board: 0.8 / 2.54, can: 2.3 / 2.54, canLength: 17.6 / 2.54, canWidth: 15.8 / 2.54 };
// Where a female end drawn on a pin stands, on the board; the top of it, 14 mm long; and how high
// the pins reach, higher than anything else on the board.
export const ESP32_HEADER = { seat: ESP32_PCB_TOP, housing: ESP32_PCB_TOP + 14 / 2.54, pinTip: ESP32_PCB_TOP + LEGS };
export const ESP32_TOP = ESP32_HEADER.pinTip;

// The boards are black. Drawn charcoal, a little shiny, so that the black plastic and chips on
// them stand out.
const BOARD = '#2a2d33';
const PLASTIC = 0x111214;

export interface Esp32Pin {
  number: number;
  name: string;
}

interface Layout {
  // Where the module's end away from the USB socket is: past the board's end for the DevKitC.
  moduleEnd: number;
  moduleName: string;
  holes: [number, number][];
  buttons: { name: string; u: number; v: number }[];
  // The USB to serial chip, the 3.3 V regulator, and the LEDs, where the photo and the drawing
  // show them.
  bridge: { u: number; v: number; size: number };
  regulator: { u: number; v: number };
  leds: [number, number, number][];
}

const LAYOUTS: Record<Esp32Type, Layout> = {
  DEVKITC: {
    moduleEnd: OUTLINE.DEVKITC.length + OUTLINE.DEVKITC.antenna,
    moduleName: 'ESP32-WROOM-32E',
    holes: [],
    buttons: [
      { name: 'EN', u: 1.25, v: 2.4 },
      { name: 'Boot', u: 1.25, v: 8.7 },
    ],
    bridge: { u: 4.9, v: 5.4, size: 1.9 },
    regulator: { u: 7.4, v: 5.5 },
    leds: [[10.2, 8.9, 0xe0423b]],
  },
  'DEVKIT-V1': {
    moduleEnd: OUTLINE['DEVKIT-V1'].length - 0.06,
    moduleName: 'ESP-WROOM-32',
    holes: [
      [0.86, 0.82],
      [0.86, 10.08],
      [19.2, 0.84],
      [19.2, 10.08],
    ],
    buttons: [
      { name: 'EN', u: 1.18, v: 2.28 },
      { name: 'BOOT', u: 1.18, v: 8.6 },
    ],
    bridge: { u: 4.75, v: 7.6, size: 2 },
    regulator: { u: 4.75, v: 3.5 },
    leds: [
      [8.1, 5.0, 0xe0423b],
      [8.1, 6.6, 0x3d8bf0],
    ],
  },
};

export function buildEsp32(
  kit: ModelKit,
  type: Esp32Type,
  pins: Esp32Pin[],
  materials: THREE.MeshStandardMaterial[],
  legMaterial: LegMaterial,
  mark: (mesh: THREE.Object3D, pin: Esp32Pin) => void = () => {},
  housing?: HousingMaterial,
): THREE.Group {
  const g = new THREE.Group();
  const { length, width, usb } = OUTLINE[type];
  const layout = LAYOUTS[type];
  const named = new Map(pins.map((p) => [p.number, p]));
  const count = type === 'DEVKITC' ? 38 : 30;

  const mat = (color: number, opts: THREE.MeshStandardMaterialParameters = {}) => {
    const m = kit.mat(color, opts);
    materials.push(m);
    return m;
  };
  const box = (w: number, h: number, d: number, m: THREE.Material | THREE.Material[], x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(kit.track(new THREE.BoxGeometry(w, h, d)), m);
    mesh.position.set(x, y + h / 2, z);
    g.add(mesh);
    return mesh;
  };

  const top = ESP32_PCB_TOP;
  const tin = mat(0xc9cdd2, { metalness: 0.35, roughness: 0.4 });
  const plastic = mat(PLASTIC, { roughness: 0.8 });
  const chipMat = mat(0x131416, { roughness: 0.7 });

  // The board, black, its corners a little round, with its print on top.
  const outline = new THREE.Shape();
  const r = 0.3;
  outline.moveTo(r, 0);
  outline.lineTo(length - r, 0);
  outline.absarc(length - r, r, r, -Math.PI / 2, 0, false);
  outline.lineTo(length, width - r);
  outline.absarc(length - r, width - r, r, 0, Math.PI / 2, false);
  outline.lineTo(r, width);
  outline.absarc(r, width - r, r, Math.PI / 2, Math.PI, false);
  outline.lineTo(0, r);
  outline.absarc(r, r, r, Math.PI, Math.PI * 1.5, false);
  for (const [u, v] of layout.holes) {
    const hole = new THREE.Path();
    hole.absarc(u, v, 0.6, 0, Math.PI * 2, true);
    outline.holes.push(hole);
  }
  const px = 100;
  const print = kit.canvasTexture(
    Math.round(length * px),
    Math.round(width * px),
    (ctx, ink) => {
      const at = (u: number, v: number) => [u * px, v * px] as const;
      ctx.fillStyle = ink(BOARD);
      ctx.fillRect(0, 0, length * px, width * px);
      // A ring of tin round each mounting hole, and a pad round each pin.
      ctx.fillStyle = ink('#d5d8dc');
      for (const [u, v] of layout.holes) {
        ctx.beginPath();
        ctx.arc(...at(u, v), 0.78 * px, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let n = 1; n <= count; n++) {
        const { u, v } = socketAt(type, n);
        ctx.beginPath();
        ctx.arc(...at(u, v), 0.36 * px, 0, Math.PI * 2);
        ctx.fill();
      }
      // Each pin's name inside its row, upright with the USB socket on the left.
      ctx.fillStyle = ink('#f2f3f4');
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(px * 0.44)}px system-ui, sans-serif`;
      for (let n = 1; n <= count; n++) {
        const { u, v } = socketAt(type, n);
        const far = v < width / 2;
        ctx.fillText(markOf(type, { number: n, name: named.get(n)?.name ?? '' }), ...at(u, v + (far ? 0.84 : -0.84)));
      }
      ctx.font = `700 ${Math.round(px * 0.38)}px system-ui, sans-serif`;
      for (const b of layout.buttons) ctx.fillText(b.name, ...at(b.u + 1.45, b.v));
    },
    { linear: true },
  );
  const face = mat(0xffffff, { map: print, roughness: 0.45 });
  const side = mat(0x1f2126, { roughness: 0.6 });
  const pcb = new THREE.Mesh(kit.track(new THREE.ExtrudeGeometry(outline, { depth: ESP32_THICK, bevelEnabled: false, curveSegments: 16 })), [face, side]);
  // Drawn in u and v: turned a quarter about x so that v points along +z, its depth then rising
  // from the underside.
  pcb.rotation.x = Math.PI / 2;
  pcb.position.y = top;
  print.repeat.set(1 / length, -1 / width);
  print.offset.set(0, 1);
  g.add(pcb);

  // The underside, drawn to read as it does with the board turned over along its length, USB socket
  // on the left (its far row then is the near one seen from the top). The DevKitC prints the pins' names
  // beside both rows, those of the near row turned round, as Espressif's photo of its back shows;
  // the DevKit V1's underside is white between a black edge, its name across it near the USB end.
  const printedUnder = namedOnBack(type);
  const back = kit.canvasTexture(
    Math.round(length * px),
    Math.round(width * px),
    (ctx, ink) => {
      const at = (u: number, v: number) => [u * px, (width - v) * px] as const;
      ctx.fillStyle = ink(BOARD);
      ctx.fillRect(0, 0, length * px, width * px);
      if (!printedUnder) {
        ctx.fillStyle = ink('#eceeec');
        ctx.beginPath();
        ctx.roundRect(0.22 * px, 0.22 * px, (length - 0.44) * px, (width - 0.44) * px, 0.3 * px);
        ctx.fill();
        ctx.fillStyle = ink(BOARD);
        for (const [u, v] of layout.holes) {
          ctx.beginPath();
          ctx.arc(...at(u, v), 0.8 * px, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.save();
        ctx.translate(...at(6.2, width / 2));
        ctx.rotate(-Math.PI / 2);
        ctx.fillStyle = ink('#2a2d33');
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 ${Math.round(px * 0.5)}px system-ui, sans-serif`;
        ctx.fillText('ESP32 DEVKIT V1', 0, 0);
        ctx.restore();
        return;
      }
      ctx.fillStyle = ink('#d5d8dc');
      for (let n = 1; n <= count; n++) {
        const { u, v } = socketAt(type, n);
        ctx.beginPath();
        ctx.arc(...at(u, v), 0.36 * px, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = ink('#f2f3f4');
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(px * 0.44)}px system-ui, sans-serif`;
      for (let n = 1; n <= count; n++) {
        const { u, v } = socketAt(type, n);
        // Seen from the top this row is near; with the board turned over it is the far one.
        const farThere = v > width / 2;
        ctx.save();
        ctx.translate(...at(u, v + (farThere ? -0.84 : 0.84)));
        if (!farThere) ctx.rotate(Math.PI);
        ctx.fillText(markOf(type, { number: n, name: named.get(n)?.name ?? '' }), 0, 0);
        ctx.restore();
      }
    },
    { linear: true },
  );
  back.repeat.set(1 / length, 1 / width);
  const under = new THREE.Mesh(kit.track(new THREE.ShapeGeometry(outline, 16)), mat(0xffffff, { map: back, roughness: 0.45 }));
  under.rotation.x = Math.PI / 2;
  under.position.y = ESP32_LIFT - 0.004;
  g.add(under);

  // The headers: for each pin a block of the plastic strip under the board, with a small gap to the
  // next so they read one by one, and the pin through it and the board, from the table to its tip.
  const cell = kit.track(new THREE.BoxGeometry(0.94, STRIP, 0.94));
  const leg = kit.track(new THREE.BoxGeometry(0.25, ESP32_HEADER.pinTip, 0.25));
  for (let n = 1; n <= count; n++) {
    const { u, v } = socketAt(type, n);
    const block = new THREE.Mesh(cell, housing?.(n, PLASTIC) ?? plastic);
    block.position.set(u, LEGS + STRIP / 2, v);
    const pin = new THREE.Mesh(leg, legMaterial(n));
    pin.position.set(u, ESP32_HEADER.pinTip / 2, v);
    g.add(block, pin);
    const p = named.get(n);
    if (p) for (const part of [block, pin]) mark(part, p);
  }

  // The module: its own board, dark, with the antenna's track at its far end, and the metal can
  // over the chip with its name.
  const moduleStart = layout.moduleEnd - MODULE.length;
  const antennaLength = MODULE.length - MODULE.canLength - 0.35;
  const trace = kit.canvasTexture(
    Math.round(MODULE.length * 40),
    Math.round(MODULE.width * 40),
    (ctx, ink) => {
      const s = 40;
      ctx.fillStyle = ink('#1a1c20');
      ctx.fillRect(0, 0, MODULE.length * s, MODULE.width * s);
      // The antenna: a track that winds back and forth across the end.
      ctx.strokeStyle = ink('#b8964a');
      ctx.lineWidth = 0.12 * s;
      ctx.beginPath();
      const u0 = (MODULE.length - antennaLength + 0.3) * s;
      const u1 = (MODULE.length - 0.35) * s;
      const steps = 6;
      ctx.moveTo(u0, 0.6 * s);
      for (let i = 0; i <= steps; i++) {
        const v = (0.6 + (i * (MODULE.width - 1.2)) / steps) * s;
        ctx.lineTo(i % 2 ? u0 : u1, v);
        if (i < steps) ctx.lineTo(i % 2 ? u0 : u1, v + ((MODULE.width - 1.2) / steps) * s);
      }
      ctx.stroke();
    },
    { linear: true },
  );
  const moduleTop = mat(0xffffff, { map: trace, roughness: 0.6 });
  const moduleSide = mat(0x1a1c20, { roughness: 0.6 });
  const modBoard = new THREE.Mesh(kit.track(new THREE.BoxGeometry(MODULE.length, MODULE.board, MODULE.width)), [moduleSide, moduleSide, moduleTop, moduleSide, moduleSide, moduleSide]);
  modBoard.position.set(moduleStart + MODULE.length / 2, top + MODULE.board / 2, width / 2);
  g.add(modBoard);
  // Its pads along the sides and the end by the can, gold.
  const gold = mat(0xc9a85a, { metalness: 0.4, roughness: 0.4 });
  const pad = kit.track(new THREE.BoxGeometry(0.3, MODULE.board + 0.02, 0.22));
  for (let i = 0; i < 14; i++) {
    const u = moduleStart + 0.55 + i * 0.5;
    for (const z of [width / 2 - MODULE.width / 2 + 0.1, width / 2 + MODULE.width / 2 - 0.1]) {
      const m = new THREE.Mesh(pad, gold);
      m.position.set(u, top + MODULE.board / 2, z);
      g.add(m);
    }
  }
  const canU = moduleStart + 0.2 + MODULE.canLength / 2;
  box(MODULE.canLength, MODULE.can, MODULE.canWidth, mat(0xc6c9cd, { metalness: 0.3, roughness: 0.45 }), canU, top + MODULE.board, width / 2);
  const label = kit.printedLabel(layout.moduleName, 5.2, 0.7, '#5c6168', materials);
  label.rotation.x = -Math.PI / 2;
  label.position.set(canU, top + MODULE.board + MODULE.can + 0.003, width / 2);
  g.add(label);

  // The Micro-B USB socket at the end: a tin shell, its opening narrower at the bottom, and the
  // tongue in it.
  const socket = usbSocket(
    kit,
    {
      length: 2.25,
      width: 2.95,
      height: 1.02,
      radius: 0.12,
      hole: [[-1.33, 0.32], [1.33, 0.32], [1.33, 0.05], [1.05, -0.32], [-1.05, -0.32], [-1.33, 0.05]],
      depth: 1.7,
      tongue: { width: 2.1, height: 0.22, y: 0.08 },
    },
    tin,
    mat(0x0e0f10, { roughness: 1, side: THREE.BackSide }),
    mat(0x202124, { roughness: 0.7 }),
  );
  socket.position.set(-usb, top + 0.51, width / 2);
  g.add(socket);

  // The two buttons, EN and BOOT: a tin square with a dark round button.
  const knob = kit.track(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 24));
  const knobMat = mat(0x2a2c30, { roughness: 0.6 });
  for (const b of layout.buttons) {
    box(1.75, 0.5, 1.4, tin, b.u, top, b.v);
    const k = new THREE.Mesh(knob, knobMat);
    k.position.set(b.u, top + 0.65, b.v);
    g.add(k);
  }

  // The USB to serial chip, square and flat, and the regulator with its tab.
  box(layout.bridge.size, 0.18, layout.bridge.size, chipMat, layout.bridge.u, top, layout.bridge.v);
  box(1.38, 0.63, 2.56, chipMat, layout.regulator.u, top, layout.regulator.v);
  box(0.6, 0.1, 1.3, tin, layout.regulator.u - 1.05, top, layout.regulator.v);
  for (const dv of [-0.9, 0, 0.9]) box(0.5, 0.08, 0.28, tin, layout.regulator.u + 0.9, top, layout.regulator.v + dv);
  for (const [u, v, color] of layout.leds) box(0.4, 0.22, 0.65, mat(color, { roughness: 0.4, emissive: color, emissiveIntensity: 0.15 }), u, top, v);
  // A few small parts round the chip.
  const smd = mat(0x8a6a48, { roughness: 0.6 });
  for (const [du, dv] of [[-1.7, -0.4], [-1.7, 0.4], [1.8, -1.2], [1.8, 1.2], [0, -1.9]] as const) {
    box(0.6, 0.2, 0.32, smd, layout.bridge.u + du, top, layout.bridge.v + dv);
  }

  return g;
}
