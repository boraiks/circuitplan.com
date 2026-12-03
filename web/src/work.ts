// What the student is working on, kept for as long as the tab is open. A refresh loses nothing,
// and neither does a phone that drops the page while the student is in their AI chat. It stays
// in this browser and is gone when the tab is closed: lab computers are shared.

import { CIRCUIT_FORMAT } from '../../core/src/circuit.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { validateCircuit } from '../../core/src/validate.ts';
import { catalog } from './data.ts';
import type { PreparedImage } from './read/image.ts';

export interface Work {
  circuit: Circuit;
  // It went through the Check screen, so it may be built.
  passed: boolean;
  // What the reading step had to say, and whether the circuit came from the demo reader.
  reading: { notes: string[]; demo: boolean } | null;
}

const WORK = 'circuitplan:work';
const PHOTO = 'circuitplan:photo';
const ANSWER = 'circuitplan:answer';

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

export function keptWork(): Work | null {
  const work = kept(WORK) as Work | null;
  if (work?.circuit?.format !== CIRCUIT_FORMAT) return null;
  try {
    // It may be from before an update of the site.
    const sound = validateCircuit(work.circuit, catalog).length === 0 && !work.circuit.doubts?.length;
    return { circuit: work.circuit, passed: work.passed && sound, reading: work.reading ?? null };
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

export function forgetWork(): void {
  for (const key of [WORK, PHOTO, ANSWER]) keep(key, null);
}
