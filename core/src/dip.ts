// Where each pin of a DIP chip sits once it is on the breadboard.
//
// Datasheets draw DIP pinouts as a top view with the notch at the top: pin 1 top-left,
// numbers running down the left side and back up the right side (counterclockwise).
// On the breadboard the chip straddles the center channel with the notch facing left.
// Turning the top view a quarter turn counterclockwise gives:
//   bottom row: pins 1 .. N/2, left to right
//   top row:    pins N/2+1 .. N, right to left
// so pin N always sits directly above pin 1.
//
// This is the only place that turns a pin number into a position. Every placement
// goes through it, and its tests pin the rule down so it can't be mirrored by accident.

export interface DipPinPosition {
  row: 'bottom' | 'top';
  // 0 is the column at the notch end (left), N/2 - 1 the far end.
  column: number;
}

export function dipPinPosition(pin: number, pinCount: number): DipPinPosition {
  if (!Number.isInteger(pinCount) || pinCount < 4 || pinCount % 2 !== 0) {
    throw new RangeError(`A DIP needs an even pin count of at least 4, got ${pinCount}`);
  }
  if (!Number.isInteger(pin) || pin < 1 || pin > pinCount) {
    throw new RangeError(`Pin ${pin} does not exist on a ${pinCount}-pin DIP`);
  }
  const half = pinCount / 2;
  return pin <= half ? { row: 'bottom', column: pin - 1 } : { row: 'top', column: pinCount - pin };
}
