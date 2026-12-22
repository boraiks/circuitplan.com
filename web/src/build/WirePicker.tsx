import type { WireStyle } from '../../../core/src/place.ts';

// Whether flat wires fit the circuit: still being worked out, yes, or no and why.
export type FlatChoice = { kind: 'checking' } | { kind: 'fits' } | { kind: 'no'; reason: string };

const CHOICES: { id: WireStyle; label: string; sub: string }[] = [
  { id: 'jumper', label: 'Jumper wires', sub: 'Bendy, with a pin at each end' },
  { id: 'flat', label: 'Flat wires', sub: 'Cut to length, lying on the board' },
];

// Jumper wires arch over the board; flat wires lie on it, which keeps a busy board easy to read.
// The board is laid out again for the wires the student has, all of one kind. Flat wires can be
// chosen only once they are known to fit, so a board never turns out not to take them later on.
export function WirePicker({ chosen, onChoose, flat }: { chosen: WireStyle; onChoose: (wires: WireStyle) => void; flat: FlatChoice }) {
  const sub = (c: (typeof CHOICES)[number]) => (c.id !== 'flat' || flat.kind === 'fits' ? c.sub : flat.kind === 'checking' ? 'Checking they fit…' : "Don't fit this circuit");
  return (
    <fieldset className="rails-pick wires-pick">
      <legend>Which wires will you use?</legend>
      <div className="edge-choice">
        {CHOICES.map((c) => (
          <button key={c.id} type="button" aria-pressed={chosen === c.id} disabled={c.id === 'flat' && flat.kind !== 'fits'} onClick={() => onChoose(c.id)}>
            <span className="wire-choice">
              {c.label}
              <small>{sub(c)}</small>
            </span>
          </button>
        ))}
      </div>
      {flat.kind === 'no' && (
        <p className="wires-note" role="status">
          {flat.reason}
        </p>
      )}
    </fieldset>
  );
}
