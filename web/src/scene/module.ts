// The 3D module: a little board from a starter kit, lying flat, with a row of pins along its edge.
// One drawing for all modules, in the style of the Uno and the ESP32 boards and with what those are
// drawn with (board-look.ts): its catalog entry says how big its board is, how its pins come out,
// what is printed on it and what stands on it, from a short list of shapes
// (core/src/module-board.ts). What is printed at a pin is what counts: nothing here says anything
// about the order of the pins, which differs between boards of one name. Built in the board's own
// frame: x = u along it from its left edge, z = v across it from its far edge, y up from its underside.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { outlineOf, pinOn } from '../../../core/src/beside.ts';
import { backBoard, columnsFace, isLoose, LED_LEGS, PINS_OUT } from '../../../core/src/module-board.ts';
import type { ModuleThing, PinEnd, PinWay, Tone, Way } from '../../../core/src/module-board.ts';
import type { BesidePack } from '../../../core/src/packages.ts';
import { GROUND_SYMBOL, NO_LABEL } from '../../../core/src/catalog.ts';
import { BOARD_THICK as THICK, crystalCan, LEGS, PRINT, printedBoard, STRIP, TINNED } from './board-look.ts';
import type { ModelKit } from './kit.ts';
import { lensDome } from './lens-dome.ts';
import { coinCell, digitsFace, dotsFace, glassFace, lcdFace, pixelFace } from './displays.ts';
import type { Bench } from './module-parts.ts';
import { lens, lyingLed, moduleChip, powerChip, radioBoard, slotSensor, slottedBlock, smallPart, standingCapacitor, standingLed, trimmer } from './module-parts.ts';
import { gearMotor, heatsink, holderBox, jumperCap, PLUG_LONG, pinColumns, plugBody, plugSocket, screwTerminals, SERVO_PLUG, servoBody, stepperBody, STRIP_HIGH } from './robotics.ts';
import type { HousingMaterial, LegMaterial } from './legs.ts';
import { strip, stripTurn, wire } from './metal.ts';
import { BOARD_FACE, leadColour, TONE, toneOf } from './module-colours.ts';

const MM = 1 / 2.54;
const PLASTIC = 0x111214;
// The plastic round a pin that is bent over: as deep as it is wide, against the edge of the board, and
// drawn lower than a real one, which would hide what is printed behind it. Its pin comes out of the
// top of it and is bent over this far above the board.
// Both low enough for the labels behind them to be seen from where the build is.
const BLOCK = { wide: 0.94, high: 0.34 };
const PIN_UP = 0.55;
// How far a pin that stands on the board comes out under it.
const PIN_THROUGH = 0.14;
// How far in from the edge the solder of a pin that goes in from below is.
const SOLDER_IN = 0.6;
// From the pins, or the plastic round them, to the middle of what is printed at them: further in on the board. For
// pins that stand on it, right in front of them as the board is seen, where they don't hide them.
const LABEL_IN = 1.05;
const LABEL_OUT = 0.33;
const LABEL_SIZE = 0.47;

// How high the board's underside is above the table: on the solder under it, on what holds its bent
// pins there. A strip with no header lies on it itself.
const LIFT: Record<PinWay, number> = { angled: 0.6, 'angled-under': 1.2, behind: 1.2, upright: 0.6, none: 0 };
// How far below its underside that of the second board is, where its pins come from there.
const backAt = (pack: BesidePack): number => {
  const back = pack.board!.header === 'behind' ? backBoard(pack.board!) : undefined;
  return back ? ((back.from ?? 0) + back.high) * MM : 0;
};
// Higher where something that hangs under it needs more room.
// A motor or a battery holder lies on the table itself.
export const moduleLift = (pack: BesidePack): number => pack.board!.bare ? 0 : Math.max(LIFT[pack.board!.header] + backAt(pack), ...(pack.board!.holds ?? []).map((t) => (t.under ? ((t.from ?? 0) + t.high) * MM + 0.1 : 0)));
// How a wire's female end goes onto its pins: from the side, where they pass its edge (pinOn), or from
// above, over the plastic round them; and how high that is above its underside.
export function modulePins(pack: BesidePack): { aside: boolean; y: number; reach: number } {
  const { header } = pack.board!;
  return header === 'upright' ? { aside: false, y: THICK + STRIP, reach: LEGS } : { aside: true, y: header === 'angled' ? THICK + PIN_UP : -backAt(pack) - PIN_UP, reach: PINS_OUT * MM };
}
// How far above the underside of its module a wire meets a pin that is no header pin: in the mouth of a screw
// terminal or a socket, or a wire of its own, which runs level from where it comes out of the module to its end.
const MOUTH = 3.6 * MM;
const ON_TABLE = 0.32;
const leadHigh = (pack: BesidePack): number => (pack.board!.wires?.high === undefined ? ON_TABLE : pack.board!.wires.high * MM);
// How a pin takes its wire: how high, which way out it points, and what it is.
export function pinPose(pack: BesidePack, pin: number): { y: number; out: Way | 'up'; end?: PinEnd } {
  const spot = pack.spots?.pins[pin];
  // The wires of a servo leave the plug on such a row of pins at its top.
  if (spot?.end === 'column') return { y: THICK + STRIP_HIGH + SERVO_PLUG, out: 'up', end: 'column' };
  if (!spot?.end) return modulePins(pack).aside ? { y: modulePins(pack).y, out: 'near' } : { y: modulePins(pack).y, out: 'up' };
  return { y: spot.end === 'screw' || spot.end === 'socket' ? THICK + MOUTH : leadHigh(pack), out: spot.out, end: spot.end };
}
// How high a thing on it reaches, and the tallest of them. A part that is no board has none under it.
export const thingTop = (t: ModuleThing, bare = false): number => (t.under ? 0 : (bare ? 0 : THICK) + ((t.from ?? 0) + t.high) * MM);
export function moduleTop(pack: BesidePack): number {
  const { bare, holds, header } = pack.board!;
  const { y, aside, reach } = modulePins(pack);
  return Math.max(bare ? 0 : THICK, header === 'none' ? 0 : aside ? y : y + reach, ...(holds ?? []).map((t) => thingTop(t, bare)));
}

// How each tone shines, on the material of the parts it is seen on elsewhere.
const FINISH: Partial<Record<Tone, THREE.MeshStandardMaterialParameters>> = {
  metal: { metalness: 0.35, roughness: 0.4 },
  steel: { metalness: 0.35, roughness: 0.45 },
  clear: { roughness: 0.15, transparent: true, opacity: 0.55 },
  white: { roughness: 0.5 },
  milky: { roughness: 0.45 },
  amber: { roughness: 0.4 },
  brass: { metalness: 0.35, roughness: 0.45 },
};
// What a small part with metal ends is, by its tone: any other is a lamp.
const SMALL_PART: Partial<Record<Tone, 'resistor' | 'capacitor'>> = { dark: 'resistor', tan: 'capacitor', orange: 'capacitor' };

// How long the plug on wires of a part's own is, and how thick those are.
const FEMALE = 3.2;
export const LEAD = 0.17;

// The name of labels that only the view from above shows.
export const LABELS_ABOVE = 'labels above';

export interface ModulePin {
  number: number;
  name: string;
  // What is printed at it.
  mark: string;
}

// Turned: it lies the other way round, below the breadboard. What is printed on it still reads the
// right way up.
export function buildModule(
  kit: ModelKit,
  pack: BesidePack,
  pins: ModulePin[],
  materials: THREE.MeshStandardMaterial[],
  legMaterial: LegMaterial,
  mark: (mesh: THREE.Object3D, pin: ModulePin) => void = () => {},
  housing?: HousingMaterial,
  turned = false,
  // Its plug is on another part, and is drawn there.
  plugged = false,
): THREE.Group {
  const g = new THREE.Group();
  const board = pack.board!;
  const { length, width } = outlineOf(pack);
  // Its header, and its other pins.
  const endOf = (p: ModulePin) => pack.spots?.pins[p.number]?.end;
  const header = pins.filter((p) => !endOf(p));
  const pinNamed = (name: string) => pins.find((p) => (pack.spots?.pins[p.number]?.name ?? p.name) === name);
  const base = board.bare ? 0 : THICK;
  const colour = BOARD_FACE[board.colour ?? 'blue'];
  const mat = (color: number, opts: THREE.MeshStandardMaterialParameters = {}) => {
    const m = kit.mat(color, opts);
    materials.push(m);
    return m;
  };
  const hex = (css: string) => new THREE.Color(css).getHex();
  // One material for each tone, and one shape for things of the same size.
  const tones = new Map<string, THREE.MeshStandardMaterial>();
  const tone = (t: Tone) => tones.get(t) ?? tones.set(t, mat(hex(TONE[t]), { roughness: 0.7, ...FINISH[t] })).get(t)!;
  const shapes = new Map<string, THREE.BufferGeometry>();
  const same = (key: string, make: () => THREE.BufferGeometry) => shapes.get(key) ?? shapes.set(key, kit.track(make())).get(key)!;
  // The edges of a tiny one are too small to see.
  const box = (w: number, h: number, d: number) => same(`box ${w} ${h} ${d}`, () => (Math.min(w, h, d) < 0.35 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 2, 0.07)));
  const round = (r: number, h: number) => same(`round ${r} ${h}`, () => new THREE.CylinderGeometry(r, r, h, 40));

  // The board, its corners a little round, with its holes and its print.
  const outline = new THREE.Shape();
  if (board.outline) board.outline.forEach(([x, y], i) => (i ? outline.lineTo(x * MM, y * MM) : outline.moveTo(x * MM, y * MM)));
  else {
    const r = 0.18;
    outline.absarc(length - r, r, r, -Math.PI / 2, 0, false);
    outline.absarc(length - r, width - r, r, 0, Math.PI / 2, false);
    outline.absarc(r, width - r, r, Math.PI / 2, Math.PI, false);
    outline.absarc(r, r, r, Math.PI, Math.PI * 1.5, false);
  }
  outline.closePath();
  for (const h of board.holes ?? []) {
    const hole = new THREE.Path();
    hole.absarc(h.x * MM, h.y * MM, (h.across / 2) * MM, 0, Math.PI * 2, true);
    outline.holes.push(hole);
  }
  // Sharp close by on the small ones.
  const px = length * width < 90 ? 160 : 110;
  const draw = (ctx: CanvasRenderingContext2D, ink: (css: string) => string) => {
    const mm = px * MM;
    const disc = (x: number, y: number, r: number, css: string) => {
      ctx.fillStyle = ink(css);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };
    // In the lettering of the other boards, its middle at that place.
    const text = (s: string, x: number, y: number, size: number, most?: number) => {
      ctx.save();
      ctx.translate(x, y);
      if (turned) ctx.rotate(Math.PI);
      ctx.fillStyle = ink(PRINT);
      ctx.font = `700 ${Math.round(size)}px system-ui, sans-serif`;
      ctx.fillText(s, 0, 0, most);
      ctx.restore();
    };
    // What is printed at a pin: its label, the symbol for ground, or nothing.
    const labelAt = (s: string, x: number, y: number, size: number, most: number) => {
      if (s === NO_LABEL) return;
      if (s !== GROUND_SYMBOL) return text(s, x, y, size, most);
      ctx.save();
      ctx.translate(x, y);
      if (turned) ctx.rotate(Math.PI);
      ctx.strokeStyle = ink(PRINT);
      ctx.lineWidth = size * 0.13;
      ctx.beginPath();
      ctx.moveTo(0, -size * 0.5);
      ctx.lineTo(0, 0);
      for (const [i, half] of [0.42, 0.27, 0.12].entries()) {
        ctx.moveTo(-size * half, size * 0.22 * i);
        ctx.lineTo(size * half, size * 0.22 * i);
      }
      ctx.stroke();
      ctx.restore();
    };
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink(colour.top);
    ctx.fillRect(0, 0, length * px, width * px);
    for (const h of board.holes ?? []) if (h.ring) disc(h.x * mm, h.y * mm, (h.across / 2 + 0.45) * mm, h.ring === 'white' ? PRINT : TINNED);
    for (const p of board.print ?? []) {
      const [x, y] = [p.x * mm, p.y * mm];
      ctx.strokeStyle = ink(PRINT);
      ctx.lineWidth = (('line' in p && p.line) || 0.2) * mm;
      if (p.draw === 'text') text(p.text, x, y, (p.size / 0.72) * mm);
      else if (p.draw === 'frame') ctx.strokeRect(x - (p.across / 2) * mm, y - (p.deep / 2) * mm, p.across * mm, p.deep * mm);
      else if (p.draw === 'ring') {
        ctx.beginPath();
        ctx.arc(x, y, (p.across / 2) * mm, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.draw === 'pads') {
        const [along, size] = [p.across > p.deep, Math.min(p.across, p.deep)];
        const reach = Math.max(p.across, p.deep) - size;
        for (let i = 0; i < p.count; i++) {
          const at = p.count > 1 ? ((i / (p.count - 1) - 0.5) * reach) * mm : 0;
          disc(x + (along ? at : 0), y + (along ? 0 : at), (size / 2) * mm, TINNED);
        }
      } else if (p.draw === 'coil') {
        ctx.strokeStyle = ink(colour.edge);
        ctx.lineWidth = 0.75 * mm;
        for (let i = 0; i < p.count; i++) {
          const [w, d] = [p.across - i * 2.6, p.deep - i * 2.6];
          if (w <= 1 || d <= 1) break;
          ctx.beginPath();
          ctx.roundRect(x - (w / 2) * mm, y - (d / 2) * mm, w * mm, d * mm, Math.max(0.6, 3 - i * 0.6) * mm);
          ctx.stroke();
        }
      } else if (p.draw === 'waves') {
        disc(x, y, p.across * 0.055 * mm, PRINT);
        ctx.lineWidth = Math.max(0.35, (p.across / p.count) * 0.16) * mm;
        ctx.lineCap = 'round';
        for (let i = 1; i <= p.count; i++) {
          for (const side of [0, Math.PI]) {
            ctx.beginPath();
            ctx.arc(x, y, ((p.across / 2) * i * mm) / p.count, side - 0.75, side + 0.75);
            ctx.stroke();
          }
        }
        ctx.lineCap = 'butt';
      } else if (p.draw === 'pad') {
        disc(x, y, (p.across / 2) * mm, PRINT);
        disc(x, y, (p.across / 2 - 0.3) * mm, colour.edge);
        disc(x, y, (p.across / 2 - 0.9) * mm, colour.top);
        // The copper under the colour shows as rings.
        ctx.strokeStyle = ink(colour.edge);
        ctx.lineWidth = 0.35 * mm;
        for (let r = p.across / 2 - 1.7; r > 0.4; r -= 0.9) {
          ctx.beginPath();
          ctx.arc(x, y, r * mm, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        // Bare metal, tinned, with a thread of copper showing at its edges.
        for (let i = 0; i < p.count; i++) {
          const at = x + (p.count > 1 ? ((i / (p.count - 1)) * (p.across - p.wide) - (p.across - p.wide) / 2) * mm : 0);
          for (const [css, more] of [['#d39a68', 0.12], [TINNED, 0]] as const) {
            ctx.fillStyle = ink(css);
            ctx.fillRect(at - (p.wide / 2 + more) * mm, y - (p.deep / 2 + more) * mm, (p.wide + 2 * more) * mm, (p.deep + 2 * more) * mm);
          }
        }
      }
    }
    // At the pins: a pad, or a frame round their plastic, and the label of each.
    const at = header.map((p) => ({ mark: p.mark, ...pinOn(pack, p.number) }));
    const row = board.header === 'angled' ? width - BLOCK.wide : board.header === 'upright' ? at[0].v : width - SOLDER_IN;
    // At a screw terminal its label is behind the block.
    for (const t of board.holds ?? []) {
      if (t.shape !== 'terminals') continue;
      // Nor is it drawn where it is printed on the underside alone.
      if (t.hidden) continue;
      const own = t.pins!.flatMap((name) => pinNamed(name) ?? []);
      for (const [i, p] of own.entries()) {
        // Two with one label have it once, between them.
        const pair = i > 0 && own[i - 1].mark === p.mark;
        if (pair) continue;
        const of = own.filter((x) => x.mark === p.mark).map((x) => pinOn(pack, x.number));
        const [u, v] = [of.reduce((sum, x) => sum + x.u, 0) / of.length, of.reduce((sum, x) => sum + x.v, 0) / of.length];
        const faces = t.faces ?? 'near';
        const [w, d] = [(t.across / 2) * MM, (t.deep! / 2) * MM];
        const [x, y] = faces === 'left' ? [t.x * MM + w + 0.95, v] : faces === 'right' ? [t.x * MM - w - 0.95, v] : [u, t.y * MM + (faces === 'near' ? -d - 0.4 : d + 0.4)];
        text(p.mark, x * px, y * px, LABEL_SIZE * 1.15 * px, 1.7 * of.length * px);
      }
    }
    // The number of each column of pins, on its inner side.
    for (const t of board.holds ?? []) {
      if (t.shape !== 'columns') continue;
      const [dx, dy] = columnsFace(board);
      for (const p of t.pins!.flatMap((name) => pinNamed(name) ?? [])) {
        const { u, v } = pinOn(pack, p.number);
        text(p.mark, (u - dx * 0.95) * px, (v - dy * 0.95) * px, LABEL_SIZE * 1.1 * px, 0.8 * px);
      }
    }
    if (board.header === 'angled') {
      const us = at.map((p) => p.u);
      const [u0, u1] = [Math.min(...us) - 0.6, Math.max(...us) + 0.6];
      ctx.strokeStyle = ink(PRINT);
      ctx.lineWidth = 0.07 * px;
      ctx.strokeRect(u0 * px, (row - 0.1) * px, (u1 - u0) * px, 2 * px);
    } else if (!board.hidden && board.header !== 'behind') for (const p of at) disc(p.u * px, row * px, 0.36 * px, TINNED);
    if (!board.hidden) {
      const v = board.header === 'upright' ? row + (turned ? -1 : 1) * (BLOCK.wide / 2 + LABEL_OUT) : row - LABEL_IN;
      for (const p of at) labelAt(p.mark, p.u * px, v * px, LABEL_SIZE * px, 0.86 * px);
    }
  };
  const edge = mat(hex(colour.edge), { roughness: 0.6 });
  if (!board.bare) {
    const pcb = printedBoard(kit, outline, { length, width, thick: THICK, px, segments: 20 }, draw, mat(0xffffff, { roughness: 0.5 }), edge);
    pcb.position.y = THICK;
    g.add(pcb);
    // Its underside has no printing: this covers the print's other side.
    const under = new THREE.Mesh(kit.track(new THREE.ShapeGeometry(outline, 20)), edge);
    under.rotation.x = Math.PI / 2;
    under.position.y = -0.004;
    g.add(under);
  }

  // The pins, each with a block of the plastic round it, a small gap to the next.
  const plastic = mat(PLASTIC, { roughness: 0.8 });
  const { aside, y: pinY, reach } = modulePins(pack);
  const above = board.header === 'angled';
  const behind = board.header === 'behind';
  const inside = above || behind ? BLOCK.wide / 2 : SOLDER_IN;
  const back = -backAt(pack);
  const block = aside ? box(BLOCK.wide, BLOCK.high, BLOCK.wide) : box(BLOCK.wide, STRIP, BLOCK.wide);
  const pin = aside
    ? strip(kit, [[0, above ? THICK : back + (behind ? 0 : THICK + 0.05)], [0, pinY], [inside + reach, pinY]], 0.25, 0.25, 0.3)
    : kit.track(new THREE.BoxGeometry(0.25, pinY + reach + PIN_THROUGH, 0.25));
  for (const p of header) {
    const { u, v } = pinOn(pack, p.number);
    const plug = new THREE.Mesh(block, housing?.(p.number, PLASTIC) ?? plastic);
    // One whose jumper stays on it has that over its pin.
    const cap = aside && pack.spots?.pins[p.number].cap;
    const leg = new THREE.Mesh(cap ? box(0.98, 1.02, reach * 0.94) : pin, cap ? tone('dark') : legMaterial(p.number));
    const parts = [plug, leg];
    if (aside) {
      plug.position.set(u, above ? THICK + BLOCK.high / 2 : back - BLOCK.high / 2, v - inside);
      if (cap) leg.position.set(u, pinY, v + reach / 2 + 0.05);
      else {
        leg.position.set(u, 0, v - inside);
        leg.rotation.y = stripTurn(1);
      }
    } else {
      plug.position.set(u, THICK + STRIP / 2, v);
      leg.position.set(u, (pinY + reach - PIN_THROUGH) / 2, v);
    }
    // Its solder, on the top of the board.
    if (!above && !behind && aside) {
      const solder = new THREE.Mesh(same('solder', () => new THREE.SphereGeometry(0.26, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2)), legMaterial(p.number));
      solder.position.set(u, THICK, v - inside);
      parts.push(solder);
    }
    g.add(...parts);
    for (const part of parts) mark(part, p);
  }

  // Its own wires, each straight from where it comes out of it, or from the middle of its pad, to its end: a contact in
  // a plug, or bare. They are as far apart there as their ends are.
  const loose = pins.filter((p) => isLoose(endOf(p)));
  const leadsAt = (board.wires?.y ?? board.deep) * MM - (board.bare ? 0.1 : 0);
  loose.forEach((p) => {
    const { u, v } = pinOn(pack, p.number);
    const end = endOf(p)!;
    const { y } = pinPose(pack, p.number);
    const insulation = mat(hex(leadColour(p.mark)), { roughness: 0.5 });
    const shelled = end === 'female' && !plugged;
    // On its own page its plug lies at their ends. Beside the breadboard that is in its socket.
    const inPlug = end === 'plug' && !!housing;
    const plug = shelled ? FEMALE : inPlug ? PLUG_LONG : 0;
    // One whose plug is drawn elsewhere goes on from here.
    const onward = plugged || (end === 'plug' && !inPlug);
    const tip = shelled || inPlug ? v - plug : onward ? v : v - 0.45;
    const lead = wire(kit, [new THREE.Vector3(u, y, tip), new THREE.Vector3(u, y, leadsAt)], insulation, { radius: LEAD, sides: 16 });
    const parts: THREE.Mesh[] = [lead];
    if (!board.bare) {
      // Soldered onto its pad.
      const solder = new THREE.Mesh(same('lead solder', () => new THREE.SphereGeometry(0.3, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.85, 1.15)), tone('metal'));
      solder.position.set(u, THICK, leadsAt);
      parts.push(solder);
    }
    if (inPlug) {
      const contact = new THREE.Mesh(box(0.34, 0.34, 0.1), legMaterial(p.number));
      contact.position.set(u, y, v);
      parts.push(contact);
      mark(contact, p);
    } else if (onward) mark(lead, p);
    else if (end === 'female') {
      // One black plug for all of them, each with its contact in the end.
      const shell = new THREE.Mesh(box(0.98, 0.98, plug), housing?.(p.number, PLASTIC) ?? plastic);
      shell.position.set(u, y, v - plug / 2);
      const contact = new THREE.Mesh(box(0.34, 0.34, 0.1), legMaterial(p.number));
      contact.position.set(u, y, v);
      parts.push(shell, contact);
      mark(shell, p);
    } else {
      const bare = wire(kit, [new THREE.Vector3(u, y, v), new THREE.Vector3(u, y, tip - 0.05)], legMaterial(p.number), { radius: 0.11, sides: 10 });
      parts.push(bare);
      mark(bare, p);
    }
    g.add(...parts);
  });
  if (housing && loose.some((p) => endOf(p) === 'plug')) {
    const at = loose.map((p) => pinOn(pack, p.number));
    const shell = plugBody(kit, loose.length, tone('white'), tone('dark'));
    shell.position.set((at[0].u + at[at.length - 1].u) / 2, leadHigh(pack), at[0].v - PLUG_LONG / 2);
    shell.rotation.y = Math.PI;
    g.add(shell);
  }

  // The small parts are all made of the same few things.
  const paint: Bench['paint'] = (name, make) => tones.get(name) ?? tones.set(name, mat(...make())).get(name)!;
  const label: Bench['label'] = (text, width, height, color) => {
    const name = kit.printedLabel(text, width, height, color, materials);
    name.rotation.set(-Math.PI / 2, 0, turned ? Math.PI : 0);
    return name;
  };

  // From above their wires go over the labels in front of upright pins: that view has them behind the pins.
  if (board.header === 'upright' && !board.hidden && !turned) {
    for (const p of header) {
      const { u, v } = pinOn(pack, p.number);
      // As big as those in front.
      const name = label(p.mark, 0.93, LABEL_SIZE / 0.62, PRINT);
      name.name = LABELS_ABOVE;
      name.position.set(u, THICK + 0.004, v - BLOCK.wide / 2 - LABEL_OUT);
      name.visible = false;
      g.add(name);
    }
  }

  // What stands on it, or hangs under it: each drawn standing at the origin and put in its place.
  for (const t of board.holds ?? []) {
    const thing = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, of: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(geo, of);
      mesh.position.set(x, y, z);
      thing.add(mesh);
      return mesh;
    };
    // A picture on its top, from corner to corner.
    const picture = (across: number, deep: number, y: number, map: THREE.Texture, opts: THREE.MeshStandardMaterialParameters) => lay(add(kit.track(new THREE.PlaneGeometry(across, deep)), mat(0xffffff, { map, ...opts })), y);
    // Flat on top of it.
    const lay = (mesh: THREE.Mesh, y: number) => {
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = y;
      return mesh;
    };
    const [w, d, h, r] = [t.across * MM, (t.deep ?? t.across) * MM, t.high * MM, (t.across / 2) * MM];
    const of = tone(toneOf(t));
    const bench: Bench = { kit, paint, same, box, tin: tone('metal'), dark: tone('dark'), label, add };
    switch (t.shape) {
      case 'box': {
        // A round one goes a little into the board, for its lower edges not to stand off it.
        const soft = (t.round ?? 0) * MM;
        if (soft) add(kit.track(new RoundedBoxGeometry(w, h + soft, d, 4, soft)), of, 0, (h - soft) / 2);
        else add(box(w, h, d), of, 0, h / 2);
        if (t.text) {
          const name = label(t.text, w * 0.7, Math.min(d * 0.3, w * 0.3), PRINT);
          name.position.y = h + 0.004;
          thing.add(name);
        }
        break;
      }
      case 'buzzer': {
        // Its edge a little round, a ring in its top, and the hole.
        const hole = r * 0.2;
        add(same(`buzzer ${r} ${h}`, () => toCreasedNormals(new THREE.LatheGeometry([[r, 0], [r, h - 0.12], [r - 0.04, h - 0.03], [r - 0.12, h], [r * 0.62, h], [r * 0.6, h - 0.05], [hole, h - 0.05], [hole, h - 0.4], [0, h - 0.4]].map(([x, y]) => new THREE.Vector2(x, y)), 56), 0.5)), of);
        break;
      }
      case 'tube': {
        const [long, thick] = [Math.max(w, d), Math.min(w, d) / 2];
        const lying = same(`tube ${long} ${thick}`, () => toCreasedNormals(new THREE.LatheGeometry([[0, 0], [thick - 0.08, 0], [thick, 0.08], [thick, long - 0.08], [thick - 0.08, long], [0, long]].map(([x, y]) => new THREE.Vector2(x, y)), 40).translate(0, -long / 2, 0).rotateX(Math.PI / 2), 0.5));
        const mesh = add(lying, of, 0, h - thick);
        if (w > d) mesh.rotation.y = Math.PI / 2;
        // Its two legs, from its ends down into the board.
        for (const side of [-1, 1]) {
          const at = side * (long / 2 + 0.2);
          const leg = [new THREE.Vector3(0, h - thick, at - side * 0.25), new THREE.Vector3(0, h - thick, at), new THREE.Vector3(0, -0.05, at)].map((v) => (w > d ? new THREE.Vector3(v.z, v.y, 0) : v));
          thing.add(wire(kit, leg, tone('metal'), { radius: 0.09, bend: 0.15, step: 0.08, sides: 8 }));
        }
        break;
      }
      case 'pixel': {
        // Its feet along two sides, and the window over its three lamps.
        const foot = same(`pixel foot ${w}`, () => new THREE.BoxGeometry(w * 0.16, h * 0.45, 0.12));
        for (const side of [-1, 1]) for (const x of [-0.3, 0, 0.3]) add(foot, tone('metal'), x * w, h * 0.25, side * (d / 2));
        add(box(w, h, d), of, 0, h / 2);
        picture(w * 0.94, d * 0.94, h + 0.005, pixelFace(kit), { roughness: 0.35 });
        break;
      }
      case 'dots':
        add(box(w, h, d), of, 0, h / 2);
        picture(w - 0.1, d - 0.1, h + 0.006, dotsFace(kit, w - 0.1, d - 0.1, t.count!), { roughness: 0.5 });
        break;
      case 'post':
        add(round(r, h), of, 0, h / 2);
        break;
      case 'shaft': {
        // Whole at its foot, then cut flat towards the pins.
        const whole = h * 0.3;
        const flat = Math.asin(0.5);
        const cut = new THREE.Shape().absarc(0, 0, r, -flat, Math.PI + flat, false);
        add(round(r, whole), tone('steel'), 0, whole / 2);
        add(kit.track(toCreasedNormals(new THREE.ExtrudeGeometry(cut, { depth: h - whole - 0.05, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelOffset: -0.05, bevelSegments: 1, curveSegments: 40 }), 0.5)), of, 0, whole).rotation.x = -Math.PI / 2;
        break;
      }
      case 'can': {
        // A tube with a rim, and the mesh a little way down in it.
        const rim = r * 0.84;
        add(same(`can ${r} ${h}`, () => toCreasedNormals(new THREE.LatheGeometry([[r, 0], [r, h - 0.06], [r - 0.06, h], [rim, h], [rim, h - 0.5]].map(([x, y]) => new THREE.Vector2(x, y)), 56), 0.4)), of);
        lay(add(same(`mesh ${r}`, () => new THREE.CircleGeometry(rim + 0.01, 48)), gauze()), h - 0.32);
        break;
      }
      case 'mic': {
        // A can with its edge rolled over the felt on top.
        const rim = r * 0.8;
        add(same(`mic ${r} ${h}`, () => toCreasedNormals(new THREE.LatheGeometry([[r, 0], [r, h - 0.1], [r - 0.03, h - 0.03], [r - 0.1, h], [rim, h], [rim, h - 0.06]].map(([x, y]) => new THREE.Vector2(x, y)), 56), 0.6)), of);
        lay(add(same(`felt ${r}`, () => new THREE.CircleGeometry(rim + 0.01, 48)), felt()), h - 0.05);
        break;
      }
      case 'basket': {
        // The collar, and the mesh cap in it, closed by a ring of steel round its top.
        const [neck, top] = [r * 0.86, r * 0.78];
        const foot = h * 0.42;
        const lathe = (line: number[][]) => toCreasedNormals(new THREE.LatheGeometry(line.map(([x, y]) => new THREE.Vector2(x, y)), 64), 0.5);
        add(kit.track(lathe([[r, 0], [r, foot - 0.12], [r - 0.03, foot - 0.04], [r - 0.12, foot], [neck - 0.02, foot]])), of);
        const [side, cover] = [weave(neck, h - foot), weave(top, 0)];
        add(kit.track(new THREE.CylinderGeometry(neck, neck, h - 0.2 - foot, 64, 1, true)), side, 0, (h - 0.2 + foot) / 2);
        add(kit.track(lathe([[neck + 0.03, h - 0.3], [neck + 0.03, h - 0.18], [neck - 0.03, h - 0.06], [top + 0.02, h], [top - 0.04, h - 0.02]])), of);
        lay(add(kit.track(new THREE.CircleGeometry(top, 56)), cover), h - 0.02);
        break;
      }
      case 'dome':
        add(kit.track(lensDome(r, h)), mat(hex(TONE[toneOf(t)]), { ...FINISH[toneOf(t)], vertexColors: true }));
        // The low rim it stands in.
        add(kit.track(new THREE.LatheGeometry([[r * 0.97, 0.13], [r + 0.04, 0.13], [r + 0.11, 0.09], [r + 0.13, 0]].map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 64)), of);
        break;
      case 'cap': {
        // A round top on a neck, and a skirt round what is under it.
        const side = [[1, 0], [0.98, 0.16], [0.86, 0.34], [0.66, 0.48], [0.56, 0.58], [0.6, 0.68], [0.76, 0.76], [0.82, 0.83], [0.78, 0.92], [0.55, 0.98], [0, 1]].map(([x, y]) => new THREE.Vector2(x * r, y * h));
        add(kit.track(new THREE.LatheGeometry(new THREE.SplineCurve(side).getPoints(36).map((p) => p.setX(Math.max(0, p.x))), 48)), mat(hex(TONE[toneOf(t)]), { roughness: 0.6, side: THREE.DoubleSide }));
        break;
      }
      case 'crystal':
        lay(add(crystalCan(kit, w, d, h), of), 0.12);
        break;
      case 'capacitor':
        standingCapacitor(bench, r, h, toneOf(t) === 'metal');
        break;
      case 'trimmer':
        trimmer(bench, w, h, d, of, tone(t.dial ?? 'white'), t);
        break;
      case 'grille':
        slottedBlock(bench, w, h, d, of);
        break;
      case 'fork':
        slotSensor(bench, w, h, d, of);
        break;
      case 'lens':
        lens(bench, r, h, of);
        break;
      case 'lamp':
        standingLed(bench, r, h, toneOf(t));
        break;
      case 'power':
        powerChip(bench, w, h, d, t.legs!, t.text);
        break;
      case 'radio':
        radioBoard(bench, w, h, d, of, paint);
        break;
      case 'chip':
        moduleChip(bench, w, h, d, t.legs!, t.text);
        break;
      case 'smd':
        smallPart(bench, w, h, d, SMALL_PART[toneOf(t)] ?? 'lamp', of);
        break;
      case 'board':
        add(box(w, h, d), of, 0, h / 2);
        break;
      case 'lcd': {
        // The metal frame, its edges a little round, and the window sunk into it, darker round its edge.
        const rim = 0.34;
        const frame = new THREE.Shape([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, y]) => new THREE.Vector2(x, y)));
        // Wider at the sides its lines run along, as those frames are.
        const [side, end] = [Math.min(w, d) * 0.17, Math.max(w, d) * 0.045];
        const [gw, gd] = w > d ? [w - 2 * end, d - 2 * side] : [w - 2 * side, d - 2 * end];
        frame.holes.push(new THREE.Path([[-gw / 2, -gd / 2], [-gw / 2, gd / 2], [gw / 2, gd / 2], [gw / 2, -gd / 2]].map(([x, y]) => new THREE.Vector2(x, y))));
        const bevel = 0.08;
        add(kit.track(new THREE.ExtrudeGeometry(frame, { depth: h - bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2 })), of).rotation.x = -Math.PI / 2;
        add(box(w - rim, h - 0.3, d - rim), of, 0, (h - 0.3) / 2);
        picture(gw, gd, h - 0.28, lcdFace(kit, gw, gd, t.cells!), { roughness: 0.35 });
        break;
      }
      case 'glass':
        // The glass on its thin white backing.
        add(box(w, h * 0.35, d), tone('white'), 0, h * 0.175);
        add(box(w - 0.04, h * 0.65, d - 0.04), of, 0, h * 0.675);
        picture(w - 0.12, d - 0.12, h + 0.006, glassFace(kit, w - 0.12, d - 0.12, turned), { roughness: 0.18 });
        break;
      case 'digits':
        add(box(w, h, d), of, 0, h / 2);
        picture(w - 0.14, d - 0.14, h + 0.006, digitsFace(kit, w - 0.14, d - 0.14, t.count!), { roughness: 0.5 });
        break;
      case 'terminals':
      case 'socket': {
        // Drawn open towards its pins, and turned to the side it faces.
        const faces = t.faces ?? 'near';
        const sideways = faces === 'left' || faces === 'right';
        const [wide, far] = sideways ? [d, w] : [w, d];
        const own = t.pins!.map(pinNamed);
        const order = faces === 'far' || faces === 'right' ? [...own].reverse() : own;
        const make = t.shape === 'terminals' ? screwTerminals : plugSocket;
        thing.add(make(kit, { wide, high: h, far, mouth: MOUTH }, of, tone('dark'), order.map((p) => (p ? { material: legMaterial(p.number), mark: (mesh) => mark(mesh, p) } : undefined))));
        thing.rotation.y = { near: 0, far: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 }[faces];
        break;
      }
      case 'columns': {
        // Drawn with the signals on the left and the rows one after the other towards its pins.
        const faces = t.faces ?? 'right';
        const sideways = faces === 'left' || faces === 'right';
        const own = t.pins!.map(pinNamed);
        const order = faces === 'left' || faces === 'near' ? [...own].reverse() : own;
        thing.add(pinColumns(kit, sideways ? d : w, order.length, h, [of, mat(hex(leadColour('red')), { roughness: 0.6 }), tone('dark')], tone('metal'), order.map((p) => (p ? { material: legMaterial(p.number), mark: (mesh) => mark(mesh, p) } : undefined))));
        thing.rotation.y = { right: 0, near: -Math.PI / 2, left: Math.PI, far: Math.PI / 2 }[faces];
        break;
      }
      case 'heatsink':
        thing.add(heatsink(kit, w, h, d, of));
        break;
      case 'jumper':
        thing.add(jumperCap(kit, w, h, d, of, tone('metal')));
        break;
      case 'servo':
        // Drawn along x, its wires at the right: they leave at the near end of one that lies the other way.
        thing.add(servoBody(kit, Math.max(w, d), h, Math.min(w, d), of, { horn: tone('white'), metal: tone('metal'), dark: tone('dark'), exit: leadHigh(pack) }));
        if (d > w) thing.rotation.y = -Math.PI / 2;
        break;
      case 'gearmotor':
        thing.add(gearMotor(kit, w, h, d, of, { shaft: tone('milky'), can: tone('metal'), end: tone('dark'), contact: tone('brass') }));
        break;
      case 'stepper':
        thing.add(stepperBody(kit, r, h, of, { shaft: tone('brass'), cover: tone('blue'), dent: tone('steel') }));
        break;
      case 'holder':
        thing.add(holderBox(kit, w, h, d, t.count!, of, tone('metal'), tone('steel'), tone('grey'), t.block));
        break;
      case 'cell':
        coinCell(kit, r, h, { plastic: tone('dark'), steel: tone('metal'), clip: tone('steel'), print: '#6d7278' }, materials).forEach((m) => thing.add(m));
        break;
      case 'led':
        lyingLed(bench, r, d, LED_LEGS * MM, toneOf(t));
        break;
    }
    const from = (t.from ?? 0) * MM;
    thing.position.set(t.x * MM, t.under ? -from : base + from, t.y * MM);
    if (t.under) thing.rotation.z = Math.PI;
    g.add(thing);
  }
  return g;

  function felt(): THREE.MeshStandardMaterial {
    return tones.get('felt') ?? tones.set('felt', mat(0x1f2023, { roughness: 0.95 })).get('felt')!;
  }

  // The fine steel mesh of a gas sensor, dark behind it: round a cap `r` wide to each side and `high`,
  // or flat over its top.
  function weave(r: number, high: number): THREE.MeshStandardMaterial {
    const size = 256;
    const map = kit.canvasTexture(size, size, (ctx) => {
      ctx.fillStyle = '#4a4e53';
      ctx.fillRect(0, 0, size, size);
      ctx.lineWidth = 9;
      for (const [css, off] of [['#7f858b', 3], ['#c3c8cd', 0]] as const) {
        ctx.strokeStyle = css;
        ctx.beginPath();
        for (let i = 0; i <= size; i += 32) {
          ctx.moveTo(i + off, 0);
          ctx.lineTo(i + off, size);
          ctx.moveTo(0, i + off);
          ctx.lineTo(size, i + off);
        }
        ctx.stroke();
      }
    });
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    // Eight threads to a piece of it, each about this far from the next.
    const piece = 8 * 0.2;
    if (high) map.repeat.set(Math.round((2 * Math.PI * r) / piece), high / piece);
    else map.repeat.set((2 * r) / piece, (2 * r) / piece);
    return mat(0xffffff, { map, metalness: 0.2, roughness: 0.55 });
  }

  // The woven mesh in the top of an ultrasonic sensor, darker towards its edge.
  function gauze(): THREE.MeshStandardMaterial {
    const known = tones.get('gauze');
    if (known) return known;
    const map = kit.canvasTexture(256, 256, (ctx) => {
      ctx.fillStyle = '#25272a';
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = '#8b9096';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      for (let i = -256; i < 512; i += 14) {
        ctx.moveTo(i, 0);
        ctx.lineTo(i + 256, 256);
        ctx.moveTo(i, 256);
        ctx.lineTo(i + 256, 0);
      }
      ctx.stroke();
      const shade = ctx.createRadialGradient(128, 128, 30, 128, 128, 128);
      shade.addColorStop(0, 'rgba(0,0,0,0)');
      shade.addColorStop(1, 'rgba(0,0,0,0.6)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, 256, 256);
    });
    const m = mat(0xffffff, { map, roughness: 0.7 });
    tones.set('gauze', m);
    return m;
  }
}
