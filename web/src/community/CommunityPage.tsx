// Circuits people posted from the Share button, the newest first or the most built. One opens on
// the Check screen, as any shared link does. A post this browser reported is not shown to it again,
// only a note with a way to take the report back. A card shows the schematic, and its arrow turns
// it to the finished breadboard and back, as does a finger drawn sideways across the picture; its
// share button copies the post's short link.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { Circuit } from '../../../core/src/circuit.ts';
import { fromShareCode } from '../../../core/src/share.ts';
import { TOPICS } from '../../../server/protocol.ts';
import type { Counts, Posted, Sort, Topic } from '../../../server/protocol.ts';
import { boardPicture, letGo } from './boardPicture.ts';
import { MiniSchematic } from '../check/MiniSchematic.tsx';
import { LitLogo } from '../Logo.tsx';
import { Icon } from '../parts/KindIcon.tsx';
import { communityPage, isMarked, markCircuit, partsLine, unmarkCircuit } from './community.ts';
import { catalog } from '../data.ts';
import { copyText } from '../read/clipboard.ts';
import { has3D } from '../scene/has3d.ts';
import { ShareIcon } from '../ShareButton.tsx';
import { useSwipe } from './swipe.ts';


const SearchIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
    <circle cx="8" cy="8" r="5.5" />
    <path d="M12.2 12.2L16 16" />
  </svg>
);

// "LED", "LED or Logic", "LED, Logic or Timer".
const either = (list: readonly string[]): string => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} or ${list.at(-1)}`);

// Each topic drawn small, as the kinds of part are on the parts page.
const TOPIC_ICONS: Record<Topic | '', string> = {
  '': 'M2 2h4v4H2zM8 2h4v4H8zM2 8h4v4H2zM8 8h4v4H8z',
  LED: 'M2 3.5L7.5 7L2 10.5zM7.5 3.5v7M9.6 4.6l2.6-2.6M10.4 7.6l2.6-2.6',
  Timer: 'M7 1.6a5.4 5.4 0 1 0 0 10.8a5.4 5.4 0 1 0 0-10.8M7 4.2V7.2l2.1 1.3',
  Logic: 'M3.2 2.5h3.3a4.5 4.5 0 0 1 0 9H3.2zM1 5h2.2M1 9h2.2M11 7h2',
  Counter: 'M1.5 3.5h11v7h-11zM5.2 3.5v7M8.8 3.5v7',
  Amplifier: 'M2.8 1.8L12 7l-9.2 5.2z',
  Sensor: 'M3 7a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M7 4.2a3.6 3.6 0 0 1 0 5.6M9.4 2.2a6.4 6.4 0 0 1 0 9.6',
  Motor: 'M7 1.8a5.2 5.2 0 1 0 0 10.4a5.2 5.2 0 1 0 0-10.4M4.6 9.2V5l2.4 2.8L9.4 5v4.2',
  Sound: 'M1.8 5.2h2.4L7.4 2.5v9L4.2 8.8H1.8zM9.6 5.1a2.8 2.8 0 0 1 0 3.8M11.3 3.4a5.2 5.2 0 0 1 0 7.2',
  Power: 'M8.2 1.5L3.6 7.8h3.6l-1.4 4.7l4.6-6.3H6.8z',
  Microcontroller: 'M1.5 3.5h11v7h-11zM3.5 5.5v.01M5.5 5.5v.01M7.5 5.5v.01M9.5 5.5v.01M3.5 8.5v.01M5.5 8.5v.01M7.5 8.5v.01M9.5 8.5v.01M12.5 5.8h1v2.4h-1',
  'Lab sheet': 'M3.5 1.5h5l2.5 2.5v8.5h-7.5zM8.5 1.5V4H11M5.5 7h3.5M5.5 9.5h3.5',
};

// In schematic units: the smallest circuit is drawn as big as a 555 blinker, no bigger.
const LEAST = { w: 420, h: 294 };

const dayOf = (posted: string): string => {
  const at = new Date(posted);
  return at.toLocaleDateString('en', { day: 'numeric', month: 'short', ...(at.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
};

const BuiltIcon = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2.5 6.3l2.3 2.3 4.7-5" />
  </svg>
);

const FlagIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 12.5V2m0 .6h7.2l-1.6 2.7 1.6 2.7H3" fill="currentColor" />
  </svg>
);

const TurnIcon = ({ back }: { back: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={back ? 'M10 3.5L5.5 8l4.5 4.5' : 'M6 3.5L10.5 8 6 12.5'} />
  </svg>
);

function PostCard({ post, onOpen }: { post: Posted; onOpen: (code: string) => void }) {
  // Drawn here from the circuit itself; undefined while it is being read, null if it can't be.
  const [circuit, setCircuit] = useState<Circuit | null>();
  // The finished board, once drawn: null where it can't be.
  const [board, setBoard] = useState<string | null>();
  // Turned by its arrow to the board; and whether the mouse came near, when the board is drawn
  // ahead so that the arrow turns to it at once.
  const [boardWanted, setBoardWanted] = useState(false);
  const [near, setNear] = useState(false);
  const wanted = !!circuit && board === undefined && (boardWanted || near);
  useEffect(() => {
    if (!wanted) return;
    let gone = false;
    void boardPicture(post.name, circuit!).then((url) => !gone && setBoard(url));
    return () => {
      gone = true;
    };
    // circuit is there whenever wanted is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, post.name]);
  const showBoard = !!board && boardWanted;
  const drawing = boardWanted && board === undefined && !!circuit;
  const canTurn = has3D && !!circuit && board !== null;
  // A finger drawn sideways starts the board as soon as it is known to go that way.
  const swipe = useSwipe({ on: canTurn, onSecond: boardWanted, turn: () => setBoardWanted((b) => !b), starting: () => setNear(true) });
  const [report, setReport] = useState<'' | 'sure' | 'sending' | 'reported' | 'undoing'>('');
  // Reported on an earlier visit; and taking it back found no server.
  const [earlier, setEarlier] = useState(false);
  const [off, setOff] = useState(false);
  // The link copied, or not by this browser; said for a moment on the button.
  const [copied, setCopied] = useState<'' | 'yes' | 'no'>('');
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(''), 2500);
    return () => clearTimeout(t);
  }, [copied]);
  const copyLink = async () => {
    const url = new URL(`/s/${post.name}`, window.location.origin).href;
    if (await copyText(url)) return setCopied('yes');
    // A browser that won't copy may still have a sheet to send it from.
    try {
      await navigator.share({ title: `${post.title} · CircuitPlan`, url });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setCopied('no');
    }
  };
  useEffect(() => {
    let gone = false;
    fromShareCode(post.code, catalog).then(
      (c) => !gone && setCircuit(c),
      () => !gone && setCircuit(null),
    );
    void isMarked(post.code, 'report').then((yes) => {
      if (gone || !yes) return;
      setEarlier(true);
      setReport('reported');
    });
    return () => {
      gone = true;
    };
  }, [post.code]);
  // Asked twice, so a slip of the finger reports nothing.
  useEffect(() => {
    if (report !== 'sure') return;
    const t = setTimeout(() => setReport(''), 4000);
    return () => clearTimeout(t);
  }, [report]);
  const send = async () => {
    setReport('sending');
    await markCircuit(post.code, 'report');
    setReport('reported');
  };
  const undo = async () => {
    setReport('undoing');
    const answer = await unmarkCircuit(post.code, 'report');
    const failed = 'error' in answer && answer.error === 'off';
    setOff(failed);
    setReport(failed ? 'reported' : '');
    if (!failed) setEarlier(false);
  };
  // The short link opens it anywhere; a plain click opens it here without loading the page again.
  const open = (e: MouseEvent) => {
    if (swipe.wasSwipe()) return e.preventDefault();
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onOpen(post.code);
  };
  if (report === 'reported' || report === 'undoing') {
    return (
      <li className="post post-gone" role="status">
        <span>{off ? 'CircuitPlan can’t be reached. Try again in a moment.' : earlier ? 'You reported this post.' : 'Reported, thank you. We look at every report.'}</span>
        <button className="btn small" onClick={undo} disabled={report === 'undoing'}>
          Undo
        </button>
      </li>
    );
  }
  return (
    <li className="post" onPointerEnter={(e) => e.pointerType === 'mouse' && setNear(true)}>
      <a className="cat-card post-card" href={`/s/${post.name}`} onClick={open}>
        <span className="cat-pic post-pic" data-board={showBoard || undefined} data-drawing={drawing || undefined} {...swipe.handlers}>
          {circuit ? <MiniSchematic circuit={circuit} least={LEAST} power={false} /> : <span className="cat-pic-wait" />}
          {board && <img className="post-board" src={board} alt="" />}
          {drawing && (
            <span className="post-drawing" role="status">
              <LitLogo size={64} />
              Loading the breadboard…
            </span>
          )}
        </span>
        <span className="cat-text">
          <span className="cat-name">{post.title}</span>
          <span className="cat-sub">{circuit ? partsLine(circuit, catalog) : circuit === null ? 'This circuit can’t be opened.' : ''}</span>
          {/* At the foot of every card alike, whatever it has to say. */}
          <span className="post-bottom">
            {post.topics.length > 0 && (
              <span className="post-topics">
                {post.topics.map((t) => (
                  <span key={t} className="post-topic">
                    {t}
                  </span>
                ))}
              </span>
            )}
            <span className="post-foot">
              {post.built > 0 ? (
                <span className="post-built" title="Said it works once they built it">
                  <BuiltIcon />
                  {post.built} built it
                </span>
              ) : (
                <span>Be the first to build it</span>
              )}
              <span className="post-day">{dayOf(post.posted)}</span>
            </span>
          </span>
        </span>
      </a>
      {canTurn && (
        <div className="post-turns">
          <button className="post-turn" data-side={boardWanted ? 'left' : 'right'} aria-label={boardWanted ? 'Show the schematic' : 'Show the breadboard'} title={boardWanted ? 'Schematic' : 'Breadboard'} onClick={() => setBoardWanted((b) => !b)}>
            <TurnIcon back={boardWanted} />
          </button>
          <span className="post-dots" aria-hidden="true">
            <i data-on={!boardWanted || undefined} />
            <i data-on={boardWanted || undefined} />
          </span>
        </div>
      )}
      <div className="post-actions">
        <button className="post-share" data-done={copied || undefined} aria-label="Copy the link to this circuit" title="Copy the link" onClick={copyLink}>
          <ShareIcon done={copied === 'yes'} />
          <span aria-live="polite">{copied === 'yes' ? 'Link copied' : copied === 'no' ? 'Can’t copy here' : ''}</span>
        </button>
        <button className="post-report" data-sure={report === 'sure' || undefined} disabled={report === 'sending'} aria-label={report === 'sure' ? 'Press again to report this post' : 'Report this post'} title="Report this post" onClick={() => (report === 'sure' ? send() : setReport('sure'))}>
          <FlagIcon />
          {report === 'sure' && <span>Report it?</span>}
        </button>
      </div>
    </li>
  );
}

export function CommunityPage({ onOpen }: { onOpen: (code: string) => void }) {
  // The topics chosen, in the order of the list: circuits about any of them. Each goes on and off
  // with a press; All takes them all off.
  const [topics, setTopics] = useState<Topic[]>([]);
  const toggle = (t: Topic) => setTopics((now) => (now.includes(t) ? now.filter((x) => x !== t) : TOPICS.filter((x) => x === t || now.includes(x))));
  const [sort, setSort] = useState<Sort>('new');
  // The scene that draws the boards goes with the page.
  useEffect(() => letGo, []);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [posts, setPosts] = useState<Posted[]>([]);
  // How many there are in all and about each topic, as the first page last said.
  const [counts, setCounts] = useState<Counts>();
  const [more, setMore] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'off'>('loading');
  // Only the answer to the last question asked is shown.
  const asked = useRef(0);

  // A search starts when the typing stops.
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);

  const load = useCallback(
    async (from: number) => {
      const n = ++asked.current;
      setState('loading');
      const answer = await communityPage(topics, q, sort, from);
      if (n !== asked.current) return;
      if ('error' in answer) return setState('off');
      setPosts((now) => (from ? [...now, ...answer.circuits] : answer.circuits));
      if (answer.counts) setCounts(answer.counts);
      setMore(answer.more);
      setState('ready');
    },
    [topics, q, sort],
  );
  // From the top again when the topics or the search change.
  useEffect(() => {
    void load(0);
  }, [load]);

  const count = state === 'off' ? '' : state === 'loading' && !posts.length ? 'Loading…' : `${posts.length}${more ? '+' : ''} circuit${posts.length === 1 ? '' : 's'}${topics.length ? ` about ${either(topics)}` : ''}${q ? ` with “${q}”` : ''}`;

  return (
    <main className="gallery catalog community">
      <header className="cat-head">
        <div>
          <h1>Community</h1>
          <p>
            Circuits people shared. Open one to check it against your schematic and build it. <span className="nowrap">To post yours, press Share on its Build screen.</span>
          </p>
        </div>
        <div className="search cat-search">
          <SearchIcon />
          <input type="search" value={text} placeholder="Search, like 555 or traffic light" aria-label="Search circuits" autoComplete="off" onChange={(e) => setText(e.target.value)} />
        </div>
      </header>

      <div className="cat-body">
        <aside className="cat-side">
          <nav className="cat-kinds" role="group" aria-label="Topic">
            {(['', ...TOPICS] as const).map((t) => (
              <button key={t || 'all'} className="cat-kind" aria-pressed={t ? topics.includes(t) : !topics.length} onClick={() => (t ? toggle(t) : setTopics([]))}>
                <span className="cat-kind-icon">
                  <Icon d={TOPIC_ICONS[t]} />
                </span>
                <span className="cat-kind-name">{t || 'All'}</span>
                {counts && <span className="cat-kind-n">{t ? counts.topics[t] : counts.all}</span>}
              </button>
            ))}
          </nav>
        </aside>

        <section className="cat-main" aria-label="Circuits" aria-busy={state === 'loading'}>
          <div className="cat-bar post-bar">
            <span className="cat-count">{count}</span>
            <div className="post-sort" role="group" aria-label="Show first">
              <button aria-pressed={sort === 'new'} onClick={() => setSort('new')}>
                Newest
              </button>
              <button aria-pressed={sort === 'built'} onClick={() => setSort('built')}>
                Most built
              </button>
            </div>
          </div>
          {state === 'off' ? (
            <p className="post-empty">The community can’t be reached right now. Try again in a moment.</p>
          ) : state === 'ready' && !posts.length ? (
            <p className="post-empty">{topics.length || q ? 'Nothing found. Try another topic or word.' : 'Nothing here yet. Build a circuit, press Share and post it: it will be the first.'}</p>
          ) : (
            <ul className="cat-grid">
              {posts.map((p) => (
                <PostCard key={p.name} post={p} onOpen={onOpen} />
              ))}
            </ul>
          )}
          {more && state !== 'off' && (
            <button className="btn post-more" disabled={state === 'loading'} onClick={() => load(posts.length)}>
              Show more
            </button>
          )}
        </section>
      </div>
    </main>
  );
}
