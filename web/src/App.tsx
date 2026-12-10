import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { RailOrder } from '../../core/src/board.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { emptyCircuit } from '../../core/src/draw.ts';
import { decodeText, importSchematic, ImportError, isSchematicFile, LARGEST_FILE } from '../../core/src/import.ts';
import type { Placement, WireStyle } from '../../core/src/place.ts';
import type { ReadingResult } from '../../core/src/reading.ts';
import { ShareError, fromShareCode } from '../../core/src/share.ts';
import type { BuildStep } from '../../core/src/steps.ts';
import { catalog, flatFit, prepare } from './data.ts';
import type { FlatFit, Prepared } from './data.ts';
import { checkFlatFit } from './flatCheck.ts';
import { CheckScreen } from './check/CheckScreen.tsx';
import { DrawScreen } from './check/DrawScreen.tsx';
import { useImagePaste } from './read/drop.ts';
import { giveBuilt } from './read/give.ts';
import { counted } from './usage.ts';
import { ImageError, prepareImage } from './read/image.ts';
import type { PreparedImage } from './read/image.ts';
import { SnapScreen } from './read/SnapScreen.tsx';
import { ThemeButton } from './ThemeButton.tsx';
import { ToTop, useScrolledPast } from './ToTop.tsx';
import { StartScreen } from './StartScreen.tsx';
import { Logo } from './Logo.tsx';
import { CommunityPage } from './CommunityPage.tsx';
import { CommunityIcon, DrawIcon, HowIcon, Menu, PartsIcon } from './Menu.tsx';
import { library } from './parts/list.ts';
import { PartPage } from './parts/PartPage.tsx';
import { ALL } from './parts/KindIcon.tsx';
import { PartsCatalog } from './parts/PartsCatalog.tsx';
import { ReviewScreen } from './ReviewScreen.tsx';
import { SceneView } from './SceneView.tsx';
import { BuildFeedback } from './BuildFeedback.tsx';
import { ShareButton } from './ShareButton.tsx';
import { Stages } from './Stages.tsx';
import { StepCard } from './StepCard.tsx';
import { currentRoute, scrolledTo, useRoute } from './route.ts';
import type { Screen } from './route.ts';
import { FINISH_MS } from './scene/finish.ts';
import type { ViewMode } from './scene/BoardScene.ts';
import { has3D } from './scene/has3d.ts';
import { keepAnswer, keepDrawing, keepGiven, keepPhoto, keepRails, keepWires, keepWork, keptDrawing, keptPhoto, keptRails, keptWires, keptWork } from './work.ts';
import type { Work } from './work.ts';

// The test circuits, only for ?debug: loaded when asked for.
const DebugScreen = lazy(() => import('./DebugScreen.tsx').then((m) => ({ default: m.DebugScreen })));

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
const PAGES = new Set<Screen>(['start', 'parts', 'part', 'review', 'community']);

// The review page used to be opened with ?review, and links to it still are.
if (new URLSearchParams(window.location.search).has('review')) window.history.replaceState(null, '', `${window.location.pathname}#/review`);

// Laying the circuit out can still fail for a circuit the Check screen let through (a board
// too small, say). Then Build says so instead of breaking.
function BuildScreen({ circuit, from, shared, onBack, onNew }: { circuit: Circuit; from: string; shared: boolean; onBack: () => void; onNew: () => void }) {
  // The wires the student has, jumper wires unless they have said so: the board is laid out
  // again when they change them.
  const [wires, setWires] = useState<WireStyle>(keptWires);
  const chooseWires = (w: WireStyle) => {
    setWires(w);
    keepWires(w);
  };
  // Whether flat wires fit this circuit: worked out at once for a student who builds with them,
  // otherwise in the background, so that the choice is ready, or shut, before they make it.
  const [checked, setChecked] = useState<{ circuit: Circuit; fit: FlatFit } | undefined>(() => (keptWires() === 'flat' ? { circuit, fit: flatFit(circuit) } : undefined));
  const fit: FlatFit = checked?.circuit === circuit ? checked.fit : { kind: 'checking' };
  useEffect(() => {
    if (checked?.circuit === circuit) return;
    return checkFlatFit(circuit, (found) => setChecked({ circuit, fit: found }));
  }, [circuit, checked]);
  // Laid out for jumper wires only when that board is shown.
  const jumper = useMemo(() => {
    let laid: Prepared | { error: string } | undefined;
    return () =>
      (laid ??= (() => {
        try {
          return prepare(circuit);
        } catch (e) {
          return { error: e instanceof Error ? e.message : String(e) };
        }
      })());
  }, [circuit]);
  const shown: WireStyle = wires === 'flat' && fit.kind === 'fits' ? 'flat' : 'jumper';
  const prepared = fit.kind === 'fits' && shown === 'flat' ? fit.prepared : jumper();
  if ('error' in prepared) {
    return (
      <main className="main">
        <section className="panel step-panel build-error" role="alert">
          <h1 className="title">This circuit can't be laid out yet</h1>
          <div className="detail">{prepared.error}</div>
          <div>
            <button className="btn next" onClick={onBack}>
              Back to {from}
            </button>
          </div>
        </section>
      </main>
    );
  }
  return <BuildBoard circuit={circuit} shared={shared} placement={prepared.placement} steps={prepared.steps} wires={shown} onWires={chooseWires} flat={fit} onNew={onNew} />;
}

function BuildBoard({ circuit, shared, placement, steps, wires, onWires, flat, onNew }: { circuit: Circuit; shared: boolean; placement: Placement; steps: BuildStep[]; wires: WireStyle; onWires: (w: WireStyle) => void; flat: FlatFit; onNew: () => void }) {
  const [index, setIndex] = useRememberedStep(`circuitplan:step:${circuit.title}`, steps.length);
  const [view, setView] = useState<ViewMode>('tilted');
  const [rails, setRails] = useState(keptRails);
  const shot = useRef<(() => string) | null>(null);
  useScreenAwake();

  // No further than the first step until the student has said what their board looks like.
  const last = rails ? steps.length - 1 : 0;
  const shown = Math.min(index, last);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), [setIndex]);
  const next = useCallback(() => setIndex((i) => Math.min(last, i + 1)), [setIndex, last]);
  const chooseRails = (order: RailOrder) => {
    setRails(order);
    keepRails(order);
  };
  // A phone gives one short tap as the tick lands: once, not again after a look back.
  const arrival = useRef({ from: shown, felt: false, counted: false });
  useEffect(() => {
    const a = arrival.current;
    const arrived = !!steps[shown].finish && a.from < shown;
    a.from = shown;
    // A build that got to its last step, once each time it is opened.
    if (arrived && !a.counted) {
      a.counted = true;
      counted('built');
    }
    if (!arrived || a.felt) return;
    const timer = setTimeout(() => {
      a.felt = true;
      navigator.vibrate?.(20);
    }, FINISH_MS);
    return () => clearTimeout(timer);
  }, [shown, steps]);
  // A finished build starts at its first step the next time it is opened.
  const startOver = () => {
    setIndex(0);
    setTimeout(onNew);
  };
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
    <main className="main build">
      <section className="panel scene-panel" aria-label="Breadboard">
        <SceneView placement={placement} steps={steps} index={shown} view={view} rails={rails} shot={shot} />
        <ShareButton circuit={circuit} />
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
        key={shown}
        steps={steps}
        index={shown}
        onBack={back}
        onNext={next}
        rails={rails}
        onRails={chooseRails}
        wires={wires}
        onWires={onWires}
        flat={flat}
        onPicture={has3D ? () => savePicture(shot.current, circuit.title) : undefined}
        feedback={<BuildFeedback circuit={circuit} shared={shared} />}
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

// A new circuit starts its build from the first step.
function forgetStep(c: Circuit): void {
  try {
    sessionStorage.removeItem(`circuitplan:step:${c.title}`);
  } catch {
    // Storage blocked: nothing was remembered anyway.
  }
}

export function App() {
  const { route, go, goBack } = useRoute();
  const [saved] = useState(keptWork);
  const [circuit, setCircuit] = useState<Circuit | null>(saved?.circuit ?? null);
  // Build only opens for a circuit that went through the Check screen. A change takes it back there.
  const [passed, setPassed] = useState(saved?.passed ?? false);
  const [reading, setReading] = useState<Work['reading']>(saved?.reading ?? null);
  const [same, setSame] = useState<Record<string, string>>(saved?.same ?? {});
  const [photo, setPhoto] = useState<PreparedImage | null>(keptPhoto);
  const [imageError, setImageError] = useState('');
  const opening = useRef(0);
  const [partTab, setPartTab] = useState(ALL);

  useEffect(() => keepWork(circuit && { circuit, passed, reading, same }), [circuit, passed, reading, same]);

  const openCircuit = (next: Circuit, from: Work['reading']) => {
    setCircuit(next);
    setPassed(false);
    setReading(from);
    setSame({});
  };
  const ready = !!circuit && passed;
  // A circuit of the student's own is drawn where others are checked.
  const drawn = !!reading?.drawn;
  const before: Screen = drawn ? 'draw' : 'check';
  useEffect(() => {
    if (drawn && circuit) keepDrawing(circuit);
  }, [drawn, circuit]);
  const takeDrawing = () => {
    const mine = keptDrawing() ?? emptyCircuit('My circuit');
    forgetStep(mine);
    openCircuit(mine, { notes: [], demo: false, drawn: true });
    counted('draw');
  };
  useEffect(() => {
    if (route.screen === 'draw' && !drawn) takeDrawing();
  }, [route, drawn]);

  // A link someone sent: the circuit in it goes to Check, like any other. From there on it is
  // kept in the tab, and the address is the Check screen's. A link made for flat wires builds
  // with them, until the student picks jumper wires again.
  useEffect(() => {
    if (route.screen !== 'shared') return;
    let gone = false;
    fromShareCode(route.code ?? '', catalog).then(
      (sent) => {
        if (gone) return;
        if (route.flat) keepWires('flat');
        forgetStep(sent);
        openCircuit(sent, { notes: [], demo: false, shared: true });
        setImageError('');
        go({ screen: 'check' }, true);
      },
      (e) => {
        if (gone) return;
        setImageError(e instanceof ShareError ? e.message : "This link couldn't be opened.");
        go({ screen: 'start' }, true);
      },
    );
    return () => {
      gone = true;
    };
  }, [route, go]);

  // An address can ask for a screen that has nothing to show yet.
  const part = route.screen === 'part' ? library.find((i) => i.id === route.part) : undefined;
  const screen: Screen =
    route.screen === 'part' && !part
      ? 'parts'
      : (route.screen === 'snap' || route.screen === 'paste') && !photo
        ? 'start'
        : (route.screen === 'check' || route.screen === 'build') && !circuit
          ? 'start'
          : route.screen === 'check' || (route.screen === 'build' && !ready)
            ? before
            : route.screen;
  useEffect(() => {
    if (screen !== route.screen) go({ screen }, true);
  }, [screen, route, go]);

  useEffect(() => {
    const on = screen === 'parts' ? 'Parts' : screen === 'community' ? 'Community' : screen === 'part' ? part?.name : screen === 'draw' ? 'Draw' : screen === 'check' || screen === 'build' ? circuit?.title : undefined;
    document.title = on ? `${on} · CircuitPlan` : 'CircuitPlan';
  }, [screen, part, circuit?.title]);

  const openStart = () => {
    if (screen === 'start') return window.scrollTo({ top: 0, behavior: 'smooth' });
    go({ screen: 'start' });
  };
  const openDrawing = () => go({ screen: 'draw' });
  const openParts = () => go({ screen: 'parts' });
  const openCommunity = () => go({ screen: 'community' });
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

  const openExample = (example: Circuit) => {
    forgetStep(example);
    openCircuit(example, null);
    counted('example');
    go({ screen: 'check' });
  };

  const changeCircuit = (c: Circuit) => {
    setCircuit(c);
    setPassed(false);
  };
  const openBuild = () => {
    // A circuit that was changed starts its build from the first step.
    if (circuit && !passed) forgetStep(circuit);
    if (circuit && reading && !reading.demo && !reading.shared && !reading.drawn && !reading.file) giveBuilt(circuit);
    counted('build', !reading ? 'example' : reading.shared ? 'link' : reading.drawn ? 'draw' : reading.file ? 'file' : reading.demo ? 'example' : 'photo');
    setPassed(true);
    go({ screen: 'build' });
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
      keepGiven(null);
      if (currentRoute().screen !== 'paste') go({ screen: 'snap' });
    } catch (e) {
      if (ticket === opening.current) setImageError(e instanceof ImageError ? e.message : "That image couldn't be opened. Try a JPG or PNG.");
    }
  }, [go]);
  useImagePaste(screen === 'start' || screen === 'snap' || screen === 'paste', openImage);

  // An LTspice or KiCad file, or a SPICE netlist, read right here without AI. LTspice symbol files
  // (.asy) may come along with the schematic, and model files (.lib) with a netlist.
  const openSchematic = useCallback(async (files: File[]) => {
    const ticket = ++opening.current;
    setImageError('');
    try {
      const wanted = files.filter((f) => isSchematicFile(f.name));
      if (wanted.some((f) => f.size > LARGEST_FILE)) throw new ImportError('That file is too big for a schematic.');
      const opened = await Promise.all(wanted.map(async (f) => ({ name: f.name, text: decodeText(new Uint8Array(await f.arrayBuffer())) })));
      if (ticket !== opening.current) return;
      const result = importSchematic(opened, catalog);
      forgetStep(result.circuit);
      openCircuit(result.circuit, { notes: result.notes, demo: false, file: result.from });
      counted('file', result.from.toLowerCase());
      go({ screen: 'check' });
    } catch (e) {
      if (ticket !== opening.current) return;
      if (!(e instanceof ImportError)) console.error(e);
      setImageError(e instanceof ImportError ? e.message : "That file couldn't be opened.");
    }
  }, [go]);

  // From a drop or a file picker: a picture goes to the reader, schematic files are read here.
  const openFiles = useCallback(
    (files: File[]) => {
      if (files.some((f) => isSchematicFile(f.name))) void openSchematic(files);
      else if (files[0]) void openImage(files[0]);
    },
    [openImage, openSchematic],
  );

  const onRead = (result: ReadingResult, demo: boolean, upright?: PreparedImage) => {
    // A page read upright is shown upright, where the Check screen points at its parts.
    if (upright) {
      setPhoto((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return upright;
      });
      keepPhoto(upright);
    }
    forgetStep(result.circuit);
    openCircuit(result.circuit, { notes: result.notes, demo });
    keepAnswer(null);
    // Back from Check is the photo, not the box the answer was pasted into.
    go({ screen: 'check' }, screen === 'paste');
  };

  // ?debug swaps the start screen for the test circuits (DebugScreen.tsx).
  const debug = useMemo(() => new URLSearchParams(window.location.search).has('debug'), []);
  // The bar stays at the top of a page, with a line under it once the page is scrolled.
  const scrolled = useScrolledPast(0);

  return (
    <div className="app" data-page={PAGES.has(screen) ? '' : undefined}>
      <header className="topbar" data-scrolled={scrolled || undefined}>
        <Menu
          at={screen === 'start' || screen === 'draw' || screen === 'community' ? screen : screen === 'parts' || screen === 'part' ? 'parts' : undefined}
          circuit={circuit?.parts.length && screen !== 'check' && screen !== 'draw' && screen !== 'build' ? circuit.title : undefined}
          building={circuit && screen === 'build' ? circuit : undefined}
          onCircuit={() => go({ screen: ready ? 'build' : before })}
          onNew={openStart}
          onDraw={openDrawing}
          onHow={openHow}
          onParts={openParts}
          onCommunity={openCommunity}
        />
        <button className="brand" onClick={openStart} aria-label="CircuitPlan, back to start">
          <Logo />
          <span className="wordmark">CircuitPlan</span>
        </button>
        {PAGES.has(screen) && (
          <nav className="pages" aria-label="Pages">
            <button className="nav-link" onClick={openHow}>
              <span className="nav-dot">
                <HowIcon />
              </span>
              How it works
            </button>
            <button className="nav-link" onClick={openDrawing}>
              <span className="nav-dot">
                <DrawIcon />
              </span>
              Draw
            </button>
            <button className="nav-link" aria-current={screen === 'parts' || screen === 'part' ? 'page' : undefined} onClick={openParts}>
              <span className="nav-dot">
                <PartsIcon />
              </span>
              Parts
            </button>
            <button className="nav-link" aria-current={screen === 'community' ? 'page' : undefined} onClick={openCommunity}>
              <span className="nav-dot">
                <CommunityIcon />
              </span>
              Community
            </button>
          </nav>
        )}
        {PAGES.has(screen) && <ThemeButton />}
        {!PAGES.has(screen) && (
          screen === 'draw' || (screen === 'build' && drawn) ? (
            <Stages names={['Draw', 'Build']} at={screen === 'build' ? 1 : 0} open={[true, ready]} onOpen={(i) => go({ screen: i === 1 ? 'build' : 'draw' })} />
          ) : (
            <Stages
              names={['Snap', 'Check', 'Build']}
              at={screen === 'check' || screen === 'shared' ? 1 : screen === 'build' ? 2 : 0}
              open={[true, !!circuit && !drawn, ready && !drawn]}
              onOpen={(i) => go({ screen: i === 2 ? 'build' : i === 1 ? 'check' : photo ? 'snap' : 'start' })}
            />
          )
        )}
        {!PAGES.has(screen) && (
          <div className="topbar-end">
            {circuit && (screen === 'check' || screen === 'build') && <span className="circuit-title">{circuit.title}</span>}
            <ThemeButton />
          </div>
        )}
      </header>
      {(screen === 'snap' || screen === 'paste') && photo ? (
        <SnapScreen
          photo={photo}
          imageError={imageError}
          onFiles={openFiles}
          pasting={screen === 'paste'}
          onPasting={(on) => (on ? go({ screen: 'paste' }) : goBack({ screen: 'snap' }))}
          onRead={onRead}
        />
      ) : screen === 'shared' ? (
        <main className="main" aria-busy="true" />
      ) : screen === 'part' && part ? (
        <PartPage key={part.id} item={part} onBack={() => goBack({ screen: 'parts' })} onReview={() => go({ screen: 'review' })} />
      ) : screen === 'community' ? (
        <CommunityPage onOpen={(code) => go({ screen: 'shared', code })} />
      ) : screen === 'parts' ? (
        <PartsCatalog tab={partTab} onTab={setPartTab} onPart={openPart} />
      ) : screen === 'review' ? (
        <ReviewScreen />
      ) : screen === 'start' && debug ? (
        <Suspense fallback={<main className="main" aria-busy="true" />}>
          <DebugScreen
            onCheck={(c) => {
              openCircuit(c, null);
              go({ screen: 'check' });
            }}
          />
        </Suspense>
      ) : screen === 'draw' && !(drawn && circuit) ? (
        <main className="main" aria-busy="true" />
      ) : screen === 'start' || !circuit ? (
        <StartScreen onExample={openExample} onFiles={openFiles} onDraw={openDrawing} onHow={openHow} onParts={openParts} imageError={imageError} />
      ) : screen === 'check' ? (
        <CheckScreen
          circuit={circuit}
          onChange={changeCircuit}
          photo={reading && !reading.shared && !reading.file && !drawn ? (photo ?? undefined) : undefined}
          same={same}
          onSame={setSame}
          example={!reading}
          notes={reading?.notes}
          demo={reading?.demo}
          shared={reading?.shared}
          file={reading?.file}
          onBuild={openBuild}
        />
      ) : screen === 'draw' ? (
        <DrawScreen circuit={circuit} onChange={changeCircuit} onBuild={openBuild} />
      ) : (
        <BuildScreen circuit={circuit} from={drawn ? 'your drawing' : 'Check'} shared={!!reading?.shared} onBack={() => goBack({ screen: before })} onNew={() => go({ screen: 'start' })} />
      )}
      {PAGES.has(screen) && <ToTop />}
    </div>
  );
}
