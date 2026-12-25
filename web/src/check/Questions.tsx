import { useEffect, useRef, useState } from 'react';
import type { JumperAsk } from '../../../core/src/ask-jumpers.ts';
import type { Names } from '../../../core/src/called.ts';
import { besidesAsked, labelsAsked } from '../../../core/src/ask-labels.ts';
import type { LabelsAsk } from '../../../core/src/ask-labels.ts';
import type { PowerChoice } from '../../../core/src/ask-power.ts';
import { OTHER_LABELS } from '../../../core/src/catalog.ts';
import { bareSide } from '../../../core/src/compare.ts';
import { voltsName } from '../../../core/src/edit.ts';
import { isVoltRange, listed } from '../../../core/src/naming.ts';
import { describeChoice } from '../../../core/src/stand-in.ts';
import type { Missing } from '../../../core/src/stand-in.ts';
import { countOf, noNumber, powerLabel, powerLine } from './asks.ts';
import type { Question } from './asks.ts';
import { parsePower, parseVolts } from './value.ts';

const USUAL_VOLTS = [5, 9, 12];

interface Props {
  question: Question;
  // What the parts are called.
  names: Names;
  // How many were answered on this screen, and how many are left with this one.
  answered: number;
  left: number;
  // "C1 leg 2", "U1 RESET".
  pinLabel: (pin: string) => string;
  // A doubt about a wire kept or not; a part turned round or not, or the legs picked.
  onDoubt: (index: number, keep: boolean, pick?: number) => void;
  onPart: (m: Missing, id: string) => void;
  onNear: (take: boolean) => void;
  onVolts: (volts?: number) => void;
  // What the chips run from, or nothing where the student isn't sure.
  onPower: (choice?: PowerChoice) => void;
  // The wire that is ground, by a pin on it; one to pick in the drawing; or nothing.
  onGround: (pick: { pin: string } | 'drawing' | undefined) => void;
  // The labels on a module's board: a set by its id, other ones, or nothing, to be asked again. And on
  // from what is said of other ones.
  onLabels: (id?: string) => void;
  onOther: () => void;
  // Where a jumper on a module is.
  onJumper: (place: string) => void;
}

// Which labels are on a module's board, on the screen to draw on: the same card, once the drawing is
// whole. With other labels it stays, as there is nothing else to do.
export function LabelsCard({ ask, onLabels }: { ask: LabelsAsk; onLabels: (id?: string) => void }) {
  return (
    <div className="ask asks" role="group" aria-label={ask.colours ? 'The colours of its wires' : 'The labels on your board'}>
      <div className="ask-head">
        <span>{`${ask.ref} (${ask.name})`}</span>
      </div>
      <div className="asks-line" aria-live="polite">
        {labelsAsked(ask)}
        {!ask.other && <span className="asks-more">{besidesAsked(ask)}</span>}
      </div>
      <div className="asks-pills">
        {ask.other ? (
          <button onClick={() => onLabels(undefined)}>Back</button>
        ) : (
          <>
            {ask.sets.map((s) => (
              <button key={s.id} onClick={() => onLabels(s.id)}>
                {s.labels}
              </button>
            ))}
            <button onClick={() => onLabels(OTHER_LABELS)}>Other</button>
          </>
        )}
      </div>
    </div>
  );
}

// Where a jumper on a module is, on the screen to draw on.
export function JumperCard({ ask, onJumper }: { ask: JumperAsk; onJumper: (place: string) => void }) {
  return (
    <div className="ask asks" role="group" aria-label="A jumper on your board">
      <div className="ask-head">
        <span>{`${ask.ref} (${ask.name})`}</span>
      </div>
      <div className="asks-line" aria-live="polite">
        {ask.ask}
      </div>
      <div className="asks-pills">
        {ask.places.map((x) => (
          <button key={x.id} onClick={() => onJumper(x.id)}>
            {x.says}
          </button>
        ))}
      </div>
    </div>
  );
}

// The questions about the reading that the parts' own cards don't cover, one at a time: one short
// line about the schematic and the answers as small buttons.
export function Questions({ question: q, names, answered, left, pinLabel, onDoubt, onPart, onNear, onVolts, onPower, onGround, onLabels, onOther, onJumper }: Props) {
  const { at, total } = countOf(answered, left);
  const box = useRef<HTMLDivElement>(null);
  // Answered from the keyboard, the next question's first answer takes the focus.
  const keyed = useRef(false);
  const [typing, setTyping] = useState<string>();
  const [wrong, setWrong] = useState(false);
  // The voltage typed for an op-amp, while it is asked whether it runs from ground or minus as well.
  const [typed, setTyped] = useState<number>();
  useEffect(() => {
    setTyping(undefined);
    setWrong(false);
    setTyped(undefined);
    if (keyed.current) box.current?.querySelector<HTMLButtonElement>('.asks-pills button')?.focus();
    keyed.current = false;
  }, [q.key, q.kind === 'labels' && q.labels.other]);
  const answer = (e: React.MouseEvent, then: () => void) => {
    keyed.current = e.detail === 0;
    then();
  };
  const pill = (label: string, then: () => void, title?: string, pressed?: boolean) => (
    <button key={label} title={title} aria-pressed={pressed} onClick={(e) => answer(e, then)}>
      {label}
    </button>
  );

  const whose = ({ ref, name }: { ref: string; name: string }) => (names.on ? names.of(ref) : `${ref} (${name})`);
  let line: string;
  let pills: React.ReactNode[];
  if (q.kind === 'part') {
    const m = q.missing;
    line = noNumber(m) ? `Which ${m.regulator ? 'regulator' : m.part} is ${listed(m.refs)}?` : `${m.part} isn't in our parts list. Use:`;
    pills = m.choices.map((e) => pill(e.id, () => onPart(m, e.id), describeChoice(e)));
  } else if (q.kind === 'near') {
    line = `${listed(q.near.refs)} ${q.near.refs.length === 1 ? 'is' : 'are'} marked ${q.near.printed}. Is it ${q.near.near}?`;
    pills = [pill('Yes', () => onNear(true)), pill('No', () => onNear(false))];
  } else if (q.kind === 'wire') {
    line = `Is there a wire from ${pinLabel(q.doubt.pins[0])} to ${pinLabel(q.doubt.pins[1])}?`;
    pills = [pill('Yes', () => onDoubt(q.index, true)), pill('No', () => onDoubt(q.index, false))];
  } else if (q.kind === 'turn') {
    const ref = q.doubt.pins[0].slice(0, q.doubt.pins[0].indexOf('.'));
    line = `Is ${ref} the right way round?`;
    pills = [pill('Yes', () => onDoubt(q.index, true)), pill('Turn', () => onDoubt(q.index, false))];
  } else if (q.kind === 'legs') {
    const ref = q.doubt.pins[0].slice(0, q.doubt.pins[0].indexOf('.'));
    line = `Where do the legs of ${ref} go?`;
    pills = (q.doubt.legs ?? []).map((choice, k) => pill(choice.label, () => onDoubt(q.index, k === 0, k)));
  } else if (q.kind === 'volts') {
    line = `Which voltage is ${q.volts.name}?`;
    pills = q.volts.seen.map((s) => pill(s, () => onVolts(parseFloat(s))));
  } else if (q.kind === 'ground') {
    line = 'Which wire is ground?';
    pills = [...q.ground.wires.map((w) => pill(w.words, () => onGround({ pin: w.pin }))), pill('Other', () => onGround('drawing')), pill('Not sure', () => onGround(undefined))];
  } else if (q.kind === 'power') {
    const { way, choices } = q.power;
    line = powerLine(q.power, pinLabel);
    const offered = typed === undefined ? choices : [{ plus: typed, minus: 0 }, { plus: typed, minus: -typed }];
    pills = [
      ...offered.map((x) => pill(powerLabel(way, x), () => onPower(x))),
      pill('Other', () => setTyping(typing === undefined ? '' : undefined), undefined, typing !== undefined),
      pill('Not sure', () => onPower(undefined)),
    ];
  } else if (q.kind === 'labels') {
    const { other, sets } = q.labels;
    line = labelsAsked(q.labels);
    pills = other ? [pill('Back', () => onLabels(undefined)), pill('OK', onOther)] : [...sets.map((s) => pill(s.labels, () => onLabels(s.id))), pill('Other', () => onLabels(OTHER_LABELS))];
  } else if (q.kind === 'jumper') {
    line = names.in(q.jumper.ask);
    pills = q.jumper.places.map((x) => pill(x.says, () => onJumper(x.id)));
  } else {
    const name = q.bare.name;
    const range = isVoltRange(name);
    const sign = bareSide(name) === 'minus' ? -1 : 1;
    const ends = range ? [...name.matchAll(/\d+(?:[.,]\d+)?/g)].slice(0, 2).map((m) => Number(m[0].replace(',', '.'))) : USUAL_VOLTS;
    line = range ? `Which voltage in ${name} do you use?` : `Which voltage is ${name}?`;
    pills = [
      ...ends.map((v) => pill(voltsName(sign * v), () => onVolts(sign * v))),
      pill('Other', () => setTyping(typing === undefined ? '' : undefined), undefined, typing !== undefined),
      pill('None', () => onVolts(undefined)),
    ];
  }
  const done = () => {
    if (q.kind === 'power') {
      const given = parsePower(typing ?? '');
      if (!given) return setWrong(true);
      const { volts, both } = given;
      if (q.power.way === 'pair' && !both) {
        setTyped(volts);
        return setTyping(undefined);
      }
      return onPower({ plus: volts, minus: q.power.way === 'plus' ? 0 : -volts });
    }
    const volts = parseVolts(typing ?? '');
    if (!volts) return setWrong(true);
    // A voltage typed for a minus wire without its sign is meant as minus.
    onVolts(q.kind === 'bare' && bareSide(q.bare.name) === 'minus' ? -Math.abs(volts) : volts);
  };

  return (
    <div className="ask asks" role="group" aria-label="Questions about your schematic" ref={box}>
      <div className="ask-head">
        {/* These are about the student's board, so they say which. */}
        <span>{q.kind === 'labels' ? whose(q.labels) : q.kind === 'jumper' ? whose(q.jumper) : 'Check your schematic'}</span>
        {total > 1 && <span className="ask-at">{`${at} of ${total}`}</span>}
      </div>
      <div className="asks-line" aria-live="polite">
        {line}
        {q.kind === 'labels' && !q.labels.other && <span className="asks-more">{besidesAsked(q.labels)}</span>}
      </div>
      <div className="asks-pills">{pills}</div>
      {typing !== undefined && (
        <form
          className="editor-row"
          onSubmit={(e) => {
            e.preventDefault();
            done();
          }}
        >
          <input
            className="mono"
            value={typing}
            placeholder="15 V"
            aria-label="Voltage you use"
            autoFocus
            autoComplete="off"
            enterKeyHint="done"
            onChange={(e) => {
              setTyping(e.target.value);
              setWrong(false);
            }}
          />
          <button className="btn" style={{ flex: 'none' }}>
            OK
          </button>
        </form>
      )}
      {wrong && <div className="field-error">Enter a voltage like 5, 9 or -12.</div>}
    </div>
  );
}
