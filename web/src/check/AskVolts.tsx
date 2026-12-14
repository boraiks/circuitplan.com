import { useState } from 'react';
import { bareSide } from '../../../core/src/compare.ts';
import { voltsName } from '../../../core/src/edit.ts';
import { isVoltRange } from '../../../core/src/naming.ts';
import { parseVolts } from './value.ts';

const USUAL = [5, 9, 12];

interface Props {
  // The name printed at the wire: VCC, or +6V...+12V.
  name: string;
  onVolts: (volts: number) => void;
  onLeave: () => void;
}

// A supply the schematic gives no voltage, or a range: the student gives the one they use.
export function AskVolts({ name, onVolts, onLeave }: Props) {
  const [text, setText] = useState<string>();
  const [wrong, setWrong] = useState(false);
  const range = isVoltRange(name);
  const sign = bareSide(name) === 'minus' ? -1 : 1;
  const ends = range ? [...name.matchAll(/\d+(?:[.,]\d+)?/g)].slice(0, 2).map((m) => Number(m[0].replace(',', '.'))) : USUAL;
  const done = () => {
    const volts = parseVolts(text ?? '');
    if (!volts) return setWrong(true);
    // A voltage typed for a minus wire without its sign is meant as minus.
    onVolts(sign < 0 ? -Math.abs(volts) : volts);
  };
  return (
    <div className="doubt" role="alert">
      <div>
        <strong>{`Which voltage is ${name}?`}</strong>
        <div>{range ? 'Your schematic gives a range.' : 'Your schematic gives none.'} Pick the one you use.</div>
      </div>
      <div className="doubt-actions">
        {ends.map((v) => (
          <button key={v} className="btn" style={{ whiteSpace: 'nowrap' }} onClick={() => onVolts(sign * v)}>
            {voltsName(sign * v)}
          </button>
        ))}
        <button className="btn" aria-pressed={text !== undefined} onClick={() => setText(text === undefined ? '' : undefined)}>
          Other
        </button>
        <button className="btn" onClick={onLeave}>
          None
        </button>
      </div>
      {text !== undefined && (
        <form
          className="editor-row"
          onSubmit={(e) => {
            e.preventDefault();
            done();
          }}
        >
          <input
            className="mono"
            value={text}
            placeholder={sign < 0 ? '-15 V' : '15 V'}
            aria-label={`Voltage of ${name}`}
            autoFocus
            autoComplete="off"
            enterKeyHint="done"
            onChange={(e) => {
              setText(e.target.value);
              setWrong(false);
            }}
          />
          <button className="btn" style={{ flex: 'none' }}>OK</button>
        </form>
      )}
      {wrong && <div className="field-error">Enter a voltage like 5, 9 or -12.</div>}
    </div>
  );
}
