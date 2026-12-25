import type { Circuit } from '../../../core/src/circuit.ts';
import { examples, sampleCircuit } from '../samples.ts';
import { Footer } from '../Footer.tsx';
import { GitHubStar } from '../GitHubStar.tsx';
import { HowItWorks } from './HowItWorks.tsx';
import { PaperToBoard } from './PaperToBoard.tsx';
import { SPONSOR_PAGE } from '../sponsors.ts';

interface Props {
  onExample: (circuit: Circuit) => void;
  onFiles: (files: File[]) => void;
  onDraw: () => void;
  // The Connect screen, with these parts picked.
  onConnect: (have?: string[]) => void;
  onHow: () => void;
  onParts: () => void;
  imageError: string;
}

const Heart = () => (
  <svg className="heart" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z" />
  </svg>
);

// The first screen is the whole idea: the paper and the board. How it works comes under it.
export function StartScreen({ onExample, onFiles, onDraw, onConnect, onHow, onParts, imageError }: Props) {
  const toConnect = () => onConnect();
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
          <h1>
            <span>Paper in.</span> <span>Breadboard out.</span>
          </h1>
          <p>
            Your lab schematic becomes a <span className="nowrap">step-by-step</span> breadboard guide that never guesses a pin.
          </p>
        </div>
        <PaperToBoard onFiles={onFiles} onDraw={onDraw} onConnect={toConnect} error={imageError} />
        <div className="try">
          <span>Or try</span>
          {examples.map((e) => (
            <button key={e.name} onClick={() => onExample(e.circuit)}>
              {e.name}
            </button>
          ))}
          <button onClick={() => onConnect(['ARDUINO-UNO', 'HC-SR04'])}>Distance sensor</button>
        </div>
        <div className="start-sponsor">
          <span>CircuitPlan is free and has no ads. Sponsors keep it that way.</span>
          <a className="btn small" href={SPONSOR_PAGE}>
            <Heart />
            Sponsor
          </a>
        </div>
      </section>
      <HowItWorks onConnect={toConnect} />
      <Footer onExample={() => onExample(sampleCircuit)} onDraw={onDraw} onHow={onHow} onParts={onParts} />
    </main>
  );
}
