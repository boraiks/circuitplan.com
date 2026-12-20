// What the student is working on, kept for as long as the tab is open. A refresh loses nothing,
// and neither does a phone that drops the page while the student is in their AI chat. It stays
// in this browser and is gone when the tab is closed: lab computers are shared.

import { LETTERINGS, RAIL_ORDERS, railOrderId } from '../../core/src/board.ts';
import type { Lettering, RailColours, RailOrder } from '../../core/src/board.ts';
import { CIRCUIT_FORMAT } from '../../core/src/circuit.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import type { FileKind } from '../../core/src/import.ts';
import type { WireStyle } from '../../core/src/place.ts';
import type { Catalog } from '../../core/src/catalog.ts';
import { supplyIssues, validateCircuit } from '../../core/src/validate.ts';
import type { PreparedImage } from './read/image.ts';

// What the student came for: to build the circuit on a breadboard, or only to have the schematic
// checked for mistakes.
export type Goal = 'build' | 'check';

export interface Work {
  circuit: Circuit;
  // It went through the Check screen, so it may be built.
  passed: boolean;
  // What the reading step had to say, and whether the circuit came from the demo reader, from
  // someone else's link, from an LTspice, KiCad or netlist file, or is drawn by the student.
  // Nothing for one of our own. Left: what a file had that couldn't be brought in, until the
  // student has added it or chosen to build without it.
  reading: { notes: string[]; demo: boolean; shared?: boolean; drawn?: boolean; file?: FileKind; left?: string[] } | null;
  // The parts found the same as on the student's schematic, and what they were joined to then.
  same?: Record<string, string>;
  // Kept from before there was a goal: to build.
  goal?: Goal;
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
// The goal the next circuit opened gets: from the page it is opened from, kept for a photo still
// on its way to being read.
const NEXT_GOAL = 'circuitplan:goal';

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

// Whether the tab keeps a circuit at all, before the catalog to check it with has loaded.
export const workKept = (): boolean => (kept(WORK) as Work | null)?.circuit?.format === CIRCUIT_FORMAT;

export function keptWork(catalog: Catalog): Work | null {
  const work = kept(WORK) as Work | null;
  if (work?.circuit?.format !== CIRCUIT_FORMAT) return null;
  try {
    // It may be from before an update of the site.
    const sound = validateCircuit(work.circuit, catalog).length === 0 && supplyIssues(work.circuit, catalog).length === 0 && !work.circuit.doubts?.length;
    return { circuit: work.circuit, passed: work.passed && sound, reading: work.reading ?? null, same: work.same ?? {}, goal: work.goal === 'check' ? 'check' : 'build' };
  } catch {
    return null;
  }
}

export const keepNextGoal = (goal: Goal): void => keep(NEXT_GOAL, goal === 'check' ? goal : null);
export const keptNextGoal = (): Goal => (kept(NEXT_GOAL) === 'check' ? 'check' : 'build');

// The drawing stays when another circuit is opened.
export const keepDrawing = (circuit: Circuit): void => keep(DRAWING, circuit);

export function keptDrawing(catalog: Catalog): Circuit | null {
  const circuit = kept(DRAWING) as Circuit | null;
  if (circuit?.format !== CIRCUIT_FORMAT) return null;
  try {
    validateCircuit(circuit, catalog);
    return circuit;
  } catch {
    return null;
  }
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
  for (const key of [WORK, DRAWING, PHOTO, ANSWER, GIVEN, NEXT_GOAL]) keep(key, null);
}
