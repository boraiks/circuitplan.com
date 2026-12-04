// A photo the student chose to give, to make reading better (server/keep.ts). It goes off in the
// background: the student never waits for it, and it is no matter if it doesn't arrive.

import type { Circuit } from '../../../core/src/circuit.ts';
import type { KeepAnswer, KeepCircuit } from '../../../server/protocol.ts';
import { keepGiven, keptGiven } from '../work.ts';
import type { PreparedImage } from './image.ts';

const API = '/api/keep';

async function send(body: Blob | KeepCircuit): Promise<string | undefined> {
  try {
    const response = await fetch(API, {
      method: 'POST',
      headers: { 'content-type': body instanceof Blob ? 'image/jpeg' : 'application/json' },
      body: body instanceof Blob ? body : JSON.stringify(body),
    });
    const answer: KeepAnswer = await response.json();
    return answer.kept ? answer.name : undefined;
  } catch {
    return undefined;
  }
}

// The photo, and what was read from it. One that couldn't be read is worth as much.
export async function givePhoto(photo: PreparedImage, read: Circuit | undefined): Promise<void> {
  const name = await send(photo.blob);
  keepGiven(name ?? null);
  if (name && read) await send({ name, at: 'read', circuit: read });
}

// What the student built from it after checking.
export function giveBuilt(circuit: Circuit): void {
  const name = keptGiven();
  if (!name) return;
  keepGiven(null);
  void send({ name, at: 'built', circuit });
}
