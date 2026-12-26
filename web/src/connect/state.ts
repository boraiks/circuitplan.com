// What the student has said on the Connect screen, and the wires it comes to. Every change goes through the
// same function in core with what was there before, so that no signal that is wired already moves. What else does is
// told once there is something built: until then the picture just changes.

import { OTHER_LABELS } from '../../../core/src/catalog.ts';
import type { Catalog } from '../../../core/src/catalog.ts';
import { connect, movedSince, POWER, rearrange } from '../../../core/src/connect.ts';
import type { ConnectAnswer, ConnectAsk, ConnectNotice, ConnectPart, ConnectQuestion, ConnectResult, Kept } from '../../../core/src/connect.ts';
import { isController } from '../../../core/src/boards.ts';

export interface Said {
  board?: string;
  parts: { part: string; ref: string }[];
  answers: Record<string, ConnectAnswer>;
  // The pins the student chose.
  pins: Record<string, string>;
  kept?: Kept;
  // What was opened in Build last: where its supply wires went, and what its rails carried. Only what differs from that
  // is told, so nothing is while parts are only picked. App.tsx says so (work.ts) each time Build opens.
  built?: Built;
  // The notices the student has closed. The build says all of them.
  closed?: string[];
}
export type Built = Pick<Kept, 'feeds' | 'rails'>;
export interface Connected {
  said: Said;
  result: ConnectResult;
}

// More than one breadboard could ever hold; a link can say anything.
export const MOST_PARTS = 24;

const named = (parts: readonly ConnectPart[], refs: string[]): Said['parts'] => parts.map((p, i) => ({ part: p.part, ref: refs[i] }));
const settle = (said: Omit<Said, 'parts'> & { parts: readonly ConnectPart[] }, catalog: Catalog, work = connect): Connected => {
  const result = work(said as ConnectAsk, catalog);
  const { built, closed, ...rest } = said;
  return { said: { ...rest, parts: named(said.parts, result.refs), kept: result.kept, ...(built ? { built } : {}), ...(closed?.length ? { closed } : {}) }, result };
};

// What this has to say to a student once it is in Build: where its supplies are now.
export const builtOf = ({ result }: Connected): Built => ({ feeds: result.kept.feeds ?? {}, rails: result.rails ?? {} });
// What a student who built it as it was then has to move first, and what of that is not closed yet.
export const movedIn = ({ said, result }: Connected, catalog: Catalog): ConnectNotice[] => movedSince(said.built, result, catalog);
const keyOf = (n: ConnectNotice): string => `${n.about} ${n.to}`;
export const openNotices = (now: Connected, catalog: Catalog): ConnectNotice[] => movedIn(now, catalog).filter((n) => !now.said.closed?.includes(keyOf(n)));
export const closeNotices = (now: Connected, catalog: Catalog): Connected => ({ ...now, said: { ...now.said, closed: movedIn(now, catalog).map(keyOf) } });

export const nothing = (catalog: Catalog): Connected => settle({ parts: [], answers: {}, pins: {} }, catalog);

export const addParts = ({ said }: Connected, ids: string[], catalog: Catalog): Connected =>
  settle({ ...said, parts: [...said.parts, ...ids.filter((id) => catalog.entry(id)?.module).map((part) => ({ part }))].slice(0, MOST_PARTS) }, catalog);

const without = <T>(all: Record<string, T>, gone: (key: string) => boolean): Record<string, T> => Object.fromEntries(Object.entries(all).filter(([k]) => !gone(k)));
export function removePart({ said }: Connected, ref: string, catalog: Catalog): Connected {
  const its = (key: string) => key === ref || key.startsWith(`${ref}.`) || key === `${ref} own`;
  // Its name may be the next part's, which starts anew.
  const kept = said.kept && { ...said.kept, pins: without(said.kept.pins, its), volts: without(said.kept.volts, its), feeds: without(said.kept.feeds ?? {}, its) };
  const built = said.built && { ...said.built, feeds: without(said.built.feeds ?? {}, its) };
  return settle({ ...said, parts: said.parts.filter((p) => p.ref !== ref), answers: without(said.answers, its), pins: without(said.pins, its), kept, built }, catalog);
}

// Another board has other pins, so its wires are worked out anew.
export const pickBoard = ({ said }: Connected, board: string | undefined, catalog: Catalog): Connected =>
  settle(board === said.board ? said : { ...said, board, pins: {}, kept: undefined, built: undefined, closed: undefined }, catalog);

// The labels on a board or where its jumpers are; without labels it is asked again.
export function answer({ said }: Connected, ref: string, given: ConnectAnswer, catalog: Catalog): Connected {
  const was = said.answers[ref] ?? {};
  const next: ConnectAnswer = { ...was, ...given, ...(given.jumpers ? { jumpers: { ...was.jumpers, ...given.jumpers } } : {}) };
  return settle({ ...said, answers: { ...said.answers, [ref]: next } }, catalog);
}

// Its labels are asked again. What it runs from has a question of its own, which stays as it was answered.
export function askAgain({ said }: Connected, ref: string, catalog: Catalog): Connected {
  const { [ref]: was, ...answers } = said.answers;
  const power = was?.jumpers?.[POWER];
  return settle({ ...said, answers: { ...answers, ...(power ? { [ref]: { jumpers: { [POWER]: power } } } : {}) } }, catalog);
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
    const built = s.built && typeof s.built === 'object' ? { built: s.built, ...(Array.isArray(s.closed) ? { closed: s.closed } : {}) } : {};
    return settle({ board, parts, answers: s.answers ?? {}, pins: s.pins ?? {}, kept: s.kept, ...built }, catalog);
  } catch {
    return empty;
  }
}

// From a link: with a board it is all there is, without one its modules are added to what there was.
export function fromLink(now: Connected, have: string[], catalog: Catalog): Connected {
  const board = have.find((id) => isController(catalog.entry(id)));
  return addParts(board ? pickBoard(nothing(catalog), board, catalog) : now, have, catalog);
}

// The questions the build waits for: not one that has wires without an answer, or where the labels are others.
export const waitedFor = (questions: readonly ConnectQuestion[]): ConnectQuestion[] => questions.filter((q) => ('jumper' in q ? !q.optional : !q.other));

export const isOther = (said: Said, ref: string): boolean => said.answers[ref]?.labels === OTHER_LABELS;
