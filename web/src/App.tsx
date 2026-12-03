import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Circuit } from '../../core/src/circuit.ts';
import type { Placement } from '../../core/src/place.ts';
import type { ReadingResult } from '../../core/src/reading.ts';
import type { BuildStep } from '../../core/src/steps.ts';
import { prepare } from './data.ts';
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
import { currentRoute, scrolledTo, useRoute } from './route.ts';
import type { Screen } from './route.ts';
import type { ViewMode } from './scene/BoardScene.ts';
import { has3D } from './scene/has3d.ts';
import { keepAnswer, keepPhoto, keepWork, keptPhoto, keptWork } from './work.ts';
import type { Work } from './work.ts';

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: 'top', label: 'Top' },
  { id: 'tilted', label: 'Tilted' },
  { id: 'free', label: 'Free 3D' },
];

// The phone lies next to the breadboard: it should neither lose the step nor go dark.
function useRememberedStep(key: string, count: number) {
  const [index, setIndex] = useState(() => {
    try {
      const saved = Number(sessionStorage.getItem(key));
      return Number.isInteger(saved) && saved >= 0 && saved < count ? saved : 0;
    } catch {
      return 0;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(key, String(index));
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

// The pages around a build; the other screens are its stages.
const PAGES = new Set<Screen>(['start', 'parts', 'part', 'review']);

// The review page used to be opened with ?review, and links to it still are.
if (new URLSearchParams(window.location.search).has('review')) window.history.replaceState(null, '', `${window.location.pathname}#/review`);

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
        {has3D && (
          <div className="views" role="group" aria-label="View">
            {VIEWS.map((v) => (
              <button key={v.id} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
                {v.label}
              </button>
            ))}
          </div>
        )}
      </section>
      <StepCard
        key={index}
        steps={steps}
        index={Math.min(index, steps.length - 1)}
        onBack={back}
        onNext={next}
        onPicture={has3D ? () => savePicture(shot.current, circuit.title) : undefined}
        onNew={startOver}
      />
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
  // The browser may skip the flight (the next one has started, say). That is no problem.
  const flight = document.startViewTransition(land);
  for (const done of [flight.ready, flight.finished]) done.catch(() => {});
  // The flight waits for the browser to draw; the page must not.
  setTimeout(land, 500);
}

export function App() {
  const { route, go, goBack } = useRoute();
  const [saved] = useState(keptWork);
  const [circuit, setCircuit] = useState<Circuit | null>(saved?.circuit ?? null);
  // Build only opens for a circuit that went through the Check screen. A change takes it back there.
  const [passed, setPassed] = useState(saved?.passed ?? false);
  const [reading, setReading] = useState<Work['reading']>(saved?.reading ?? null);
  const [photo, setPhoto] = useState<PreparedImage | null>(keptPhoto);
  const [imageError, setImageError] = useState('');
  const opening = useRef(0);
  const [partTab, setPartTab] = useState(ALL);

  useEffect(() => keepWork(circuit && { circuit, passed, reading }), [circuit, passed, reading]);

  const openCircuit = (next: Circuit, from: Work['reading']) => {
    setCircuit(next);
    setPassed(false);
    setReading(from);
  };
  const ready = !!circuit && passed;

  // An address can ask for a screen that has nothing to show yet.
  const part = route.screen === 'part' ? library.find((i) => i.id === route.part) : undefined;
  const screen: Screen =
    route.screen === 'part' && !part
      ? 'parts'
      : (route.screen === 'snap' || route.screen === 'paste') && !photo
        ? 'start'
        : route.screen === 'build' && circuit && !ready
          ? 'check'
          : (route.screen === 'check' || route.screen === 'build') && !circuit
            ? 'start'
            : route.screen;
  useEffect(() => {
    if (screen !== route.screen) go({ screen }, true);
  }, [screen, route, go]);

  useEffect(() => {
    const on = screen === 'parts' ? 'Parts' : screen === 'part' ? part?.name : screen === 'check' || screen === 'build' ? circuit?.title : undefined;
    document.title = on ? `${on} · CircuitPlan` : 'CircuitPlan';
  }, [screen, part, circuit?.title]);

  const openParts = () => go({ screen: 'parts' });
  const openPart = (id: string, picture: HTMLElement | null) => flyInto('part-stage', picture, () => go({ screen: 'part', part: id }));
  // How it works is further down the start screen.
  const toHow = useRef(false);
  const openHow = () => {
    if (screen === 'start') return document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' });
    toHow.current = true;
    go({ screen: 'start' });
  };
  // Every screen starts at its top, unless it was opened to show something lower down. Going
  // back to one finds it where it was left.
  useEffect(() => {
    const how = toHow.current ? document.getElementById('how') : null;
    toHow.current = false;
    if (how) how.scrollIntoView();
    else window.scrollTo(0, scrolledTo());
  }, [screen, part]);

  const forgetStep = (c: Circuit) => {
    try {
      sessionStorage.removeItem(`circuitplan:step:${c.title}`);
    } catch {
      // Storage blocked: nothing was remembered anyway.
    }
  };

  const openExample = (example: Circuit) => {
    forgetStep(example);
    openCircuit(example, null);
    go({ screen: 'check' });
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
      keepPhoto(prepared);
      keepAnswer(null);
      if (currentRoute().screen !== 'paste') go({ screen: 'snap' });
    } catch (e) {
      if (ticket === opening.current) setImageError(e instanceof ImageError ? e.message : "That image couldn't be opened. Try a JPG or PNG.");
    }
  }, [go]);
  useImagePaste(screen === 'start' || screen === 'snap' || screen === 'paste', openImage);

  const onRead = (result: ReadingResult, demo: boolean) => {
    forgetStep(result.circuit);
    openCircuit(result.circuit, { notes: result.notes, demo });
    keepAnswer(null);
    // Back from Check is the photo, not the box the answer was pasted into.
    go({ screen: 'check' }, screen === 'paste');
  };

  // ?debug swaps the start screen for the test circuits (DebugScreen.tsx).
  const debug = useMemo(() => new URLSearchParams(window.location.search).has('debug'), []);

  return (
    <div className="app" data-page={PAGES.has(screen) ? '' : undefined}>
      <header className="topbar">
        <button className="brand" onClick={() => go({ screen: 'start' })} aria-label="CircuitPlan, back to start">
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
            <button aria-current={screen === 'snap' || screen === 'paste' ? 'step' : undefined} onClick={() => go({ screen: photo ? 'snap' : 'start' })}>
              1 Snap
            </button>
            <button aria-current={screen === 'check' ? 'step' : undefined} onClick={() => circuit && go({ screen: 'check' })} aria-disabled={!circuit}>
              2 Check
            </button>
            <button aria-current={screen === 'build' ? 'step' : undefined} onClick={() => ready && go({ screen: 'build' })} aria-disabled={!ready}>
              3 Build
            </button>
          </nav>
        )}
        {circuit && (screen === 'check' || screen === 'build') && <span className="circuit-title">{circuit.title}</span>}
      </header>
      {(screen === 'snap' || screen === 'paste') && photo ? (
        <SnapScreen
          photo={photo}
          imageError={imageError}
          onImage={openImage}
          pasting={screen === 'paste'}
          onPasting={(on) => (on ? go({ screen: 'paste' }) : goBack({ screen: 'snap' }))}
          onRead={onRead}
        />
      ) : screen === 'part' && part ? (
        <PartPage key={part.id} item={part} onBack={() => goBack({ screen: 'parts' })} onReview={() => go({ screen: 'review' })} />
      ) : screen === 'parts' ? (
        <PartsGallery tab={partTab} onTab={setPartTab} onPart={openPart} />
      ) : screen === 'review' ? (
        <ReviewScreen />
      ) : screen === 'start' && debug ? (
        <DebugScreen
          onCheck={(c) => {
            openCircuit(c, null);
            go({ screen: 'check' });
          }}
        />
      ) : screen === 'start' || !circuit ? (
        <StartScreen onExample={openExample} onImage={openImage} onHow={openHow} onParts={openParts} imageError={imageError} />
      ) : screen === 'check' ? (
        <CheckScreen
          circuit={circuit}
          onChange={(c) => {
            setCircuit(c);
            setPassed(false);
          }}
          photo={reading ? photo?.url : undefined}
          notes={reading?.notes}
          demo={reading?.demo}
          onBuild={() => {
            // A circuit that was changed starts its build from the first step.
            if (!passed) forgetStep(circuit);
            setPassed(true);
            go({ screen: 'build' });
          }}
        />
      ) : (
        <BuildScreen circuit={circuit} onBack={() => goBack({ screen: 'check' })} onNew={() => go({ screen: 'start' })} />
      )}
    </div>
  );
}
