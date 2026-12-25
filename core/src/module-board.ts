// What a module looks like, for its drawing: its board, how its pins come out of it, what is printed
// on it and what stands on it, each named from a short list that every module's catalog entry draws
// from. In millimetres, x from the board's left edge and y from its far one, seen from above with its
// pins towards you. A place is that of the thing's middle, unless it says otherwise.

const BOARD_COLOURS = ['blue', 'green', 'red', 'black'] as const;
const TONES = ['dark', 'metal', 'steel', 'white', 'milky', 'clear', 'blue', 'sky', 'orange', 'yellow', 'tan', 'grey', 'green', 'amber', 'brass', 'red'] as const;
export type Tone = (typeof TONES)[number];

// How its pins come out. `angled`: from a strip of plastic on the board, bent over to stick out past
// its edge. `angled-under`: the same from under the board, on which only their solder shows.
// `behind`: bent over like those, from under a second board that hangs under this one.
// `upright`: straight up from a strip of plastic on the board, in from its edge. A wire goes onto one from
// above. Where a real board has them under it they are drawn so too, for all of them to be in sight.
// `none`: it has no such pins, only screw terminals, a socket or wires of its own.
const PIN_WAYS = ['angled', 'angled-under', 'behind', 'upright', 'none'] as const;
export type PinWay = (typeof PIN_WAYS)[number];

// What a pin is, where it is no pin of a header, onto which the female end of a jumper wire goes.
//   screw   a screw terminal: it holds the pin of a jumper wire, or a wire of another part, and is tightened
//   female  a wire of the part's own, with a contact at its end that the pin of a jumper wire goes into
//   bare    a wire of the part's own, its end bare: that goes into a hole or a screw terminal itself
//   socket  one contact of a socket, which takes the plug of another part as a whole
//   plug    one contact of such a plug
//   column  three pins in a row under one number, as on a servo driver: a signal, plus and ground. The
//           plug of a servo goes onto them as a whole
export const PIN_ENDS = ['screw', 'female', 'bare', 'socket', 'plug', 'column'] as const;
export type PinEnd = (typeof PIN_ENDS)[number];
// A wire of the part's own.
export const isLoose = (end: PinEnd | undefined): boolean => end === 'female' || end === 'bare' || end === 'plug';

// Which way it is open: towards its pins (`near`), away from them, or to its left or right.
const WAYS = ['near', 'far', 'left', 'right'] as const;
export type Way = (typeof WAYS)[number];

// What stands on it, and which of its sizes it needs besides `across` and `high`.
//   box        a plain block, its edges as round as `round` says
//   post       a plain round one
//   shaft      a round one cut flat on the side towards the pins, over the upper part of it
//   can        a metal tube with a mesh in its top, as an ultrasonic sensor is
//   dome       the lens of a motion sensor: half a ball of milky plastic, in rings of cells
//   lens       a smooth low dome, as over the eye of an infrared receiver or a small lamp in a block
//   cap        the cap of a joystick
//   crystal    a flat oval can
//   capacitor  an electrolytic one, standing: a bare metal can on a black foot, or in a sleeve where its tone
//              is not metal
//   mic        a microphone capsule: a round can with black felt over the hole in its top
//   basket     the can of a gas sensor: a cap of fine steel mesh on a wide steel collar
//   trimmer    a block with a dial to turn with a screwdriver, on top or on its far side, or, one of
//              many turns, with a small screw at the far end of its top
//   grille     a block with rows of slots in its top, as a DHT11 is
//   fork       a light sensor with a gap across it, open at the far and the near side
//   chip       a black one with its legs along its far and near sides, or, where it is square, along all four. How
//              far apart they are goes by how big it is: a flat one, a small one of a few legs, or one with legs
//              that go through the board
//   power      a power chip standing up, its `legs` bent down in front of it and its metal back behind it
//   smd        a small resistor (dark), capacitor (tan, orange) or lamp (any other tone), with metal ends
//   led        a 5 mm one lying down, its tip away from the pins. x and y are where its feet are
//   lamp       an LED standing up
//   radio      a small board of a radio lying on this one: gold pads round it, its antenna at the far end
//   lcd        a character display: a window in a black metal frame, with a cell for each character
//   glass      the glass of a small display of dots, dark while it is off, its cable at the far end
//   dots       a block with rows of round lamps in its top, `count` in a row and as many rows
//   pixel      a flat lamp of three colours in a white square, a round window over it
//   buzzer     a round black can with the hole its sound comes out of in the middle of its top
//   tube       a round can lying across the board, or away from its pins where it is longer that way
//   digits     seven-segment digits in one black block, a colon in the middle of them
//   cell       a coin cell lying in its holder
//   board      a second printed board
//   terminals  a block of screw terminals, one for each of its `pins`, open to the side it `faces`
//   socket     a white socket with a contact for each of its `pins`, open the same way
//   columns    upright pins, a row of three for each of its `pins`: the signal, plus and ground, the
//              ground outermost, at the side it `faces`
//   heatsink   a black one with fins
//   jumper     a jumper cap on two pins
//   servo      a small servo from above: its body with its two ears along its longer side, the horn on its
//              shaft, and its wires at the near end, or the right one
//   gearmotor  a yellow gearbox with its motor at the end towards its wires, and its shaft on both sides
//   stepper    a round stepper motor from above, with its two ears
//   holder     an open battery holder with `count` cells side by side, or, a `block`, for one flat battery of 9 V
// What can be read on an lcd or digits runs along the longer side: from left to right, or away from the
// pins.
const DEEP = { lcd: true, glass: true, digits: true, dots: true, pixel: true, buzzer: false, tube: true, cell: false, board: true, box: true, post: false, shaft: false, can: false, dome: false, lens: false, cap: false, mic: false, basket: false, crystal: true, capacitor: false, trimmer: true, grille: true, fork: true, chip: true, power: true, smd: true, led: true, lamp: false, radio: true, terminals: true, socket: true, columns: true, heatsink: true, jumper: true, servo: true, gearmotor: true, stepper: false, holder: true } as const;
export type ThingShape = keyof typeof DEEP;
// The things that hold pins, what those are, and what each is called.
const HELD: Partial<Record<ThingShape, { end: PinEnd; said: string }>> = { terminals: { end: 'screw', said: 'screw terminals' }, socket: { end: 'socket', said: 'socket' }, columns: { end: 'column', said: 'columns of pins' } };
export interface ModuleThing {
  shape: ThingShape;
  x: number;
  y: number;
  across: number;
  // How far it reaches the other way, where that is not as far as across.
  deep?: number;
  high: number;
  // How far above the board it starts, where it stands on something else.
  from?: number;
  tone?: Tone;
  // How round the edges of a box are, where that shows.
  round?: number;
  // It hangs under the board.
  under?: true;
  // A chip's legs, all together, and the name on it. A box can have one too.
  legs?: number;
  text?: string;
  // An lcd's characters: how many in a line, and how many lines. And how many digits there are, or dots in a row.
  cells?: [inLine: number, lines: number];
  count?: number;
  block?: true;
  // The colour of a trimmer's dial or screw, whether that is on its far side, and whether it is a
  // small screw.
  dial?: Tone;
  aside?: true;
  screw?: true;
  // Screw terminals, a socket and columns of pins: the names of their pins, from left to right as seen from above, or from
  // the far one to the near one where they face a side.
  pins?: string[];
  faces?: Way;
  // Screw terminals: what they are is printed on the underside alone, so none of it is drawn by them.
  hidden?: true;
  // A jumper cap: the id of the jumper it is (module.jumpers), which is not there once it is off.
  jumper?: string;
}

// What is printed on it, in white: text `size` high, a frame, a ring, or bare strips of tinned metal.
// `line` is how wide the line of a frame or a ring is. `pads`: a row of round solder joints along its
// longer side. `pad`: a round place to touch, its copper showing through the board's colour. `coil`: an
// antenna, `count` turns of copper one inside the other under that colour. `waves`: the sign of a radio, a dot
// and `count` arcs round it, open to the far side.
export type ModulePrint =
  | { draw: 'text'; text: string; x: number; y: number; size: number }
  | { draw: 'frame'; x: number; y: number; across: number; deep: number; line?: number }
  | { draw: 'ring'; x: number; y: number; across: number; line?: number }
  | { draw: 'strips'; x: number; y: number; across: number; deep: number; count: number; wide: number }
  | { draw: 'pads'; x: number; y: number; across: number; deep: number; count: number }
  | { draw: 'pad'; x: number; y: number; across: number }
  | { draw: 'coil'; x: number; y: number; across: number; deep: number; count: number }
  | { draw: 'waves'; x: number; y: number; across: number; count: number };

export interface ModuleHole {
  x: number;
  y: number;
  across: number;
  ring?: 'white' | 'metal';
}

export interface ModuleBoard {
  // Along its row of pins, and the other way.
  across: number;
  deep: number;
  // Blue unless it says so.
  colour?: (typeof BOARD_COLOURS)[number];
  // Its corners in order, where it is not a plain rectangle.
  outline?: [x: number, y: number][];
  header: PinWay;
  // The middle of its header, from its left edge, where that is not the middle of the board.
  row?: number;
  // It is no printed board, but a motor or a battery holder: only what it `holds` is drawn.
  bare?: true;
  // Where its own wires come out of it, the middle of them, and how high above its underside: the middle of its
  // near edge if left out. They run straight from there to their ends, a pin's pitch apart.
  wires?: { x: number; y: number; high?: number };
  // The labels are not printed where they can be seen beside the pins.
  hidden?: true;
  holes?: ModuleHole[];
  print?: ModulePrint[];
  holds?: ModuleThing[];
}

// How far a pin that is bent over sticks out past the board's edge.
export const PINS_OUT = 6;
// How far in from the edge the pins that stand up on a board are: with room for their labels in front of them, where
// the pins don't hide those, unless none are drawn.
export const pinsIn = (board: ModuleBoard): number => (board.hidden ? 1.8 : 3);
// How far past the near edge the contacts at the ends of its own wires lie, and how much of a wire with a
// bare end is seen there before it goes on to its place.
export const WIRES_OUT = 16;
export const STUB = 5;
// The same for a plug on them, which lies there.
export const PLUG_OUT = 14;
// The room in front of a screw terminal or a socket, for the wires in it.
export const MOUTH_ROOM = 8;
const PITCH = 2.54;
const TURNS: Record<Way, [x: number, y: number]> = { near: [0, 1], far: [0, -1], left: [-1, 0], right: [1, 0] };
// Which way the two other pins of a column lie from its signal, on the board, a pitch apart.
export const columnsFace = (board: ModuleBoard): [x: number, y: number] => TURNS[board.holds?.find((t) => t.shape === 'columns')?.faces ?? 'near'];
// The plastic of an LED lying down starts this far from its feet.
export const LED_LEGS = 2;

// The room a thing takes on the board, seen from above.
export function thingBox(t: ModuleThing): { x0: number; x1: number; y0: number; y1: number } {
  const deep = t.deep ?? t.across;
  const y1 = t.shape === 'led' ? t.y : t.y + deep / 2;
  const y0 = t.shape === 'led' ? t.y - LED_LEGS - deep : t.y - deep / 2;
  return { x0: t.x - t.across / 2, x1: t.x + t.across / 2, y0, y1 };
}

// How far a module reaches past its board's far edge, and past the one its pins are at.
export function overhang(board: ModuleBoard): { far: number; near: number } {
  const far = Math.max(0, ...(board.holds ?? []).map((t) => -thingBox(t).y0));
  return { far, near: board.header === 'upright' || board.header === 'none' ? 0 : PINS_OUT };
}

// Where each pin of a module is that has more than a header, by its number: x and y as on its board, where
// a wire meets it, and which way out it points. And the room the module needs past its board's edges.
export interface Spot {
  // The pin's own name, which is not always what is printed at it.
  name: string;
  x: number;
  y: number;
  out: Way;
  end?: PinEnd;
  // A jumper cap stays on it.
  cap?: true;
}
export interface Spots {
  pins: Record<number, Spot>;
  room: Record<Way, number>;
}
// Undefined for a module that has only header pins in the middle of its edge, as most do. Throws nothing:
// a pin with no place of its own is left out, which boardProblem tells.
export function spotsOf(board: ModuleBoard, pins: readonly { number: number; name: string; end?: PinEnd; leave?: string }[]): Spots | undefined {
  if (board.row === undefined && pins.every((p) => !p.end)) return undefined;
  const { across, deep, header } = board;
  const { far, near } = overhang(board);
  const out: Spots = { pins: {}, room: { near, far, left: 0, right: 0 } };
  const row = (of: typeof pins, middle: number, y: number) => of.forEach((p, i) => (out.pins[p.number] = { name: p.name, x: middle + (i - (of.length - 1) / 2) * PITCH, y, out: 'near', ...(p.end ? { end: p.end } : {}), ...(p.leave === 'jumper' ? { cap: true as const } : {}) }));
  row(pins.filter((p) => !p.end), board.row ?? across / 2, header === 'upright' ? deep - pinsIn(board) : deep);
  const loose = pins.filter((p) => isLoose(p.end));
  if (loose.length) {
    const reach = loose.some((p) => p.end === 'female') ? WIRES_OUT : loose.some((p) => p.end === 'plug') ? PLUG_OUT : STUB;
    row(loose, board.wires?.x ?? across / 2, deep + reach);
    out.room.near = Math.max(out.room.near, reach);
  }
  for (const t of board.holds ?? []) {
    const faces = t.faces ?? 'near';
    const aside = faces === 'left' || faces === 'right';
    const along = aside ? t.deep! : t.across;
    t.pins?.forEach((name, i) => {
      const pin = pins.find((p) => p.name === name);
      if (!pin) return;
      const at = ((i + 0.5) / t.pins!.length - 0.5) * along;
      if (t.shape === 'columns') {
        // The signals are the row furthest in. A plug goes onto them from above: they need no room beside
        // them.
        const [dx, dy] = TURNS[faces];
        out.pins[pin.number] = { name, x: aside ? t.x - dx * PITCH : t.x + at, y: aside ? t.y + at : t.y - dy * PITCH, out: faces, end: pin.end };
        return;
      }
      const mouth = (aside ? t.across : t.deep!) / 2;
      const [x, y] = aside ? [t.x + (faces === 'left' ? -mouth : mouth), t.y + at] : [t.x + at, t.y + (faces === 'far' ? -mouth : mouth)];
      out.pins[pin.number] = { name, x, y, out: faces, end: pin.end };
      const inside = { near: deep - y, far: y, left: x, right: across - x }[faces];
      out.room[faces] = Math.max(out.room[faces], MOUTH_ROOM - inside);
    });
  }
  return out;
}

// The second board that hangs under a module's own, from which its pins come where they do so `behind`.
export const backBoard = (board: ModuleBoard): ModuleThing | undefined => board.holds?.find((t) => t.shape === 'board' && t.under);

// What is wrong with a module's board as its entry describes it.
export function boardProblem(board: ModuleBoard | undefined, pins: number, named: readonly { number: number; name: string; end?: PinEnd }[] = []): string | undefined {
  if (!board || !(board.across > 0) || !(board.deep > 0)) return "a module needs its board's size";
  const headed = named.filter((p) => !p.end).length;
  if (board.across < (named.some((p) => p.end) ? headed : pins) * 2.54) return 'its pins are wider than its board';
  if (board.colour !== undefined && !BOARD_COLOURS.includes(board.colour)) return `unknown colour "${String(board.colour)}" for its board`;
  if (!PIN_WAYS.includes(board.header)) return 'a module says how its pins come out of its board';
  if (named.length && (board.header === 'none') !== !headed) return 'a module with a header says how its pins come out, and one without has none';
  if (board.bare !== undefined && (board.bare !== true || board.print || board.holes || !board.holds?.length)) return 'a part that is no board has only what it holds';
  if (board.row !== undefined && !(board.row - (headed * 2.54) / 2 >= 0 && board.row + (headed * 2.54) / 2 <= board.across)) return 'its header is not on its board';
  const off = (x: number, y: number) => !(x >= 0 && x <= board.across && y >= 0 && y <= board.deep);
  if (board.outline && (board.outline.length < 3 || board.outline.some(([x, y]) => off(x, y)))) return "the corners of a module's board are on it, three or more";
  for (const h of board.holes ?? []) {
    if (!(h.across > 0) || off(h.x, h.y)) return 'a hole in its board has a size and is on it';
  }
  for (const p of board.print ?? []) {
    const sized = p.draw === 'text' ? !!p.text && p.size > 0 : p.draw === 'ring' || p.draw === 'pad' ? p.across > 0 : p.draw === 'waves' ? p.across > 0 && p.count > 0 : p.across > 0 && p.deep > 0 && (p.draw === 'frame' || ((p.draw === 'pads' || p.draw === 'coil') && p.count > 0) || (p.draw === 'strips' && p.count > 0 && p.wide > 0));
    if (!sized || off(p.x, p.y)) return 'what is printed on its board has a size and is on it';
  }
  for (const t of board.holds ?? []) {
    if (!(t.shape in DEEP) || !(t.across > 0) || !(t.high > 0) || (DEEP[t.shape] && !(t.deep! > 0)) || (t.from !== undefined && !(t.from >= 0)) || (t.round !== undefined && !(t.round > 0 && 2 * t.round <= Math.min(t.across, t.deep ?? t.across, t.high))) || ((t.shape === 'chip' || t.shape === 'power') && !(t.legs! > 0)) || (t.shape === 'lcd' && !(t.cells?.length === 2 && t.cells.every((n) => n > 0))) || ((t.shape === 'digits' || t.shape === 'dots') && !(t.count! > 0))) return 'a thing on its board has a shape and its size';
    for (const tone of [t.tone, t.dial]) if (tone !== undefined && !TONES.includes(tone)) return `unknown tone "${String(tone)}" for a thing on its board`;
    if (off(t.x, t.y)) return 'a thing on its board is off it';
    if (!HELD[t.shape] !== !t.pins?.length) return 'screw terminals, a socket and columns of pins, and only they, name their pins';
    if (t.shape === 'columns' && (t.faces === 'left' || t.faces === 'right' ? t.deep! : t.across) < t.pins!.length * PITCH - 0.01) return 'its columns of pins are closer than they can be';
    if (t.faces !== undefined && (!t.pins || !WAYS.includes(t.faces))) return 'screw terminals and a socket say which way they face';
    if (t.shape === 'holder' && !(t.count! > 0 && (!t.block || t.count === 1))) return 'a battery holder says how many cells it has';
    for (const name of t.pins ?? []) if (named.find((p) => p.name === name)?.end !== HELD[t.shape]!.end) return `${name} is no pin of its ${HELD[t.shape]!.said}`;
  }
  const held = (board.holds ?? []).flatMap((t) => t.pins ?? []);
  for (const p of named) if (Object.values(HELD).some((h) => h.end === p.end) && held.filter((n) => n === p.name).length !== 1) return `pin ${p.name} is in one block of its board`;
  if (board.header === 'behind' && !backBoard(board)) return 'pins that come from behind a board need a second one there';
  return undefined;
}
