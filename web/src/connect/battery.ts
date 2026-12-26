// A battery in its holder, as it lies beside the breadboard in the build.

import type { BesidePack } from '../../../core/src/packages.ts';
import { holderEntry } from '../../../core/src/table.ts';
import type { Pictured } from '../parts/pictures.ts';

export const batteryOf = (value: string): Pictured => ({ id: `battery ${value}`, model: { type: 'board', pack: holderEntry({ ref: 'BT1', kind: 'battery', value }).package as BesidePack, names: ['+', '-'], cells: true } });
// Those the Connect screen gives most: what motors, servos and strips of LEDs run from.
export const BATTERIES = ['4.5V', '6V', '7.4V', '9V'];
