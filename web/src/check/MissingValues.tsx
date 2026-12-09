import { useEffect, useRef, useState } from 'react';
import type { Circuit } from '../../../core/src/circuit.ts';
import type { Issue } from '../../../core/src/validate.ts';
import { catalog } from '../data.ts';
import { valueProblem } from './AddPart.tsx';
import { EXAMPLE, kindInWords, USUAL } from './PartEditor.tsx';

interface Props {
  circuit: Circuit;
  issues: Issue[];
  // A value that can be used, for the part.
  onValue: (ref: string, value: string) => void;
  // The part whose value is being typed, to show it in the drawing and the photo; nothing when none is.
  onTyping: (ref: string | undefined) => void;
}

const VALUE_CODES = new Set(['MISSING_VALUE', 'BAD_VALUE']);

// Every part the schematic gives no value for, each with a field to type it in, so the student
// fills them in one after the other without going back through the parts. A part stays in the
// list once its value is in, so the fields don't move while the student types.
export function MissingValues({ circuit, issues, onValue, onTyping }: Props) {
  const wanted = issues.filter((i) => VALUE_CODES.has(i.code) && i.ref).map((i) => i.ref!);
  const [rows, setRows] = useState<string[]>(wanted);
  useEffect(() => {
    const more = wanted.filter((r) => !rows.includes(r));
    if (more.length) setRows([...rows, ...more]);
  }, [wanted.join()]);
  const shown = rows.filter((r) => circuit.parts.some((p) => p.ref === r));
  const fields = useRef(new Map<string, HTMLInputElement>());
  const open = shown.filter((r) => wanted.includes(r));
  if (shown.length === 0) return null;

  // The next part after this one that still has no value.
  const after = (ref: string) => {
    const at = shown.indexOf(ref);
    return [...shown.slice(at + 1), ...shown.slice(0, at)].find((r) => wanted.includes(r) && r !== ref);
  };
  const kinds = [...new Set(shown.map((r) => circuit.parts.find((p) => p.ref === r)!.kind))].filter((k) => USUAL[k]);

  return (
    <div className="values" role="group" aria-label="Values to type">
      <div className="values-head">
        {open.length === 0 ? (
          <strong>Every value is in.</strong>
        ) : (
          <>
            <strong>{open.length === 1 ? '1 part has no value' : `${open.length} parts have no value`}</strong>
            <span> on the schematic. Type the value of the part you have, then press Enter for the next one.</span>
          </>
        )}
      </div>
      {shown.map((ref) => (
        <ValueRow
          key={ref}
          circuit={circuit}
          partRef={ref}
          done={!wanted.includes(ref)}
          field={(el) => (el ? fields.current.set(ref, el) : fields.current.delete(ref))}
          onValue={(value) => onValue(ref, value)}
          onNext={() => {
            const next = after(ref);
            if (next) fields.current.get(next)?.focus();
            else fields.current.get(ref)?.blur();
          }}
          onTyping={onTyping}
        />
      ))}
      {kinds.map((k) => (
        <datalist key={k} id={`usual-${k}`}>
          {USUAL[k]!.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      ))}
    </div>
  );
}

interface RowProps {
  circuit: Circuit;
  partRef: string;
  done: boolean;
  field: (el: HTMLInputElement | null) => void;
  onValue: (value: string) => void;
  onNext: () => void;
  onTyping: (ref: string | undefined) => void;
}

function ValueRow({ circuit, partRef, done, field, onValue, onNext, onTyping }: RowProps) {
  const part = circuit.parts.find((p) => p.ref === partRef)!;
  const entry = part.part ? catalog.entry(part.part) : undefined;
  const [text, setText] = useState(part.value ?? '');
  const [error, setError] = useState('');
  // An undo puts the part's value back: the field shows it.
  useEffect(() => setText(part.value ?? ''), [part.value]);

  // Keeps what was typed if it can be used; says what is wrong if it can't.
  const keep = (): boolean => {
    const value = text.trim();
    if (value === (part.value ?? '')) return done;
    if (!value) return false;
    const problem = valueProblem(part.kind, value, entry);
    setError(problem ?? '');
    if (problem) return false;
    onValue(value);
    return true;
  };
  const id = `value-${partRef}`;
  return (
    <div className={done ? 'value-row done' : 'value-row'}>
      <label htmlFor={id}>
        <span className="mono">{partRef}</span> {kindInWords(entry?.family ?? part.kind)}
      </label>
      <input
        id={id}
        ref={field}
        className="mono"
        value={text}
        placeholder={EXAMPLE[part.kind] ?? '10k'}
        list={USUAL[part.kind] ? `usual-${part.kind}` : undefined}
        autoComplete="off"
        enterKeyHint="next"
        aria-invalid={!!error}
        onChange={(e) => {
          setText(e.target.value);
          setError('');
        }}
        onFocus={() => onTyping(partRef)}
        onBlur={() => {
          keep();
          onTyping(undefined);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && keep()) onNext();
          if (e.key === 'Escape') setText(part.value ?? '');
        }}
      />
      {done && (
        <svg className="value-tick" width="16" height="16" viewBox="0 0 16 16" aria-label="Value in" role="img">
          <path d="M3 8.5L6.5 12L13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
      {error && <div className="field-error">{error}</div>}
    </div>
  );
}
