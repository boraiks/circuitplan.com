import { useEffect, useRef, useState } from 'react';
import { askUnusual, needsSecondRead } from '../../../core/src/compare.ts';
import { COPY_PROMPT, parseAnswer, PasteError } from '../../../core/src/paste.ts';
import { readSchematic } from '../../../core/src/read-flow.ts';
import { checkReading, NotSchematicError, ReadingError } from '../../../core/src/reading.ts';
import type { ReadingResult } from '../../../core/src/reading.ts';
import { catalog } from '../data.ts';
import { copyImage, copyText } from './clipboard.ts';
import type { PreparedImage } from './image.ts';
import { keepAnswer, keptAnswer } from '../work.ts';

interface Props {
  photo: PreparedImage;
  onRead: (result: ReadingResult) => void;
  onBack: () => void;
}

interface First {
  raw: unknown;
  result: ReadingResult;
}

// On a phone the photo is attached from the gallery, so it is saved instead of copied.
const touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

// Copy prompt mode: the student's own AI chat reads the photo. CircuitPlan only hands out
// the prompt and checks the pasted answer, all in the browser. If the answer leaves
// something unclear, a second one can be pasted and the two are compared.
export function PastePanel({ photo, onRead, onBack }: Props) {
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState<'prompt' | 'photo' | ''>('');
  const [showPrompt, setShowPrompt] = useState(false);
  const [cantCopyPhoto, setCantCopyPhoto] = useState(touch);
  const [first, setFirst] = useState<First | null>(() => {
    const raw = keptAnswer();
    try {
      return raw ? { raw, result: checkReading(raw, catalog, photo) } : null;
    } catch {
      return null;
    }
  });
  const [second, setSecond] = useState(false);
  const promptBox = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(''), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    if (showPrompt) promptBox.current?.select();
  }, [showPrompt]);

  const copyPrompt = async () => {
    if (await copyText(COPY_PROMPT)) setCopied('prompt');
    else setShowPrompt(true);
  };
  const copyPhoto = async () => {
    if (await copyImage(photo.blob)) setCopied('photo');
    else setCantCopyPhoto(true);
  };

  const submit = async () => {
    setError('');
    try {
      const raw = parseAnswer(answer);
      const result = checkReading(raw, catalog, photo);
      if (!first) {
        if (!needsSecondRead(result, catalog)) return onRead(askUnusual(result));
        setFirst({ raw, result });
        keepAnswer(raw);
        setAnswer('');
        return;
      }
      // The same answer twice would look like two reads that agree.
      if (JSON.stringify(raw) === JSON.stringify(first.raw)) throw new PasteError("That's the first answer again. Ask in a new chat, or ask another AI.");
      onRead(await readSchematic({ first: async () => first.raw, second: async () => raw, photo }, catalog));
    } catch (e) {
      if (e instanceof PasteError) setError(e.message);
      else if (e instanceof NotSchematicError) setError("The AI says the photo shows no schematic. Try a photo of the circuit drawing.");
      else if (e instanceof ReadingError) setError("The AI didn't find a circuit in the photo. Try a sharper photo, or another AI.");
      else throw e;
    }
  };

  if (first && !second) {
    return (
      <>
        <div>
          <h1 className="title">Read, with a few things to check</h1>
          <div className="detail">You can fix them yourself on the next screen. Or get a second answer, and CircuitPlan shows you where the two differ.</div>
        </div>
        <div className="snap-actions">
          <button className="btn next" onClick={() => onRead(askUnusual(first.result))}>
            Go to Check
          </button>
          <button className="btn" onClick={() => setSecond(true)}>
            Get a second answer
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <div>
        <h1 className="title">{second ? 'Get a second answer' : 'Read it with your own AI chat'}</h1>
        <div className="detail">
          {second
            ? 'Use a new chat or another AI, so it reads the photo fresh.'
            : 'Any AI chat that sees pictures works. Your photo only goes to the chat you pick.'}
        </div>
      </div>

      <ol className="paste-steps">
        <li>
          <span>Copy the prompt and paste it into a new chat.</span>
          <button className="btn small" onClick={copyPrompt}>
            {copied === 'prompt' ? 'Copied' : 'Copy prompt'}
          </button>
        </li>
        {showPrompt && (
          <li className="paste-wide">
            <span>Your browser won't copy by itself. Copy the text from this box.</span>
            <textarea ref={promptBox} className="paste-box" readOnly rows={4} value={COPY_PROMPT} onFocus={(e) => e.target.select()} aria-label="The prompt" />
          </li>
        )}
        <li>
          <span>Add the photo to the same message, then send it.</span>
          {cantCopyPhoto ? (
            <a className="btn small" href={photo.url} download="schematic.jpg">
              Save photo
            </a>
          ) : (
            <button className="btn small" onClick={copyPhoto}>
              {copied === 'photo' ? 'Copied' : 'Copy photo'}
            </button>
          )}
        </li>
        <li className="paste-wide">
          <label htmlFor="paste-answer">Copy the whole answer and paste it here.</label>
          <textarea
            id="paste-answer"
            className="paste-box"
            rows={6}
            value={answer}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-invalid={!!error}
            aria-describedby={error ? 'paste-error' : undefined}
            onChange={(e) => {
              setAnswer(e.target.value);
              setError('');
            }}
          />
        </li>
      </ol>

      {error && (
        <div className="field-error" id="paste-error" role="alert">
          {error}
        </div>
      )}

      <div className="snap-actions">
        <button className="btn next" onClick={submit} disabled={!answer.trim()}>
          Use this answer
        </button>
        <button className="btn" onClick={second ? () => setSecond(false) : onBack}>
          Back
        </button>
      </div>
    </>
  );
}
