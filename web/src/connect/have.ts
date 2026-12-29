// What a student can say they have: the boards and the modules of the parts page, in the light groups they
// are picked from.

import { canWire } from '../../../core/src/catalog.ts';
import { byName } from '../parts/library.ts';
import type { LibraryItem } from '../parts/library.ts';

export type Kind = 'Sensors' | 'Displays' | 'Motors' | 'Others';
export const KINDS: readonly Kind[] = ['Sensors', 'Displays', 'Motors', 'Others'];

// The ones most kits have come first, the others by name.
const FIRST = ['ARDUINO-UNO', 'ARDUINO-NANO', 'HC-SR04', 'DHT11', 'HC-SR501', 'KY-026', 'KY-037', 'SOIL-MOISTURE', 'FC-51', 'OLED-SSD1306', 'LCD1602-I2C', 'TM1637', 'SG90', 'L9110S', 'L298N', 'TT-MOTOR', 'HC-05', 'KY-023', 'KY-040'];
const order = (i: LibraryItem): number => (FIRST.indexOf(i.id) + 1 || FIRST.length + 1);
const inOrder = (items: LibraryItem[]): LibraryItem[] => [...items].sort((a, b) => order(a) - order(b) || byName(a.name, b.name));

export const boardsIn = (library: LibraryItem[]): LibraryItem[] => inOrder(library.filter((i) => i.chip?.family === 'controller' && i.chip.connect));
export const modulesIn = (library: LibraryItem[]): LibraryItem[] => inOrder(library.filter((i) => i.chip?.module));

// Those Connect can pick the pins for: only they are offered.
export const offeredIn = (library: LibraryItem[]): LibraryItem[] => modulesIn(library).filter((i) => canWire(i.chip!));

// A motor, or what drives one: it has wires of its own, a plug, or places for those. A sensor on a cable is none.
export function kindOf({ chip }: LibraryItem): Kind {
  const moves = (chip!.module!.wires && chip!.pins.every((p) => p.type !== 'output')) || chip!.pins.some((p) => p.end === 'plug' || p.end === 'socket' || p.end === 'column' || (p.end === 'screw' && p.type === 'output'));
  if (moves) return 'Motors';
  if (/\b(display|LCD)\b/i.test(chip!.description)) return 'Displays';
  return /sensor|gyroscope|distance/i.test(chip!.description) ? 'Sensors' : 'Others';
}
