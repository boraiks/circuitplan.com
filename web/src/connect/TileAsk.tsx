import type { ConnectAnswer, ConnectQuestion } from '../../../core/src/connect.ts';
import { besidesAsked, labelsAsked } from '../../../core/src/ask-labels.ts';
import { OTHER_LABELS } from '../../../core/src/catalog.ts';
import { BUTTONS } from './texts.ts';

// A question about the student's own board, under its picture: which labels it has, which colours its wires
// are, or where a jumper on it is.
export function TileAsk({ ask, onAnswer }: { ask: ConnectQuestion; onAnswer: (a: ConnectAnswer) => void }) {
  if ('jumper' in ask) {
    return (
      <div className="cn-ask" role="group" aria-label={ask.ask}>
        <strong>{ask.ask}</strong>
        <div className="asks-pills">
          {ask.places.map((x) => (
            <button key={x.id} onClick={() => onAnswer({ jumpers: { [ask.jumper]: x.id } })}>
              {x.says}
            </button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="cn-ask" data-other={ask.other || undefined} role="group" aria-label={labelsAsked(ask)}>
      <strong>{labelsAsked(ask)}</strong>
      {!ask.other && <span>{besidesAsked(ask)}</span>}
      <div className="asks-pills">
        {ask.other ? (
          <button onClick={() => onAnswer({ labels: undefined })}>{BUTTONS.back}</button>
        ) : (
          <>
            {ask.sets.map((s) => (
              <button key={s.id} className="mono" onClick={() => onAnswer({ labels: s.id })}>
                {s.labels}
              </button>
            ))}
            <button onClick={() => onAnswer({ labels: OTHER_LABELS })}>{BUTTONS.other}</button>
          </>
        )}
      </div>
    </div>
  );
}
