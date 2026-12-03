// What is being changed in the drawing, next to it: a wire on its way, a part, a wire or a supply.

import { useState } from 'react';
import { pinsInWords } from '../../../core/src/describe.ts';
import { connectSupply, disconnectPin, nameWire, removePart, splitNet, turnPart, voltsName } from '../../../core/src/edit.ts';
import { listed } from '../../../core/src/naming.ts';
import { catalog } from '../data.ts';
import { parseVolts } from './AddPart.tsx';
import { PartEditor } from './PartEditor.tsx';
import type { Wire } from './schematic.ts';
import type { Editor } from './useEditor.ts';

// Pins on the far side of a wire: removing it leaves the net in two pieces.
export function farSide(wires: Wire[], cut: Wire): string[] {
  const edges = wires.filter((w) => w.net === cut.net && w !== cut);
  const seen = new Set([cut.pins[1]]);
  const queue = [cut.pins[1]];
  while (queue.length) {
    const p = queue.pop()!;
    for (const e of edges) {
      const other = e.pins[0] === p ? e.pins[1] : e.pins[1] === p ? e.pins[0] : undefined;
      if (other && !seen.has(other)) {
        seen.add(other);
        queue.push(other);
      }
    }
  }
  return [...seen];
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface Props {
  ed: Editor;
  // The student draws it: the wires are made in the drawing.
  drawn?: boolean;
  // Voltages to choose from when a wire goes to a supply.
  volts: number[];
  onSave: () => void;
}

export function EditorPanel({ ed, drawn = false, volts, onSave }: Props) {
  const { circuit, drawing, edit, selection, part } = ed;
  if (ed.joining) return <Joining key={ed.joining.from ?? ''} ed={ed} drawn={drawn} volts={volts} />;
  if (part) {
    return (
      <PartEditor
        key={part.ref}
        circuit={circuit}
        part={part}
        pins={ed.partPins}
        drawn={drawing.pins.map((p) => p.id)}
        draft={ed.draft}
        error={ed.error}
        onDraft={(value) => {
          ed.setDraft(value);
          ed.setError('');
        }}
        onEdit={(next) => {
          edit(next, selection);
          // What is being typed stays, unless the value itself was changed.
          const value = next.parts.find((p) => p.ref === part.ref)?.value;
          if (value !== part.value) ed.setDraft(value ?? '');
          ed.setError('');
        }}
        onKeep={ed.keepValue}
        onSave={onSave}
        onValue={
          drawn
            ? (value) => {
                edit({ ...circuit, parts: circuit.parts.map((p) => (p.ref === part.ref ? { ...p, value } : p)) }, selection);
                ed.setDraft(value);
                ed.setError('');
                // A part that is new has all it needs now.
                if (ed.added === part.ref) ed.select(undefined);
              }
            : undefined
        }
        fixing={!!ed.fixing}
        added={ed.added === part.ref}
        onTurn={ed.turnable && (() => edit(turnPart(circuit, ed.turnable!.key, { x: ed.turnable!.x, y: ed.turnable!.y }), selection))}
        onRemove={() => edit(removePart(circuit, part.ref))}
      />
    );
  }
  if (ed.wire) {
    const { wire } = ed;
    return (
      <div className="editor">
        <div className="editor-title">
          <strong>Wire</strong>
          <span>
            {ed.pinLabel(wire.pins[0])} to {ed.pinLabel(wire.pins[1])}
          </span>
        </div>
        <button className="btn danger" onClick={() => edit(splitNet(circuit, wire.net, farSide(drawing.wires, wire)))}>
          Remove this wire
        </button>
        <button className="btn" onClick={() => ed.select(undefined)}>
          Keep it
        </button>
      </div>
    );
  }
  if (ed.supplyPin && ed.supply) {
    const { supply, supplyPin } = ed;
    return (
      <div className="editor">
        <div className="editor-title">
          <strong>{supply.volts === 0 ? 'Ground' : `${voltsName(supply.volts)} supply`}</strong>
          <span>{ed.pinLabel(supplyPin)} is connected here.</span>
        </div>
        {supply.volts !== 0 && (
          <>
            <div className="editor-row">
              <input
                className="mono"
                value={ed.draft}
                aria-label="Voltage of this supply"
                onChange={(e) => {
                  ed.setDraft(e.target.value);
                  ed.setError('');
                }}
                onBlur={ed.keepVolts}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') ed.saveSupply();
                  if (e.key === 'Escape') ed.setDraft(String(supply.volts));
                }}
              />
            </div>
            {ed.error && <div className="field-error">{ed.error}</div>}
          </>
        )}
        <button className="btn danger" onClick={() => edit(disconnectPin(circuit, supplyPin))}>
          Disconnect {ed.pinLabel(supplyPin)}
        </button>
        <button className="btn next" onClick={ed.saveSupply}>
          Save
        </button>
      </div>
    );
  }
  return null;
}

// A wire on its way. In a drawing of one's own it can also go to a voltage that isn't there yet,
// or to a name, for a signal or a meter.
function Joining({ ed, drawn, volts }: { ed: Editor; drawn: boolean; volts: number[] }) {
  const { circuit, edit } = ed;
  const { from, volts: supply } = ed.joining!;
  const [typing, setTyping] = useState<{ what: 'volts' | 'name'; text: string; wrong?: boolean }>();
  const to = from ? pinsInWords(circuit, catalog, [from])[0].to : [];
  const net = circuit.nets.find((n) => n.pins.includes(from ?? ''));
  const named = circuit.terminals?.find((t) => t.pin === from || net?.pins.includes(t.pin))?.name;
  const done = () => {
    if (!typing || !from) return;
    const text = typing.text.trim();
    const v = parseVolts(text);
    if (typing.what === 'volts' ? !v : !/^[\p{L}\p{N} _+/-]{1,12}$/u.test(text)) return setTyping({ ...typing, wrong: true });
    edit(typing.what === 'volts' ? connectSupply(circuit, from, v!) : nameWire(circuit, from, text));
  };
  return (
    <div className="editor">
      <div className="editor-head">
        <strong>{supply !== undefined ? capital(voltsName(supply)) : from ? ed.pinLabel(from) : 'Add a wire'}</strong>
        <button className="btn small" onClick={() => ed.setJoining(undefined)}>
          Cancel
        </button>
      </div>
      {!from ? (
        <div className="detail">{ed.wiringHint}</div>
      ) : (
        <>
          <div className="detail">
            {to.length > 0 && `Now joined to ${listed(to)}. `}
            Now tap the leg it goes to, or pick {drawn ? 'one of these' : 'a supply'}.
          </div>
          <div className="kinds" role="group" aria-label="Supplies">
            {volts.map((v) => (
              <button key={v} onClick={() => edit(connectSupply(circuit, from, v))}>
                {capital(voltsName(v))}
              </button>
            ))}
            {drawn && (
              <>
                <button aria-pressed={typing?.what === 'volts'} onClick={() => setTyping({ what: 'volts', text: '' })}>
                  Other voltage
                </button>
                <button aria-pressed={typing?.what === 'name'} onClick={() => setTyping({ what: 'name', text: '' })}>
                  Signal or meter
                </button>
              </>
            )}
          </div>
          {typing && (
            <form
              className="editor-row"
              onSubmit={(e) => {
                e.preventDefault();
                done();
              }}
            >
              <input
                key={typing.what}
                className="mono"
                value={typing.text}
                placeholder={typing.what === 'volts' ? '12 V' : 'A name, like IN or OUT'}
                aria-label={typing.what === 'volts' ? 'Voltage' : 'Name'}
                autoFocus
                onChange={(e) => setTyping({ ...typing, text: e.target.value, wrong: false })}
              />
              <button className="btn">OK</button>
            </form>
          )}
          {typing?.wrong && <div className="field-error">{typing.what === 'volts' ? 'Enter a voltage like 5, 9 or -12.' : 'Enter a short name, like IN or OUT.'}</div>}
        </>
      )}
      {ed.connectError && <div className="field-error">{ed.connectError}</div>}
      {from && named && drawn && (
        <button className="btn danger" onClick={() => edit(nameWire(circuit, from))}>
          Take the name {named} away
        </button>
      )}
      {from && net && (
        <button className="btn danger" onClick={() => edit(disconnectPin(circuit, from))}>
          Take {ed.pinLabel(from)} off its wire
        </button>
      )}
    </div>
  );
}
