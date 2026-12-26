import type { ConnectAnswer, ConnectQuestion } from '../../../core/src/connect.ts';
import { besidesAsked, labelsAsked } from '../../../core/src/ask-labels.ts';
import { OTHER_LABELS } from '../../../core/src/catalog.ts';
import { BUTTONS } from './texts.ts';

// The same in one line, where there are many: a tap opens it, or shows what holds now.
export function ShortAsk({ ask, onOpen }: { ask: ConnectQuestion; onOpen: () => void }) {
  const picked = 'jumper' in ask ? ask.places.find((x) => x.id === ask.picked)?.says : undefined;
  const asks = 'jumper' in ask ? ask.ask : labelsAsked(ask);
  return (
    <button className="cn-ask-short" data-open={picked === undefined || undefined} title={asks} aria-label={asks} onClick={onOpen}>
      {picked ?? BUTTONS.answer}
    </button>
  );
}

// A question about the student's own board, under its picture: which labels it has, which colours its wires
// are, where a jumper on it is, or what it runs from: that one stays, with the answer that holds now.
export function TileAsk({ ask, onAnswer }: { ask: ConnectQuestion; onAnswer: (a: ConnectAnswer) => void }) {
  if ('jumper' in ask) {
    return (
      <div className="cn-ask" role="group" aria-label={ask.ask}>
        <strong>{ask.ask}</strong>
        <div className="asks-pills">
          {ask.places.map((x) => (
            <button key={x.id} aria-pressed={ask.picked === undefined ? undefined : ask.picked === x.id} disabled={!!ask.forced && ask.picked !== x.id} onClick={() => onAnswer({ jumpers: { [ask.jumper]: x.id } })}>
              {x.says}
            </button>
          ))}
        </div>
        {ask.forced && <span>{ask.forced}</span>}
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
