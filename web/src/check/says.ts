// What the card on the Check screen says about what the checks found. A few words, how many there are.
// On a phone the card is fixed at the bottom and the list may be under it, or further down the page: once
// the student is asked to press the build button a second time, the card there says the danger itself.
// Where the card is in the panel, the list is right below it and it goes on saying how many; which of
// the two is shown is up to the styles that fix the card (.says-full in styles.css).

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
  // How many there are.
  line: string;
  // The first danger's own sentence, and how many more there are, for the card that is fixed.
  full?: string;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function cardSays({ dangers, warnings, issues, armed }: Found): Says {
  if (issues && dangers.length) return { tone: 'danger', line: `${count(dangers.length, 'danger', 'dangers')}, ${count(issues, 'problem', 'problems')} to fix` };
  if (issues) return { tone: 'problem', line: `Fix ${count(issues, 'problem', 'problems')}, then build it.` };
  const said = [...(dangers.length ? [count(dangers.length, 'danger', 'dangers')] : []), ...(warnings ? [count(warnings, 'thing to check', 'things to check')] : [])];
  if (!said.length) return { tone: 'ready', line: 'Ready to build.' };
  const more = dangers.length > 1 ? ` And ${count(dangers.length - 1, 'more danger', 'more dangers')}.` : '';
  return { tone: dangers.length ? 'danger' : 'warning', line: said.join(', '), ...(armed && dangers.length ? { full: `Danger: ${shortly(dangers[0])}${more}` } : {}) };
}

// A danger as the list says it. None the checks say is longer than this (core/test/messages.test.ts);
// one that was would be cut after its first sentence, so that the card never covers the drawing.
const SHORT = 90;
export function shortly(message: string): string {
  if (message.length <= SHORT) return message;
  return /^.+?[.!?](?=\s+[A-Z])/.exec(message)?.[0] ?? message;
}
