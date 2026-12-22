// What the card at the bottom of a phone says about what the checks found: the list itself is under
// that card, or further down the page. A few words, how many there are; and once the student is asked
// to press the build button a second time, the danger itself.

export interface Found {
  // The dangers in the order they are listed, as the list says them.
  dangers: string[];
  warnings: number;
  // What stops the build: a value that is missing, a leg with no wire.
  issues: number;
  // The build button now asks to build it anyway.
  armed?: boolean;
}

export interface Says {
  // Nothing found: only this is ever "Ready to build."
  tone: 'ready' | 'warning' | 'danger' | 'problem';
  line: string;
  // The line is a danger's own sentence, and how many more there are.
  full?: true;
  more?: string;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function cardSays({ dangers, warnings, issues, armed }: Found): Says {
  if (issues && dangers.length) return { tone: 'danger', line: `${count(dangers.length, 'danger', 'dangers')}, ${count(issues, 'problem', 'problems')} to fix` };
  if (issues) return { tone: 'problem', line: `Fix ${count(issues, 'problem', 'problems')}, then build it.` };
  if (armed && dangers.length) return { tone: 'danger', full: true, line: `Danger: ${shortly(dangers[0])}`, ...(dangers.length > 1 ? { more: `And ${count(dangers.length - 1, 'more danger', 'more dangers')}.` } : {}) };
  const said = [...(dangers.length ? [count(dangers.length, 'danger', 'dangers')] : []), ...(warnings ? [count(warnings, 'thing to check', 'things to check')] : [])];
  return said.length ? { tone: dangers.length ? 'danger' : 'warning', line: said.join(', ') } : { tone: 'ready', line: 'Ready to build.' };
}

// A danger as the list says it. None the checks say is longer than this (core/test/messages.test.ts);
// one that was would be cut after its first sentence, so that the card never covers the drawing.
const SHORT = 90;
export function shortly(message: string): string {
  if (message.length <= SHORT) return message;
  return /^.+?[.!?](?=\s+[A-Z])/.exec(message)?.[0] ?? message;
}
