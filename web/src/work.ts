// What the student is working on, kept for as long as the tab is open. A refresh loses nothing,
// and neither does a phone that drops the page while the student is in their AI chat. It stays
// in this browser and is gone when the tab is closed: lab computers are shared.

import { LETTERINGS, RAIL_ORDERS, railOrderId } from '../../core/src/board.ts';
import type { Lettering, RailColours, RailOrder } from '../../core/src/board.ts';
import { CIRCUIT_FORMAT } from '../../core/src/circuit.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import type { FileKind } from '../../core/src/import.ts';
import type { WireStyle } from '../../core/src/place.ts';
import type { PreparedImage } from './read/image.ts';

// The questions of the Check screen the student was not sure about: wires by their name, chips by
// their number, and which wire is ground.
export interface Unsure {
  wires?: string[];
  refs?: string[];
  ground?: true;
}

export interface Work {
  circuit: Circuit;
  // It went through the Check screen, so it may be built.
  passed: boolean;
  // What the reading step had to say, and whether the circuit came from the demo reader, from
  // someone else's link, from an LTspice, KiCad or netlist file, or is drawn by the student.
  // Nothing for one of our own. Connected: put together on the Connect screen. Left: what a file had that couldn't be brought in, until the
  // student has added it or chosen to build without it. Unsure: what is not asked again.
  // FromConnect: from a link, and put together on the Connect screen by whoever sent it. Moved: what a student who built it
  // before one more part came has to move first. Built: what to keep of it once it is opened in Build.
  reading: { notes: string[]; demo: boolean; shared?: boolean; drawn?: boolean; connected?: boolean; fromConnect?: boolean; file?: FileKind; left?: string[]; unsure?: Unsure; moved?: string[]; built?: unknown } | null;
  // The parts found the same as on the student's schematic, and what they were joined to then.
  same?: Record<string, string>;
}

const WORK = 'circuitplan:work';
const DRAWING = 'circuitplan:drawing';
const PHOTO = 'circuitplan:photo';
const ANSWER = 'circuitplan:answer';
const RAILS = 'circuitplan:rails';
const LETTERING = 'circuitplan:lettering';
// What was kept before the lettering was asked: see fromNumbering.
const NUMBERING = 'circuitplan:numbering';
const WIRES = 'circuitplan:wires';
const GIVEN = 'circuitplan:given';
const CONNECT = 'circuitplan:connect';

// Storage can be blocked or full. Then the work just isn't kept.
function keep(key: string, value: unknown): void {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Blocked altogether.
    }
  }
}

function kept(key: string): unknown {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

export const keepWork = (work: Work | null): void => keep(WORK, work);

// The work the tab keeps, if any, as it was kept. It is checked against the catalog before it opens
// again (reopen.ts).
export function storedWork(): Work | null {
  const work = kept(WORK) as Work | null;
  return work?.circuit?.format === CIRCUIT_FORMAT ? work : null;
}

// The drawing stays when another circuit is opened.
export const keepDrawing = (circuit: Circuit): void => keep(DRAWING, circuit);

// As it was kept, like storedWork.
export function storedDrawing(): Circuit | null {
  const circuit = kept(DRAWING) as Circuit | null;
  return circuit?.format === CIRCUIT_FORMAT ? circuit : null;
}

// The board and the modules the student said they have, on the Connect screen. Read back there, against the
// catalog (connect/state.ts).
export const keepConnect = (said: unknown): void => keep(CONNECT, said);
export const keptConnect = (): unknown => kept(CONNECT);
// What the Connect screen hands over with a circuit: what moved since the last build, and what to keep of this one.
export interface Handed {
  moved: string[];
  built: unknown;
}
// It was opened in Build: from now on the Connect screen tells what no longer is as it was there. It lasts as long as
// the parts do: over a reload, and not into a new tab or past "Start over".
export function keepBuilt(built: unknown): void {
  const said = kept(CONNECT);
  if (said && typeof said === 'object') keep(CONNECT, { ...said, built, closed: [] });
}

interface KeptPhoto {
  data: string;
  width: number;
  height: number;
}

export function keepPhoto(photo: PreparedImage): void {
  const reader = new FileReader();
  reader.onload = () => keep(PHOTO, { data: String(reader.result), width: photo.width, height: photo.height } satisfies KeptPhoto);
  reader.readAsDataURL(photo.blob);
}

export function keptPhoto(): PreparedImage | null {
  const photo = kept(PHOTO) as KeptPhoto | null;
  if (!photo) return null;
  try {
    const bytes = Uint8Array.from(atob(photo.data.slice(photo.data.indexOf(',') + 1)), (c) => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: 'image/jpeg' });
    return { blob, url: URL.createObjectURL(blob), width: photo.width, height: photo.height };
  } catch {
    return null;
  }
}

// The first pasted answer, while the student is away getting a second one.
export const keepAnswer = (raw: unknown): void => keep(ANSWER, raw);
export const keptAnswer = (): unknown => kept(ANSWER);

// The name of the photo on screen on the server, if the student chose to give it.
export const keepGiven = (name: string | null): void => keep(GIVEN, name);
export const keptGiven = (): string | undefined => (kept(GIVEN) as string | null) ?? undefined;

// Which colours are where on the student's board: asked once, and kept for the next circuit.
export const keepRails = (order: RailOrder): void => keep(RAILS, railOrderId(order));
export function keptRails(): RailOrder | undefined {
  fromNumbering();
  return RAIL_ORDERS.find((o) => railOrderId(o) === kept(RAILS));
}

// And which letters it prints by its rows, asked with the colours and kept the same way. Colours
// kept before this was asked come without it, so it is asked then on its own.
export const keepLettering = (lettering: Lettering): void => keep(LETTERING, lettering);
export function keptLettering(): Lettering | undefined {
  fromNumbering();
  return LETTERINGS.find((l) => l === kept(LETTERING));
}

// Kept before: which end column 1 was at, the board held with row a at the top. At the left end
// that is a board with a at the top. At the right end it is one with j at the top, now held the
// other way round: the edge they called the bottom one is at the top, and each pair of lines
// reads the other way.
const turned = (o: RailOrder): RailOrder => {
  const flip = (c: RailColours): RailColours => (c === 'red-blue' ? 'blue-red' : 'red-blue');
  return { top: flip(o.bottom), bottom: flip(o.top) };
};
function fromNumbering(): void {
  const was = kept(NUMBERING);
  if (was === null) return;
  keep(NUMBERING, null);
  if ((was !== 'left' && was !== 'right') || kept(LETTERING) !== null) return;
  keep(LETTERING, was === 'left' ? 'a-top' : 'j-top');
  const rails = RAIL_ORDERS.find((o) => railOrderId(o) === kept(RAILS));
  if (was === 'right' && rails) keepRails(turned(rails));
}

// The wires the student builds with: jumper wires unless they said flat ones. Kept like the rails.
export const keepWires = (wires: WireStyle): void => keep(WIRES, wires);
export const keptWires = (): WireStyle => (kept(WIRES) === 'flat' ? 'flat' : 'jumper');

export function forgetWork(): void {
  for (const key of [WORK, DRAWING, PHOTO, ANSWER, GIVEN, CONNECT]) keep(key, null);
}
