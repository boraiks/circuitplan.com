import type { Circuit } from '../../core/src/circuit.ts';
import { examples, sampleCircuit } from './samples.ts';
import { Footer } from './Footer.tsx';
import { GitHubStar } from './GitHubStar.tsx';
import { HowItWorks } from './HowItWorks.tsx';
import { PaperToBoard } from './PaperToBoard.tsx';

interface Props {
  onExample: (circuit: Circuit) => void;
  onFiles: (files: File[]) => void;
  onDraw: () => void;
  onHow: () => void;
  onParts: () => void;
  imageError: string;
}

// The first screen is the whole idea: the paper and the board. How it works comes under it.
export function StartScreen({ onExample, onFiles, onDraw, onHow, onParts, imageError }: Props) {
  return (
    <main className="start">
      <section className="start-screen">
        <div className="start-head">
          <GitHubStar />
          <h1>
            <span>Paper in.</span> <span>Breadboard out.</span>
          </h1>
          <p>
            Your lab schematic becomes a <span className="nowrap">step-by-step</span> breadboard guide that never guesses a pin.
          </p>
        </div>
        <PaperToBoard onFiles={onFiles} onDraw={onDraw} />
        {imageError && (
          <div className="field-error" role="alert">
            {imageError}
          </div>
        )}
        <div className="try">
          <span>Or try</span>
          {examples.map((e) => (
            <button key={e.name} onClick={() => onExample(e.circuit)}>
              {e.name}
            </button>
          ))}
        </div>
      </section>
      <HowItWorks />
      <Footer onExample={() => onExample(sampleCircuit)} onDraw={onDraw} onHow={onHow} onParts={onParts} />
    </main>
  );
}
