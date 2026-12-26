// Hands the pictures that were drawn ahead (web/stills.ts) to those who show them. Apart from both, as only Vite
// knows where they are.

import { giveAbove } from '../connect/above.ts';
import { giveStills } from './pictures.ts';
import stills from 'virtual:stills';

giveStills(stills.small);
giveAbove(stills.above);
