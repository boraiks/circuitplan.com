import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { emptyCircuit } from '../../core/src/circuit.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { decodeText, ImportError, isSchematicFile, LARGEST_FILE } from '../../core/src/files.ts';
import type { ReadingResult } from '../../core/src/reading.ts';
import { lazily } from './lazily.ts';
import { useImagePaste } from './read/drop.ts';
import { giveBuilt } from './read/give.ts';
import { counted } from './usage.ts';
import { ImageError, prepareImage } from './read/image.ts';
import type { PreparedImage } from './read/image.ts';
import { ThemeButton } from './ThemeButton.tsx';
import { ToTop, useScrolledPast } from './ToTop.tsx';
import { StartScreen } from './start/StartScreen.tsx';
import { ConnectIcon } from './connect/ConnectIcon.tsx';
import { Logo } from './Logo.tsx';
import { CommunityIcon, DrawIcon, HowIcon, Menu, PartsIcon } from './Menu.tsx';
import { ALL } from './parts/KindIcon.tsx';
import { Stages } from './Stages.tsx';
import { currentRoute, scrolledTo, useRoute } from './route.ts';
import type { Screen } from './route.ts';
import { asExample, forPartCards } from './check/cards.ts';
import { keepAnswer, keepBuilt, keepDrawing, keepGiven, keepPhoto, keepWires, keepWork, keptPhoto } from './work.ts';
import type { Handed, Work } from './work.ts';

// Every screen but the start page loads when it is first opened, so that the start page waits for
// none of them; and each is fetched once the start page is up, so that it opens at once later.
const CheckScreen = lazily(() => import('./check/CheckScreen.tsx').then((m) => m.CheckScreen));
const DrawScreen = lazily(() => import('./check/DrawScreen.tsx').then((m) => m.DrawScreen));
const SnapScreen = lazily(() => import('./read/SnapScreen.tsx').then((m) => m.SnapScreen));
const BuildScreen = lazily(() => import('./build/BuildScreen.tsx').then((m) => m.BuildScreen));
const PartRoute = lazily(() => import('./parts/PartRoute.tsx').then((m) => m.PartRoute));
const PartsCatalog = lazily(() => import('./parts/PartsCatalog.tsx').then((m) => m.PartsCatalog));
const ConnectScreen = lazily(() => import('./connect/ConnectScreen.tsx').then((m) => m.ConnectScreen));
const CommunityPage = lazily(() => import('./community/CommunityPage.tsx').then((m) => m.CommunityPage));
const ReviewScreen = lazily(() => import('./ReviewScreen.tsx').then((m) => m.ReviewScreen));
const SCREENS = [ConnectScreen, BuildScreen, CheckScreen, SnapScreen, DrawScreen, PartsCatalog, PartRoute, CommunityPage];
const PIECES: Partial<Record<Screen, { preload: () => Promise<unknown>; ready: () => boolean }>> = {
  connect: ConnectScreen, build: BuildScreen, check: CheckScreen, snap: SnapScreen, paste: SnapScreen, draw: DrawScreen, parts: PartsCatalog, part: PartRoute, community: CommunityPage, review: ReviewScreen,
};

const idle = () => new Promise<void>((done) => void ('requestIdleCallback' in window ? requestIdleCallback(() => done(), { timeout: 4000 }) : setTimeout(done, 1500)));
// What the boards of the start page and of Build are drawn with. Whether there really is 3D (has3d.ts) is not asked here:
// that alone can take the browser longer than all else before the first look. Then Connect, which most go on to: it is
// small, and the page's moving board leaves few idle moments.
const forBoards = async () => {
  await Promise.all([import('./data.ts'), 'WebGL2RenderingContext' in window ? import('./scene/BoardScene.ts') : null]);
  await ConnectScreen.preload();
};
// Once the page has loaded and what it shows, while the browser has nothing else to do: on a slow network, nothing
// fetched ahead holds that up.
function whenIdle(then: () => void, shown: () => Promise<unknown> = forBoards): void {
  const loaded = new Promise((done) => (document.readyState === 'complete' ? done(null) : window.addEventListener('load', done, { once: true })));
  Promise.all([loaded, shown()]).then(idle).then(then, () => {});
}
// One at a time, so that a tap is never behind all of them.
async function warmAll(): Promise<void> {
  for (const s of SCREENS) {
    await s.preload().catch(() => {});
    await idle();
  }
}

// Shown while a screen loads.
const loading = <main className="main" aria-busy="true" />;
// The test circuits, only for ?debug: loaded when asked for.
const DebugScreen = lazy(() => import('./DebugScreen.tsx').then((m) => ({ default: m.DebugScreen })));

// The start page's title, as in index.html: search engines may read either.
const START_TITLE = 'CircuitPlan: Schematic to Breadboard, Step by Step';

// The pages around a build; the other screens are its stages.
const PAGES = new Set<Screen>(['start', 'connect', 'parts', 'part', 'review', 'community']);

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
  // The Check screen asks nothing more about it: it can be shared from there.
  const [sharable, setSharable] = useState(false);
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
  // And one put together on the Connect screen goes back there.
  const connected = !!reading?.connected;
  const before: Screen = drawn ? 'draw' : 'check';
  useEffect(() => {
    if (drawn && circuit) keepDrawing(circuit);
  }, [drawn, circuit]);
  const takeDrawing = async () => {
    const [{ catalog }, { keptDrawing }] = await Promise.all([import('./data.ts'), import('./reopen.ts')]);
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
    let ours = false;
    Promise.all([import('../../core/src/share.ts'), import('./data.ts'), import('../../core/src/called.ts')]).then(
      ([{ fromShareCode, ShareError }, { catalog }, { fromConnect }]) =>
        fromShareCode(route.code ?? '', catalog).then((sent) => {
          ours = fromConnect(sent, catalog);
          return sent;
        }).catch((e: unknown) => {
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
        openCircuit(sent, { notes: [], demo: false, shared: true, ...(ours ? { fromConnect: true } : {}) });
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
    const on = screen === 'parts' ? 'Parts' : screen === 'community' ? 'Community' : screen === 'draw' ? 'Draw' : screen === 'connect' ? 'Connect' : screen === 'check' || screen === 'build' ? circuit?.title : undefined;
    document.title = on ? `${on} · CircuitPlan` : screen === 'start' ? START_TITLE : 'CircuitPlan';
  }, [screen, circuit?.title]);

  // The Connect screen opened by itself needs neither the whole catalog nor the 3D: they come after it.
  useEffect(() => whenIdle(() => void warmAll(), screen === 'connect' ? ConnectScreen.preload : undefined), []);
  // A pointer or a finger on a button that leads to Connect: it starts to load before the click is done.
  useEffect(() => {
    const warm = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('[data-warm]')) ConnectScreen.preload().catch(() => {});
    };
    const on = ['pointerover', 'touchstart', 'focusin'] as const;
    on.forEach((x) => window.addEventListener(x, warm, { passive: true }));
    return () => on.forEach((x) => window.removeEventListener(x, warm));
  }, []);
  // A screen is shown the moment it has come. React's Suspense would hold it back until the empty page had been there
  // for a third of a second. One that couldn't be loaded says so when it is drawn (Rescue.tsx).
  const piece = PIECES[screen];
  const [asked, setAsked] = useState<typeof piece>();
  const coming = !!piece && !piece.ready() && asked !== piece;
  useEffect(() => {
    if (!coming) return;
    let gone = false;
    const done = () => gone || setAsked(piece);
    piece.preload().then(done, done);
    return () => {
      gone = true;
    };
  }, [coming, piece]);
  // A student on Check is about to build: the worker that lays their board out (aside.ts) loads
  // meanwhile, so that a small board shows at once.
  useEffect(() => {
    if (screen === 'check' || screen === 'draw') whenIdle(() => void import('./build/aside.ts').then((a) => a.warmUp(), () => {}));
  }, [screen]);

  const openStart = () => {
    if (screen === 'start') return window.scrollTo({ top: 0, behavior: 'smooth' });
    go({ screen: 'start' });
  };
  const openDrawing = () => go({ screen: 'draw' });
  const openConnect = (have?: string[]) => go({ screen: 'connect', have });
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

  // A message about a file or a link that couldn't be opened is about that try: it is gone once
  // the student has moved on to another screen, and doesn't come back with the start page.
  useEffect(() => {
    if (screen !== 'start' && screen !== 'snap' && screen !== 'paste') setImageError('');
  }, [screen]);

  const openExample = (example: Circuit) => {
    forgetStep(example);
    openCircuit(asExample(example), null);
    counted('example');
    go({ screen: 'check' });
  };

  // What was put together on the Connect screen. The same circuit again is where it was left.
  const takeConnected = (c: Circuit, { moved, built }: Handed) => {
    // What was said of it when it was built is still so.
    if (connected && JSON.stringify(c) === JSON.stringify(circuit)) return setReading((r) => r && { ...r, moved: moved.length ? moved : r.moved, built });
    forgetStep(c);
    openCircuit(c, { notes: [], demo: false, connected: true, moved, built });
  };
  // The Connect screen has checked it, and said all there was to say.
  const buildConnected = (c: Circuit, handed: Handed) => {
    takeConnected(c, handed);
    keepBuilt(handed.built);
    counted('build', 'connect');
    setPassed(true);
    go({ screen: 'build' });
  };

  const changeCircuit = (c: Circuit) => {
    setCircuit(c);
    setPassed(false);
  };
  const openBuild = () => {
    // A circuit that was changed starts its build from the first step.
    if (circuit && !passed) forgetStep(circuit);
    if (circuit && reading && !reading.demo && !reading.shared && !reading.drawn && !reading.connected && !reading.file) giveBuilt(circuit);
    counted('build', !reading ? 'example' : reading.shared ? 'link' : reading.drawn ? 'draw' : reading.connected ? 'connect' : reading.file ? 'file' : reading.demo ? 'example' : 'photo');
    if (reading?.connected) keepBuilt(reading.built);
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
    // Which way round a part goes, or where its legs go, its own card on the Check screen asks.
    openCircuit(forPartCards(result.circuit), { notes: result.notes, demo });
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
          at={screen === 'start' || screen === 'draw' || screen === 'connect' || screen === 'community' ? screen : screen === 'parts' || screen === 'part' ? 'parts' : undefined}
          circuit={circuit?.parts.length && screen !== 'check' && screen !== 'draw' && screen !== 'build' && !(screen === 'connect' && connected) ? circuit.title : undefined}
          sharing={circuit && (screen === 'build' || (screen === 'check' && sharable)) ? { circuit, community: screen === 'build' } : undefined}
          onCircuit={() => go({ screen: ready ? 'build' : before })}
          onConnect={() => openConnect()}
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
            <button className="nav-link" aria-current={screen === 'connect' ? 'page' : undefined} data-warm onClick={() => openConnect()}>
              <span className="nav-dot">
                <ConnectIcon />
              </span>
              Connect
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
          ) : connected ? (
            <Stages names={['Connect', 'Check', 'Build']} at={screen === 'build' ? 2 : 1} open={[true, true, ready]} onOpen={(i) => go({ screen: i === 2 ? 'build' : i === 1 ? 'check' : 'connect' })} />
          ) : (
            <Stages
              names={[reading?.fromConnect ? 'Connect' : 'Snap', 'Check', 'Build']}
              at={screen === 'check' || screen === 'shared' ? 1 : screen === 'build' ? 2 : 0}
              open={[true, !!circuit && !drawn, ready && !drawn]}
              onOpen={(i) => go({ screen: i === 2 ? 'build' : i === 1 ? 'check' : reading?.fromConnect ? 'connect' : photo ? 'snap' : 'start' })}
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
        {coming ? (
          loading
        ) : (screen === 'snap' || screen === 'paste') && photo ? (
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
          <PartRoute key={route.part} id={route.part ?? ''} onMissing={() => go({ screen: 'parts' }, true)} onBack={() => goBack({ screen: 'parts' })} onReview={() => go({ screen: 'review' })} onConnect={(id) => openConnect([id])} />
        ) : screen === 'connect' ? (
          <ConnectScreen
            have={route.have}
            onTaken={() => go({ screen: 'connect' }, true)}
            onBuild={buildConnected}
            onCheck={(c, handed) => {
              takeConnected(c, handed);
              go({ screen: 'check' });
            }}
            onDraw={openDrawing}
          />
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
        ) : screen === 'start' || !circuit ? (
          <StartScreen
            onExample={openExample}
            onFiles={openFiles}
            onDraw={openDrawing}
            onConnect={openConnect}
            onHow={openHow}
            onParts={openParts}
            imageError={imageError}
          />
        ) : screen === 'check' ? (
          <CheckScreen
            circuit={circuit}
            onChange={changeCircuit}
            photo={reading && !reading.shared && !reading.file && !drawn && !connected ? (photo ?? undefined) : undefined}
            same={same}
            onSame={setSame}
            example={!reading || connected}
            notes={reading?.notes}
            demo={reading?.demo}
            shared={reading?.shared}
            file={reading?.file}
            left={reading?.left}
            unsure={reading?.unsure}
            onReading={(change) => setReading((r) => r && { ...r, ...change })}
            onBuild={openBuild}
            aiRead={!!reading && !reading.shared && !reading.file && !reading.drawn && !connected}
            onSharable={setSharable}
          />
        ) : screen === 'draw' ? (
          <DrawScreen circuit={circuit} onChange={changeCircuit} onBuild={openBuild} />
        ) : (
          <BuildScreen circuit={circuit} from={drawn ? 'your drawing' : connected ? 'Connect' : 'Check'} shared={!!reading?.shared} connected={connected} moved={reading?.moved} onBack={() => goBack({ screen: connected ? 'connect' : before })} onNew={(toConnect) => go({ screen: toConnect ? 'connect' : 'start' })} />
        )}
      </Suspense>
      {PAGES.has(screen) && screen !== 'connect' && <ToTop />}
    </div>
  );
}
