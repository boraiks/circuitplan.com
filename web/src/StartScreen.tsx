import { useRef } from 'react';
import { Footer } from './Footer.tsx';
import { HeroPlayer } from './HeroPlayer.tsx';
import { useImageDrop } from './read/drop.ts';
import { readers } from './read/reader.ts';
import { BuildArt, CheckArt, ExampleArt, SnapArt } from './StartArt.tsx';

interface Props {
  onExample: () => void;
  onImage: (file: File) => void;
  imageError: string;
}

// Phones get a camera button; on a computer it would only open the same file picker.
const touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

// The first screen is the app itself: one line on what it does, the real 3D guide playing
// an example build, and three little storyboards for the three steps.
export function StartScreen({ onExample, onImage, imageError }: Props) {
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const drop = useImageDrop(onImage);
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onImage(file);
  };
  return (
    <main className="start">
      <section className="start-hero">
        <div className="start-copy">
          <h1>Snap your schematic. Build it on a breadboard, step by step.</h1>
          <p>
            CircuitPlan turns a photo of your lab schematic into a breadboard build you follow one step at a time. It never guesses a pin:
            every part comes from a checked datasheet.
          </p>
          <button className="btn next start-cta" onClick={onExample}>
            Try the example
          </button>
        </div>
        <HeroPlayer onOpen={onExample} />
      </section>

      <section className="how" id="how" aria-labelledby="how-title">
        <div className="how-head">
          <span className="how-kicker">How it works</span>
          <h2 id="how-title">From lab sheet to breadboard in three steps.</h2>
        </div>
        <ol className="how-steps">
          {[
            { n: 1, t: 'Snap', d: 'Take a photo of the schematic on your lab sheet, or use a screenshot.', art: <SnapArt /> },
            { n: 2, t: 'Check', d: 'See what was read. Tap any value or wire that is wrong and fix it.', art: <CheckArt /> },
            { n: 3, t: 'Build', d: 'Place one part at a time. Green rings show exactly which holes to use.', art: <BuildArt /> },
          ].map((s) => (
            <li key={s.n} className="how-step">
              <div className="how-stage">
                <span className="how-n" aria-hidden="true">
                  {s.n}
                </span>
                {s.art}
              </div>
              <div className="how-text">
                <h3>
                  <span className="sr-only">Step {s.n}: </span>
                  {s.t}
                </h3>
                <p>{s.d}</p>
              </div>
              {s.n < 3 && (
                <span className="how-arrow" aria-hidden="true">
                  <svg viewBox="0 0 20 20" width="16" height="16">
                    <path d="M4 10h11m-4-4.5L15.5 10 11 14.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              )}
            </li>
          ))}
        </ol>
      </section>

      <section className="start-lower">
        <div className={`start-drop${drop.over ? ' over' : ''}`} aria-label="Your schematic" {...drop.handlers}>
          <svg width="48" height="40" viewBox="0 0 48 40" aria-hidden="true">
            <rect x="3" y="9" width="42" height="28" rx="5" fill="var(--card)" stroke="var(--ink)" strokeWidth="2.4" />
            <path d="M15 9l3-6h12l3 6" fill="none" stroke="var(--ink)" strokeWidth="2.4" strokeLinejoin="round" />
            <circle cx="24" cy="23" r="8" fill="none" stroke="var(--ink)" strokeWidth="2.4" />
          </svg>
          <div className="start-drop-title">Your own schematic</div>
          <div className="start-drop-note">{touch ? 'Take a photo of it, or choose a screenshot.' : 'Drop a photo or screenshot here, paste it, or choose a file.'}</div>
          <div className="start-drop-actions">
            {touch && (
              <button className="btn next" onClick={() => camera.current?.click()}>
                Take a photo
              </button>
            )}
            <button className={touch ? 'btn' : 'btn next'} onClick={() => picker.current?.click()}>
              Choose an image
            </button>
          </div>
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
          <input ref={picker} type="file" accept="image/*" hidden onChange={pick} />
          {imageError && (
            <div className="field-error" role="alert">
              {imageError}
            </div>
          )}
          {readers.first.demo && <div className="start-drop-demo">Your own AI chat reads the photo for now: copy a prompt, paste the answer back.</div>}
        </div>

        <button className="example" onClick={onExample}>
          <ExampleArt />
          <span className="example-text">
            <span className="example-title">NE555 LED blinker</span>
            <span className="example-sub">A classic first lab: 1 chip, 6 parts, 9 V</span>
          </span>
          <span className="example-go" aria-hidden="true">
            →
          </span>
        </button>
      </section>
      <Footer onExample={onExample} />
    </main>
  );
}
