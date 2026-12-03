import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Circuit } from '../../core/src/circuit.ts';
import type { Placement } from '../../core/src/place.ts';
import type { ReadingResult } from '../../core/src/reading.ts';
import type { BuildStep } from '../../core/src/steps.ts';
import { validateCircuit } from '../../core/src/validate.ts';
import { catalog, prepare } from './data.ts';
import { CheckScreen } from './check/CheckScreen.tsx';
import { DebugScreen } from './DebugScreen.tsx';
import { useImagePaste } from './read/drop.ts';
import { ImageError, prepareImage } from './read/image.ts';
import type { PreparedImage } from './read/image.ts';
import { SnapScreen } from './read/SnapScreen.tsx';
import { GitHubStar } from './GitHubStar.tsx';
import { StartScreen } from './StartScreen.tsx';
import { Logo } from './Logo.tsx';
import { library } from './parts/library.ts';
import { PartPage } from './parts/PartPage.tsx';
import { ALL, PartsGallery } from './parts/PartsGallery.tsx';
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

type Screen = 'start' | 'parts' | 'part' | 'snap' | 'check' | 'build';

// The pages around a build; the other screens are its stages.
const PAGES = new Set<Screen>(['start', 'parts', 'part']);

// Laying the circuit out can still fail for a circuit the Check screen let through (a board
// too small, say). Then Build says so instead of breaking.
function BuildScreen({ circuit, onBack, onNew }: { circuit: Circuit; onBack: () => void; onNew: () => void }) {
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
  return <BuildBoard circuit={circuit} placement={prepared.placement} steps={prepared.steps} onNew={onNew} />;
}

function BuildBoard({ circuit, placement, steps, onNew }: { circuit: Circuit; placement: Placement; steps: BuildStep[]; onNew: () => void }) {
  const [index, setIndex] = useRememberedStep(`circuitplan:step:${circuit.title}`, steps.length);
  const [view, setView] = useState<ViewMode>('tilted');
  const shot = useRef<(() => string) | null>(null);
  useScreenAwake();

  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), [setIndex]);
  const next = useCallback(() => setIndex((i) => Math.min(steps.length - 1, i + 1)), [setIndex, steps.length]);
  // A finished build starts at its first step the next time it is opened.
  const startOver = () => {
    setIndex(0);
    setTimeout(onNew);
  };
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
        <SceneView placement={placement} steps={steps} index={Math.min(index, steps.length - 1)} view={view} onPick={pick} shot={shot} />
        <div className="views" role="group" aria-label="View">
          {VIEWS.map((v) => (
            <button key={v.id} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
      </section>
      <StepCard key={index} steps={steps} index={Math.min(index, steps.length - 1)} onBack={back} onNext={next} onPicture={() => savePicture(shot.current, circuit.title)} onNew={startOver} />
    </main>
  );
}

function savePicture(take: (() => string) | null, title: string): void {
  if (!take) return;
  const link = document.createElement('a');
  link.href = take();
  link.download = `${title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'breadboard'}.png`;
  link.click();
}

// Shows the next screen with one thing growing into place: a part's picture into its own
// page. Without support for that, or with reduced motion, the screen just changes.
function flyInto(name: string, from: HTMLElement | null | undefined, show: () => void): void {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!from || still || !('startViewTransition' in document)) return show();
  from.style.viewTransitionName = name;
  let shown = false;
  const land = () => {
    if (shown) return;
    shown = true;
    from.style.viewTransitionName = '';
    flushSync(show);
  };
  document.startViewTransition(land);
  // The flight waits for the browser to draw; the page must not.
  setTimeout(land, 500);
}

export function App() {
  const [circuit, setCircuit] = useState<Circuit | null>(null);
  const [screen, setScreen] = useState<Screen>('start');
  const [photo, setPhoto] = useState<PreparedImage | null>(null);
  const [imageError, setImageError] = useState('');
  // What the reading step had to say, and whether the circuit came from the demo reader.
  const [reading, setReading] = useState<{ notes: string[]; demo: boolean } | null>(null);
  const opening = useRef(0);
  const [partId, setPartId] = useState<string | undefined>();
  const [partTab, setPartTab] = useState(ALL);
  const part = library.find((i) => i.id === partId);
  const openParts = () => setScreen('parts');
  const openPart = (id: string, picture: HTMLElement | null) =>
    flyInto('part-stage', picture, () => {
      setPartId(id);
      setScreen('part');
    });
  // How it works is further down the start screen.
  const toHow = useRef(false);
  const openHow = () => {
    if (screen === 'start') return document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' });
    toHow.current = true;
    setScreen('start');
  };
  // Every screen starts at its top, unless it was opened to show something lower down.
  useEffect(() => {
    const how = toHow.current ? document.getElementById('how') : null;
    toHow.current = false;
    if (how) how.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [screen]);
  // Build only opens for a circuit that has passed the Check screen.
  const ready = !!circuit && !circuit.doubts?.length && validateCircuit(circuit, catalog).length === 0;

  const forgetStep = (c: Circuit) => {
    try {
      localStorage.removeItem(`circuitplan:step:${c.title}`);
    } catch {
      // Storage blocked: nothing was remembered anyway.
    }
  };

  const openExample = (example: Circuit) => {
    forgetStep(example);
    setCircuit(example);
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
    <div className="app" data-screen={screen}>
      <header className="topbar">
        <button className="brand" onClick={() => setScreen('start')} aria-label="CircuitPlan, back to start">
          <Logo />
          <span className="wordmark">CircuitPlan</span>
        </button>
        {PAGES.has(screen) && (
          <nav className="pages" aria-label="Pages">
            <button className="nav-link" onClick={openHow}>
              How it works
            </button>
            <button className="nav-link" aria-current={screen === 'parts' || screen === 'part' ? 'page' : undefined} onClick={openParts}>
              Parts
            </button>
          </nav>
        )}
        {PAGES.has(screen) && <GitHubStar />}
        {!PAGES.has(screen) && (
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
      ) : screen === 'part' && part ? (
        <PartPage key={part.id} item={part} onBack={() => setScreen('parts')} />
      ) : screen === 'parts' ? (
        <PartsGallery tab={partTab} onTab={setPartTab} onPart={openPart} />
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
        <StartScreen onExample={openExample} onImage={openImage} onHow={openHow} onParts={openParts} imageError={imageError} />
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
        <BuildScreen circuit={circuit} onBack={() => setScreen('check')} onNew={() => setScreen('start')} />
      )}
    </div>
  );
}
