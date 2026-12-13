// The parts that most first circuits are made of: an LED and its resistor, capacitors, a button, a
// knob, a transistor and a 555. They come first in the list to add a part from, one tap away.

export const MOST_USED: { id: string; label: string }[] = [
  { id: 'resistor', label: 'Resistor' },
  { id: 'led', label: 'LED' },
  { id: 'capacitor', label: 'Capacitor' },
  { id: 'capacitor-polarized', label: 'Electrolytic' },
  { id: 'B3F-1000', label: 'Push button' },
  { id: '3296W', label: 'Potentiometer' },
  { id: '2N3904', label: 'NPN transistor' },
  { id: 'NE555P', label: '555 timer' },
];

// Those of them that are in the list, in this order, with their short names.
export const mostUsed = <T extends { id: string; label: string }>(items: T[]): T[] =>
  MOST_USED.flatMap(({ id, label }) => {
    const item = items.find((i) => i.id === id);
    return item ? [{ ...item, label }] : [];
  });
