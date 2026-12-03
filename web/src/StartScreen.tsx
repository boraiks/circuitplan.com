import type { Circuit } from '../../core/src/circuit.ts';
import { examples, sampleCircuit } from './data.ts';
import { Footer } from './Footer.tsx';
import { HowItWorks } from './HowItWorks.tsx';
import { PaperToBoard } from './PaperToBoard.tsx';

interface Props {
  onExample: (circuit: Circuit) => void;
  onImage: (file: File) => void;
  onDraw: () => void;
  onHow: () => void;
  onParts: () => void;
  imageError: string;
}

// The first screen is the whole idea: the paper and the board. How it works comes under it.
export function StartScreen({ onExample, onImage, onDraw, onHow, onParts, imageError }: Props) {
  return (
    <main className="start">
      <section className="start-screen">
        <h1>
          <span>Paper in.</span> <span>Breadboard out.</span>
        </h1>
        <PaperToBoard onImage={onImage} onDraw={onDraw} />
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
