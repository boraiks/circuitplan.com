import type { Circuit } from '../../core/src/circuit.ts';
import { examples, mistakes, sampleCircuit } from './samples.ts';
import { Footer } from './Footer.tsx';
import { GitHubStar } from './GitHubStar.tsx';
import { HowItWorks } from './HowItWorks.tsx';
import { PaperToBoard } from './PaperToBoard.tsx';
import { SPONSOR_PAGE } from './sponsors.ts';

interface Props {
  // The page for a student who only wants a schematic checked, at #/checker.
  checker?: boolean;
  onExample: (circuit: Circuit) => void;
  onChecker: () => void;
  onFiles: (files: File[]) => void;
  onDraw: () => void;
  onHow: () => void;
  onParts: () => void;
  imageError: string;
}

const Heart = () => (
  <svg className="heart" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z" />
  </svg>
);

// What the checker page says instead of the paper and the board.
const CHECKER = {
  title: 'Find mistakes in your schematic.',
  sub: 'We look for the mistakes that burn parts or leave a circuit dead, and show each one on your drawing.',
  files: 'KiCad, LTspice and SPICE files are checked right here, without AI.',
};

// The first screen is the whole idea: the paper and the board. How it works comes under it. The
// checker page is the same, for a schematic to be checked rather than built.
export function StartScreen({ checker = false, onExample, onChecker, onFiles, onDraw, onHow, onParts, imageError }: Props) {
  return (
    <main className="start">
      <section className="start-screen">
        <div className="start-head">
          <div className="start-pills">
            <GitHubStar />
            <a className="gh-star sponsor-pill" href={SPONSOR_PAGE}>
              <Heart />
              <span>Sponsor</span>
            </a>
          </div>
          {checker ? (
            <>
              <h1>{CHECKER.title}</h1>
              <p>{CHECKER.sub}</p>
              <p className="start-free">{CHECKER.files}</p>
            </>
          ) : (
            <>
              <h1>
                <span>Paper in.</span> <span>Breadboard out.</span>
              </h1>
              <p>
                Your lab schematic becomes a <span className="nowrap">step-by-step</span> breadboard guide that never guesses a pin.
              </p>
            </>
          )}
        </div>
        <PaperToBoard onFiles={onFiles} onDraw={onDraw} />
        {imageError && (
          <div className="field-error" role="alert">
            {imageError}
          </div>
        )}
        <div className="try">
          <span>Or try</span>
          {(checker ? mistakes : examples).map((e) => (
            <button key={e.name} onClick={() => onExample(e.circuit)}>
              {e.name}
            </button>
          ))}
        </div>
        {!checker && (
          <div className="try check-only">
            <p>No breadboard yet? Find mistakes in a schematic first.</p>
            <button className="gh-star" onClick={onChecker}>
              Check only
            </button>
          </div>
        )}
        <div className="start-sponsor">
          <span>CircuitPlan is free and has no ads. Sponsors keep it that way.</span>
          <a className="btn small" href={SPONSOR_PAGE}>
            <Heart />
            Sponsor
          </a>
        </div>
      </section>
      {!checker && <HowItWorks />}
      <Footer onExample={() => onExample(sampleCircuit)} onDraw={onDraw} onHow={onHow} onParts={onParts} />
    </main>
  );
}
