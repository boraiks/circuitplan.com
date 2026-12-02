import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Circuit } from '../../core/src/circuit.ts';
import type { Placement } from '../../core/src/place.ts';
import type { ReadingResult } from '../../core/src/reading.ts';
import type { BuildStep } from '../../core/src/steps.ts';
import { validateCircuit } from '../../core/src/validate.ts';
import { catalog, prepare, sampleCircuit } from './data.ts';
import { CheckScreen } from './check/CheckScreen.tsx';
import { DebugScreen } from './DebugScreen.tsx';
import { useImagePaste } from './read/drop.ts';
import { ImageError, prepareImage } from './read/image.ts';
import type { PreparedImage } from './read/image.ts';
import { SnapScreen } from './read/SnapScreen.tsx';
import { StartScreen } from './StartScreen.tsx';
import { Logo } from './Logo.tsx';
import { PartsScreen } from './parts/PartsScreen.tsx';
import { ReviewScreen } from './ReviewScreen.tsx';
import { SceneView } from './SceneView.tsx';
import { StepCard } from './StepCard.tsx';
import type { ViewMode } from './scene/BoardScene.ts';

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: 'top', label: 'Top' },
  { id: 'tilted', label: 'Tilted' },
  { id: 'free', label: 'Free 3D' },
];

// The phone lies next to the breadboard: it should neither lose the step nor go dark.
function useRememberedStep(key: string, count: number) {
  const [index, setIndex] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(key));
      return Number.isInteger(saved) && saved >= 0 && saved < count ? saved : 0;
    } catch {
      return 0;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, String(index));
    } catch {
      // Private mode or blocked storage: the step just isn't remembered.
    }
  }, [key, index]);
  return [index, setIndex] as const;
}

function useScreenAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const request = async () => {
      try {
        if (document.visibilityState === 'visible' && 'wakeLock' in navigator) lock = await navigator.wakeLock.request('screen');
      } catch {
        // Not supported or not allowed: the screen may dim as usual.
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void request();
    };
    void request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => {});
    };
  }, []);
}

type Screen = 'start' | 'parts' | 'snap' | 'check' | 'build';


// Laying the circuit out can still fail for a circuit the Check screen let through (a board
// too small, say). Then Build says so instead of breaking.
function BuildScreen({ circuit, onBack }: { circuit: Circuit; onBack: () => void }) {
  const prepared = useMemo(() => {
    try {
      return prepare(circuit);
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [circuit]);
  if ('error' in prepared) {
    return (
      <main className="main">
        <section className="panel step-panel build-error" role="alert">
          <h1 className="title">This circuit can't be laid out yet</h1>
          <div className="detail">{prepared.error}</div>
          <div>
            <button className="btn next" onClick={onBack}>
              Back to Check
            </button>
          </div>
        </section>
      </main>
    );
  }
  return <BuildBoard circuit={circuit} placement={prepared.placement} steps={prepared.steps} />;
}

function BuildBoard({ circuit, placement, steps }: { circuit: Circuit; placement: Placement; steps: BuildStep[] }) {
  const [index, setIndex] = useRememberedStep(`circuitplan:step:${circuit.title}`, steps.length);
  const [view, setView] = useState<ViewMode>('tilted');
  useScreenAwake();

  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), [setIndex]);
  const next = useCallback(() => setIndex((i) => Math.min(steps.length - 1, i + 1)), [setIndex, steps.length]);
  const pick = useCallback(
    (key: string) => {
      const i = steps.findIndex((s) => s.item && `${s.item.type}:${s.item.id}` === key);
      if (i >= 0) setIndex(i);
    },
    [setIndex, steps],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [back, next]);

  return (
    <main className="main">
      <section className="panel scene-panel" aria-label="Breadboard">
        <SceneView placement={placement} steps={steps} index={Math.min(index, steps.length - 1)} view={view} onPick={pick} />
        <div className="views" role="group" aria-label="View">
          {VIEWS.map((v) => (
            <button key={v.id} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
      </section>
      <StepCard key={index} steps={steps} index={Math.min(index, steps.length - 1)} onBack={back} onNext={next} />
    </main>
  );
}

export function App() {
  const [circuit, setCircuit] = useState<Circuit | null>(null);
  const [screen, setScreen] = useState<Screen>('start');
  const [photo, setPhoto] = useState<PreparedImage | null>(null);
  const [imageError, setImageError] = useState('');
  // What the reading step had to say, and whether the circuit came from the demo reader.
  const [reading, setReading] = useState<{ notes: string[]; demo: boolean } | null>(null);
  const opening = useRef(0);
  // Build only opens for a circuit that has passed the Check screen.
  const ready = !!circuit && !circuit.doubts?.length && validateCircuit(circuit, catalog).length === 0;

  const forgetStep = (c: Circuit) => {
    try {
      localStorage.removeItem(`circuitplan:step:${c.title}`);
    } catch {
      // Storage blocked: nothing was remembered anyway.
    }
  };

  const openExample = () => {
    setCircuit(sampleCircuit);
    setReading(null);
    setScreen('check');
  };

  // A photo or screenshot from the camera, the file picker, a drop or the clipboard.
  const openImage = useCallback(async (file: File) => {
    const ticket = ++opening.current;
    setImageError('');
    try {
      const prepared = await prepareImage(file);
      if (ticket !== opening.current) return URL.revokeObjectURL(prepared.url);
      setPhoto((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return prepared;
      });
      setScreen('snap');
    } catch (e) {
      if (ticket === opening.current) setImageError(e instanceof ImageError ? e.message : "That image couldn't be opened. Try a JPG or PNG.");
    }
  }, []);
  useImagePaste(screen === 'start' || screen === 'snap', openImage);

  const onRead = (result: ReadingResult, demo: boolean) => {
    forgetStep(result.circuit);
    setCircuit(result.circuit);
    setReading({ notes: result.notes, demo });
    setScreen('check');
  };

  const snapTarget: Screen = photo ? 'snap' : 'start';
  // ?debug swaps the start screen for the test circuits (DebugScreen.tsx), ?review for the
  // chips waiting for a second review (ReviewScreen.tsx).
  const { debug, review } = useMemo(() => {
    const query = new URLSearchParams(window.location.search);
    return { debug: query.has('debug'), review: query.has('review') };
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={() => setScreen('start')} aria-label="CircuitPlan, back to start">
          <Logo />
          <span className="wordmark">CircuitPlan</span>
        </button>
        {(screen === 'start' || screen === 'parts') && (
          <button className="nav-link" aria-current={screen === 'parts' ? 'page' : undefined} onClick={() => setScreen('parts')}>
            Parts
          </button>
        )}
        {screen !== 'start' && screen !== 'parts' && (
          <nav className="stages" aria-label="Stage">
            <button aria-current={screen === 'snap' ? 'step' : undefined} onClick={() => setScreen(snapTarget)}>
              1 Snap
            </button>
            <button aria-current={screen === 'check' ? 'step' : undefined} onClick={() => circuit && setScreen('check')} aria-disabled={!circuit}>
              2 Check
            </button>
            <button aria-current={screen === 'build' ? 'step' : undefined} onClick={() => ready && setScreen('build')} aria-disabled={!ready}>
              3 Build
            </button>
          </nav>
        )}
        {circuit && (screen === 'check' || screen === 'build') && <span className="circuit-title">{circuit.title}</span>}
      </header>
      {screen === 'snap' && photo ? (
        <SnapScreen photo={photo} imageError={imageError} onImage={openImage} onRead={onRead} />
      ) : screen === 'parts' ? (
        <PartsScreen />
      ) : screen === 'start' && review ? (
        <ReviewScreen />
      ) : screen === 'start' && debug ? (
        <DebugScreen
          onCheck={(c) => {
            setCircuit(c);
            setReading(null);
            setScreen('check');
          }}
        />
      ) : screen === 'start' || !circuit ? (
        <StartScreen onExample={openExample} onImage={openImage} imageError={imageError} />
      ) : screen === 'check' ? (
        <CheckScreen
          circuit={circuit}
          onChange={setCircuit}
          photo={reading ? photo?.url : undefined}
          notes={reading?.notes}
          demo={reading?.demo}
          onBuild={() => {
            // A confirmed circuit starts its build from the first step.
            forgetStep(circuit);
            setScreen('build');
          }}
        />
      ) : (
        <BuildScreen circuit={circuit} onBack={() => setScreen('check')} />
      )}
    </div>
  );
}
