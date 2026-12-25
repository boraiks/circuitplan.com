// What the student has said on the Connect screen, and the wires it comes to. Every change goes through the
// same function in core with what was there before, so that nothing that is wired already moves.

import { OTHER_LABELS } from '../../../core/src/catalog.ts';
import type { Catalog } from '../../../core/src/catalog.ts';
import { connect, rearrange } from '../../../core/src/connect.ts';
import type { ConnectAnswer, ConnectAsk, ConnectPart, ConnectResult, Kept } from '../../../core/src/connect.ts';
import { isController } from '../../../core/src/boards.ts';

export interface Said {
  board?: string;
  parts: { part: string; ref: string }[];
  answers: Record<string, ConnectAnswer>;
  // The pins the student chose.
  pins: Record<string, string>;
  kept?: Kept;
}
export interface Connected {
  said: Said;
  result: ConnectResult;
}

// More than one breadboard could ever hold; a link can say anything.
export const MOST_PARTS = 24;

const named = (parts: readonly ConnectPart[], refs: string[]): Said['parts'] => parts.map((p, i) => ({ part: p.part, ref: refs[i] }));
const settle = (said: Omit<Said, 'parts'> & { parts: readonly ConnectPart[] }, catalog: Catalog, work = connect): Connected => {
  const result = work(said as ConnectAsk, catalog);
  return { said: { ...said, parts: named(said.parts, result.refs), kept: result.kept }, result };
};

export const nothing = (catalog: Catalog): Connected => settle({ parts: [], answers: {}, pins: {} }, catalog);

export const addParts = ({ said }: Connected, ids: string[], catalog: Catalog): Connected =>
  settle({ ...said, parts: [...said.parts, ...ids.filter((id) => catalog.entry(id)?.module).map((part) => ({ part }))].slice(0, MOST_PARTS) }, catalog);

const without = <T>(all: Record<string, T>, gone: (key: string) => boolean): Record<string, T> => Object.fromEntries(Object.entries(all).filter(([k]) => !gone(k)));
export function removePart({ said }: Connected, ref: string, catalog: Catalog): Connected {
  const its = (key: string) => key === ref || key.startsWith(`${ref}.`) || key === `${ref} own`;
  // Its name may be the next part's, which starts anew.
  const kept = said.kept && { pins: without(said.kept.pins, its), volts: without(said.kept.volts, its) };
  return settle({ ...said, parts: said.parts.filter((p) => p.ref !== ref), answers: without(said.answers, its), pins: without(said.pins, its), kept }, catalog);
}

// Another board has other pins, so its wires are worked out anew.
export const pickBoard = ({ said }: Connected, board: string | undefined, catalog: Catalog): Connected =>
  settle(board === said.board ? said : { ...said, board, pins: {}, kept: undefined }, catalog);

// The labels on a board or where its jumpers are; without labels it is asked again.
export function answer({ said }: Connected, ref: string, given: ConnectAnswer, catalog: Catalog): Connected {
  const was = said.answers[ref] ?? {};
  const next: ConnectAnswer = { ...was, ...given, ...(given.jumpers ? { jumpers: { ...was.jumpers, ...given.jumpers } } : {}) };
  return settle({ ...said, answers: { ...said.answers, [ref]: next } }, catalog);
}

export const movePin = ({ said }: Connected, signal: string, pin: string, catalog: Catalog): Connected => settle({ ...said, pins: { ...said.pins, [signal]: pin } }, catalog);
export const moveWires = ({ said }: Connected, catalog: Catalog): Connected => settle(said, catalog, rearrange);

// What the tab kept, or what a link says: only what the catalog has now, and in the shape it should be.
export function reopened(kept: unknown, catalog: Catalog): Connected {
  const empty = nothing(catalog);
  try {
    const s = kept as Partial<Said> | null;
    if (!s || !Array.isArray(s.parts)) return empty;
    const board = isController(catalog.entry(s.board ?? '')) ? s.board : undefined;
    const parts = s.parts.filter((p) => catalog.entry(p.part)?.module).slice(0, MOST_PARTS);
    return settle({ board, parts, answers: s.answers ?? {}, pins: s.pins ?? {}, kept: s.kept }, catalog);
  } catch {
    return empty;
  }
}

// From a link: with a board it is all there is, without one its modules are added to what there was.
export function fromLink(now: Connected, have: string[], catalog: Catalog): Connected {
  const board = have.find((id) => isController(catalog.entry(id)));
  return addParts(board ? pickBoard(nothing(catalog), board, catalog) : now, have, catalog);
}

export const isOther = (said: Said, ref: string): boolean => said.answers[ref]?.labels === OTHER_LABELS;
