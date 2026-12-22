// What the card on the Check screen says about what the checks found. A few words, how many there are.
// On a phone the card is fixed at the bottom and the list may be under it, or further down the page: once
// the student is asked to press the build button a second time, the card there says the danger itself.
// Where the card is in the panel, the list is right below it and it goes on saying how many; which of
// the two is shown is up to the styles that fix the card (.says-full in styles.css).
//
// And when any of it is said at all: saidNow.

import type { CheckResult } from '../../../core/src/checks.ts';

export interface Found {
  // The dangers in the order they are listed, as the list says them.
  dangers: string[];
  warnings: number;
  // What stops the build: a value that is missing, a leg with no wire.
  issues: number;
  // The build button now asks to build it anyway.
  armed?: boolean;
  // What the checks could not look at.
  unchecked?: number;
}

export interface Says {
  // clear: nothing found, and nothing that could not be checked. Only this is said with no list to open.
  tone: 'clear' | 'unchecked' | 'warning' | 'danger' | 'problem';
  // How many there are.
  line: string;
  // The first danger's own sentence, and how many more there are, for the card that is fixed.
  full?: string;
}

// What each line of the list is called, wherever it is listed.
export const CALLED: Record<CheckResult['severity'] | 'unchecked', string> = { danger: 'Danger', warning: 'Check', unchecked: 'Not checked' };

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function cardSays({ dangers, warnings, issues, armed, unchecked }: Found): Says {
  if (issues && dangers.length) return { tone: 'danger', line: `${count(dangers.length, 'danger', 'dangers')}, ${count(issues, 'problem', 'problems')} to fix` };
  if (issues) return { tone: 'problem', line: `Fix ${count(issues, 'problem', 'problems')}, then build it.` };
  const said = [...(dangers.length ? [count(dangers.length, 'danger', 'dangers')] : []), ...(warnings ? [count(warnings, 'thing to check', 'things to check')] : [])];
  if (!said.length) return unchecked ? { tone: 'unchecked', line: 'Not all of it was checked.' } : { tone: 'clear', line: 'No mistakes found.' };
  const more = dangers.length > 1 ? ` And ${count(dangers.length - 1, 'more danger', 'more dangers')}.` : '';
  return { tone: dangers.length ? 'danger' : 'warning', line: said.join(', '), ...(armed && dangers.length ? { full: `Danger: ${shortly(dangers[0])}${more}` } : {}) };
}

// Whether there is a schematic to compare the parts with, one by one. There is none for one of our own
// circuits, nor for one someone else sent: those open on the last card, with all there is to say.
export const toCompare = ({ example, shared }: { example?: boolean; shared?: boolean }): boolean => !example && !shared;

export interface Everything<C, I, U> {
  checks: C[];
  issues: I[];
  unchecked: U[];
  // How many questions about the reading are open, and how many parts of a file were left out.
  questions: number;
  leftOut: number;
  // Every part is checked, or the rest are skipped, or there is nothing to compare them with.
  end: boolean;
}

// Whether the reading is settled: no question about it is open, and no part of the file is missing. A link
// keeps neither, so whoever opened it would take the circuit as it is: only a settled one is shared.
export const settled = ({ questions, leftOut }: { questions: number; leftOut: number }): boolean => questions === 0 && leftOut === 0;

// What is said now of all there is. While the reading itself is still asked about, nothing: a danger may
// rest on the very wire the question is about, and nobody builds before it is answered. From the first
// part's card on, everything the checks found. What stops the build, and what could not be checked, waits
// for the end. A part that stops the build is not said to be unchecked as well; and that the circuit as a
// whole is, which may only be a battery's missing voltage, once nothing stops it.
export function saidNow<C, I extends { ref?: string }, U extends { ref?: string }>({ checks, issues, unchecked, questions, leftOut, end }: Everything<C, I, U>): { checks: C[]; issues: I[]; unchecked: U[] } {
  if (!settled({ questions, leftOut })) return { checks: [], issues: [], unchecked: [] };
  if (!end) return { checks, issues: [], unchecked: [] };
  return { checks, issues, unchecked: unchecked.filter((u) => (u.ref ? !issues.some((i) => i.ref === u.ref) : !issues.length)) };
}

// What the Draw screen says under its last line, once no leg is left without a wire.
export const wholeSays = (powered: boolean): string => (powered ? 'Every part has its wires, and it has power.' : 'Every part has its wires.');

// The parts the list is about, for the marks on the drawing: a danger wins over something to check.
export function flaggedBy(checks: Pick<CheckResult, 'severity' | 'refs'>[]): Record<string, CheckResult['severity']> {
  const out: Record<string, CheckResult['severity']> = {};
  for (const x of checks) for (const r of x.refs) if (out[r] !== 'danger') out[r] = x.severity;
  return out;
}

// A danger as the list says it. None the checks say is longer than this (core/test/messages.test.ts);
// one that was would be cut after its first sentence, so that the card never covers the drawing.
const SHORT = 90;
export function shortly(message: string): string {
  if (message.length <= SHORT) return message;
  return /^.+?[.!?](?=\s+[A-Z])/.exec(message)?.[0] ?? message;
}
