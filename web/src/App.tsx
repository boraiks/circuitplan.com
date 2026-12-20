import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Circuit } from '../../core/src/circuit.ts';
import { emptyCircuit } from '../../core/src/draw.ts';
import { decodeText, isSchematicFile, LARGEST_FILE } from '../../core/src/files.ts';
import type { ReadingResult } from '../../core/src/reading.ts';
import { ImportError } from '../../core/src/wires.ts';
import { lazily } from './lazily.ts';
import { useImagePaste } from './read/drop.ts';
import { giveBuilt } from './read/give.ts';
import { counted } from './usage.ts';
import { ImageError, prepareImage } from './read/image.ts';
import type { PreparedImage } from './read/image.ts';
import { ThemeButton } from './ThemeButton.tsx';
import { ToTop, useScrolledPast } from './ToTop.tsx';
import { StartScreen } from './StartScreen.tsx';
import { Logo } from './Logo.tsx';
import { CommunityIcon, DrawIcon, HowIcon, Menu, PartsIcon } from './Menu.tsx';
import { ALL } from './parts/KindIcon.tsx';
import { has3D } from './scene/has3d.ts';
import { Stages } from './Stages.tsx';
import { currentRoute, scrolledTo, useRoute } from './route.ts';
import type { Screen } from './route.ts';
import { keepAnswer, keepDrawing, keepGiven, keepNextGoal, keepPhoto, keepWires, keepWork, keptDrawing, keptNextGoal, keptPhoto } from './work.ts';
import type { Goal, Work } from './work.ts';

// Every screen but the start page loads when it is first opened, so that the start page waits for
// none of them; and each is fetched once the start page is up, so that it opens at once later.
const CheckScreen = lazily(() => import('./check/CheckScreen.tsx').then((m) => m.CheckScreen));
const DrawScreen = lazily(() => import('./check/DrawScreen.tsx').then((m) => m.DrawScreen));
const SnapScreen = lazily(() => import('./read/SnapScreen.tsx').then((m) => m.SnapScreen));
const BuildScreen = lazily(() => import('./BuildScreen.tsx').then((m) => m.BuildScreen));
const PartRoute = lazily(() => import('./parts/PartRoute.tsx').then((m) => m.PartRoute));
const PartsCatalog = lazily(() => import('./parts/PartsCatalog.tsx').then((m) => m.PartsCatalog));
const CommunityPage = lazily(() => import('./CommunityPage.tsx').then((m) => m.CommunityPage));
const ReviewScreen = lazily(() => import('./ReviewScreen.tsx').then((m) => m.ReviewScreen));
const SCREENS = [CheckScreen, SnapScreen, BuildScreen, DrawScreen, PartsCatalog, PartRoute, CommunityPage];

// Once the page and its board have loaded (the catalog, and the 3D where there is 3D), while the
// browser has nothing else to do: on a slow network, nothing fetched ahead holds the board up.
function whenIdle(then: () => void): void {
  const idle = () => ('requestIdleCallback' in window ? requestIdleCallback(then, { timeout: 4000 }) : setTimeout(then, 1500));
  const loaded = new Promise((done) => (document.readyState === 'complete' ? done(null) : window.addEventListener('load', done, { once: true })));
  Promise.all([loaded, import('./data.ts'), has3D ? import('./scene/BoardScene.ts') : null]).then(idle, () => {});
}

// Shown while a screen loads.
const loading = <main className="main" aria-busy="true" />;
// The test circuits, only for ?debug: loaded when asked for.
const DebugScreen = lazy(() => import('./DebugScreen.tsx').then((m) => ({ default: m.DebugScreen })));

// The start page's title, as in index.html: search engines may read either.
const START_TITLE = 'CircuitPlan: Schematic to Breadboard, Step by Step';

// The pages around a build; the other screens are its stages.
const PAGES = new Set<Screen>(['start', 'checker', 'parts', 'part', 'review', 'community']);

// The review page used to be opened with ?review, and links to it still are.
if (new URLSearchParams(window.location.search).has('review')) window.history.replaceState(null, '', `${window.location.pathname}#/review`);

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

export function App({ saved }: { saved: Work | null }) {
  const { route, go, goBack } = useRoute();
  const [circuit, setCircuit] = useState<Circuit | null>(saved?.circuit ?? null);
  // Build only opens for a circuit that went through the Check screen. A change takes it back there.
  const [passed, setPassed] = useState(saved?.passed ?? false);
  const [reading, setReading] = useState<Work['reading']>(saved?.reading ?? null);
  const [same, setSame] = useState<Record<string, string>>(saved?.same ?? {});
  // To build it, or only to have the schematic checked.
  const [goal, setGoal] = useState<Goal>(saved?.goal ?? 'build');
  const [photo, setPhoto] = useState<PreparedImage | null>(keptPhoto);
  const [imageError, setImageError] = useState('');
  const opening = useRef(0);
  const [partTab, setPartTab] = useState(ALL);

  useEffect(() => keepWork(circuit && { circuit, passed, reading, same, goal }), [circuit, passed, reading, same, goal]);

  // A circuit opened from the checker page is there to be checked; from anywhere else, to be built.
  useEffect(() => {
    if (route.screen === 'checker' || route.screen === 'start') keepNextGoal(route.screen === 'checker' ? 'check' : 'build');
  }, [route.screen]);

  const openCircuit = (next: Circuit, from: Work['reading'], to: Goal = keptNextGoal()) => {
    setCircuit(next);
    setPassed(false);
    setReading(from);
    setSame({});
    setGoal(to);
  };
  const ready = !!circuit && passed;
  // A circuit of the student's own is drawn where others are checked.
  const drawn = !!reading?.drawn;
  const before: Screen = drawn ? 'draw' : 'check';
  useEffect(() => {
    if (drawn && circuit) keepDrawing(circuit);
  }, [drawn, circuit]);
  const takeDrawing = async () => {
    const { catalog } = await import('./data.ts');
    const mine = keptDrawing(catalog) ?? emptyCircuit('My circuit');
    forgetStep(mine);
    openCircuit(mine, { notes: [], demo: false, drawn: true });
    counted('draw');
  };
  useEffect(() => {
    if (route.screen === 'draw' && !drawn) void takeDrawing();
  }, [route, drawn]);

  // A link someone sent: the circuit in it goes to Check, like any other. From there on it is
  // kept in the tab, and the address is the Check screen's. A link made for flat wires builds
  // with them, until the student picks jumper wires again.
  useEffect(() => {
    if (route.screen !== 'shared') return;
    let gone = false;
    Promise.all([import('../../core/src/share.ts'), import('./data.ts')]).then(
      ([{ fromShareCode, ShareError }, { catalog }]) =>
        fromShareCode(route.code ?? '', catalog).catch((e: unknown) => {
          throw new Error(e instanceof ShareError ? e.message : "This link couldn't be opened.");
        }),
      () => {
        throw new Error("This link couldn't be opened.");
      },
    ).then(
      (sent) => {
        if (gone) return;
        if (route.flat) keepWires('flat');
        forgetStep(sent);
        openCircuit(sent, { notes: [], demo: false, shared: true }, route.check ? 'check' : 'build');
        setImageError('');
        go({ screen: 'check' }, true);
      },
      (e) => {
        if (gone) return;
        setImageError(e instanceof Error ? e.message : "This link couldn't be opened.");
        go({ screen: 'start' }, true);
      },
    );
    return () => {
      gone = true;
    };
  }, [route, go]);

  // An address can ask for a screen that has nothing to show yet. (A part that isn't there is
  // found out by its page, PartRoute.)
  const screen: Screen =
    (route.screen === 'snap' || route.screen === 'paste') && !photo
      ? 'start'
      : (route.screen === 'check' || route.screen === 'build') && !circuit
        ? 'start'
        : route.screen === 'check' || (route.screen === 'build' && !ready)
          ? before
          : route.screen;
  useEffect(() => {
    if (screen !== route.screen) go({ screen }, true);
  }, [screen, route, go]);

  // A part's page names itself.
  useEffect(() => {
    if (screen === 'part') return;
    const on = screen === 'checker' ? 'Schematic check' : screen === 'parts' ? 'Parts' : screen === 'community' ? 'Community' : screen === 'draw' ? 'Draw' : screen === 'check' || screen === 'build' ? circuit?.title : undefined;
    document.title = on ? `${on} · CircuitPlan` : screen === 'start' ? START_TITLE : 'CircuitPlan';
  }, [screen, circuit?.title]);

  useEffect(() => whenIdle(() => SCREENS.forEach((s) => void s.preload().catch(() => {}))), []);
  // A student on Check is about to build: the worker that lays their board out (aside.ts) loads
  // meanwhile, so that a small board shows at once.
  useEffect(() => {
    if (screen === 'check' || screen === 'draw') whenIdle(() => void import('./aside.ts').then((a) => a.warmUp(), () => {}));
  }, [screen]);

  const openStart = () => {
    if (screen === 'start') return window.scrollTo({ top: 0, behavior: 'smooth' });
    go({ screen: 'start' });
  };
  // A drawing already there goes on to be built or checked, as the page it is opened from says.
  const openDrawing = () => {
    if (drawn && (screen === 'start' || screen === 'checker')) setGoal(screen === 'checker' ? 'check' : 'build');
    go({ screen: 'draw' });
  };
  const openChecker = () => go({ screen: 'checker' });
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
  }, [screen, route.part]);

  // The mistake examples on the checker page are not counted with the examples to build.
  const openExample = (example: Circuit, count = true) => {
    forgetStep(example);
    openCircuit(example, null);
    if (count) counted('example');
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
      const [{ importSchematic }, { catalog }] = await Promise.all([import('../../core/src/import.ts'), import('./data.ts')]);
      if (ticket !== opening.current) return;
      const result = importSchematic(opened, catalog);
      forgetStep(result.circuit);
      openCircuit(result.circuit, { notes: result.notes, demo: false, file: result.from, ...(result.left.length ? { left: result.left } : {}) });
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
      <Suspense fallback={loading}>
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
          loading
        ) : screen === 'part' ? (
          <PartRoute key={route.part} id={route.part ?? ''} onMissing={() => go({ screen: 'parts' }, true)} onBack={() => goBack({ screen: 'parts' })} onReview={() => go({ screen: 'review' })} />
        ) : screen === 'community' ? (
          <CommunityPage onOpen={(code) => go({ screen: 'shared', code })} />
        ) : screen === 'parts' ? (
          <PartsCatalog tab={partTab} onTab={setPartTab} onPart={openPart} />
        ) : screen === 'review' ? (
          <ReviewScreen />
        ) : screen === 'start' && debug ? (
          <DebugScreen
            onCheck={(c) => {
              openCircuit(c, null);
              go({ screen: 'check' });
            }}
          />
        ) : screen === 'draw' && !(drawn && circuit) ? (
          loading
        ) : screen === 'start' || screen === 'checker' || !circuit ? (
          <StartScreen
            checker={screen === 'checker'}
            onExample={(c) => openExample(c, screen !== 'checker')}
            onChecker={openChecker}
            onFiles={openFiles}
            onDraw={openDrawing}
            onHow={openHow}
            onParts={openParts}
            imageError={imageError}
          />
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
            left={reading?.left}
            onReading={(change) => setReading((r) => r && { ...r, ...change })}
            onBuild={openBuild}
            goal={goal}
            onGoal={setGoal}
            aiRead={!!reading && !reading.shared && !reading.file && !reading.drawn}
          />
        ) : screen === 'draw' ? (
          <DrawScreen circuit={circuit} onChange={changeCircuit} onBuild={openBuild} goal={goal} onGoal={setGoal} />
        ) : (
          <BuildScreen circuit={circuit} from={drawn ? 'your drawing' : 'Check'} shared={!!reading?.shared} onBack={() => goBack({ screen: before })} onNew={() => go({ screen: 'start' })} />
        )}
      </Suspense>
      {PAGES.has(screen) && <ToTop />}
    </div>
  );
}
